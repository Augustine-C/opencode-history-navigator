const { formatTag, groupProjects } = require("../data/favorites")
const ui = require("@opencode/ui")

// Unresolved custom SVG names render as folders in Desktop. Keep the star
// in the button text so the control also works without an icon directory.
function starButton({ label, selected, onPress, showLabel }) {
  const glyph = selected ? "★" : "☆"
  return ui.button({
    text: showLabel ? glyph + " " + label : glyph,
    minW: 24,
    size: "small",
    variant: "ghost",
    label,
    help: showLabel ? undefined : label,
    pressed: selected,
    onPress,
  })
}

function star(env, messageId, text, role = "user", menu = false) {
  const { favorites: f, Sessions } = env
  const session = Sessions.Routed()
  if (!session || !messageId) return null
  f.changed.Version()
  const selected = f.get(messageId)
  const label = f.t(selected ? "remove" : "add")
  return starButton({
    label,
    selected: !!selected,
    showLabel: menu,
    onPress: selected ? () => f.remove(selected) : () => f.add(session, messageId, text, role),
  })
}

function iconButton(icon, label, onPress) {
  return ui.button({ icon, size: "small", variant: "ghost", label, help: label, onPress })
}

function editPanel(f, item) {
  const field = (id, extra) => ui.col({ w: "full", gap: 5 }, [
    ui.text(f.t(id), { size: 12, weight: "medium" }),
    ui.field({ key: "favorite-" + id, editor: f.fields[id], label: f.t(id), w: "full", ...extra }),
  ])
  return ui.col({ w: "full", h: "full", pad: 12, gap: 12, scrollY: true }, [
    ui.text(f.t("edit"), { weight: "semibold", size: 15 }),
    ui.text(item.excerpt || item.title, { size: 12, wrap: true, color: "text-muted", dir: "auto" }),
    field("name", { placeholder: item.excerpt }),
    field("tags", { placeholder: f.t("hint") }),
    field("note", { minH: 96, multiline: true }),
    ui.row({ w: "full", gap: 6 }, [
      ui.spacer(),
      ui.button({ text: f.t("cancel"), variant: "ghost", onPress: () => f.edit() }),
      ui.button({ text: f.t("save"), variant: "primary", onPress: f.save }),
    ]),
  ])
}

function favoritePanel(env) {
  const { favorites: f, I18n } = env
  const revision = f.changed.Version()
  if (f.editing()) return editPanel(f, f.editing())
  const items = f.list()
  const grouped = f.grouped.Get()
  const rows = grouped ? groupProjects(items) : items
  const filtering = !!f.query.Text().trim()
  return ui.col({ w: "full", h: "full", gap: 6 }, [
    ui.row({ w: "full", px: 8, pt: 6, align: "center", gap: 6 }, [
      ui.button({ text: f.t("back"), icon: "arrow-left", size: "small", variant: "ghost", onPress: () => f.show(false) }),
      ui.spacer(),
      ui.text(f.t("title") + " · " + I18n.Number(items.length), { size: 13, weight: "semibold" }),
    ]),
    ui.row({ w: "full", px: 8, gap: 4, wrap: true, align: "center" }, [
      ...["session", "project", "all"].map((scope) =>
        ui.button({
          text: f.t(scope), pressed: f.scope() === scope, size: "small",
          variant: f.scope() === scope ? "neutral" : "ghost", onPress: () => f.filter(scope),
        })
      ),
      ui.spacer(),
      iconButton(grouped ? "clock" : "folder", f.t(grouped ? "flat" : "group"), () => f.grouped.Set(!grouped)),
    ]),
    ui.row({ w: "full", px: 8, gap: 4, align: "center" }, [
      ui.field({
        key: "favorite-search", editor: f.query, variant: "filter", placeholder: f.t("search"),
        label: f.t("search"), grow: 1, minW: 0, shrink: true,
      }),
    ]),
    ui.divider(),
    !items.length && ui.text(f.t(filtering ? "noResults" : "empty"), { pad: 12, wrap: true, color: "text-muted" }),
    rows.length > 0 && ui.virtualList({
      key: "favorites-" + f.scope() + (grouped ? "-grouped" : ""),
      w: "full", grow: 1, count: rows.length, estimatedRowHeight: 76, version: revision,
      rowKey: (i) => rows[i].group || f.key(rows[i]),
      renderRow: (i) => rows[i].group ? groupRow(rows[i], I18n) : favoriteRow(env, rows[i]),
    }),
  ])
}

function groupRow(group, I18n) {
  return ui.row({ w: "full", px: 12, pt: 12, pb: 5, gap: 6, align: "center" }, [
    ui.icon("folder", { size: 14, color: "text-muted" }),
    ui.text(group.label, { grow: 1, shrink: true, minW: 0, size: 13, weight: "semibold", truncate: true, noWrap: true }),
    ui.text(group.server + " · " + I18n.Number(group.count), { size: 11, color: "text-muted" }),
  ])
}

function favoriteRow({ favorites: f, I18n }, item) {
  const title = item.name || item.excerpt || I18n.T("history.attachment")
  const source = [item.folder, item.title || item.sessionId].filter(Boolean).join(" · ")
  const small = { w: "full", size: 11, color: "text-muted", truncate: true, noWrap: true, dir: "auto" }
  return ui.col({ w: "full", px: 8 }, [
    ui.row({ w: "full", align: "center", gap: 4 }, [
      ui.col({
        grow: 1, shrink: true, minW: 0, py: 9, px: 5, gap: 4, radius: 6, hover: "surface-hover",
        role: "button", label: title, focusable: true, onPress: () => f.open(item),
      }, [
        ui.text(title, { w: "full", size: 13, weight: "medium", truncate: true, noWrap: true, dir: "auto" }),
        item.note && ui.text(item.note.replace(/\s+/g, " "), { ...small, size: 12 }),
        item.tags?.length > 0 && ui.text(item.tags.map(formatTag).join("  "), { ...small, color: "accent" }),
        ui.text(source, small),
        ui.text(I18n.Date(item.created, "monthDayTime") + " · " + f.t(item.role), small),
      ]),
      iconButton("pencil-line", f.t("edit"), () => f.edit(item)),
      starButton({ label: f.t("remove"), selected: true, onPress: () => f.remove(item) }),
    ]),
    ui.divider(),
  ])
}

module.exports = { star, starButton, favoritePanel }
