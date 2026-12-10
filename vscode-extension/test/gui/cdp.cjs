"use strict";

/**
 * CDP client for the isolated VS Code Desktop window.
 *
 * Two facts shape this client:
 *
 *  - VS Code does not expose a scripting API in the workbench renderer, so the
 *    only *real* way to drive it is user input: Command Palette keystrokes and
 *    the files it writes. Nothing here pokes internal workbench services, which
 *    would prove nothing about what a user can do.
 *  - The DSH Chat frame is a same-renderer iframe, so its DOM is reachable
 *    through the frame's own execution context. Assertions about the theme are
 *    therefore read from the live DSH document, not inferred.
 *
 * Events are demultiplexed properly here; a client that only answered by
 * message id silently dropped `Runtime.executionContextCreated`, which is what
 * makes frame-scoped evaluation possible.
 */

const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.CDP_PORT || 9433);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Windows virtual key codes for the keys this harness presses. */
const VIRTUAL_KEYS = {
  F1: 112,
  F2: 113,
  ENTER: 13,
  ESCAPE: 27,
  TAB: 9,
  SPACE: 32,
  BACKSPACE: 8,
  END: 35,
  HOME: 36,
  ARROWDOWN: 40,
  ARROWUP: 38,
};

/** `code` values for named keys (printable keys derive theirs from the letter). */
const CODE_NAMES = {
  Enter: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  Space: "Space",
  ArrowDown: "ArrowDown",
  ArrowUp: "ArrowUp",
};

async function listTargets() {
  const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return await response.json();
}

async function connect(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP socket error")), { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== undefined) {
      const handler = pending.get(message.id);
      if (handler) {
        pending.delete(message.id);
        handler(message);
      }
      return;
    }
    for (const listener of listeners) listener(message);
  });

  const send = (method, params = {}, timeoutMs = 120000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, (message) =>
        message.error ? reject(new Error(`${method}: ${JSON.stringify(message.error)}`)) : resolve(message.result),
      );
      socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
    });

  const api = {
    send,
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async evaluate(expression, contextId) {
      const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
      if (contextId !== undefined) params.contextId = contextId;
      let result;
      try {
        result = await send("Runtime.evaluate", params);
      } catch (error) {
        if (!/timed out/u.test(String(error && error.message))) throw error;
        // Retry once: a repaint or reload can briefly stall the renderer.
        result = await send("Runtime.evaluate", params);
      }
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails);
        throw new Error(`evaluate failed: ${detail}`);
      }
      return result.result.value;
    },
    async key(spec) {
      const [modifier, keyName] = spec.includes("+") ? spec.split("+") : [null, spec];
      const modifiers = modifier === "ctrl" ? 2 : modifier === "shift" ? 8 : modifier === "alt" ? 1 : 0;
      const vk = VIRTUAL_KEYS[keyName] ?? VIRTUAL_KEYS[keyName.toUpperCase()] ?? keyName.toUpperCase().charCodeAt(0);
      const key = keyName.length === 1 ? keyName.toLowerCase() : keyName;
      const code = CODE_NAMES[keyName] ?? (keyName.length === 1 ? `Key${keyName.toUpperCase()}` : keyName);
      const params = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
      // `rawKeyDown` + `char` is what actually drives VS Code's keybinding service;
      // `keyDown` alone leaves function keys (F1) and Enter unhandled in some
      // builds. The `char` event is only sent for printable keys without modifiers.
      await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...params });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
      await sleep(200);
    },
    async type(text) {
      await send("Input.insertText", { text });
      await sleep(120);
    },
    async shot(file) {
      const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(image.data, "base64"));
      return file;
    },
    close() {
      try {
        socket.close();
      } catch {
        // already closed
      }
    },
  };
  return api;
}

/**
 * Every workbench page target (one per VS Code window).
 *
 * A window opened with `File: New Window` adds a second page target; the order
 * of `/json/list` is not stable, so every helper must agree on which window is
 * the primary one. `setPrimaryTitleMatcher` supplies that preference.
 */
