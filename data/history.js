const metrics = require("./metrics")
const excerptLimit = 600

// Retain a bounded excerpt without splitting a UTF-16 surrogate pair.
function excerpt(text) {
  if (text.length <= excerptLimit) return text
  const last = text.charCodeAt(excerptLimit - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? excerptLimit - 1 : excerptLimit)
}

// Discard tool output, reasoning, file contents and provider metadata before retaining a page.
function compact(message) {
  const base = { id: message.id, type: message.type }
  if (message.type === "user") {
    return { ...base, text: excerpt((message.text || "").trim()), created: message.time.created }
  }
  if (message.type === "assistant") {
    let text = ""
    for (const part of message.content) {
      if (part.type !== "text") continue
      // A heading or fence in a new part needs a block boundary. Four leading
      // spaces or a tab can start an indented code block.
      const block = part.text.trimEnd().replace(/^(?:[ \t]*\r?\n)+/, "")
      if (!block) continue
      const value = block.startsWith("    ") || block.startsWith("\t") ? block : block.trimStart()
      text += (text ? "\n\n" : "") + value
      if (text.length >= excerptLimit) break
    }
    return {
      ...base,
      text: excerpt(text),
      completed: message.time.completed,
      context: metrics.snapshot(message),
      failed: !!message.error,
    }
  }
  if (message.type === "compaction") return { ...base, completed: message.status === "completed" }
  if (message.type === "idle") return { ...base, outcome: message.outcome }
  return base
}

function entry(id, text, createdAt) {
  return { id, user: { messageId: id, text, createdAt }, steps: 0, status: "pending", compacted: false }
}

// Keep individual step IDs for active-anchor lookup, including steps that have no public text.
function summarize(messages, busy, atStart, windowStart, observed, rows, needsBaseline) {
  const first = rows.length
  const prior = rows[first - 1]
  let current
  let compressed = false
  // Replay the gap after the previous idle marker as well. A compaction
  // there belongs to the next prompt.
  for (let i = prior?.end ?? 0; i < messages.length; i++) {
    const message = messages[i]
    if (current) current.end = message.type === "user" || message.type === "shell" ? i : i + 1
    if (message.type === "user") {
      current = entry(message.id, message.text, message.created)
      current.start = i
      current.end = i + 1
      current.ids = []
      current.compacted = compressed
      compressed = false
      rows.push(current)
    } else if (message.type === "idle" || message.type === "shell") {
      if (current && message.outcome === "failed") current.status = "failed"
      if (current && message.outcome === "interrupted") current.status = "interrupted"
      current = undefined
    } else if (message.type === "compaction" && message.completed) {
      if (current) current.compacted = true
      else compressed = true
    } else if (current && message.type === "assistant") {
      current.ids.push(message.id)
      current.steps++
      current.status = message.failed ? "failed" : "completed"
      if (message.text) {
        current.assistant = { messageId: message.id, text: message.text, completedAt: message.completed }
      }
    }
  }
  if (current && busy) current.status = "running"
  // Manual compaction can follow the last idle marker, without another prompt.
  if (compressed && rows.length) {
    rows[rows.length - 1].compacted = true
    rows[rows.length - 1].end = messages.length
  }
  if (needsBaseline) rows[first].needsBaseline = true
  let previous = prior?.context
  for (let i = first; i < rows.length; i++) {
    const row = rows[i]
    if (row.status === "running") continue
    const latest = i === rows.length - 1
    const usage = metrics.reading(messages, row, atStart, (latest && windowStart) || observed?.get(row.id))
    row.context = metrics.compare(usage, previous, atStart && i === 0)
    previous = row.context
    if (row.needsPrevious && rows[i + 1]) rows[i + 1].needsBaseline = true
  }
  if (!atStart && !first && rows.length) rows[0].needsPrevious = true
}

// The reader keeps earlier pages by reference, but the server reissues the
// latest page. A matching message ID alone does not guarantee unchanged usage.
function canResume(cache, messages, atStart, last) {
  if (
    !last ||
    cache.atStart !== atStart ||
    messages[last.start]?.id !== last.id ||
    messages[last.start].type !== "user"
  )
    return false
  if (cache.messages === messages) return true
  for (let i = 0; i < last.start; i++) {
    const a = cache.messages[i]
    const b = messages[i]
    if (a === b) continue
    if (
      a.id !== b.id ||
      a.type !== b.type ||
      a.text !== b.text ||
      a.created !== b.created ||
      a.completed !== b.completed ||
      a.failed !== b.failed ||
      a.outcome !== b.outcome ||
      !sameUsage(a.context, b.context)
    )
      return false
  }
  return true
}

