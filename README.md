# History Navigator

Browse a conversation by prompt, preview the final reply, and see how each turn changed the context window.

History Navigator is a standalone GUI plugin for [OpenCode Desktop 2.6.6](https://github.com/anomalyco/opencode/releases/tag/v2.6.6) (Psychoscript contract 1.22). It runs inside the official desktop app. OpenCode Front's Electron/browser plugin manager and the OpenCode TUI use different plugin formats.

## Install

Build the plugin with `bun run build` or use a packaged `history-navigator-*.zip`. Extract it into the desktop plugin directory for your platform. Check that the resulting manifest path matches the table below.

| OS | Manifest location |
| --- | --- |
| macOS | `~/Library/Application Support/rune-opencode/plugins/history-navigator/plugin.toml` |
| Windows | `%APPDATA%\rune-opencode\plugins\history-navigator\plugin.toml` |
| Linux | `${XDG_DATA_HOME:-$HOME/.local/share}/rune-opencode/plugins/history-navigator/plugin.toml` |

At the next desktop launch, review the plugin trust prompt. Manage the plugin under **Settings → Extensions → Plugins**. The plugin declares no privileged capabilities. It uses the active service connection for read-only session requests and keeps the index in window memory.

To try the source from this repository for one launch, use the official desktop executable and an absolute path. The name of the executable varies by platform.

```sh
opencode-desktop --plugin-dir "$PWD" --plugin-hot
```

## Navigate

- Open a conversation and choose **Open conversation history** from the command palette, or pick **History** in the side panel's **+** menu. Narrow windows offer **History** under **More**.
- Click a row to reveal its prompt. Scrolling the list by hand pauses automatic following. Click a row or reopen the panel to resume.
- Use the header clock or **Toggle history rail** to hide or show the rail. With at least two prompts indexed, the rail sits along the trailing edge of the conversation. Opening or resizing History, Context or Review moves both the rail and the preview with the divider. In narrow windows the rail stays on the window edge, including when switching to Changes. Hover for a preview. Click the rail or card to jump. There is no drag navigation.
- Focus the rail and use **↑ / ↓** to move one prompt, **Page Up / Page Down** to move ten, **Home / End** to reach the first or last indexed prompt, or **Escape** to dismiss a preview. Reduced motion makes width changes immediate.

## Read the numbers

Each sent user message starts a row. A new prompt, shell command or idle boundary ends the reply. Each assistant message counts as one step, including tool-only steps. The preview takes the last assistant message with public text. Hover over the prompt time to see the local date and time.

Hover over the context change to inspect the exact token counts. Each reading adds input, output, reasoning, cache reads and cache writes. The signed change compares consecutive end-of-turn readings, including across model and provider changes. The first reading establishes a baseline. Compare exact counts before rounding the displayed values.

The latest turn uses the desktop's current message window. While the session stays open, the plugin remembers the window boundary for each observed turn. For earlier history with no recorded boundary, it uses the 20 messages Desktop 2.6.6 would initially load at that point. If a turn reports no tokens, the header can reuse an earlier reading in that window. History marks this as **carried over**. An empty window of measurements reads zero. An explicit zero is also valid.

A completed compaction clears earlier readings until a new measurement arrives. A dash means the turn is still running or a comparison lacks a reading. The first reading after a missing baseline is available in the tooltip, and the next turn resumes normal comparisons.

## Loading and limits

The initial index comes from the host timeline. Opening History or pausing over a prompt reads the original messages in pages of 100. Scrolling toward the top loads older details. **Load earlier messages** requests another page. Counts and positions refer to the indexed range and can change as earlier prompts arrive. Very distant jumps are subject to the host's history paging and timeout limits.

Offline fixtures and failed reads can show a labelled **Summary** from the host. This may combine several steps. Only original messages supply exact last replies and context changes. Use **Retry loading history** to retry failed requests.

## Development

Use [Bun](https://bun.sh/) and the `zip` command. Run these commands from the repository root. The desktop client supplies the plugin runtime, so no dependency install is needed.

```sh
bun run test
bun run build
```

Run `bun run check` to test and package together. The build reads the version from `plugin.toml` and writes `dist/history-navigator-<version>.zip`. The archive includes only the plugin files, README and license.

## License

[MIT](LICENSE). Originally developed in [OpenCode Front](https://github.com/Augustine-C/opencode-front).
