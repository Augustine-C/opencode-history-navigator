import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { runInNewContext } from "node:vm"

// Run the distributed CommonJS entry against an isolated host. The real desktop supplies
// the two @opencode libraries and the task clock, none of which are Node modules.
function windowFixture(reply?: string, saved = new Map<string, any>()) {
  const jobs = new Set<Promise<unknown>>()
  const timers = new Map<Function, number>()
  const frames: ((elapsed: number) => void)[] = []
  const task = {
    spawn(run: () => Promise<void>) {
      const job = run()
      jobs.add(job)
      job.finally(() => jobs.delete(job))
      return { cancel() {} }
    },
    delay(seconds: number, run: Function) {
      timers.set(run, seconds)
      return { cancel: () => timers.delete(run) }
    },
    defer(run: Function) {
      return task.delay(0, run)
    },
    wait: () => new Promise<number>((done) => frames.push(done)),
  }
  function flush() {
    for (const [run] of Array.from(timers)) if (timers.delete(run)) run()
  }
  const signal = () => {
    const listeners: Function[] = []
    let version = 0
    return {
      Version: () => version,
      Connect: (run: Function) => listeners.push(run),
      Fire(...args: unknown[]) {
        version++
        for (const listener of listeners) listener(...args)
      },
    }
  }
  const commands = new Map()
  const slots = new Map()
  const panels = new Map()
  const session = { serverId: "local", id: "s", busy: false }
  const jumps: string[] = []
  const calls: string[] = []
  let visibleServer: string | undefined
  let count = 1000
  const data = (text: string) => ({
    ok: true,
    json: {
      data: [
        ...(reply
          ? [{ type: "assistant", id: "a999", content: [{ type: "text", text: reply }], time: { completed: 101 } }]
          : []),
        { type: "user", id: "u999", text, time: { created: 100 } },
      ],
      cursor: {},
    },
  })
  const settings = new Map()
  const resourceCalls: string[] = []
  const clipboard: string[] = []
  const changes = new Map()
  const scope = (name: string, id: string) => [name, session.serverId, id].join("/")
  const services = {
    Store: {
      Value(name: string, fallback: any) {
        if (!changes.has(name)) changes.set(name, signal())
        const Changed = changes.get(name)
        return {
          Get: () => saved.get(name) ?? fallback,
          Set(value: any) {
            saved.set(name, value)
            Changed.Fire(value)
          },
          Changed,
        }
      },
      SessionValue(name: string, fallback: any) {
        return {
          Get: (id: string) => saved.get(scope(name, id)) ?? fallback,
          Set: (id: string, value: any) => saved.set(scope(name, id), structuredClone(value)),
        }
      },
    },
    System: { Now: () => 1000, CopyText: (text: string) => clipboard.push(text) },
    Toast: { Success() {}, Info(_: string) {} },
    App: {
      Route: () => ({ kind: "session" }),
      RouteChanged: signal(),
      ReducedMotion: () => false,
      VisibilityChanged: signal(),
    },
    Sessions: { Get: (_id: string, _server: string): typeof session | null => null, List: () => [], Routed: () => session, RoutedChanged: signal(), Changed: signal() },
    Timeline: {
      ActiveMessage: () => "u3",
      ActiveMessageChanged: signal(),
      Changed: signal(),
      ScrollToMessage: (_: string, id: string) => {
        jumps.push(id)
        return true
      },
      Turns: () =>
        Array.from({ length: count }, (_, i) => ({
          messageId: "u" + i,
          role: "user",
          text: "Prompt " + i,
          timestamp: 100,
        })),
    },
    Server: {
      IsLive: () => true,
      OnEvent: () => signal(),
      Connected: signal(),
      Resource(path: string, _version?: number, _options?: { server?: string }): { status: string, json?: unknown } {
        resourceCalls.push(path)
        const json =
          path === "/api/project"
            ? [{ id: "id", canonical: "/repo", vcs: "git", sandboxes: ["/feature"] }]
            : { data: { branch: { current: "test" } } }
        return { status: "ready", json }
      },
      EncodeUri: encodeURIComponent,
      async RequestAsync(_: string, url: string) {
        calls.push(url)
        if (url.includes("?")) return data("Last question")
        return { ok: true, json: { data: {} } }
      },
    },
    Theme: { Resolve: () => "#554433ff" },
    Layout: {
      Focus() {},
      OpenPanel() {},
      ClosePanel() {
        visibleServer = undefined
      },
      PanelState: (_panel: string, _session: string) => (visibleServer === session.serverId ? "visible" : "closed"),
      StoredPanels: (_session: string): string[] => [],
      Narrow: () => false,
      RegionOpen: (_: string) => false,
      SideWidth: () => 800,
    },
    I18n: { T: (key: string) => key, Number: String, Date: String, Direction: () => "ltr" },
  }
  const ctx = {
    GetService: (key: keyof typeof services) => services[key],
    CreateSignal: signal,
    CreateEditor(text = "") {
      const Changed = signal()
      return {
        Changed,
        Text: () => text,
        SetText(value: string) {
          text = value
          Changed.Fire(text)
        },
      }
    },
    AddSetting: (spec: any) => settings.set(spec.id, spec),
    AddPanel: (spec: any) => panels.set(spec.id, spec),
    AddCommand: (spec: any) => commands.set(spec.id, spec),
    AddSlot: (spec: any) => slots.set(spec.id, spec),
    Disposing: signal(),
  }
  const ui = new Proxy(
    {},
    {
      get:
        (_, type) =>
        (...args: any[]) => ({ type, args }),
    },
  )
  function load(file: string): any {
    const module = { exports: {} }
    function require(name: string) {
      if (name === "@opencode/ui") return ui
      if (name === "@opencode/plugin") return { defineWindow: (setup: Function) => setup(ctx) }
      return load(resolve(dirname(file), name + ".js"))
    }
    runInNewContext(readFileSync(file, "utf8"), { module, require, task }, { filename: file })
    return module.exports
  }
  load(resolve(import.meta.dir, "../init.js"))
  const props = { sessionId: "s", width: 1100, height: 780, active: true }
  const render = (slot: string) => slots.get(slot).render({}, props)
  const panel = panels.get("history")
  return {
    services,
    saved,
    settings,
    resourceCalls,
    clipboard,
    set(id: string, checked: boolean) {
      settings.get(id).render({}).args[0].onChange({ checked })
    },
    session,
    data,
    calls,
    jumps,
    ctx,
    jobs,
    flush,
    timers,
    frames,
    props,
    panel,
    focus() {
      visibleServer = session.serverId
      panel.onFocus(props)
    },
    close() {
      visibleServer = undefined
      panel.onClose?.(props)
    },
    commands,
    changeCount: (value: number) => (count = value),
    list: () => panel.render({}, props).args[1].at(-1).args[0],
    slots,
    rail: () => render("rail"),
    preview: () => render("preview"),
  }
}

