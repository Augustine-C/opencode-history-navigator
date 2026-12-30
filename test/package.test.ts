import { expect, test } from "bun:test"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import pkg from "../package.json"

test("the GUI package export resolves to the same manifest as a local checkout", async () => {
  const fromPackage = createRequire(resolve(import.meta.dir, "../package.json"))
  const manifest = fromPackage.resolve(pkg.name + "/gui-experimental")
  expect(manifest).toBe(resolve(import.meta.dir, "../plugin.toml"))
  expect(Bun.TOML.parse(await Bun.file(manifest).text())).toMatchObject({
    id: "history-navigator",
    version: pkg.version,
  })
})

test("the distribution includes the desktop entry, runtime modules and translations", () => {
  expect(pkg.files).toEqual(expect.arrayContaining(["plugin.toml", "init.js", "data", "state", "ui", "locales"]))
})

test("Git installation requires no npm preparation in the bundled OpenCode CLI", () => {
  // npm treats even a script named "build" as a reason to prepare Git dependencies.
  for (const key of ["build", "prepare", "prepack", "preinstall", "install", "postinstall"]) {
    expect(pkg.scripts).not.toHaveProperty(key)
  }
})

test("Desktop reload skips the Bun-only packaging script in source installations", () => {
  // The Desktop module scanner includes JS/JSX/TS/TSX even outside package.json files.
  const entry = pkg.scripts["package:zip"].split(" ").at(-1)!
  expect(entry).not.toMatch(/\.(js|jsx|ts|tsx)$/)
})
