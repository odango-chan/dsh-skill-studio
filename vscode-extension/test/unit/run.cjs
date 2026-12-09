#!/usr/bin/env node
/**
 * Unit tests for the Node-side DSH transport primitives.
 *
 * These cover what can be verified without an Extension Host or a DSH install: the
 * launch-URL handshake, the header rewrite, the loopback adapter's HTTP and
 * WebSocket transport, and the adapter's access boundary. A *fake* DSH host
 * serves the same boot marker and mints the same kind of signed cookie the real
 * one does.
 */
"use strict";

const assert = require("node:assert");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const host = require("../../chat/host.js");
const { renderShell, MESSAGE } = require("../../chat/shell.js");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/** Cookie value the fake host accepts, and the cookie it returns for a token. */
const SESSION_COOKIE = "dsh-auth-test=v1.payload.signature";

/**
 * A fake DSH Web host with the real local-client handshake shape:
 *  - `GET /?token=…` answers 303 with a browser-session cookie;
 *  - `GET /` without the cookie answers 401 with the real failure sentence;
 *  - `GET /` with the cookie serves the boot marker;
 *  - everything else echoes the request so the adapter's forwarding is visible;
 *  - WebSocket upgrades are accepted and echoed.
 *
 * @param {{ token?: string }} [options]
 */
async function fakeDshHost(options = {}) {
  const token = options.token ?? "launch-token-123";
  const seen = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://fake");
    seen.push({ method: request.method, url: request.url, headers: request.headers });
    if (url.pathname === "/" && url.searchParams.get("token") === token) {
      response.writeHead(303, { location: "./", "set-cookie": SESSION_COOKIE });
      response.end();
      return;
    }
    if (url.pathname === "/" && request.headers.cookie !== SESSION_COOKIE) {
      response.writeHead(401, { "content-type": "text/plain" });
      response.end(host.DSH_AUTH_FAILURE_TEXT);
      return;
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        '<!doctype html><html><head><script>window.__DSH_BOOT__={"entries":[]}</script></head>' +
          '<body><div id="root">real dsh ui</div></body></html>',
      );
      return;
    }
    if (url.pathname === "/index.html") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><html><body><script>window.__DSH_BOOT__={}</script></body></html>");
      return;
    }
    // Echo the request back so tests can assert exactly what reached the host.
    response.writeHead(200, { "content-type": "application/json", "set-cookie": "upstream=1" });
    response.end(JSON.stringify({ url: request.url, headers: request.headers, method: request.method }));
  });
  server.on("upgrade", (request, socket) => {
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Accept: fake\r\n\r\n",
    );
    socket.write("hello-from-dsh");
    socket.on("error", () => {});
    socket.on("data", (chunk) => socket.write(`echo:${chunk.toString()}`));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    port,
    authority: `127.0.0.1:${port}`,
    launchUrl: `http://127.0.0.1:${port}/?token=${token}`,
    seen,
    close: () =>
      new Promise((resolve) => {
        // Keep-alive sockets and the WebSocket tunnel would otherwise hold the
        // server open forever.
        try {
          server.closeAllConnections?.();
        } catch {
          // older Node: close() below still resolves once clients disconnect
        }
        server.close(resolve);
        setTimeout(resolve, 1000);
      }),
  };
}

/** One HTTP request helper. */
function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const client = http.request(
      url,
      { method: options.method ?? "GET", headers: options.headers ?? {}, agent: false },
      (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () =>
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString("utf8") }),
      );
    });
    client.on("error", reject);
    client.end(options.body);
  });
}

// ------------------------------------------------------- launch handshake

test("the launch URL is redeemed for the session cookie it mints", async () => {
  const fake = await fakeDshHost();
  try {
    const result = await host.authenticateWithLaunchUrl(fake.launchUrl);
    assert.equal(result.port, fake.port);
    assert.equal(result.authority, fake.authority);
    assert.equal(result.cookie, SESSION_COOKIE);
    assert.equal(result.source, "launch-token");
  } finally {
    await fake.close();
  }
});

test("a launch URL is bound to loopback and never to a remote host", async () => {
  await assert.rejects(() => host.authenticateWithLaunchUrl("http://example.com/?token=x"), /loopback/u);
  await assert.rejects(() => host.authenticateWithLaunchUrl("file:///tmp/x"), /protocol/u);
});

