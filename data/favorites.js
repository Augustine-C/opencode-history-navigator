// 1.3 records have no name, tags or note. Read them without rewriting the store.
function parseTags(value) {
  const seen = new Set()
  const tags = []
  for (const part of value.split(/[,，、;；\n]/)) {
    const tag = part.replace(/^[#\s]+/, "").trim().replace(/\s+/g, " ")
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    tags.push(tag)
    seen.add(key)
  }
  return tags
}

function formatTag(tag) {
  return "#" + (/[\s"\\]/.test(tag) ? JSON.stringify(tag) : tag)
}

function search(items, query) {
  const terms = query.match(/#"(?:\\.|[^"\\])*"|\S+/g)
  if (!terms) return items
  const words = []
  const required = []
  for (const term of terms) {
    if (!term.startsWith("#")) {
      words.push(term.toLowerCase())
      continue
    }
    let tag = term.slice(1)
    if (tag.startsWith('"')) {
      try {
        tag = JSON.parse(tag)
      } catch {
        // A partially typed quoted tag is not an exact match yet.
        return []
      }
    }
    required.push(tag.toLowerCase())
  }
  return items.filter((item) => {
    const tags = (item.tags || []).map((tag) => tag.toLowerCase())
    const text = [item.name, item.excerpt, item.note, item.title, item.folder, item.serverId, ...tags]
      .join(" ").toLowerCase()
    return required.every((tag) => tags.includes(tag)) && words.every((word) => text.includes(word))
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

module.exports = { formatTag, parseTags, search, groupProjects }
