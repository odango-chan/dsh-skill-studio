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
inside the frame. The extension contributes the frame, the managed instance lifecycle, authentication and the
appearance bridge; it does not re-implement chat.

The pane has no extension-owned header, status bar or toolbar: when the Chat is connected the real DSH UI
fills the whole view. Connecting, starting and error states (with a Retry button) are drawn only inside that
same content area, so they never take a permanent second row from the Chat. Operational commands stay in the
Command Palette instead of duplicating the DSH UI or the view title.

## Instance rules

- **Every VS Code window gets its own DSH instance**, started by this extension with its own isolated
  `DSH_HOME` (sessions, storages, logs and plugins are private to that window).
- **A DSH you started is never touched.** DSH Desktop, a terminal `dsh web`, another application's DSH and
  another window's DSH are never discovered, adopted, themed or stopped.
- Closing the Chat keeps the instance. Reopening reuses it. An extension-host reload restores the same
  instance after identity verification. A real window close is cleaned up by a verified reaper.
- Stopping or reaping an instance always re-verifies PID, process creation time and executable path first.
  A recycled PID, a mismatched process or an unknown probe result is never killed; the stale record is left
  for a later verified pass. Another live window's instance is never adopted or stopped.
- Your credential document and model configuration are supplied to the managed instance **read-only** through
  per-process loader overlays: nothing is copied, and nothing is written to your DSH profile.

## Theme following

The DSH Chat follows the active VS Code colour theme, the measured UI font, the editor font and the font
sizes, and it updates live — switching the theme or changing `editor.fontSize` never reloads the DSH document
and never recreates a session.

The colour/brand layer is applied by a real DSH client plugin (`dsh-companion/`, deployed into the instance
from this VSIX) through DSH's **official** theme service — `ctx.theme.overrideTokens(
"skill-studio-theme-bridge", …)`. It injects no CSS rules of its own, writes no colour styles over the DOM,
takes over no DSH colour-token ownership and uses no `!important`. A limited typography exception writes only
DSH's agreed font CSS custom properties, snapshotting the previous value/priority/existence and restoring them
when sync is disabled or the companion is disposed; the presenter attributes (`data-ds-dark-theme` /
`data-ds-theme-source`) and `color-scheme` are set only in the managed instance, never in standalone mode. UI
text and code are mapped from different sources (measured workbench font vs `editor.fontFamily`/
`editor.fontSize`). The companion validates the payload schema (version, source, revision, token allow-list,
font ranges) and restores DSH's native theme on disposal. Turning `skillStudio.themeSync.enabled` off
(or failing closed on an unsupported DSH) sends an explicit clear to the companion, so the last VS Code
palette is not left frozen in the DSH document.

The theme definition itself is a single contract owned by the DSH side:
`dsh-companion/contract.cjs` (brand palette, semantic split, 88 token rules, the verified DSH
`0.2.2-rc.5` token allow-list). The VS Code side consumes a generated copy
(`theme/dsh-theme-contract.cjs`; `npm run check` fails if it drifts), so the extension never owns a second
brand palette. VS Code keeps the base appearance (canvas, panels, text, borders, code-block background,
fonts); SKILL Studio owns the brand (primary buttons, send button, hover/focus, links, selection, user
bubble, product emphasis). Driving the VS Code button colour does **not** repaint the DSH brand. In a
high-contrast theme every rule defers to the editor's contrast colours. The same contract also gives the
companion a standalone brand-default layer for plain DSH (`window.parent === window`), which is a boundary
for the future independent DSH Theme product, not a shipped installer. See
[`docs/design/02-dsh-theme-productization.md`](../docs/design/02-dsh-theme-productization.md),
[`docs/design/03-theme-token-mapping.md`](../docs/design/03-theme-token-mapping.md) and the GUI evidence in
[`docs/evidence/theme/`](../docs/evidence/theme/).

## Markdown preview

Markdown and `SKILL.md` open in the normal text editor. The preview is purely VS Code's native Markdown
preview: use the editor-title **Open Preview to the Side** action, the Command Palette, or `Ctrl+K V`
(`Cmd+K V`). It opens in the editor group beside the source, follows unsaved edits live, reuses the existing
preview instead of duplicating it, and closing it returns to a single editor. The extension does not ship a
Markdown renderer, a second preview webview or an auto-opened preview; it only contributes
`markdown.previewStyles` so the native preview matches the SKILL Studio palettes.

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
| `skillStudio.dshChat.autoStartCommand` | `""` | Optional absolute DSH launcher path; empty uses the DSH Desktop launcher, then `dsh` on PATH. Machine-scoped: only user/machine settings can set it, and it is refused in Restricted Mode |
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

- Native Chat rebinding/hiding is impossible with public VS Code 1.149 APIs (view visibility contributions
  only address the extension's own view, and `chat.disableAIFeatures` disables far more than the Chat view);
  the DSH Chat is a first-class Secondary Side Bar view with a shortcut and Command Palette entries, and the
  native Chat is untouched. Hide the native Chat view once through VS Code's view menu if you do not want it
  beside DSH — VS Code remembers your layout.
- Full credential isolation would require copying your secret file, which this extension never does; the
  managed instance shares your `.credentials.yaml` through the documented DSH credentials `path` setting.
- No IDE bridge yet: clicking a file in DSH does not open the editor. The design for the next phase is in
  [`../docs/poc/vscode-ide-bridge.md`](../docs/poc/vscode-ide-bridge.md) (design only, not implemented).
- No Web-host chat, no CA Mode, no WSL.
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
