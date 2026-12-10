# SKILL Studio for VS Code

SKILL Studio ships **two bundled entries** from one source tree:

- `dist/node/extension.js` — the Node entry (`main`), used by VS Code Desktop's local extension host. This is the entry that hosts the real DSH Chat.
- `dist/web/extension.js` — the Web Worker entry (`browser`), used by VS Code for the Web (vscode.dev, github.dev) and by `@vscode/test-web`. It keeps the SKILL Studio welcome view and explains why DSH Chat needs the Desktop host.

> **Why two entries?** Version 0.1.1 shipped only a `browser` entry *and* pinned `extensionKind: ["ui"]`. VS Code Desktop then places the extension in the local **Node** extension host (`pickRunningLocation ... [ui] => LocalProcess`), which has no `main` to load. `activate()` resolves without running any code: no Output Channel, no commands, no Webview view provider, and the sidebar spins forever. Shipping a real Node entry removed that failure mode; the Web entry is still required for vscode.dev.

## What it contributes

| Surface | Where | What |
| --- | --- | --- |
| SKILL Studio | Activity Bar | Welcome view with lifecycle diagnostics |
| **DSH Chat** | **Secondary Side Bar (right)** | The real DSH Web UI, connected to the local DSH host |

The DSH Chat pane embeds the actual DeepSeek Harness client — sessions, streaming
replies, tool calls, approval cards and model/permission selection all behave as
they do in a browser, because that is what runs inside the frame. The extension
contributes the frame, host discovery, authentication and connection state; it
does not re-implement chat.

Commands (`SKILL Studio` category):

- `Open DSH Chat` — focus the right sidebar and connect
- `Reconnect DSH Chat` — re-discover the host and rebuild the connection
- `Open DSH in Browser` — open the same host in the default browser
- `Show DSH Chat Diagnostics` — upstream, adapter, traffic counters, last error
- `Open SKILL Studio` / `Check Status` / `Show Diagnostics` / `Retry View` — the welcome view lifecycle

Settings:

- `skillStudio.dshChat.serverUrl` — optional `dsh web` launch URL; empty means auto-detect
- `skillStudio.dshChat.adapterPort` — preferred loopback port for the connection bridge (`0` = OS-assigned)

## Requirements

- Node.js 20 or newer, npm
- VS Code 1.91 or newer (Desktop, for DSH Chat)
- A local DSH host: the DSH Desktop app, or `dsh web` running in a terminal

## Install dependencies and run the automated tests

From this directory:

```sh
npm install
npm run build
npm run check
npm run test:unit      # Node-side primitives against a fake DSH host, no DSH needed

# Web host: @vscode/test-web in Chromium
npx playwright install chromium
npm run test:web

# Desktop host: downloads a VS Code Desktop build and runs the real extension host
npm run test:desktop
```

`test:unit` covers the parts that need no Extension Host: the credential reader,
cookie minting, header rewriting, the HTTP and WebSocket adapter, host discovery,
and the Webview CSP contract.

`test:desktop` runs in a real VS Code Desktop window (Node extension host) and
additionally asserts the Secondary Side Bar contribution, real DSH discovery, the
adapter serving the DSH UI, and the Webview frame reporting loaded. It passes on
machines without a running DSH too: it then asserts the documented "not found"
state instead of a blank frame.

## Package and install in VS Code Desktop

```sh
npm run package:vsix
code --install-extension .\skill-studio-0.2.0.vsix
```

Reload VS Code and run **SKILL Studio: Open DSH Chat**. The DSH Chat appears in the
right Secondary Side Bar beside the explorer and the editor. If no DSH is running,
the view says so and offers a retry button; start the DSH Desktop app or `dsh web`
and retry.

## How the DSH transport works

The DSH Web UI authenticates every request with a signed HttpOnly cookie bound to
its own authority, and its `/api` fence refuses cross-site origins. A Webview
(`vscode-webview://…`) is cross-site, so the extension host runs a **loopback
adapter**: the frame points at `http://127.0.0.1:<adapter>/dsh-<token>/`, and the
adapter adds the DSH `Host` and cookie while dropping the browser's
`Origin`/`Referer`/`Sec-Fetch-*`. HTTP and WebSocket upgrades are forwarded
unchanged.

The adapter reads only `client-connection/browser-session.payload.secret` from
`$DSH_HOME/.credentials.yaml`; it never logs that document, never sends it to the
Webview and never writes it. It also drops upstream `Set-Cookie`. See
[`../docs/poc/vscode-dsh-chat.md`](../docs/poc/vscode-dsh-chat.md) for the full
design and acceptance record.

## Scope and known limitations

- No IDE bridge yet: clicking a file inside DSH does not open the VS Code editor.
- DSH Chat requires VS Code Desktop. In vscode.dev the view explains that the Web
  extension host has no Node runtime to reach the local DSH host.
- The adapter is a workaround for the absence of a first-class local-client
  authorization in DSH; see the design note for the trade-off.
- No Marketplace publication.
- The actual vscode.dev sideload still needs a manual test on a machine with a
  trusted local HTTPS certificate.
