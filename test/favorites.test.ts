import { expect, test } from "bun:test"
import { formatTag, groupProjects, parseTags, search } from "../data/favorites"

test("tags handle localized separators, whitespace and duplicates without losing display case", () => {
  expect(parseTags(" #UI，ui; 复习、 #FAQ；  release   plan\n##UI,  ")).toEqual(["UI", "复习", "FAQ", "release plan"])
})

test("search combines exact tags with words across fields and supports older records", () => {
  const old = { excerpt: "Keyboard", title: "Input", serverId: "local", folder: "UI" }
  const edited = { ...old, name: "Arrows", tags: ["UX", "release plan"], note: "测试 Escape" }
  const data = [old, edited]
  expect(search(data, "   ")).toBe(data)
  expect(search(data, "keyboard UI input")).toEqual(data)
  expect(search(data, '#"release plan" #ux ESCAPE 测 arROW')).toEqual([edited])
  expect(search(data, "#u")).toEqual([])
  expect(search(data, "#ux missing")).toEqual([])
})

test("groups use server and project identity and preserve order inside each group", () => {
  const a = { serverId: "local", project: "p", folder: "repo" }
  const b = { ...a, serverId: "remote" }
  const c = { ...a, folder: "worktree" }
  const d = { ...a, project: "other" }
  const rows = groupProjects([a, b, c, d])
  expect(rows.filter((r: any) => r.group).map((r: any) => r.count)).toEqual([2, 1, 1])
  expect(rows.filter((r: any) => !r.group)).toEqual([a, c, b, d])
})

test("normalizing alternating tag prefixes is idempotent", () => {
  const tags = parseTags("# #123, #  #  #UI, # #")
  expect(tags).toEqual(["123", "UI"])
  expect(parseTags(tags.join(", "))).toEqual(tags)
})

test("displayed exact tags round-trip spaces, embedded quotes and backslashes", () => {
  const item = { tags: ["UX", "Design review", 'Say "hello"', "a\\b", "#legacy"] }
  const query = item.tags.map(formatTag).join("  ")
  expect(query.startsWith('#UX  #"Design review"')).toBe(true)
  expect(search([item], query)).toEqual([item])
  expect(search([item], '#"bad\\q"')).toEqual([])
})
