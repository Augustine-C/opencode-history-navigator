const ui = require("@opencode/ui")

function star(env, messageId, text, role = "user", menu = false) {
  const { favorites: f, Sessions } = env
  const session = Sessions.Routed()
  if (!session || !messageId) return null
  f.changed.Version()
  const selected = f.has(messageId)
  const label = f.t(selected ? "remove" : "add")
  return ui.button({
    icon: selected ? "starred" : "star",
    text: menu ? label : undefined,
    size: "small",
    variant: "ghost",
    label,
    help: menu ? undefined : label,
    pressed: selected,
    onPress: () => f.toggle(session, messageId, text, role),
  })
}

function favoritePanel(env) {
  const { favorites: f, I18n } = env
  const revision = f.changed.Version()
  const items = f.list()
  return ui.col({ w: "full", h: "full", gap: 6 }, [
    ui.row({ w: "full", px: 8, pt: 6, align: "center", gap: 6 }, [
      ui.button({ text: f.t("back"), size: "small", variant: "ghost", onPress: () => f.show(false) }),
      ui.spacer(),
      ui.text(f.t("title") + " · " + I18n.Number(items.length), { size: 13, weight: "semibold" }),
    ]),
    ui.row({ w: "full", px: 8, gap: 4, wrap: true }, ["session", "project", "all"].map((scope) =>
      ui.button({
        text: f.t(scope), pressed: f.scope() === scope, size: "small",
        variant: f.scope() === scope ? "neutral" : "ghost", onPress: () => f.filter(scope),
      })
    )),
    ui.divider(),
    !items.length && ui.text(f.t("empty"), { pad: 12, wrap: true, color: "text-muted" }),
    items.length > 0 && ui.virtualList({
      key: "favorites-" + f.scope(),
      w: "full", grow: 1, count: items.length, estimatedRowHeight: 76, version: revision,
      rowKey: (i) => f.key(items[i]),
      renderRow: (i) => favoriteRow(env, items[i]),
    }),
  ])
}

function favoriteRow({ favorites: f, I18n }, item) {
  const title = item.excerpt || I18n.T("history.attachment")
  const source = [item.folder, item.title || item.sessionId].filter(Boolean).join(" · ")
  return ui.col({ w: "full", px: 8 }, [
    ui.row({ w: "full", align: "center", gap: 4 }, [
      ui.col({
        grow: 1, shrink: true, minW: 0, py: 9, px: 5, gap: 4, radius: 6, hover: "surface-hover",
        role: "button", label: title, focusable: true, onPress: () => f.open(item),
      }, [
        ui.text(title, { w: "full", size: 13, weight: "medium", truncate: true, noWrap: true, dir: "auto" }),
        ui.text(source, { w: "full", size: 11, color: "text-muted", truncate: true, noWrap: true, dir: "auto" }),
        ui.text(I18n.Date(item.created, "monthDayTime") + " · " + f.t(item.role), { size: 11, color: "text-muted" }),
      ]),
      ui.button({ icon: "starred", size: "small", variant: "ghost", label: f.t("remove"), help: f.t("remove"), onPress: () => f.remove(item) }),
    ]),
    ui.divider(),
  ])
}

module.exports = { star, favoritePanel }
