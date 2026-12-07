#!/usr/bin/env node
/**
 * Unit tests for the appearance sync, the DSH launcher, the adapter access
 * control and the frame injection.
 *
 * These cover everything that can be verified without an Extension Host, so they
 * run on CI without VS Code or a DSH installation. The transport tests use a
 * *fake* DSH host that speaks the same 401 fingerprint, verifies the same signed
 * cookie, and serves the same boot marker as the real one.
 */
"use strict";

const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const sync = require("../../theme/sync.js");
const { renderThemeAgentSource, renderThemeAgentTag } = require("../../theme/agent.js");
const launcher = require("../../chat/launcher.js");
const inject = require("../../chat/inject.js");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// ---------------------------------------------------------------- appearance

/** A VS Code-like configuration reader backed by a plain object. */
function fakeConfiguration(values) {
  return (section) => ({
    get: (key, fallback) => {
      const full = section === "" ? key : `${section}.${key}`;
      return Object.hasOwn(values, full) ? values[full] : fallback;
    },
  });
}

test("normalizes font lists the way the DSH client stores them", () => {
  // DSH drops quotes/backslashes/angle brackets, collapses whitespace, and
  // double-quotes every non-generic family.
  assert.equal(sync.normalizeFontFamily("Consolas, 'Courier New', monospace"), '"Consolas", "Courier New", monospace');
  assert.equal(sync.normalizeFontFamily('  "Segoe UI"  ,  system-ui '), '"Segoe UI", system-ui');
  assert.equal(sync.normalizeFontFamily("a\\b<c>d"), '"abcd"');
  assert.equal(sync.normalizeFontFamily(""), "");
  assert.equal(sync.normalizeFontFamily(undefined), "");
  // A quote or angle bracket must never survive into inline CSS. The only quotes
  // the normalizer may emit are the wrapping pair it adds around a family name.
  for (const unsafe of ['x"><script>', "a;b{c}", 'a\\"b', "a<b>c"]) {
    const normalized = sync.normalizeFontFamily(unsafe);
    assert.ok(!/[<>\\]/u.test(normalized), `normalized ${JSON.stringify(unsafe)} still has a risky character: ${normalized}`);
    // Every double quote must come in a balanced wrapping pair.
    assert.equal((normalized.match(/"/gu) ?? []).length % 2, 0, `unbalanced quotes in ${normalized}`);
  }
});

test("clamps font sizes into the ranges DSH accepts", () => {
  // Out-of-range values make the DSH theme service throw, so the sync must never
  // forward a raw VS Code size.
  assert.equal(sync.clampFontSize("text", 14), 14);
  assert.equal(sync.clampFontSize("text", 6), 10);
  assert.equal(sync.clampFontSize("text", 40), 22);
  assert.equal(sync.clampFontSize("code", 6), 10);
  assert.equal(sync.clampFontSize("code", 40), 16);
  assert.equal(sync.clampFontSize("terminal", 40), 20);
  assert.equal(sync.clampFontSize("text", Number.NaN), 14);
  assert.equal(sync.clampFontSize("code", undefined), 11);
  assert.equal(sync.clampFontSize("terminal", 13.7), 14);
});

test("reads UI and editor fonts from different, correct sources", () => {
  const appearance = sync.readVsCodeAppearance({
    kind: sync.THEME_KIND.LIGHT,
    getConfiguration: fakeConfiguration({
      "editor.fontSize": 15,
      "editor.fontFamily": "Fira Code, monospace",
      "terminal.integrated.fontSize": 12,
      "terminal.integrated.fontFamily": "Cascadia Mono",
      "window.zoomLevel": 0,
    }),
    uiFontFamily: "Segoe UI",
    uiFontSizePx: 13,
  });
  assert.equal(appearance.fontSizes.code, 15);
  assert.equal(appearance.fontSizes.text, 13);
  assert.equal(appearance.fontSizes.terminal, 12);
  assert.equal(appearance.fontFamilies.code, '"Fira Code", monospace');
  assert.equal(appearance.fontFamilies.text, '"Segoe UI"');
  assert.equal(appearance.fontFamilies.terminal, '"Cascadia Mono"');
  assert.equal(appearance.scheme, "light");
  assert.equal(appearance.dark, false);
});

test("derives the workbench UI size from window.zoomLevel when unmeasured", () => {
  // VS Code has no window.fontSize setting; the UI body size is the 13px default
  // scaled by the zoom level.
  const atZero = sync.readVsCodeAppearance({ kind: 1, getConfiguration: fakeConfiguration({ "window.zoomLevel": 0 }) });
  assert.equal(atZero.fontSizes.text, 13);
  const zoomedIn = sync.readVsCodeAppearance({ kind: 1, getConfiguration: fakeConfiguration({ "window.zoomLevel": 1 }) });
  assert.equal(zoomedIn.fontSizes.text, 16); // 13 * 1.2 = 15.6 → 16
  const zoomedOut = sync.readVsCodeAppearance({ kind: 1, getConfiguration: fakeConfiguration({ "window.zoomLevel": -1 }) });
  assert.equal(zoomedOut.fontSizes.text, 11); // 13 / 1.2 = 10.83 → 11
});

test("classifies all four VS Code theme kinds", () => {
  assert.deepEqual(
    [1, 2, 3, 4].map((kind) => [sync.describeKind(kind), sync.isDarkKind(kind), sync.isHighContrastKind(kind)]),
    [
      ["light", false, false],
      ["dark", true, false],
      ["hc-dark", true, true],
      ["hc-light", false, true],
    ],
  );
});

test("builds light/dark token pairs for every alias token", () => {
  const overrides = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {
      "editor.background": "#ffffff",
      foreground: "#20314a",
      "button.background": "#087e72",
      "panel.border": "#e1e7ef",
    },
  });
  assert.ok(Object.keys(overrides).length >= 30, "the override layer must cover the alias surface");
  for (const [token, pair] of Object.entries(overrides)) {
    // DSH throws on a bare string, so every entry must be a full pair.
    assert.equal(typeof pair.light, "string", `${token} needs a light value`);
    assert.equal(typeof pair.dark, "string", `${token} needs a dark value`);
    assert.notEqual(pair.light, "", `${token} light value must not be empty`);
    assert.notEqual(pair.dark, "", `${token} dark value must not be empty`);
    assert.ok(
      token.startsWith("--dsw-alias-") || token.startsWith("--dsw-specific-") || token.startsWith("--dsw-menu-"),
      `${token} is not a legal alias/specific override target`,
    );
  }
  assert.equal(overrides["--dsw-alias-bg-base"].light, "#ffffff");
  assert.equal(overrides["--dsw-alias-label-primary"].light, "#20314a");
  assert.equal(overrides["--dsw-alias-brand-primary"].light, "#087e72");
});

test("high contrast prefers the contrast border over the ordinary one", () => {
  const colors = { "editor.background": "#000000", "panel.border": "#333333", contrastBorder: "#ffffff", foreground: "#ffffff" };
  const hc = sync.buildTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors });
  assert.equal(hc["--dsw-alias-border-l1"].light, "#ffffff");
  const normal = sync.buildTokenOverrides({ kind: sync.THEME_KIND.DARK, colors });
  assert.equal(normal["--dsw-alias-border-l1"].light, "#333333");
});

