const { parseTags, search } = require("../data/favorites")
const { basename } = require("../data/projects")

function label(text) {
  const chars = []
  let space = false
  for (const char of text || "") {
    if (/\s/.test(char)) {
      space = chars.length > 0
      continue
    }
    if (space) chars.push(" ")
    space = false
    chars.push(char)
    if (chars.length > 72) return chars.slice(0, 71).join("") + "…"
  }
  return chars.join("")
}

function key(item) {
  return JSON.stringify([item.serverId, item.sessionId, item.messageId])
}

function unchanged(current, original) {
  return current && current.created === original.created && current.name === original.name &&
    current.note === original.note && JSON.stringify(current.tags) === JSON.stringify(original.tags)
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
  let selected = new Map()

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
    const input = fields.tags.Text()
    const tags = editing.tags && input === editing.tags.join(", ") ? editing.tags : parseTags(input)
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
    if (!unchanged(current, editing)) return toast.Info(t("conflict"))
    latest[index] = { ...current, name, tags, note }
    saved.Set(latest)
    edit()
  }

  function index() {
    const route = Sessions.Routed()
    selected = new Map(items.filter((item) =>
      item.serverId === route?.serverId && item.sessionId === route?.id
    ).map((item) => [item.messageId, item]))
    changed.Fire()
  }

  saved.Changed.Connect((entries) => {
    items = entries
    index()
    state.revision++
    state.changed.Fire()
  })

  function remove(item) {
    const id = key(item)
    const all = saved.Get()
    const current = all.find((entry) => key(entry) === id)
    if (!current) return
    if (!unchanged(current, item)) return toast.Info(t("conflict"))
    saved.Set(all.filter((entry) => key(entry) !== id))
  }

  function add(session, messageId, text, role) {
    const item = { serverId: session.serverId, sessionId: session.id, messageId }
    const all = saved.Get()
    const id = key(item)
    if (all.some((entry) => key(entry) === id)) return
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

  // Old records can contain a directory instead of the now-known project ID.
  // Resolve each session once per view, keeping persisted records intact.
  function list() {
    const session = Sessions.Routed()
    let matches = search(items, query.Text())
    if (scope !== "all") {
      if (!session) return []
      matches = matches.filter((item) => item.serverId === session.serverId &&
        (scope === "project" || item.sessionId === session.id))
    }
    if (scope !== "project" && !grouped.Get()) return matches
    const projects = new Map()
    const resolved = matches.map((item) => {
      const id = JSON.stringify([item.serverId, item.sessionId])
      if (!projects.has(id)) {
        const live = session?.serverId === item.serverId && session.id === item.sessionId
          ? session : Sessions.Get(item.sessionId, item.serverId)
        projects.set(id, live && project(live))
      }
      const value = projects.get(id)
      return value && value !== item.project ? { ...item, project: value } : item
    })
    return scope === "project" ? resolved.filter((item) => item.project === project(session)) : resolved
  }

  Sessions.Changed.Connect(() => {
    if (state.showFavorites && (scope === "project" || grouped.Get())) changed.Fire()
  })

  // Desktop acknowledges the request before paging. A missing message can
  // finish silently, so preserve the manual reading position until confirmed.
  let pending
  function cancelJump() {
    pending?.timeout.cancel()
    pending = undefined
  }

  function confirmJump(id) {
    if (!pending || id !== pending.id || state.position !== pending.position) return
    cancelJump()
    state.position.follow()
    state.activate(id)
  }

  Timeline.ActiveMessageChanged.Connect(confirmJump)
  Sessions.RoutedChanged.Connect(cancelJump)

  function open(item) {
    cancelJump()
    const session = Sessions.Routed()
    if (session?.serverId !== item.serverId) return toast.Info(t("server"))
    if (!Timeline.ScrollToMessage(item.sessionId, item.messageId, { highlight: true })) {
      return toast.Info(t("unavailable"))
    }
    if (session.id === item.sessionId && state.position) {
      pending = { id: item.messageId, position: state.position, timeout: task.delay(10, cancelJump) }
      confirmJump(Timeline.ActiveMessage())
    }
  }

  function show(next) {
    if (!next) cancelJump()
    state.showFavorites = next
    state.changed.Fire()
  }

  return {
    t, key, index, add, remove, open, list, show, changed,
    query, fields, grouped, edit, save,
    editing: () => editing,
    get: (id) => selected.get(id),
    current: () => selected.keys(),
    scope: () => scope,
    filter(next) {
      scope = next
      changed.Fire()
    },
  }
}

module.exports = { createFavorites }
