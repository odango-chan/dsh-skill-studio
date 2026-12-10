# SKILL Studio for VS Code

**One extension ships the whole SKILL Studio surface**: the SKILL Studio Light and Dark colour themes, the
file icon theme, the Markdown preview style, and the real DeepSeek Harness Chat in the right Secondary Side
Bar — with an automatically managed, per-window DSH instance and VS Code theme following.

The extension ships **two bundled entries** from one source tree:

- `dist/node/extension.js` — the Node entry (`main`), used by VS Code Desktop's local extension host. This is
  the entry that hosts the real DSH Chat, starts the managed DSH instance and reads VS Code settings.
- `dist/web/extension.js` — the Web Worker entry (`browser`), used by VS Code for the Web and by
  `@vscode/test-web`. It keeps the SKILL Studio welcome view and explains why DSH Chat needs the Desktop host.

## What it contributes

| Surface | Where | What |
| --- | --- | --- |
| **SKILL Studio Light** / **SKILL Studio Dark** | `Preferences: Color Theme` | Matched colour themes (206 colour ids each) |
| **SKILL Studio File Icons** | `Preferences: File Icon Theme` | The project's own file/folder artwork |
| Markdown preview style | Markdown preview | The same visual contract as the editor, in both palettes |
| SKILL Studio | Activity Bar | Welcome view with lifecycle diagnostics |
| **DSH Chat** | **Secondary Side Bar (right)** | The real DSH Web UI, served by this window's managed DSH instance |

Nothing is forced: installing the extension does not change your current theme or your DSH installation.

The DSH Chat pane embeds the actual DeepSeek Harness client — sessions, streaming replies, tool calls,
approval cards and model/permission selection all behave as they do in a browser, because that is what runs
inside the frame. The extension contributes the frame, the managed instance lifecycle, authentication,
connection state and the appearance bridge; it does not re-implement chat.

## Instance rules

- **Every VS Code window gets its own DSH instance**, started by this extension with its own isolated
  `DSH_HOME` (sessions, storages, logs and plugins are private to that window).
- **A DSH you started is never touched.** DSH Desktop, a terminal `dsh web`, another application's DSH and
  another window's DSH are never discovered, adopted, themed or stopped.
- Closing the Chat keeps the instance. Reopening reuses it. An extension-host reload restores the same
  instance after identity verification. A real window close is cleaned up by a verified reaper.
- Your credential document and model configuration are supplied to the managed instance **read-only** through
  per-process loader overlays: nothing is copied, and nothing is written to your DSH profile.

## Theme following

The DSH Chat follows the active VS Code colour theme, the measured UI font, the editor font and the font
sizes, and it updates live — switching the theme or changing `editor.fontSize` never reloads the DSH document
and never recreates a session.

The appearance is applied by a real DSH client plugin (`dsh-companion/`, deployed into the instance from this
VSIX) through DSH's **official** theme service — `ctx.theme.overrideTokens("skill-studio-theme-bridge", …)`.
There is no DOM styling, no injected stylesheet, no `!important`. UI text and code are mapped from different
sources (measured workbench font vs `editor.fontFamily`/`editor.fontSize`). The companion validates the
payload schema (version, source, revision, token allow-list, font ranges) and restores DSH's native theme on
disposal.

## Commands (`SKILL Studio` category)

| Command | Effect |
| --- | --- |
| `Open DSH Chat` (`Ctrl+Alt+D` / `Cmd+Alt+D`) | Focus the right side bar and connect (restoring or starting this window's instance) |
| `Restore DSH Chat` | Re-verify and restore this window's instance, or start a new one |
| `Reconnect DSH Chat` | Reconnect the adapter to the same instance |
| `Restart the DSH Instance Started by This Extension` | Stop and start this window's instance |
| `Start Local DSH` / `Stop the DSH Instance Started by This Extension` | Explicit process control for the owned instance |
| `Open DSH in Browser` | Open this window's instance in the default browser |
| `Show DSH Chat Diagnostics` / `Show Theme Sync Diagnostics` | Instance identity, registry, adapter traffic, theme channel and last error |
| `Apply SKILL Studio Light/Dark Theme` / `Apply SKILL Studio File Icons` | Apply at workspace scope (never your global settings) |
| `Open SKILL Studio` / `Check Status` / `Show Diagnostics` / `Retry View` | The welcome view lifecycle |

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `skillStudio.dshChat.adapterPort` | `0` | Preferred loopback port for the connection bridge (`0` = OS-assigned) |
| `skillStudio.dshChat.autoStartCommand` | `""` | Optional absolute DSH launcher path; empty uses the DSH Desktop launcher, then `dsh` on PATH |
| `skillStudio.dshChat.autoStartTimeoutMs` | `45000` | How long to wait for the managed instance's launch URL |
| `skillStudio.dshChat.stopOnExit` | `true` | Stop this window's instance when the window really closes |
| `skillStudio.themeSync.enabled` | `true` | Make the DSH Chat follow VS Code's colours and fonts |
| `skillStudio.themeSync.followFontSize` | `true` | Map UI/editor sizes onto the DSH text/code sizes |
| `skillStudio.themeSync.extraTokens` | `{}` | Extra DSH alias-token overrides (`{ light, dark }` pairs) |

There is deliberately no "reuse my DSH" setting: adopting a process the extension did not start would mean
either theming a document it does not own or killing the user's own DSH. Both are refused by design.

## Security boundary

- The managed DSH binds `127.0.0.1` only (`--host 127.0.0.1`) on an OS-assigned port.
- The extension's loopback adapter admits the frame's own document loads by browser-authored fetch metadata;
  every other request needs a per-start secret header/protocol token; a foreign `Origin` is refused and no
  CORS is granted. `__status` exposes health, upstream authority and counters — never a cookie or launch
  token.
- The DSH launch URL (its one-shot token) is stored in VS Code SecretStorage, not on disk or in logs.

## Known limits

- Native Chat rebinding is impossible with public VS Code 1.149 APIs; the DSH Chat is a first-class
  Secondary Side Bar view with a shortcut, palette and view-title entries, and the native Chat is untouched.
- Full credential isolation would require copying your secret file, which this extension never does; the
  managed instance shares your `.credentials.yaml` through the documented DSH credentials `path` setting.
- No IDE bridge (clicking a file in DSH does not open the editor), no Web-host chat, no CA Mode, no WSL.
- The instance identity probe and reaper are Windows-specific this round; other desktop platforms load the
  extension but the managed-instance lifecycle is not verified there.

## Develop

```powershell
cd vscode-extension
npm install
npm run build
npm run check
npm run test:unit
npm run test:desktop
npm run package:vsix
```

A full Windows GUI acceptance driver lives at `test/gui/acceptance.cjs` (documented in
[`../docs/poc/vscode-unified-studio.md`](../docs/poc/vscode-unified-studio.md)).
