# SKILL Studio in VS Code — one extension, one theme asset source, per-window managed DSH

Status: **IMPLEMENTED · automated suites PASS · Windows GUI acceptance PASS (see §9)**
Extension `odango-chan.skill-studio` 0.4.0 · Companion `@odango-chan/dsh-skill-studio-theme-bridge` 0.4.0
DSH `0.2.2-rc.5` (client protocol 4) · VS Code Desktop `1.149.0` (Windows 11, x64)

This round supersedes the transport-only scope of
[`vscode-dsh-chat.md`](./vscode-dsh-chat.md) (0.2.0) and replaces the 0.3.0 design that reused a
user-started DSH. The product rule is now enforced in code: **a DSH the user started is never discovered,
adopted, themed or stopped.** Every VS Code window starts and owns its own isolated instance.

---

## 1. Gate 0 — capabilities verified against the installed DSH, not assumed

All facts below were read from the running installation
(`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar\dsh`, CLI `0.2.2-rc.5`) and verified with
scratch probes. Nothing here is inferred from an older API or a blog post.

| Capability | Verified answer | Evidence |
|---|---|---|
| Third-party theme service | `@deepseek-ai/dsh-client-ui-theme` provides `ctx.theme`; the extension point is `overrideTokens(source, tokens)` | `src/client/index.ts:372-397`; mounted by `dsh-web-app/cordis.patch.yml` row `ui-theme` |
| Token value shape | `Record<string, { light: string, dark: string }>`; a bare string throws `TypeError`; re-calling with the same `source` replaces the layer and re-stacks it with a higher seq (old disposer becomes a no-op) | `validateOverrides` `:493-513`, `composeActive` `:424-433` |
| Token names | **Not validated** — a typo becomes an inert custom property with no diagnostic | `:493-513`; only `exportInspectTokens()` exposes the catalogue |
| Presentation | The shipped presenter applies the active snapshot as inline CSS variables on `<body>`, sets `body[data-ds-dark-theme]`, `html[data-ds-theme-source]`, `html.style.colorScheme` | `dsh-client-ui-layout/src/client/theme-presenter.ts` |
| Font API | `setFontSize`/`setFontFamily`/`setTheme` **write durable user settings** into the active profile's `cordis.patch.yml`; roles text 10–22, code 10–16, terminal 10–20 | `src/theme-settings.ts`; `dsh-config-editor/README.md:67` |
| Client plugin loading | `--patch <path>` is a documented, repeatable, **per-process** loader overlay; inserted relative paths anchor beside the patch file; a client row needs a package with `dsh.client` + `./client` export | `dsh --help`, `dsh/src/args.ts:170`; `client-modules/src/index.ts:891-935` |
| Official plugin install | `dsh plugin --profile <name> add <spec>` installs persistently into a profile (`package.json`, `.plugin-manager/`); **there is no per-instance install location** | `dsh/src/plugin.ts`, `plugin-manager/src/operations.ts:597-610` |
| `DSH_HOME` | `$DSH_HOME` or `~/.dsh`; sessions, storages, attachments, logs and profiles all live under it; sessions are keyed by working directory | `dsh-home-paths/src/index.ts:124-137`, base patch `:138-141` |
| `DSH_HOME` isolation | A second, fully isolated home boots unattended: `DSH_HOME=<dir> dsh --profile <p> --from-default-profile web --port 0`. No pnpm/network required; the fresh profile has no credentials | verified twice in Gate 0 probes |
| Sharing credentials without copying | `@deepseek-ai/dsh-credentials-local` accepts `path`; a per-process overlay pointing at the user's `.credentials.yaml` makes the isolated host resolve the same `refs` (API keys) and `records` (account grant, browser-session secret) **without creating or modifying any file** | `credentials-local/README.md:42-47`; probe: isolated home contained no `.credentials.yaml`, the real file mtime unchanged, HTTP 200 |
| Provider/model configuration | Not credentials — it lives in the profile patch. It must come from a per-process `--patch` overlay (or a profile write) | Gate 0 §3.6 |
| Multi-instance | `dsh web` supports concurrent hosts with `--port 0` and independent `DSH_HOME`; the Desktop app has an Electron single-instance lock, so a second Desktop host cannot start | `web` startup docs; `app.asar/lib/main.js:14460` |
| Loopback handshake | anonymous `/` → 401; `?token=` → 303 + `Set-Cookie: dsh-auth-…; HttpOnly; SameSite=Strict`, HMAC-bound to the authority | verified live |
| Compatibility | `engines.dsh` decides alone, then `dsh` peers, `semver` with prereleases; checked at install and startup; the companion declares none | `app-boot/src/plugin-compatibility.ts` |
| External→client messaging | DSH provides **no** API to push into a client plugin from another process; an embedded frame can only use `postMessage` implemented by the plugin itself | Gate 0 §1.7 |

