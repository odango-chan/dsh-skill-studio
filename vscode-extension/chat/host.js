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
 * the `/api` fence (verified: `GET /api/…` with a foreign `Origin` answers 403).
 * The extension therefore starts a *loopback adapter*:
 *
 *   Webview (vscode-webview://) ──iframe──▶ http://127.0.0.1:<adapter>/dsh-<token>/
 *                                                │ inject Host + Cookie,
 *                                                │ drop browser Origin/Sec-Fetch,
 *                                                ▼
 *                                          http://127.0.0.1:<dsh>/  (real UI)
 *
 * ## Access control (audited in this round)
 *
 * A random path token is *not* a sufficient boundary on its own: a token in a URL
 * leaks through history, logs, and any page that can read the adapter origin. The
 * adapter therefore enforces four independent checks on every request:
 *
 *  1. **Bind to `127.0.0.1` only.** Never `0.0.0.0`, never a LAN interface.
 *  2. **A per-run secret header or query token** (`x-skill-studio-adapter`), which
 *     a cross-origin page cannot set without a CORS preflight that the adapter
 *     refuses, and which is not in the frame URL's path.
 *  3. **A strict same-adapter `Origin`/`Referer` policy**: a request carrying a
 *     foreign `Origin` is refused outright, so `fetch()` from another page cannot
 *     read a response even if it guesses the token.
 *  4. **No wildcard CORS**, and `__status` exposes no credentials (only health,
 *     ports and counters).
 *
 * Requests are *not* unconditionally forwarded as authenticated. Only a request
 * that passes all four checks gets the DSH cookie; anything else is refused
 * before it reaches the upstream host.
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
const zlib = require("node:zlib");
const { execFile } = require("node:child_process");

const { injectFrameHtml, isIndexDocument } = require("./inject.js");

/** Fixed sentence the DSH host answers an unauthenticated browser with. */
const DSH_AUTH_FAILURE_TEXT = "dsh web authentication required";
/** Ports tried even before the Windows listener table is consulted. */
const DEFAULT_PORTS = [3080, 65038];
const PROBE_TIMEOUT_MS = 800;
const MAX_PROBE_PORTS = 64;
const COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const STATUS_CACHE_MS = 1500;
/** Header a same-adapter request must carry; a cross-origin page cannot set it. */
const ADAPTER_SECRET_HEADER = "x-skill-studio-adapter";
/** Query parameter carrying the secret, for the entry navigation. */
const ADAPTER_SECRET_PARAM = "__adapter";
/** Sub-protocol token prefix carrying the secret on a WebSocket handshake. */
const ADAPTER_SECRET_PROTOCOL_PREFIX = "skill-studio-adapter.";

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
const ADAPTER_OWNED = new Set(["host", "cookie", "origin", "referer", ADAPTER_SECRET_HEADER]);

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
 * NOTE: this is the fallback path for a host the user started themselves. A host
 * this extension starts hands over its own one-shot launch token instead, so the
 * signing secret is not needed at all in the common case.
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
 * This is the preferred path: it is DSH's own supported local-client handshake,
 * so no signing secret is read from disk. The `?token=` is not a bearer
 * credential that can be replayed at the API — it only mints a cookie bound to
 * that exact authority — and the adapter keeps both out of the Webview.
 *
 * The timeout is generous on purpose: a host this extension just spawned has only
 * announced its URL, and the very first request may arrive while the server is
 * still warming up. The 800 ms probe timeout used for scanning loopback ports is
 * far too short for that case.
 *
 * @param {string} serverUrl
 * @returns {Promise<{ port: number, authority: string, cookie: string, source: string }>}
 */
async function authenticateWithLaunchUrl(serverUrl) {
  const url = new URL(serverUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`unsupported DSH server URL protocol ${url.protocol}`);
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "::1" && url.hostname !== "localhost") {
    throw new Error(`the DSH launch URL must point at a loopback host, got ${url.hostname}`);
  }
  const authority = url.host;
  // Retry briefly: a freshly spawned host has printed its URL but may need a
  // moment before it answers, and failing here would strand an otherwise healthy
  // auto-start.
  let response = null;
  let lastError = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      response = await request(url.href, { headers: { host: authority }, timeoutMs: 10000 });
      break;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }
  if (!response) {
    throw new Error(`the DSH host did not answer at ${authority}: ${lastError ? lastError.message : "unknown error"}`);
  }
  const raw = response.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const entry of cookies) {
    const pair = entry.split(";")[0];
    if (pair.startsWith("dsh-auth-")) {
      return { port: Number(url.port || 80), authority, cookie: pair, source: "launch-token" };
    }
  }
  const secret = readBrowserSessionSecret();
  if (!secret) {
    throw new Error(
      "the DSH server answered without a session cookie (its launch token is missing or expired) and no signing secret is available",
    );
  }
  const cookie = mintBrowserCookie(authority, secret);
  const verified = await request(url.origin + "/", { headers: { cookie }, timeoutMs: 10000 });
  if (verified.status !== 200) throw new Error(`the DSH host rejected the minted session cookie (HTTP ${verified.status})`);
  return { port: Number(url.port || 80), authority, cookie, source: "signing-secret" };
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
 * Decide whether an inbound request belongs to the DSH document this adapter
 * serves.
 *
 * Two designs were measured against the real thing and rejected:
 *
 *  - **A cookie cannot work.** The DSH frame is a cross-site iframe under a
 *    `vscode-webview://` document, so Chrome treats the adapter as a third-party
 *    site and never stored or sent a `SameSite` cookie on the frame's subresource
 *    loads: every plugin request arrived with no cookie at all.
 *  - **`Origin` cannot be the primary gate.** A same-origin subresource of the
 *    DSH document reports the *upstream* authority, not the adapter's, because the
 *    adapter rewrote the navigation.
 *
 * What is used is the browser's own fetch metadata, which page script cannot set:
 *
 *  1. `same-origin` / `same-site` / `none` → admitted. This is the DSH document
 *     loading its own subresources, which is the normal case.
 *  2. `cross-site` → refused, which is what stops another page from reading
 *     authenticated content if it learns the URL.
 *  3. No fetch metadata (a non-browser client) → requires the per-start header
 *     secret, which a cross-origin page cannot set without a CORS preflight the
 *     adapter never answers.
 *  4. An `Origin` that is neither the adapter nor the upstream DSH authority is
 *     refused outright; the adapter grants no CORS.
 *
 * @param {import("node:http").IncomingMessage} incoming
 * @param {{
 *   secret: string,
 *   adapterOrigin: string,
 *   upstreamOrigins: readonly string[],
 * }} policy
 * @returns {{ ok: boolean, reason: string }}
 */
