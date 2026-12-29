const { createFavorites } = require("./state/favorites")
const { star } = require("./ui/favorites")
const plugin = require("@opencode/plugin")
const { createStore } = require("./state/store")
const { createNavigation } = require("./state/navigation")
const { createAnimation } = require("./state/animation")
const { rail } = require("./ui/rail")
const { preview } = require("./ui/preview")
const { panel } = require("./ui/panel")
const { registerProjectPeek } = require("./ui/project-peek")
const { registerSettings } = require("./ui/settings")
const { header } = require("./ui/header")

module.exports = plugin.defineWindow((ctx) => {
  const env = {
    ctx,
    App: ctx.GetService("App"),
    System: ctx.GetService("System"),
    Store: ctx.GetService("Store"),
    Server: ctx.GetService("Server"),
    Sessions: ctx.GetService("Sessions"),
    Timeline: ctx.GetService("Timeline"),
    Layout: ctx.GetService("Layout"),
    I18n: ctx.GetService("I18n"),
    Theme: ctx.GetService("Theme"),
  }
  const state = createStore(env)
  const preferences = state.preferences
  const panelEnabled = () => preferences.panel.Get()
  registerSettings(env, preferences)
  registerProjectPeek(env, preferences.projects)
  const animation = createAnimation(ctx, env.App)
  const nav = createNavigation(env, state, animation)
  const favorites = createFavorites(env, state)
  const runtime = { ...env, state, animation, nav, favorites }

  ctx.AddSlot({
    id: "favorite",
    at: "session.message.menu",
    render: (_, props) => env.Sessions.Routed()?.id === props.sessionId
      ? star(runtime, props.messageId, props.text, props.role, true)
      : null,
  })
  ctx.AddCommand({
    id: "favorites",
    title: favorites.t("title"),
    enabled: () => panelEnabled() && !!env.Sessions.Routed(),
    run: () => {
      favorites.show(true)
      env.Layout.OpenPanel("history")
    },
  })

  ctx.AddSlot({
    id: "rail",
    at: "window.overlay",
    render: (_, props) => (env.App.Route().kind === "session" ? rail(runtime, props) : null),
  })
  ctx.AddSlot({
    id: "preview",
    at: "window.overlay",
    render: (_, props) => (env.App.Route().kind === "session" ? preview(runtime, props) : null),
  })
  ctx.AddSlot({ id: "toggle", at: "session.header", render: (_, props) => header(runtime, props) })

  const title = env.I18n.T("history.title")
  ctx.AddPanel({
    id: "history",
    title,
    enabled: panelEnabled,
    width: 340,
    pane: "side",
    icon: "clock",
    mobile: { title, order: 45, kind: "menu", icon: "clock" },
    render: (_, props) => (panelEnabled() ? panel(runtime, props) : null),
    onFocus: (props) => {
      if (!panelEnabled() || !state.route || props.sessionId !== state.route.id) return
      state.position.reopen()
      state.demand(state.position.target() || state.activeId)
      state.changed.Fire()
    },
  })

  ctx.AddCommand({ id: "toggle", title: env.I18n.T("history.toggle"), run: nav.toggle })
  ctx.AddCommand({
    id: "open",
    title: env.I18n.T("history.open"),
    enabled: () => panelEnabled() && !!env.Sessions.Routed(),
    run: () => {
      favorites.show(false)
      env.Layout.OpenPanel("history")
    },
  })

  function reset(session) {
    nav.close()
    animation.stop()
    state.routeTo(session)
    favorites.index()
  }

  let visible = true
  function syncRoute(force = false) {
    const session = visible && (preferences.rail.Get() || panelEnabled()) ? env.Sessions.Routed() : undefined
    if (force || !state.current(session)) reset(session)
  }

  preferences.panel.Changed.Connect((enabled) => {
    if (!enabled) env.Layout.ClosePanel("history")
    syncRoute()
  })
  preferences.rail.Changed.Connect(() => syncRoute())
  env.Sessions.RoutedChanged.Connect(() => syncRoute(true))
  env.App.RouteChanged.Connect((route) => {
    if (route.kind !== "session") nav.close()
  })
  env.Sessions.Changed.Connect(state.sessionChanged)
  env.Timeline.Changed.Connect(state.refresh)
  env.Timeline.ActiveMessageChanged.Connect(state.activate)
  env.App.VisibilityChanged.Connect((shown) => {
    visible = shown
    syncRoute()
  })
  ctx.Disposing.Connect(() => reset(undefined))
  syncRoute()
})