test("1,000 prompts share 24 ticks, hover only previews, animation settles and keyboard jumps clamp", async () => {
  const w = windowFixture()
  const frame = w.rail()
  const canvas = frame.args[1][0].args[0]
  expect(canvas.shapes).toHaveLength(24)
  expect(canvas.shapes.every((shape: any) => shape.rect[2] === 8)).toBe(true)
  canvas.onPointerMove({ ny: 0.5 })
  canvas.onPointerMove({ ny: 0.7 })
  expect(w.jumps).toEqual([])
  expect(w.preview()).toBeTruthy()
  expect(w.frames).toHaveLength(1)
  for (let i = 0; w.frames.length && i < 20; i++) {
    w.frames.shift()!(1 / 60)
    await Bun.sleep(0)
  }
  expect(w.frames).toHaveLength(0)
  const shapes = w.rail().args[1][0].args[0].shapes
  expect(shapes[16].rect[2]).toBeGreaterThan(shapes[14].rect[2])
  frame.args[0].onHover({ entered: false })
  w.preview().args[1][0].args[0].onHover({ entered: true })
  expect(Array.from(w.timers.values())).not.toContain(0.14)
  w.preview().args[1][0].args[0].onPress()
  expect(w.jumps).toEqual(["u708"])
  expect(w.preview()).toBeNull()
  for (const keyName of ["Home", "ArrowUp", "PageDown", "End", "ArrowDown", "PageUp"]) frame.args[0].onKey({ keyName })
  expect(w.jumps.slice(1)).toEqual(["u0", "u0", "u10", "u999", "u999", "u989"])
  expect(w.calls).toEqual([])
  w.commands.get("toggle").run()
  expect(w.rail()).toBeNull()
})

test("panel and rail show one strong prompt line and two compact reply lines as one jump target", async () => {
  const reply = "## Done\n\n- Run    `bun`\n- [Details](https://example.com)"
  const w = windowFixture(reply)
  w.focus()
  await Promise.all(w.jobs)
  w.rail().args[1][0].args[0].onPointerMove({ ny: 1 })
  const panel = w.list().renderRow(999).args[1][0]
  const card = w.preview().args[1][0]
  for (const item of [panel, card]) {
    const [, header, body, footer] = item.args[1]
    const [prompt, number] = header.args[1]
    expect(prompt.type).toBe("text")
    expect(prompt.args[1]).toMatchObject({ color: "text-strong", weight: "semibold", noWrap: true, truncate: true })
    expect(number.type).toBe("text")
    expect(body.type).toBe("rich")
    expect(body.args[0].map((part: any) => part.text ?? part).join("")).toBe("Done · Run bun · Details")
    expect(body.args[1]).toMatchObject({ color: "text-muted", maxLines: 2, selectable: false })
    expect(footer.type).toBe("row")
    item.args[0].onPress()
  }
  expect(w.jumps).toEqual(["u999", "u999"])
  expect(w.preview()).toBeNull()
})

test("offline replies stay compact and labelled while status messages stay plain", () => {
  const w = windowFixture()
  w.services.Server.IsLive = () => false
  w.services.Timeline.Turns = () => [
    { messageId: "u1", role: "user", text: "First\n  question", timestamp: 100 },
    { messageId: "a1", role: "assistant", text: "*Summary*", timestamp: 101 },
    { messageId: "u2", role: "user", text: "Second", timestamp: 102 },
  ]
  w.services.Sessions.RoutedChanged.Fire()
  const list = w.list()
  const first = list.renderRow(0).args[1][0].args[1]
  expect(first[1].args[1][0].args[0]).toBe("First question")
  expect(first[2].args[0]).toEqual([{ text: "Summary", italic: true }])
  expect(first[3].args[1][0].args[0]).toBe("history.summary")
  const status = list.renderRow(1).args[1][0].args[1][2]
  expect(status.type).toBe("text")
  expect(status.args[0]).toBe("history.unavailable")
})

test("panel virtualizes rows, follows the anchor and suspends following when manually scrolled", () => {
  const w = windowFixture()
  const list = w.list()
  expect(list.count).toBe(1000)
  expect(list.scrollToIndex).toBe(3)
  expect(list.rowKey(11)).toBe("u11")
  list.onScroll({ y: 0, maxY: 80000 })
  list.onVisibleRows({ first: 10, last: 15 })
  list.onScroll({ y: 960, maxY: 80000 })
  w.services.Timeline.ActiveMessageChanged.Fire("u12")
  expect(w.list().scrollToIndex).toBeUndefined()
  list.renderRow(43).args[1][0].args[0].onPress()
  expect(w.list().scrollToIndex).toBe(43)
  expect(w.jumps).toEqual(["u43"])
  expect(w.calls).toEqual([])
})

test("switching servers with an identical session ID invalidates outstanding reads and delayed hovers", async () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  let release!: Function
  w.services.Server.RequestAsync = (_, path) => {
    w.calls.push(path)
    return new Promise((done) => {
      release = done
    })
  }
  w.focus()
  w.focus()
  expect(w.calls).toHaveLength(1)
  w.rail().args[1][0].args[0].onPointerMove({ ny: 0.6 })
  w.session.serverId = "remote"
  w.changeCount(1)
  w.services.Sessions.RoutedChanged.Fire()
  release({ ok: true, json: { data: {} } })
  await Promise.all(w.jobs)
  w.flush()
  expect(w.calls).toHaveLength(1)
  expect(w.rail()).toBeNull()
  expect(w.preview()).toBeNull()
  expect(w.list().count).toBe(1)
  w.services.Timeline.Changed.Fire()
  w.ctx.Disposing.Fire()
  expect(w.timers.size).toBe(0)
})

test("stream refresh coalesces ticks and immediately refreshes on completion", async () => {
  const w = windowFixture()
  w.session.busy = true
  w.focus()
  await Promise.all(w.jobs)
  for (let i = 0; i < 100; i++) w.services.Timeline.Changed.Fire()
  expect([...w.timers.values()]).toEqual([1])
  w.session.busy = false
  w.services.Timeline.Changed.Fire()
  expect([...w.timers.values()]).toEqual([0])
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls.filter((path) => path.includes("/message?"))).toHaveLength(2)
})

function railGesture(w: ReturnType<typeof windowFixture>) {
  const canvas = w.rail().args[1][0]
  const drag = canvas.args[1][0].args[0].onDrag
  return {
    move: (y: number) => canvas.args[0].onPointerMove({ y, ny: y / canvas.args[0].h }),
    down: (y: number, shift = false) => drag({ phase: "down", x: 18, y, shift }),
    drag: (y: number) => drag({ phase: "move", x: 18, y }),
    up: (y: number, x = 18, cancelled = false) => drag({ phase: "up", x, y, cancelled }),
    label: () => w.preview()?.args[1][0].args[0].label,
  }
}