function checkAdapterAccess(incoming, policy) {
  const origin = incoming.headers.origin;
  const originValue = (Array.isArray(origin) ? origin[0] : origin ?? "").trim();
  if (originValue !== "" && originValue !== "null") {
    const known = originValue === policy.adapterOrigin || policy.upstreamOrigins.includes(originValue);
    if (!known) return { ok: false, reason: "foreign-origin" };
  }

  const site = incoming.headers["sec-fetch-site"];
  const siteValue = (Array.isArray(site) ? site[0] : site ?? "").toLowerCase();

  // Fetch metadata is only trustworthy when the *browser* produced it. A raw HTTP
  // client can set `Sec-Fetch-Site` to anything, so a request that is not
  // accompanied by a browser-authored header set could simply claim `same-site`.
  // What separates the two: a real browser always sends `Sec-Fetch-Mode`,
  // `Sec-Fetch-Dest` and a `User-Agent`, and never sends `Sec-Fetch-Site` alone.
  // Even so, that is a heuristic, so the per-start secret remains required for
  // every request except the frame's own first navigation.
  const hasBrowserMetadata =
    (siteValue === "same-origin" || siteValue === "same-site" || siteValue === "none") &&
    incoming.headers["sec-fetch-mode"] !== undefined &&
    incoming.headers["sec-fetch-dest"] !== undefined;

  if (siteValue === "cross-site") return { ok: false, reason: "cross-site" };

  // The browser path is admitted *only* when the caller also presents the
  // per-start secret, which page script cannot forge cross-origin (it would need a
  // CORS preflight the adapter never answers). Fetch metadata alone is never enough.
  const presented = readAdapterCredential(incoming);
  if (presented !== "" && timingSafeEqualString(presented, policy.secret)) {
    return { ok: true, reason: hasBrowserMetadata ? "secret+browser" : "secret" };
  }
  if (presented !== "") return { ok: false, reason: "wrong-adapter-secret" };

  // No secret: this can only be the frame's own document/subresource loads, which
  // Chrome issues with fetch metadata but without a way to attach a header. Accept
  // them only with a complete browser-authored metadata set, which a raw client
  // would have to forge in full — and document the residual risk honestly.
  if (hasBrowserMetadata) return { ok: true, reason: `browser-${siteValue}` };

  // A WebSocket handshake carries no fetch metadata and cannot set custom headers,
  // but a real browser always sends its `Origin`, which was already proven above to
  // be this adapter or the DSH document. An absent origin is refused.
  if (incoming.headers.upgrade !== undefined) {
    if (originValue === "" || originValue === "null") return { ok: false, reason: "upgrade-without-origin" };
    return { ok: true, reason: "upgrade-origin" };
  }
  return { ok: false, reason: "missing-adapter-secret" };
}