async function workbenchPages() {
  const list = await listTargets();
  return list.filter((entry) => entry.type === "page" && (entry.url || "").startsWith("vscode-file://"));
}

let primaryTitleMatcher = null;

/**
 * Prefer the page whose title matches this predicate (the workspace window).
 *
 * @param {(title: string) => boolean} matcher
 */
function setPrimaryTitleMatcher(matcher) {
  primaryTitleMatcher = typeof matcher === "function" ? matcher : null;
}

function matchesPrimaryTitle(page) {
  if (!primaryTitleMatcher) return false;
  try {
    return primaryTitleMatcher(String((page && page.title) || ""));
  } catch {
    return false;
  }
}

/** The workspace workbench page target (never a second, empty window). */
async function workbenchTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const pages = await workbenchPages();
      if (pages.length > 0) {
        const preferred = pages.find((page) => matchesPrimaryTitle(page));
        return preferred || pages[0];
      }
    } catch {
      // still booting
    }
    await sleep(500);
  }
  throw new Error(`no VS Code workbench page on CDP port ${PORT}`);
}

/**
 * Any workbench page whose title satisfies `predicate` (used to target the
 * *second* window of a two-window check without relying on list order).
 *
 * @param {(title: string) => boolean} predicate
 * @param {number} [timeoutMs]
 */
async function workbenchTargetByTitle(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  do {
    try {
      const pages = await workbenchPages();
      const match = pages.find((page) => {
        try {
          return predicate(String(page.title || ""));
        } catch {
          return false;
        }
      });
      if (match) return match;
    } catch {
      // target list temporarily unavailable
    }
    await sleep(500);
  } while (Date.now() < deadline);
  return null;
}

/**
 * Collect every execution context the page reports, keyed by frame.
 *
 * `Runtime.enable` must be called *after* the listener is attached: the browser
 * replays `executionContextCreated` only once per enable, so listening late
 * reports an empty list.
 *
 * @returns {Promise<{ contexts: Array<{ contextId: number, frameId: string, origin: string, name: string }> }>}
 */
async function collectContexts(cdp) {
  const contexts = new Map();
  const dispose = cdp.onEvent((message) => {
    if (message.method !== "Runtime.executionContextCreated") return;
    const context = message.params.context;
    contexts.set(context.id, {
      contextId: context.id,
      frameId: context.auxData?.frameId ?? "",
      origin: context.origin ?? "",
      name: context.name ?? "",
    });
  });
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  // Give the page a beat to report every context after enable.
  await sleep(900);
  dispose();
  return { contexts: [...contexts.values()] };
}

const FRAME_SCAN = `(() => {
  const frames = [];
  for (const el of document.querySelectorAll("iframe")) {
    let origin = null;
    try { origin = new URL(el.src).origin; } catch {}
    const rect = el.getBoundingClientRect();
    frames.push({ src: (el.src || "").slice(0, 200), origin,
      visible: rect.width > 0 && rect.height > 0,
      width: Math.round(rect.width), height: Math.round(rect.height),
      left: Math.round(rect.left), top: Math.round(rect.top) });
  }
  const part = document.getElementById("workbench.parts.auxiliarybar");
  const labels = Array.from(document.querySelectorAll(".auxiliarybar .composite.title .label-name, .auxiliarybar .composite.title .actions-container .action-label"))
    .map((e) => (e.textContent || e.getAttribute("aria-label") || "").trim()).filter(Boolean);
  return {
    frames,
    auxiliaryBarWidth: part ? part.offsetWidth : 0,
    auxiliaryBarVisible: part ? part.offsetWidth > 0 : false,
    auxiliaryTabs: labels,
    bodyClass: document.body.className,
  };
})()`;

