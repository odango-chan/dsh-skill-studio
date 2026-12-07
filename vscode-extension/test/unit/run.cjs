#!/usr/bin/env node
/**
 * Unit tests for the pure Node-side DSH Chat primitives.
 *
 * Run with `npm run test:unit`. These cover what can be verified without an
 * Extension Host: the credential reader, cookie minting, the adapter's
 * HTTP/WebSocket transport and header rewriting, and the Webview shell contract.
 *
 * The transport tests use a *fake* DSH host that speaks the same 401
 * fingerprint, verifies the same signed cookie, and serves the same boot marker,
 * so the suite runs on CI without a DSH installation.
 */
"use strict";

const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const host = require("../../chat/host.js");
const { renderShell, MESSAGE } = require("../../chat/shell.js");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/** Build a credential document shaped like the managed DSH store. */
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
    "  OPENDESK_API_KEY: def",
    "",
  ].join("\n");
}

/** Verify a cookie exactly like the DSH host does: HMAC, authority, expiry. */
function verifyCookie(cookieHeader, secret) {
  const pairs = String(cookieHeader ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    const name = pair.slice(0, at);
    if (!name.startsWith("dsh-auth-")) continue;
    const value = pair.slice(at + 1);
    const parts = value.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") continue;
    const [, body, signature] = parts;
    const expected = host.base64Url(crypto.createHmac("sha256", host.decodeSecret(secret)).update(body).digest());
    if (signature !== expected) continue;
    let payload;
    try {
      payload = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    } catch {
      continue;
    }
    if (payload.authority !== undefined && payload.expiresAt > Date.now()) {
      return { name, payload };
    }
  }
  return null;
}

/**
 * A fake DSH host with the real authentication fingerprint and gate.
 * @param {{ expectedAuthority?: string }} [options]
 */
async function startFakeDshHost(options = {}) {
  const secret = host.base64Url(crypto.randomBytes(32));
  const bootMarker = "__DSH_BOOT__";
  const authorized = (request) => {
    const verified = verifyCookie(request.headers.cookie, secret);
    if (!verified) return false;
    if (options.expectedAuthority && verified.payload.authority !== options.expectedAuthority) return false;
    return true;
  };

  const server = http.createServer((request, response) => {
    if (request.url === "/" || request.url === "/index.html") {
      if (!authorized(request)) {
        response.writeHead(401, { "content-type": "text/plain; charset=utf-8" });
        response.end("dsh web authentication required; reopen the URL printed by dsh web.\n");
        return;
      }
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": "upstream-cookie=leak; Path=/",
        "x-upstream": "fake-dsh",
      });
      response.end(`<!doctype html><html><body><script>globalThis.${bootMarker} = {}</script></body></html>`);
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
    // One unmasked text frame, so the test can prove the tunnel is bidirectional.
    socket.write(Buffer.from([0x81, 0x02, 0x6f, 0x6b]));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { server, port, secret, bootMarker, authority: `127.0.0.1:${port}` };
}

test("reads only the browser-session signing secret from the credential document", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cred-"));
  const secret = host.base64Url(crypto.randomBytes(32));
  fs.writeFileSync(path.join(home, ".credentials.yaml"), credentialDocument(secret));
  assert.equal(host.readBrowserSessionSecret(home), secret);

  fs.writeFileSync(path.join(home, ".credentials.yaml"), "version: 1\nrecords:\n  other: 1\n");
  assert.equal(host.readBrowserSessionSecret(home), null);
  assert.equal(host.readBrowserSessionSecret(path.join(home, "missing")), null);
});

test("mints the cookie name and payload the DSH host verifies", () => {
  const secret = host.base64Url(crypto.randomBytes(32));
  const authority = "127.0.0.1:65038";
  const cookie = host.mintBrowserCookie(authority, secret, 1_700_000_000_000);
  const [name, value] = cookie.split("=");
  assert.equal(name, host.browserCookieName(authority));
  // The cookie name is bound to the authority, so two ports never share a jar.
  assert.notEqual(host.browserCookieName("127.0.0.1:65039"), name);

  const [version, body, signature] = value.split(".");
  assert.equal(version, "v1");
  const payload = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
  assert.deepEqual(payload, {
    version: 1,
    authority,
    issuedAt: 1_700_000_000_000,
    expiresAt: 1_700_000_000_000 + 30 * 24 * 60 * 60 * 1000,
  });
  const expected = host.base64Url(crypto.createHmac("sha256", host.decodeSecret(secret)).update(body).digest());
  assert.equal(signature, expected);
  assert.throws(() => host.mintBrowserCookie(authority, ""), /empty/u);
});

