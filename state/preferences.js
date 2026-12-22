// SessionValue is scoped by Desktop to the server, folder and session. Keep
// only message IDs here. The reader remains the source of text and token data.
function createPreferences(store) {
  const rail = store.Value("railVisible", true)
  const panel = store.Value("panelEnabled", true)
  const projects = store.Value("projectPeekEnabled", true)
  const scroll = store.SessionValue("historyPosition", {})
  const windows = store.SessionValue("contextWindows", [])

  function open(id) {
    const observed = new Map()
    const entries = windows.Get(id)
    if (Array.isArray(entries)) {
      for (const pair of entries) {
        if (Array.isArray(pair) && validId(pair[0]) && validId(pair[1])) observed.set(pair[0], pair[1])
      }
    }
    return {
      observed,
      observe(prompt, start) {
        if (!validId(start) || observed.get(prompt) === start) return
        observed.set(prompt, start)
        windows.Set(id, Array.from(observed.entries()))
      },
      position: createPosition(scroll, id),
    }
  }
  return { rail, panel, projects, open }
}

function validId(id) {
  return typeof id === "string" && id.length > 0
}

// The host reveals a row at the nearest edge. Keep both ends of the
// reading range so we can approach it from either side after pagination.
function createPosition(scroll, sessionId) {
  const saved = scroll.Get(sessionId)
  let anchor = validId(saved?.first) && validId(saved.last) ? saved : undefined
  let following = !anchor
  let restoring = !!anchor
  let first
  let last
  let offset
  let extent

  return {
    target() {
      return restoring ? anchor.first : undefined
    },
    index(positions, active) {
      if (following) return active
      if (!restoring) return
      const start = positions.get(anchor.first)
      if (start === undefined) return
      if (positions.get(first) >= start) return start
      return positions.get(anchor.last) ?? start
    },
    reopen() {
      restoring = !!anchor
      following = !anchor
      offset = extent = first = last = undefined
    },
    follow() {
      following = true
      restoring = false
      if (!anchor) return
      anchor = undefined
      scroll.Set(sessionId, {})
    },
    visible(rows, event) {
      first = rows[event.first]?.id
      // The end of the host's visible range is exclusive.
      last = rows[Math.min(rows.length, event.last) - 1]?.id || first
    },
    scrolled(event) {
      const y = event.y
      // The host reports layout changes as scrolls too. In particular, each
      // prepended page shifts y before the saved messages are available.
      const layout = offset === undefined || extent !== event.maxY || offset === y || !event.maxY
      offset = y
      extent = event.maxY
      if (layout || !first) return
      if (restoring && (last === anchor.last || first === anchor.first)) {
        restoring = false
        return
      }
      restoring = following = false
      const end = y === 0 ? first : last
      if (anchor?.first === first && anchor.last === end) return
      anchor = { first, last: end }
      scroll.Set(sessionId, anchor)
    },
  }
}

module.exports = { createPreferences }