test("drag previews without scrolling or fetching every target, then jumps once on release", () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const g = railGesture(w)
  g.move(0)
  expect(w.frames).toHaveLength(0)
  expect(w.rail().args[1][0].args[0].shapes[0].rect[2]).toBe(28)
  g.down(0)
  for (let y = 1; y <= 120; y++) g.drag(y)
  expect(g.label()).toBe("Prompt 500")
  g.drag(239)
  expect(g.label()).toBe("Prompt 999")
  expect(w.jumps).toBeEmpty()
  g.move(239)
  g.up(239)
  g.up(239)
  w.flush()
  expect(w.jumps).toEqual(["u999"])
  expect(w.preview()).toBeNull()
  expect(w.calls).toBeEmpty()
})

test("Shift drag moves one prompt per four points, clamps and handles a coalesced release", () => {
  const w = windowFixture()
  const g = railGesture(w)
  g.down(120, true)
  g.drag(132)
  expect(g.label()).toBe("Prompt 503")
  g.drag(116)
  expect(g.label()).toBe("Prompt 499")
  g.up(112)
  g.down(4, true)
  g.up(0)
  g.down(235, true)
  g.up(239)
  expect(w.jumps).toEqual(["u498", "u0", "u999"])
})

test("cancelled, outside, hidden and stale session drags cannot commit", () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const g = railGesture(w)
  for (const cancel of [
    () => g.up(80, 18, true),
    () => g.up(80, -1),
    () => w.rail().args[0].onHover({ entered: false }),
    () => w.rail().args[0].onKey({ keyName: "Escape" }),
    () => w.services.Sessions.RoutedChanged.Fire(),
    () => w.set("rail", false),
  ]) {
    g.down(120)
    g.drag(80)
    cancel()
    g.up(80)
    expect(w.preview()).toBeNull()
    w.flush()
  }
  expect(w.calls).toBeEmpty()
  expect(w.jumps).toBeEmpty()
})

test("a prepend during drag preserves the card position and the gesture's prompt range", async () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const request = w.services.Server.RequestAsync
  w.services.Server.RequestAsync = async (...args) => {
    const res = await request(...args)
    if (args[1].includes("limit=")) {
      const older = args[1].includes("cursor=")
      Object.assign(res.json, {
        data: Array.from({ length: 100 }, (_, i) => ({
          type: "user", id: "u" + ((older ? -1 : 99) - i), time: { created: 1 }, text: "prompt",
        })),
        cursor: older ? {} : { next: "page" },
      })
    }
    return res
  }
  const g = railGesture(w)
  g.down(210)
  g.drag(1)
  const top = w.preview().args[0].pin.top
  w.flush()
  await Promise.all(w.jobs)
  w.flush()
  await Promise.all(w.jobs)
  expect(w.list().count).toBe(1100)
  expect(w.preview().args[0].pin.top).toBe(top)
  g.drag(120)
  expect(g.label()).toBe("Prompt 500")
  g.up(120)
  expect(w.jumps).toEqual(["u500"])
})

test("stream growth does not rescale a drag, and a removed target cannot redirect a jump", async () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const g = railGesture(w)
  g.down(5)
  w.changeCount(1200)
  w.services.Timeline.Changed.Fire()
  w.flush()
  g.drag(120)
  expect(g.label()).toBe("Prompt 500")
  g.up(120)
  g.down(10)
  g.drag(235)
  w.changeCount(800)
  w.services.Timeline.Changed.Fire()
  w.flush()
  await Promise.all(w.jobs)
  g.up(235)
  expect(w.jumps).toEqual(["u500"])
})

test("a failed history request keeps the timeline visible and retry restores original message details", async () => {
  const w = windowFixture()
  const request = w.services.Server.RequestAsync
  w.services.Server.RequestAsync = async () => {
    throw Error("offline")
  }
  w.focus()
  await Promise.all(w.jobs)
  expect(w.list().count).toBe(1000)
  const header = w.panel.render({}, w.props).args[1][0]
  const retry = header.args[1].find((node: any) => node?.type === "button")
  expect(retry.args[0].text).toBe("history.retry")
  w.services.Server.RequestAsync = request
  retry.args[0].onPress()
  await Promise.all(w.jobs)
  expect(w.list().renderRow(999).args[1][0].args[0].label).toBe("Last question")
})

test("idle status triggers a final read while a closed panel defers reads until reopened", async () => {
  const w = windowFixture()
  w.session.busy = true
  w.services.Sessions.RoutedChanged.Fire()
  w.focus()
  await Promise.all(w.jobs)
  w.session.busy = false
  w.services.Sessions.Changed.Fire(w.session)
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
  w.close()
  w.changeCount(1001)
  w.services.Timeline.Changed.Fire()
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
  expect(w.list().count).toBe(1001)
  w.focus()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(6)
})

test("a click keeps its preview target if the index grows under the pointer", () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const g = railGesture(w)
  g.move(120)
  w.changeCount(1010)
  w.services.Timeline.Changed.Fire()
  w.flush()
  g.down(120)
  g.up(122)
  expect(w.jumps).toEqual(["u500"])
})

test("a restored visible panel gets fresh measurements without another focus event", async () => {
  const w = windowFixture()
  w.services.Layout.PanelState = () => "visible"
  w.services.Sessions.RoutedChanged.Fire()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(2)
  expect(w.list().renderRow(999).args[1][0].args[0].label).toBe("Last question")
})

test("rail and preview follow the visible side region without reserving a window column", () => {
  const w = windowFixture()
  expect(w.slots.get("rail").at).toBe("window.overlay")
  expect(w.slots.get("preview").at).toBe("window.overlay")
  const layout = w.services.Layout
  const frame = w.rail()
  // A hidden region can still report its last width.
  expect(frame.args[0].pin).toEqual({ right: 16, top: 270 })
  expect(frame.args[0].h).toBe(240)
  frame.args[1][0].args[0].onPointerMove({ ny: 0.5 })
  expect(w.preview().args[0].pin.right).toBe(56)

  // An open Context or Review also occupies space when History is closed.
  layout.RegionOpen = (id) => id === w.props.sessionId
  layout.SideWidth = () => 340
  const rail = w.rail().args[0]
  const preview = w.preview().args[0]
  expect(rail.pin.right).toBe(364)
  expect(preview.pin.right).toBe(rail.pin.right + rail.w + 4)
  expect(preview.w).toBe(320)

  layout.SideWidth = () => 750
  expect(w.rail().args[0].pin.right).toBe(774)
  expect(w.preview().args[0].pin.right).toBe(814)
  expect(w.preview().args[0].w).toBe(270)
  layout.RegionOpen = () => false
  expect(w.rail().args[0].pin.right).toBe(16)
  expect(w.preview().args[0].w).toBe(320)
})

