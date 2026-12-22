import { describe, expect, test } from "bun:test"
import { buildIndex, compact, sameRow } from "../data/history"
import { createReader } from "../data/messages"
import { markerStyle } from "../state/animation"
import { indexAt } from "../state/navigation"

const user = (id: string) => ({ id, type: "user", text: id, time: { created: 123 } })
const reply = (id: string, input: number, text = id) => ({
  id,
  type: "assistant",
  time: { completed: 456 },
  content: [
    { type: "reasoning", text: "hidden" },
    { type: "tool", text: "tool result" },
    { type: "text", text },
  ],
  model: { providerID: "one", id: "model" },
  tokens: { input, output: 42, reasoning: 13, cache: { read: 123, write: 22 } },
})
const index = (messages: unknown[], busy = false, atStart = true) =>
  buildIndex([], messages.map(compact), busy, atStart)

describe("history", () => {
  test("keeps Markdown blocks distinct across public text parts", () => {
    const message = reply("a1", 100, "## Result\n\n- **Ready**")
    message.content.push(
      { type: "tool", text: "private" },
      { type: "text", text: "   " },
      { type: "text", text: "\r\n    run()" },
      { type: "text", text: "```js\nconst count = 1\n```" },
    )
    expect(compact(message).text).toBe("## Result\n\n- **Ready**\n\n    run()\n\n```js\nconst count = 1\n```")
  })

  test("a preview never sends half an emoji at the excerpt boundary to Markdown", () => {
    const prefix = "a".repeat(599)
    expect(compact(reply("a1", 100, prefix + "🍊")).text).toBe(prefix)
    expect(compact(reply("a2", 100, prefix.slice(1) + "🍊!")).text).toBe(prefix.slice(1) + "🍊")
  })

  test("last public reply and last usage may belong to different steps", () => {
    const data = index([
      user("a"),
      reply("1", 10),
      reply("2", 1200, " final "),
      reply("3", 1300, " "),
      { id: "idle", type: "idle", outcome: "succeeded" },
      user("b"),
      reply("4", 8000),
      reply("5", 2300),
    ])
    expect(data.rows[0].assistant).toEqual({ messageId: "2", text: "final", completedAt: 456 })
    expect(data.rows[0].steps).toBe(3)
    expect(data.rows[0].context).toMatchObject({ total: 1500, baseline: "initial" })
    expect(data.rows[1].context).toMatchObject({ total: 2500, delta: 1000, previous: 1500 })
    expect(data.positions.get("3")).toBe(0)
    expect(data.positions.get("5")).toBe(1)
    expect(JSON.stringify(data.rows)).not.toContain("hidden")
    expect(JSON.stringify(data.rows)).not.toContain("tool result")
  })

  test("shell, idle and consecutive human messages keep separate boundaries", () => {
    const data = index([
      user("a"),
      { type: "shell" },
      reply("orphan", 20),
      user("b"),
      user("c"),
      { type: "synthetic" },
      reply("ok", 500),
      { type: "idle", outcome: "interrupted" },
      reply("after", 200),
      user("d"),
      { type: "idle", outcome: "failed" },
    ])
    expect(data.rows.map((row: any) => [row.id, row.steps, row.status])).toEqual([
      ["a", 0, "pending"],
      ["b", 0, "pending"],
      ["c", 1, "interrupted"],
      ["d", 0, "failed"],
    ])
    expect(data.rows[2].assistant.text).toBe("ok")
    // Orphan steps affect the desktop meter but never enter a prompt's reply preview.
    expect(data.rows[1].assistant).toBeUndefined()
    expect(data.rows[2].context).toMatchObject({ previous: 220, total: 700, delta: 480 })
  })

  test("preserves signed deltas across compaction and provider or model changes", () => {
    const other = { ...reply("3", 80), model: { providerID: "two", id: "model" } }
    const { rows } = index(
      [
        user("a"),
        reply("1", 3000),
        { type: "idle" },
        { type: "compaction", status: "completed" },
        user("b"),
        reply("2", 300),
        user("c"),
        other,
        { type: "compaction", status: "failed" },
      ],
      false,
      false,
    )
    expect(rows[0].context.baseline).toBeUndefined()
    expect(rows[1].context.delta).toBe(-2700)
    expect(rows[1].compacted).toBe(true)
    expect(rows[2].compacted).toBe(false)
    expect(rows[2].context.baseline).toBeUndefined()
    expect(rows[2].context).toMatchObject({ previous: 500, total: 280, delta: -220 })
  })

  test("uses the empty meter before the first measurement and defers a running step", () => {
    const { rows } = index(
      [user("a"), { ...reply("1", 400), tokens: undefined }, user("b"), reply("2", 600, "x".repeat(1000))],
      true,
    )
    expect(rows[0].context).toMatchObject({ total: 0, empty: true, baseline: "initial" })
    expect(rows[1].context).toBeUndefined()
    expect(rows[1].status).toBe("running")
    expect(rows[1].assistant.text).toHaveLength(600)
  })

  test("matches the desktop snapshots for model changes, missing usage, and terminal compaction", () => {
    const missing = { ...reply("3", 0), tokens: undefined }
    const switched = { ...reply("2", 2840), model: { providerID: "two", id: "other" } }
    const { rows } = index([
      user("a"),
      reply("1", 2410),
      user("b"),
      switched,
      user("c"),
      missing,
      user("d"),
      reply("4", 3100),
      user("e"),
      reply("5", 3800),
      { type: "compaction", status: "completed" },
      { type: "idle" },
      user("f"),
      reply("6", 1100),
      user("g"),
      reply("7", 1200),
    ])
    expect(rows.map((row: any) => row.context?.total)).toEqual([2610, 3040, 3040, 3300, undefined, 1300, 1400])
    expect(rows.map((row: any) => row.context?.delta)).toEqual([undefined, 430, 0, 260, undefined, undefined, 100])
    expect(rows[2].context.carried).toBe(true)
    expect(rows[2].assistant.messageId).toBe("3")
    expect(rows[4].compacted).toBe(true)
    expect(rows[4].assistant.messageId).toBe("5")
    const measured = { ...rows[2], context: { ...rows[2].context, carried: undefined } }
    expect(sameRow(rows[2], measured)).toBe(false)
  })

  test("zero is an explicit reading and can be carried over", () => {
    const zero = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
    const { rows } = index([
      user("a"),
      reply("1", 9739),
      user("b"),
      { ...reply("2", 0), tokens: zero },
      user("c"),
      { ...reply("3", 0), tokens: undefined },
    ])
    expect(rows[1].context).toMatchObject({ total: 0, delta: -9939, input: 0 })
    expect(rows[1].context.empty).toBeUndefined()
    expect(rows[2].context).toMatchObject({ total: 0, delta: 0, carried: true })
  })

  test("completed compaction clears old usage until a subsequent measured step", () => {
    const before = [user("a"), reply("1", 3000), { type: "idle" }]
    const compacted = { type: "compaction", status: "completed" }
    const missing = { ...reply("2", 0), tokens: undefined }
    expect(index([...before, compacted]).rows[0].context).toBeUndefined()
    const { rows } = index([
      ...before,
      user("b"),
      compacted,
      missing,
      user("c"),
      reply("3", 600),
      compacted,
      reply("4", 50),
    ])
    expect(rows[1].context).toBeUndefined()
    expect(rows[2].context.total).toBe(250)
    expect(rows[2].context.delta).toBeUndefined()
    expect(rows[2].compacted).toBe(true)
  })

  test("replays the last 20 messages and respects a wider live desktop window", () => {
    const prefix = [user("a"), reply("1", 9739), { type: "idle" }, user("b")]
    const steps = Array.from({ length: 17 }, (_, i) => ({ ...reply("missing" + i, 0), tokens: undefined }))
    const last = { type: "idle" }
    const all = [...prefix, ...steps, last]
    expect(index([...prefix, ...steps.slice(1), last]).rows[1].context.carried).toBe(true)
    expect(index(all).rows[1].context).toMatchObject({ total: 0, delta: -9939, empty: true })
    const wider = buildIndex([], all.map(compact), false, true, "a")
    expect(wider.rows[1].context).toMatchObject({ total: 9939, delta: 0, carried: true })
    const observed = new Map([["b", "a"]])
    const next = buildIndex([], [...all, user("c"), reply("next", 9800)].map(compact), false, true, "a", observed)
    expect(next.rows[2].context).toMatchObject({ total: 10000, previous: 9939, delta: 61 })
  })

  test("a partial page cannot manufacture zero or a baseline for the next prompt", () => {
    const tail = [user("b"), { ...reply("2", 0), tokens: undefined }, user("c"), reply("3", 1200)]
    const pending = index(tail, false, false).rows
    expect(pending[0].context).toBeUndefined()
    expect(pending[0].needsPrevious).toBe(true)
    expect(pending[1].needsBaseline).toBe(true)
    expect(pending[1].context.delta).toBeUndefined()
    const complete = index([user("a"), reply("1", 400), ...tail]).rows
    expect(complete[2].context.delta).toBe(800)
  })

  test("uses prompt identity to combine Timeline summaries with raw steps", () => {
    const turns = [
      { role: "user", messageId: "a", text: "first" },
      { role: "assistant", messageId: "1", steps: 2, text: "one\ntwo", completed: true },
      { role: "user", messageId: "b", text: "second" },
      { role: "assistant", messageId: "3", steps: 2, text: "three\nfour", completed: true },
    ]
    const raw = [user("b"), reply("3", 100), reply("4", 200)].map(compact)
    const result = buildIndex(turns, raw, false, false)
    expect(result.rows[0].partial).toBe(true)
    expect(result.rows[0].steps).toBe(2)
    expect(result.positions.get("1")).toBe(0)
    expect(result.rows[1].assistant.text).toBe("4")
    expect(result.positions.get("4")).toBe(1)
  })
})

