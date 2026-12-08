# DSH Chat in the VS Code Secondary Side Bar

> **Superseded for current behaviour.** This is the 0.2.0 transport round. The current architecture
> (0.4.0: one VSIX, per-window managed DSH instances, proof of ownership, the DSH theme companion deployed
> per instance and the official theme service) is documented in
> [`vscode-unified-studio.md`](./vscode-unified-studio.md). This file is kept as history; the
> Loopback Adapter / authentication / session-continuity sections still describe the transport the current
> round relies on, **but §4 "Host discovery" is retired** — 0.4.0 removes external-DSH discovery/adoption
> (`serverUrl`, `$DSH_WEB_URL`, loopback port scanning, credential-document reads). A DSH the user started
> is never discovered, adopted, themed or stopped.

Status: **历史记录：0.2.0 传输轮 IMPLEMENTED / VERIFIED；行为已被 0.4.0 取代**
Extension version: `0.2.0` · DSH `0.2.2-rc.5` (`3f85d88`) · VS Code `1.149.0` (x64)

This document records what was built, why the transport needs an adapter, and the
acceptance evidence. It replaces the scope statement in
[`vscode-extension-poc.md`](./vscode-extension-poc.md), which covered the earlier
lifecycle-only POC (0.1.3) and is kept for history.

---

## 1. What the user gets

```text
┌──────────────┬────────────────────────┬─────────────────┐
│ VS Code      │ Native editor          │ DSH Chat        │
│ Explorer     │                        │ (real DSH UI)   │
│              │ SKILL.md               │                 │
│ skills/      │ procedure.py           │ sessions        │
│  SKILL.md    │                        │ streaming reply │
│  scripts/    │ native editing +       │ tool calls      │
│  tests/      │ syntax highlighting    │ approvals       │
│              │                        │ composer        │
└──────────────┴────────────────────────┴─────────────────┘
```

The right pane is the **real DSH Web UI** — the same client `dsh web` serves to a
browser, including its own narrow-width layout. Nothing about chat, sessions,
tools, approvals or model selection is re-implemented in this extension.

Commands (Command Palette → `SKILL Studio`):

| Command | Effect |
| --- | --- |
| `SKILL Studio: Open DSH Chat` | Focus the Secondary Side Bar and show the DSH Chat view |
| `SKILL Studio: Reconnect DSH Chat` | Re-discover the host and rebuild the adapter |
| `SKILL Studio: Open DSH in Browser` | Open the same DSH host in the default browser |
| `SKILL Studio: Show DSH Chat Diagnostics` | Dump upstream, adapter, traffic and error state to the Output channel |

Settings:

| Setting | Default | Meaning |
| --- | --- | --- |
| `skillStudio.dshChat.serverUrl` | `""` | Optional `dsh web` launch URL (`http://127.0.0.1:<port>/?token=…`). Empty = auto-detect. |
| `skillStudio.dshChat.adapterPort` | `0` | Preferred loopback port for the adapter. `0` = OS-assigned; a taken port falls back automatically. |

---

## 2. Why an adapter, and why it is not a second Chat

The DSH Web UI is a browser application with three transport facts that a VS Code
Webview cannot satisfy on its own:

1. **Every request is authenticated by a signed, HttpOnly cookie.** The cookie is
   `dsh-auth-<sha256(host:port)>` with a `v1.<payload>.<hmac>` value, signed by a
   secret kept in `$DSH_HOME/.credentials.yaml` under
   `client-connection/browser-session`. Only `dsh web` (or the Desktop host) can
   mint it, and it is bound to the exact authority that minted it.
2. **The cookie is `SameSite=Strict`.** A Webview is `vscode-webview://…`, so an
   iframe pointing at `http://127.0.0.1:<port>` is a cross-site navigation and the
   cookie is not sent.
3. **The `/api` fence rejects cross-site requests.** DSH checks `Host`, `Origin`
   and `Sec-Fetch-Site`; a request carrying a `vscode-webview://` origin is refused
   even with a cookie.

So the extension runs a **loopback transport adapter** owned by the extension host:

```text
Webview (vscode-webview://…)
   │  <iframe src="http://127.0.0.1:<adapter>/dsh-<random>/">
   ▼
adapter  (Node http + net, extension host)
   │  adds Host + the signed cookie, drops Origin/Referer/Sec-Fetch-*
   ▼
dsh web / DSH Desktop host (http://127.0.0.1:<dsh>)
```

The adapter forwards HTTP and WebSocket upgrades. It does not parse DSH frames,
does not proxy the DSH client protocol itself, and does not render anything: the
frame content is the DSH SPA. What the adapter adds is exactly the authentication
and origin translation a browser would otherwise perform.

Consequences that shaped the design:

- **The credential document is read, not modified.** Only
  `client-connection/browser-session.payload.secret` is read. That document also
  holds model API keys; the extension never logs it, never sends it to the
  Webview, and never writes it.
- **`Set-Cookie` from upstream is dropped.** The adapter owns the session; letting
  a second authority into the Webview cookie jar would be a leak.
