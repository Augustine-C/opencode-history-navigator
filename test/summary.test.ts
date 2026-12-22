import { expect, test } from "bun:test"
import { replySummary, createSummaryCache } from "../ui/summary"

function text(source: string) {
  return replySummary(source).map((item) => typeof item === "string" ? item : item.text).join("")
}

test("headings, quotes, blank lines and bullets share a compact paragraph", () => {
  expect(text("## 预览调整\r\n  \n> **去掉**   空行\n\n- 只保留\t两行\n- 支持中文")).toBe(
    "预览调整 · 去掉 空行 · 只保留 两行 · 支持中文",
  )
  expect(text("1. Run tests.\n2. Check results.")).toBe("Run tests. Check results.")
  expect(text("### 更新：\n- 测试通过。\n- 文档已更新。")).toBe("更新： 测试通过。 文档已更新。")
  expect(text("  \n\t")).toBe("")
})

test("link labels and lightweight formatting survive without URLs or heading styles", () => {
  expect(text("See [the guide](https://example.com/docs_(one)) and ![chart](image.png)")).toBe("See the guide and chart")
  expect(replySummary("**Done** with `bun`")).toEqual([{ text: "Done", weight: "medium" }, " with ", { text: "bun", mono: true }])
  expect(text("x * y * z")).toBe("x * y * z")
})

test("fenced code stays literal, including a fence cut off by the excerpt limit", () => {
  expect(text("```sh\n# comment\n  echo   **literal**\n```")).toBe("# comment echo **literal**")
  expect(text("~~~js\nconst n = 3\n  return n")).toBe("const n = 3 return n")
  expect(text("| Module | Status |\n|:---|---:|\n| API | Ready |")).toBe("Module | Status · API | Ready")
})

test("summary cache reuses spans, refreshes changed excerpts and bounds its working set", () => {
  const summary = createSummaryCache(2)
  const first = summary("a", "**a**")
  expect(summary("a", "**a**")).toBe(first)
  const changed = summary("a", "`b`")
  expect(changed).toEqual([{ text: "b", mono: true }])
  summary("b", "another")
  expect(summary("a", "`b`")).toBe(changed)
  summary("c", "third")
  expect(summary("a", "`b`")).not.toBe(changed)
  expect(summary("a", "")).toEqual([])
})
