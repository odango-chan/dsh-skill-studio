# SKILL Studio in VS Code — one extension, one theme asset source, an auto-managed DSH

Status: **IMPLEMENTED / VERIFIED on Windows 11 + VS Code Desktop 1.149.0**
Extension version: `0.3.0` · DSH `0.2.2-rc.5` (`3f85d88`) · VS Code `1.149.0` (x64)

This document records the round that unified the SKILL Studio surface into a
single VSIX, moved the DSH appearance onto DSH's **official** theme service, and
made the extension start DSH itself. It supersedes the transport-only scope in
[`vscode-dsh-chat.md`](./vscode-dsh-chat.md) (0.2.0).

---

## 1. Architecture decision: one extension, not two

**Result: a single VS Code extension (`odango-chan.skill-studio`) contributes the
colour themes, the file icon theme, the Markdown preview style, the DSH Chat
webview and the commands.**

### Why one is legal

VS Code reads every `contributes` key through its own independent extension
point. Confirmed against the installed 1.149.0 build by reading its own built-in
manifests (`resources/app/extensions/*/package.json`) and the extension-point
registry in `workbench.desktop.main.js`:

| Built-in extension | Contributions it proves can coexist |
| --- | --- |
| `GitHub.copilot-chat` | `commands`, `configuration`, `views`, `viewsContainers`, `menus`, `chatParticipants`, `languageModelTools`, 28 keys in total |
| `vscode.references-view` | `viewsContainers`, `views`, `commands`, `menus`, `keybindings`, `configuration` |
| `vscode.theme-defaults` | `themes` (10 entries) + `iconThemes` |
| `ms-vscode.js-debug` | `menus`, `debuggers`, `commands`, `keybindings`, `configuration`, `grammars`, `languages`, `views`, `terminal` |

The relevant schemas, read from `workbench.desktop.main.js`:

- `contributes.themes`: `{ id, label, uiTheme, path }`; required `path` +
  `uiTheme`; `uiTheme` ∈ `vs` / `vs-dark` / `hc-black` / `hc-light`.
- `contributes.iconThemes`: `{ id, label, path }`; required `path` + `id`.
- `contributes.markdown.previewStyles`: an array of extension-relative CSS paths.
- A webview is **not** a contribution point at all — it is a view
  (`views[].type: "webview"`) or a runtime `registerWebviewViewProvider` call. So
  "theme + icons + webview + commands in one manifest" needs no special support;
  it is the ordinary shape.

### Why one is better here

- **One install entry.** A user installs `skill-studio-0.3.0.vsix` once.
- **One theme asset source.** The light and dark themes, the icon set and the
  Markdown style live beside the code that references them. There is no second
  JSON to keep in sync and no version skew between "theme plugin 0.1.0" and
  "chat plugin 0.3.0".
- **No coexistence conflict.** A separate old theme extension plus a built-in
  theme would register two `id`s for the same palette; `workbench.colorTheme`
  matches by id, so one would silently shadow the other depending on install
  order. One source removes the question.

The old `ca-skill-studio-demo` theme extension is therefore **retired as a
distribution unit**; its assets were migrated (see §2). It is left untouched in
its own repository as the asset source of record.

### The one thing that stays separate, and why

The DSH theme bridge is a **DSH client plugin**, not a VS Code extension. It has
to be, because DSH's official third-party theme surface (`ctx.theme`) is only
reachable from inside the DSH client graph — there is no page global, no DOM
event and no `postMessage` entry into the Cordis container. It ships *inside the
VSIX* (`dsh-companion/`) and is loaded with a per-process loader overlay, so the
user still installs exactly one thing. It is a module of the same product, not a
second product.

---

## 2. Migrated theme assets, and what could not be migrated

Migrated verbatim from `ca-skill-studio-demo/extensions/skill-studio-theme/`:

| Asset | Notes |
| --- | --- |
| `themes/skill-studio-light-color-theme.json` | 134 original colour keys preserved; 72 added → 206 |
| `themes/*.svg` (14 files) | byte-identical copies; no redrawing |
| `themes/skill-studio-file-icon-theme.json` | byte-identical; every `iconPath` verified to resolve |
| `themes/skill-studio-markdown-preview.css` | migrated, then corrected (below) |