test("shared side panel visibility overrides stale per-session flags for both overlays", () => {
  const w = windowFixture()
  const layout = w.services.Layout
  const tabs = ["history-navigator:history", "context:main", "review:changes", "file:a.ts", "browser:1"]
  layout.StoredPanels = (id) => (id === w.props.sessionId ? tabs : [])
  layout.SideWidth = () => 340
  w.rail().args[1][0].args[0].onPointerMove({ ny: 0.5 })
  for (const active of tabs) {
    layout.RegionOpen = () => false
    layout.PanelState = (key, id) => (key === active && id === w.props.sessionId ? "visible" : "listed")
    expect(w.rail().args[0].pin.right).toBe(364)
    expect(w.preview().args[0].pin.right).toBe(404)

    layout.RegionOpen = () => true
    layout.PanelState = (key) => (key === active ? "selected" : "listed")
    expect(w.rail().args[0].pin.right).toBe(16)
    expect(w.preview().args[0].pin.right).toBe(56)
  }
})

test("the rail and preview stay with the chat across third-party tab switches and resizes", () => {
  const w = windowFixture()
  const layout = w.services.Layout
  const tabs = ["terminal:shell", "history-navigator:history", "context:main", "daily-notes:notes", "custom:doc:42"]
  let active = tabs[1]
  let hidden = false
  layout.StoredPanels = () => tabs
  layout.PanelState = (key) => {
    if (key === "terminal:shell") return "visible"
    if (key !== active) return "listed"
    return hidden ? "selected" : "visible"
  }
  layout.SideWidth = () => 340
  w.rail().args[1][0].args[0].onPointerMove({ ny: 0.5 })
  for (active of tabs.slice(1)) {
    expect(w.rail().args[0].pin.right).toBe(364)
    expect(w.preview().args[0].pin.right).toBe(404)
  }
  layout.SideWidth = () => 420
  expect(w.rail().args[0].pin.right).toBe(444)
  expect(w.preview().args[0].pin.right).toBe(484)
  hidden = true
  layout.RegionOpen = () => true
  expect(w.rail().args[0].pin.right).toBe(16)
  expect(w.preview().args[0].pin.right).toBe(56)
})

test("a third-party tab can be the only side tab in a restored session", () => {
  const w = windowFixture()
  const layout = w.services.Layout
  layout.StoredPanels = () => ["terminal-tools:console"]
  layout.PanelState = () => "visible"
  expect(w.rail().args[0].pin.right).toBe(824)
  layout.Narrow = () => true
  expect(w.rail().args[0].pin.right).toBe(16)
})

test("a bottom terminal does not move the rail, and narrow views ignore visible tabs", () => {
  const w = windowFixture()
  const layout = w.services.Layout
  layout.StoredPanels = () => ["terminal:shell"]
  layout.PanelState = () => "visible"
  expect(w.rail().args[0].pin.right).toBe(16)
  layout.StoredPanels = () => ["terminal:shell", "context:main"]
  expect(w.rail().args[0].pin.right).toBe(824)
  layout.Narrow = () => true
  expect(w.rail().args[0].pin.right).toBe(16)
})

test("narrow windows ignore the folded side region and mirrored layouts align both overlays", () => {
  const w = windowFixture()
  w.services.Layout.RegionOpen = () => true
  w.services.Layout.Narrow = () => true
  w.props.width = 360
  w.props.height = 400
  w.services.I18n.Direction = () => "rtl"
  const frame = w.rail()
  expect(frame.args[0].pin.left).toBe(16)
  expect(frame.args[0].pin.top).toBeCloseTo(90)
  const canvas = frame.args[1][0].args[0]
  expect(canvas.shapes[0].rect[0]).toBe(4)
  canvas.onPointerMove({ ny: 1 })
  expect(w.preview().args[0].pin.left).toBe(56)
  expect(w.preview().args[0].w).toBe(288)
  w.props.width = 1100
  w.services.Layout.Narrow = () => false
  expect(w.rail().args[0].pin.left).toBe(824)
  expect(w.preview().args[0].pin.left).toBe(864)
})

test("hidden or folded History stops background reads, keeps the rail current and catches up on focus", async () => {
  const w = windowFixture()
  w.focus()
  await Promise.all(w.jobs)
  const staleList = w.list()
  let status = "visible"
  w.services.Layout.PanelState = () => status
  for (const hidden of ["listed", "selected", "listed"]) {
    w.services.Timeline.Changed.Fire()
    status = hidden
    staleList.onVisibleRows({ first: 0 })
    w.flush()
    await Promise.all(w.jobs)
    expect(w.calls).toHaveLength(2)
  }
  w.changeCount(1001)
  w.services.Timeline.Changed.Fire()
  w.flush()
  expect(w.list().count).toBe(1001)
  expect(w.calls).toHaveLength(2)
  status = "visible"
  w.focus()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
})

test("switching tabs during the metadata request skips the page until hover", async () => {
  const w = windowFixture("**hello**")
  w.services.App.ReducedMotion = () => true
  w.focus()
  w.services.Layout.PanelState = () => "listed"
  await Promise.all(w.jobs)
  expect(w.calls).toEqual(["/api/session/s"])
  w.rail().args[1][0].args[0].onPointerMove({ ny: 1 })
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(3)
  const preview = w.preview().args[1][0].args[1][2].args[0]
  const panel = w.list().renderRow(999).args[1][0].args[1][2].args[0]
  expect(preview).toEqual([{ text: "hello", weight: "medium" }])
  expect(preview).toBe(panel)
})

test("a hidden panel cannot continue deferred pagination", async () => {
  const w = windowFixture()
  const request = w.services.Server.RequestAsync
  w.services.Server.RequestAsync = async (...args) => {
    const res = await request(...args)
    if (args[1].includes("limit=")) Object.assign(res.json, { cursor: { next: "p2" } })
    return res
  }
  w.focus()
  await Promise.all(w.jobs)
  expect(w.timers.size).toBe(1)
  w.services.Layout.PanelState = () => "selected"
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(2)
})

test("narrow History follows active mobile renders even without a desktop tab", async () => {
  const w = windowFixture()
  w.services.Layout.Narrow = () => true
  const props = { ...w.props, placement: "mobile" }
  w.panel.render({}, props)
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(2)
  w.services.Timeline.Changed.Fire()
  w.flush()
  w.panel.render({}, { ...props, active: false })
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(2)
  w.panel.render({}, props)
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
})

test("expanding a stale panel without focus schedules just one fresh read", async () => {
  const w = windowFixture()
  w.focus()
  await Promise.all(w.jobs)
  w.services.Layout.PanelState = () => "selected"
  w.services.Timeline.Changed.Fire()
  w.flush()
  w.services.Layout.PanelState = () => "visible"
  w.list()
  w.list()
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
  w.list()
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(4)
})