**Consequences designed around:** the appearance can only be changed from inside the DSH client graph, so the
companion must be loaded per process; DSH has no per-instance install directory, so `--patch` is the only
supported per-instance deployment; durable font settings must not be written by an embedder.

---

## 2. Architecture — one install entry, two plugin ecosystems

```
SKILL Studio VSIX  (odango-chan.skill-studio 0.4.0) — the only thing a user installs
│
├── contributes.themes            SKILL Studio Light / SKILL Studio Dark (206 colour ids each)
├── contributes.iconThemes        SKILL Studio File Icons (14 SVGs, verified paths)
├── contributes.markdown.previewStyles
├── Secondary Side Bar view       skillStudio.dshChat  (the real DSH Web UI)
│
├── DSH Host Manager              chat/launcher.js · chat/instances.js · chat/view.js
│   ├── launcher                  documented `dsh --profile … --patch … --host 127.0.0.1 --no-open --port 0`
│   ├── instance registry         one JSON record per instance + launch URL in VS Code SecretStorage
│   ├── ownership verification    record owner + PID + creation time + exe + command fingerprint +
│   │                             launch-token redemption at the recorded authority
│   ├── isolated home             `<globalStorage>/dsh-instances/<id>/home` per window
│   └── lifecycle                 reopen → reuse · EH reload → restore · window close → reaper
│
├── Theme Bridge                  chat/shell.js · theme/sync.js
│   ├── measurement               resolved `--vscode-*` colours and the computed UI font, in the Webview
│   ├── payload                   schema 1.0, revision, themeKind, 45 alias/specific tokens, fonts
│   └── transport                 verified `postMessage` into the framed DSH document only
│
└── dsh-companion/                deployed per instance from the VSIX (never installed into a profile)
    ├── package.json              dsh.client = web, version == extension version (enforced)
    ├── index.js                  host half (required so the client half is served)
    ├── client.js                 the real DSH client plugin:
    │                             ctx.theme.overrideTokens(source, tokens), payload validation,
    │                             revision anti-replay, official-service application, disposal
    └── cordis.patch.yml          the shipped overlay (bundled form)

Managed DSH instance (one per VS Code window, started by the extension)
│
├── DSH Web UI                    real Agent, sessions, streaming, tools, approvals, model switching
├── SKILL Studio Theme companion  loaded with `--patch <instance>/companion/cordis.patch.yml`
└── isolated DSH_HOME             sessions/storages/logs/plugins private to this window;
                                  user's credential document and model configuration shared read-only
                                  through two additional per-process `--patch` overlays
```

`dsh-companion/` is **not** a second user-facing plugin: it is a module of the same product, shipped inside
the VSIX and deployed automatically into instances the extension owns.

---

## 3. The DSH Theme Companion (`skill-studio-dsh-theme`)

### 3.1 Lifecycle

```
activate (Cordis row, inject: ["theme"])
      ↓
mark the document, install the parent-message listener (ctx.effect)
      ↓
report `skill-studio/theme-bridge-ready` + version to the embedding shell
      ↓
receive `{ schemaVersion, source, revision, themeKind, tokens, fonts }`
      ↓
validate → ctx.theme.overrideTokens("skill-studio-theme-bridge", tokens)  (replace, never stack)
      ↓
apply DSH typography variables + data-ds-dark-theme / data-ds-theme-source / color-scheme
      ↓
reply `skill-studio/theme-state` { strategy, applied, revision, dropped, typography, error }
      ↓
dispose: release the override layer, remove every variable/attribute it set
```

