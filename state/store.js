const { buildIndex, sameRow } = require("../data/history")
const { createReader } = require("../data/messages")

function createStore(env) {
  const { ctx, Sessions, Timeline, Server, System } = env
  const changed = ctx.CreateSignal()
  const state = {
    changed,
    previewChanged: ctx.CreateSignal(),
    route: undefined,
    rows: [],
    versions: [],
    positions: new Map(),
    revision: 0,
    activeId: undefined,
    previewId: undefined,
    following: true,
    railVisible: true,
    loading: false,
    error: false,
    start: false,
    panel: false,
  }

  // Scope async work to the reader itself. A stale request can finish after a tab/server
  // switch but can never publish its result into a different reader.
  let reader
  let timer
  let dirty = false
  let wanted
  let retryOlder = false
  let lastUpdate = -Infinity
  let lastRead = -Infinity
  let anchor
  let busy
  let windowStart
  const observed = new Map()

  function current(route) {
    return state.route && route && state.route.id === route.id && state.route.serverId === route.serverId
  }

  function activate(id) {
    anchor = id
    const row = state.rows[state.positions.get(id)]
    if (!row || state.activeId === row.id) return
    state.activeId = row.id
    changed.Fire()
  }

  function publish() {
    const session = Sessions.Routed()
    if (!current(session)) return
    lastUpdate = System.Now()
    const turns = Timeline.Turns(session.id)
    windowStart = session.windowStart
    const index = buildIndex(turns, reader.visible(), session.busy, reader.start, windowStart, observed)
    // Keep the actual header window of a finished turn when a new prompt arrives.
    // Replaying it with a fresh 20-message window could change the next delta.
    const latest = index.rows[index.rows.length - 1]
    if (!session.busy && windowStart && latest && !latest.partial) observed.set(latest.id, windowStart)
    const old = state.rows
    const versions = state.versions
    let structure = old.length !== index.rows.length
    state.versions = index.rows.map((row, i) => {
      if (old[i]?.id !== row.id) structure = true
      if (sameRow(old[i], row)) return versions[i]
      return (versions[i] || 0) + 1
    })
    if (structure) state.revision++
    state.rows = index.rows
    state.positions = index.positions
    state.start = reader.start
    const active = state.positions.get(anchor) ?? state.positions.get(state.activeId)
    state.activeId = state.rows[active ?? state.rows.length - 1]?.id
    if (!state.positions.has(state.previewId)) state.previewId = undefined
    changed.Fire()
  }

  // Only fetch older pages while a visible row or the hover target needs them.
  function needsOlder() {
    if (reader.start) return false
    const id = state.previewId || (state.panel && wanted)
    if (!id) return false
    const row = state.rows[state.positions.get(id)]
    return row && (row.partial || row.needsPrevious || row.needsBaseline)
  }

  function load(older) {
    if (!reader || state.loading || !Server.IsLive()) return
    const owner = reader
    retryOlder = older
    state.loading = true
    if (state.error) state.revision++
    state.error = false
    if (!older) {
      dirty = false
      lastRead = System.Now()
    }
    changed.Fire()
    task.spawn(async () => {
      try {
        await owner.read(older)
        if (reader === owner) publish()
      } catch {
        if (reader === owner) {
          state.error = true
          state.revision++
          publish()
        }
      } finally {
        if (reader === owner) {
          state.loading = false
          changed.Fire()
          if (!state.error && needsOlder()) {
            // Prepending can leave the oldest visible prompt unchanged across page boundaries.
            task.defer(() => {
              if (reader !== owner) return
              if (needsOlder()) load(true)
              else if (dirty) schedule()
            })
          } else if (dirty) schedule()
        }
      }
    })
  }

  function schedule() {
    if (!reader || state.loading || timer) return
    const delay = Sessions.Routed()?.busy ? Math.max(0, 1000 - (System.Now() - Math.max(lastRead, lastUpdate))) : 0
    const owner = reader
    timer = task.delay(delay / 1000, () => {
      timer = undefined
      if (owner !== reader) return
      if (Server.IsLive() && (state.panel || state.previewId)) load(false)
      else {
        // Keep rail positions up to date without reading raw steps in the background.
        lastRead = -Infinity
        dirty = false
        publish()
      }
    })
  }

  function refresh() {
    if (!reader) return
    dirty = true
    if (timer && !Sessions.Routed()?.busy) {
      timer.cancel()
      timer = undefined
    }
    schedule()
  }

  function sessionChanged(session) {
    // The busy flag can clear after the final timeline event.
    if (!current(session)) return
    if (busy === session.busy) {
      if (session.windowStart !== windowStart) publish()
      return
    }
    busy = session.busy
    refresh()
  }

  function demand(id) {
    if (state.panel && !state.previewId) wanted = id
    if (!reader || state.error || state.loading) return
    if (lastRead === -Infinity) load(false)
    else if (needsOlder()) load(true)
  }

  function route(session) {
    timer?.cancel()
    timer = undefined
    dirty = false
    lastRead = -Infinity
    wanted = undefined
    busy = session?.busy
    observed.clear()
    reader?.dispose()
    reader = session ? createReader(Server, session) : undefined
    Object.assign(state, {
      route: session && { id: session.id, serverId: session.serverId },
      activeId: undefined,
      previewId: undefined,
      following: true,
      panel: false,
      rows: [],
      versions: [],
      positions: new Map(),
      revision: state.revision + 1,
      error: false,
      loading: false,
      start: false,
    })
    anchor = session ? Timeline.ActiveMessage() : undefined
    if (!session) return changed.Fire()
    publish()
    // A restored, already visible panel may not receive another focus event.
    if (env.Layout.PanelState("history", session.id) === "visible") {
      state.panel = true
      demand(state.activeId)
    }
  }

  return Object.assign(state, {
    activate,
    current,
    routeTo: route,
    refresh,
    sessionChanged,
    demand,
    load,
    retry: () => load(retryOlder),
  })
}

module.exports = { createStore }