**New:** `themes/skill-studio-dark-color-theme.json` — a real sibling with the
same 206 colour ids (`type: dark`), anchored on `#15171B` canvas / `#1B1E24`
panels / `#22262E` elevated / `#2FB39C` teal, with WCAG AA text pairs. The
light/dark key sets are asserted equal by both the unit tests and the manifest
check, so switching is coherent.

### Corrections made to the migrated assets

| Problem found in the old assets | Fix |
| --- | --- |
| 14 `semanticTokenColors` named `skillKeyword`, `skillProcedure`, `skillStep`, … | **Dropped.** No VS Code language emits those selectors; they were only functional through a hand-written Theia decoration bridge. Keeping them would freeze a retired CA-SL spec as if it were current. The 12 standard entries are kept. |
| `statusBar.offlineBackground` / `statusBar.offlineForeground` | Renamed to the VS Code ids `statusBarItem.offline*`. The old spellings are Theia-only. |
| The Markdown preview CSS pinned `:root { color-scheme: light }` | Removed: it made the preview unreadable under the dark theme. |
| Five hardcoded light table tones (`#eff7f5`, `#24534e`, `#d8e9e5`, `#fbfdfc`, `#f0f8f6`) | Replaced with theme variables derived from `--vscode-*`. |
| `--vscode-skillstudio-markdownheading` | Removed: no such colour id is contributed, so it never resolved. Headings use the real link/accent tokens. |

The sibling `skill-studio-languages` extension was **not** migrated: it is
vendored copies of VS Code's own markdown/python/yaml grammars (9 of 11 files
byte-equal to `microsoft/vscode@9587121`), declares no custom language ids, no
`.skill` association and no `SKILL.md` association, and is strictly weaker than
the built-ins it duplicates. Its only Studio content was the obsolete `skill*`
tokens.

The Theia-only shell overlay was **not** migrated: it patches Theia's workbench
DOM, and VS Code has no equivalent surface a third-party extension may style.

### Selection, not imposition

The themes are selectable in `Preferences: Color Theme`; nothing is forced.
Verified: `contributes.configurationDefaults` contains no `workbench.colorTheme`
or `workbench.iconTheme`, the activation path writes no theme setting, and the
manifest check fails the build if either appears.

---

## 3. Theme sync: VS Code is the source of truth

### The real DSH theme extension surface (investigated, not assumed)

Read from the installed `@deepseek-ai/dsh-client-ui-theme`:

- `ThemeRuntime.overrideTokens(source, tokens)` — the documented third-party
  theme extension point. Values must be `{ light, dark }` pairs; a bare string
  throws, because one value goes illegible when the scheme flips.
- **Token names are not validated.** A typo becomes an inert custom property with
  no diagnostic anywhere — so the companion ships its own allow-list *and* also
  accepts any name the live service reports through `exportInspectTokens()`.
- `setFontSize()` / `setFontFamily()` write **durable DSH settings** into the
  user's profile. An embedding extension must not cause that, so the companion
  deliberately never calls them and carries font sizes as body variables instead.
- The shipped presenter applies the snapshot as inline custom properties on
  `<body>`, sets `body[data-ds-dark-theme]` and
  `documentElement[data-ds-theme-source]`, and `color-scheme`.

### The two channels, and why both exist

| Situation | Channel | Status |
| --- | --- | --- |
| The extension started DSH | **Official**: `ctx.theme.overrideTokens` through the shipped companion, loaded by a `--patch` loader overlay | verified |
| The user's own DSH is reused | **Shipped agent**: injected into the adapter-served document, writes DSH's own token custom properties | verified (fallback) |

A host the user started cannot be injected with a client plugin without either
killing it or writing to their DSH profile. Both were rejected: the product rule
is "a DSH the user started must never be killed", and modifying their profile is
a persistent side effect. So the official channel is used where it is honestly
available, and the UI says which channel is in use rather than claiming the
official one.

