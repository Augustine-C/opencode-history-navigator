const { buildIndex, sameRow } = require("../data/history")
const { createPreferences } = require("./preferences")
const { createReader } = require("../data/messages")
const { createSummaryCache } = require("../ui/summary")

function createStore(env) {
  const { ctx, Sessions, Timeline, Server, System } = env
  const changed = ctx.CreateSignal()
  const preferences = createPreferences(env.Store)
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
    previewOffset: undefined,
    previewReady: false,
    preferences,
    railVisible: preferences.rail.Get() !== false,
    loading: false,
    error: false,
    start: false,
  }

  // Scope async work to the reader itself. A stale request can finish after a tab/server
  // switch but can never publish its result into a different reader.
  let cache
  let reader
  let timer
  let dirty = false
  let wanted
  let mobile = false
  let retryOlder = false
  let lastUpdate = -Infinity
  let lastRead = -Infinity
  let anchor
  let busy
  let windowStart
  let history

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
    const index = buildIndex(turns, reader.visible(), session.busy, reader.start, windowStart, history.observed, cache)
    // Keep the actual header window of a finished turn when a new prompt arrives.
    // Replaying it with a fresh 20-message window could change the next delta.
    const latest = index.rows[index.rows.length - 1]
    if (!session.busy && latest && latest.status !== "running" && latest.status !== "pending") {
      history.observe(latest.id, windowStart)
    }
    const old = state.rows
    const versions = state.versions
    let structure = old.length !== index.rows.length
    for (let i = index.stable; i < index.rows.length; i++) {
      const row = index.rows[i]
      if (old[i]?.id !== row.id) structure = true
      if (!sameRow(old[i], row)) versions[i] = (versions[i] || 0) + 1
    }
    versions.length = index.rows.length
    if (structure) state.revision++
    mobile = false
    state.rows = index.rows
    state.positions = index.positions
    state.start = reader.start
    const target = state.position.target()
    if (target && state.start && !state.positions.has(target)) state.position.follow()
    const active = state.positions.get(anchor) ?? state.positions.get(state.activeId)
    state.activeId = state.rows[active ?? state.rows.length - 1]?.id
    if (!state.positions.has(state.previewId)) state.previewId = undefined
    changed.Fire()
  }

  // Switching tabs or folding the pane does not close History. Check again
  // when delayed work runs, even if the last focus event was ours.
  function panelVisible() {
    if (state.showFavorites || !preferences.panel.Get()) return false
    if (env.Layout.Narrow()) return mobile
    return state.route && env.Layout.PanelState("history", state.route.id) === "visible"
  }

  // PanelState describes the desktop tab even when More → History is on
  // screen. Only an active mobile render can request details for this snapshot.
  function panelRendered(placement) {
    mobile = placement === "mobile"
    // Expanding a folded pane may restore the tab without another focus event.
    if (state.error || state.loading || !panelVisible()) return
    if (lastRead !== -Infinity && !needsOlder()) return
    const rows = state.rows
    task.defer(() => {
      if (rows === state.rows) demand(state.position.target() || wanted || state.activeId)
    })
  }

  function wantsDetails() {
    return (state.previewReady && !!state.previewId) || panelVisible()
  }

  // Only fetch older pages while a visible row or the hover target needs them.
  function needsOlder() {
    if (reader.start) return false
    const panel = panelVisible()
    const target = panel && state.position.target()
    if (target && !state.positions.has(target)) return true
    return (state.previewReady && incomplete(state.previewId)) || (panel && (incomplete(target) || incomplete(wanted)))
  }

  function incomplete(id) {
    const row = id && state.rows[state.positions.get(id)]
    return row && (row.partial || row.needsPrevious || row.needsBaseline)
  }

  function load(older) {
    if (!reader || state.loading || !Server.IsLive() || !wantsDetails()) return
    const owner = reader
    retryOlder = older
    state.loading = true
    if (state.error) state.revision++
    state.error = false
    if (!older) {
      timer?.cancel()
      timer = undefined
      dirty = false
      lastRead = System.Now()
    }
    changed.Fire()
    task.spawn(async () => {
      try {
        const loaded = await owner.read(older, wantsDetails)
        if (reader === owner) {
          if (!loaded) lastRead = -Infinity
          publish()
        }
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
      mobile = false
      if (Server.IsLive() && wantsDetails()) load(false)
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
    if (!reader || !wantsDetails()) return
    if (!state.previewId) wanted = id
    if (state.error || state.loading) return
    if (lastRead === -Infinity) load(false)
    else if (needsOlder()) load(true)
  }

  function route(session) {
    timer?.cancel()
    timer = undefined
    dirty = false
    lastRead = -Infinity
    wanted = undefined
    mobile = false
    busy = session?.busy
    history = session ? preferences.open(session.id) : undefined
    cache = {}
    reader?.dispose()
    reader = session ? createReader(Server, session) : undefined
    Object.assign(state, {
      route: session && { id: session.id, serverId: session.serverId },
      activeId: undefined,
      previewId: undefined,
      position: history?.position,
      summary: createSummaryCache(),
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
    if (panelVisible()) demand(state.position.target() || state.activeId)
  }

  return Object.assign(state, {
    activate,
    current,
    routeTo: route,
    refresh,
    sessionChanged,
    panelRendered,
    demand,
    load,
    retry: () => load(retryOlder),
  })
}

module.exports = { createStore }
