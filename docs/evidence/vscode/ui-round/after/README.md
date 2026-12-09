> **Historical record (2026-12-08, commit b2af9e8). SUPERSEDED for the restart-recovery finding.**
> The reloadHost / upgrade-path failures recorded below were fixed later by the PR #18
> lifecycle hardening (service identity + restore-before-cleanup) and re-verified on the
> final packaged build; see docs/evidence/vscode-lifecycle/README.md and
> docs/evidence/integration/README.md. This file is kept unchanged as history.

﻿# Windows GUI acceptance evidence 鈥?SKILL Studio for VS Code 0.4.0 (UI remediation AFTER)

Captured 2026-12-08 on Windows 11 x64 with **VS Code Desktop 1.149.0**
(`fd90a6deb021003d28f232fd2199a70348aa3d28`, x64, Electron 43.8.13) against
**DSH 0.2.2-rc.5** and extension `odango-chan.skill-studio 0.4.0`, installed from
a VSIX into an isolated `--user-data-dir` / `--extensions-dir` profile. The user's
own DSH Desktop stayed running and untouched.

Driver: [`vscode-extension/test/gui/acceptance.cjs`](../../../../../vscode-extension/test/gui/acceptance.cjs)
plus [`cdp.cjs`](../../../../../vscode-extension/test/gui/cdp.cjs). The driver
performs only user-level actions (Command Palette keystrokes, settings files, real
sash drags, real editor typing) and asserts against the live workbench DOM, the
live DSH document over CDP and the extension's own output channel.

## Builds / provenance

| Evidence | Build commit | VSIX |
|---|---|---|
| First full run (screenshots/themes/narrow/agent/session/boundary) | `8791393` | `ui-round-after.vsix`, 31 files, 80 741 B, SHA-256 `DF9A50EC鈥18669` |
| Final-build reruns (markdown, panel geometry, conversation, panel states, diagnostics, two-window, stop) | `b2af9e8` (after `a3fc876` / `8791393`) | rebuilt VSIX, 82 464 B, SHA-256 `D934F03D鈥?6F097B` |

UI rendering code did not change between `8791393` and `b2af9e8`; the follow-up
commits (`a3fc876` theme-state relay / stop bookkeeping, `b2af9e8` 120 s reaper
grace) only affect diagnostics and instance bookkeeping. The BEFORE evidence is
in `../before/README.md` (baseline 0.4.0 VSIX, same machine and window size).

Environment: 1920 脳 1140 CSS-pixel window (screenshots full-window, device scale
factor 1.25), Secondary Side Bar resized by a real sash drag to 600 / 400 / 300 px.

## Headline panel geometry (before 鈫?after)

The baseline shell kept VS Code's injected `body { margin:0; padding:0 20px }`
and a 26 px header band, so the DSH frame lost 42 px of width and 26 px of height:

| Aux bar requested | Before frame width (loss) | After frame width (loss) | After viewport鈭抐rame height |
|---|---|---|---|
| 600 px | 558 px (鈭?2) | **598 px (鈭?)** | 鈭? px |
| 400 px | 358 px (鈭?2) | **398 px (鈭?)** | 鈭? px |
| 300 px | 258 px (鈭?2) | **298 px (鈭?)** | 鈭? px |

From `panel-geometry.json` (clean-room final build, three widths):
width loss `[2,2,2]` (requirement 鈮?3), height loss `[-2,-2,-2]` (requirement
|loss| 鈮?2, no 26 px header), no horizontal overflow, shell document
`headers=0`, `persistentStatus=0`, exactly **one** `.overlay` and it is hidden
when connected, `bodyPadding`/`bodyMargin` all `0px`, `#frame` equals the
document viewport at origin.

Conversation state (`conversation-geometry.json`): composer textarea
`top=679, bottom=715` of a `798` px frame at **all three widths** (600/400/300),
i.e. pinned in the bottom chrome band with a constant 83 px offset (the row below
it is the model selector, not a floating composer); zero horizontal overflow;
0 headers / one hidden overlay / 0 padding at every width. The empty "New
session" hero intentionally centres the composer, which is why the old
`panelGeometry` composer assertion was moved to the conversation-seeded step.

## What passed on which build

