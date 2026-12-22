// Keep all formatting inline so the host can truncate the whole reply as one paragraph.
function singleLine(text) {
  return text.replace(/\s+/g, " ").trim()
}

function inline(items, text) {
  // Link labels are part of the jump target, never separate clickable links.
  const tokens = /`([^`]+)`|!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*/g
  let start = 0
  let match
  while ((match = tokens.exec(text))) {
    if (match.index > start) items.push(text.slice(start, match.index))
    const [, code, label, bold, strong, emphasis] = match
    if (code) items.push({ text: code, mono: true })
    else if (label !== undefined) items.push(label)
    else if (emphasis) items.push({ text: emphasis, italic: true })
    else items.push({ text: bold || strong, weight: "medium" })
    start = match.index + match[0].length
  }
  if (start < text.length) items.push(text.slice(start))
}

function replySummary(source) {
  const items = []
  let fence = ""
  let previousHeading = false
  let punctuated = false
  for (const raw of source.split("\n")) {
    let line = singleLine(raw)
    if (!line) continue
    if (fence) {
      if (line.startsWith(fence)) fence = ""
      else {
        items.push({ text: (items.length ? " " : "") + line, mono: true })
        previousHeading = false
        punctuated = false
      }
      continue
    }
    if (line.startsWith("```") || line.startsWith("~~~")) {
      fence = line.slice(0, 3)
      continue
    }
    line = line.replace(/^(?:> *)+/, "")
    if (/^(?:-{3,}|_{3,}|\*{3,}|={3,}|[|: -]*\|[|: -]*)$/.test(line)) continue
    const marker = /^(?:#{1,6}|[-*+]|\d+[.)]) /.exec(line)
    if (marker) line = line.slice(marker[0].length)
    line = line.replace(/^\| | \|$/g, "").trim()
    if (!line) continue
    const separate = !punctuated && (previousHeading || marker || line.includes(" | "))
    if (items.length) items.push(separate ? " · " : " ")
    inline(items, line)
    previousHeading = marker?.[0].startsWith("#")
    punctuated = /[。！？：；，、.!?:;,]$/.test(line)
  }
  return items
}

// Share parsed spans between the list and the rail. Keep only the latest
// excerpt per prompt, with a bounded working set for long conversations.
function createSummaryCache(limit = 128) {
  const entries = new Map()
  return (id, source) => {
    if (!source) return []
    const hit = entries.get(id)
    if (hit?.source === source) return hit.items
    if (!hit && entries.size >= limit) entries.delete(entries.keys().next().value)
    const items = replySummary(source)
    entries.set(id, { source, items })
    return items
  }
}

module.exports = { replySummary, singleLine, createSummaryCache }
