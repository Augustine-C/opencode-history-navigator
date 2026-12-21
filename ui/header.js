const ui = require("@opencode/ui")

function header(env, props) {
  env.state.changed.Version()
  if (!props.active || !props.sessionId) return null
  return ui.button({
    icon: "clock",
    size: "small",
    variant: "ghost",
    pressed: env.state.railVisible,
    label: env.I18n.T("history.toggle"),
    help: env.I18n.T("history.toggle"),
    onPress: env.nav.toggle,
  })
}

module.exports = { header }