- **The Webview CSP frames only `http://127.0.0.1:*`.** Not `frame-src *`, not a
  remote origin. The shell's own script is nonce-bound.
- **No DSH core file is modified.** Everything is either extension-side or a
  user-layer `--patch` overlay for a throwaway acceptance instance.

---

## 3. How the view is registered

VS Code exposes the official Secondary Side Bar through the `secondarySidebar`
`viewsContainers` key (present since 1.85; verified in this install's workbench
bundle). The manifest contributes:

```json
"viewsContainers": {
  "activitybar": [{ "id": "skillStudio", "title": "SKILL Studio", "icon": "..." }],
  "secondarySidebar": [{ "id": "skillStudioDshChat", "title": "DSH Chat", "icon": "..." }]
},
"views": {
  "skillStudio": [{ "type": "webview", "id": "skillStudio.welcome", "name": "Welcome" }],
  "skillStudioDshChat": [{ "type": "webview", "id": "skillStudio.dshChat", "name": "DSH Chat" }]
}
```

No private API, no workbench patch, no third editor column, and no replacement of
Copilot Chat. `Open DSH Chat` runs
`workbench.action.focusAuxiliaryBar` before
`workbench.view.extension.skillStudioDshChat`, because focusing the container alone
leaves the bar collapsed when the auxiliary bar is hidden.

`scripts/check-manifest.mjs` fails the build if the container is not in
`secondarySidebar`, if the webview is missing, if any command/activation event is
dropped, or if the Node bundle loses the adapter markers.

---

## 4. Host discovery — RETIRED in 0.4.0

> **This whole section is historical.** The 0.4.0 implementation removed external-DSH discovery and adoption:
> there is no `skillStudio.dshChat.serverUrl`, no `$DSH_WEB_URL` probe, no loopback TCP-table scan and no
> credential-document read. Every window gets its own managed, identity-verified DSH instance; see
> [`vscode-unified-studio.md`](./vscode-unified-studio.md) §6. The text below records the 0.2.0 POC only.

`chat/host.js` finds the host without configuration in this order:

1. `skillStudio.dshChat.serverUrl`, when set. The launch URL's `?token=` is
   exchanged for the browser cookie; a URL without a token falls back to the
   managed signing secret.
2. `$DSH_WEB_URL` (exported by `dsh web` into its shell environment).
3. `skillStudio.dshChat.adapterPort`, then `3080` and `65038`, then every loopback
   listener from the Windows TCP table (`netstat -ano -p tcp`, 127/8 and `::1`
   only).

A candidate is adopted only when it answers the exact DSH fingerprint:

```text
HTTP 401 + body containing "dsh web authentication required"
```

and then, with the minted cookie, `HTTP 200` containing `__DSH_BOOT__`. A plain
local HTTP server is therefore never mistaken for DSH.

This is why the DSH Desktop app works with zero configuration: it prints no URL
and binds an OS-assigned port, and the adapter finds it by fingerprint.

---

## 5. Session continuity

Sessions, transcripts and the selected session belong to DSH, not to the
extension:

- The adapter keeps running while the view is disposed, so closing the right
  sidebar and reopening it does not tear down the transport.
- The DSH client persists `dsh.sessions.current` in the frame's local storage. The
  adapter origin is stable for the life of the extension host, so the frame
  restores the same session on reload.
- `Reconnect DSH Chat` rebuilds the adapter and re-discovers the host; the DSH
  session log is durable, so the conversation returns.

Measured: closing the Secondary Side Bar and running `SKILL Studio: Open DSH Chat`
restored `session-1749aff2-…` with the full transcript (`10-reopened-session-restored.png`).

---

## 6. Narrow layout

The DSH client is a container-query application (`@container (width<=900px)`,
`<=560px`, `<=460px`). The extension therefore gives the frame the full width of
the view and adds only a 26 px header; squeezing the client from outside would
fight its own breakpoints.

Measured by dragging the Secondary Side Bar sash (the real layout path) and
reading the frame's `window.innerWidth`:

| Requested | Frame width | Horizontal overflow | Composer | Composer bottom gap | Send / model / permission | Session drawer |
| --- | --- | --- | --- | --- | --- | --- |
| 300 px | 258 px | no | 220 × 98 | 30 px | present | present |
| 400 px | 358 px | no | 320 × 98 | 30 px | present | present |
| 600 px | 558 px | no | 520 × 98 | 30 px | present | present |