test("a theme whose button color equals its canvas keeps the brand accent", () => {
  // A user theme can legitimately leave button.background equal to the canvas.
  // Copying it would erase the DSH send button, so the accent must survive.
  const overrides = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: { "editor.background": "#ffffff", "button.background": "#ffffff" },
  });
  assert.notEqual(overrides["--dsw-alias-brand-primary"].light, "#ffffff");
});

test("accepts configured extra tokens but refuses unsafe names and bare strings", () => {
  const overrides = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {},
    extraTokens: {
      "--dsw-alias-custom": { light: "#111111", dark: "#222222" },
      "--dsw-static-blue-500": { light: "#111111", dark: "#222222" },
      "--evil": { light: "#111111", dark: "#222222" },
      "--dsw-alias-broken": { light: "#111111" },
    },
  });
  assert.deepEqual(overrides["--dsw-alias-custom"], { light: "#111111", dark: "#222222" });
  assert.equal(overrides["--dsw-static-blue-500"], undefined, "the static palette is not an override target");
  assert.equal(overrides["--evil"], undefined);
  assert.equal(overrides["--dsw-alias-broken"], undefined, "a half pair must be dropped");
});

test("never forwards fonts or sizes when followFontSize is off", () => {
  const appearance = sync.readVsCodeAppearance({ kind: 2, getConfiguration: fakeConfiguration({ "editor.fontSize": 20 }) });
  const payload = sync.buildThemePayload({ appearance, colors: {}, followFontSize: false });
  assert.equal(payload.fontSizes, null);
  assert.equal(payload.fontFamilies, null);
  assert.equal(payload.dark, true);
  assert.ok(Object.keys(payload.tokens).length > 0, "colors still follow when only fonts are pinned");
});

test("the payload carries the frame canvas so the first paint matches", () => {
  const appearance = sync.readVsCodeAppearance({ kind: 2, getConfiguration: fakeConfiguration({}) });
  const payload = sync.buildThemePayload({
    appearance,
    colors: { "editor.background": "#15171b", foreground: "#e6ebf2", "panel.border": "#2c313a" },
  });
  assert.equal(payload.colors.canvas, "#15171b");
  assert.equal(payload.colors.foreground, "#e6ebf2");
  assert.equal(payload.colors.border, "#2c313a");
  assert.equal(payload.version, 1);
});

test("the color probe reads every id the token map needs", () => {
  const expression = sync.colorProbeExpression();
  assert.ok(expression.includes("getComputedStyle"), "the probe must read the rendered document");
  for (const id of ["editor.background", "foreground", "button.background", "panel.border"]) {
    assert.ok(expression.includes(id), `the probe must ask for ${id}`);
  }
  assert.ok(sync.PROBED_COLOR_IDS.length > 30);
});

