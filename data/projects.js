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

function currentProject(projects, directory, location) {
  const key = pathKey(directory)
  const list = Array.isArray(projects)
    ? projects.filter((p) => typeof p?.canonical === "string" && p.canonical && p.time?.archived == null)
    : []
  // Manually created worktrees may only be known to the location endpoint.
  const ref = pathKey(location?.directory) === key ? location?.project : undefined
  const project =
    list.find((p) => pathKey(p.canonical) === key) ||
    list.find((p) => p.sandboxes?.some((d) => pathKey(d) === key)) ||
    (ref?.id && (list.find((p) => p.id === ref.id) || ref))
  const root = project?.canonical
  return {
    id: project?.id,
    name: project?.name?.trim() || basename(root || directory),
    git: project?.vcs === "git",
    path: directory,
    root: pathKey(root) === key ? undefined : root,
  }
}

function countChats(sessions, row) {
  const key = pathKey(row.path)
  return sessions.filter(
    (s) => !s.parentId && (row.id && s.projectId ? s.projectId === row.id : pathKey(s.directory) === key),
  ).length
}

module.exports = { wrapPath, basename, currentProject, countChats }