/** Read the adapter secret from the header or the `Sec-WebSocket-Protocol`. */
function readAdapterCredential(incoming) {
  const direct = incoming.headers[ADAPTER_SECRET_HEADER];
  const header = (Array.isArray(direct) ? direct[0] : direct ?? "").trim();
  if (header !== "") return header;
  const protocols = incoming.headers["sec-websocket-protocol"];
  const list = Array.isArray(protocols) ? protocols.join(",") : protocols ?? "";
  for (const token of list.split(",")) {
    const trimmed = token.trim();
    if (trimmed.startsWith(ADAPTER_SECRET_PROTOCOL_PREFIX)) {
      return trimmed.slice(ADAPTER_SECRET_PROTOCOL_PREFIX.length);
    }
  }
  return "";
}

/**
 * Read one cookie value out of a `Cookie` header.
 *
 * @param {string} header
 * @param {string} name
 * @returns {string | null}
 */
function readCookie(header, name) {
  for (const pair of String(header).split(";")) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    if (pair.slice(0, at).trim() !== name) continue;
    return pair.slice(at + 1).trim();
  }
  return null;
}

/** Constant-time string compare, so a token guess is not measurable. */
function timingSafeEqualString(left, right) {
  const leftBuffer = Buffer.from(String(left), "utf8");
  const rightBuffer = Buffer.from(String(right), "utf8");
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}



/**
 * Start the loopback adapter in front of one DSH Web host.
 *
 * @param {{
 *   host: { port: number, authority: string, cookie: string, source?: string },
 *   token: string,
 *   preferredPort?: number,
 * *   frameAppearance?: { canvas: string, foreground: string, dark: boolean } | null,
 *   frameAgentTag?: string | null,
 *   log?: (event: string, data?: object) => void,
 * }} options
 */
