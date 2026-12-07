# SKILL Studio for VS Code

**One extension ships the whole SKILL Studio surface**: the SKILL Studio Light
and Dark colour themes, the file icon theme, the Markdown preview style, and the
real DeepSeek Harness Chat in the right Secondary Side Bar — with automatic local
DSH startup and VS Code theme following.

SKILL Studio ships **two bundled entries** from one source tree:

- `dist/node/extension.js` — the Node entry (`main`), used by VS Code Desktop's local extension host. This is the entry that hosts the real DSH Chat, starts DSH, and reads VS Code settings.
- `dist/web/extension.js` — the Web Worker entry (`browser`), used by VS Code for the Web (vscode.dev, github.dev) and by `@vscode/test-web`. It keeps the SKILL Studio welcome view and explains why DSH Chat needs the Desktop host.

> **Why two entries?** Version 0.1.1 shipped only a `browser` entry *and* pinned `extensionKind: ["ui"]`. VS Code Desktop then places the extension in the local **Node** extension host (`pickRunningLocation ... [ui] => LocalProcess`), which has no `main` to load. `activate()` resolves without running any code: no Output Channel, no commands, no Webview view provider, and the sidebar spins forever. Shipping a real Node entry removed that failure mode; the Web entry is still required for vscode.dev.

## What it contributes

| Surface | Where | What |
| --- | --- | --- |
| **SKILL Studio Light** / **SKILL Studio Dark** | `Preferences: Color Theme` | Matched colour themes (206 colour ids each) |
| **SKILL Studio File Icons** | `Preferences: File Icon Theme` | The project's own file/folder artwork |
| Markdown preview style | Markdown preview | The same visual contract as the editor, in both palettes |
| SKILL Studio | Activity Bar | Welcome view with lifecycle diagnostics |
| **DSH Chat** | **Secondary Side Bar (right)** | The real DSH Web UI, connected to a local DSH host |

Nothing is forced: installing the extension does not change your current theme.
The themes are selectable, and the two commands below are the explicit opt-in.

The DSH Chat pane embeds the actual DeepSeek Harness client — sessions, streaming
replies, tool calls, approval cards and model/permission selection all behave as
they do in a browser, because that is what runs inside the frame. The extension
contributes the frame, host discovery and startup, authentication, connection
state and the appearance bridge; it does not re-implement chat.

Commands (`SKILL Studio` category):

| Command | Effect |
| --- | --- |
| `Open DSH Chat` (`Ctrl+Alt+D` / `Cmd+Alt+D`) | Focus the right side bar and connect (starts DSH if needed) |
| `Reconnect DSH Chat` | Re-discover the host and rebuild the connection |
| `Restart the DSH Instance Started by This Extension` | Stop and start the host this extension owns |
| `Start Local DSH` / `Stop the DSH Instance Started by This Extension` | Explicit process control |
| `Open DSH in Browser` | Open the same host in the default browser |
| `Show DSH Chat Diagnostics` / `Show Theme Sync Diagnostics` | Host, adapter traffic, theme channel and last error |
| `Apply SKILL Studio Light/Dark Theme` / `Apply SKILL Studio File Icons` | Apply at workspace scope (never your global settings) |
| `Open SKILL Studio` / `Check Status` / `Show Diagnostics` / `Retry View` | The welcome view lifecycle |

Settings:

| Setting | Default | Meaning |
| --- | --- | --- |
| `skillStudio.dshChat.hostMode` | `auto` | `auto` reuses a DSH you already run; `managed` always starts one owned by the extension, which enables the official theme bridge |
| `skillStudio.dshChat.autoStart` | `true` | Start a local DSH when none is running |
| `skillStudio.dshChat.serverUrl` | `""` | Optional `dsh web` launch URL; empty means auto-detect |
| `skillStudio.dshChat.adapterPort` | `0` | Preferred loopback port for the bridge (`0` = OS-assigned) |
| `skillStudio.dshChat.autoStartCommand` | `""` | Launcher used instead of the detected `dsh`, when set |
| `skillStudio.dshChat.autoStartArgs` | `[]` | Extra arguments; leave empty so the extension builds the theme-bridge-aware form |
| `skillStudio.dshChat.autoStartTimeoutMs` | `45000` | How long to wait for the launch URL |
| `skillStudio.dshChat.stopOnExit` | `true` | Stop only the host this extension started when VS Code exits |
| `skillStudio.themeSync.enabled` | `true` | Make the DSH Chat follow VS Code's colours, fonts and sizes |
| `skillStudio.themeSync.followFontSize` | `true` | Map UI/editor sizes onto the DSH text/code sizes |
| `skillStudio.themeSync.extraTokens` | `{}` | Extra DSH alias-token overrides (`{ light, dark }` pairs) |

