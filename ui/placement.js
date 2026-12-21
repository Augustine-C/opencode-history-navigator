// Window overlays are positioned in logical points. The side width is retained
// even when the pane is hidden or folded into the narrow-window tab switcher.
const railWidth = 36
const previewGap = 4

function placement({ Layout, I18n }, props, total) {
  const split = !Layout.Narrow() && Layout.RegionOpen(props.sessionId)
  const side = split ? Layout.SideWidth() : 0
  // Keep pointer events clear of the timeline scrollbar and pane resize handle.
  const inset = side + (split ? 24 : 16)
  const rtl = I18n.Direction() === "rtl"
  const height = props.height || 480
  const count = Math.min(24, total)
  const railHeight = Math.min(10 * count, height * 0.55)
  const cardInset = inset + railWidth + previewGap
  return {
    rtl,
    count,
    height,
    railHeight,
    railPin: pin(inset, (height - railHeight) / 2),
    cardWidth: Math.min(320, (props.width || 400) - cardInset - 16),
    cardPin: (top) => pin(cardInset, top),
  }

  function pin(offset, top) {
    return rtl ? { left: offset, top } : { right: offset, top }
  }
}

module.exports = { placement, railWidth }
