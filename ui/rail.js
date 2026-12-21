const ui = require("@opencode/ui")
const { markerStyle } = require("../state/animation")
const { indexAt } = require("../state/navigation")
const { placement, railWidth } = require("./placement")

function rail(env, props) {
  const { state, nav, animation, Theme, I18n } = env
  state.changed.Version()
  const total = state.rows.length
  if (!state.railVisible || total < 2 || props.sessionId !== state.route?.id) return null
  animation.changed.Version()
  const { rtl, count, railPin, railHeight: height } = placement(env, props, total)
  const pitch = height / count
  const active = state.positions.get(state.activeId) ?? total - 1
  const marked = indexAt(active / (total - 1), count)
  const { position, strength } = animation.state
  const ink = Theme.Resolve("icon-base").slice(0, 7)
  const accent = Theme.Resolve("accent")
  /** @type {CanvasOp[]} */
  const shapes = []
  for (let i = 0; i < count; i++) {
    const { width, opacity } = markerStyle(i - position, strength)
    const alpha = Math.round(opacity * 255).toString(16)
    shapes.push({
      kind: "rect",
      rect: [rtl ? 4 : railWidth - 4 - width, pitch * (i + 0.5) - 1, width, 2],
      radius: 1,
      fill: i === marked ? accent : ink + alpha,
    })
  }

  const ratio = (event) => Math.max(0, Math.min(1, ((event.ny ?? 0) * count - 0.5) / (count - 1)))
  return ui.frame(
    {
      key: "history-rail",
      pin: railPin,
      w: railWidth,
      h: height,
      focusable: true,
      role: "group",
      label: I18n.T("history.rail", { position: active + 1, count: total }),
      keys: ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Escape"],
      onKey: (event) => nav.key(event.keyName),
      onHover: (event) => (event.entered ? nav.keep() : nav.leave()),
    },
    [
      ui.canvas({
        w: railWidth,
        h: height,
        viewBox: [railWidth, height],
        shapes,
        onPointerMove: (event) => {
          if (!event.buttons && event.inside !== false) nav.hover(ratio(event), count)
        },
        onPointerDown: (event) => {
          if (event.button === "left") nav.press(event.y, ratio(event))
        },
        onPointerUp: (event) => {
          if (event.button === "left" && event.inside !== false) nav.release(event.y)
        },
      }),
    ],
  )
}

module.exports = { rail }