/** Fresh page connection with the frame inventory evaluated in the workbench. */
async function inspectPage() {
  const target = await workbenchTarget();
  const cdp = await connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    const frameState = await cdp.evaluate(FRAME_SCAN);
    const { contexts } = await collectContexts(cdp);
    // A frame's context is the one whose origin matches the loopback adapter.
    const adapterOrigins = frameState.frames
      .map((frame) => frame.origin)
      .filter((origin) => typeof origin === "string" && origin.startsWith("http://127.0.0.1:"));
    const frameContexts = contexts.filter((context) => adapterOrigins.includes(context.origin));
    return { cdp, frameState, contexts, frameContexts, adapterOrigins };
  } catch (error) {
    cdp.close();
    throw error;
  }
}

/**
 * Find the DSH frame's own CDP target.
 *
 * VS Code renders a Webview as a separate out-of-process frame, and the DSH
 * iframe inside it is a separate target again. That target — not the workbench
 * page — is where the DSH document's execution context lives, so this is what
 * makes reading the live theme possible at all.
 *
 * @returns {Promise<{ target: any, evaluate: (expression: string) => Promise<any>, close: () => void }>}
 */
async function dshFrame() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const list = await listTargets();
    const frame = list.find(
      (entry) => (entry.type === "iframe" || entry.type === "page") && (entry.url || "").startsWith("http://127.0.0.1:"),
    );
    if (frame) {
      const connection = await connect(frame.webSocketDebuggerUrl);
      await connection.send("Runtime.enable");
      await connection.send("Page.enable");
      return {
        target: { type: frame.type, url: frame.url },
        evaluate: (expression) => connection.evaluate(expression),
        close: () => connection.close(),
      };
    }
    await sleep(1000);
  }
  const list = await listTargets();
  throw new Error(
    `no loopback DSH frame target; targets: ${JSON.stringify(list.map((entry) => [entry.type, (entry.url || "").slice(0, 100)]))}`,
  );
}

/**
 * Evaluate an expression inside the DSH Chat frame.
 *
 * @param {string} expression
 */
async function evaluateInFrame(expression) {
  const frame = await dshFrame();
  try {
    return await frame.evaluate(expression);
  } finally {
    frame.close();
  }
}

/**
 * Run a command through the real Command Palette.
 *
 * Typing the command's title and pressing Enter is what a user does; it proves
 * the command is actually reachable, not merely registered.
 */
async function runCommandPalette(title) {
  const target = await workbenchTarget();
  const cdp = await connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Runtime.enable");
    await cdp.key("F1");
    await sleep(500);
    await cdp.type(title);
    await sleep(700);
    await cdp.key("Enter");
    await sleep(1200);
    return true;
  } finally {
    cdp.close();
  }
}

/**
 * The webview documents that are their own CDP targets.
 *
 * A VS Code Webview (the DSH Chat shell, a Markdown preview) is an out-of-process
 * iframe served from `vscode-webview://`; its document is therefore a separate
 * target, not part of the workbench page. The DSH document inside the shell is a
 * third target with the loopback adapter origin (`dshFrame` above).
 */
async function webviewTargets() {
  const list = await listTargets();
  return list.filter(
    (entry) => (entry.type === "iframe" || entry.type === "page") && (entry.url || "").startsWith("vscode-webview://"),
  );
}

/**
 * Connect to the first webview document whose own DOM satisfies `probe`.
 *
 * A `vscode-webview://` CDP target is VS Code's webview *wrapper*: its main
 * document only contains `<iframe id="active-frame">`. The extension's shell or
 * a Markdown preview is a **child frame** of that wrapper, so the probe has to
 * run inside every execution context the target reports, not on the wrapper's
 * main context.
 *
 * @param {string} probe a boolean expression evaluated inside a webview context
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ target: any, contextId: number, evaluate: (expression: string, contextIdArg?: number) => Promise<any>, close: () => void } | null>}
 */
