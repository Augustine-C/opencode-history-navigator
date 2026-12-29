const { basename } = require("../data/projects")

function label(text) {
  const chars = Array.from((text || "").slice(0, 512).replace(/\s+/g, " ").trim())
  return chars.length > 72 ? chars.slice(0, 71).join("") + "…" : chars.join("")
}

function key(item) {
  return JSON.stringify([item.serverId, item.sessionId, item.messageId])
}

function project(session) {
  return session.projectId || session.directory || session.id
}

function createFavorites(env, state) {
  const { Store, Sessions, Timeline, I18n, System, ctx } = env
  const toast = ctx.GetService("Toast")
  const saved = Store.Value("favorites", [])
  const changed = ctx.CreateSignal()
  const t = (id) => I18n.T("favorites." + id)
  let items = saved.Get()
  let scope = "all"
  let ids = new Set()

  function index() {
    const route = Sessions.Routed()
    ids = new Set(items.filter((item) =>
      item.serverId === route?.serverId && item.sessionId === route?.id
    ).map((item) => item.messageId))
  }

  saved.Changed.Connect((entries) => {
    items = entries
    index()
    state.revision++
    changed.Fire()
    state.changed.Fire()
  })

  function remove(item) {
    const id = key(item)
    saved.Set(saved.Get().filter((entry) => key(entry) !== id))
  }

  function toggle(session, messageId, text, role) {
    const item = { serverId: session.serverId, sessionId: session.id, messageId }
    const all = saved.Get()
    const id = key(item)
    if (all.some((entry) => key(entry) === id)) return remove(item)
    saved.Set([{
      ...item,
      project: project(session),
      folder: basename(session.directory || ""),
      title: label(session.title),
      excerpt: label(text),
      role,
      created: System.Now(),
    }, ...all])
  }

  function list() {
    const session = Sessions.Routed()
    if (scope === "all") return items
    if (!session) return []
    return items.filter((item) => item.serverId === session?.serverId &&
      (scope === "session" ? item.sessionId === session.id : item.project === project(session)))
  }

  function open(item) {
    const session = Sessions.Routed()
    if (session?.serverId !== item.serverId) return toast.Info(t("server"))
    if (!Timeline.ScrollToMessage(item.sessionId, item.messageId, { highlight: true })) {
      return toast.Info(t("unavailable"))
    }
    if (session.id === item.sessionId) {
      state.position.follow()
      state.activate(item.messageId)
    }
  }

  function show(next) {
    state.showFavorites = next
    state.changed.Fire()
  }

  return {
    t, key, index, toggle, remove, open, list, show, changed,
    has: (id) => ids.has(id),
    current: () => ids,
    scope: () => scope,
    filter(next) {
      scope = next
      changed.Fire()
    },
  }
}

module.exports = { createFavorites }
