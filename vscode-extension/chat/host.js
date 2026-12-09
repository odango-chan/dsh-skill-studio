"use strict";

/**
 * DSH Chat transport primitives (Node extension host only).
 *
 * The DSH Web UI is a browser application served by the `dsh web` host this
 * extension starts on loopback. Every request is authenticated with a signed,
 * HttpOnly browser-session cookie that the host mints for its own one-shot launch
 * URL (`dsh web: http://127.0.0.1:<port>/?token=…`). The extension redeems that
 * URL for the cookie and keeps it inside this process.
 *
 * A VS Code Webview cannot set that cookie for the DSH origin, and a plain
 * cross-site iframe navigation is refused by the cookie's SameSite policy and by
 * the `/api` fence. The extension therefore runs a *loopback adapter*:
 *
 *   Webview (vscode-webview://) ──iframe──▶ http://127.0.0.1:<adapter>/dsh-<token>/
 *                                                │ inject Host + Cookie,
 *                                                │ drop browser Origin/Sec-Fetch,
 *                                                ▼
 *                                          http://127.0.0.1:<dsh>/  (real UI)
 *
 * ## What this module does NOT do
 *
 *  - It never discovers or probes a host the user started. The only host it talks
 *    to is the one the instance manager launched and verified.
 *  - It never reads the DSH credential document or mints a cookie from the signing
 *    secret. The launch token is the supported local-client handshake.
 *  - It never rewrites the DSH HTML or injects styles/scripts into it. The DSH
 *    document is proxied byte-for-byte; the appearance is driven by the official
 *    DSH theme service inside the companion plugin.
 *
 * ## Access control
 *
 * A random path token is not a sufficient boundary on its own: a token in a URL
 * leaks through history and logs. The adapter enforces independent checks:
 *
 *  1. Bind to `127.0.0.1` only. Never `0.0.0.0`, never a LAN interface.
 *  2. The frame's first document navigation carries the per-start secret in the
 *     URL; every later request must satisfy the browser-authored fetch-metadata
 *     policy or present the per-start secret header (which a cross-origin page
 *     cannot set without a CORS preflight the adapter never answers).
 *  3. A foreign `Origin` is refused outright; the adapter grants no CORS.
 *  4. `__status` exposes health, the upstream authority and counters — never the
 *     cookie or the launch token.
 */

const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");

/** Fixed sentence the DSH host answers an unauthenticated browser with. */
const DSH_AUTH_FAILURE_TEXT = "dsh web authentication required";
const PROBE_TIMEOUT_MS = 800;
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

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

/**
 * Single HTTP GET without redirect following.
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
 * Redeem a launch URL (`dsh web: http://127.0.0.1:<port>/?token=…`) for the
 * browser-session cookie it mints.
 *
 * This is the only authentication path. It is DSH's own supported local-client
 * handshake: the `?token=` is bound to the exact authority that printed it, so it
 * proves both the process identity and the authority, and it needs no access to
 * the user's credential document.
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
    // Transport failure: the host may still be alive but busy/unreachable. This
    // must stay distinguishable from an explicit token rejection, because only the
    // latter is evidence about the token and the former says nothing about the
    // instance (and must never authorize a stop).
    const error = new Error(
      `the DSH host did not answer at ${authority}: ${lastError ? lastError.message : "unknown error"}`,
    );
    error.code = "DSH_AUTH_TRANSPORT";
    throw error;
  }
  const raw = response.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const entry of cookies) {
    const pair = entry.split(";")[0];
    if (pair.startsWith("dsh-auth-")) {
      return { port: Number(url.port || 80), authority, cookie: pair, source: "launch-token" };
    }
  }
  const rejected = new Error(
    "the DSH server did not mint a session cookie for its launch URL. " +
      "The launch token is missing, expired, or the process is not a DSH Web host.",
  );
  rejected.code = "DSH_AUTH_REJECTED";
  throw rejected;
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
 *  1. `same-origin` / `same-site` / `none` with a complete browser metadata set →
 *     admitted. This is the DSH document loading its own subresources.
 *  2. `cross-site` → refused.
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
  const hasBrowserMetadata =
    (siteValue === "same-origin" || siteValue === "same-site" || siteValue === "none") &&
    incoming.headers["sec-fetch-mode"] !== undefined &&
    incoming.headers["sec-fetch-dest"] !== undefined;

  if (siteValue === "cross-site") return { ok: false, reason: "cross-site" };

  const presented = readAdapterCredential(incoming);
  if (presented !== "" && timingSafeEqualString(presented, policy.secret)) {
    return { ok: true, reason: hasBrowserMetadata ? "secret+browser" : "secret" };
  }
  if (presented !== "") return { ok: false, reason: "wrong-adapter-secret" };

  // No secret: this can only be the frame's own document/subresource loads, which
  // Chrome issues with fetch metadata but without a way to attach a header. Accept
  // them only with a complete browser-authored metadata set, which a raw client
  // would have to forge in full — and keep the per-start secret required for the
  // entry navigation in the server, where it is the actual boundary.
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
 *   log?: (event: string, data?: object) => void,
 * }} options
 */