test("the rail starts on without opening History and respects the header clock after restart", () => {
  const w = windowFixture()
  expect(w.settings.get("rail").render({}).args[0].checked).toBe(true)
  expect(w.rail()).toBeTruthy()
  const clock = w.slots.get("toggle").render({}, w.props).args[0]
  expect(clock.pressed).toBe(true)
  clock.onPress()
  expect(w.rail()).toBeNull()
  expect(windowFixture(undefined, w.saved).rail()).toBeNull()
})

test("the global rail preference survives restart, session switches and external changes", () => {
  const first = windowFixture()
  first.commands.get("toggle").run()
  const second = windowFixture(undefined, first.saved)
  expect(second.rail()).toBeNull()
  second.session.id = second.props.sessionId = "another"
  second.services.Sessions.RoutedChanged.Fire()
  expect(second.rail()).toBeNull()
  second.commands.get("toggle").run()
  expect(second.rail()).toBeTruthy()
  expect(windowFixture(undefined, first.saved).rail()).toBeTruthy()
  second.services.Store.Value("railVisible", true).Set(false)
  expect(second.rail()).toBeNull()
  expect(second.calls).toEqual([])
})

test("manual reading positions survive restart, stay scoped, and clear on a jump", () => {
  const a = windowFixture()
  const list = a.list()
  list.onScroll({ y: 0, maxY: 3000 })
  list.onVisibleRows({ first: 30, last: 36 })
  list.onScroll({ y: 2100, maxY: 3000 })
  expect(a.saved.get("historyPosition/local/s")).toEqual({ first: "u30", last: "u35" })
  const b = windowFixture(undefined, a.saved)
  expect(b.list().scrollToIndex).toBe(35)
  expect(b.calls).toEqual([])
  b.session.serverId = "other"
  b.services.Sessions.RoutedChanged.Fire()
  expect(b.list().scrollToIndex).toBe(3)
  b.session.serverId = "local"
  b.session.id = b.props.sessionId = "t"
  b.services.Sessions.RoutedChanged.Fire()
  expect(b.list().scrollToIndex).toBe(3)
  b.session.id = b.props.sessionId = "s"
  b.services.Sessions.RoutedChanged.Fire()
  expect(b.list().scrollToIndex).toBe(35)
  b.list().renderRow(41).args[1][0].args[0].onPress()
  expect(b.list().scrollToIndex).toBe(41)
  expect(windowFixture(undefined, b.saved).list().scrollToIndex).toBe(3)
})

test("restoring an unloaded position reads older pages only when History is visible", async () => {
  const saved = new Map([["historyPosition/local/s", { first: "earlier", last: "u0" }]])
  const w = windowFixture(undefined, saved)
  const request = w.services.Server.RequestAsync
  w.services.Server.RequestAsync = async (...args) => {
    const res = await request(...args)
    if (args[1].includes("limit=")) {
      const older = args[1].includes("cursor=")
      Object.assign(res.json, {
        data: [{ type: "user", id: older ? "earlier" : "u0", time: { created: 1 }, text: "prompt" }],
        cursor: older ? {} : { next: "page" },
      })
    }
    return res
  }
  expect(w.list().scrollToIndex).toBeUndefined()
  expect(w.calls).toEqual([])
  w.focus()
  await Promise.all(w.jobs)
  const first = w.list()
  first.onScroll({ y: 0, maxY: 80 })
  first.onVisibleRows({ first: 5, last: 10 })
  first.onScroll({ y: 200, maxY: 280 })
  expect(saved.get("historyPosition/local/s")?.first).toBe("earlier")
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(3)
  expect(w.list().rowKey(0)).toBe("earlier")
  expect(w.list().scrollToIndex).toBe(0)
  first.onScroll({ y: 10, maxY: 280 })
  expect(saved.get("historyPosition/local/s")?.first).toBe("earlier")
})

test("a removed history anchor falls back to the active prompt after the final page", async () => {
  const w = windowFixture(undefined, new Map([["historyPosition/local/s", { first: "gone", last: "gone" }]]))
  w.focus()
  await Promise.all(w.jobs)
  expect(w.list().scrollToIndex).toBe(3)
  expect(w.saved.get("historyPosition/local/s")).toEqual({})
})

test("a completed turn's wider context window survives a restart without persisting any text", async () => {
  const w = windowFixture()
  Object.assign(w.session, { windowStart: "u0", busy: true })
  w.services.Timeline.Turns = () => [
    { role: "user", messageId: "u1", text: "private prompt", timestamp: 1 },
    { role: "assistant", messageId: "a1", text: "private response", timestamp: 2, completed: true, steps: 1 },
  ]
  w.services.Sessions.RoutedChanged.Fire()
  expect(w.saved.size).toBe(0)
  w.session.busy = false
  w.services.Sessions.Changed.Fire(w.session)
  w.flush()
  expect(w.calls).toEqual([])
  expect(w.saved.get("contextWindows/local/s")).toEqual([["u1", "u0"]])
  const restored = windowFixture(undefined, w.saved)
  restored.changeCount(3)
  restored.services.Sessions.RoutedChanged.Fire()
  const user = (id: string) => ({ id, type: "user", text: "prompt", time: { created: 10 } })
  const assistant = (id: string, input?: number) => ({
    id,
    type: "assistant",
    time: { completed: 15 },
    content: [],
    tokens: input === undefined ? undefined : { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  })
  const raw = [
    user("u0"),
    assistant("a0", 940),
    user("u1"),
    ...Array.from({ length: 20 }, (_, n) => assistant("m" + n)),
    user("u2"),
    assistant("a2", 980),
  ]
  restored.services.Server.RequestAsync = async (_, url) => ({
    ok: true,
    json: { data: url.includes("?") ? raw.slice().reverse() : {}, cursor: {} },
  })
  restored.focus()
  await Promise.all(restored.jobs)
  const label = restored.list().renderRow(2).args[1][0].args[1][3].args[1].at(-1)
  expect(label.args[1][0].args[0]).toBe("+40")
  expect(JSON.stringify(Array.from(w.saved))).not.toContain("private")
})

test("rail and panel settings persist independently without resetting older preferences", () => {
  const saved = new Map<string, any>([
    ["railVisible", false],
    ["historyPosition/local/s", { first: "u4", last: "u8" }],
  ])
  const w = windowFixture(undefined, saved)
  expect(Array.from(w.settings.keys())).toEqual(["rail", "panel", "projects"])
  expect(w.settings.get("rail").render({}).args[0].checked).toBe(false)
  expect(w.panel.enabled()).toBe(true)
  expect(w.list().scrollToIndex).toBe(8)
  w.set("panel", false)
  w.commands.get("toggle").run()
  const b = windowFixture(undefined, saved)
  expect(b.rail()).toBeTruthy()
  expect(b.panel.enabled()).toBe(false)
  expect(b.commands.get("open").enabled()).toBe(false)
  b.set("panel", true)
  expect(b.list().scrollToIndex).toBe(8)
  expect(b.commands.get("open").enabled()).toBe(true)
  b.set("rail", false)
  expect(b.rail()).toBeNull()
  expect(b.panel.enabled()).toBe(true)
})

test("disabling History stops panel reads, including pending ones, while rail previews still work", async () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  w.focus()
  w.set("panel", false)
  await Promise.all(w.jobs)
  w.focus()
  expect(w.panel.render({}, w.props)).toBeNull()
  w.services.Timeline.Changed.Fire()
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toEqual(["/api/session/s"])
  w.rail().args[1][0].args[0].onPointerMove({ ny: 1 })
  w.flush()
  await Promise.all(w.jobs)
  expect(w.calls).toHaveLength(3)
  expect(w.preview()).toBeTruthy()
  w.set("rail", false)
  expect(w.preview()).toBeNull()
  w.services.Timeline.Changed.Fire()
  w.flush()
  expect(w.calls).toHaveLength(3)
  w.set("rail", true)
  expect(w.rail()).toBeTruthy()
})