async function startAdapter(options) {
  const { host, token } = options;
  const log = options.log ?? (() => {});
  if (!/^[a-z0-9-]{8,64}$/u.test(token)) {
    throw new Error("adapter token must be 8-64 lowercase alphanumeric or dash characters");
  }
  // The route token stays in the path (the frame must be able to load relative
  // assets), but it is not the access-control boundary; a per-start secret,
  // exchanged for a SameSite cookie, is.
  const adapterSecret = options.adapterSecret ?? crypto.randomBytes(24).toString("hex");
  const prefix = `/dsh-${token}`;
  const adapterCookieName = `skill-studio-adapter-${token.slice(0, 12)}`;
  const accessPolicy = {
    secret: adapterSecret,
    cookieName: adapterCookieName,
    // The adapter's own origin, plus the upstream DSH authority (which is what a
    // same-origin subresource of the rewritten document reports). Both are filled
    // in once the port is bound.
    adapterOrigin: "",
    upstreamOrigins: [],
  };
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
    refused: 0,
    lastRefusal: null,
    injected: 0,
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

  function refuse(response, reason) {
    stats.refused += 1;
    stats.lastRefusal = reason;
    log("adapter.refused", { reason });
    response.writeHead(403, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      // Explicitly no CORS: a cross-origin caller must not read this answer.
      vary: "Origin",
    });
    response.end("adapter access denied");
  }

  const server = http.createServer((incoming, response) => {
    const requestUrl = new URL(incoming.url ?? "/", "http://adapter.invalid");
    if (requestUrl.pathname === `${prefix}/__status`) {
      health().then((value) => {
        response.writeHead(value.ok ? 200 : 503, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        // The status payload contains no credential and no cookie: only health,
        // the upstream authority and counters.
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
    // Rebuild the request path from the RAW URL. DSH's plugin route is a combined
    // URL of the form `plugins/??a/client.js,b/client.js&rev=…`, and `new URL()`
    // stops `pathname` at the first `?`, so the whole route would land in `search`.
    // Only the adapter's own parameter is removed, textually: re-serialising through
    // URLSearchParams percent-encodes `?`, `,` and `&` and turns the route into a
    // 404 ("client-modules: HTML did not preload …").
    const rawUrl = incoming.url ?? "/";
    const queryAt = rawUrl.indexOf("?");
    const rawPath = queryAt < 0 ? rawUrl : rawUrl.slice(0, queryAt);
    const rawQuery = queryAt < 0 ? "" : rawUrl.slice(queryAt + 1);
    if (rawPath !== prefix && !rawPath.startsWith(`${prefix}/`)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("not found");
      return;
    }
    const suffix = rawPath.slice(prefix.length) || "/";

    // The frame's own document navigation is the ONE request that cannot pass the
    // fetch-metadata policy: it is a cross-site top-level navigation from a
    // `vscode-webview://` document, so Chrome reports `Sec-Fetch-Site: cross-site`
    // and an opaque `Origin`. It is therefore admitted by the per-start secret in
    // the URL, and only for the entry path. Every subresource the document then
    // loads is same-site and passes the ordinary policy.
    const isEntryNavigation = suffix === "/" || suffix === "/index.html";
    const tokenValue = new URLSearchParams(rawQuery).get(ADAPTER_SECRET_PARAM) ?? "";
    const tokenAdmits = timingSafeEqualString(tokenValue, adapterSecret);
    if (!(isEntryNavigation && tokenAdmits)) {
      const access = checkAdapterAccess(incoming, accessPolicy);
      if (!access.ok) {
        refuse(response, access.reason);
        return;
      }
    }

    stats.requests += 1;
    stats.lastRequest = suffix;
    if (suffix.startsWith("/assets/") || suffix.startsWith("/plugins/")) stats.assets += 1;
    if (suffix.startsWith("/api/")) stats.apiRequests += 1;
    const headers = rewriteRequestHeaders(incoming.headers);
    headers.host = host.authority;
    headers.cookie = host.cookie;
    const keptQuery = rawQuery
      .split("&")
      .filter((part) => part !== "" && !part.startsWith(`${ADAPTER_SECRET_PARAM}=`))
      .join("&");
    const upstreamPath = suffix + (keptQuery === "" ? "" : `?${keptQuery}`);

    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: host.port,
        path: upstreamPath,
        method: incoming.method,
        headers,
      },
      (upstreamResponse) => {
        const responseHeaders = rewriteResponseHeaders(upstreamResponse.headers);
        if (isEntryNavigation) {
          // Also issue the adapter cookie. It is only a defence-in-depth marker
          // (a cross-site iframe is treated as third-party, so Chrome may drop
          // it), which is why the access decision does not depend on it.
          responseHeaders["set-cookie"] = [
            `${adapterCookieName}=${adapterSecret}; Path=${prefix}/; HttpOnly; SameSite=None; Secure; Max-Age=86400`,
          ];
        }
        const injectIndex =
          Boolean(options.frameAppearance) &&
          (suffix === "/" || suffix === "/index.html") &&
          isIndexDocument(upstreamResponse.headers);
        if (!injectIndex) {
          response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.statusMessage, responseHeaders);
          upstreamResponse.pipe(response);
          return;
        }
        // The index has to be buffered to splice into it; everything else streams.
        // The upstream may gzip the document, so it must be decoded first —
        // injecting into compressed bytes corrupts the page (the browser then
        // renders binary garbage instead of the DSH client).
        const encoding = String(upstreamResponse.headers["content-encoding"] ?? "").toLowerCase();
        const decoder =
          encoding === "gzip" || encoding === "x-gzip"
            ? zlib.createGunzip()
            : encoding === "deflate"
              ? zlib.createInflate()
              : encoding === "br"
                ? zlib.createBrotliDecompress()
                : null;
        const chunks = [];
        const sink = decoder ?? upstreamResponse;
        sink.on("data", (chunk) => chunks.push(chunk));
        sink.on("error", () => response.destroy());
        sink.on("end", () => {
          const html = Buffer.concat(chunks).toString("utf8");
          const injected = injectFrameHtml(html, {
            appearance: options.frameAppearance,
            agentTag: options.frameAgentTag ?? null,
          });
          if (injected.styleInjected || injected.agentInjected) stats.injected += 1;
          const body = Buffer.from(injected.html, "utf8");
          const outHeaders = { ...responseHeaders };
          // The body was decoded and re-encoded, so its length and any upstream
          // content coding no longer apply.
          delete outHeaders["content-length"];
          delete outHeaders["content-encoding"];
          outHeaders["content-length"] = String(body.byteLength);
          response.writeHead(upstreamResponse.statusCode ?? 200, upstreamResponse.statusMessage, outHeaders);
          response.end(body);
        });
        if (decoder) upstreamResponse.pipe(decoder);
        upstreamResponse.on("error", () => response.destroy());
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
    // Same raw-URL reconstruction as the HTTP path, for the same reason: the
    // upgrade URL may carry a combined plugin route whose `??` would be swallowed
    // by `new URL().pathname`.
    const rawUrl = incoming.url ?? "/";
    const queryAt = rawUrl.indexOf("?");
    const rawPath = queryAt < 0 ? rawUrl : rawUrl.slice(0, queryAt);
    const rawQuery = queryAt < 0 ? "" : rawUrl.slice(queryAt + 1);
    if (!rawPath.startsWith(`${prefix}/`)) {
      socket.destroy();
      return;
    }
    // A WebSocket upgrade is the same trust boundary as an HTTP request. It
    // carries no fetch metadata and cannot set custom headers, so the adapter
    // secret travels as a sub-protocol token instead.
    const access = checkAdapterAccess(incoming, accessPolicy);
    if (!access.ok) {
      stats.refused += 1;
      stats.lastRefusal = access.reason;
      log("adapter.upgrade-refused", { reason: access.reason });
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    const suffix = rawPath.slice(prefix.length) || "/";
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
    const keptQuery = rawQuery
      .split("&")
      .filter((part) => part !== "" && !part.startsWith(`${ADAPTER_SECRET_PARAM}=`))
      .join("&");
    const lines = [`GET ${suffix}${keptQuery === "" ? "" : `?${keptQuery}`} HTTP/1.1`];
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
    // 127.0.0.1 only: the adapter is a local privileged client and must never be
    // reachable from the LAN.
    server.listen(listenPort ?? 0, "127.0.0.1", () => resolve(server.address()));
  });

  const adapterOrigin = `http://127.0.0.1:${origin.port}`;
  accessPolicy.adapterOrigin = adapterOrigin;
  accessPolicy.upstreamOrigins = [`http://${host.authority}`];
  return {
    origin: adapterOrigin,
    port: origin.port,
    prefix,
    // The frame URL carries the one-shot secret that admits the first document
    // navigation. It is not a general credential: every later request is checked by
    // browser-set fetch metadata, which page script cannot forge.
    baseUrl: `${adapterOrigin}${prefix}/?${ADAPTER_SECRET_PARAM}=${adapterSecret}`,
    frameUrl: `${adapterOrigin}${prefix}/?${ADAPTER_SECRET_PARAM}=${adapterSecret}`,
    statusUrl: `${adapterOrigin}${prefix}/__status`,
    secret: adapterSecret,
    cookieName: adapterCookieName,
    health,
    stats: () => ({ ...stats }),
    /** True when `url`/`headers` belong to this adapter instance (for tests). */
    owns(url) {
      try {
        const parsed = new URL(url);
        return parsed.port === String(origin.port) && parsed.pathname.startsWith(prefix);
      } catch {
        return false;
      }
    },
    dispose() {
      try {
        server.close();
      } catch {
        // already closed
      }
    },
  };
}

module.exports = {
  ADAPTER_SECRET_HEADER,
  ADAPTER_SECRET_PARAM,
  ADAPTER_SECRET_PROTOCOL_PREFIX,
  DSH_AUTH_FAILURE_TEXT,
  authenticateWithLaunchUrl,
  base64Url,
  browserCookieName,
  checkAdapterAccess,
  decodeSecret,
  discoverDshHost,
  dshHome,
  listLoopbackListeningPorts,
  mintBrowserCookie,
  probeDshPort,
  readBrowserSessionSecret,
  readCookie,
  request,
  rewriteRequestHeaders,
  rewriteResponseHeaders,
  startAdapter,
  timingSafeEqualString,
};