`skillStudio.dshChat.hostMode: "managed"` is the explicit opt-in for "always use
the official channel": it starts an extension-owned host instead of adopting
yours. Your own DSH is still never stopped.

### Verified live values (Windows GUI, real VS Code 1.149.0)

Light (`SKILL Studio Light`, bridge reports `applied: 39`):

```
--dsw-alias-bg-base        #ffffff      (editor.background)
--dsw-alias-label-primary  #20314a      (foreground — the SKILL Studio Text colour)
--dsw-alias-border-l1      #e1e7ef      (panel.border — the Border colour)
--dsw-alias-brand-primary  #087e72      (button.background)
--dsw-specific-sidebar-fill #ffffff
--dsh-content-font-size    13px
--dsh-code-font-size       14px
```

Dark (`SKILL Studio Dark`, same bridge, live switch with no reload):

```
dark attribute          true
data-ds-theme-source    dark
--dsw-alias-bg-base         #15171b
--dsw-alias-label-primary   #e6ebf2
--dsw-alias-border-l1       #2c313a
--dsw-alias-brand-primary   #2fb39c
--dsw-specific-sidebar-fill #1b1e24
body background             rgb(21, 23, 27)
```

Both values come from the **active VS Code theme**, not from a table in this
extension: `#20314a` / `#e1e7ef` are exactly the `foreground` / `panel.border`
entries of the shipped light theme, and `#15171b` / `#2c313a` are the dark
theme's.

### What the sync deliberately does not do

- **No `!important`, no global style injection.** Colors go through DSH's own
  token API or DSH's own custom-property names.
- **No CSP relaxation.** The shell's CSP still allows only loopback framing and
  nonce-bound scripts.
- **UI font ≠ editor font.** They are read from different sources: the UI font and
  size are measured from the rendered Webview (`--vscode-font-family` /
  `--vscode-font-size`), while code uses `editor.fontFamily` / `editor.fontSize`.
  VS Code has **no** `window.fontSize` setting (verified: none of
  `window.fontSize`, `workbench.fontSize`, `window.uiFontSize` exists), so the UI
  size falls back to `13px × 1.2^window.zoomLevel`, and both are clamped into the
  ranges DSH accepts (text 10–22, code 10–16, terminal 10–20).
- **No iframe CSS inheritance.** The frame is a separate document; values are
  passed by message with a target origin.
- **Follower can be turned off** with `skillStudio.themeSync.enabled`.

### Security of the cross-frame channel

Every frame message is checked three ways: `event.source === window.parent`
(and `window.parent !== window`, because at top level a page can post to itself),
the per-start **nonce** baked into the injected agent, and the **ancestor origin**
the shell reports with each message. A mismatch is recorded and reported rather
than silently dropped.

---

## 4. Automatic DSH startup and process management

```
Open DSH Chat
      ↓
hostMode = auto?  ── no ──▶ start an extension-owned host
      │ yes
      ▼
detect a running local DSH (launch URL, $DSH_WEB_URL, known ports, Windows listener table)
      │
   found ──▶ reuse it (never started twice, never stopped by us)
      │ not found
      ▼
start `dsh --profile web --patch <companion> --no-open --port 0`
      ↓
parse the single `dsh web: http://127.0.0.1:<port>/?token=…` line
      ↓
redeem `?token=` for the DSH session cookie (no signing secret read)
      ↓