## Theme following

The DSH Chat follows the active VS Code theme, the UI font, and the editor font
and size, and it updates live when any of them change.

Which channel carries it depends on who owns the DSH host:

- **A host this extension started** (`hostMode: "managed"`, or `auto` with nothing
  running): the shipped DSH client plugin applies the colours through DSH's
  **official** theme service (`ctx.theme.overrideTokens`). Its status reports
  `official-override-tokens`.
- **A host you started yourself** (DSH Desktop, or `dsh web` in a terminal): the
  extension cannot inject a client plugin into a process it does not own, so a
  small agent inside the served document applies the same values through DSH's own
  token custom properties. The header tooltip says which channel is live.

A host you started is **never killed**; `hostMode: "managed"` is the explicit way
to ask for an extension-owned host instead of adopting yours.

## Requirements

- Node.js 20 or newer, npm (for development)
- VS Code 1.91 or newer (Desktop, for DSH Chat)
- A local DSH: DSH Desktop, or `dsh` on `PATH` for automatic startup

## Install dependencies and run the automated tests

From this directory:

```sh
npm install
npm run build
npm run check
npm run test:unit          # 49 unit tests; no VS Code or DSH needed

# Web host: @vscode/test-web in Chromium
npx playwright install chromium
npm run test:web

# Desktop host: downloads a VS Code Desktop build and runs the real extension host
npm run test:desktop
```

`test:unit` covers the transport primitives against a fake DSH host, the theme
derivation, the launcher and process ownership, the adapter access policy, the
frame injection, and the contributed assets.

## Package and install in VS Code Desktop

```sh
npm run package:vsix
code --install-extension .\skill-studio-0.3.0.vsix
```

Then pick a theme in `Preferences: Color Theme`, and run **SKILL Studio: Open DSH
Chat** (`Ctrl+Alt+D`). If no DSH is running, the extension starts one.

## How the DSH transport works

The DSH Web UI authenticates every request with a signed HttpOnly cookie bound to
its own authority, and its `/api` fence refuses cross-site origins. A Webview
(`vscode-webview://…`) is cross-site, so the extension host runs a **loopback
adapter**: the frame points at `http://127.0.0.1:<adapter>/dsh-<token>/`, and the
adapter adds the DSH `Host` and cookie while dropping the browser's
`Origin`/`Referer`/`Sec-Fetch-*`.

The adapter binds `127.0.0.1` only and admits a request through the per-start
secret plus browser-authored fetch metadata; a forged `Sec-Fetch-Site` without the
secret is refused. It never forwards a request as authenticated without passing
that policy, drops upstream `Set-Cookie`, and its `__status` endpoint exposes
health and counters but no credential.

For a host the extension starts, the launch URL's `?token=` is redeemed for the
session cookie, so the signing secret in `$DSH_HOME/.credentials.yaml` is not read
at all on that path. It is only a fallback for adopting a host that printed no URL.

See [`../docs/poc/vscode-unified-studio.md`](../docs/poc/vscode-unified-studio.md)
for the full design, the verified evidence and the known limits.

## Scope and known limitations

- **No IDE bridge** yet: clicking a file inside DSH does not open the VS Code editor.
- **The built-in Chat entry cannot be rebound.** VS Code 1.149 exposes no public API
  for it, so the DSH Chat is a first-class shortcut and titled menu entry beside a
  native Chat that is left untouched.
- **A reused DSH gets the fallback theme channel**, by design (see above).
- **DSH Chat requires VS Code Desktop.** In vscode.dev the view explains the limitation.
- **No Marketplace publication.**