async function startAdapter(options) {
  const { host, token } = options;
  const log = options.log ?? (() => {});
  if (!/^[a-z0-9-]{8,64}$/u.test(token)) {
    throw new Error("adapter token must be 8-64 lowercase alphanumeric or dash characters");
  }
  const adapterSecret = options.adapterSecret ?? crypto.randomBytes(24).toString("hex");
  const prefix = `/dsh-${token}`;
  const accessPolicy = {
    secret: adapterSecret,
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
            source: host.source ?? "managed",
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
    // Only the adapter's own parameter is removed, textually.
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
        // The document is proxied byte-for-byte: no injection, no rewrite.
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          upstreamResponse.statusMessage,
          rewriteResponseHeaders(upstreamResponse.headers),
        );
        upstreamResponse.pipe(response);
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
      response.writeHead(502, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end(`DSH host is not answering: ${message}`);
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
  const listen = (port) =>
    new Promise((resolve, reject) => {
      const onError = (error) => {
        server.removeListener("error", onError);
        reject(error);
      };
      server.once("error", onError);
      // 127.0.0.1 only: the adapter is a local privileged client and must never be
      // reachable from the LAN.
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", onError);
        resolve(server.address());
      });
    });
  // A persisted adapter port is what keeps the DSH origin (and therefore its
  // localStorage session pointer) stable across an extension-host restart. During
  // a restart the previous host's listener can still be closing, so `EADDRINUSE`
  // is usually transient: retry the exact port for a short grace period before
  // falling back to an OS-assigned one. Falling back immediately changed the
  // origin and made DSH open a fresh session even though the old one was intact.
  let origin = null;
  if (Number.isInteger(listenPort) && listenPort > 0) {
    const graceMs = Number.isFinite(options.preferredPortGraceMs) ? options.preferredPortGraceMs : 15000;
    const deadline = Date.now() + graceMs;
    let reportedBusy = false;
    for (;;) {
      try {
        origin = await listen(listenPort);
        break;
      } catch (error) {
        if (!reportedBusy && error && error.code === "EADDRINUSE") {
          reportedBusy = true;
          log("adapter.port-busy", { preferredPort: listenPort, graceMs });
        }
        if (!error || error.code !== "EADDRINUSE" || Date.now() >= deadline) {
          if (error && error.code === "EADDRINUSE") {
            log("adapter.port-busy-fallback", { preferredPort: listenPort, graceMs });
          }
          origin = await listen(0);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  } else {
    origin = await listen(0);
  }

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
        server.closeAllConnections?.();
      } catch {
        // older runtime: close() below is still enough for the next bind
      }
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
  checkAdapterAccess,
  readAdapterCredential,
  request,
  rewriteRequestHeaders,
  rewriteResponseHeaders,
  startAdapter,
  timingSafeEqualString,
};
