const ui = require("@opencode/ui")
const { contextLabel } = require("./context-tooltip")

function historyItem(env, row, index, preview) {
  const { state, nav, I18n, System } = env
  const active = !preview && state.activeId === row.id
  const prompt = row.user.text || I18n.T("history.attachment")
  const created = row.user.createdAt
  const today = created && I18n.Date(created, "monthDayYear") === I18n.Date(System.Now(), "monthDayYear")
  const time = created ? I18n.Date(created, today ? "time" : "monthDayTime") : "—"
  const fallback = row.partial && (state.error || !env.Server.IsLive()) && row.summary
  const reply = row.assistant?.text || fallback
  const jump = () => nav.jump(row.id)
  const status =
    row.partial && !row.assistant
      ? I18n.T(state.error || !env.Server.IsLive() ? "history.unavailable" : "history.loading")
      : I18n.T("history." + row.status)
  const number = preview
    ? I18n.T("history.position", { position: index + 1, count: state.rows.length })
    : (index < 9 ? "0" : "") + I18n.Number(index + 1)
  return ui.col(
    {
      key: row.id,
      w: "full",
      gap: 5,
      pad: 12,
      role: "button",
      label: prompt,
      focusable: true,
      selected: active,
      hover: "surface-hover",
      radius: preview ? 10 : 5,
      onPress: jump,
      onHover: preview ? (event) => (event.entered ? nav.keep() : nav.leave()) : undefined,
    },
    [
      active && ui.box({ pin: { left: 0, top: 9, bottom: 9 }, w: 3, radius: 1.5, fill: "accent" }),
      ui.row({ w: "full", gap: 6, align: "center" }, [
        ui.text(number, { size: 11, color: "text-muted", tabular: true }),
        fallback && ui.text(I18n.T("history.summary"), { size: 11, color: "text-weak" }),
        row.assistant && row.status !== "completed" && ui.text(status, { size: 11, color: "text-weak" }),
      ]),
      ui.text(prompt, {
        w: "full",
        size: 13,
        lineHeight: 19,
        weight: "medium",
        color: "text-strong",
        dir: "auto",
        maxLines: 2,
        wrap: true,
      }),
      reply
        ? ui.box({ w: "full", minW: 0, maxH: 72, clip: true }, [
            ui.markdown({
              source: reply,
              w: "full",
              size: 13,
              lineHeight: 18,
              dir: "auto",
              selectable: false,
              onLink: jump,
            }),
          ])
        : ui.text(status, { w: "full", size: 13, lineHeight: 18, color: "text-weak", wrap: true }),
      ui.row({ w: "full", mt: 3, gap: 9, align: "center", wrap: true }, [
        ui.text(time, { size: 11, color: "text-muted", help: created ? I18n.Date(created, "dateTime") : undefined }),
        ui.text(I18n.T("history.steps", { count: row.steps }), { size: 11, color: "text-muted" }),
        ui.spacer(),
        contextLabel(I18n, row),
      ]),
    ],
  )
}

module.exports = { historyItem }