First full run on `8791393`: **41/52 checks** (11 failures, all traced to driver
defects, see below). Passing first run: preflight/install, light/dark/high-contrast
theme sync, font-size sync, real agent turn (`BLUE_42`), session keep/reuse,
external DSH not adopted, adapter boundary (403s, no credential leak), verified
kill/restart, palette open command, bridge 45 tokens with `official-override-tokens`.

Clean-room reruns on `b2af9e8` (all PASS unless noted):

| Step | Result |
|---|---|
| `themeLight` | 1/1 |
| `chatOpen` | 3/3 (incl. instance record bound to the workspace via `workspaceFolders`) |
| `bridge` | 6/6 (incl. adapter boot document HTTP 200, `__DSH_BOOT__`, no credential material) |
| `panelGeometry` | 4/4 (width/height/overflow/shell-padding facts above) |
| `markdown` | **7/7** 鈥?editor-only default, native "Open Preview to the Side" action, one preview in a second group, repeat command does not duplicate, live update after a real edit, close restores a single group, `.py` shows no preview action |
| `panelConversation` | 3/3 (composer anchoring numbers above) |
| `panelStates` | 3/3 鈥?connecting spinner overlay fills the frame (474脳798), error state with in-content Retry (still 0 headers), Retry reconnects |
| `diagnostics` | 2/2 鈥?parsed report `themeSync.channel="official-override-tokens"`, `applied=45`, `revision=17`, `dropped=0`, `refused=null`, `ok=true`; **zero** `dshChat.message.unknown` entries of type `skill-studio/theme-state` (proves the F1 relay end-to-end) |
| `layout` / view title | 3/3 鈥?DSH view title has **0 extension actions**; measured native chrome only: `["Maximize Secondary Side Bar","Hide Secondary Side Bar (Ctrl+Alt+B)"]`, view switcher tabs `["Chat (Ctrl+Alt+I)","DSH Chat"]`; Command Palette hide鈫抩pen cycle works |
| `twoWindows` | **3/4** 鈥?two windows opened, each with its **own** DSH instance (distinct ids/homes/ports: `a5a2d1c5鈥 port 63555 vs `ce93ed5c鈥 port 49811), both live loopback frames (474脳798 and 474脳794), second-window screenshot captured; the automated "close second window 鈫?first survives / second reaped" assertion did not complete (palette close under load), so that sub-check is reported OPEN, not PASS |
| `stopRestored` | **2/2** 鈥?Stop command executed (logged `dshChat.host.stop`), recorded PID gone, identity record removed, `stopped=true`, `cleaned=true`, `status="gone"`, then reopening started a fresh instance. In this environment the recorded host process had already exited (`connect ECONNREFUSED`), so the verified outcome was `action:"cleanup"` rather than `action:"kill"` (`killed:false`) |
| `reloadHost` | **OPEN (not PASS)** 鈥?see below |

## Open issue 鈥?instance restore after an extension-host restart/reload

The original driver typed `Developer: Reload Extension Host` into the Command
Palette. **No command with that title exists in VS Code 1.149**: the real title is
`Developer: Restart Extension Host` (`workbench.action.restartExtensionHost`).
Earlier "PASS" results for this step were an event artifact (no restart happened).

With the corrected title the restart does happen (new `output_logging_*`
extension-host log directory appears), but the managed DSH instance is **not
adopted** afterwards in this environment: the new extension host logs

```
dshChat.connect.started  {"reason":"resolve"}
dshChat.instance.restore.failed {"reason":"process-gone","instanceId":"157de0b1鈥?}
instance.stop.cleanup    {"reason":"process-gone", 鈥
dshChat.instance.reap    {"action":"cleanup","status":"gone", 鈥
dshChat.connect.start-managed 鈫?new instanceId, new DSH sessionId
```

The recorded PID is the `cmd.exe` launcher wrapper, which dies with the old
extension host, so the restore probe reports `process-gone` seconds after
activation 鈥?long before the 120 s reaper grace can matter. Result: same window,
but a **new instance id and a new DSH session id**. This is reported as an OPEN
product issue; it is not claimed as PASS. The exact timestamps are in
`rerun-reloadHost.json` and the clean-room logs.

## First-run failures 鈫?root causes (driver, not product)

1. `Developer: Reload Extension Host` does not exist 鈫?replaced with
   `Developer: Restart Extension Host` (+ window-scoped log selection).
