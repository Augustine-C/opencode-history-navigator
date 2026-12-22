import { test, expect } from "bun:test"
import { basename, projectRows, resolveLocation, countChats, wrapPath } from "../data/projects"

const git = { id: "g", name: "Example", canonical: "D:\\repos\\Example", vcs: "git", time: { active: 20 } }
const tree = "D:\\trees\\新功能"

test("the default directory appears only once, preserving actual Windows casing", () => {
  const { current, rows } = projectRows([git], "d:/REPOS/example/")
  expect(current.name).toBe("Example")
  expect(current.path).toBe("d:/REPOS/example/")
  expect(current.root).toBeUndefined()
  expect(rows).toEqual([])
})

test("sandbox and default project directories stay separately copyable", () => {
  const { current, rows } = projectRows([{ ...git, sandboxes: [tree] }], tree)
  expect(current).toMatchObject({ id: "g", name: "Example", root: git.canonical, path: tree })
  expect(rows.map((row) => row.path)).toEqual([git.canonical])
})

test("a manually added worktree resolves via location, ignoring unrelated responses", () => {
  const { current, rows } = projectRows([git], tree)
  const location = { directory: tree, project: { id: "g", directory: tree, canonical: git.canonical } }
  expect(resolveLocation(current, rows, location)).toMatchObject({
    name: "Example",
    git: true,
    path: tree,
    root: git.canonical,
  })
  expect(resolveLocation(current, [], location).root).toBe(git.canonical)
  expect(resolveLocation(current, rows, { ...location, directory: "/other" })).toBe(current)
  expect(resolveLocation(current, rows, undefined)).toBe(current)
})

test("an exact project wins over a stale sandbox reference", () => {
  const { current } = projectRows(
    [
      { id: "t", canonical: tree },
      { ...git, sandboxes: [tree] },
    ],
    tree,
  )
  expect(current.id).toBe("t")
  expect(current.root).toBeUndefined()
})

test("same names, case-sensitive Unix paths, duplicates and archived projects", () => {
  const { rows } = projectRows([
    { canonical: "/lib/app" },
    { canonical: "/Lib/app", time: { active: 3 } },
    { canonical: "/lib/app/" },
    { canonical: "/old", time: { archived: 4 } },
    null,
  ])
  expect(rows.map((r) => r.path)).toEqual(["/Lib/app", "/lib/app"])
})

test("handles drive roots, network shares and missing project metadata", () => {
  expect(basename("/")).toBe("/")
  expect(basename("C:\\")).toBe("C:\\")
  expect(basename("\\\\host\\share\\")).toBe("share")
  expect(projectRows(null, tree).current.name).toBe("新功能")
  expect(projectRows(null)).toEqual({ rows: [] })
})

test("counts main chats across worktrees without including subagents or another project", () => {
  const sessions = [
    { projectId: "g", directory: git.canonical },
    { projectId: "g", directory: tree },
    { parentId: "p", projectId: "g" },
    { projectId: "other", directory: tree },
    { directory: tree },
  ]
  expect(countChats(sessions, { id: "g", path: tree })).toBe(3)
})

test("visual breaks do not lose Unicode characters", () => {
  const path = tree + "\\" + "abcd🪴".repeat(60)
  expect(
    wrapPath(path)
      .split("\u200b")
      .every((p) => Array.from(p).length <= 20),
  ).toBe(true)
  expect(wrapPath(path).replaceAll("\u200b", "")).toBe(path)
})

test("localized labels are complete", async () => {
  const en = await Bun.file("locales/en.json").json()
  for (const locale of ["zh", "zht"]) {
    const messages = await Bun.file("locales/" + locale + ".json").json()
    for (const key of Object.keys(en)) if (!key.startsWith("history.") && !key.endsWith(".one")) expect(messages[key]).toBeTruthy()
  }
})
