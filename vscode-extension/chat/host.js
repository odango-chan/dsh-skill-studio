"use strict";

/**
 * DSH Chat transport primitives (Node extension host only).
 *
 * The DSH Web UI is a browser application served by `dsh web` (or the DSH
 * Desktop host) on loopback. Every request is authenticated with a signed,
 * HttpOnly browser-session cookie whose HMAC secret lives in
 * `$DSH_HOME/.credentials.yaml` under `client-connection/browser-session`.
 *
 * A VS Code Webview cannot set that cookie for the DSH origin, and a plain
 * cross-site iframe navigation is refused by the `SameSite=Strict` cookie and by
 * the `/api` fence. The extension therefore starts a *loopback adapter*:
 *
 *   Webview (vscode-webview://) ──iframe──▶ http://127.0.0.1:<adapter>/<token>/
 *                                                │ inject Host + Cookie,
 *                                                │ drop browser Origin/Sec-Fetch
 *                                                ▼
 *                                          http://127.0.0.1:<dsh>/  (real UI)
 *
 * The adapter forwards HTTP and WebSocket traffic only. It does not render,
 * parse, or re-implement any part of the DSH client: the user sees the real
 * session list, streaming replies, tool calls and approval cards.
 */

const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

/** Fixed sentence the DSH host answers an unauthenticated browser with. */
const DSH_AUTH_FAILURE_TEXT = "dsh web authentication required";
/** Ports tried even before the Windows listener table is consulted. */
const DEFAULT_PORTS = [3080, 65038];
const PROBE_TIMEOUT_MS = 800;
const MAX_PROBE_PORTS = 64;
const COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const STATUS_CACHE_MS = 1500;

/** Hop-by-hop headers that must not be forwarded by a proxy. */
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/**
 * Headers owned by the adapter. The browser half of a Webview reports a
 * `vscode-webview://` origin, which the DSH fence treats as cross-site; the
 * adapter is the trusted local client, so it presents its own Host/Cookie and
 * omits those browser-origin headers.
 */
const ADAPTER_OWNED = new Set(["host", "cookie", "origin", "referer"]);

/** `Sec-Fetch-*` describe the browser's own origin; replaced by the adapter. */
function isFetchMetadata(name) {
  return name.startsWith("sec-fetch-");
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
}

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

/** Normalize a base64 or base64url secret into bytes. */
function decodeSecret(secret) {
  const normalized = String(secret).replaceAll("-", "+").replaceAll("_", "/");
  const buffer = Buffer.from(normalized, "base64");
  if (buffer.byteLength === 0) throw new Error("the DSH browser-session secret is empty");
  return buffer;
}

/**
 * Read `client-connection/browser-session.payload.secret` out of the managed
 * credential document.
 *
 * The document also holds model API keys; this function reads the signing
 * secret only, never returns the rest, and never writes.
 *
 * @param {string} [home]
 * @returns {string | null}
 */
function readBrowserSessionSecret(home = dshHome()) {
  const file = path.join(home, ".credentials.yaml");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const lines = text.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    const header = /^(\s*)(?:["']?)client-connection\/browser-session(?:["']?)\s*:\s*$/u.exec(lines[index]);
    if (!header) continue;
    const recordIndent = header[1].length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor];
      if (line.trim() === "") continue;
      const indent = line.length - line.trimStart().length;
      if (indent <= recordIndent) break;
      const secret = /^\s*secret\s*:\s*["']?([A-Za-z0-9_+/=-]+)["']?\s*$/u.exec(line);
      if (secret) return secret[1];
    }
  }
  return null;
}

/** Cookie name the DSH host expects for one `host[:port]` authority. */
function browserCookieName(authority) {
  return "dsh-auth-" + base64Url(crypto.createHash("sha256").update(authority).digest());
}

/**
 * Mint the signed browser-session cookie the DSH host would have issued.
 *
 * @param {string} authority `host[:port]` exactly as the Host header spells it
 * @param {string} secret base64 or base64url signing secret
 * @param {number} [now]
 */
function mintBrowserCookie(authority, secret, now = Date.now()) {
  const key = decodeSecret(secret);
  const payload = { version: 1, authority, issuedAt: now, expiresAt: now + COOKIE_MAX_AGE_MS };
  const body = base64Url(Buffer.from(JSON.stringify(payload), "utf8"));
  const signature = base64Url(crypto.createHmac("sha256", key).update(body).digest());
  return `${browserCookieName(authority)}=v1.${body}.${signature}`;
}