### 3.2 Payload contract (`docs`-level, implemented by `theme/sync.js` + `chat/shell.js`)

```ts
interface SkillStudioThemePayload {
  schemaVersion: "1.0";
  source: "vscode";
  revision: number;                 // monotonic; stale revisions are refused
  themeKind: "light" | "dark" | "high-contrast" | "high-contrast-light";
  dark: boolean;
  highContrast: boolean;
  colors: { canvas: string; foreground: string; secondary: string; border: string; accent: string };
  tokens: Record<string, { light: string; dark: string }>;   // 45 DSH alias/specific tokens
  fonts: null | {
    uiFamily: string; uiSize: number;          // measured from the rendered workbench
    editorFamily: string; editorSize: number;  // editor.fontFamily / editor.fontSize
    editorWeight?: string; editorLineHeight?: number;
  };
}
```

Validation rules enforced by the companion: exactly one known top-level key set (unknown fields are
refused), `schemaVersion === "1.0"`, `source === "vscode"`, integer `revision` strictly greater than the
last applied one, a known `themeKind`, boolean `dark`, an object `tokens`, a nullable `fonts`; token names
must be in the shipped allow-list or reported by the live `exportInspectTokens()`; values must be non-empty
`{light,dark}` string pairs; font sizes are clamped into DSH's ranges. A `nonce` may travel in the message
envelope; DSH 0.2.2-rc.5 does **not** deliver row `config` to the client half, so the companion reports
`nonceConfigured: false` and relies on revision + parent-origin + sender checks. Replay of an older payload
is refused by the revision rule.

### 3.3 What the companion must never do (and does not)

- It never calls `setFontSize`/`setFontFamily`/`setTheme`: those persist into the user's DSH profile.
- It never writes DSH custom properties over a user's DSH page from outside; typography variables are set on
  the document it is legitimately part of, exactly where DSH's own presenter sets them.
- It never touches DOM structure, injects `<style>/<script>` or uses `!important`.
- Disposing the plugin removes its override layer and every attribute/variable it added, so uninstalling or
  disabling restores the native DSH theme.

---

## 4. Theme assets migrated from `ca-skill-studio-demo`

| Asset | Result |
|---|---|
| `skill-studio-light-color-theme.json` | 134 original colour keys preserved, 72 added → 206 |
| 14 SVGs | byte-identical copies |
| `skill-studio-file-icon-theme.json` | byte-identical; every `iconPath` resolves (asserted) |
| `skill-studio-markdown-preview.css` | migrated, then corrected (see below) |
| **new** `skill-studio-dark-color-theme.json` | designed sibling, same 206 ids, `#15171B` canvas / `#1B1E24` panels / `#22262E` elevated / `#2FB39C` teal |

Corrections: dropped 14 `skill*` semantic tokens (no VS Code language emits them; they were Theia-only),
renamed `statusBar.offline*` to `statusBarItem.offline*`, removed the pinned light `color-scheme`, replaced
five hardcoded light table tones with `--vscode-*` derived values, removed a never-contributed variable.
The Theia shell overlay and the vendored `skill-studio-languages` grammars were not migrated (explained in
the old record; both are redundant or unsupported in VS Code). Themes stay selectable; nothing forces them
(`configurationDefaults` is empty and the manifest check fails the build if either theme id appears).

---

## 5. Theme Bridge — VS Code is the source of truth

`activeColorTheme` exposes only the *kind*, so the shell (inside the rendered Webview) measures the resolved
`--vscode-*` colours and the computed UI font, then builds the payload from the token map supplied by
`theme/sync.js` (one source of truth; the shell does not carry a second hardcoded list). The editor font,
weight and line height are settings only the extension host can read, so they travel with a `postMessage`
into the shell.

Verified live in the real GUI:

