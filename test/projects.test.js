import { test, expect } from "bun:test"
import { basename, currentProject, countChats, wrapPath } from "../data/projects"

const git = { id: "g", name: "Example", canonical: "D:\\repos\\Example", vcs: "git", time: { active: 20 } }
const tree = "D:\\trees\\新功能"

test("the header preserves the actual Windows directory casing", () => {
  const current = currentProject([git], "d:/REPOS/example/")
  expect(current.name).toBe("Example")
  expect(current.path).toBe("d:/REPOS/example/")
  expect(current.root).toBeUndefined()
})

test("worktrees retain the working path and show the main checkout", () => {
  const expected = { id: "g", name: "Example", root: git.canonical, path: tree, git: true }
  expect(currentProject([{ ...git, sandboxes: [tree] }], tree)).toMatchObject(expected)
  const location = { directory: tree, project: { id: "g", canonical: git.canonical } }
  expect(currentProject([git], tree, location)).toMatchObject(expected)
  expect(currentProject([], tree, location).root).toBe(git.canonical)
  expect(currentProject([git], tree, { ...location, directory: "/other" }).id).toBeUndefined()
})

test("an exact project wins over a stale sandbox reference", () => {
  const current = currentProject([{ ...git, sandboxes: [tree] }, { id: "t", canonical: tree }], tree)
  expect(current.id).toBe("t")
  expect(current.root).toBeUndefined()
})

test("handles drive roots, network shares and missing project metadata", () => {
  expect(basename("/")).toBe("/")
  expect(basename("C:\\")).toBe("C:\\")
  expect(basename("\\\\host\\share\\")).toBe("share")
  expect(currentProject(null, tree).name).toBe("新功能")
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