/**
 * Single HTTP GET without redirect following, used for probing and token
 * exchange.
 *
 * @param {string} urlString
 * @param {{ headers?: Record<string, string>, timeoutMs?: number }} [options]
 * @returns {Promise<{ status: number, headers: Record<string, string | string[]>, body: string }>}
 */
function request(urlString, options = {}) {
  const url = new URL(urlString);
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const headers = { ...(options.headers ?? {}) };
    if (!headers.host) headers.host = url.host;
    const client = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: url.pathname + url.search,
        method: "GET",
        headers,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    client.setTimeout(timeoutMs, () => client.destroy(new Error(`timeout after ${timeoutMs} ms`)));
    client.on("error", reject);
    client.end();
  });
}

/**
 * Loopback listening ports from the Windows listener table, best effort.
 * @returns {Promise<number[]>}
 */
function listLoopbackListeningPorts() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") {
      resolve([]);
      return;
    }
    execFile(
      "netstat",
      ["-ano", "-p", "tcp"],
      { timeout: 5000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error || !stdout) {
          resolve([]);
          return;
        }
        const ports = new Set();
        for (const line of stdout.split(/\r?\n/u)) {
          const match = /\bTCP\s+(\S+):(\d+)\s+\S+\s+LISTENING/iu.exec(line.trim());
          if (!match) continue;
          if (!/^(?:127\.\d+\.\d+\.\d+|\[::1\])$/u.test(match[1])) continue;
          const port = Number(match[2]);
          if (Number.isInteger(port) && port > 0) ports.add(port);
        }
        resolve([...ports]);
      },
    );
  });
}

/**
 * Prove that a loopback port belongs to a DSH Web host and return an
 * authenticated transport for it.
 *
 * @param {number} port
 * @param {{ secret?: string | null }} [options]
 * @returns {Promise<{ port: number, authority: string, cookie: string } | null>}
 */
async function probeDshPort(port, options = {}) {
  const authority = `127.0.0.1:${port}`;
  let anonymous;
  try {
    anonymous = await request(`http://${authority}/`);
  } catch {
    return null;
  }
  if (anonymous.status !== 401 || !anonymous.body.includes(DSH_AUTH_FAILURE_TEXT)) return null;
  const secret = options.secret ?? readBrowserSessionSecret();
  if (!secret) return null;
  let cookie;
  try {
    cookie = mintBrowserCookie(authority, secret);
  } catch {
    return null;
  }
  let authenticated;
  try {
    authenticated = await request(`http://${authority}/`, { headers: { cookie } });
  } catch {
    return null;
  }
  if (authenticated.status !== 200 || !authenticated.body.includes("__DSH_BOOT__")) return null;
  return { port, authority, cookie };
}

/**
 * Redeem a launch URL (`dsh web: http://127.0.0.1:<port>/?token=…`) for the
 * browser-session cookie it mints.
 *
 * @param {string} serverUrl
 */
async function authenticateWithLaunchUrl(serverUrl) {
  const url = new URL(serverUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`unsupported DSH server URL protocol ${url.protocol}`);
  }
  const authority = url.host;
  const response = await request(url.href, { headers: { host: authority } });
  const raw = response.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const entry of cookies) {
    const pair = entry.split(";")[0];
    if (pair.startsWith("dsh-auth-")) {
      return { port: Number(url.port || 80), authority, cookie: pair, source: "configured" };
    }
  }
  const secret = readBrowserSessionSecret();
  if (!secret) {
    throw new Error(
      "the DSH server answered without a session cookie (its launch token is missing or expired) and no signing secret is available",
    );
  }
  const cookie = mintBrowserCookie(authority, secret);
  const verified = await request(url.origin + "/", { headers: { cookie } });
  if (verified.status !== 200) throw new Error(`the DSH host rejected the minted session cookie (HTTP ${verified.status})`);
  return { port: Number(url.port || 80), authority, cookie, source: "configured" };
}

/**
 * Locate a usable DSH Web host. An explicit URL wins; otherwise loopback
 * listeners are probed for the DSH authentication fingerprint.
 *
 * @param {{ serverUrl?: string, preferredPort?: number, extraPorts?: number[] }} [options]
 */
