function indexAt(ratio, count) {
  if (!count) return -1
  return Math.round(Math.max(0, Math.min(1, ratio)) * (count - 1))
}

function createNavigation(env, state, animation) {
  let pressed
  let closing
  let hoverLoad
  let dismissedAt

  function keep() {
    closing?.cancel()
    closing = undefined
  }

  function close() {
    // Ignore the synthetic hover at the release point after a drag or Escape.
    dismissedAt = pressed ? state.previewOffset : undefined
    pressed = undefined
    state.previewOffset = undefined
    state.previewReady = false
    keep()
    hoverLoad?.cancel()
    hoverLoad = undefined
    animation.move()
    if (!state.previewId) return
    state.previewId = undefined
    state.previewChanged.Fire()
  }

  function leave() {
    if (pressed) return close()
    dismissedAt = undefined
    keep()
    closing = task.delay(0.14, () => {
      closing = undefined
      close()
    })
  }

  // Offsets are relative to the center so loading more ticks cannot move a
  // stationary pointer. Map the first and last tick centers to the endpoints.
  function ratioAt(offset, height, count) {
    return Math.max(0, Math.min(1, 0.5 + offset / (height - height / count)))
  }

  function preview(id, offset, height, count) {
    if (!id || !state.positions.has(id)) return close()
    keep()
    if (state.previewOffset === offset && state.previewId === id) return
    animation.move(ratioAt(offset, height, count) * (count - 1))
    const same = id === state.previewId
    state.previewOffset = offset
    state.previewId = id
    state.previewChanged.Fire()
    if (same) return
    state.previewReady = false
    hoverLoad?.cancel()
    // Only request original replies once the pointer settles on a prompt.
    hoverLoad = task.delay(pressed ? 0.18 : 0.08, () => {
      hoverLoad = undefined
      if (state.previewId !== id) return
      state.previewReady = true
      state.demand(id)
    })
  }

  function hover(offset, height, count) {
    if (pressed || dismissedAt === offset) return
    dismissedAt = undefined
    if (state.previewId && state.previewOffset === offset) return keep()
    const index = indexAt(ratioAt(offset, height, count), state.rows.length)
    preview(state.rows[index]?.id, offset, height, count)
  }

  function drag(event, height, count) {
    if (event.cancelled) return close()
    const offset = event.y - height / 2
    if (event.phase === "down") {
      // Row arrays are snapshots. Keep the same scale through pagination and
      // streaming, and resolve the selected ID against the live map on release.
      const rows = state.rows
      const visible = state.previewOffset === offset ? state.positions.get(state.previewId) : undefined
      const index = visible ?? indexAt(ratioAt(offset, height, count), rows.length)
      pressed = { offset, rows, index, height, count, fine: event.shift, dragging: false }
      env.Layout.Focus("history-rail")
      return preview(rows[index]?.id, offset, height, count)
    }
    if (!pressed) return
    const delta = offset - pressed.offset
    if (pressed.dragging || Math.abs(delta) > 3) {
      pressed.dragging = true
      const { rows, index, fine } = pressed
      const next = fine
        ? Math.max(0, Math.min(rows.length - 1, index + Math.trunc(delta / 4)))
        : indexAt(ratioAt(offset, pressed.height, pressed.count), rows.length)
      preview(rows[next].id, offset, height, count)
    }
    if (pressed && event.phase === "up") jump(state.previewId)
  }

  function jump(id) {
    close()
    if (!state.positions.has(id) || !state.current(env.Sessions.Routed())) return
    if (env.Timeline.ScrollToMessage(state.route.id, id, { highlight: true })) {
      state.position.follow()
      state.activate(id)
      state.changed.Fire()
    }
  }

  function key(name) {
    if (name === "Escape") return close()
    const current = state.positions.get(state.activeId) ?? 0
    const last = state.rows.length - 1
    const index = {
      ArrowUp: current - 1,
      ArrowDown: current + 1,
      Home: 0,
      End: last,
      PageUp: current - 10,
      PageDown: current + 10,
    }[name]
    if (index !== undefined) jump(state.rows[Math.max(0, Math.min(index, last))]?.id)
  }

  function setVisible(visible) {
    if (state.railVisible === visible) return
    state.railVisible = visible
    close()
    state.changed.Fire()
  }

  state.preferences.rail.Changed.Connect(setVisible)

  function toggle() {
    setVisible(!state.railVisible)
    state.preferences.rail.Set(state.railVisible)
  }

  return { keep, leave, hover, drag, jump, key, close, toggle }
}

module.exports = { createNavigation, indexAt }