Session switching collapses into the drawer (opened from `打开侧边栏` / "open
sidebar"), the composer stays pinned to the bottom, and model/permission controls
stay in the compact toolbar. Code blocks scroll horizontally inside their own
container; the page itself never gains a horizontal scrollbar.

---

## 7. Acceptance evidence (Windows 11, VS Code Desktop)

Environment: Windows 11 (10.0.26300), VS Code `1.149.0` x64,
Node `24.18.0` (system) / DSH Desktop `0.2.2-rc.5` (`3f85d88`),
workspace `C:\Users\z00587616\Documents\ConnectionAgent\dsh-skill-studio\examples\workspace`.

Screenshots live in [`../../artifacts/vscode-dsh-chat/`](../../artifacts/vscode-dsh-chat/)
(git-ignored local evidence; not committed):

| File | What it shows |
| --- | --- |
| `01-three-pane-dsh-chat-loaded.png` | Explorer + editor + DSH Chat, real DSH UI loaded |
| `03-real-agent-reply.png` | A real agent reply inside the sidebar |
| `04-approval-card.png` | Sandbox escalation request rendered in the frame |
| `05-approval-card.png` | Approval card for an out-of-workspace write |
| `06-approval-result.png` | Turn finished after "allow once" |
| `07-new-session.png` | Second session created from the sidebar |
| `08-session-switched-back.png` | Original session restored with its transcript |
| `10-reopened-session-restored.png` | Same session after closing/reopening the view |
| `narrow-300.png` / `narrow-400.png` / `narrow-600.png` | Narrow layouts |

Functional results:

| Check | Result |
| --- | --- |
| Extension activates in the Desktop Node host | PASS (`entryKind: node`, `hostKind: desktop-node`) |
| DSH Chat appears in the Secondary Side Bar | PASS (container `skillStudioDshChat`) |
| Real DSH Web UI loads in the frame | PASS (`__DSH_BOOT__` served through the adapter) |
| Real user message → real agent reply | PASS ("VSCODE_DSH_CHAT_OK", 1 turn 1 step, 39 tok/s) |
| Streaming reply | PASS (live tokens, then a `已完成` turn footer) |
| Tool call | PASS (read tool returned the real first line of `.gitignore`; 2 turns / 3 steps) |
| Approval card + allow once | PASS (sandbox denied the outside-workspace write, the card appeared, approval created the directory) |
| Model / permission switch | PASS (composer control reported `工作区内修改` / `仅可查看`; `/permission <preset>` switched the session) |
| Session create + switch + restore | PASS (new session, then back to the previous one with its transcript) |
| Session survives closing/reopening the view | PASS (same `sessionId`, transcript restored) |
| Narrow 300/400/600 px | PASS (no horizontal overflow, composer pinned, drawer navigation) |
| No infinite loading | PASS (explicit `未找到本机 DSH` / `无法认证本机 DSH` / `DSH 未就绪` states with a retry) |

Automated tests:

| Suite | Result |
| --- | --- |
| `npm run test:unit` | **10/10** (credential reader, cookie minting, header rewrite, HTTP + WebSocket adapter against a fake DSH host, discovery, non-DSH rejection, shell CSP) |
| `npm run check` | manifest + bundle marker checks pass |
| `npm run test:desktop` | **10/10** in a real VS Code Desktop extension host, including real DSH discovery, adapter serving the UI, and the frame reporting loaded |

The Desktop suite passes whether or not a DSH host is running: without one it
asserts the documented "not found" state instead of a blank frame.

---

## 8. What this round did not do

- **No IDE bridge.** Clicking `SKILL.md` inside DSH does not open the VS Code
  editor yet. The extension stays a transport; a file-open bridge needs a DSH-side
  hook (see below) and was explicitly secondary in this round.
- **No DSH core change.** The approval acceptance instance used a throwaway
  `dsh web --profile web --patch <overlay>` so that the approval policy was `ask`;
  the DSH installation is untouched and the overlay lives in the local scratch
  folder, not in this repository.
- **Web (vscode.dev) cannot host the chat.** The Web extension host has no Node
  runtime, so it cannot read the credential file or start the adapter. The DSH
  Chat view explains this in place instead of showing an empty frame, and the
  command palette entries say the same. The Web bundle is forbidden by
  `check-manifest.mjs` from referencing `node:http`/`node:net`/`node:fs`.

### DSH-side cooperation that would remove the adapter trade-offs

The adapter is a workaround for one gap: a local client that did not start
`dsh web` has no way to obtain a credential without reading the signing secret.
A first-class local-client authorization (a one-shot token file scoped to a
client, or a loopback socket handshake) would let a Webview authenticate directly
and make the adapter optional. Until then, the two honest options are this
adapter or reading the credential document; the adapter keeps the read confined
to the signing secret and never persists it.

For the IDE bridge, the useful DSH-side hook would be a client-side event or
command for "reveal file / open at line" that the DSH client already produces for
its own document preview, so an embedder can listen instead of parsing rendered
DOM.

---

## 9. Reproduce

```powershell
cd vscode-extension
npm install
npm run build
npm run check
npm run test:unit
npm run test:desktop      # downloads a VS Code build; real extension host
npm run package:vsix
code --install-extension .\skill-studio-0.2.0.vsix
```

Then in VS Code: Command Palette → **SKILL Studio: Open DSH Chat**. The view
connects to the DSH Desktop host automatically. If nothing is running, start the
desktop app or `dsh web` and press the retry button in the view header.