| Transition | Result |
|---|---|
| SKILL Studio Light | 45 tokens, `--dsw-alias-bg-base #ffffff`, `label-primary #20314a`, `border-l1 #e1e7ef`, menu/bubble/code-block tokens set |
| SKILL Studio Dark (live switch) | `data-ds-dark-theme`, `#15171b` canvas, `#e6ebf2` text, `#2c313a` border — **same document (`performance.timeOrigin` unchanged)** |
| High Contrast | `#000000` canvas, `#ffffff` text, `#6fc3df` contrast border |
| `editor.fontSize` 14 → 20 | `--dsh-code-font-size` 14 px → 16 px (clamped) live, UI text stays 13 px, **no reload** |
| Narrow 600/400/300 px | frame reflows 558 → 358 → 258 px, no horizontal overflow, composer present at every width |

UI font vs editor font stay separate: text uses the measured workbench stack (`Segoe WPC/Segoe UI`), code
uses `editor.fontFamily` (`Consolas`). Weight and line height are carried in the payload and reported by the
companion; DSH 0.2.2-rc.5 exposes no verified token for applying them, so they are not silently mapped onto
an unrelated property.

Security: the bridge only accepts a message whose `event.source` is the real parent frame (and
`window.parent !== window`), whose reported ancestor origin matches, and whose revision is newer. The adapter
that serves the frame binds `127.0.0.1` only; the frame's document/subresource loads pass a fetch-metadata
policy; every other client needs the per-start secret; a foreign `Origin` is refused with no CORS; `__status`
exposes health and counters but no cookie or launch token.

---

## 6. Managed DSH instances — ownership, isolation, lifecycle

### 6.1 What is never reused

| Source | Behaviour |
|---|---|
| DSH Desktop the user started | never discovered, never adopted, never themed, never stopped |
| `dsh web` the user started | same |
| a DSH started by another application | same |
| a DSH owned by another VS Code window | never stolen (a live record with a different window id is ignored) |
| this window's own instance after Chat close | reused |
| this window's own instance after an extension-host reload | restored after identity verification |

There is no port scanning, no `DSH_WEB_URL` detection and no credential-document scraping left in the
product; the old `serverUrl`/`hostMode`/`autoStart` settings were removed from the manifest.

### 6.2 Identity of one instance

`<globalStorage>/dsh-instances/<instanceId>.json`:

```json
{
  "schema": 1, "instanceId": "…", "owner": "odango-chan.skill-studio",
  "windowId": "<vscode.env.sessionId>", "windowProcessId": 1234,
  "workspaceKey": "<sha256 of workspace folders>", "workspaceFolders": ["file:///…"],
  "pid": 4321, "processCreationTime": "2026-12-08T…Z", "executablePath": "C:\\…\\cmd.exe",
  "launcher": "dsh-desktop-cli", "commandFingerprint": "<sha256(launcher+args)>",
  "args": ["--profile","skillstudio","--patch",…], "dshHome": "…\\home", "profile": "skillstudio",
  "authority": "127.0.0.1:64217", "port": 64217, "nonce": "…",
  "startedAt": "…", "heartbeatAt": "…", "state": "running",
  "extensionVersion": "0.4.0", "dshVersion": "0.2.2-rc.5"
}
```

The launch URL (containing the one-shot token) is stored in **VS Code SecretStorage**, never in the record
or a log. Verification requires: owner id matches, the process is alive, its **creation time** and
executable path match (so a recycled PID cannot pass), the recorded authority is the one it serves, and the
stored launch token still redeems a session cookie at that exact authority. `taskkill` is only ever issued
for a record that passed verification — never by process name.

### 6.3 Isolation

Each window gets its own `DSH_HOME` (`…/dsh-instances/<id>/home`), created from the shipped `web` template
(`--from-default-profile web`) and reached through `--profile skillstudio`. That means **separate sessions,
storages, logs and plugin trees per window**. Two further per-process overlays supply:

1. `credentials.patch.yml` — `@deepseek-ai/dsh-credentials-local` with `path` pointing at the user's
   `.credentials.yaml` (read-only from this extension; no copy, no profile write).