test("settings hide both window overlays and cancel delayed preview reads", () => {
  const w = windowFixture()
  w.rail().args[1][0].args[0].onPointerMove({ ny: 1 })
  w.services.App.Route = () => ({ kind: "settings" })
  w.services.App.RouteChanged.Fire({ kind: "settings" })
  w.flush()
  expect(w.rail()).toBeNull()
  expect(w.preview()).toBeNull()
  expect(w.calls).toEqual([])
  w.services.App.Route = () => ({ kind: "session" })
  expect(w.rail()).toBeTruthy()
  expect(w.preview()).toBeNull()
})

test("project details appear only in the session header and only on hover", () => {
  const w = windowFixture()
  expect(Array.from(w.slots.keys()).sort()).toEqual(["favorite", "preview", "project-current", "rail", "toggle"])
  const slot = w.slots.get("project-current")
  expect(slot.at).toBe("session.header")
  const props = { ...w.props, directory: "/feature", server: "local" }
  const header = () => slot.render({}, props)
  expect(slot.render({}, { ...props, active: false })).toBeNull()
  expect(slot.render({}, w.props)).toBeNull()
  const button = header().args[0]
  button.onHover({ entered: true })
  expect(w.resourceCalls).toEqual([])
  w.flush()
  const card = JSON.stringify(header()).replaceAll("\u200b", "")
  expect(card).toContain("/repo")
  expect(card).toContain("/feature")
  expect(card).toContain("test")
  expect(w.resourceCalls).toEqual(["/api/project", "/api/vcs?location%5Bdirectory%5D=%2Ffeature"])
  button.onPress()
  expect(w.clipboard).toEqual(["/feature"])
  button.onHover({ entered: false })
  expect(header().args[1].at(-1).args[0].open).toBe(false)
})

test("leaving the folder, switching sessions or disabling the setting cancels a pending hover", () => {
  const w = windowFixture()
  const header = () => w.slots.get("project-current").render({}, { ...w.props, directory: "/feature" })
  const hover = header().args[0].onHover
  for (const cancel of [
    () => hover({ entered: false }),
    () => w.services.Sessions.RoutedChanged.Fire(),
    () => w.services.App.RouteChanged.Fire({ kind: "settings" }),
  ]) {
    hover({ entered: true })
    cancel()
    w.flush()
    expect(header().args[1].at(-1).args[0].open).toBe(false)
  }
  hover({ entered: true })
  w.set("projects", false)
  w.flush()
  expect(header()).toBeNull()
  w.set("projects", true)
  expect(header().args[1].at(-1).args[0].open).toBe(false)
  expect(w.resourceCalls).toEqual([])
  expect(w.rail()).toBeTruthy()
})

function favoriteFixture(w: ReturnType<typeof windowFixture>) {
  return {
    menu(id: string, text = "My prompt", role = "user") {
      return w.slots.get("favorite").render({}, { sessionId: w.session.id, messageId: id, role, text }).args[0]
    },
    panel: () => w.panel.render({}, w.props),
    scope: (n: number) => w.panel.render({}, w.props).args[1][1].args[1][n].args[0].onPress(),
    row: (i: number) => w.list().renderRow(i).args[1][0].args[1],
    star: (item: any) => item.args[1][1].args[1][2].args[0],
  }
}

test("native menu, virtual rows, preview and gold marks share the same persistent favorites", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  expect(w.slots.get("favorite").at).toBe("session.message.menu")
  f.menu("u999", "🪴".repeat(75) + "private tail").onPress()
  expect(w.saved.get("favorites")[0].excerpt).toBe("🪴".repeat(71) + "…")
  expect(f.star(w.list().renderRow(999).args[1][0]).pressed).toBe(true)
  expect(w.rail().args[1][0].args[0].shapes[23].fill).toBe("#D99B16")
  railGesture(w).move(239)
  f.star(w.preview().args[1][0]).onPress()
  expect(w.saved.get("favorites")).toEqual([])
  expect(w.jumps).toBeEmpty()
  f.star(w.list().renderRow(42).args[1][0]).onPress()
  expect(favoriteFixture(windowFixture(undefined, w.saved)).menu("u42").pressed).toBe(true)
  w.services.Store.Value("favorites", []).Set([])
  expect(f.menu("u42").pressed).toBe(false)
})

test("favorites filter by server, project and session, and open the exact saved message", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  const route = (id: string, projectId: string, serverId = "local") => {
    Object.assign(w.session, { id, projectId, serverId })
    w.props.sessionId = id
    w.services.Sessions.RoutedChanged.Fire()
  }
  route("one", "p")
  f.menu("reply", "Answer", "assistant").onPress()
  route("two", "p")
  f.menu("same").onPress()
  route("two", "p", "other")
  expect(f.menu("same").pressed).toBe(false)
  f.menu("same").onPress()
  route("three", "q")
  f.menu("last").onPress()
  route("two", "p")
  w.commands.get("favorites").run()
  expect(w.list().count).toBe(4)
  let target = ""
  w.services.Timeline.ScrollToMessage = (session, id) => {
    target = session + "/" + id
    return true
  }
  f.row(1)[0].args[0].onPress()
  expect(target).toBe("")
  f.scope(0)
  expect(w.list().count).toBe(1)
  f.scope(1)
  expect(w.list().count).toBe(2)
  f.row(1)[0].args[0].onPress()
  expect(target).toBe("one/reply")
  w.services.Timeline.ScrollToMessage = () => false
  f.row(1)[0].args[0].onPress()
  expect(w.list().count).toBe(2)
  f.row(1).at(-1).args[0].onPress()
  expect(w.list().count).toBe(1)
  expect(w.calls).toBeEmpty()
})

