# History Navigator

Browse a conversation by prompt, preview the final reply, and see how each turn changed the context window. Project Peek shows the full working directory and project root on hover.

History Navigator is a standalone GUI plugin for [OpenCode Desktop 2.6.6 and 2.6.7](https://github.com/anomalyco/opencode/releases/tag/v2.6.7) (Psychoscript contract 1.22). It runs inside the official desktop app. OpenCode Front's Electron/browser plugin manager and the OpenCode TUI use different plugin formats.

## Install

Choose one installation method. If you previously installed the ZIP, move its `history-navigator` directory out of the desktop plugins folder before switching to the GitHub package.

### From GitHub

Add the GitHub specifier to the existing `plugins` array in `~/.config/opencode/opencode.jsonc` (or `opencode.json`).

```json
{
  "plugins": ["github:Augustine-C/opencode-history-navigator#main"]
}
```

Alternatively, let the CLI add the same entry to your global configuration.

```sh
opencode plugin add 'github:Augustine-C/opencode-history-navigator#main'
```

OpenCode follows the `main` branch for updates. To pin a revision, replace `main` with its full commit hash. For a local checkout, use the absolute path to the repository directory in the same array.

Use the desktop app's own local server. Approve the plugin when prompted, then check **Settings → Extensions → Plugins**. Open a conversation and run **Open conversation history** from the command palette. See the [OpenCode plugin configuration guide](https://opencode.ai/docs/plugins/) for project configuration and updates.

### From a ZIP

Build the plugin with `bun run package:zip` or use a packaged `history-navigator-*.zip`. Extract it into the desktop plugin directory for your platform. Check that the resulting manifest path matches the table below.

| OS | Manifest location |
| --- | --- |
| macOS | `~/Library/Application Support/rune-opencode/plugins/history-navigator/plugin.toml` |
| Windows | `%APPDATA%\rune-opencode\plugins\history-navigator\plugin.toml` |
| Linux | `${XDG_DATA_HOME:-$HOME/.local/share}/rune-opencode/plugins/history-navigator/plugin.toml` |

At the next desktop launch, review the plugin trust prompt.

### From source

For a local test, unpack the build into a separate directory so the hot reloader only scans the plugin's runtime files. The desktop executable name varies by platform.

```sh
bun run package:zip
unzip -o dist/history-navigator-1.1.0.zip -d dist/local
opencode-desktop --plugin-dir "$PWD/dist/local/history-navigator" --plugin-hot
```

## Configure the three modules

Open **Settings → Extensions → Plugins** and scroll to **History Navigator**. The three switches are independent and on by default. Updating from 1.0.9 keeps your saved rail visibility, reading positions and context boundaries.

| Switch | Effect |
| --- | --- |
| History Rail | Show message markers and hover previews. The header clock and **Toggle history rail** change the same setting. |
| History Panel | Offer the History tab and **Open conversation history** command. Turning this off closes the active History panel. |
| Project Peek | Show folder controls in the sidebar, Home and the session header. Turning this off stops project lookups. |

If you installed the standalone Project Peek ZIP, disable it or move its folder out of the plugins directory to avoid duplicate controls. GitHub users can keep their current configuration and update with the following command, then restart Desktop.

```sh
opencode plugin update 'github:Augustine-C/opencode-history-navigator#main'
```

## Project Peek

Hover over the folder icon in a conversation header, the project row at the top of the sidebar, or a folder below the Home search field. Desktop exposes no hover slot on its built-in project rows, so these controls are separate. Use the sidebar arrow to expand other project folders, or scroll horizontally through the Home list.

Click the icon or row to copy its full path. In a Git worktree, the current row copies the working directory. Its card also shows the main checkout when available. Expand the list and click the main project row to copy that path.

The list uses the current server's non-archived projects in recent activity order. It can include folders outside the native navigation list. Chat counts include top-level sessions known to Desktop. The active project's card shows the Git branch when available. The plugin reads project metadata through OpenCode and does not store paths or read the clipboard.

## Navigate

History rows and rail cards show the prompt as a single bold line above a quieter, two-line reply excerpt. The preview folds whitespace and Markdown blocks into one paragraph, keeps inline emphasis and code, and shows link labels. Click anywhere on the card to jump to the full conversation.

- Open a conversation and choose **Open conversation history** from the command palette, or pick **History** in the side panel's **+** menu. Narrow windows offer **History** under **More**.
- Click a row to reveal its prompt. Scrolling the list by hand pauses automatic following. Click a row or jump from the rail to resume.
- Use the header clock or **Toggle history rail** to hide or show the rail. With at least two prompts indexed, the rail sits along the trailing edge of the conversation. Opening or resizing History, Context or Review moves both the rail and the preview with the divider. In narrow windows the rail stays on the window edge, including when switching to Changes. Hover for a preview. Click the rail or card to jump. There is no drag navigation.
- Focus the rail and use **↑ / ↓** to move one prompt, **Page Up / Page Down** to move ten, **Home / End** to reach the first or last indexed prompt, or **Escape** to dismiss a preview. Reduced motion makes width changes immediate.

## Saved preferences

Desktop remembers the rail toggle across conversations and restarts. After you scroll History by hand, reopening the panel restores the messages you were reading. The virtual list restores by message ID, so the pixel offset may change when rows wrap or the window is resized. If needed, History reads older pages while the panel is visible. When the saved prompt no longer exists, History follows the active prompt.

OpenCode keeps the position and context window records separately for each server, folder and session. Each setting retains the 50 most recently used sessions. The plugin saves only the module switches and message IDs in Desktop's local plugin store. Message text, Markdown previews and token counts stay in memory.

## Read the numbers

Each sent user message starts a row. A new prompt, shell command or idle boundary ends the reply. Each assistant message counts as one step, including tool-only steps. The preview takes the last assistant message with public text. Hover over the prompt time to see the local date and time.

Hover over the context change to inspect the exact token counts. Each reading adds input, output, reasoning, cache reads and cache writes. The signed change compares consecutive end-of-turn readings, including across model and provider changes. The first reading establishes a baseline. Compare exact counts before rounding the displayed values.

The latest turn uses the desktop's current message window. For completed turns, the plugin saves the observed window boundary so it can replay the same reading after a restart. The live header takes precedence for the current turn. For earlier history with no recorded boundary, it uses the 20 messages Desktop would initially load at that point. If a turn reports no tokens, the header can reuse an earlier reading in that window. History marks this as **carried over**. An empty window of measurements reads zero. An explicit zero is also valid.

A completed compaction clears earlier readings until a new measurement arrives. A dash means the turn is still running or a comparison lacks a reading. The first reading after a missing baseline is available in the tooltip, and the next turn resumes normal comparisons.

## Loading and limits

With **Keep side panel open across sessions** enabled, the rail follows the visible tab, including third-party plugin tabs. Desktop exposes tab visibility without the dock location. History Navigator ignores the built-in terminal and treats other tabs as side tabs. A third-party bottom dock can therefore move the rail when the side panel is closed. An empty side region falls back to the session's saved state.

The plugin declares no privileged capabilities. It uses the active service connection for read-only session and project requests and keeps the index in window memory.

The initial index comes from the host timeline. Opening History or pausing over a prompt reads the original messages in pages of 100. Switching away from History or collapsing the panel pauses background reads. The rail keeps tracking the timeline. Returning to History or hovering over the rail refreshes stale details. Scrolling toward the top loads older details. **Load earlier messages** requests another page. Counts and positions refer to the indexed range and can change as earlier prompts arrive. Very distant jumps are subject to the host's history paging and timeout limits.

Offline fixtures and failed reads can show a labelled **Summary** from the host. This may combine several steps. Only original messages supply exact last replies and context changes. Use **Retry loading history** to retry failed requests.

## Development

Use [Bun](https://bun.sh/) and the `zip` command. Run these commands from the repository root. The desktop client supplies the plugin runtime, so no dependency install is needed.

```sh
bun run test
bun run package:zip
```

Run `bun run check` to test and package together. The build reads the version from `plugin.toml` and writes `dist/history-navigator-<version>.zip`. The archive includes only the plugin files, README and license.

## License

[MIT](LICENSE). Originally developed in [OpenCode Front](https://github.com/Augustine-C/opencode-front).