// A Timeline summary merges all steps. Keep it separate from the last public reply
// and only display it as a labelled fallback when the original messages are unavailable.
function partialRow(turn, reply, old) {
  const text = excerpt((turn.text || "").trim())
  const summary = reply?.text ? excerpt(reply.text) : undefined
  const status = !reply ? "pending" : reply.completed ? "completed" : "running"
  const steps = reply ? reply.steps : 0
  if (
    old?.partial &&
    old.id === turn.messageId &&
    old.user.text === text &&
    old.user.createdAt === turn.timestamp &&
    old.summary === summary &&
    old.status === status &&
    old.steps === steps &&
    old.ids[0] === reply?.messageId
  )
    return old
  const row = entry(turn.messageId, text, turn.timestamp)
  row.partial = true
  row.ids = reply ? [reply.messageId] : []
  row.steps = steps
  row.status = status
  if (summary) row.summary = summary
  return row
}

// One mutable cache per routed session. The position map is live, while row
// arrays remain snapshots for virtual-list callbacks from a previous render.
function buildIndex(turns, messages, busy, atStart, windowStart, observed, cache = {}) {
  const last = cache.details?.[cache.details.length - 1]
  const resume = canResume(cache, messages, atStart, last)
  const details = resume ? cache.details : []
  const byId = resume ? cache.byId : new Map()
  if (resume) {
    details.pop()
    byId.delete(last.id)
  }
  const firstChanged = details.length
  summarize(messages, busy, atStart, windowStart, observed, details, resume && last.needsBaseline)
  for (let i = firstChanged; i < details.length; i++) byId.set(details[i].id, details[i])
  const old = cache.rows || []
  const positions = cache.positions || new Map()
  const timeline = []
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]
    if (turn.role !== "user") continue
    const row = byId.get(turn.messageId)
    if (row) timeline.push(row)
    else {
      const next = turns[i + 1]
      const previous = old[positions.get(turn.messageId)]
      timeline.push(partialRow(turn, next?.role === "assistant" ? next : undefined, previous))
    }
  }

  // Both sources are contiguous windows ending at the newest prompt. Join by identity,
  // never by timestamp (several prompts can arrive in the same millisecond).
  const first = timeline.length ? details.findIndex((row) => row.id === timeline[0].id) : -1
  const rows = first >= 0 ? details.slice(0, first).concat(timeline) : timeline.length ? timeline : details.slice()
  let stable = 0
  while (stable < rows.length && old[stable] === rows[stable]) stable++
  for (let i = stable; i < old.length; i++) {
    positions.delete(old[i].id)
    for (const id of old[i].ids) positions.delete(id)
  }
  for (let i = stable; i < rows.length; i++) {
    const row = rows[i]
    positions.set(row.id, i)
    for (const id of row.ids) positions.set(id, i)
  }
  Object.assign(cache, { rows, positions, details, byId, messages, atStart })
  return { rows, positions, stable }
}

// Compare only visible fields. Serializing the full history for each stream tick
// also copies thousands of step IDs and preview strings that never changed.
function sameRow(a, b) {
  if (
    !a ||
    a.id !== b.id ||
    a.steps !== b.steps ||
    a.status !== b.status ||
    a.user.text !== b.user.text ||
    a.user.createdAt !== b.user.createdAt ||
    a.assistant?.text !== b.assistant?.text ||
    a.summary !== b.summary ||
    a.compacted !== b.compacted ||
    a.partial !== b.partial
  )
    return false
  return sameUsage(a.context, b.context)
}

function sameUsage(x, y) {
  if (!x || !y) return x === y
  return (
    x.carried === y.carried &&
    x.empty === y.empty &&
    x.input === y.input &&
    x.output === y.output &&
    x.reasoning === y.reasoning &&
    x.cacheRead === y.cacheRead &&
    x.cacheWrite === y.cacheWrite &&
    x.previous === y.previous &&
    x.baseline === y.baseline
  )
}

module.exports = { compact, buildIndex, sameRow }
