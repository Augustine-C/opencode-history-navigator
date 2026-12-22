// Paths belong to the server, which can run a different OS from Desktop.
function pathKey(path) {
  if (!path || typeof path !== "string") return ""
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path)
  const key = windows ? path.replace(/\\/g, "/").toLowerCase() : path
  return key.replace(/\/+$/, "") || "/"
}

function basename(path) {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length && !/^[a-z]:$/i.test(parts[parts.length - 1]) ? parts[parts.length - 1] : path
}

// Rune wraps at word boundaries. Keep the original path intact for the clipboard.
function wrapPath(text) {
  return text.replace(/[^\\/\s]{20}|[\\/]/gu, "$&\u200b")
}

function projectRows(projects, directory) {
  const rows = []
  const seen = new Set()
  const key = pathKey(directory)
  let exact
  let sandbox
  for (const p of Array.isArray(projects) ? projects : []) {
    if (typeof p?.canonical !== "string" || !p.canonical || p.time?.archived != null) continue
    const root = pathKey(p.canonical)
    if (seen.has(root)) continue
    seen.add(root)
    const row = {
      id: p.id,
      name: p.name?.trim() || basename(p.canonical),
      path: p.canonical,
      git: p.vcs === "git",
      active: p.time?.active || 0,
    }
    if (root === key) exact = row
    else {
      if (p.sandboxes?.some((d) => pathKey(d) === key)) sandbox = row
      rows.push(row)
    }
  }
  rows.sort((a, b) => b.active - a.active)
  if (!directory) return { rows }
  const project = exact || sandbox
  return {
    current: {
      ...project,
      name: project?.name || basename(directory),
      path: directory,
      root: exact ? undefined : sandbox?.path,
    },
    rows,
  }
}

// A manually created Git worktree may be absent from the project's sandbox list.
function resolveLocation(current, rows, location) {
  const project = location?.project
  if (!project?.id || pathKey(location.directory) !== pathKey(current.path)) return current
  const row = rows.find((r) => r.id === project.id)
  const root = row?.path || project.canonical
  return {
    ...current,
    ...row,
    id: project.id,
    path: current.path,
    name: row?.name || (root ? basename(root) : current.name),
    root: pathKey(root) === pathKey(current.path) ? undefined : root,
  }
}

function countChats(sessions, row) {
  const key = pathKey(row.path)
  return sessions.filter(
    (s) => !s.parentId && (row.id && s.projectId ? s.projectId === row.id : pathKey(s.directory) === key),
  ).length
}

module.exports = { wrapPath, basename, projectRows, resolveLocation, countChats }
