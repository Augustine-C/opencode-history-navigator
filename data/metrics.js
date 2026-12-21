// Desktop 2.6.6 initially holds 20 messages. Older turns are replayed as if
// opened at that point. The live turn can have a larger window after scrolling.
const initialWindow = 20

function snapshot(message) {
  const usage = message.tokens
  if (!usage?.cache) return
  const values = [usage.input, usage.output, usage.reasoning, usage.cache.read, usage.cache.write]
  if (!values.every((value) => Number.isFinite(value) && value >= 0)) return
  return {
    total: values.reduce((sum, value) => sum + value, 0),
    input: usage.input,
    output: usage.output,
    reasoning: usage.reasoning,
    cacheRead: usage.cache.read,
    cacheWrite: usage.cache.write,
  }
}

// Mirror the header's three outcomes. A zero-valued report is a measurement.
// A completed compaction hides every earlier report, even one in the same turn.
function reading(messages, row, atStart, windowStart) {
  for (let i = row.end - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.type === "compaction" && message.completed) return
    if (message.context) {
      if (i < row.start) return { ...message.context, carried: true }
      return message.context
    }
    if (windowStart ? message.id === windowStart : row.end - i === initialWindow) return { total: 0, empty: true }
  }
  if (!atStart) {
    // An older page can still supply either a report or a compaction boundary.
    row.needsPrevious = true
    return
  }
  return { total: 0, empty: true }
}

function compare(current, previous, first) {
  if (!current) return
  if (first) return { ...current, baseline: "initial" }
  if (!previous) return current
  return { ...current, previous: previous.total, delta: current.total - previous.total }
}

module.exports = { snapshot, reading, compare }
