import { $ } from "bun"
import { mkdir, mkdtemp, rm, cp, rename } from "node:fs/promises"
import { resolve } from "node:path"

const root = resolve(import.meta.dir, "..")
const name = "history-navigator"
const manifest = Bun.TOML.parse(await Bun.file(resolve(root, "plugin.toml")).text())
if (
  !manifest ||
  typeof manifest !== "object" ||
  !("version" in manifest) ||
  typeof manifest.version !== "string" ||
  !/^\d+\.\d+\.\d+$/.test(manifest.version)
) {
  throw new Error("Invalid plugin version")
}
const out = resolve(root, "dist")
await mkdir(out, { recursive: true })
const temp = await mkdtemp(resolve(out, "history-"))
const folder = resolve(temp, name)
const archive = resolve(out, name + "-" + manifest.version + ".zip")

try {
  await mkdir(folder)
  for (const file of ["plugin.toml", "init.js", "README.md", "LICENSE", "data", "state", "ui", "locales"]) {
    await cp(resolve(root, file), resolve(folder, file), { recursive: true })
  }
  await $`zip -qrX plugin.zip ${name}`.cwd(temp)
  await rename(resolve(temp, "plugin.zip"), archive)
  console.log(archive)
} finally {
  await rm(temp, { recursive: true, force: true })
}
