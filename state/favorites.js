const { parseTags, search } = require("../data/favorites")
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
  const grouped = Store.Value("favoritesByProject", false)
  const query = ctx.CreateEditor("")
  const fields = { name: ctx.CreateEditor(""), tags: ctx.CreateEditor(""), note: ctx.CreateEditor("") }
  let editing
  let items = saved.Get()
  let scope = "all"
  let ids = new Set()

  query.Changed.Connect(() => changed.Fire())
  grouped.Changed.Connect(() => changed.Fire())

  function edit(item) {
    editing = item
    fields.name.SetText(item?.name || "")
    fields.tags.SetText((item?.tags || []).join(", "))
    fields.note.SetText(item?.note || "")
    changed.Fire()
  }

  function save() {
    if (!editing) return
    const name = fields.name.Text().trim()
    const tags = parseTags(fields.tags.Text())
    const note = fields.note.Text().trim()
    if (
      Array.from(name).length > 100 || Array.from(note).length > 2000 ||
      tags.length > 20 || tags.some((tag) => Array.from(tag).length > 32)
    ) return toast.Info(t("limits"))

    // Re-read the latest collection. Never resurrect a favorite removed by a
    // second window or overwrite a concurrent edit with a stale form.
    const latest = saved.Get().slice()
    const id = key(editing)
    const index = latest.findIndex((item) => key(item) === id)
    const current = latest[index]
    if (!current || current.created !== editing.created || current.name !== editing.name ||
        current.note !== editing.note || JSON.stringify(current.tags) !== JSON.stringify(editing.tags)) {
      return toast.Info(t("conflict"))
    }
    latest[index] = { ...current, name, tags, note }
    saved.Set(latest)
    edit()
  }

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
    const matches = search(items, query.Text())
    if (scope === "all") return matches
    if (!session) return []
    return matches.filter((item) => item.serverId === session.serverId &&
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
    query, fields, grouped, edit, save,
    editing: () => editing,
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
