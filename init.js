const plugin = require("@opencode/plugin")
const { createStore } = require("./state/store")
const { createNavigation } = require("./state/navigation")
const { createAnimation } = require("./state/animation")
const { rail } = require("./ui/rail")
const { preview } = require("./ui/preview")
const { panel } = require("./ui/panel")
const { header } = require("./ui/header")

module.exports = plugin.defineWindow((ctx) => {
  const env = {
    ctx,
    App: ctx.GetService("App"),
    System: ctx.GetService("System"),
    Server: ctx.GetService("Server"),
    Sessions: ctx.GetService("Sessions"),
    Timeline: ctx.GetService("Timeline"),
    Layout: ctx.GetService("Layout"),
    I18n: ctx.GetService("I18n"),
    Theme: ctx.GetService("Theme"),
  }
  const state = createStore(env)
  const animation = createAnimation(ctx, env.App)
  const nav = createNavigation(env, state, animation)
  const runtime = { ...env, state, animation, nav }

  ctx.AddSlot({ id: "rail", at: "window.overlay", render: (_, props) => rail(runtime, props) })
  ctx.AddSlot({ id: "preview", at: "window.overlay", render: (_, props) => preview(runtime, props) })
  ctx.AddSlot({ id: "toggle", at: "session.header", render: (_, props) => header(runtime, props) })

  const title = env.I18n.T("history.title")
  ctx.AddPanel({
    id: "history",
    title,
    width: 340,
    pane: "side",
    icon: "clock",
    mobile: { title, order: 45, kind: "menu", icon: "clock" },
    render: (_, props) => panel(runtime, props),
    onFocus: (props) => {
      if (props.sessionId !== state.route?.id) return
      state.panel = true
      state.following = true
      state.demand(state.activeId)
      state.changed.Fire()
    },
    onClose: (props) => {
      if (props.sessionId === state.route?.id) state.panel = false
    },
  })

  ctx.AddCommand({ id: "toggle", title: env.I18n.T("history.toggle"), run: nav.toggle })
  ctx.AddCommand({
    id: "open",
    title: env.I18n.T("history.open"),
    enabled: () => !!env.Sessions.Routed(),
    run: () => env.Layout.OpenPanel("history"),
  })

  function reset(session) {
    nav.close()
    animation.stop()
    state.routeTo(session)
  }

  env.Sessions.RoutedChanged.Connect(() => reset(env.Sessions.Routed()))
  env.Sessions.Changed.Connect(state.sessionChanged)
  env.Timeline.Changed.Connect(state.refresh)
  env.Timeline.ActiveMessageChanged.Connect(state.activate)
  env.App.VisibilityChanged.Connect((shown) => reset(shown ? env.Sessions.Routed() : undefined))
  ctx.Disposing.Connect(() => reset(undefined))
  state.routeTo(env.Sessions.Routed())
})