2. the user's existing model configuration — their DSH Desktop profile patch, read-only, when it declares
   `agent-default-model` / `llm-pi-ai` / `llm-deepseek` (falling back to the `web` profile's patch).

Verified live: an isolated instance with no credentials file of its own answered a real model turn with
`deepseek-v4.1-flash` (`1 turns 1 steps · 272 tok/s`), proving the shared credential reference and model
routing both work. The DSH Desktop app was running the whole time and was not touched.

Stated limits: full *credential* isolation is not possible without copying the user's secret file, which is
forbidden; the record still shares the user's credential document. Sessions are per window by design, so a
window does not see the user's Desktop sessions.

### 6.4 Lifecycle

| Event | Behaviour |
|---|---|
| Chat hidden/shown | adapter and instance survive; reopening reuses them (`dshChat.connect.reused`) |
| VS Code window closed | record marked `dormant`; a detached reaper (`resources/reap-instance.ps1`) waits 20 s, re-verifies PID + creation time and stops only that process tree |
| extension host reloaded | the reaper sees the record adopted (`state: running`) and exits; the new host re-verifies and restores the same instance id |
| instance killed by the user | next connect fails verification → the stale record is reaped → a **new** owned instance starts |
| `stopOnExit: false` | the instance is left running and its record is removed, so it is never reattached or killed later |
| Chat close | never stops the instance |

The reaper exists because VS Code exposes no "window is closing" event and the extension must not stop a
host on an extension-host reload. It only ever acts on a `dormant` record whose creation time still matches,
so a recycled PID or an adopted instance is safe.

### 6.5 Automatic companion deployment and compatibility

Starting an instance (a) copies `index.js`, `client.js`, `package.json` from the VSIX into
`<instance>/companion/`, (b) fails closed if the companion version differs from the extension version,
(c) writes the instance's `cordis.patch.yml` (one `- insert:` row with the per-instance nonce), and
(d) passes it with `--patch`. Nothing is installed into a DSH profile; the user's DSH is untouched.
The installed DSH version is probed once (`dsh --version` through the documented launcher shape) and compared
with the supported `0.2.2` series; on a mismatch theme sync is reported as unsupported instead of applying a
possibly wrong payload.

---

## 7. Unified Chat entry

- The DSH Chat lives in the **Secondary Side Bar** — the same space as the native Chat, so the two never take
  two right-hand panes at once.
- Entries: `SKILL Studio: Open DSH Chat` (`Ctrl+Alt+D` / `Cmd+Alt+D`), `SKILL Studio: Restore DSH Chat`,
  `Reconnect`, `Restart`, `Stop`, `Open in Browser`, diagnostics; plus a `view/title` menu on the view.
- The native Chat button cannot be legally rebound: VS Code 1.149 exposes no public API for the title bar /
  Activity Bar entry (`vscode.d.ts` has no such member; the `titleBar` menu ids are behind the
  `contribTitleBar` proposal). No monkey patch, no internal command, no workbench edit. The DSH Chat is the
  first-class entry the workspace uses; the native Chat is left intact.

---

## 8. What was deliberately not done

- No IDE bridge: clicking a file inside DSH does not open the VS Code editor.
- No DSH core change and no profile write. Overlays only.
- No CA Mode work, no WSL/Remote/vscode.dev support. The Web entry explains that it has no Node runtime.
- No Marketplace publication.
- Windows-only acceptance this round; the identity probe and reaper are Windows-specific and documented as
  such (the extension still loads elsewhere and the janitor runs on activation).

---

## 9. Verification

### 9.1 Automated

| Suite | Command | Result |
|---|---|---|
| Transport (launch handshake, adapter HTTP/WS, access boundary, shell CSP) | `npm run test:unit` → `test/unit/run.cjs` | 13/13 |
| Appearance, payload, launcher, instance identity/registry, assets, companion, reaper | `npm run test:unit` → `test/unit/appearance.cjs` | 32/32 |
| Manifest / assets / bundle contract / no-injection guard | `npm run check` | PASS |
| Desktop extension host (VS Code 1.149, isolated instance) | `npm run test:desktop` | 8/8 |
| VSIX | `npm run package:vsix` | `skill-studio-0.4.0.vsix`, 31 files, declares `dsh-companion/*`, `resources/reap-instance.ps1`, both entries, both themes |

The Windows-only launcher path is unit-tested on POSIX CI by passing an explicit platform to the path
helpers — that regression (a POSIX runner resolving `C:\…` paths as POSIX) is what the previous round's red
CI exposed, and it is now covered.

### 9.2 Real Windows GUI acceptance (isolated profile, VS Code 1.149.0)

Driver: `vscode-extension/test/gui/acceptance.cjs` (Command Palette keystrokes, settings files, a real sash
drag; assertions read the live DSH document and the extension's own output channel). Evidence in
[`docs/evidence/vscode/`](../evidence/vscode/): screenshots, numeric state, transcript, adapter-boundary JSON,
`results.json` (37/37) and `pixels.json`.

Two checks failed in the first full run for driver reasons, not product reasons: a shell-wrapped
`code --new-window` invocation opened only one window, and the final-layout step asserted before revealing the
Chat view. Both steps were fixed and re-run; their re-run records are in `results.json` under `reruns`, and
the first-run failures are kept visible in `first_run_failures`.

| # | Check | Result |
|---|---|---|
| 1 | one VSIX installs the whole SKILL Studio surface (0.4.0) | PASS |
| 2 | no retired adoption settings in the installed manifest | PASS |
| 3 | the user's DSH Desktop is running before anything starts | PASS |
| 4 | SKILL Studio Light paints the real workbench | PASS |
| 5 | DSH Chat opens in the right Secondary Side Bar with a loopback frame | PASS |
| 6 | the managed instance is owned, isolated and identity-recorded | PASS |
| 7 | the deployed companion is active through the official theme service (45 tokens, 0 dropped) | PASS |
| 8 | light palette reached DSH via `ctx.theme` | PASS |
| 9 | UI/code typography follow VS Code from different sources | PASS |
| 10 | menus/bubbles/code blocks are themed (not just the canvas) | PASS |
| 11 | dark switch is live, no reload (`timeOrigin` unchanged) | PASS |
| 12 | High Contrast: `#000000`/`#ffffff`/`#6fc3df` | PASS |
| 13 | `editor.fontSize` updates the code font live, UI text unaffected | PASS |
| 14 | real reflow at 600/400/300 px, no overflow, composer usable | PASS |
| 15 | a real DSH agent answers in the side bar (`Completed`, assistant node = expected code) | PASS |
| 16 | Chat close/reopen keeps the session and reuses the instance | PASS |
| 17 | user-started DSH Web is not adopted and keeps running | PASS |
| 18 | adapter refuses unauthenticated/cross-origin callers; status leaks no credential | PASS |
| 19 | a killed instance is replaced by a new owned instance | PASS |
| 20 | two windows start two instances with distinct homes/ports; closing one keeps the other | PASS |
| 21 | extension-host reload restores the same instance | PASS |
| 22 | final layout: Explorer + editor + DSH Chat, no second chat pane | PASS |
| 23 | `Stop` on a restored instance stops the verified process (PID gone, record removed) and reopening starts a fresh instance | PASS |

Final-build smoke: after adding the fail-closed theme gate and the verified-stop path, the committed VSIX was
re-installed and the Chat re-checked in the real GUI — official bridge active (`official-override-tokens`,
45 tokens, 0 dropped, schema 1.0, `themeKind: light`, revision 9), light palette through `ctx.theme`, and the
verified stop/restart path above. Record: [`smoke-final.json`](../evidence/vscode/smoke-final.json).

Pixel-level checks on every captured PNG (Pillow, full-image histograms) confirm they are real rendered
screenshots rather than placeholders: `02-chat-light.png` is 89.8 % `#ffffff` (2 793 unique colours),
`04-chat-dark.png` is 65 % `#15171b` (2 940 unique colours), `06-high-contrast.png` is 95.0 % `#000000`
(1 867 unique colours), and `08-real-agent-reply.png` holds 3 185 unique colours. The screenshots taken in the
second window (`12`–`14`) are 1500×1000 and use the dark theme of that window.

---

## 10. Reproduce

```powershell
cd vscode-extension
npm install
npm run build
npm run check
npm run test:unit
npm run test:desktop
npm run package:vsix
code --install-extension .\skill-studio-0.4.0.vsix
```

Then `Preferences: Color Theme` → **SKILL Studio Light** / **SKILL Studio Dark**, and
`SKILL Studio: Open DSH Chat` (`Ctrl+Alt+D`). The extension starts one isolated DSH instance for that window,
deploys the theme companion into it, and shows the real DSH Chat.
