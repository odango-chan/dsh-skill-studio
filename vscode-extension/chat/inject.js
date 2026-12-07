"use strict";

/**
 * HTML injection for the DSH frame served through the loopback adapter.
 *
 * DSH's own web server builds its index with the same idea: a host plugin pushes
 * `webserver/index-inject` rows (`{ kind: 'style' | 'script' | 'global' }`,
 * `placement: 'head' | 'body'`) and the server splices them into the document.
 * The extension cannot add such a host plugin to a DSH that the user started, so
 * the adapter — which is already the authenticated local client in front of that
 * server — performs the equivalent transform on the `text/html` response:
 *
 *  - a head `<style>` that pins `color-scheme` and the canvas color, so the very
 *    first paint already matches VS Code instead of flashing DSH's own palette;
 *  - the theme agent script right after `<body>`, so the first client frame gets
 *    the token overrides from the first `theme/change`.
 *
 * Everything else about the document is left byte-identical: the boot payload,
 * plugin URLs and preloads are DSH's and rewriting them would break the client.
 */

/** Marker attributes so the transform is idempotent and greppable. */
const STYLE_MARKER = "data-skill-studio-boot";
/** Must match the attribute `renderThemeAgentTag` puts on its script element. */
const AGENT_MARKER = 'data-skill-studio="theme-agent"';

/**
 * Escape a value for an HTML text node or double-quoted attribute.
 *
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Build the head style row that colors the canvas before any script runs.
 *
 * These are DSH's own boot variables (`--dsh-boot-bg` is what
 * `@deepseek-ai/dsh-client-ui-theme`'s bootstrap sets), so the pre-paint is the
 * same mechanism DSH itself uses, just with VS Code's colors.
 *
 * @param {{ canvas: string, foreground: string, dark: boolean }} appearance
 * @returns {string}
 */
function renderBootStyle(appearance) {
  const canvas = escapeHtml(appearance.canvas);
  const foreground = escapeHtml(appearance.foreground);
  const scheme = appearance.dark ? "dark" : "light";
  return (
    `<style ${STYLE_MARKER}>` +
    `:root{color-scheme:${scheme}}` +
    `html,body{background-color:${canvas};color:${foreground};}` +
    `body{--dsh-boot-bg:${canvas};}` +
    `</style>`
  );
}

/**
 * Inject the boot style into `<head>` and the theme agent after `<body>`.
 *
 * A document without `<head>`/`<body>` (a fixture or a non-page asset served with
 * an HTML content type) is returned unchanged rather than corrupted.
 *
 * @param {string} html
 * @param {{
 *   appearance: { canvas: string, foreground: string, dark: boolean },
 *   agentTag?: string | null,
 * }} options
 * @returns {{ html: string, styleInjected: boolean, agentInjected: boolean }}
 */
function injectFrameHtml(html, { appearance, agentTag = null }) {
  if (typeof html !== "string" || html === "") {
    return { html, styleInjected: false, agentInjected: false };
  }
  let out = html;
  let styleInjected = false;
  let agentInjected = false;

  if (!out.includes(STYLE_MARKER)) {
    const head = /<head(?:\s[^>]*)?>/iu.exec(out);
    if (head) {
      const at = head.index + head[0].length;
      out = `${out.slice(0, at)}${renderBootStyle(appearance)}${out.slice(at)}`;
      styleInjected = true;
    }
  }

  if (typeof agentTag === "string" && agentTag !== "" && !out.includes(AGENT_MARKER)) {
    const body = /<body(?:\s[^>]*)?>/iu.exec(out);
    if (body) {
      const at = body.index + body[0].length;
      out = `${out.slice(0, at)}${agentTag}${out.slice(at)}`;
      agentInjected = true;
    }
  }

  return { html: out, styleInjected, agentInjected };
}

/**
 * Whether a response is the DSH index document.
 *
 * Only the boot document is transformed. Assets (`text/javascript`, CSS, images)
 * and API payloads pass through untouched, and a byte-length change on those
 * would corrupt the client.
 *
 * @param {{ "content-type"?: string | string[] | undefined }} headers
 * @returns {boolean}
 */
function isIndexDocument(headers) {
  const raw = headers["content-type"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return false;
  return /^text\/html\b/iu.test(value.trim());
}

module.exports = {
  AGENT_MARKER,
  STYLE_MARKER,
  escapeHtml,
  injectFrameHtml,
  isIndexDocument,
  renderBootStyle,
};
