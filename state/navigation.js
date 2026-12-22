function indexAt(ratio, count) {
  if (!count) return -1
  return Math.round(Math.max(0, Math.min(1, ratio)) * (count - 1))
}

function createNavigation(env, state, animation) {
  let pressed
  let hoverRatio
  let closing
  let hoverLoad

  function keep() {
    closing?.cancel()
    closing = undefined
  }

  function close() {
    pressed = undefined
    hoverRatio = undefined
    keep()
    hoverLoad?.cancel()
    hoverLoad = undefined
    animation.move()
    if (!state.previewId) return
    state.previewId = undefined
    state.previewChanged.Fire()
  }

  function leave() {
    keep()
    closing = task.delay(0.14, () => {
      closing = undefined
      close()
    })
  }

  function hover(ratio, count) {
    keep()
    hoverRatio = ratio
    animation.move(ratio * (count - 1))
    const id = state.rows[indexAt(ratio, state.rows.length)]?.id
    if (id === state.previewId) return
    state.previewId = id
    state.previewChanged.Fire()
    hoverLoad?.cancel()
    hoverLoad = task.delay(0.08, () => {
      hoverLoad = undefined
      if (state.previewId === id) state.demand(id)
    })
  }

  function press(y, ratio) {
    // A page can arrive between hover, press and release. Keep the prompt the user saw.
    const id =
      hoverRatio === ratio && state.previewId ? state.previewId : state.rows[indexAt(ratio, state.rows.length)]?.id
    pressed = { y, id }
    env.Layout.Focus("history-rail")
  }

  function release(y) {
    const down = pressed
    pressed = undefined
    if (down && Math.abs(y - down.y) <= 3) jump(down.id)
  }

  function jump(id) {
    if (!state.positions.has(id) || !state.current(env.Sessions.Routed())) return
    close()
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

  return { keep, leave, hover, press, release, jump, key, close, toggle }
}

module.exports = { createNavigation, indexAt }
