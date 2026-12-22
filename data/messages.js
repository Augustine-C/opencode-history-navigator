const { compact } = require("./history")

// One reader per routed session. A revision of the tail can overlap an older page.
// Retain the prefix only when the server confirms continuity with a shared ID.
function createReader(server, session) {
  const path = "/api/session/" + server.EncodeUri(session.id)
  const options = { server: session.serverId, directory: session.directory, timeout: 10 }
  let messages = []
  let cursor
  let start = false
  let disposed = false
  let revert

  async function get(url) {
    const res = await server.RequestAsync("GET", url, null, options)
    if (!res.ok || !res.json || res.json.data == null) throw new Error("History read failed")
    return res.json
  }

  async function read(older, wanted = () => true) {
    const extend = older && !!cursor
    const boundary = extend ? revert : (await get(path)).data.revert?.messageID
    if (disposed || !wanted()) return false
    const query = extend ? "cursor=" + server.EncodeUri(cursor) : "order=desc"
    const page = await get(path + "/message?limit=100&" + query)
    if (disposed) return
    const next = page.cursor?.next
    const atStart = !page.data.length || !next || (extend && cursor === next)
    const batch = page.data.map(compact).reverse()
    if (extend) {
      const known = new Set(messages.map((message) => message.id))
      messages = batch.filter((message) => !known.has(message.id)).concat(messages)
    } else {
      const overlap = batch.length && boundary === revert ? messages.findIndex((m) => m.id === batch[0].id) : -1
      messages = overlap >= 0 ? messages.slice(0, overlap).concat(batch) : batch
      if (overlap >= 0) return true
    }
    revert = boundary
    start = atStart
    cursor = atStart ? undefined : next
    return true
  }

  return {
    read,
    dispose() {
      disposed = true
      messages = []
    },
    get start() {
      return start
    },
    visible() {
      if (!revert) return messages
      const end = messages.findIndex((message) => message.id === revert)
      // Descending pages may not have reached the staged revert yet.
      return end < 0 ? [] : messages.slice(0, end)
    },
  }
}

module.exports = { createReader }
