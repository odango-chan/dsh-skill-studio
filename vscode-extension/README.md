# SKILL Studio for VS Code — POC

This is a deliberately small VS Code extension that ships **two bundled entries**:

- `dist/node/extension.js` — the Node entry (`main`), used by VS Code Desktop's local extension host.
- `dist/web/extension.js` — the Web Worker entry (`browser`), used by VS Code for the Web (vscode.dev, github.dev) and by `@vscode/test-web`.

Both bundles are built from the same `extension.js` + `diagnostics.js` source with esbuild. The POC contributes a SKILL Studio Activity Bar container, a native Webview view, and commands to open the view, inspect lifecycle status, show diagnostics, and retry view initialization. It does not connect to DSH or CA Mode yet.

> **Why two entries?** Version 0.1.1 shipped only a `browser` entry *and* pinned `extensionKind: ["ui"]`. VS Code Desktop then places the extension in the local **Node** extension host (`pickRunningLocation ... [ui] => LocalProcess`), which has no `main` to load. `activate()` resolves without running any code: no Output Channel, no commands, no Webview view provider, and the sidebar spins forever. Shipping a real Node entry removed that failure mode; the Web entry is still required for vscode.dev.

## Requirements

- Node.js 20 or newer
- npm
- VS Code 1.91 or newer

## Install dependencies and run the automated tests

From this directory:

```sh
npm install
npm run build
npm run check

# Web host: @vscode/test-web in Chromium
npx playwright install chromium
npm run test:web

# Desktop host: downloads a VS Code Desktop build and runs the real extension host
npm run test:desktop
```

`test:web` verifies extension activation, provider registration, Webview resolution, HTML assignment and the Webview's own `rendered` message in the VS Code Web Worker host. `test:desktop` does the same in a real VS Code Desktop window (Node extension host), and additionally asserts `hostKind === "desktop-node"`, `extensionVersion`, Retry View, and Show Diagnostics. The desktop test is the one that catches the "wrong extension host" class of bug.

## Package and install in VS Code Desktop

```sh
npm run package:vsix
code --install-extension .\skill-studio-0.1.3.vsix
```

Then reload VS Code and select the SKILL Studio icon in the Activity Bar, or run **SKILL Studio: Open SKILL Studio** from the Command Palette. If the view does not render, run **SKILL Studio: Show Diagnostics** to open the dedicated Output Channel with the lifecycle snapshot, and **SKILL Studio: Retry View** to re-inject the Webview HTML. A view that never reports `rendered` is replaced after 8 seconds by an explicit error page with its own Retry button, so the sidebar never spins forever silently.

The lifecycle status is also available programmatically from **SKILL Studio: Check Status**; it reports `extensionVersion`, `entryKind` (`node` or `web`, proving which bundle VS Code actually loaded), `hostKind` (`desktop-node`, `desktop-web-worker` or `web-worker`), `vscodeVersion`, and the current phase (`extension-activated` → `provider-registered` → `view-resolved` → `html-assigned` → `rendered`, or `error`).

## Test in the actual vscode.dev environment

vscode.dev does not install a local `.vsix` by selecting a file. For development sideloading, host this extension directory over HTTPS and use **Developer: Install Extension From Location...** in vscode.dev.

1. Install and trust `mkcert` on the machine running the HTTPS server.
2. Create a localhost certificate:

   ```sh
   mkcert -install
   mkcert localhost
   ```

3. Start the built-in static HTTPS server:

   ```sh
   SKILL_STUDIO_TLS_CERT="$HOME/localhost.pem" \
   SKILL_STUDIO_TLS_KEY="$HOME/localhost-key.pem" \
   npm run serve:sideload
   ```

4. Open vscode.dev, run **Developer: Install Extension From Location...**, and enter `https://localhost:5000`.
5. Reload the window and open the SKILL Studio Activity Bar view.

The HTTPS server sets CORS and Cross-Origin-Resource-Policy headers required for cross-origin extension resources. The browser must trust the local certificate. This manual step is a final sanity check; the reproducible automated browser test is `npm run test:web`.

## Scope and known limitations

- No DSH process management, DSH Web embedding, Profile selection, Workspace binding, CA Mode, or Skill file operations.
- No Marketplace publication.
- The actual vscode.dev sideload still needs a manual test on a machine with a trusted local HTTPS certificate.
- The Node and Web bundles share one source file; they are only verified through the two automated host tests above.