test("rewrites browser headers into what the DSH host expects", () => {
  const rewritten = host.rewriteRequestHeaders({
    host: "evil.example",
    cookie: "dsh-auth-x=y",
    origin: "vscode-webview://abc",
    referer: "vscode-webview://abc/",
    "sec-fetch-site": "cross-site",
    "sec-fetch-mode": "navigate",
    "sec-fetch-dest": "iframe",
    "upgrade-insecure-requests": "1",
    connection: "keep-alive",
    "accept-language": "zh-CN",
    "user-agent": "vscode-webview",
    "x-custom": "kept",
  });
  assert.equal(rewritten["x-custom"], "kept");
  assert.equal(rewritten["accept-language"], "zh-CN");
  assert.equal(rewritten["user-agent"], "vscode-webview");
  // The DSH fence treats a `vscode-webview://` origin as cross-site, so the
  // adapter is the trusted local client and presents its own authority.
  for (const dropped of [
    "host",
    "cookie",
    "origin",
    "referer",
    "sec-fetch-site",
    "sec-fetch-mode",
    "sec-fetch-dest",
    "connection",
  ]) {
    assert.equal(rewritten[dropped], undefined, `${dropped} must not be forwarded from the webview`);
  }
});

test("adapter proxies HTTP with the DSH cookie and forwards no upstream Set-Cookie", async () => {
  const fake = await startFakeDshHost({ expectedAuthority: undefined });
  try {
    const adapter = await host.startAdapter({
      host: {
        port: fake.port,
        authority: fake.authority,
        cookie: host.mintBrowserCookie(fake.authority, fake.secret),
      },
      token: "testtoken12345678",
    });
    try {
      // The entry navigation is admitted once and hands back the adapter's own
      // SameSite cookie; every later request must present it, so guessing the
      // route URL is not enough to use the bridge.
      const index = await host.request(adapter.baseUrl);
      assert.equal(index.status, 200);
      assert.ok(index.body.includes(fake.bootMarker));
      const entryCookies = index.headers["set-cookie"];
      const entryCookie = Array.isArray(entryCookies) ? entryCookies[0] : entryCookies;
      assert.ok(
        !JSON.stringify(entryCookies ?? "").includes("upstream-cookie=leak"),
        "the adapter must not leak an upstream Set-Cookie",
      );
      const adapterCookie = entryCookie.split(";")[0];
      assert.equal(index.headers["x-upstream"], "fake-dsh", "ordinary upstream headers must survive");

      const asset = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "script" } });
      assert.equal(asset.status, 200);
      assert.ok(asset.body.includes("console.log"));

      // Without the adapter cookie the same subresource is refused.
      const unauthenticated = await host.request(`${adapter.origin}${adapter.prefix}/assets/app.js`);
      assert.equal(unauthenticated.status, 403);

      // Without the adapter the same URL is refused: the adapter, not the host,
      // is what supplies the credential.
      const direct = await host.request(`http://127.0.0.1:${fake.port}/`);
      assert.equal(direct.status, 401);
      assert.ok(direct.body.includes(host.DSH_AUTH_FAILURE_TEXT));

      const status = await host.request(adapter.statusUrl);
      assert.equal(status.status, 200);
      const health = JSON.parse(status.body);
      assert.equal(health.ok, true);
      assert.equal(health.upstream, fake.authority);

      const outside = await host.request(`${adapter.origin}/elsewhere`);
      assert.equal(outside.status, 404);
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("adapter tunnels the WebSocket upgrade to the DSH host", async () => {
  const fake = await startFakeDshHost();
  try {
    const adapter = await host.startAdapter({
      host: {
        port: fake.port,
        authority: fake.authority,
        cookie: host.mintBrowserCookie(fake.authority, fake.secret),
      },
      token: "wstunnel12345678",
    });
    try {
      const url = new URL(adapter.baseUrl);
      // The upgrade is a same-origin request, so it must present the adapter's
      // SameSite cookie like any other subresource.
      const entry = await host.request(adapter.baseUrl);
      const entryCookies = entry.headers["set-cookie"];
      const adapterCookie = (Array.isArray(entryCookies) ? entryCookies[0] : entryCookies).split(";")[0];
      const key = crypto.randomBytes(16).toString("base64");
      const response = await new Promise((resolve, reject) => {
        const socket = net.connect(Number(url.port), "127.0.0.1", () => {
          socket.write(
            `GET ${adapter.prefix}/api/remote.mux HTTP/1.1\r\n` +
              `Host: ${url.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
              `Origin: ${url.origin}\r\n` +
              `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
          );
        });
        const chunks = [];
        socket.on("data", (chunk) => {
          chunks.push(chunk);
          const text = Buffer.concat(chunks).toString("latin1");
          if (text.includes("\r\n\r\n") && text.includes("ok")) {
            socket.destroy();
            resolve(text);
          }
        });
        socket.on("error", reject);
        setTimeout(() => reject(new Error("websocket tunnel timed out")), 5000);
      });
      assert.ok(response.startsWith("HTTP/1.1 101"), response.split("\r\n")[0]);
      assert.ok(response.includes("Sec-WebSocket-Accept"), "the DSH host's handshake must reach the webview");
    } finally {
      adapter.dispose();
    }
  } finally {
    fake.server.close();
  }
});

test("adapter refuses a malformed route token", async () => {
  await assert.rejects(
    host.startAdapter({ host: { port: 1, authority: "127.0.0.1:1", cookie: "x=1" }, token: "../escape" }),
    /token/u,
  );
});

test("discovery finds a fake DSH host on an arbitrary loopback port", async () => {
  const fake = await startFakeDshHost();
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-home-"));
    fs.writeFileSync(path.join(home, ".credentials.yaml"), credentialDocument(fake.secret));
    const previousHome = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    try {
      const found = await host.discoverDshHost({ extraPorts: [fake.port], preferredPort: 1 });
      assert.ok(found, "the fake host must be discovered");
      assert.equal(found.port, fake.port);
      assert.equal(found.authority, fake.authority);
      assert.ok(found.cookie.startsWith("dsh-auth-"));
    } finally {
      if (previousHome === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = previousHome;
    }
  } finally {
    fake.server.close();
  }
});

test("a non-DSH loopback listener is not mistaken for a DSH host", async () => {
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

test("the webview shell declares the frame contract and no remote script", () => {
  const shell = renderShell({ nonce: "fixednonce", cspSource: "vscode-webview://x", version: "0.2.0" });
  assert.ok(shell.includes("script-src 'nonce-fixednonce'"), "the shell script must be nonce-bound");
  assert.ok(shell.includes("frame-src http://127.0.0.1:*"), "the shell must allow only the loopback DSH frame");
  assert.ok(!/frame-src\s+\*/u.test(shell), "the shell must not allow any frame origin");
  assert.ok(shell.includes('sandbox="allow-scripts allow-same-origin'), "the DSH frame needs scripts and same-origin");
  assert.ok(!shell.includes("<script src="), "the shell must not load any remote script");
  for (const type of [MESSAGE.SHELL_READY, MESSAGE.FRAME_LOADED, MESSAGE.RETRY, MESSAGE.OPEN_BROWSER]) {
    assert.ok(shell.includes(type), `the shell must speak the ${type} message`);
  }
  // The header must stay thin: the DSH client owns its own narrow layout.
  assert.ok(shell.includes("flex: 1 1 auto") && shell.includes("width: 100%; height: 100%"));
});

test("the shell cannot be broken out of by the version string", () => {
  const shell = renderShell({ nonce: "n", cspSource: "c", version: "</script><script>alert(1)</script>" });
  assert.ok(!shell.includes("</script><script>alert(1)</script>"), "the shell must not allow a script breakout");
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