test("pagination joins split replies, excludes reverted prompts and replaces an overlapping tail", async () => {
  const calls: string[] = []
  let staged = true
  const server = {
    EncodeUri: encodeURIComponent,
    async RequestAsync(method: string, path: string, _: unknown, opts: { server: string }) {
      expect(opts.server).toBe("remote")
      expect(method).toBe("GET")
      calls.push(path)
      if (!path.includes("?")) return { ok: true, json: { data: staged ? { revert: { messageID: "r" } } : {} } }
      const older = path.includes("cursor")
      const data = older ? [reply("1", 100), user("a")] : [user("r"), reply("2", 300)]
      return { ok: true, json: { data, cursor: older ? {} : { next: "page+2" } } }
    },
  }
  const reader = createReader(server, { id: "id", serverId: "remote" })
  await reader.read(false)
  expect(reader.start).toBe(false)
  expect(reader.visible().map((m: any) => m.id)).toEqual(["2"])
  await reader.read(true)
  expect(calls.at(-1)).toBe("/api/session/id/message?limit=100&cursor=page%2B2")
  expect(reader.start).toBe(true)
  await reader.read(false)
  const result = buildIndex([], reader.visible(), false, reader.start)
  expect(result.rows[0].steps).toBe(2)
  expect(result.rows[0].assistant.text).toBe("2")
  staged = false
  await reader.read(false)
  expect(reader.visible().at(-1).id).toBe("r")
})