async function discoverDshHost(options = {}) {
  if (options.serverUrl && options.serverUrl.trim() !== "") {
    return authenticateWithLaunchUrl(options.serverUrl.trim());
  }

  const candidates = new Set();
  const fromEnv = process.env.DSH_WEB_URL;
  if (fromEnv) {
    try {
      const url = new URL(fromEnv);
      if (url.port) candidates.add(Number(url.port));
    } catch {
      // ignore a malformed environment value
    }
  }
  if (Number.isInteger(options.preferredPort) && options.preferredPort > 0) candidates.add(options.preferredPort);
  for (const port of options.extraPorts ?? []) candidates.add(port);
  for (const port of DEFAULT_PORTS) candidates.add(port);
  for (const port of await listLoopbackListeningPorts()) candidates.add(port);

  const secret = readBrowserSessionSecret();
  const ordered = [...candidates].filter((port) => Number.isInteger(port) && port > 0).slice(0, MAX_PROBE_PORTS);
  for (const port of ordered) {
    const found = await probeDshPort(port, { secret });
    if (found) return { ...found, source: "discovered" };
  }
  return null;
}

/**
 * Rewrite one inbound browser header to what the DSH host expects from a local
 * trusted client.
 *
 * @param {Record<string, string | string[] | undefined>} headers
 * @returns {Record<string, string | string[]>}
 */
