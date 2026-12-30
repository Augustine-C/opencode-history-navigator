const ui = require("@opencode/ui")
const { wrapPath, currentProject, countChats } = require("../data/projects")

function sameTarget(a, b) {
  return !!a && a.sessionId === b.sessionId && a.server === b.server && a.directory === b.directory
}

// Desktop can restore the tab before its session record. The session header
// then has an empty directory, while App.Route still knows the tab's path.
function headerTarget(props, route) {
  const routed = route.kind === "session" && props.sessionId && route.sessionId === props.sessionId
  // App.Route uses "sidecar" for the local service, Sessions uses "local".
  const routeServer = route.server === "sidecar" ? "local" : route.server
  const server = props.server === "sidecar" ? "local" : props.server
  const matches = routed && (!server || !routeServer || server === routeServer)
  const directory = props.directory || (matches && route.directory)
  if (!directory) return
  return { sessionId: props.sessionId, directory, server: server || (matches ? routeServer : undefined) }
}

function registerProjectPeek({ ctx, App, Server, Sessions, System, I18n }, enabled) {
  const Toast = ctx.GetService("Toast")
  const t = (key, params) => I18n.T("peek." + key, params)
  const changed = ctx.CreateSignal()
  let revision = 0
  let branchVersion = 0
  let retry = false
  let hovered
  let timer

  function dismiss() {
    if (!hovered) return
    hovered = undefined
    if (timer) {
      timer.cancel()
      timer = undefined
    } else changed.Fire()
  }

  function hover(target, entered) {
    if (!entered) {
      if (sameTarget(hovered, target)) dismiss()
      return
    }
    if (sameTarget(hovered, target)) return
    dismiss()
    hovered = target
    timer = task.delay(0.12, () => {
      if (hovered !== target) return
      timer = undefined
      // Failed Server.Resource reads stay cached for the same version.
      // Retry only on a fresh hover, never in a render loop.
      if (retry) revision++
      retry = false
      changed.Fire()
    })
  }

  ctx.Disposing.Connect(dismiss)
  App.RouteChanged.Connect(dismiss)
  Sessions.RoutedChanged.Connect(dismiss)
  enabled.Changed.Connect(dismiss)

  function refresh() {
    revision++
    retry = false
    if (hovered) changed.Fire()
  }
  Server.OnEvent("project.").Connect(refresh)
  Server.Connected.Connect(refresh)
  Server.OnEvent("vcs.branch.updated").Connect(() => {
    branchVersion++
    if (hovered) changed.Fire()
  })

  function copy(path) {
    System.CopyText(path)
    Toast.Success(t("copied"))
  }

  function line(icon, text, strong) {
    return ui.row({ w: "full", align: "center", gap: 8 }, [
      ui.icon(icon, { size: 15, color: strong ? "text-strong" : "text-muted" }),
      ui.text(wrapPath(text), {
        w: 298,
        shrink: true,
        minW: 0,
        size: strong ? 14 : 13,
        lineHeight: 18,
        weight: strong ? "semibold" : "regular",
        color: "text-strong",
        wrap: true,
        dir: "ltr",
      }),
    ])
  }

  function read(path, server, version) {
    const result = Server.Resource(path, version, { server })
    if (result.status === "error") retry = true
    return result
  }

  function card(row, server) {
    const count = countChats(Sessions.List({ server }), row)
    const branch =
      row.git &&
      Server.IsLive() &&
      read("/api/vcs?location%5Bdirectory%5D=" + Server.EncodeUri(row.path), server, revision + branchVersion)
        .json?.data?.branch?.current
    const label = (key) => ui.text(t(key), { size: 11, color: "text-muted" })
    return ui.col({ w: 332, gap: 7, py: 4, px: 3 }, [
      line("folder", row.name, true),
      line("comment", t("chats", { count })),
      ui.divider(),
      branch && line("branch", branch),
      row.root && label("working"),
      line("folder", row.path),
      row.root && label("root"),
      row.root && line("folder", row.root),
      ui.divider(),
      ui.row({ gap: 8, align: "center" }, [ui.icon("copy", { size: 14, color: "text-muted" }), label("copy")]),
    ])
  }

  function details(directory, server) {
    const result = Server.IsLive() ? read("/api/project", server, revision) : undefined
    let row = currentProject(result?.json, directory)
    if (!row.id && result?.status === "ready") {
      const url = "/api/location?location%5Bdirectory%5D=" + Server.EncodeUri(directory)
      const location = read(url, server, revision).json
      row = currentProject(result.json, directory, location)
    }
    return card(row, server)
  }

  function render(_, props) {
    if (!enabled.Get() || !props.active) return null
    const target = headerTarget(props, App.Route())
    if (!target) return null
    const { directory, server } = target
    changed.Version()
    const open = !timer && sameTarget(hovered, target)
    return ui.row(
      {
        key: "header-current",
        w: 28,
        h: 28,
        px: 6,
        align: "center",
        radius: 5,
        hover: "surface-hover",
        focusable: true,
        role: "button",
        label: t("copy") + " " + directory,
        onPress: () => copy(directory),
        onHover: (event) => hover(target, event.entered),
      },
      [
        ui.icon("folder", { size: 15, color: "text-muted" }),
        ui.tooltip(
          { key: "tip-header-current", side: "bottom", align: "end", gap: 8, open, disabled: !open },
          [ui.box({ w: 1, h: 28 }), open ? details(directory, server) : ui.box({})],
        ),
      ],
    )
  }

  ctx.AddSlot({ id: "project-current", at: "session.header", render })
}

module.exports = { registerProjectPeek }
