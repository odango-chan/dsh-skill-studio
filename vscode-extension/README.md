# SKILL Studio for VS Code — POC

This is a deliberately small VS Code **web extension**. The same browser entry runs in:

- VS Code Desktop (through its web extension host)
- VS Code for the Web, including vscode.dev and github.dev
- The local browser test host provided by `@vscode/test-web`

The POC contributes a SKILL Studio Activity Bar container, a native Webview view, and commands to open the view, inspect lifecycle status, show diagnostics, and retry view initialization. The `browser` entry is bundled to `dist/web/extension.js` for the VS Code Web Worker host; the raw CommonJS source is not used as the browser entry. It does not connect to DSH or CA Mode yet.

## Requirements

- Node.js 20 or newer
- npm
- VS Code 1.91 or newer

## Install dependencies and run the browser test

From this directory:

```sh
npm install
npx playwright install chromium
npm run build:web
npm run test:web
```

The test starts VS Code for the Web in Chromium and verifies extension activation, provider registration, Webview resolution, HTML assignment, and the Webview's own rendered-ready message. It also tests lifecycle phase transitions and safe error-page escaping. This is a local browser-host test, not a test against Microsoft's hosted vscode.dev service.

## Package and install in VS Code Desktop

```sh
npm run package:vsix
code --install-extension .\skill-studio-0.1.0.vsix
```

Then reload VS Code and select the SKILL Studio icon in the Activity Bar, or run **SKILL Studio: Open** from the Command Palette. If the view does not render, run **SKILL Studio: Show Diagnostics** to reveal the dedicated Output Channel, inspect the lifecycle snapshot, and run **SKILL Studio: Retry View** after addressing the reported error.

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
- No desktop-specific Node entry. This first slice is intentionally a pure web extension so the same extension can run on Desktop and Web.
- No Marketplace publication.
- The actual vscode.dev sideload still needs a manual test on a machine with a trusted local HTTPS certificate.
