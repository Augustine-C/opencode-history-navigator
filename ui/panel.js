const { favoritePanel } = require("./favorites")
const ui = require("@opencode/ui")
const { historyItem } = require("./history-item")

function panel(env, props) {
  const { state, I18n } = env
  state.changed.Version()
  if (state.route?.id !== props.sessionId) return null
  if (state.showFavorites) return favoritePanel(env)
  const rows = state.rows
  const position = state.position
  const active = state.positions.get(state.activeId)
  const live = env.Server.IsLive()
  if (live && props.active) state.panelRendered(props.placement)
  const more = live && !state.start && !state.loading && !state.error
  const header = ui.row({ w: "full", px: 12, py: 6, align: "center", wrap: true }, [
    ui.text(I18n.T("history.count", { count: rows.length }), { size: 12, weight: "medium" }),
    ui.spacer(),
    state.error &&
      ui.button({
        text: I18n.T("history.retry"),
        size: "small",
        variant: "ghost",
        onPress: state.retry,
      }),
    more &&
      ui.button({
        text: I18n.T("history.earlier"),
        size: "small",
        variant: "ghost",
        onPress: () => state.load(true),
      }),
    state.loading && ui.text(I18n.T("history.loading"), { size: 11, color: "text-muted" }),
    ui.button({
      icon: "star", text: env.favorites.t("title"), size: "small", variant: "ghost",
      onPress: () => env.favorites.show(true),
    }),
  ])
  return ui.col({ w: "full", h: "full", gap: 4 }, [
    header,
    ui.divider(),
    !rows.length && !state.loading && ui.text(I18n.T("history.empty"), { color: "text-muted", pad: 12 }),
    rows.length > 0 &&
      ui.virtualList({
        key: "history-" + state.route.serverId + "-" + props.sessionId,
        w: "full",
        grow: 1,
        count: rows.length,
        estimatedRowHeight: 96,
        version: state.revision,
        rowVersions: state.versions.map((v, i) => v * 2 + (i === active ? 1 : 0)),
        rowKey: (index) => rows[index].id,
        scrollToIndex: position.index(state.positions, active),
        onScroll: (event) => {
          if (props.active && state.rows === rows) position.scrolled(event)
        },
        onVisibleRows: (event) => {
          if (!props.active || state.rows !== rows) return
          position.visible(rows, event)
          const first = event.first ?? 0
          state.demand(rows[first < 3 ? 0 : first]?.id)
        },
        renderRow: (index) => ui.col({ w: "full", px: 5 }, [historyItem(env, rows[index], index, false), ui.divider()]),
      }),
  ])
}

module.exports = { panel }