test("continuous cosine falloff and clamped navigation across 1,000 prompts", () => {
  expect(markerStyle(0, 0)).toEqual({ width: 8, opacity: 0.35 })
  expect(markerStyle(0, 1)).toEqual({ width: 28, opacity: 1 })
  expect(markerStyle(2, 1).width).toBe(18)
  expect(markerStyle(-0.5, 1)).toEqual(markerStyle(0.5, 1))
  expect(markerStyle(8, 1).width).toBe(8)
  expect(indexAt(-0.1, 1000)).toBe(0)
  expect(indexAt(0.5, 1000)).toBe(500)
  expect(indexAt(1.1, 1000)).toBe(999)
  expect(indexAt(1, 0)).toBe(-1)
})

test("streaming reuses completed rows and replaces only the final step anchors", () => {
  const cache = {}
  const messages = Array.from({ length: 1000 }, (_, n) => [user("u" + n), reply("r" + n, n)]).flat()
  const first = buildIndex([], messages.map(compact), true, true, undefined, undefined, cache)
  messages.pop()
  messages.push(reply("new", 2100))
  const updated = buildIndex([], messages.map(compact), false, true, undefined, undefined, cache)
  expect(updated.stable).toBe(999)
  expect(updated.rows[998]).toBe(first.rows[998])
  expect(updated.rows[999].context.delta).toBe(1102)
  expect(first.rows[999].status).toBe("running")
  expect(updated.positions.has("r999")).toBe(false)
  expect(updated.positions.get("new")).toBe(999)
})

test("cached and fresh indexes agree across compaction, idle gaps, edits, pagination and reverts", () => {
  const cache = {}
  const observed = new Map<string, string>()
  const messages: any[] = [
    user("a"),
    { ...reply("1", 300), tokens: undefined },
    { id: "idle1", type: "idle" },
    { id: "compact", type: "compaction", status: "completed" },
    user("b"),
    reply("2", 600),
  ]
  function check(atStart = false, busy = false, windowStart?: string) {
    const raw = messages.map(compact)
    const current = buildIndex([], raw, busy, atStart, windowStart, observed, cache)
    const fresh = buildIndex([], raw, busy, atStart, windowStart, observed)
    expect(current.rows).toEqual(fresh.rows)
    expect(current.positions).toEqual(fresh.positions)
    return current
  }
  check()
  check(false, true)
  messages.push({ id: "idle2", type: "idle" }, { id: "after", type: "compaction", status: "completed" })
  check()
  messages.push(user("c"), reply("3", 700))
  check()
  messages[1] = reply("1", 510)
  check()
  messages[1] = reply("1", 530, "edited")
  check()
  messages.unshift(user("old"), reply("old-reply", 1))
  check(true)
  messages.splice(5)
  check(true)
  messages.push(user("d"), ...Array.from({ length: 20 }, (_, n) => ({ ...reply("missing" + n, 0), tokens: undefined })))
  check(true)
  check(true, false, "old")
  observed.set("d", "old")
  messages.push(user("e"), reply("4", 120))
  check(true)
  messages.length = 0
  check(true)
})

test("timeline-only rows are reused until a summary or its anchor changes", () => {
  const cache = {}
  const turns = [
    { role: "user", messageId: "a", text: "first" },
    { role: "assistant", messageId: "1", steps: 2, text: "one", completed: true },
    { role: "user", messageId: "b", text: "next" },
    { role: "assistant", messageId: "2", steps: 1, text: "two", completed: false },
  ]
  const update = () => buildIndex(turns, [], true, false, undefined, undefined, cache)
  const first = update()
  turns[3].text = "stream"
  turns[3].messageId = "new"
  const second = update()
  expect(second.rows[0]).toBe(first.rows[0])
  expect(second.rows[1].summary).toBe("stream")
  expect(second.positions.has("2")).toBe(false)
  expect(second.positions.get("new")).toBe(1)
  turns.splice(0, 2)
  expect(update().positions.get("new")).toBe(0)
})