test("favorites survive the host's 50-session history position limit", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  w.changeCount(2)
  for (let i = 0; i < 55; i++) {
    w.session.id = w.props.sessionId = "session" + i
    w.services.Sessions.RoutedChanged.Fire()
    f.menu("u0").onPress()
  }
  const restored = windowFixture(undefined, w.saved)
  restored.commands.get("favorites").run()
  expect(restored.list().count).toBe(55)
})

function favoriteForm(w: ReturnType<typeof windowFixture>) {
  const f = favoriteFixture(w)
  f.row(0)[1].args[0].onPress()
  const parts = f.panel().args[1]
  const fields = parts.slice(2, 5).map((node: any) => node.args[1][1].args[0].editor)
  const buttons = parts.at(-1).args[1]
  return {
    name: fields[0], tags: fields[1], note: fields[2],
    save: buttons[2].args[0].onPress, cancel: buttons[1].args[0].onPress,
  }
}

test("v1.3 entries can be annotated, searched and grouped after restart without changing the target", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  f.menu("u24", "Original question").onPress()
  w.commands.get("favorites").run()
  const original = w.saved.get("favorites")[0]
  expect(original).not.toHaveProperty("tags")
  const draft = favoriteForm(w)
  draft.name.SetText("discard")
  draft.cancel()
  expect(w.saved.get("favorites")[0]).toEqual(original)
  const edit = favoriteForm(w)
  edit.name.SetText("  New title ")
  edit.note.SetText("first line\nsecond line")
  edit.tags.SetText("Test，#test, 中文")
  edit.save()
  expect(w.saved.get("favorites")[0]).toEqual({
    ...original, name: "New title", tags: ["Test", "中文"], note: "first line\nsecond line",
  })
  f.panel().args[1][1].args[1].at(-1).args[0].onPress()
  const restored = windowFixture(undefined, w.saved)
  restored.commands.get("favorites").run()
  const panel = favoriteFixture(restored)
  const query = panel.panel().args[1][2].args[1][0].args[0].editor
  query.SetText("#中文 second Original")
  expect(restored.list().count).toBe(2)
  expect(panel.row(1)[0].args[0].label).toBe("New title")
  panel.row(1)[0].args[0].onPress()
  expect(restored.jumps).toEqual(["u24"])
  query.SetText("absent")
  expect(panel.panel().args[1][4].args[0]).toBe("favorites.noResults")
})

test("a stale form cannot overwrite another window's edits or restore a deleted favorite", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  f.menu("u1").onPress()
  w.commands.get("favorites").run()
  const form = favoriteForm(w)
  const store = w.services.Store.Value("favorites", [])
  store.Set([{ ...store.Get()[0], name: "Other window" }])
  form.name.SetText("Local")
  form.save()
  expect(store.Get()[0].name).toBe("Other window")
  store.Set([])
  form.save()
  expect(store.Get()).toEqual([])
})

test("overlong annotations are rejected without truncating or dropping a draft", () => {
  const w = windowFixture()
  favoriteFixture(w).menu("u1").onPress()
  w.commands.get("favorites").run()
  const form = favoriteForm(w)
  form.note.SetText("a".repeat(2001))
  form.save()
  expect(w.saved.get("favorites")[0].note).toBeUndefined()
  form.note.SetText("fixed")
  form.save()
  expect(w.saved.get("favorites")[0].note).toBe("fixed")
})

test("stale add and remove buttons preserve another window's annotations", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  const add = f.menu("u8")
  const other = windowFixture(undefined, w.saved)
  favoriteFixture(other).menu("u8").onPress()
  const store = w.services.Store.Value("favorites", [])
  store.Set(store.Get())
  const remove = f.menu("u8")
  w.commands.get("favorites").run()
  const rowRemove = f.row(0).at(-1).args[0]
  other.commands.get("favorites").run()
  const form = favoriteForm(other)
  form.note.SetText("Keep this")
  form.save()
  const infos: string[] = []
  w.services.Toast.Info = (msg) => { infos.push(msg) }
  add.onPress()
  expect(store.Get()[0]?.note).toBe("Keep this")
  remove.onPress()
  rowRemove.onPress()
  expect(store.Get()[0]?.note).toBe("Keep this")
  expect(infos).toEqual(["favorites.conflict", "favorites.conflict"])
  store.Set(store.Get())
  f.menu("u8").onPress()
  expect(store.Get()).toEqual([])
})

test("legacy directory favorites follow resolved projects across sessions without rewriting the store", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  Object.assign(w.session, { directory: "/repo" })
  f.menu("u1").onPress()
  Object.assign(w.session, { projectId: "p" })
  w.services.Sessions.Changed.Fire(w.session)
  f.menu("u2").onPress()
  w.commands.get("favorites").run()
  f.scope(1)
  expect(w.list().count).toBe(2)
  w.services.Store.Value("favoritesByProject", false).Set(true)
  expect(w.list().count).toBe(3)
  const old = { ...w.session }
  w.services.Sessions.Get = (id, server) => id === old.id && server === old.serverId ? old : null
  w.session.id = w.props.sessionId = "other"
  w.services.Sessions.RoutedChanged.Fire()
  expect(w.list().count).toBe(3)
  expect(w.saved.get("favorites")[1].project).toBe("/repo")
  f.menu("u4").onPress()
  f.scope(0)
  const other = w.list()
  w.session.id = w.props.sessionId = "s"
  w.services.Sessions.RoutedChanged.Fire()
  expect(w.list().version).not.toBe(other.version)
})

test("rail magnification stays under a stationary pointer when the rail grows", async () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  w.changeCount(4)
  w.services.Timeline.Changed.Fire()
  w.flush()
  const request = w.services.Server.RequestAsync
  w.services.Server.RequestAsync = async (...args) => {
    const res = await request(...args)
    if (args[1].includes("limit=")) {
      Object.assign(res.json, {
        data: Array.from({ length: 100 }, (_, i) => ({
          type: "user", id: "u" + (3 - i), time: { created: 1 }, text: "Prompt " + (3 - i),
        })),
      })
    }
    return res
  }
  const enlargedOffset = () => {
    const canvas = w.rail().args[1][0].args[0]
    const tick = canvas.shapes.find((shape: any) => shape.rect[2] === 28)
    return tick.rect[1] + 1 - canvas.h / 2
  }
  railGesture(w).move(15)
  expect(enlargedOffset()).toBe(-5)
  w.flush()
  await Promise.all(w.jobs)
  expect(w.list().count).toBe(100)
  expect(enlargedOffset()).toBe(-5)
  const g = railGesture(w)
  g.move(115)
  expect(g.label()).toBe("Prompt 1")
  g.down(115)
  g.up(115)
  expect(w.jumps).toEqual(["u1"])
})

