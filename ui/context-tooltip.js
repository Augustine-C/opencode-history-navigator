const ui = require("@opencode/ui")

function compact(i18n, number) {
  if (Math.abs(number) < 1000) return i18n.Number(number)
  return i18n.T("history.thousands", { value: i18n.Number(number / 1000, { maxFraction: 1 }) })
}

function signed(i18n, number, short) {
  if (number == null) return "—"
  return (number > 0 ? "+" : "") + (short ? compact(i18n, number) : i18n.Number(number))
}

function contextLabel(i18n, row) {
  const usage = row.context
  let value = signed(i18n, usage?.delta, true)
  if (usage?.baseline) value = i18n.T("history." + usage.baseline, { value: compact(i18n, usage.total) })
  if (usage?.carried) value = i18n.T("history.carried", { value })
  if (row.compacted) value = i18n.T("history.compacted", { value })

  function line(key) {
    const number = usage[key]
    const text = key === "delta" ? signed(i18n, number, false) : number == null ? "—" : i18n.Number(number)
    return i18n.T("history." + key) + "    " + text
  }

  const help =
    usage &&
    [
      i18n.T("history.context"),
      "",
      line("previous"),
      line("total"),
      line("delta"),
      "",
      ...(usage.empty
        ? [i18n.T("history.noMeasurement")]
        : [line("input"), line("cacheRead"), line("cacheWrite"), line("output"), line("reasoning")]),
    ].join("\n")

  return ui.box({ px: 3, py: 2, radius: 3, hover: "surface-selected", help, helpSide: "top" }, [
    ui.text(value, { size: 11, color: "text-muted", tabular: true, noWrap: true }),
  ])
}

module.exports = { contextLabel }
