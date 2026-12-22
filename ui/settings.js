const ui = require("@opencode/ui")

function registerSettings({ ctx, I18n }, preferences) {
  for (const id of ["rail", "panel", "projects"]) {
    const value = preferences[id]
    const title = I18n.T("settings." + id)
    ctx.AddSetting({
      id,
      title,
      description: I18n.T("settings." + id + ".description"),
      render: () =>
        ui.switch({
          label: title,
          checked: value.Get(),
          onChange: (event) => value.Set(event.checked),
        }),
    })
  }
}

module.exports = { registerSettings }
