import { expect, test } from "bun:test"
import { groupProjects, parseTags, search } from "../data/favorites"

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