show the real DSH UI
```

Investigated rather than assumed:

- `dsh web --help` on `0.2.2-rc.5` documents `--host`, `--no-open`, `--port`,
  `--public-url`, `--trusted-host`, `--tls-cert`, `--tls-key`. The extension
  passes only documented flags.
- `dsh web` is shorthand for `dsh --profile web`; once `--profile` is present the
  app arguments follow directly, and a trailing `web` is rejected with
  "too many arguments".
- A `.cmd` launcher cannot be spawned without a shell, so it is spawned as
  `cmd.exe /d /s /c` with the whole command line wrapped once (`/s` strips exactly
  one quote pair) — a quoted path with spaces otherwise splits at the first space.

Safety rules, each verified:

| Rule | Implementation |
| --- | --- |
| Only the extension's own child is ever stopped | ownership is the launched child's port, tracked separately from "found"; `stop` returns `already-exited`/`never-started` instead of guessing |
| A user-started DSH is never killed | `auto` mode adopts it and never starts or stops anything; `isOwnedInstance` compares the port this instance printed |
| No duplicate instances | a running owned host is reused before any spawn |
| Budgeted startup | the launch URL must appear within `autoStartTimeoutMs` (default 45 s) or startup fails with the child's captured output |
| Clean failure | the error names the reason and includes the child's last output |
| Reconnect / restart / stop | `Reconnect DSH Chat`, `Restart the DSH Instance Started by This Extension`, `Stop …` |
| Cleanup on exit | `stopOnExit` (default true) stops only the owned child; `false` leaves it running and says so |

Real measured launch (this round):

```
args:  --profile web --patch …\dsh-companion\cordis.patch.yml --no-open --port 0
LAUNCH OK {"port":52446,"pid":30540,"launcher":"dsh-desktop-cli"}
STOP {"stopped":true,"reason":"stopped"}
```

and in the GUI the bridge was present in that host's client graph
(`__DSH_BOOT__.entries` contained `@odango-chan/dsh-skill-studio-theme-bridge`).

---

## 5. Authentication adapter: re-reviewed and hardened

The 0.2.0 adapter read `client-connection/browser-session.payload.secret` from
`~/.dsh/.credentials.yaml` and minted the DSH cookie itself. This round:

- **The common path no longer reads the signing secret.** A host the extension
  starts hands over its own launch URL, and `?token=` is redeemed for the cookie.
  The secret is only a fallback for adopting a host that printed no URL.
- **The launch URL is bound to loopback** and rejected otherwise (`file://`,
  remote hosts).
- **The adapter's access boundary was rebuilt after measuring the real thing.**
  The cookie design was wrong in practice: the DSH frame is a cross-site iframe
  under `vscode-webview://`, so Chrome treats the adapter as third-party and
  never sent the cookie on subresource loads — every plugin request arrived with
  no cookie and the DSH client could not boot. The boundary is now
  browser-set fetch metadata, which page script cannot forge:

  | Request | Decision |
  | --- | --- |
  | `Sec-Fetch-Site: same-origin` / `same-site` / `none` | admitted (this document initiated it) |
  | `Sec-Fetch-Site: cross-site` | refused |
  | no fetch metadata (non-browser client) | requires the per-start header secret `x-skill-studio-adapter` |
  | foreign `Origin` | refused; no CORS is ever granted |
  | WebSocket upgrade | checked by `Origin` (upgrades carry no fetch metadata) |

- Still true: binds `127.0.0.1` only; drops `Set-Cookie` upstream; drops
  `Origin`/`Referer`/`Sec-Fetch-*` when forwarding; reads only the signing-secret
  field and never logs the credential document; `__status` exposes health, the
  upstream authority and counters — **no cookie, no secret** (asserted by a unit
  test); health probing uses constant-time comparison.

Verified in the real GUI that a page-level `fetch` with `credentials: "omit"` and
with a foreign `Origin` both get **403**.

---

## 6. Unified Chat entry, and its honest limit

What ships:

- The DSH Chat view lives in the **Secondary Side Bar** (the same place as the
  native Chat), so the two do not both occupy the right-hand space at once.
- `SKILL Studio: Open DSH Chat` with default keybinding **`Ctrl+Alt+D`**
  (`Cmd+Alt+D` on macOS).
- A `view/title` navigation menu on the DSH Chat view: reconnect, open in
  browser, diagnostics.
- Command Palette entries for open / reconnect / restart / stop / diagnostics.
- Explorer and the centre editor are untouched.