function rewriteRequestHeaders(headers) {
  const out = {};
  for (const [rawName, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const name = rawName.toLowerCase();
    if (HOP_BY_HOP.has(name) || ADAPTER_OWNED.has(name) || isFetchMetadata(name)) continue;
    out[name] = value;
  }
  return out;
}

/** Drop hop-by-hop and cookie headers from an upstream response. */
function rewriteResponseHeaders(headers) {
  const out = {};
  for (const [rawName, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const name = rawName.toLowerCase();
    if (HOP_BY_HOP.has(name)) continue;
    // The adapter owns session state; never let an upstream Set-Cookie leak a
    // second authority into the Webview cookie jar.
    if (name === "set-cookie") continue;
    out[name] = value;
  }
  return out;
}

/**
 * Start the loopback adapter in front of one DSH Web host.
 *
 * @param {{
 *   host: { port: number, authority: string, cookie: string, source?: string },
 *   token: string,
 *   preferredPort?: number,
 *   log?: (event: string, data?: object) => void,
 * }} options
 */
async function startAdapter(options) {
  const { host, token } = options;
  const log = options.log ?? (() => {});
  if (!/^[a-z0-9-]{8,64}$/u.test(token)) throw new Error("adapter token must be 8-64 lowercase alphanumeric or dash characters");
  const prefix = `/dsh-${token}`;
  let healthCache = { at: 0, value: null };
  // Traffic counters are diagnostics, not control flow: they let the user (and
  // the acceptance record) prove that the Webview really loaded the DSH client
  // and opened its event stream, instead of showing an error page.
  const stats = {
    startedAt: new Date().toISOString(),
    requests: 0,
    assets: 0,
    apiRequests: 0,
    webSocketOpens: 0,
    failures: 0,
    lastRequest: null,
    lastWebSocket: null,
  };

  async function health() {
    if (healthCache.value && Date.now() - healthCache.at < STATUS_CACHE_MS) return healthCache.value;
    try {
      const response = await request(`http://${host.authority}/`, { headers: { cookie: host.cookie } });
      const ok = response.status === 200 && response.body.includes("__DSH_BOOT__");
      healthCache = { at: Date.now(), value: { ok, status: response.status, error: ok ? null : `HTTP ${response.status}` } };
      return healthCache.value;
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      healthCache = { at: Date.now(), value: { ok: false, status: 0, error: message } };
      return healthCache.value;
    }
  }

  const server = http.createServer((incoming, response) => {
    const requestUrl = new URL(incoming.url ?? "/", "http://adapter.invalid");
    if (requestUrl.pathname === `${prefix}/__status`) {
      health().then((value) => {
        response.writeHead(value.ok ? 200 : 503, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "access-control-allow-origin": "*",
        });
        response.end(
          JSON.stringify({
            ok: value.ok,
            status: value.status,
            error: value.error,
            upstream: host.authority,
            source: host.source ?? "discovered",
            adapter: "dsh-chat",
            stats,
          }),
        );
      });
      return;
    }
    if (requestUrl.pathname !== prefix && !requestUrl.pathname.startsWith(`${prefix}/`)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("not found");
      return;
    }
    const suffix = requestUrl.pathname.slice(prefix.length) || "/";
    stats.requests += 1;
    stats.lastRequest = suffix;
    if (suffix.startsWith("/assets/") || suffix.startsWith("/plugins/")) stats.assets += 1;
    if (suffix.startsWith("/api/")) stats.apiRequests += 1;
    const headers = rewriteRequestHeaders(incoming.headers);
    headers.host = host.authority;
    headers.cookie = host.cookie;

    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: host.port,
        path: suffix + requestUrl.search,
        method: incoming.method,
        headers,
      },
      (upstreamResponse) => {
        const responseHeaders = rewriteResponseHeaders(upstreamResponse.headers);
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.statusMessage, responseHeaders);
        upstreamResponse.pipe(response);
      },
    );
    upstream.setTimeout(120000, () => upstream.destroy(new Error("the DSH host did not answer within 120 s")));
    upstream.on("error", (error) => {
      const message = error && error.message ? error.message : String(error);
      stats.failures += 1;
      log("adapter.upstream-error", { message });
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.writeHead(502, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(
        "<!doctype html><meta charset=\"utf-8\"><body style=\"font-family:system-ui;padding:16px\">" +
          "<h3>DSH host is not answering</h3><p>" +
          message.replace(/[&<>]/gu, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]) +
          "</p></body>",
      );
    });
    incoming.pipe(upstream);
  });

  server.on("upgrade", (incoming, socket, head) => {
    const requestUrl = new URL(incoming.url ?? "/", "http://adapter.invalid");
    if (!requestUrl.pathname.startsWith(`${prefix}/`)) {
      socket.destroy();
      return;
    }
    const suffix = requestUrl.pathname.slice(prefix.length) || "/";
    stats.webSocketOpens += 1;
    stats.lastWebSocket = suffix;
    const headers = rewriteRequestHeaders(incoming.headers);
    headers.host = host.authority;
    headers.cookie = host.cookie;
    headers.connection = "Upgrade";
    headers.upgrade = incoming.headers.upgrade || "websocket";
    for (const name of ["sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol", "sec-websocket-extensions"]) {
      if (incoming.headers[name]) headers[name] = incoming.headers[name];
    }
    const lines = [`GET ${suffix}${requestUrl.search} HTTP/1.1`];
    for (const [name, value] of Object.entries(headers)) {
      if (Array.isArray(value)) for (const entry of value) lines.push(`${name}: ${entry}`);
      else lines.push(`${name}: ${value}`);
    }
    const upstream = net.connect(host.port, "127.0.0.1", () => {
      upstream.write(lines.join("\r\n") + "\r\n\r\n");
      if (head && head.length > 0) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on("error", (error) => {
      log("adapter.upgrade-error", { message: error && error.message ? error.message : String(error) });
      socket.destroy();
    });
    socket.on("error", () => upstream.destroy());
    socket.on("close", () => upstream.destroy());
  });

  const listenPort = options.preferredPort;
  const origin = await new Promise((resolve, reject) => {
    const onError = (error) => {
      // A stale persisted port is expected to be taken sometimes; fall back to
      // an OS-assigned one instead of failing the view.
      if (error && error.code === "EADDRINUSE" && listenPort !== 0) {
        server.removeListener("error", onError);
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve(server.address()));
        return;
      }
      reject(error);
    };
    server.once("error", onError);
    server.listen(listenPort ?? 0, "127.0.0.1", () => resolve(server.address()));
  });

  const adapterOrigin = `http://127.0.0.1:${origin.port}`;
  return {
    origin: adapterOrigin,
    port: origin.port,
    prefix,
    baseUrl: `${adapterOrigin}${prefix}/`,
    statusUrl: `${adapterOrigin}${prefix}/__status`,
    health,
    stats: () => ({ ...stats }),
    dispose() {
      try {
        server.close();
      } catch {
        // already closed
      }
      for (const socket of server._connections ? [] : []) socket.destroy();
    },
  };
}

module.exports = {
  DSH_AUTH_FAILURE_TEXT,
  base64Url,
  browserCookieName,
  decodeSecret,
  discoverDshHost,
  dshHome,
  listLoopbackListeningPorts,
  mintBrowserCookie,
  probeDshPort,
  readBrowserSessionSecret,
  request,
  rewriteRequestHeaders,
  rewriteResponseHeaders,
  startAdapter,
};