2. A stray empty `New Window` opened by that failed palette match became the
   first CDP page target, so `layout`/`markdown`/`panelStates` ran against the
   wrong window. Fixed by a deterministic workspace-title primary-window matcher
   and by closing an extra window before later steps.
3. `panelGeometry` measured composer anchoring against the empty "New session"
   hero (composer centred by design). Moved to the conversation-seeded
   `panelConversation` step.
4. The webview shell / Markdown preview live in a **child execution context** of
   the `vscode-webview://` wrapper target, so the old probe never found
   `#frame`/`.vscode-body`. `cdp.cjs` now enumerates execution contexts
   (`Runtime.executionContextCreated`) and evaluates in the matching context.
5. Vacuous assertions (`record(..., true)`) replaced with real facts: instance
   record bound to the workspace, adapter boot document fetched and checked,
   palette hide鈫抩pen state change, session equality across reload.

## Rerun records

`results.json` keeps the complete first-run check list with its failures and adds
a `reruns` array (one entry per single-step run, both profiles). Per-step raw
records: `rerun-*.json`. `run-after.log` is the trimmed first full-run console log.

## Driver changes (only tracked files touched)

`vscode-extension/test/gui/acceptance.cjs`, `vscode-extension/test/gui/cdp.cjs`:
deterministic workspace-window target; nested webview-context access
(`findWebview`, `countMarkdownPreviewContexts`, `evaluateInShell`,
`evaluateInMarkdownPreview`); DSH view-title action measurement; non-vacuous
workspace/boot/palette assertions; conversation-seeded `panelConversation` step;
`markdown` preview-group/live-edit fixes; window-scoped extension log and
instance records; `stopRestored` log polling + retry; `twoWindows` palette
`New Window` title, CLI fallback and cleanup; `diagnostics` step; single-step
runs now write `rerun-*.json`; `panelConversation` moved after `agent` in `all`.

## File map

| File | What it shows |
|---|---|
| `01-after-chat-connected.png` | real DSH Chat connected in the Secondary Side Bar (`8791393`) |
| `02/03/04-after-panel-*.png` | 600/400/300 px aux bar: DSH frame fills the panel (final build) |
| `05/06/07-after-narrow-*.png` | narrow reflow at 600/400/300 px (`8791393`) |
| `08-after-editor-title.png` | SKILL.md opens as plain text editor, no auto preview |
| `09-after-markdown-preview.png` | native preview opened to the side |
| `10-after-markdown-live.png` | preview updated live after a real edit |
| `11-after-markdown-closed.png` | preview closed, single editor restored |
| `12-after-non-markdown.png` | `.py` file shows no Markdown preview action |
| `13-after-connecting-error.png` | connecting spinner then startup error, inside the content area |
| `14-after-retry.png` | in-content Retry reconnected the Chat |
| `15-after-final-layout.png` | Explorer + editor + DSH Chat side by side |
| `16b-after-conversation-*.png` | conversation state at 600/400/300 px (composer bottom-pinned) |
| `12-after-two-windows.png`, `12b-*` | second window with its own instance; after close |
| `13-after-reload-8791393.png`, `13b-after-reload-final-attempt.png` | reload screenshots (provenance in names) |
| `15b-after-stop-and-restart-final.png` | Stop then reopen a fresh instance (final build) |
| `panel-geometry.json` | width/height/overflow/shell facts at three widths + before-fix numbers |
| `conversation-geometry.json` | composer anchoring at three widths in a real conversation |
| `panel-states.json` | connecting/error/retry overlay facts |
| `diagnostics.json` | parsed diagnostics report + theme bridge state + unknown-message check |
| `narrow.json`, `bridge-light.json`, `state-dark.json`, `state-high-contrast.json`, `font-size.json` | theme/font/narrow live measurements |
| `adapter-boundary.json`, `external-dsh.json`, `preflight.json`, `conversation.txt` | security/isolation/preflight/agent-turn facts |
| `windows.json`, `two-windows.json`, `view-title-actions.json` | window titles, two-window facts, measured view-title actions |
| `results.json`, `rerun-*.json`, `run-after.log` | full check list, per-step reruns, first-run log |
| `pixels.json` | per-PNG size/unique-colour/mean-brightness/dominant-colour proof these are real renders |