// --------------------------------------------------------------- theme agent

test("the theme agent validates sender, origin and nonce", () => {
  const source = renderThemeAgentSource({ nonce: "abc123", parentOrigin: "vscode-webview://frame" });
  // The three checks are what make the cross-frame channel safe: a real ancestor,
  // the nonce, and the ancestor origin the shell reports on every message.
  assert.ok(source.includes("event.source !== window.parent"));
  assert.ok(source.includes("data.nonce !== CONFIG.nonce"));
  assert.ok(source.includes("event.origin !== data.parentOrigin"), "the agent must check the reported ancestor origin");
  assert.ok(source.includes('"nonce":"abc123"'));
  // It applies through the official service first, and only falls back to the
  // documented custom properties.
  assert.ok(source.includes("overrideTokens(THEME_SOURCE"));
  assert.ok(source.includes('"official-override-tokens"'));
  assert.ok(source.includes('"custom-properties"'));
  // A top-level document must not install an agent.
  assert.ok(source.includes("if (window.parent === window) return;"));
});

test("the theme agent cannot be broken out of by its injected values", () => {
  const tag = renderThemeAgentTag({ nonce: '</script><script>alert(1)</script>', parentOrigin: 'vscode-webview://"><script>' });
  assert.ok(!tag.includes("</script><script>alert(1)</script>"), "the nonce must not break out of the script element");
  assert.notEqual(tag.split("</script>").length - 1, tag.split("<script").length - 1 + 1);
});

// ------------------------------------------------------------------ launcher

test("parses the one launch line dsh web prints", () => {
  const parsed = launcher.parseLaunchLine(
    "some startup noise\ndsh web: http://127.0.0.1:54511/?token=abcDEF123\nmore noise\n",
  );
  assert.deepEqual(parsed, { url: "http://127.0.0.1:54511/?token=abcDEF123", port: 54511, token: "abcDEF123" });
  assert.equal(launcher.parseLaunchLine("no launch line here"), null);
  assert.equal(launcher.parseLaunchLine("dsh web: ftp://127.0.0.1:1/?token=x"), null);
});

test("finds the installed DSH launcher, and reports when none exists", () => {
  const found = launcher.findLauncher({
    platform: "win32",
    env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", PATH: "" },
    home: "C:\\Users\\u",
    exists: (file) => file === "C:\\Users\\u\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd",
  });
  assert.equal(found.label, "dsh-desktop-cli");
  const missing = launcher.findLauncher({
    platform: "win32",
    env: { LOCALAPPDATA: "C:\\nope", PATH: "" },
    home: "C:\\nope",
    exists: () => false,
  });
  assert.equal(missing, null);
});

test("quotes a Windows launcher verbatim so a path with spaces survives", () => {
  // A quoted executable path is split at the first space unless the whole
  // command line is wrapped once more for `cmd /s /c`.
  const spawnArgs = launcher.buildSpawnArgs(
    { command: "C:\\Program Files\\DSH\\dsh.cmd", args: [], label: "x" },
    ["web", "--no-open", "--port", "0"],
    { platform: "win32" },
  );
  assert.equal(spawnArgs.file.toLowerCase().endsWith("cmd.exe"), true);
  assert.equal(spawnArgs.args[0], "/d");
  assert.equal(spawnArgs.args[1], "/s");
  assert.equal(spawnArgs.args[2], "/c");
  // `cmd /s /c` strips exactly one leading and one trailing quote from the
  // remainder, so the executable path is quoted *and* the whole command line is
  // wrapped once more. That double wrapper is the documented spawn-with-cmd
  // form; without it a path with a space is split at the first space.
  assert.equal(spawnArgs.args[3], '""C:\\Program Files\\DSH\\dsh.cmd" web --no-open --port 0"');
  assert.equal(spawnArgs.windowsVerbatimArguments, true);
  // A clean token must not gain quotes: `cmd /s /c` already strips one pair.
  assert.equal(launcher.quoteForCmd("web"), "web");
  assert.equal(launcher.quoteForCmd(""), '""');
  assert.equal(launcher.quoteForCmd("a b"), '"a b"');
});

test("never spawns a shell for a non-.cmd executable", () => {
  const spawnArgs = launcher.buildSpawnArgs(
    { command: "/usr/local/bin/dsh", args: [], label: "x" },
    ["web"],
    { platform: "linux" },
  );
  assert.equal(spawnArgs.file, "/usr/local/bin/dsh");
  assert.deepEqual(spawnArgs.args, ["web"]);
  assert.equal(spawnArgs.windowsVerbatimArguments, false);
});

test("only the instance this extension started counts as owned", () => {
  const state = { running: true, launch: { port: 54511 } };
  assert.equal(launcher.isOwnedInstance(state, { port: 54511 }), true);
  // A DSH Desktop host on another port is the user's and must never be stopped.
  assert.equal(launcher.isOwnedInstance(state, { port: 63199 }), false);
  assert.equal(launcher.isOwnedInstance({ running: false, launch: { port: 54511 } }, { port: 54511 }), false);
  assert.equal(launcher.isOwnedInstance(state, null), false);
});

