const ui = require("@opencode/ui")
const { historyItem } = require("./history-item")
const { placement } = require("./placement")

function preview(env, props) {
  const { state } = env
  state.changed.Version()
  state.previewChanged.Version()
  const index = state.positions.get(state.previewId)
  if (index === undefined || props.sessionId !== state.route?.id || state.rows.length < 2) return null
  const { height, railHeight, cardPin, cardWidth: width } = placement(env, props, state.rows.length)
  if (width < 100) return null
  const progress = index / (state.rows.length - 1)
  const center = height / 2 + (progress - 0.5) * railHeight
  const top = Math.max(8, Math.min(height - 132, center - 50))
  return ui.box(
    {
      pin: cardPin(top),
      w: width,
      maxH: height - 16,
      clip: true,
      radius: 10,
      shadow: "floating",
      fill: "bg-base",
      border: "border-base",
      borderWidth: 1,
    },
    [historyItem(env, state.rows[index], index, true)],
  )
}

module.exports = { preview }
