const ui = require("@opencode/ui")
const { wrapPath, basename, projectRows, resolveLocation, countChats } = require("../data/projects")

function registerProjectPeek({ ctx, App, Server, Sessions, System, I18n }, enabled) {
  const Toast = ctx.GetService("Toast")
  const t = (key, params) => I18n.T("peek." + key, params)
  const changed = ctx.CreateSignal()
  let revision = 0
  let branchVersion = 0
  let expanded = false
  let hovered
  let pending
  let timer

  // Let the host dismiss the previous tooltip before forcing another one open.
  function hover(key) {
    timer?.cancel()
    pending = key
    if (hovered) {
      hovered = undefined
      changed.Fire()
    }
    if (key)
      timer = task.delay(0.12, () => {
        hovered = key
        changed.Fire()
      })
  }
  ctx.Disposing.Connect(() => timer?.cancel())
  App.RouteChanged.Connect(() => hover(undefined))

  function refresh() {
    revision++
    changed.Fire()
  }
  enabled.Changed.Connect(() => {
    hover(undefined)
    expanded = false
    refresh()
  })
  Server.OnEvent("project.").Connect(refresh)
  Server.Connected.Connect(refresh)
  Server.OnEvent("vcs.branch.updated").Connect(() => {
    branchVersion++
    if (hovered) changed.Fire()
  })

  function toggle() {
    hover(undefined)
    expanded = !expanded
    if (expanded) refresh()
    else changed.Fire()
  }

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

  function card(row, server, active) {
    const count = countChats(Sessions.List({ server }), row)
    const branch =
      active &&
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

  function entry(row, server, active, surface) {
    const home = surface === "home"
    const header = surface === "header"
    // Desktop can log anchor keys. Keep filesystem paths out of them.
    const key = surface + "-" + (active ? "current" : row.id)
    const name = row.root ? row.name + " · " + basename(row.path) : row.name
    const open = hovered === key
    return ui.row(
      {
        key,
        w: header ? 28 : home ? undefined : "full",
        maxW: home ? 195 : undefined,
        h: 28,
        px: header ? 6 : 8,
        gap: header ? 0 : 8,
        align: "center",
        radius: 5,
        hover: "surface-hover",
        focusable: true,
        role: "button",
        label: name + " · " + t("copy") + " " + row.path,
        onPress: () => copy(row.path),
        onHover: (e) => {
          if (e.entered) hover(key)
          else if (pending === key) hover(undefined)
        },
      },
      [
        ui.icon("folder", { size: 15, color: "text-muted" }),
        !header &&
          ui.text(name, {
            grow: 1,
            shrink: true,
            minW: 0,
            truncate: true,
            noWrap: true,
            size: 13,
            color: active ? "text-strong" : "text-base",
          }),
        ui.tooltip(
          {
            key: "tip" + key,
            side: surface === "sidebar" ? "right" : "bottom",
            align: header ? "end" : "start",
            gap: surface !== "sidebar" ? 8 : active ? 64 : 24,
            open,
            disabled: !open,
          },
          [ui.box({ w: 1, h: 28 }), open ? card(row, server, active) : ui.box({})],
        ),
      ],
    )
  }

  function render({ server, directory, active }, surface) {
    if (!enabled.Get()) return null
    if (surface === "header" && (!active || !directory)) return null
    changed.Version()
    // A header needs no project metadata until the user actually hovers.
    const live = (surface !== "header" || hovered === "header-current") && Server.IsLive()
    const result = live ? Server.Resource("/api/project", revision, { server }) : undefined
    const projects = result?.json
    let { current, rows } = projectRows(projects, directory)
    if (live && current && !current.id && result?.status === "ready") {
      const url = "/api/location?location%5Bdirectory%5D=" + Server.EncodeUri(directory)
      const location = Server.Resource(url, revision, { server }).json
      current = resolveLocation(current, rows, location)
    }
    if (surface === "header") return entry(current, server, true, surface)
    if (surface === "home") {
      if (!current && !rows.length) return null
      return ui.box({ w: "full", scrollX: true }, [
        ui.row({ gap: 4 }, [
          current && entry(current, server, true, surface),
          ...rows.map((row) => entry(row, server, false, surface)),
        ]),
      ])
    }
    const title = t(expanded ? "hide" : "show")
    const empty = result?.status === "loading" ? "loading" : result?.status === "ready" ? "empty" : "failed"
    return ui.col({ w: "full" }, [
      ui.row({ w: "full", align: "center" }, [
        ui.col({ grow: 1, minW: 0, shrink: true }, [
          current
            ? entry(current, server, true, surface)
            : ui.button({ text: t("projects"), icon: "folder", variant: "ghost", onPress: toggle }),
        ]),
        ui.button({
          size: "small",
          variant: "ghost",
          icon: expanded ? "chevron-down" : "chevron-right",
          label: title,
          help: title,
          onPress: toggle,
        }),
      ]),
      expanded &&
        (rows.length
          ? ui.col(
              { w: "full", maxH: 140, scrollY: true },
              rows.map((row) => entry(row, server, false, surface)),
            )
          : ui.text(t(empty), { px: 8, py: 4, size: 12, color: "text-muted" })),
    ])
  }

  ctx.AddSlot({ id: "project-current", at: "session.header", render: (_, props) => render(props, "header") })
  ctx.AddSlot({ id: "project-folders", at: "sidebar.section", render: (_, props) => render(props, "sidebar") })
  ctx.AddSlot({ id: "project-list", at: "home.main", render: (_, props) => render(props, "home") })
}

module.exports = { registerProjectPeek }