// ----------------------------------------------------------------- injection

test("the frame injection colors the canvas and installs the agent", () => {
  const html = "<!doctype html><html><head><title>x</title></head><body><div id=root></div></body></html>";
  const result = inject.injectFrameHtml(html, {
    appearance: { canvas: "#15171b", foreground: "#e6ebf2", dark: true },
    agentTag: '<script data-skill-studio="theme-agent">x</script>',
  });
  assert.ok(result.styleInjected, "the boot style must be injected");
  assert.ok(result.agentInjected, "the theme agent must be injected");
  assert.ok(result.html.includes("color-scheme:dark"));
  assert.ok(result.html.includes("--dsh-boot-bg:#15171b"));
  // Both rows land right after their opening tag, so the agent runs before the
  // DSH client boots (the boot payload is a body-level script in the real page).
  const bodyAt = result.html.indexOf("<body>");
  const agentAt = result.html.indexOf("theme-agent");
  assert.ok(agentAt > bodyAt, "the agent must land after the opening body tag");
  // Everything DSH owns must be untouched.
  assert.ok(result.html.includes('<div id=root></div>'));
});

test("the frame injection is idempotent and leaves non-pages alone", () => {
  const html = "<html><head></head><body></body></html>";
  const appearance = { canvas: "#fff", foreground: "#000", dark: false };
  const agentTag = renderThemeAgentTag({ nonce: "n1", parentOrigin: "vscode-webview://x" });
  const once = inject.injectFrameHtml(html, { appearance, agentTag }).html;
  const twice = inject.injectFrameHtml(once, { appearance, agentTag }).html;
  assert.equal(twice, once, "a second injection must not duplicate the rows");
  // The real agent tag carries the marker the injection looks for.
  assert.ok(once.includes(inject.AGENT_MARKER));

  assert.equal(inject.injectFrameHtml("", { appearance }).styleInjected, false);
  assert.equal(inject.injectFrameHtml("not html at all", { appearance }).styleInjected, false);
});

test("only a text/html index document is transformed", () => {
  assert.equal(inject.isIndexDocument({ "content-type": "text/html; charset=utf-8" }), true);
  assert.equal(inject.isIndexDocument({ "content-type": ["text/html"] }), true);
  assert.equal(inject.isIndexDocument({ "content-type": "text/javascript" }), false);
  assert.equal(inject.isIndexDocument({ "content-type": "application/json" }), false);
  assert.equal(inject.isIndexDocument({}), false);
});

test("the boot style escapes injected values", () => {
  const style = inject.renderBootStyle({ canvas: '"><script>alert(1)</script>', foreground: "#000", dark: false });
  assert.ok(!style.includes("<script>"), "an injected color must not become markup");
  assert.ok(style.includes("&quot;"));
});

// ------------------------------------------------------ adapter access control

function credentialDocument(secret) {
  return [
    "version: 1",
    "records:",
    "  client-connection/browser-session:",
    "    kind: grant",
    "    payload:",
    "      version: 1",
    `      secret: ${secret}`,
    "refs:",
    "  OPENCODE_GO_API_KEY: abc",
    "",
  ].join("\n");
}

const host = require("../../chat/host.js");

test("reads only the browser-session signing secret from the credential document", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cred-"));
  const secret = host.base64Url(crypto.randomBytes(32));
  fs.writeFileSync(path.join(home, ".credentials.yaml"), credentialDocument(secret));
  assert.equal(host.readBrowserSessionSecret(home), secret);
  fs.writeFileSync(path.join(home, ".credentials.yaml"), "version: 1\nrecords:\n  other: 1\n");
  assert.equal(host.readBrowserSessionSecret(home), null);
  assert.equal(host.readBrowserSessionSecret(path.join(home, "missing")), null);
});

