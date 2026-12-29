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
  // Pagination can change the pitch and tick count without another pointer event.
  const { offset, strength } = animation.state
  const position = Math.max(0, Math.min(count - 1, (count - 1) / 2 + offset / pitch))
  const ink = Theme.Resolve("icon-base").slice(0, 7)
  const accent = Theme.Resolve("accent")
  const stars = new Set()
  for (const id of env.favorites.current()) {
    const index = state.positions.get(id)
    if (index !== undefined) stars.add(indexAt(index / (total - 1), count))
  }
  /** @type {CanvasOp[]} */
  const shapes = []
  for (let i = 0; i < count; i++) {
    const { width, opacity } = markerStyle(i - position, strength)
    const saved = stars.has(i)
    const alpha = Math.round(opacity * 255).toString(16)
    shapes.push({
      kind: "rect",
      rect: [rtl ? 4 : railWidth - 4 - width, pitch * (i + 0.5) - 1, width, 2],
      radius: 1,
      fill: saved ? "#D99B16" : i === marked ? accent : ink + alpha,
    })
  }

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
      ui.canvas(
        {
          w: railWidth,
          h: height,
          viewBox: [railWidth, height],
          shapes,
          onPointerMove: (event) => {
            if (event.buttons || event.inside === false) return
            nav.hover((event.y ?? event.ny * height) - height / 2, height, count)
          },
        },
        // Canvas pointer-up omits cancellation. A child box receives the
        // complete drag gesture, including Escape and window focus loss.
        [
          ui.box({
            w: railWidth,
            h: height,
            onDrag: (event) => {
              if (event.x < 0 || event.x >= railWidth || event.y < 0 || event.y >= height) return nav.close()
              nav.drag(event, height, count)
            },
          }),
        ],
      ),
    ],
  )
}

module.exports = { rail }