async function findWebview(probe, options = {}) {
  const timeoutMs = Number(options.timeoutMs ?? 20000);
  const deadline = Date.now() + timeoutMs;
  do {
    for (const target of await webviewTargets()) {
      let connection = null;
      try {
        connection = await connect(target.webSocketDebuggerUrl);
        // `collectContexts` attaches the executionContextCreated listener *before*
        // it enables Runtime, which is the only way the browser replays contexts.
        const { contexts } = await collectContexts(connection);
        let matched = null;
        for (const context of contexts) {
          try {
            if (await connection.evaluate(probe, context.contextId)) {
              matched = context.contextId;
              break;
            }
          } catch {
            // this context vanished or is not scriptable: try the next one
          }
        }
        if (matched !== null) {
          const bound = matched;
          return {
            target: { type: target.type, url: target.url },
            contextId: bound,
            evaluate: (expression, contextIdArg) =>
              connection.evaluate(expression, contextIdArg === undefined ? bound : contextIdArg),
            close: () => connection.close(),
          };
        }
      } catch {
        // the target closed or reloaded while probing: try the next one
      }
      if (connection) connection.close();
    }
    await sleep(500);
  } while (Date.now() < deadline);
  return null;
}

/** How many webview wrappers currently host a `body.vscode-body` document. */
async function countMarkdownPreviewContexts() {
  let count = 0;
  for (const target of await webviewTargets()) {
    let connection = null;
    try {
      connection = await connect(target.webSocketDebuggerUrl);
      // Listener first, then enable — see collectContexts.
      const { contexts } = await collectContexts(connection);
      let found = false;
      for (const context of contexts) {
        try {
          if (await connection.evaluate(`Boolean(document.body && document.body.classList.contains("vscode-body"))`, context.contextId)) {
            found = true;
            break;
          }
        } catch {
          // not this context
        }
      }
      if (found) count += 1;
    } catch {
      // target closed while probing
    } finally {
      if (connection) connection.close();
    }
  }
  return count;
}


/** The DSH Chat shell document (recognizable by its `#frame` + `#overlay`). */
async function webviewShell(options = {}) {
  return await findWebview(`Boolean(document.getElementById("frame") && document.getElementById("overlay"))`, options);
}

/** The native Markdown preview webview document (its `<body class="vscode-body">`). */
async function markdownPreview(options = {}) {
  return await findWebview(`Boolean(document.body && document.body.classList.contains("vscode-body"))`, options);
}

/** Evaluate one expression inside the DSH Chat shell document (retry once). */
async function evaluateInShell(expression) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const shell = await webviewShell({ timeoutMs: 8000 });
    if (!shell) {
      lastError = new Error("no DSH Chat shell webview context; the shell document is not reachable over CDP");
      continue;
    }
    try {
      return await shell.evaluate(expression);
    } catch (error) {
      lastError = error;
    } finally {
      shell.close();
    }
  }
  throw lastError;
}

/** Evaluate one expression inside the native Markdown preview document (retry once). */
async function evaluateInMarkdownPreview(expression) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const preview = await markdownPreview({ timeoutMs: 8000 });
    if (!preview) {
      lastError = new Error("no Markdown preview webview context");
      continue;
    }
    try {
      return await preview.evaluate(expression);
    } catch (error) {
      lastError = error;
    } finally {
      preview.close();
    }
  }
  throw lastError;
}

async function screenshot(file) {
  const target = await workbenchTarget();
  const cdp = await connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    return await cdp.shot(file);
  } finally {
    cdp.close();
  }
}

module.exports = {
  connect,
  countMarkdownPreviewContexts,
  dshFrame,
  evaluateInFrame,
  evaluateInMarkdownPreview,
  evaluateInShell,
  inspectPage,
  listTargets,
  markdownPreview,
  runCommandPalette,
  screenshot,
  setPrimaryTitleMatcher,
  sleep,
  webviewShell,
  webviewTargets,
  workbenchPages,
  workbenchTarget,
  workbenchTargetByTitle,
};