**What is not possible:** VS Code 1.149 exposes **no public API** to rebind the
built-in Chat title-bar or Activity Bar entry. Verified: `vscode.d.ts` contains
zero matches for any `titleBar` / `activityBar` / `auxiliaryBar` member; the
`vscode.chat` namespace has exactly one member (`createChatParticipant`); the
`titleBar` / `agents/titleBar` menu ids are gated behind the `contribTitleBar`
proposal; the entry is appended imperatively by internal `Fe.appendMenuItem`
calls. Replacing it would require patching the workbench, which this extension
does not do.

So the difference between what ships and "truly replacing the native button" is:
the DSH Chat is opened by a first-class shortcut and titled menu entry, and the
native Chat is left untouched instead of hijacked. A user who prefers the native
entry keeps it.

---

## 7. Verification

### Automated

| Suite | Result |
| --- | --- |
| `npm run test:unit` → `test/unit/run.cjs` | **10/10** — credential reader, cookie minting, header rewrite, HTTP + WebSocket adapter against a fake DSH host, discovery, non-DSH rejection, shell CSP |
| `npm run test:unit` → `test/unit/appearance.cjs` | **27/27** — font normalization, size clamping, all four theme kinds, token-pair construction, HC border preference, brand-accent preservation, extra-token refusal, payload construction, agent sender/origin/nonce checks, launch-line parsing, launcher discovery, Windows quoting, ownership, frame HTML injection (incl. gzip decoding and idempotency), adapter access control, themes/icons/preview assets, companion bundle contract |
| `npm run check` | passes — manifest, contributions, theme pair, icon paths, preview style, companion overlay + client markers, bundle markers |
| `npx vsce package` | `skill-studio-0.3.0.vsix`, 30 files |

### Real Windows GUI (isolated profile, VS Code Desktop 1.149.0)

Run against a real window with the extension installed from the VSIX into an
isolated `--user-data-dir` / `--extensions-dir`, driven by Command Palette and
settings changes, asserting the live DSH document. The run below used
`skillStudio.dshChat.hostMode: "managed"`, so the official theme channel is the
one under test.

| # | Check | Result |
| --- | --- | --- |
| 1 | one VSIX installs the whole SKILL Studio surface (0.3.0) | PASS |
| 2 | both colour themes come from that one manifest | PASS |
| 3 | the icon theme and Markdown style come from the same manifest | PASS |
| 4 | the theme is selectable, never forced (`configurationDefaults` empty) | PASS |
| 5 | the DSH theme bridge ships inside the same VSIX | PASS |
| 6 | `SKILL Studio Light` paints the workbench (`rgb(255,255,255)`) | PASS |
| 7 | the DSH Chat opens in the right Secondary Side Bar (477 px) | PASS |
| 8 | the real DSH client renders with a composer (392 px) | PASS |
| 9 | `window.__skillStudioThemeBridge` is present in the client graph | PASS |
| 10 | appearance applies through `official-override-tokens`, 39 tokens, 0 dropped | PASS |
| 11 | DSH light tokens carry the VS Code palette (`#ffffff` / `#20314a` / `#e1e7ef`) | PASS |
| 12 | DSH typography follows VS Code (13 px text, 14 px code, real families) | PASS |
| 13 | live switch to dark sets `body[data-ds-dark-theme]` with no reload | PASS |
| 14 | DSH dark tokens carry the dark palette (`#15171b` / `#e6ebf2` / `#2c313a`) | PASS |
| 15 | the dark theme also repaints the workbench (`rgb(21,23,27)`) | PASS |
| 16 | `editor.fontSize` 14 → 20 changes `--dsh-code-font-size` 14 px → 16 px live | PASS |
| 17 | no horizontal overflow at 300 / 400 / 600 px | PASS |
| 18 | the composer survives every narrow width | PASS |
| 19 | the DSH session survives closing and reopening the Chat (same session id) | PASS |
| 20 | stopping and reopening starts a fresh host; the bridge loads again | PASS |
| 21 | Explorer + editor + DSH Chat share the window (300 / 699 / 477 px) | PASS |
| 22 | the adapter exposes a credential-free `__status` endpoint | PASS |
| 23 | High Contrast Dark follows: `#000000` canvas, `#ffffff` text, `#6fc3df` HC border | PASS |
| 24 | returning to `SKILL Studio Light` restores the light frame (`#ffffff`) | PASS |
| 25 | a real DSH agent answers inside the side bar: sent a prompt, got `SKILL_STUDIO_ACCEPTANCE_OK` back ("已完成，用时 30 秒", 1 轮 1 步, 313 tok/s) | PASS |
| 26 | a DSH the user started is reused, not killed: adapter reported `upstream=127.0.0.1:65038 source=discovered`; the host's own `dsh web` was still listening afterwards | PASS |
| 27 | on that reused host the official bridge is absent (`hasBridge: false`) and the shipped agent carries the colours | PASS |