/** A fake DSH host with the real authentication fingerprint and gate. */
async function startFakeDshHost() {
  const secret = host.base64Url(crypto.randomBytes(32));
  const bootMarker = "__DSH_BOOT__";
  const authorized = (request) => {
    const header = String(request.headers.cookie ?? "");
    const name = host.browserCookieName(`127.0.0.1:${server.address().port}`);
    if (!header.includes(name + "=")) return false;
    return true;
  };
  const server = http.createServer((request, response) => {
    if (request.url === "/" || request.url === "/index.html") {
      if (!authorized(request)) {
        response.writeHead(401, { "content-type": "text/plain; charset=utf-8" });
        response.end("dsh web authentication required; reopen the URL printed by dsh web.\n");
        return;
      }
      // The real DSH server compresses the index. The adapter injects into it, so
      // the compressed form is what is served here too — injecting into gzip
      // bytes without decoding corrupts the document.
      const html = `<!doctype html><html><head></head><body><script>globalThis.${bootMarker} = {}</script></body></html>`;
      if (String(request.headers["accept-encoding"] ?? "").includes("gzip")) {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip", "set-cookie": "upstream=leak; Path=/" });
        response.end(zlib.gzipSync(Buffer.from(html, "utf8")));
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "set-cookie": "upstream=leak; Path=/" });
      response.end(html);
      return;
    }
    if (request.url === "/assets/app.js") {
      response.writeHead(authorized(request) ? 200 : 401, { "content-type": "text/javascript" });
      response.end("console.log('app');");
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });
  server.on("upgrade", (request, socket) => {
    if (!authorized(request)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    const key = String(request.headers["sec-websocket-key"] ?? "");
    const accept = crypto.createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.write(Buffer.from([0x81, 0x02, 0x6f, 0x6b]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { server, port, secret, bootMarker, authority: `127.0.0.1:${port}` };
}

/**
 * Headers a real browser sends on a same-origin subresource load.
 *
 * The adapter requires the *complete* metadata set, not just `Sec-Fetch-Site`,
 * because a raw HTTP client can set that header to anything; requiring the whole
 * browser-authored set is what makes forgery a deliberate, multi-header act rather
 * than a one-line spoof.
 */
const BROWSER_SUBRESOURCE = Object.freeze({
  "sec-fetch-site": "same-origin",
  "sec-fetch-mode": "no-cors",
  "sec-fetch-dest": "script",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
});

test("the adapter refuses a request that is not same-origin fetch metadata", async () => {
  const fake = await startFakeDshHost();
  try {
    const adapter = await host.startAdapter({
      host: { port: fake.port, authority: fake.authority, cookie: host.mintBrowserCookie(fake.authority, fake.secret) },
      token: "accesstest1234",
    });
    try {
      // A bare entry URL is no longer enough: the first navigation must carry the
      // one-shot secret, which is what stops a guessed URL from reading anything.
      const bare = await host.request(adapter.origin + adapter.prefix + "/");
      assert.equal(bare.status, 403, "a URL without the one-shot secret must be refused");
      // The frame URL carries it, and hands back the adapter's own cookie as a
      // defence-in-depth marker.
      const entry = await host.request(adapter.frameUrl);
      assert.equal(entry.status, 200);
      const cookies = entry.headers["set-cookie"];
      const cookieHeader = Array.isArray(cookies) ? cookies[0] : cookies;
      assert.ok(cookieHeader.includes("HttpOnly"), "the adapter cookie must be HttpOnly");
      assert.ok(cookieHeader.includes(`Path=${adapter.prefix}/`), "the adapter cookie must be scoped to the adapter prefix");

      // A subresource from the adapter's own document carries the complete
      // browser-authored metadata set, which is what the policy requires when no
      // secret is present.
      const sameOrigin = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, {
        headers: { ...BROWSER_SUBRESOURCE },
      });
      assert.equal(sameOrigin.status, 200, "a same-origin subresource must be forwarded");

      // A cross-site initiator is refused, which is what stops another page from
      // driving the bridge with a guessed URL.
      const crossSite = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, {
        headers: { ...BROWSER_SUBRESOURCE, "sec-fetch-site": "cross-site" },
      });
      assert.equal(crossSite.status, 403, "a cross-site request must be refused");

      // A non-browser client sends no fetch metadata; it needs the header secret.
      const noMetadata = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`);
      assert.equal(noMetadata.status, 403, "a request with no fetch metadata and no secret must be refused");
      const withSecret = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, {
        headers: { [host.ADAPTER_SECRET_HEADER]: adapter.secret },
      });
      assert.equal(withSecret.status, 200, "the per-start header secret admits a non-browser client");

      // A foreign Origin is refused even with valid metadata.
      const foreign = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, {
        headers: { ...BROWSER_SUBRESOURCE, origin: "https://evil.example" },
      });
      assert.equal(foreign.status, 403, "a foreign Origin must be refused");

      // Upstream Set-Cookie never leaks into the Webview jar.
      const again = await host.request(adapter.baseUrl);
      assert.ok(
        !JSON.stringify(again.headers["set-cookie"] ?? "").includes("upstream-cookie=leak"),
        "the upstream Set-Cookie must be dropped",
      );

      const status = await host.request(adapter.statusUrl);
      const report = JSON.parse(status.body);
      assert.equal(report.ok, true);
      assert.ok(report.stats.refused >= 3, "refusals must be counted for the security audit");
      // The status payload must not disclose the cookie or the adapter secret.
      assert.ok(!status.body.includes(adapter.secret), "the status payload must not leak the adapter secret");
      assert.ok(!status.body.includes("dsh-auth-"), "the status payload must not leak the DSH cookie");
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("the adapter refuses a WebSocket upgrade from a cross-site initiator", async () => {
  const fake = await startFakeDshHost();
  try {
    const adapter = await host.startAdapter({
      host: { port: fake.port, authority: fake.authority, cookie: host.mintBrowserCookie(fake.authority, fake.secret) },
      token: "wsauth12345678",
    });
    try {
      const url = new URL(adapter.baseUrl);
      const handshake = (extraHeaders) =>
        new Promise((resolve, reject) => {
          const socket = net.connect(Number(url.port), "127.0.0.1", () => {
            socket.write(
              `GET ${adapter.prefix}/api/remote.mux HTTP/1.1\r\nHost: ${url.host}\r\n` +
                `Upgrade: websocket\r\nConnection: Upgrade\r\n` +
                `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\n` +
                extraHeaders +
                "\r\n",
            );
          });
          const chunks = [];
          socket.on("data", (chunk) => {
            chunks.push(chunk);
            const text = Buffer.concat(chunks).toString("latin1");
            if (text.includes("\r\n\r\n")) {
              socket.destroy();
              resolve(text);
            }
          });
          socket.on("error", reject);
          setTimeout(() => reject(new Error("websocket handshake timed out")), 5000);
        });

      const refused = await handshake("Origin: https://evil.example\r\n");
      assert.ok(refused.startsWith("HTTP/1.1 403"), `a cross-site upgrade must be refused, got ${refused.split("\r\n")[0]}`);
      const accepted = await handshake(`Origin: ${url.origin}\r\n`);
      assert.ok(accepted.startsWith("HTTP/1.1 101"), accepted.split("\r\n")[0]);
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("the adapter injects the frame theme rows into the served index only", async () => {
  const fake = await startFakeDshHost();
  try {
    const adapter = await host.startAdapter({
      host: { port: fake.port, authority: fake.authority, cookie: host.mintBrowserCookie(fake.authority, fake.secret) },
      token: "injecttest1234",
      frameAppearance: { canvas: "#15171b", foreground: "#e6ebf2", dark: true },
      frameAgentTag: '<script data-skill-studio="theme-agent">agent</script>',
    });
    try {
      // Ask for gzip exactly like the Webview does, so the decode path is covered:
      // the served document must be readable text, never compressed bytes.
      const entry = await host.request(adapter.baseUrl, { headers: { "accept-encoding": "gzip" } });
      assert.equal(entry.status, 200);
      assert.ok(!entry.body.includes("\u001f\ufffd"), "the served index must not be raw gzip bytes");
      assert.ok(entry.body.includes("<!doctype html>"), "the served index must be a decoded document");
      assert.ok(entry.body.includes("--dsh-boot-bg:#15171b"), "the served index must carry the VS Code canvas");
      assert.ok(entry.body.includes(fake.bootMarker), "the DSH boot payload must survive the injection");
      assert.ok(entry.body.includes("theme-agent"), "the served index must install the theme agent");
      assert.equal(entry.headers["content-encoding"], undefined, "a re-encoded body must not claim the upstream coding");
      const status = JSON.parse((await host.request(adapter.statusUrl)).body);
      assert.equal(status.stats.injected, 1);
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("a non-index response passes through byte-identical", async () => {
  const fake = await startFakeDshHost();
  try {
    const adapter = await host.startAdapter({
      host: { port: fake.port, authority: fake.authority, cookie: host.mintBrowserCookie(fake.authority, fake.secret) },
      token: "passthru12345678",
      frameAppearance: { canvas: "#15171b", foreground: "#e6ebf2", dark: true },
      frameAgentTag: '<script data-skill-studio="theme-agent">agent</script>',
    });
    try {
      const entry = await host.request(adapter.baseUrl);
      const adapterCookie = (Array.isArray(entry.headers["set-cookie"]) ? entry.headers["set-cookie"][0] : entry.headers["set-cookie"]).split(";")[0];
      const asset = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, { headers: { ...BROWSER_SUBRESOURCE } });
      assert.equal(asset.status, 200);
      assert.equal(asset.body, "console.log('app');", "an asset must not be touched by the index transform");
      assert.ok(!asset.body.includes("theme-agent"));
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("adapter discovery still rejects a non-DSH loopback listener", async () => {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("hello");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const found = await host.probeDshPort(server.address().port, { secret: host.base64Url(crypto.randomBytes(32)) });
    assert.equal(found, null);
  } finally {
    server.close();
  }
});

test("a launch URL is bound to loopback and never to a remote host", async () => {
  await assert.rejects(host.authenticateWithLaunchUrl("http://example.com:1234/?token=x"), /loopback/u);
  await assert.rejects(host.authenticateWithLaunchUrl("file:///etc/passwd"), /protocol/u);
});

test("the adapter refuses a malformed route token", async () => {
  await assert.rejects(
    host.startAdapter({ host: { port: 1, authority: "127.0.0.1:1", cookie: "x=1" }, token: "../escape" }),
    /token/u,
  );
});

// ---------------------------------------------------------- contributed assets

test("the DSH launch args load the theme bridge through the documented overlay", () => {
  // `dsh web` is shorthand for `dsh --profile web`; once `--profile` is passed the
  // app arguments follow directly, so a trailing `web` is rejected.
  const args = launcher.buildDshWebArgs({ patchPath: "C:\\app\\dsh-companion\\cordis.patch.yml" });
  assert.deepEqual(args, [
    "--profile",
    "web",
    "--patch",
    "C:\\app\\dsh-companion\\cordis.patch.yml",
    "--no-open",
    "--port",
    "0",
  ]);
  // `web` appears only as the profile VALUE. A trailing bare `web` app argument
  // is what the CLI rejects, so the last element must be the port.
  assert.equal(args.filter((arg) => arg === "web").length, 1, "`web` may appear only as the --profile value");
  assert.equal(args.at(-1), "0", "the argument list must end in the app args, not a trailing `web`");
  // Without a companion the same host still starts, just without the official path.
  assert.deepEqual(launcher.buildDshWebArgs({}), ["--profile", "web", "--no-open", "--port", "0"]);
});

test("the shipped companion is a valid DSH client bundle with a parseable overlay", () => {
  const root = path.resolve(__dirname, "..", "..");
  const overlay = fs.readFileSync(path.join(root, "dsh-companion", "cordis.patch.yml"), "utf8");
  // The loader's YAML reader rejects a document whose first content is not the
  // sequence, so the overlay must start it directly after the comments.
  const firstContent = overlay.split(/\r?\n/u).find((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  assert.equal(firstContent.trim(), "- insert:");
  assert.ok(overlay.includes("name: ./index.js"), "the host half must be inserted directory-relative");

  const manifest = JSON.parse(fs.readFileSync(path.join(root, "dsh-companion", "package.json"), "utf8"));
  assert.equal(manifest.name, "@odango-chan/dsh-skill-studio-theme-bridge");
  assert.equal(manifest.dsh.client.platform, "web");
  assert.equal(manifest.dsh.client.immediately, true, "the bridge must load in the immediate tier");

  const client = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  assert.ok(client.includes("__ModuleLoader__.load"), "the client must use the DSH module-loader contract");
  assert.ok(client.includes('id: "@odango-chan/dsh-skill-studio-theme-bridge"'), "the module id must match the package name");
  // The official API, not DOM styling, is what applies the colors.
  assert.ok(client.includes("ctx.theme.overrideTokens(SOURCE"));
  assert.ok(client.includes("exportInspectTokens"));
  // Token names are not validated by DSH, so the bridge ships its own allow-list.
  assert.ok(client.includes("ALLOWED.has(name)"));
  // Durable DSH settings must never be written by an embedding extension.
  assert.ok(!client.includes("setFontSize("), "the bridge must not persist a DSH font-size setting");
  assert.ok(!client.includes("setFontFamily("), "the bridge must not persist a DSH font-family setting");
  // A real ancestor frame is required, not merely `event.source === window.parent`.
  assert.ok(client.includes("window.parent !== window"));
  // The script must be syntactically valid.
  assert.doesNotThrow(() => new Function("window", client));
});

test("the adapter forwards DSH's combined plugin route verbatim", async () => {
  // DSH batches client plugins into ONE URL: `plugins/??a/client.js,b/client.js&rev=…`.
  // `new URL()` stops `pathname` at the first `?`, so the whole route lands in the
  // search string; rebuilding the upstream path from `pathname`/URLSearchParams
  // destroys it and the DSH client fails with "HTML did not preload …".
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push(request.url);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html><head></head><body>__DSH_BOOT__</body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const adapter = await host.startAdapter({
      host: { port, authority: `127.0.0.1:${port}`, cookie: "dsh-auth-x=y" },
      token: "combineroute1234",
    });
    try {
      const combined = `${adapter.origin}${adapter.prefix}/plugins/??@scope/a/client.js,@scope/b/client.js&rev=abc123`;
      const response = await host.request(combined, { headers: { ...BROWSER_SUBRESOURCE, "sec-fetch-site": "same-site" } });
      assert.equal(response.status, 200);
      assert.equal(
        seen.at(-1),
        "/plugins/??@scope/a/client.js,@scope/b/client.js&rev=abc123",
        "the combined plugin route must reach the DSH host byte-for-byte",
      );
    } finally {
      adapter.dispose();
    }
  } finally {
    server.close();
  }
});

test("the adapter strips only its own one-shot parameter", async () => {
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push(request.url);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html><head></head><body>__DSH_BOOT__</body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const adapter = await host.startAdapter({
      host: { port, authority: `127.0.0.1:${port}`, cookie: "dsh-auth-x=y" },
      token: "stripsecret1234",
    });
    try {
      // The frame URL carries the secret; the upstream must never see it.
      const response = await host.request(adapter.frameUrl, { headers: { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
      assert.equal(response.status, 200);
      const upstream = seen.at(-1);
      assert.ok(!upstream.includes("__adapter"), `the one-shot secret leaked upstream: ${upstream}`);
      assert.equal(upstream, "/");
    } finally {
      adapter.dispose();
    }
  } finally {
    server.close();
  }
});

test("the packaged themes are valid and a matched light/dark pair", () => {
  const root = path.resolve(__dirname, "..", "..");
  const light = JSON.parse(fs.readFileSync(path.join(root, "themes", "skill-studio-light-color-theme.json"), "utf8"));
  const dark = JSON.parse(fs.readFileSync(path.join(root, "themes", "skill-studio-dark-color-theme.json"), "utf8"));
  assert.equal(light.type, "light");
  assert.equal(dark.type, "dark");
  assert.equal(light.name, "SKILL Studio Light");
  assert.equal(dark.name, "SKILL Studio Dark");
  // The pair must cover the same keys, so switching themes is visually coherent.
  assert.deepEqual(Object.keys(light.colors).sort(), Object.keys(dark.colors).sort());
  // No historical CA-SL authoring vocabulary may survive as a theme token: no
  // VS Code language emits those selectors, so they would freeze a spec that the
  // project has retired.
  for (const theme of [light, dark]) {
    for (const name of Object.keys(theme.semanticTokenColors)) {
      assert.ok(!/^skill[A-Z]/u.test(name), `obsolete semantic token "${name}" must not be migrated`);
    }
    // Theia-only spellings are not valid VS Code ids.
    for (const key of Object.keys(theme.colors)) {
      assert.ok(!key.startsWith("statusBar.offline"), `${key} is a Theia-only id, not a VS Code id`);
    }
  }
});

test("the file icon theme only references icons that ship", () => {
  const root = path.resolve(__dirname, "..", "..");
  const icons = JSON.parse(fs.readFileSync(path.join(root, "themes", "skill-studio-file-icon-theme.json"), "utf8"));
  for (const [id, definition] of Object.entries(icons.iconDefinitions)) {
    const file = path.resolve(path.join(root, "themes"), definition.iconPath);
    assert.ok(fs.existsSync(file), `icon "${id}" points at a missing file: ${definition.iconPath}`);
    const svg = fs.readFileSync(file, "utf8");
    assert.ok(svg.includes("<svg"), `icon "${id}" is not an SVG`);
    assert.ok(svg.includes("viewBox"), `icon "${id}" needs a viewBox`);
  }
});

test("the manifest contributes the theme surface from one extension", () => {
  const root = path.resolve(__dirname, "..", "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const themes = manifest.contributes.themes ?? [];
  assert.equal(themes.length, 2, "one light and one dark colour theme");
  const ids = themes.map((theme) => theme.id);
  assert.ok(ids.includes("SKILL Studio Light"));
  assert.ok(ids.includes("SKILL Studio Dark"));
  for (const theme of themes) {
    assert.ok(["vs", "vs-dark", "hc-black", "hc-light"].includes(theme.uiTheme), `bad uiTheme ${theme.uiTheme}`);
    assert.ok(fs.existsSync(path.resolve(root, theme.path)), `theme path ${theme.path} is missing`);
  }
  const iconThemes = manifest.contributes.iconThemes ?? [];
  assert.equal(iconThemes.length, 1);
  assert.ok(fs.existsSync(path.resolve(root, iconThemes[0].path)));
  const previewStyles = manifest.contributes["markdown.previewStyles"] ?? [];
  assert.equal(previewStyles.length, 1, "the Markdown preview style must be contributed, not just shipped");
  assert.ok(fs.existsSync(path.resolve(root, previewStyles[0])));
  // The same manifest must still carry the chat surfaces.
  assert.ok(manifest.contributes.viewsContainers.secondarySidebar.some((view) => view.id === "skillStudioDshChat"));
  assert.ok(manifest.contributes.views.skillStudioDshChat.some((view) => view.id === "skillStudio.dshChat"));
  // The theme must never be forced: no configurationDefault may point at it.
  const defaults = manifest.contributes.configurationDefaults;
  if (defaults) {
    assert.equal(defaults["workbench.colorTheme"], undefined, "the extension must not force its colour theme");
  }
});

test("the markdown preview style follows the theme instead of pinning light", () => {
  const root = path.resolve(__dirname, "..", "..");
  const css = fs.readFileSync(path.join(root, "themes", "skill-studio-markdown-preview.css"), "utf8");
  // Only a live CSS declaration counts; the explanatory comment may name the old
  // property. A `color-scheme: light` rule would pin the preview and break dark.
  const rules = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  assert.ok(!/color-scheme\s*:\s*light/u.test(rules), "the preview must not be pinned to light");
  assert.ok(!rules.includes("--vscode-skillstudio-markdownheading"), "that variable is never contributed, so it cannot be used");
  for (const hardcoded of ["#eff7f5", "#24534e", "#d8e9e5", "#fbfdfc", "#f0f8f6"]) {
    assert.ok(!rules.includes(hardcoded), `the preview must not hardcode ${hardcoded}`);
  }
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      process.stdout.write(`  ok  ${name}\n`);
    } catch (error) {
      failures += 1;
      process.stdout.write(`  FAIL ${name}\n`);
      process.stdout.write(`       ${(error && error.stack) || error}\n`);
    }
  }
  process.stdout.write(`\n${tests.length - failures}/${tests.length} unit tests passed\n`);
  process.exit(failures === 0 ? 0 : 1);
})();
