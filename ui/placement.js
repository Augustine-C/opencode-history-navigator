// Window overlays are positioned in logical points. The side width is retained
// even when the pane is hidden or folded into the narrow-window tab switcher.
const railWidth = 36
const previewGap = 4

// Desktop 2.6.6 RegionOpen reads the session's saved flag even when the
// visibility preference is shared across sessions. PanelState honors both.
// StoredPanels includes bottom docks, so only use known side tabs as evidence.
const sidePlugins = new Set(["history-navigator", "context", "review", "file", "browser", "details", "sources", "btw"])

function sideVisible(Layout, sessionId) {
  if (Layout.Narrow()) return false
  let hidden = false
  for (const tab of Layout.StoredPanels(sessionId)) {
    if (!sidePlugins.has(tab.slice(0, tab.indexOf(":")))) continue
    const state = Layout.PanelState(tab, sessionId)
    if (state === "visible") return true
    if (state === "selected") hidden = true
  }
  // An empty side region can still show the new-tab launcher.
  return !hidden && Layout.RegionOpen(sessionId)
}

function placement({ Layout, I18n }, props, total) {
  const split = sideVisible(Layout, props.sessionId)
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