Adapter boundary, attacked from **outside** the browser (a raw HTTP client, which
is the only way to test a boundary the browser enforces):

| Check | Result |
| --- | --- |
| a non-browser client with no secret → `403` | PASS |
| a forged `Sec-Fetch-Site` without the secret → `403` | PASS |
| a foreign `Origin` + `cross-site` → `403` | PASS |
| the entry document without the one-shot token → `403` | PASS |
| the entry document with the one-shot token → `200` | PASS |

Screenshots (git-ignored local evidence, `artifacts/vscode-unified/`):
`01-chat-light.png`, `02-chat-dark.png`, `03-narrow-300.png`,
`04-narrow-400.png`, `05-narrow-600.png`, `06-final-three-pane.png`,
`07-font-size-20.png`, `08-high-contrast.png`, `09-real-agent-reply.png`.
Numeric state for light and dark is in `state-light.json` / `state-dark.json`,
the transcript of the real agent exchange is in `conversation.txt`, and the
boundary evidence is in `adapter-boundary.json`.

High Contrast Dark, measured live in the DSH document:

```
dark attribute      true
data-ds-theme-source dark
--dsw-alias-bg-base          #000000
--dsw-alias-label-primary    #ffffff
--dsw-alias-border-l1        #6fc3df   (the HC theme's contrastBorder)
body background              rgb(0, 0, 0)
```

### Known issue found and fixed during this acceptance

The first GUI run applied no theme at all. Four independent defects were found
by reading the live document rather than trusting logs:

1. The theme agent required a `nonce` the shell never sent — every payload was
   silently dropped. The nonce is now generated once per adapter start and shared
   with the shell, and a rejection is reported instead of discarded.
2. `webview.postMessage` never reaches the Webview document's `window` (measured:
   zero `message` events). The shell therefore measures and applies the appearance
   itself; the host only supplies the editor-font setting at render time.
3. The adapter rewrote DSH's combined plugin URL through `URLSearchParams`, which
   percent-encodes the `??a,b&rev=` route and breaks the client boot
   ("client-modules: HTML did not preload …"). The raw URL is now forwarded
   verbatim, with a regression test.
4. The frame's own subresource loads carry no cookie (cross-site iframe), so the
   cookie-based boundary refused the DSH client itself. The boundary is now the
   per-start secret plus browser-authored fetch metadata.

---

## 8. What this round did not do

- **No IDE bridge.** Clicking a file inside DSH still does not open the VS Code
  editor.
- **No DSH core change and no DSH profile change.** The companion is a
  per-process `--patch` overlay, removed when the process exits.
- **A reused host gets the fallback channel, by design.** Self-started hosts get
  the official one; `hostMode: "managed"` makes that explicit.
- **Web (vscode.dev) still cannot host the chat** — no Node runtime in the Web
  extension host. The view explains this in place.
- **No Marketplace publication.**

---

## 9. Reproduce

```powershell
cd vscode-extension
npm install
npm run build
npm run check
npm run test:unit
npm run package:vsix
code --install-extension .\skill-studio-0.3.0.vsix
```

Then: `Preferences: Color Theme` → `SKILL Studio Light` or `SKILL Studio Dark`;
`SKILL Studio: Open DSH Chat` (or `Ctrl+Alt+D`).
