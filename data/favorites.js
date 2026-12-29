// 1.3 records have no name, tags or note. Read them without rewriting the store.
function parseTags(value) {
  const seen = new Set()
  const tags = []
  for (const part of value.split(/[,，、;；\n]/)) {
    const tag = part.trim().replace(/^#+/, "").trim().replace(/\s+/g, " ")
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    tags.push(tag)
    seen.add(key)
  }
  return tags
}

function search(items, query) {
  const terms = query.toLowerCase().match(/#"[^"]+"|\S+/g)
  if (!terms) return items
  return items.filter((item) => {
    const tags = (item.tags || []).map((tag) => tag.toLowerCase())
    const text = [item.name, item.excerpt, item.note, item.title, item.folder, item.serverId, ...tags]
      .join(" ").toLowerCase()
    return terms.every((term) => {
      if (!term.startsWith("#")) return text.includes(term)
      const tag = term.slice(1).replace(/^"|"$/g, "")
      return tags.includes(tag)
    })
  })
}

// Keep the newest project's group first. Same-named folders can belong to
// different servers or projects, and a worktree can have a different folder.
function groupProjects(items) {
  const groups = new Map()
  for (const item of items) {
    const id = JSON.stringify([item.serverId, item.project])
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(item)
  }
  const rows = []
  for (const [id, group] of groups) {
    const first = group[0]
    rows.push({ group: id, label: first.folder || first.project, server: first.serverId, count: group.length })
    for (const item of group) rows.push(item)
  }
  return rows
}

module.exports = { parseTags, search, groupProjects }