test("a host that mints no cookie is refused instead of guessed at", async () => {
  const fake = await fakeDshHost({ token: "expected" });
  try {
    // Wrong token: the fake answers 200 (its fallback) without a cookie.
    await assert.rejects(() => host.authenticateWithLaunchUrl(`http://127.0.0.1:${fake.port}/?token=wrong`), /cookie/u);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------- adapter proxy

test("the adapter forwards the session cookie and never leaks upstream Set-Cookie", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const entry = await request(`${adapter.origin}${adapter.prefix}/?${host.ADAPTER_SECRET_PARAM}=${adapter.secret}`);
    assert.equal(entry.status, 200);
    assert.ok(entry.body.includes("__DSH_BOOT__"));
    assert.equal(entry.headers["set-cookie"], undefined, "the adapter must not forward an upstream Set-Cookie");
    // The document is proxied byte-for-byte: no injection, no rewrite.
    assert.ok(!entry.body.includes("data-skill-studio"), "the adapter must not inject into the DSH document");

    const api = await request(`${adapter.origin}${adapter.prefix}/api/echo`, {
      headers: { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" },
    });
    assert.equal(api.status, 200);
    const echoed = JSON.parse(api.body);
    assert.equal(echoed.headers.cookie, SESSION_COOKIE, "the real DSH cookie must reach the host");
    assert.equal(echoed.headers.host, fake.authority);
    assert.equal(echoed.url, "/api/echo", "the adapter's own one-shot parameter is stripped");
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("the adapter forwards DSH's combined plugin route verbatim", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const route = "/plugins/??a/client.js,b/client.js&rev=1";
    const response = await request(`${adapter.origin}${adapter.prefix}${route}`, {
      headers: { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "script" },
    });
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(response.body).url, route);
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("the adapter tunnels a WebSocket upgrade to the DSH host", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const socket = net.connect(adapter.port, "127.0.0.1");
    const received = [];
    await new Promise((resolve, reject) => {
      socket.on("connect", () => {
        socket.write(
          `GET ${adapter.prefix}/api/ws HTTP/1.1\r\nHost: 127.0.0.1:${adapter.port}\r\n` +
            "Upgrade: websocket\r\nConnection: Upgrade\r\nOrigin: " + adapter.origin + "\r\n" +
            `Sec-WebSocket-Protocol: ${host.ADAPTER_SECRET_PROTOCOL_PREFIX}${adapter.secret}\r\n\r\n`,
        );
      });
      socket.on("data", (chunk) => {
        received.push(chunk.toString());
        if (received.join("").includes("hello-from-dsh")) resolve();
      });
      socket.on("error", reject);
      setTimeout(() => reject(new Error("no websocket tunnel data")), 5000);
    });
    assert.ok(received.join("").includes("101 Switching Protocols"));
    socket.destroy();
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("adapter refuses a malformed route token", async () => {
  await assert.rejects(() => host.startAdapter({ host: { port: 1, authority: "127.0.0.1:1", cookie: "x" }, token: "UPPER" }), /token/u);
});

test("the adapter retries a remembered port before falling back, so the DSH origin stays stable", async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const preferredPort = blocker.address().port;
  const fake = await fakeDshHost();
  try {
    const authenticated = await host.authenticateWithLaunchUrl(fake.launchUrl);
    const fallback = await host.startAdapter({
      host: authenticated,
      token: "abcdefgh1234",
      preferredPort,
      preferredPortGraceMs: 300,
    });
    try {
      assert.notEqual(fallback.port, preferredPort, "a port held by the old host must fall back after the grace period");
    } finally {
      fallback.dispose();
    }
  } finally {
    await fake.close();
    await new Promise((resolve) => blocker.close(resolve));
  }

  const fake2 = await fakeDshHost();
  try {
    const authenticated = await host.authenticateWithLaunchUrl(fake2.launchUrl);
    const stable = await host.startAdapter({
      host: authenticated,
      token: "abcdefgh1234",
      preferredPort,
      preferredPortGraceMs: 5000,
    });
    try {
      assert.equal(stable.port, preferredPort, "the remembered port must be reused once it is free");
    } finally {
      stable.dispose();
    }
  } finally {
    await fake2.close();
  }
});

// ------------------------------------------------------- access boundary

test("a non-browser client without the per-start secret is refused", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const response = await request(`${adapter.origin}${adapter.prefix}/api/private`);
    assert.equal(response.status, 403);
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("a forged fetch-metadata header is not enough without the secret", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const response = await request(`${adapter.origin}${adapter.prefix}/api/private`, {
      headers: { "sec-fetch-site": "same-origin" },
    });
    assert.equal(response.status, 403);
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("a cross-site fetch is refused and no CORS is granted", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const crossSite = await request(`${adapter.origin}${adapter.prefix}/api/private`, {
      headers: {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
      },
    });
    assert.equal(crossSite.status, 403);
    const foreign = await request(`${adapter.origin}${adapter.prefix}/api/private`, {
      headers: {
        origin: "https://evil.example",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
        "x-skill-studio-adapter": adapter.secret,
      },
    });
    assert.equal(foreign.status, 403, "a foreign Origin must be refused even with the secret");
    assert.equal(foreign.headers["access-control-allow-origin"], undefined);
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("the entry document needs the one-shot token; the status endpoint leaks nothing", async () => {
  const fake = await fakeDshHost();
  const adapter = await host.startAdapter({ host: await host.authenticateWithLaunchUrl(fake.launchUrl), token: "abcdefgh1234" });
  try {
    const refused = await request(`${adapter.origin}${adapter.prefix}/`);
    assert.equal(refused.status, 403);
    const status = await request(`${adapter.origin}${adapter.prefix}/__status`);
    assert.equal(status.status, 200);
    const report = JSON.parse(status.body);
    assert.equal(report.upstream, fake.authority);
    assert.equal(report.source, "launch-token");
    assert.ok(!status.body.includes(SESSION_COOKIE), "the status payload must not contain a cookie");
    assert.ok(!status.body.includes(adapter.secret), "the status payload must not contain the adapter secret");
    assert.ok(!status.body.includes("token="), "the status payload must not contain a launch URL");
  } finally {
    adapter.dispose();
    await fake.close();
  }
});

test("the shell declares the frame contract and no remote script", () => {
  const html = renderShell({
    nonce: "abc123",
    cspSource: "vscode-webview://frame",
    version: "0.3.0",
    themeConfig: {
      schemaVersion: "1.0",
      source: "vscode",
      nonce: "abc123",
      followFontSize: true,
      tokenMap: [],
      probedIds: [],
      extraTokens: {},
      editorFamily: "Consolas",
      editorSizePx: 14,
      editorWeight: "",
      editorLineHeight: 0,
    },
  });
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("frame-src http://127.0.0.1:*"));
  assert.ok(!/script-src[^;]*https:/u.test(html), "no remote script may be allowed");
  assert.ok(html.includes("nonce-abc123"));
  assert.ok(html.includes(MESSAGE.THEME_BRIDGE_READY));
  // The shell is the content area only: the overlay Retry is the sole action that
  // still posts to the host, and the removed header buttons must not linger.
  assert.ok(html.includes(`type: "${MESSAGE.RETRY}"`), "the overlay retry must post the retry message");
  assert.ok(!html.includes("open-browser"), "the open-in-browser sender must be gone");
  assert.ok(!/<header[\s>]/u.test(html), "the shell must not render a header");
});

test("the shell cannot be broken out of by the version string", () => {
  const html = renderShell({
    nonce: "abc123",
    cspSource: "vscode-webview://frame",
    version: '</script><script>alert(1)</script>',
    themeConfig: {
      schemaVersion: "1.0",
      source: "vscode",
      nonce: "abc",
      followFontSize: true,
      tokenMap: [],
      probedIds: [],
      extraTokens: {},
      editorFamily: "",
      editorSizePx: 14,
      editorWeight: "",
      editorLineHeight: 0,
    },
  });
  const injected = "</script><script>alert(1)</script>";
  assert.ok(!html.includes(injected), "the version must not break out of the template");
  assert.ok(html.includes("\\u003c/script"));
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      // A hung socket must fail the suite instead of hanging CI.
      await Promise.race([
        fn(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("test timed out after 20 s")), 20000)),
      ]);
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
