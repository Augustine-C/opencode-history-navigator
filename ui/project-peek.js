const ui = require("@opencode/ui")
const { wrapPath, currentProject, countChats } = require("../data/projects")

function registerProjectPeek({ ctx, App, Server, Sessions, System, I18n }, enabled) {
  const Toast = ctx.GetService("Toast")
  const t = (key, params) => I18n.T("peek." + key, params)
  const changed = ctx.CreateSignal()
  let revision = 0
  let branchVersion = 0
  let hovered
  let timer

  function dismiss() {
    timer?.cancel()
    timer = undefined
    if (!hovered) return
    hovered = undefined
    changed.Fire()
  }

  function hover(props) {
    dismiss()
    timer = task.delay(0.12, () => {
      hovered = props
      changed.Fire()
    })
  }

  ctx.Disposing.Connect(dismiss)
  App.RouteChanged.Connect(dismiss)
  Sessions.RoutedChanged.Connect(dismiss)
  enabled.Changed.Connect(dismiss)

  function refresh() {
    revision++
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

  function card(row, server) {
    const count = countChats(Sessions.List({ server }), row)
    const branch =
      row.git &&
      Server.IsLive() &&
      Server.Resource("/api/vcs?location%5Bdirectory%5D=" + Server.EncodeUri(row.path), revision + branchVersion, {
        server,
      }).json?.data?.branch?.current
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
    const result = Server.IsLive() ? Server.Resource("/api/project", revision, { server }) : undefined
    let row = currentProject(result?.json, directory)
    if (!row.id && result?.status === "ready") {
      const url = "/api/location?location%5Bdirectory%5D=" + Server.EncodeUri(directory)
      const location = Server.Resource(url, revision, { server }).json
      row = currentProject(result.json, directory, location)
    }
    return card(row, server)
  }

  function render(_, props) {
    const { active, directory, server, sessionId } = props
    if (!enabled.Get() || !active || !directory) return null
    changed.Version()
    const open = hovered?.directory === directory && hovered.server === server && hovered.sessionId === sessionId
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
        onHover: (event) => (event.entered ? hover(props) : dismiss()),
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