test("one point of click jitter does not reopen the preview or request a new target", () => {
  const w = windowFixture()
  w.services.App.ReducedMotion = () => true
  const g = railGesture(w)
  g.down(120)
  g.up(121)
  g.move(121)
  w.flush()
  expect(w.jumps).toEqual(["u500"])
  expect(w.preview()).toBeNull()
  expect(w.calls).toBeEmpty()
  g.move(122)
  expect(w.preview()).toBeTruthy()
})

test("a queued favorite jump only clears the reading position on a matching timeline anchor", () => {
  const key = "historyPosition/local/s"
  const anchor = { first: "u15", last: "u17" }
  const w = windowFixture(undefined, new Map([[key, anchor]]))
  const f = favoriteFixture(w)
  f.menu("missing").onPress()
  w.commands.get("favorites").run()
  f.row(0)[0].args[0].onPress()
  expect(w.jumps).toEqual(["missing"])
  w.services.Timeline.ActiveMessageChanged.Fire("u9")
  expect(w.saved.get(key)).toEqual(anchor)
  w.flush()
  w.services.Timeline.ActiveMessageChanged.Fire("missing")
  expect(w.saved.get(key)).toEqual(anchor)
  f.menu("u12").onPress()
  f.row(0)[0].args[0].onPress()
  w.services.Timeline.ActiveMessageChanged.Fire("u12")
  expect(w.saved.get(key)).toEqual({})
})

test("favorite labels trim long whitespace before counting Unicode code points", () => {
  const w = windowFixture()
  favoriteFixture(w).menu("u1", " ".repeat(511) + "👋Hi" + "\n".repeat(900) + "🌍").onPress()
  expect(w.saved.get("favorites")[0].excerpt).toBe("👋Hi 🌍")
})

test("tag labels are searchable as displayed and name-only edits preserve legacy tags", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  f.menu("u2").onPress()
  const store = w.services.Store.Value("favorites", [])
  const tags = ["Design review", "#123"]
  store.Set([{ ...store.Get()[0], tags }])
  w.commands.get("favorites").run()
  const edit = favoriteForm(w)
  edit.name.SetText("Updated")
  edit.save()
  expect(store.Get()[0].tags).toEqual(tags)
  const label = f.row(0)[0].args[1][2].args[0]
  expect(label).toBe('#"Design review"  ##123')
  f.panel().args[1][2].args[1][0].args[0].editor.SetText(label)
  expect(w.list().count).toBe(1)
})

test("favorite buttons render stars even when Desktop cannot resolve custom SVG icons", () => {
  const w = windowFixture()
  const f = favoriteFixture(w)
  const entry = f.panel().args[1][0].args[1].at(-1).args[0]
  expect(entry.text).toBe("☆ favorites.title")
  expect(entry.icon).toBeUndefined()
  const button = f.star(w.list().renderRow(999).args[1][0])
  expect(button.text).toBe("☆")
  expect(button.icon).toBeUndefined()
  expect(button.label).toBe("favorites.add")
  button.onPress()
  expect(f.menu("u999").text).toBe("★ favorites.remove")
  railGesture(w).move(239)
  expect(f.star(w.preview().args[1][0]).text).toBe("★")
  entry.onPress()
  const remove = f.row(0).at(-1).args[0]
  expect(remove.text).toBe("★")
  expect(remove.label).toBe("favorites.remove")
  remove.onPress()
  expect(f.menu("u999").text).toBe("☆ favorites.add")
})

test("Peek uses the routed tab directory while header metadata is missing, only for that session and server", () => {
  const w = windowFixture()
  const slot = w.slots.get("project-current")
  const props = { ...w.props, directory: "" }
  const route = { kind: "session", sessionId: "s", directory: "/feature", server: "sidecar" }
  const servers: Array<string | undefined> = []
  const resource = w.services.Server.Resource
  w.services.Server.Resource = (path, version, options) => {
    servers.push(options?.server)
    return resource(path, version, options)
  }
  w.services.App.Route = () => route
  expect(slot.render({}, { ...props, sessionId: "other" })).toBeNull()
  expect(slot.render({}, { ...props, server: "remote" })).toBeNull()
  const button = slot.render({}, props).args[0]
  button.onPress()
  expect(w.clipboard).toEqual(["/feature"])
  button.onHover({ entered: true })
  expect(w.resourceCalls).toBeEmpty()
  w.flush()
  const loaded = { ...props, directory: "/feature", server: "local" }
  expect(slot.render({}, loaded).args[1].at(-1).args[0].open).toBe(true)
  expect(w.resourceCalls).toEqual(["/api/project", "/api/vcs?location%5Bdirectory%5D=%2Ffeature"])
  expect(servers).toEqual(["local", "local"])
  route.server = "remote"
  const remote = slot.render({}, props)
  expect(remote.args[1].at(-1).args[0].open).toBe(false)
  expect(w.resourceCalls).toHaveLength(2)
  remote.args[0].onHover({ entered: true })
  w.flush()
  expect(slot.render({}, props).args[1].at(-1).args[0].open).toBe(true)
  expect(servers).toEqual(["local", "local", "remote", "remote"])
})

test("a late leave from a previous header cannot cancel the new preview", () => {
  const w = windowFixture()
  const slot = w.slots.get("project-current")
  const first = slot.render({}, { ...w.props, directory: "/repo" })
  const next = () => slot.render({}, { ...w.props, sessionId: "next", directory: "/feature" })
  first.args[0].onHover({ entered: true })
  w.services.Sessions.RoutedChanged.Fire()
  next().args[0].onHover({ entered: true })
  first.args[0].onHover({ entered: false })
  w.flush()
  expect(next().args[1].at(-1).args[0].open).toBe(true)
  expect(w.resourceCalls).toEqual(["/api/project", "/api/vcs?location%5Bdirectory%5D=%2Ffeature"])
})

test("Peek retries a failed cached read on the next hover and refreshes after reconnect", () => {
  const w = windowFixture()
  const slot = w.slots.get("project-current")
  const header = () => slot.render({}, { ...w.props, directory: "/feature" })
  const versions = new Set<number>()
  const resource = w.services.Server.Resource
  w.services.Server.Resource = (path, version) => {
    if (path === "/api/project") versions.add(version!)
    if (versions.size === 1) return { status: "error", json: undefined }
    return resource(path)
  }
  function enter() {
    header().args[0].onHover({ entered: true })
    w.flush()
  }
  enter()
  expect(JSON.stringify(header())).toContain("feature")
  header()
  expect(versions.size).toBe(1)
  header().args[0].onHover({ entered: false })
  expect(versions.size).toBe(1)
  enter()
  expect(JSON.stringify(header())).toContain("test")
  expect(versions.size).toBe(2)
  w.services.Server.Connected.Fire(true)
  header()
  expect(versions.size).toBe(3)
  header().args[0].onHover({ entered: false })
  enter()
  header()
  expect(versions.size).toBe(3)
})
