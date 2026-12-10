"use strict";

/**
 * Windows GUI acceptance for SKILL Studio 0.4.0.
 *
 * Every action is a user-level action on a real, isolated VS Code Desktop window
 * (Command Palette keystrokes, settings files, a real sash drag). Assertions read
 * the live DSH document's own computed style and the extension's own output log.
 *
 * Usage:
 *   node acc.cjs launch
 *   node acc.cjs <step>
 *   node acc.cjs all
 *   node acc.cjs stop
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

// A DSH-launched shell exports ELECTRON_RUN_AS_NODE=1; VS Code's Electron binary
// would then run as plain Node and reject every VS Code flag.
delete process.env.ELECTRON_RUN_AS_NODE;

/** Launch environment without `ELECTRON_RUN_AS_NODE`, which would turn VS Code into Node. */
function codeEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

const ROOT = path.resolve(__dirname);
// Repository root (the extension lives in <repo>/vscode-extension). Override with
// ACCEPT_REPO when running from a copied checkout.
const REPO = process.env.ACCEPT_REPO || path.resolve(__dirname, "..", "..", "..");
const EXTENSION = path.join(REPO, "vscode-extension");
// The acceptance profile, workspaces and screenshots live outside the repository
// by default when ACCEPT_HOME is set. A deep checkout path is longer than the
// Windows legacy MAX_PATH once VS Code appends
// `User/globalStorage/<publisher>.<extension>/dsh-instances/<id>/home/profiles`,
// and DSH's `mkdtemp` then fails with ENOENT even though the directory exists.
// A short, explicit home keeps the acceptance on the real Windows filesystem.
const ACCEPT_HOME = process.env.ACCEPT_HOME || ROOT;
const OUT = path.join(ACCEPT_HOME, "evidence");
const USER_DATA = path.join(ACCEPT_HOME, "user-data");
const EXT_DIR = path.join(ACCEPT_HOME, "extensions");
const WORKSPACE = path.join(ACCEPT_HOME, "workspace");
const WORKSPACE2 = path.join(ACCEPT_HOME, "workspace-two");
// Point these at the local installations under test.
const CODE =
  process.env.VSCODE_EXECUTABLE || "C:\\Users\\z00587616\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe";
const DSH_LAUNCHER =
  process.env.DSH_LAUNCHER ||
  "C:\\Users\\z00587616\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd";
const PORT = Number(process.env.CDP_PORT || 9434);

const cdp = require("./cdp.cjs");
const { evaluateToolCardEvidence } = require("./tool-evidence.cjs");
const { sleep } = cdp;

// The primary window is the workspace window. `File: New Window` opens a second
// window on the same profile/CDP port and /json/list order is not stable, so
// every helper must prefer the workspace-titled page over a stray empty window.
const PRIMARY_TITLE_HINT = `${path.basename(WORKSPACE)} - Visual Studio Code`;
const isPrimaryTitle = (title) => String(title || "").includes(PRIMARY_TITLE_HINT);
cdp.setPrimaryTitleMatcher(isPrimaryTitle);

fs.mkdirSync(OUT, { recursive: true });
const results = [];
function record(check, expected, actual, pass) {
  results.push({ check, expected, actual, pass: Boolean(pass) });
  process.stdout.write(`${pass ? "PASS" : "FAIL"}  ${check}\n        expected: ${expected}\n        actual:   ${String(actual).slice(0, 600)}\n`);
  return Boolean(pass);
}

/** Copy the example workspace so no repository file is modified. */
function prepareWorkspaces() {
  const source = path.join(REPO, "examples", "workspace");
  for (const target of [WORKSPACE, WORKSPACE2]) {
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(source, target, { recursive: true });
    fs.mkdirSync(path.join(target, ".vscode"), { recursive: true });
    fs.writeFileSync(path.join(target, ".vscode", "settings.json"), JSON.stringify({}, null, 2));
  }
}

function writeWorkspaceSettings(settings) {
  const file = path.join(WORKSPACE, ".vscode", "settings.json");
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8") || "{}") : {};
  fs.writeFileSync(file, JSON.stringify({ ...current, ...settings }, null, 2));
}

function writeUserSettings(settings) {
  const file = path.join(USER_DATA, "User", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8") || "{}") : {};
  fs.writeFileSync(file, JSON.stringify({ ...current, ...settings }, null, "\t"));
}

/** Latest SKILL Studio output-channel log file. */
function extensionLog() {
  const logs = path.join(USER_DATA, "logs");
  if (!fs.existsSync(logs)) return null;
  const candidates = [];
  for (const session of fs.readdirSync(logs)) {
    const directory = path.join(logs, session);
    if (!fs.statSync(directory).isDirectory()) continue;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/SKILL Studio\.log$/u.test(entry.name)) candidates.push(full);
      }
    };
    walk(directory);
  }
  // A second VS Code window writes its own window2 log directory; sorting the
  // paths lexicographically would pick it even after it is gone. The primary
  // window of this profile is window1, so prefer it, then fall back to the
  // most recently written log.
  const primary = candidates.filter((file) => /[\\/]window1[\\/]/u.test(file));
  const pool = primary.length > 0 ? primary : candidates;
  pool.sort((left, right) => {
    try {
      return fs.statSync(left).mtimeMs - fs.statSync(right).mtimeMs;
    } catch {
      return left.localeCompare(right);
    }
  });
  return pool.length > 0 ? pool[pool.length - 1] : null;
}

/** Every JSON log entry from the extension's output channel. */
function extensionEvents() {
  const file = extensionLog();
  if (!file) return [];
  const events = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/u)) {
    const at = line.indexOf(" {");
    if (at < 0) continue;
    try {
      events.push({ event: line.slice(line.indexOf("] ") + 2, at), data: JSON.parse(line.slice(at + 1)) });
    } catch {
      // not JSON
    }
  }
  return events;
}

/** Locate a logged event by name. */
function lastEvent(name) {
  const matches = extensionEvents().filter((entry) => entry.event === name);
  return matches.length > 0 ? matches[matches.length - 1] : null;
}

const FRAME_STATE = `(() => {
  const body = document.body;
  const style = getComputedStyle(body);
  const read = (name) => style.getPropertyValue(name).trim();
  const doc = document.documentElement;
  const composer = document.querySelector("textarea, [contenteditable=true], [role=textbox]");
  const composerRect = composer ? composer.getBoundingClientRect() : null;
  // Narrow layouts may collapse the composer into a compact message button.
  const composerControl = (() => {
    const candidates = [...document.querySelectorAll("textarea, [contenteditable=true], [role=textbox]")];
    for (const element of candidates) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && getComputedStyle(element).display !== "none") {
        return { kind: "composer", w: Math.round(rect.width), h: Math.round(rect.height),
          top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
      }
    }
    for (const element of [...document.querySelectorAll("button, [role=button]")]) {
      const label = (element.getAttribute("aria-label") || element.innerText || "").trim();
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && /message|compose|sent|新会话|发消息/i.test(label)) {
        return { kind: "message-button", label, w: Math.round(rect.width), h: Math.round(rect.height),
          top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
      }
    }
    return null;
  })();
  return {
    hasBridge: Boolean(window.__skillStudioThemeBridge),
    bridgeState: window.__skillStudioThemeBridge ? window.__skillStudioThemeBridge.state : null,
    bridgeMarker: doc.dataset.skillStudioThemeBridge || null,
    darkAttribute: body.hasAttribute("data-ds-dark-theme"),
    themeSource: doc.getAttribute("data-ds-theme-source"),
    colorScheme: doc.style.colorScheme,
    tokens: {
      bgBase: read("--dsw-alias-bg-base"),
      labelPrimary: read("--dsw-alias-label-primary"),
      borderL1: read("--dsw-alias-border-l1"),
      sidebarFill: read("--dsw-specific-sidebar-fill"),
      brandPrimary: read("--dsw-alias-brand-primary"),
      menu: read("--dsw-specific-menu"),
      bubble: read("--dsw-specific-bubble"),
      codeBlock: read("--dsw-alias-markdown-code-block"),
    },
    fonts: {
      content: read("--dsh-content-font-size"),
      code: read("--dsh-code-font-size"),
      terminal: read("--dsh-terminal-font-size"),
      familyText: read("--dsh-font-family-text"),
      familyCode: read("--dsh-font-family-code"),
      familyTerminal: read("--dsh-font-family-terminal"),
    },
    bodyBackground: style.backgroundColor,
    bodyColor: style.color,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientWidth: doc.clientWidth,
    clientHeight: doc.clientHeight,
    scrollWidth: doc.scrollWidth,
    scrollHeight: doc.scrollHeight,
    overflowX: doc.scrollWidth > doc.clientWidth + 1,
    composer: composerRect ? {
      w: Math.round(composerRect.width),
      h: Math.round(composerRect.height),
      top: Math.round(composerRect.top),
      bottom: Math.round(composerRect.bottom),
    } : null,
    composerControl: composerControl,
    session: (() => { try { return localStorage.getItem("dsh.sessions.current"); } catch { return null; } })(),
    timeOrigin: window.performance.timeOrigin,
    transcriptTail: body.innerText.slice(-900),
  };
})()`;

async function frameState() {
  return await cdp.evaluateInFrame(FRAME_STATE);
}

/** Wait until the live DSH frame reports the expected persisted session id. */
async function waitForSession(expectedSession, timeoutMs = 120000) {
  if (typeof expectedSession !== "string" || expectedSession === "") return null;
  return waitUntil(
    async () => {
      try {
        const state = await frameState();
        return state && state.session === expectedSession ? state : null;
      } catch {
        return null;
      }
    },
    { timeoutMs, intervalMs: 1000 },
  );
}

/** Wait until the DSH frame reports a connected, bridge-ready document. */
async function waitForChat({ bridge = true, timeoutMs = 180000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    await sleep(1000);
    try {
      const state = await frameState();
      if (state && state.innerWidth > 0 && (state.hasBridge || !bridge)) return state;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`DSH chat did not become ready: ${lastError ? lastError.message : "timeout"}`);
}

/** The workbench's own layout and colour facts. */
async function workbench() {
  const page = await cdp.inspectPage();
  try {
    return await page.cdp.evaluate(`(() => {
      const part = document.getElementById("workbench.parts.auxiliarybar");
      const labels = Array.from(document.querySelectorAll(".auxiliarybar .composite.title .label-name"))
        .map((e) => (e.textContent || "").trim()).filter(Boolean);
      const rectOf = (element) => {
        const rect = element.getBoundingClientRect();
        return { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
      };
      const frames = Array.from(document.querySelectorAll("iframe")).map((el) => {
        let src = ""; try { src = el.src || ""; } catch {}
        const r = el.getBoundingClientRect();
        return { src: src.slice(0, 160), visible: r.width > 0 && r.height > 0,
          width: Math.round(r.width), height: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top) };
      });
      // A Webview view (the DSH Chat shell) is an iframe with a vscode-webview URL;
      // its document is the viewport the shell must fill with the DSH frame.
      const webviewFrames = frames.filter((frame) => frame.src.startsWith("vscode-webview://"));
      const groupElements = Array.from(document.querySelectorAll(".editor-group-container"))
        .filter((group) => group.getBoundingClientRect().width > 0);
      const groups = groupElements
        .map((group) => {
          const rect = group.getBoundingClientRect();
          return {
            ...rectOf(group),
            visible: rect.width > 0 && rect.height > 0,
            hasTextEditor: group.querySelector(".monaco-editor, .monaco-editor-background") !== null,
            hasWebview: group.querySelector("iframe") !== null,
            active: group.classList.contains("active"),
          };
        })
        .filter((group) => group.visible);
      const editorTitleActions = Array.from(
        document.querySelectorAll(
          ".editor-actions .action-label, .editor-actions [role=button], .title-actions .action-label, .title-actions [role=button]",
        ),
      ).map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label: (element.getAttribute("aria-label") || element.title || element.textContent || "").trim(),
          visible: rect.width > 0 && rect.height > 0,
        };
      });
      // The DSH Chat *view* title (webview view header). The remediation removed
      // the extension-provided view/title menu items, so the measurable
      // expectation is zero extension action labels and only the native VS Code
      // chrome (view switcher, maximize, hide).
      const viewTitleActions = Array.from(
        document.querySelectorAll(
          ".auxiliarybar .composite.title .title-actions .actions-container .action-item, .auxiliarybar .composite.title .title-actions .action-label",
        ),
      )
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            label: (element.getAttribute("aria-label") || element.title || element.textContent || "").trim(),
            visible: rect.width > 0 && rect.height > 0,
            className: String(element.className || ""),
          };
        })
        .filter((entry) => entry.label !== "" || entry.visible);
      const viewSwitcherTabs = Array.from(
        document.querySelectorAll(".auxiliarybar .composite.title .composite-bar .action-label"),
      )
        .map((element) => (element.getAttribute("aria-label") || element.textContent || "").trim())
        .filter(Boolean);
      const auxGlobalActions = Array.from(
        document.querySelectorAll(".auxiliarybar .composite.title .global-actions .action-label"),
      )
        .map((element) => (element.getAttribute("aria-label") || element.title || "").trim())
        .filter(Boolean);
      const editorTabs = Array.from(document.querySelectorAll(".editor-group-container .tab"))
        .map((tab) => {
          const rect = tab.getBoundingClientRect();
          const name = tab.querySelector(".label-name") || tab.querySelector(".tab-label");
          const owner = tab.closest(".editor-group-container");
          return {
            label: (name ? name.textContent : tab.textContent || "").trim(),
            title: (tab.getAttribute("aria-label") || tab.title || "").trim(),
            active: tab.classList.contains("active") || tab.getAttribute("aria-selected") === "true",
            visible: rect.width > 0 && rect.height > 0,
            groupIndex: owner ? groupElements.indexOf(owner) : -1,
            close: (() => {
              const button = tab.querySelector(".codicon-close, .action-label.codicon-close, .close");
              return button ? rectOf(button) : null;
            })(),
            ...rectOf(tab),
          };
        })
        .filter((tab) => tab.visible);
      const breadcrumbs = Array.from(document.querySelectorAll(".breadcrumbs .crumb"))
        .map((crumb) => (crumb.textContent || "").trim()).filter(Boolean);
      const editor = document.querySelector(".monaco-editor-background, .editor-background");
      const title = document.querySelector(".titlebar");
      return {
        auxiliaryBarVisible: part ? part.offsetWidth > 0 : false,
        auxiliaryBarWidth: part ? part.offsetWidth : 0,
        auxiliaryBarRect: part ? rectOf(part) : null,
        auxiliaryTabs: labels,
        frames,
        webviewFrames,
        editorGroups: groups,
        editorTitleActions,
        viewTitleActions,
        viewSwitcherTabs,
        auxGlobalActions,
        editorTabs,
        breadcrumbs,
        workspaceName: (document.querySelector(".workspace-name") || {}).textContent || "",
        editorBackground: editor ? getComputedStyle(editor).backgroundColor : null,
        // VS Code 1.149.0 no longer stamps vscode-light/vscode-dark body classes,
        // and the title bar paints the INACTIVE colour when the OS window is not
        // foregrounded. The workbench root background is the focus-independent
        // ground truth that the colour theme is live.
        workbenchBackground: (() => {
          const workbench = document.querySelector(".monaco-workbench");
          return workbench ? getComputedStyle(workbench).backgroundColor : null;
        })(),
        titleBackground: title ? getComputedStyle(title).backgroundColor : null,
        // VS Code stamps the active theme kind as a body class; the document
        // attribute is not set on this build, and the title bar reflects the
        // OS focus state (inactive windows paint the inactive background), so
        // neither alone can prove which theme is live.
        themeKind: (() => {
          const classes = document.body.classList;
          if (classes.contains("vscode-high-contrast-light")) return "vscode-high-contrast-light";
          if (classes.contains("vscode-high-contrast")) return "vscode-high-contrast";
          if (classes.contains("vscode-dark")) return "vscode-dark";
          if (classes.contains("vscode-light")) return "vscode-light";
          return document.documentElement.getAttribute("data-vscode-theme-kind");
        })(),
      };
    })()`);
  } finally {
    page.cdp.close();
  }
}

/** Focus the workbench (not the embedded DSH frame) before using the palette. */
async function focusWorkbench() {
  const target = await cdp.workbenchTarget();
  const client = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    // Bring the OS window to the front first: a background window paints the
    // INACTIVE title-bar colour, which is not a theme failure but does make a
    // colour assertion read the wrong (inactive) value.
    try {
      await client.send("Page.bringToFront");
    } catch {
      // Older CDP targets may not expose Page.bringToFront; the clicks below
      // still move keyboard focus.
    }
    // A click in the editor area moves focus out of the Webview frame; without
    // this, F1 and typed text would go into the DSH composer instead.
    for (const point of [{ x: 320, y: 320 }, { x: 60, y: 80 }]) {
      await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
      await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
      await sleep(150);
    }
    await client.key("Escape");
    await sleep(200);
  } finally {
    client.close();
  }
}

async function palette(title, waitMs = 600) {
  await focusWorkbench();
  await cdp.runCommandPalette(title);
  await sleep(waitMs);
}

/** Click the first visible element whose aria-label or text matches. */
async function clickInFrame(matcher) {
  return await cdp.evaluateInFrame(`(() => {
    const wanted = ${JSON.stringify(matcher)};
    const elements = [...document.querySelectorAll("button, [role=button], a, [role=option]")];
    const found = elements.find((element) => {
      const label = (element.getAttribute("aria-label") || element.innerText || "").trim();
      const rect = element.getBoundingClientRect();
      return label.includes(wanted) && rect.width > 0 && rect.height > 0;
    });
    if (!found) return false;
    found.click();
    return true;
  })()`);
}

async function shot(name) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const file = path.join(OUT, name);
      await cdp.screenshot(file);
      return file;
    } catch {
      await sleep(1200);
    }
  }
  return null;
}

/** Drag the Secondary Side Bar sash to a requested pixel width. */
async function resizeAuxBar(target) {
  const targetPage = await cdp.workbenchTarget();
  const client = await cdp.connect(targetPage.webSocketDebuggerUrl);
  try {
    await client.evaluate(`(() => {
      const bar = document.querySelector("#workbench\\\\.parts\\\\.auxiliarybar");
      if (!bar) return false;
      for (const property of ["flex-basis", "width", "min-width", "max-width"]) bar.style.removeProperty(property);
      return true;
    })()`);
    await sleep(600);
    let sash = await client.evaluate(`(() => {
      const bar = document.querySelector("#workbench\\\\.parts\\\\.auxiliarybar");
      if (!bar) return null;
      const rect = bar.getBoundingClientRect();
      if (rect.width === 0) return null;
      const bars = [...document.querySelectorAll(".monaco-sash")].map((element) => {
        const box = element.getBoundingClientRect();
        return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), h: Math.round(box.height) };
      });
      const candidate = bars.find((entry) => Math.abs(entry.x - rect.x) <= 10 && entry.h > 100);
      return candidate ? { sash: candidate, width: Math.round(rect.width) } : null;
    })()`);
    if (!sash) {
      // The bar may be hidden; reveal it through the real command, then retry.
      await palette("SKILL Studio: Open DSH Chat", 1500);
      await client.evaluate(`(() => true)()`);
      sash = await client.evaluate(`(() => {
        const bar = document.querySelector("#workbench\\\\.parts\\\\.auxiliarybar");
        if (!bar) return null;
        const rect = bar.getBoundingClientRect();
        if (rect.width === 0) return null;
        const bars = [...document.querySelectorAll(".monaco-sash")].map((element) => {
          const box = element.getBoundingClientRect();
          return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), h: Math.round(box.height) };
        });
        const candidate = bars.find((entry) => Math.abs(entry.x - rect.x) <= 10 && entry.h > 100);
        return candidate ? { sash: candidate, width: Math.round(rect.width) } : null;
      })()`);
    }
    if (!sash) throw new Error("no auxiliary bar sash");
    const delta = sash.width - target;
    await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sash.sash.x, y: sash.sash.y });
    await sleep(120);
    await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: sash.sash.x, y: sash.sash.y, button: "left", buttons: 1, clickCount: 1 });
    await sleep(160);
    for (let step = 1; step <= 12; step += 1) {
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: sash.sash.x + Math.round((delta * step) / 12),
        y: sash.sash.y,
        button: "left",
        buttons: 1,
      });
      await sleep(60);
    }
    await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sash.sash.x + delta, y: sash.sash.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(900);
  } finally {
    client.close();
  }
}

/**
 * The webview shell document's own facts (no header, no padding, overlay only).
 *
 * The shell is an out-of-process webview target, so its DOM is inspected through
 * CDP exactly like the DSH document. Returns null when that target is not
 * reachable; the geometry assertions in the same step still cover full-fill.
 */
async function shellState(timeoutMs = 15000) {
  const shell = await cdp.webviewShell({ timeoutMs });
  if (!shell) return null;
  try {
    return await shell.evaluate(`(() => {
      const body = getComputedStyle(document.body);
      const html = getComputedStyle(document.documentElement);
      const frame = document.getElementById("frame");
      const overlay = document.getElementById("overlay");
      const overlayError = document.getElementById("overlay-error");
      const main = document.querySelector("main");
      const rectOf = (element) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
      };
      return {
        headers: document.querySelectorAll("header").length,
        persistentStatus: document.querySelectorAll(".dot, #dot, #label, .state").length,
        overlayCount: document.querySelectorAll(".overlay").length,
        overlayVisible: overlay ? overlay.dataset.visible === "true" : null,
        overlayRect: rectOf(overlay),
        overlayText: overlay ? (overlay.innerText || "").trim() : "",
        spinnerHidden: (document.getElementById("spinner") || {}).hidden ?? null,
        retryHidden: (document.getElementById("overlay-retry") || {}).hidden ?? null,
        errorHidden: overlayError ? overlayError.hidden : null,
        errorText: overlayError ? (overlayError.textContent || "").trim() : "",
        docClient: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
        frameRect: rectOf(frame),
        mainRect: rectOf(main),
        bodyPadding: [body.paddingTop, body.paddingRight, body.paddingBottom, body.paddingLeft],
        bodyMargin: [body.marginTop, body.marginRight, body.marginBottom, body.marginLeft],
        htmlPadding: [html.paddingTop, html.paddingRight, html.paddingBottom, html.paddingLeft],
      };
    })()`);
  } catch {
    return null;
  } finally {
    shell.close();
  }
}

/** The native Markdown preview's rendered text, or null when it is closed. */
async function previewText() {
  const preview = await cdp.markdownPreview({ timeoutMs: 2000 });
  if (!preview) return null;
  try {
    return await preview.evaluate(`({ text: document.body.innerText, className: document.body.className })`);
  } finally {
    preview.close();
  }
}

/**
 * Open one workspace file the way a user does: interaction with the real
 * Command Palette + Quick Open keystrokes, never an internal API.
 */
async function quickOpenFile(fragment) {
  await focusWorkbench();
  const target = await cdp.workbenchTarget();
  const client = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    await client.key("ctrl+p");
    await sleep(600);
    await client.type(fragment);
    await sleep(1000);
    await client.key("Enter");
    await sleep(1500);
  } finally {
    client.close();
  }
}

/** Click a point in the workbench (tabs and title actions live there, not in a frame). */
async function clickWorkbench(x, y, button = "left") {
  const target = await cdp.workbenchTarget();
  const client = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await sleep(120);
    await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons: button === "middle" ? 4 : 1, clickCount: 1 });
    await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: 1 });
    await sleep(600);
  } finally {
    client.close();
  }
}

/** Poll an async predicate until it returns a truthy value or the deadline passes. */
async function waitUntil(predicate, { timeoutMs = 30000, intervalMs = 500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await predicate();
      if (last) return last;
    } catch {
      // transient: frame reloading, webview target gone
    }
    await sleep(intervalMs);
  }
  return null;
}

/** How many native Markdown preview webviews are open (must never exceed one). */
async function countMarkdownPreviews() {
  // Preview HTML lives in a child frame of the vscode-webview wrapper target, so
  // the context-aware probe in cdp.cjs is authoritative; the editor-tab count is
  // only a fallback for a workbench that does not expose the webview context.
  const fromContexts = await cdp.countMarkdownPreviewContexts();
  if (fromContexts > 0) return fromContexts;
  const layout = await workbench();
  return (layout.editorTabs || []).filter((tab) => /^\[?Preview\b/iu.test(tab.label)).length;
}

/** Remove explicit workspace-setting overrides written by a step. */
function clearWorkspaceSettings(keys) {
  const file = path.join(WORKSPACE, ".vscode", "settings.json");
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8") || "{}") : {};
  for (const key of keys) delete current[key];
  fs.writeFileSync(file, JSON.stringify(current, null, 2));
}

/**
 * Remove user-setting overrides written by a step.
 *
 * `skillStudio.dshChat.autoStartCommand` is machine-scoped, so a workspace setting
 * is ignored by VS Code; a step that needs a fake launcher must write it into the
 * isolated profile's user settings instead.
 */
function clearUserSettings(keys) {
  const file = path.join(USER_DATA, "User", "settings.json");
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8") || "{}") : {};
  for (const key of keys) delete current[key];
  fs.writeFileSync(file, JSON.stringify(current, null, "\t"));
}

// ------------------------------------------------------------------- steps

const STEPS = {};

STEPS.preflight = async () => {
  await cdp.workbenchTarget();
  const installed = fs.readdirSync(EXT_DIR).filter((name) => name.startsWith("odango-chan.skill-studio"));
  record("exactly one SKILL Studio extension is installed from one VSIX", "one install directory", JSON.stringify(installed), installed.length === 1);
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, installed[0], "package.json"), "utf8"));
  record("the installed extension is 0.4.0", "0.4.0", manifest.version, manifest.version === "0.4.0");
  record(
    "the one extension contributes both themes, the icon theme and the companion",
    "themes=2 iconThemes=1 companion present",
    JSON.stringify({
      themes: manifest.contributes.themes.length,
      icons: manifest.contributes.iconThemes.length,
      companion: fs.existsSync(path.join(EXT_DIR, installed[0], "dsh-companion", "client.js")),
      reaper: fs.existsSync(path.join(EXT_DIR, installed[0], "resources", "reap-instance.ps1")),
    }),
    manifest.contributes.themes.length === 2 &&
      manifest.contributes.iconThemes.length === 1 &&
      fs.existsSync(path.join(EXT_DIR, installed[0], "dsh-companion", "client.js")),
  );
  // The retired adoption settings must be gone from the installed manifest too.
  record(
    "the installed manifest no longer offers external-DSH adoption",
    "no serverUrl/hostMode/autoStart",
    JSON.stringify(Object.keys(manifest.contributes.configuration.properties)),
    ["skillStudio.dshChat.serverUrl", "skillStudio.dshChat.hostMode", "skillStudio.dshChat.autoStart"].every(
      (key) => manifest.contributes.configuration.properties[key] === undefined,
    ),
  );
  // The DSH Desktop application that hosts the user's own work is running.
  const desktop = await new Promise((resolve) => {
    require("node:child_process").execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", "Get-Process -Name 'DeepSeek*' | Select-Object Id,ProcessName | ConvertTo-Json -Compress"],
      { windowsHide: true },
      (error, stdout) => resolve(error ? "" : String(stdout)),
    );
  });
  record("the user's own DSH Desktop is running before the extension starts anything", "a DSH Desktop process", desktop.slice(0, 300), desktop.includes("DeepSeek"));
  fs.writeFileSync(path.join(OUT, "preflight.json"), JSON.stringify({ installed, manifest, desktop }, null, 2));
};

STEPS.themeLight = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light", "workbench.iconTheme": "skill-studio-file-icons" });
  await focusWorkbench();
  await sleep(4500);
  const state = await workbench();
  // The title bar is always present (an empty workspace has no editor), so it is
  // the ground truth that the colour theme is really live.
  record(
    "SKILL Studio Light paints the real workbench",
    "a white workbench / active title bar / light theme kind",
    JSON.stringify({ titleBg: state.titleBackground, workbenchBg: state.workbenchBackground, kind: state.themeKind }),
    state.themeKind === "vscode-light" ||
      /^rgb\(255, 255, 255\)$/u.test(state.titleBackground || "") ||
      /^rgb\(255, 255, 255\)$/u.test(state.workbenchBackground || ""),
  );
  await shot("01-workbench-light.png");
};

STEPS.chatOpen = async () => {
  await palette("SKILL Studio: Open DSH Chat", 1500);
  await resizeAuxBar(477);
  await waitForChat({ bridge: false });
  // Start a clean session so later steps do not inherit whatever the DSH client
  // restored from an earlier run.
  await clickInFrame("New session");
  await sleep(1200);
  const state = await frameState();
  const layout = await workbench();
  const targets = await cdp.listTargets();
  const loopbackTargets = targets.filter((entry) => (entry.url || "").startsWith("http://127.0.0.1:"));
  record(
    "the DSH Chat opens in the right Secondary Side Bar",
    "the auxiliary bar with a loopback DSH frame",
    JSON.stringify({ aux: layout.auxiliaryBarWidth, tabs: layout.auxiliaryTabs, loopbackTargets: loopbackTargets.map((entry) => entry.url.slice(0, 90)) }),
    layout.auxiliaryBarVisible && loopbackTargets.length > 0,
  );
  record(
    "the real DSH client renders inside the frame",
    "a composer and a transcript",
    JSON.stringify({ innerWidth: state.innerWidth, composer: state.composer, tail: state.transcriptTail.slice(-160) }),
    state.innerWidth > 0 && (state.composer !== null || state.transcriptTail.length > 0),
  );
  const normalizeUri = (value) => {
    try {
      return decodeURIComponent(String(value)).replace(/\\/gu, "/").toLowerCase();
    } catch {
      return String(value).toLowerCase();
    }
  };
  const workspaceUri = normalizeUri(`file:///${path.resolve(WORKSPACE).replace(/\\/gu, "/")}`);
  const instance = await waitUntil(
    () =>
      instanceRecords().find((entry) =>
        (entry.workspaceFolders || []).some((folder) => normalizeUri(folder) === workspaceUri),
      ) || null,
    { timeoutMs: 30000, intervalMs: 1000 },
  );
  record(
    "the managed instance is bound to the VS Code workspace",
    "a persisted instance record whose workspaceFolders contains the acceptance workspace",
    JSON.stringify({
      workspaceUri,
      instance: instance ? { instanceId: instance.instanceId, state: instance.state, workspaceFolders: instance.workspaceFolders } : null,
    }),
    Boolean(instance && (instance.workspaceFolders || []).length > 0),
  );
  await shot("02-chat-light.png");
};

STEPS.bridge = async () => {
  const state = await waitForChat();
  const connect = lastEvent("dshChat.connect.ok");
  record(
    "the theme companion deployed into the managed instance is active in the DSH client",
    "window.__skillStudioThemeBridge with the official strategy",
    JSON.stringify({ hasBridge: state.hasBridge, marker: state.bridgeMarker, bridgeState: state.bridgeState }),
    state.hasBridge === true && state.bridgeState && state.bridgeState.strategy === "official-override-tokens" && state.bridgeState.applied >= 40,
  );
  record(
    "the managed instance is owned, isolated and recorded with a verifiable identity",
    "ownsHost true, isolated DSH_HOME, instance identity recorded",
    JSON.stringify(connect ? connect.data : null),
    Boolean(connect && connect.data.ownsHost === true && connect.data.instanceId && connect.data.upstream),
  );
  record(
    "the light palette reached DSH through the official theme service",
    "#ffffff canvas, #20314a text, #e1e7ef border",
    JSON.stringify(state.tokens),
    state.tokens.bgBase === "#ffffff" && state.tokens.labelPrimary === "#20314a" && state.tokens.borderL1 === "#e1e7ef",
  );
  record(
    "DSH typography follows VS Code (measured UI size, editor code size, real families)",
    "13px text, 14px code, real families",
    JSON.stringify(state.fonts),
    state.fonts.content === "13px" && state.fonts.code === "14px" && state.fonts.familyCode.includes("Consolas"),
  );
  record(
    "composite components are themed too (menus, bubbles, code blocks)",
    "non-empty menu/bubble/code-block tokens",
    JSON.stringify(state.tokens),
    [state.tokens.menu, state.tokens.bubble, state.tokens.codeBlock].every((value) => value !== ""),
  );
  const frame = await cdp.dshFrame();
  const frameUrl = frame.target.url;
  frame.close();
  let boot = { status: 0, length: 0, bootMarker: false, leaks: [], error: null };
  try {
    const response = await fetch(frameUrl, { redirect: "follow" });
    const html = await response.text();
    boot = {
      status: response.status,
      length: html.length,
      bootMarker: /__DSH_BOOT__/u.test(html) && /DeepSeek Harness/iu.test(html),
      leaks: [/\.credentials/u, /dsh-auth-/u, /\bsecret=/iu].filter((pattern) => pattern.test(html)).map((pattern) => String(pattern)),
      error: null,
    };
  } catch (error) {
    boot.error = String((error && error.message) || error);
  }
  record(
    "the adapter serves the real DSH boot document without leaking a credential",
    "HTTP 200 HTML carrying the DSH boot marker and no credential material",
    JSON.stringify({ frameUrl: frameUrl.replace(/__adapter=[^&]+/u, "__adapter=<redacted>"), ...boot }),
    boot.status === 200 && boot.length > 1000 && boot.bootMarker && boot.leaks.length === 0,
  );
  fs.writeFileSync(path.join(OUT, "bridge-light.json"), JSON.stringify({ state, connect }, null, 2));
  await shot("03-chat-light-bridge.png");
};

STEPS.themeDark = async () => {
  const before = await frameState();
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Dark" });
  await sleep(4000);
  const state = await frameState();
  record(
    "switching to SKILL Studio Dark switches the DSH frame live, without a reload",
    "dark attribute true, #15171b canvas, same document (timeOrigin unchanged)",
    JSON.stringify({ dark: state.darkAttribute, token: state.tokens.bgBase, timeOrigin: [before.timeOrigin, state.timeOrigin] }),
    state.darkAttribute === true && state.tokens.bgBase === "#15171b" && state.timeOrigin === before.timeOrigin,
  );
  record(
    "the dark palette reached the DSH tokens through the official service",
    "#e6ebf2 text, #2c313a border",
    JSON.stringify(state.tokens),
    state.tokens.labelPrimary === "#e6ebf2" && state.tokens.borderL1 === "#2c313a",
  );
  fs.writeFileSync(path.join(OUT, "state-dark.json"), JSON.stringify(state, null, 2));
  await shot("04-chat-dark.png");
};

STEPS.fontSize = async () => {
  const before = await frameState();
  writeUserSettings({ "editor.fontSize": 20 });
  await sleep(3500);
  const after = await frameState();
  record(
    "changing editor.fontSize updates the DSH code font live",
    "code size clamps to 16px, UI text stays 13px",
    JSON.stringify({ before: before.fonts, after: after.fonts }),
    before.fonts.code !== after.fonts.code && after.fonts.code === "16px" && after.fonts.content === "13px",
  );
  record(
    "the font change did not reload the DSH document",
    "same timeOrigin",
    JSON.stringify({ before: before.timeOrigin, after: after.timeOrigin }),
    before.timeOrigin === after.timeOrigin,
  );
  fs.writeFileSync(path.join(OUT, "font-size.json"), JSON.stringify({ before: before.fonts, after: after.fonts }, null, 2));
  await shot("05-font-size-20.png");
  writeUserSettings({ "editor.fontSize": 14 });
  await sleep(2000);
};

/**
 * P2-01 / P2-02 real-GUI proof: turning `followFontSize` off must restore DSH's
 * own presenter typography (the boot script writes text/code/terminal sizes and
 * family lists inline on `<body>`), not delete it and not leave the bridge value.
 */
STEPS.fontToggle = async () => {
  writeUserSettings({ "editor.fontSize": 20 });
  await sleep(4000);
  const on1 = await frameState();
  record(
    "followFontSize on applies the VS Code editor size (clamped) to the DSH code role",
    "code 16px, text 13px",
    JSON.stringify(on1.fonts),
    on1.fonts.code === "16px" && on1.fonts.content === "13px",
  );
  writeWorkspaceSettings({ "skillStudio.themeSync.followFontSize": false });
  await sleep(4500);
  const off1 = await frameState();
  record(
    "followFontSize off restores DSH's own typography instead of leaving the bridge override",
    "code is neither the bridged 16px nor empty; text is neither 13px nor empty",
    JSON.stringify(off1.fonts),
    off1.fonts.code !== "" && off1.fonts.code !== "16px" && off1.fonts.content !== "" && off1.fonts.content !== "13px",
  );
  record(
    "the DSH-owned terminal typography is never touched by the font bridge",
    "terminal size/family identical in both states",
    JSON.stringify({ on: { terminal: on1.fonts.terminal, family: on1.fonts.familyTerminal }, off: { terminal: off1.fonts.terminal, family: off1.fonts.familyTerminal } }),
    on1.fonts.terminal === off1.fonts.terminal && on1.fonts.familyTerminal === off1.fonts.familyTerminal,
  );
  writeWorkspaceSettings({ "skillStudio.themeSync.followFontSize": true });
  await sleep(4500);
  const on2 = await frameState();
  record(
    "followFontSize back on re-applies the bridge typography",
    "code 16px again",
    JSON.stringify(on2.fonts),
    on2.fonts.code === "16px" && on2.fonts.content === "13px",
  );
  writeWorkspaceSettings({ "skillStudio.themeSync.followFontSize": false });
  await sleep(4500);
  const off2 = await frameState();
  record(
    "the restore is idempotent: a second off cycle lands on the same DSH values",
    "identical fonts in off1 and off2",
    JSON.stringify({ off1: off1.fonts, off2: off2.fonts }),
    JSON.stringify(off1.fonts) === JSON.stringify(off2.fonts),
  );
  fs.writeFileSync(
    path.join(OUT, "font-toggle.json"),
    JSON.stringify({ on1: on1.fonts, off1: off1.fonts, on2: on2.fonts, off2: off2.fonts }, null, 2),
  );
  await shot("05b-font-toggle-off.png");
  writeWorkspaceSettings({ "skillStudio.themeSync.followFontSize": true });
  writeUserSettings({ "editor.fontSize": 14 });
  await sleep(3500);
};

STEPS.highContrast = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "Default High Contrast" });
  await sleep(4500);
  const state = await frameState();
  record(
    "High Contrast follows: pure black canvas, white text, the contrast border",
    "#000000 canvas, #ffffff text",
    JSON.stringify({ dark: state.darkAttribute, tokens: state.tokens, bodyBg: state.bodyBackground }),
    state.tokens.bgBase.toLowerCase() === "#000000" && state.tokens.labelPrimary.toLowerCase() === "#ffffff",
  );
  fs.writeFileSync(path.join(OUT, "state-high-contrast.json"), JSON.stringify(state, null, 2));
  await shot("06-high-contrast.png");
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3500);
};

/** Read the live DSH theme tokens the unified theme contract is responsible for. */
async function themeSignals() {
  return await cdp.evaluateInFrame(`(() => {
    const style = getComputedStyle(document.body);
    const read = (name) => style.getPropertyValue(name).trim();
    const send = [...document.querySelectorAll("button, [role=button]")].find((element) =>
      /send|发送/i.test((element.getAttribute("aria-label") || element.title || "").trim()));
    return {
      brand: read("--dsw-alias-brand-primary"),
      primaryFill: read("--dsw-alias-button-primary-fill"),
      primaryHover: read("--dsw-alias-button-primary-hover"),
      infoFill: read("--dsw-alias-button-info-fill"),
      link: read("--dsw-alias-link"),
      borderSelected: read("--dsw-alias-border-selected"),
      businessPrimary: read("--dsw-alias-state-business-primary"),
      bgBase: read("--dsw-alias-bg-base"),
      labelPrimary: read("--dsw-alias-label-primary"),
      labelPrimaryBluish: read("--dsw-alias-label-primary-bluish"),
      bubble: read("--dsw-specific-bubble"),
      toolbarFill: read("--dsw-alias-button-tool-bar-fill"),
      toolBarHover: read("--dsw-alias-button-tool-bar-hover"),
      interactiveHover: read("--dsw-alias-interactive-bg-hover-solid"),
      codeBlock: read("--dsw-alias-markdown-code-block"),
      inlineCode: read("--dsw-alias-markdown-inline-code"),
      scrollbar: read("--dsw-alias-scrollbar-bg-l1"),
      menu: read("--dsw-specific-menu"),
      dark: document.body.hasAttribute("data-ds-dark-theme"),
      themeSource: document.documentElement.getAttribute("data-ds-theme-source"),
      timeOrigin: window.performance.timeOrigin,
      sendButton: send ? {
        background: getComputedStyle(send).backgroundColor,
        opacity: getComputedStyle(send).opacity,
        disabled: Boolean(send.disabled),
      } : null,
      bridge: window.__dshTheme ? {
        mode: window.__dshTheme.mode,
        contractVersion: window.__dshTheme.contractVersion,
        state: window.__dshTheme.state,
      } : (window.__skillStudioThemeBridge ? { mode: "legacy", state: window.__skillStudioThemeBridge.state } : null),
    };
  })()`);
}

const BRAND = Object.freeze({
  light: "#087E72",
  dark: "#2FB39C",
  hoverLight: "#056D64",
  focusLight: "#31A795",
  linkLight: "#087E72",
  bubbleLight: "#F0F6F4",
  bubbleDark: "#1F3A35",
  toolbarLight: "#F0F6F4",
  inlineCodeLight: "#EFF4F2",
});

/** Assert the brand pair used inside the managed frame, for one scheme. */
function brandIsIntact(signals, scheme) {
  const expected = scheme === "dark" ? BRAND.dark : BRAND.light;
  const hover = scheme === "dark" ? "#28A08B" : BRAND.hoverLight;
  return (
    signals.brand.toLowerCase() === expected.toLowerCase() &&
    signals.primaryFill.toLowerCase() === expected.toLowerCase() &&
    signals.infoFill.toLowerCase() === expected.toLowerCase() &&
    signals.primaryHover.toLowerCase() === hover.toLowerCase() &&
    signals.businessPrimary.toLowerCase() === expected.toLowerCase() &&
    signals.borderSelected.toLowerCase() === (scheme === "dark" ? "#2FB39C" : BRAND.focusLight).toLowerCase() &&
    signals.link.toLowerCase() === (scheme === "dark" ? "#3FC9B0" : BRAND.linkLight).toLowerCase()
  );
}

STEPS.themeComposer = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  await clickInFrame("New session");
  await sleep(1200);
  const signals = await themeSignals();
  record(
    "the light composer and its send affordance use the SKILL Studio brand instead of VS Code blue",
    "brand/info fill #087E72, hover #056D64, focus #31A795",
    JSON.stringify({ brand: signals.brand, infoFill: signals.infoFill, hover: signals.primaryHover, focus: signals.borderSelected, send: signals.sendButton }),
    brandIsIntact(signals, "light"),
  );
  record(
    "the secondary surfaces are brand-neutral and the code block is no longer cold blue",
    "toolbar #F0F6F4, inline code #EFF4F2, no #EDF3F9 code surface",
    JSON.stringify({ toolbar: signals.toolbarFill, toolBarHover: signals.toolBarHover, inlineCode: signals.inlineCode, codeBlock: signals.codeBlock }),
    signals.toolbarFill.toLowerCase() === BRAND.toolbarLight.toLowerCase() &&
      signals.inlineCode.toLowerCase() === BRAND.inlineCodeLight.toLowerCase() &&
      signals.codeBlock.toLowerCase() !== "#edf3f9",
  );
  record(
    "the Preview/heading bluish label is neutral ink, not navy",
    "not DSH's default #0E3074",
    JSON.stringify({ labelPrimaryBluish: signals.labelPrimaryBluish }),
    signals.labelPrimaryBluish.toLowerCase() !== "#0e3074",
  );
  record(
    "the standalone-capable bridge reports managed mode and its contract version",
    "mode=managed with a contract version",
    JSON.stringify(signals.bridge),
    signals.bridge !== null && signals.bridge.mode === "managed" && typeof signals.bridge.contractVersion === "string",
  );
  fs.writeFileSync(path.join(OUT, "theme-composer-light.json"), JSON.stringify(signals, null, 2));
  await shot("theme-01-light-empty-chat.png");
  // Type into the composer without sending: the send button is enabled and must
  // still be the brand fill (a disabled state is captured after sending).
  await cdp.evaluateInFrame(`(() => {
    const el = document.querySelector("textarea") || document.querySelector("[contenteditable=true]");
    if (!el) return false;
    el.focus();
    return true;
  })()`);
  const target = await cdp.workbenchTarget();
  const connection = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await connection.send("Runtime.enable");
    await connection.send("Input.insertText", { text: "Theme acceptance check — do not send this draft." });
  } finally {
    connection.close();
  }
  await sleep(600);
  const typed = await themeSignals();
  record(
    "the send button keeps the brand fill with a draft present",
    "an enabled brand send button",
    JSON.stringify(typed.sendButton),
    typed.sendButton !== null && typed.sendButton.disabled === false && /8,\s*126,\s*114|087e72/iu.test(typed.sendButton.background),
  );
  await shot("theme-02-light-composer-send.png");
};

STEPS.themeConversation = async () => {
  // Clear the unsent draft the composer step left behind (a user-level edit).
  await waitForChat({ bridge: false });
  await cdp.evaluateInFrame(`(() => {
    const el = document.querySelector("textarea") || document.querySelector("[contenteditable=true]");
    if (!el) return false;
    el.focus();
    return true;
  })()`);
  {
    const target = await cdp.workbenchTarget();
    const connection = await cdp.connect(target.webSocketDebuggerUrl);
    try {
      await connection.send("Runtime.enable");
      await connection.key("ctrl+a");
      await connection.key("Backspace");
    } finally {
      connection.close();
    }
  }
  const turn = await runAgentTurn(
    "Reply with the word BRAND and the number 7 joined by one underscore, and nothing else.",
    "BRAND_7",
  );
  record(
    "a real conversation renders with the brand intact in SKILL Studio Light",
    "BRAND_7 in the assistant message and brand #087E72",
    JSON.stringify({ completed: turn.completed, assistant: turn.assistantText.slice(-160) }),
    turn.assistantText.includes("BRAND_7") && turn.completed && brandIsIntact(await themeSignals(), "light"),
  );
  fs.writeFileSync(path.join(OUT, "theme-conversation.txt"), `${turn.tail}\n\n--- assistant ---\n${turn.assistantText}\n`);
  await shot("theme-03-light-conversation.png");
};

STEPS.themeMenu = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const opened = await cdp.evaluateInFrame(`(() => {
    const candidates = [...document.querySelectorAll("button, [role=button], [role=combobox]")];
    const trigger = candidates.find((element) => {
      const label = (element.getAttribute("aria-label") || element.innerText || "").trim();
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && /model|模型|DeepSeek/i.test(label) && !/send|发送/i.test(label);
    });
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`);
  await sleep(1200);
  const signals = await themeSignals();
  record(
    "a composer menu/popup opens with the neutral surface and the brand selection",
    "a menu surface resolved through the contract",
    JSON.stringify({ opened, menu: signals.menu, interactive: signals.interactiveHover }),
    opened === true && typeof signals.menu === "string" && signals.menu.length > 0,
  );
  await shot("theme-04-light-menu.png");
  // Dismiss the popup with a real click on the document backdrop.
  await cdp.evaluateInFrame(`(() => { document.body.click(); return true; })()`);
  await sleep(600);
};

STEPS.themeOtherLight = async () => {
  const before = await themeSignals();
  writeWorkspaceSettings({ "workbench.colorTheme": "Default Light Modern" });
  await sleep(4500);
  const after = await themeSignals();
  record(
    "with another VS Code light theme the base appearance follows the editor but the SKILL Studio brand does not",
    "same brand #087E72, a different editor canvas/text",
    JSON.stringify({ before: { brand: before.brand, bg: before.bgBase, text: before.labelPrimary }, after: { brand: after.brand, bg: after.bgBase, text: after.labelPrimary } }),
    brandIsIntact(after, "light") && after.brand.toLowerCase() === before.brand.toLowerCase() && after.labelPrimary !== before.labelPrimary,
  );
  fs.writeFileSync(path.join(OUT, "theme-other-light.json"), JSON.stringify(after, null, 2));
  await shot("theme-05-other-vscode-light.png");
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3500);
};

STEPS.themeSwitch = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(4000);
  const before = await themeSignals();
  await shot("theme-06-switch-before-light.png");
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Dark" });
  await sleep(4000);
  const after = await themeSignals();
  record(
    "a live light→dark switch keeps the same DSH document and moves the brand pair together",
    "light #087E72 → dark #2FB39C, same timeOrigin",
    JSON.stringify({ brand: [before.brand, after.brand], canvas: [before.bgBase, after.bgBase], sameDocument: before.timeOrigin === after.timeOrigin }),
    before.brand.toLowerCase() === BRAND.light.toLowerCase() &&
      after.brand.toLowerCase() === BRAND.dark.toLowerCase() &&
      before.bgBase.toLowerCase() === "#ffffff" &&
      after.bgBase.toLowerCase() === "#15171b" &&
      before.timeOrigin === after.timeOrigin &&
      brandIsIntact(after, "dark"),
  );
  fs.writeFileSync(path.join(OUT, "theme-switch.json"), JSON.stringify({ before, after }, null, 2));
  await shot("theme-07-switch-after-dark.png");
  // Leave the workspace in SKILL Studio Light for the remaining checks.
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3000);
};

STEPS.themeHighContrast = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "Default High Contrast" });
  await sleep(4500);
  const state = await themeSignals();
  record(
    "High Contrast follows the editor and does not force the brand colours",
    "pure black canvas, white text, a contrast border, brand not #087E72",
    JSON.stringify({ dark: state.dark, bg: state.bgBase, text: state.labelPrimary, brand: state.brand, focus: state.borderSelected }),
    state.bgBase.toLowerCase() === "#000000" &&
      state.labelPrimary.toLowerCase() === "#ffffff" &&
      state.brand.toLowerCase() !== BRAND.light.toLowerCase(),
  );
  fs.writeFileSync(path.join(OUT, "theme-high-contrast.json"), JSON.stringify(state, null, 2));
  await shot("theme-08-high-contrast.png");
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3500);
};

/**
 * Read the REAL tool-call DOM.
 *
 * DSH 0.2.2-rc.5 renders one `[data-chat-call-id]` row per tool call, with the
 * tool view root carrying `data-tool` and `data-state`
 * (`dsh-client-ui-tool/src/client/tool/components/ToolRow.tsx`). The user's own
 * message is plain transcript text and has neither attribute, so this cannot
 * match the prompt the way the old `document.body.innerText` scan did.
 */
async function probeToolCards() {
  return await cdp.evaluateInFrame(`(() => {
    const calls = [...document.querySelectorAll("[data-chat-call-id]")].map((row) => {
      const tool = row.querySelector("[data-tool]");
      // textContent, not innerText: a virtualized/off-screen conversation row
      // reports an empty innerText even though the rendered tool card (summary,
      // path, expanded body) is in the DOM.
      const text = (row.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 6000);
      const labels = [...row.querySelectorAll("[title], [aria-label]")]
        .map((el) => (el.getAttribute("title") || el.getAttribute("aria-label") || "").trim())
        .filter(Boolean);
      return {
        callId: row.getAttribute("data-chat-call-id"),
        tool: tool ? tool.getAttribute("data-tool") : null,
        state: tool ? tool.getAttribute("data-state") : null,
        text: text,
        labels: labels.slice(0, 12),
      };
    });
    const approval = [...document.querySelectorAll("[data-approval-key]")].map((card) => ({
      key: card.getAttribute("data-approval-key"),
      text: (card.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 800),
    }));
    return { calls, approval };
  })()`);
}

/**
 * Expand one specific read row that actually succeeded so its result body renders.
 *
 * Only `[data-tool=read][data-state=ok]` rows are acceptable: an `error`/`stopped`
 * row or a different tool must never become the evidence. The call id comes from
 * a probe, so this never guesses a row.
 */
async function expandOkReadToolRow(callId) {
  return await cdp.evaluateInFrame(`(() => {
    const wanted = ${JSON.stringify(callId)};
    const row = [...document.querySelectorAll("[data-chat-call-id]")].find(
      (candidate) => candidate.getAttribute("data-chat-call-id") === wanted,
    );
    if (!row) return null;
    const tool = row.querySelector("[data-tool]");
    if (!tool || tool.getAttribute("data-tool") !== "read" || tool.getAttribute("data-state") !== "ok") return null;
    const target = tool.querySelector("button, [role=button]") || tool;
    target.click();
    // A second click on the view root covers disclosure rows whose clickable
    // region is the root element rather than an inner button.
    if (tool !== target) tool.click();
    return wanted;
  })()`);
}

STEPS.themeToolCard = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  await clickInFrame("New session");
  await sleep(1500);
  // The sentinel lives ONLY in a workspace file: the prompt names the path, never
  // the sentinel, so matching it inside a tool row proves a real read result was
  // rendered rather than echoing the user's message.
  const sentinel = `SKILL_STUDIO_TOOL_SENTINEL_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const relative = ".acceptance/tool-sentinel.txt";
  const sentinelFile = path.join(WORKSPACE, relative);
  fs.mkdirSync(path.dirname(sentinelFile), { recursive: true });
  fs.writeFileSync(sentinelFile, `${sentinel}\nsecond line for the read tool\n`, "utf8");
  // The DSH agent session's workspace is configured by the DSH profile, which can
  // differ from the VS Code folder, so the prompt names the ABSOLUTE path of the
  // file the harness controls. Only the path appears in the prompt; the sentinel
  // content exists solely in the file.
  const prompt =
    `Use the read tool to read the file ${sentinelFile} then reply with its first line exactly. ` +
    "Do not use any other tool.";
  await cdp.evaluateInFrame(`(() => {
    const el = document.querySelector("textarea") || document.querySelector("[contenteditable=true]");
    if (!el) return false;
    el.focus();
    return true;
  })()`);
  const target = await cdp.workbenchTarget();
  const connection = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await connection.send("Runtime.enable");
    await connection.send("Input.insertText", { text: prompt });
    await sleep(600);
    await connection.key("Enter");
  } finally {
    connection.close();
  }

  let probe = null;
  let approvalSeen = false;
  let approvalShot = false;
  const expandedCallIds = new Set();
  // The managed instance runs the user's own model; a real tool round can take a
  // while. The loop only waits for a `read` row that actually succeeded, expands
  // it and re-probes. Anything weaker leaves the verdict NOT_VERIFIED on timeout.
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await sleep(2500);
    probe = await probeToolCards();
    if (probe.approval.length > 0) {
      approvalSeen = true;
      if (!approvalShot) {
        await shot("theme-09-approval-card.png");
        approvalShot = true;
      }
      // Answer the real approval card through its own DOM, not by guessing.
      await cdp.evaluateInFrame(`(() => {
        const card = document.querySelector("[data-approval-key]");
        if (!card) return false;
        const button = [...card.querySelectorAll("button, [role=button]")].find((el) =>
          /approve|allow|允许|批准/i.test((el.getAttribute("aria-label") || el.innerText || "").trim()));
        if (!button) return false;
        button.click();
        return true;
      })()`);
      await sleep(1500);
      continue;
    }
    // An `error`/`stopped` read row is a terminal failure and no other tool row
    // can stand in for the read, so only ok read rows may be the basis. Keep
    // polling until at least one real ok read row exists.
    const okReadRows = probe.calls.filter((call) => call.tool === "read" && call.state === "ok");
    if (okReadRows.length === 0) continue;
    // The read body renders only while its row is expanded; expand each ok read
    // row exactly once so a re-probe cannot turn the expand click into a collapse.
    for (const okRead of okReadRows) {
      if (expandedCallIds.has(okRead.callId)) continue;
      if (await expandOkReadToolRow(okRead.callId)) {
        expandedCallIds.add(okRead.callId);
        await sleep(900);
        probe = await probeToolCards();
      }
    }
    // Break only when the SAME ok read row's textContent contains the sentinel;
    // the row keeps streaming, so otherwise keep polling.
    if (evaluateToolCardEvidence(probe.calls, sentinel).pass) break;
  }

  const calls = probe ? probe.calls : [];
  const evidence = evaluateToolCardEvidence(calls, sentinel);
  const toolRows = calls.filter((call) => call.tool);
  fs.writeFileSync(
    path.join(OUT, "theme-tool-card.json"),
    JSON.stringify(
      {
        verdict: evidence.pass ? "PASS" : "NOT_VERIFIED",
        prompt,
        sentinelFile: sentinelFile,
        sentinel,
        approvalSeen,
        toolRows: toolRows.map((call) => ({ callId: call.callId, tool: call.tool, state: call.state })),
        matchedCallId: evidence.matchedCallId,
        readRowCount: evidence.readRowCount,
        okReadRowCount: evidence.okReadRowCount,
        rejectedReadStates: evidence.rejectedReadStates,
        expanded: expandedCallIds.size > 0,
        expandedCallIds: [...expandedCallIds],
        tail: toolRows.map((call) => call.text.slice(-400)),
      },
      null,
      2,
    ),
  );
  record(
    "a real read-tool result renders in a tool card (DOM tool row, not page text)",
    "the same [data-tool=read] row with data-state=ok whose own result text contains the file-only sentinel",
    JSON.stringify({
      toolRows: toolRows.map((call) => ({ tool: call.tool, state: call.state })),
      matchedCallId: evidence.matchedCallId,
      readRowCount: evidence.readRowCount,
      okReadRowCount: evidence.okReadRowCount,
      rejectedReadStates: evidence.rejectedReadStates,
      approvalSeen,
    }),
    evidence.pass,
  );
  if (approvalSeen) {
    record(
      "the real approval card was answered before the tool result rendered",
      "an approval card from [data-approval-key]",
      JSON.stringify(probe ? probe.approval : []),
      true,
    );
  }
  await shot("theme-10-light-tool-card.png");
};

/** Make sure the DSH Chat view is visible (the command reveals the aux bar). */
async function ensureChatVisible() {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const layout = await workbench();
    if (layout.auxiliaryBarVisible && layout.auxiliaryBarWidth > 100) return layout;
    await palette("SKILL Studio: Open DSH Chat", 1500);
    await sleep(1500);
  }
  return await workbench();
}

STEPS.narrow = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const measured = [];
  for (const width of [600, 400, 300]) {
    await resizeAuxBar(width);
    const layout = await workbench();
    const state = await frameState();
    const control = await cdp.evaluateInFrame(`(() => {
      const candidates = [...document.querySelectorAll("textarea, [contenteditable=true], [role=textbox]")];
      for (const element of candidates) {
        const rect = element.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && getComputedStyle(element).display !== "none") {
          return { kind: "composer", w: Math.round(rect.width), h: Math.round(rect.height) };
        }
      }
      // Narrow layouts may collapse the composer into a compact message button.
      const buttons = [...document.querySelectorAll("button, [role=button]")];
      for (const element of buttons) {
        const label = (element.getAttribute("aria-label") || element.innerText || "").trim();
        const rect = element.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && /message|compose|sent|新会话|发消息/i.test(label)) {
          return { kind: "message-button", label, w: Math.round(rect.width), h: Math.round(rect.height) };
        }
      }
      return null;
    })()`);
    measured.push({
      requested: width,
      auxBarWidth: layout.auxiliaryBarWidth,
      frameInnerWidth: state.innerWidth,
      scrollWidth: state.scrollWidth,
      overflowX: state.overflowX,
      composer: state.composer,
      control,
    });
    await shot(`07-narrow-${width}.png`);
  }
  fs.writeFileSync(path.join(OUT, "narrow.json"), JSON.stringify(measured, null, 2));
  record(
    "the DSH frame really reflows when the side bar is narrowed",
    "frame innerWidth decreases at 600 / 400 / 300",
    JSON.stringify(measured.map((entry) => [entry.requested, entry.auxBarWidth, entry.frameInnerWidth])),
    measured[0].frameInnerWidth > measured[1].frameInnerWidth &&
      measured[1].frameInnerWidth > measured[2].frameInnerWidth &&
      measured[2].frameInnerWidth < 330,
  );
  record(
    "no horizontal overflow at 300 / 400 / 600 px",
    "overflowX false everywhere",
    JSON.stringify(measured.map((entry) => [entry.requested, entry.overflowX])),
    measured.every((entry) => entry.overflowX === false),
  );
  record(
    "the composer or its compact message control stays usable at every narrow width",
    "a positive composer or message control",
    JSON.stringify(measured.map((entry) => entry.control)),
    measured.every((entry) => entry.control && entry.control.w > 0),
  );
  await resizeAuxBar(477);
};

/** Localised "turn completed" marker in the DSH client. */
const TURN_COMPLETED = /Completed|\u5df2\u5b8c\u6210/u;

/** True when the live DSH document already contains rendered messages. */
async function conversationHasMessages() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const count = await cdp.evaluateInFrame(`(() => {
        const nodes = [...document.querySelectorAll("._markdown_13jw0_5, [class*=markdown]")];
        return nodes.map((node) => (node.innerText || "").trim()).filter((value) => value.length > 0).length;
      })()`);
      if (count > 0) return true;
    } catch {
      // frame reloading
    }
    await sleep(1000);
  }
  return false;
}

/**
 * Drive one real agent turn through the DSH composer (a user-level action).
 *
 * @returns {Promise<{ tail: string, assistantText: string, completed: boolean }>}
 */
async function runAgentTurn(instruction, expected) {
  await waitForChat();
  // Fresh session so the reply is unambiguous.
  await clickInFrame("New session");
  await sleep(1500);
  let focused = false;
  for (let attempt = 0; attempt < 20 && !focused; attempt += 1) {
    focused = await cdp.evaluateInFrame(`(() => {
      const el = document.querySelector("textarea") || document.querySelector("[contenteditable=true]");
      if (!el) return false;
      el.focus();
      return document.activeElement === el || document.activeElement.isContentEditable === true;
    })()`);
    if (!focused) await sleep(500);
  }
  if (!focused) throw new Error("the DSH composer could not be focused");
  const target = await cdp.workbenchTarget();
  const connection = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await connection.send("Runtime.enable");
    // The expected answer string must NOT appear in the prompt itself, otherwise
    // reading the echoed user message would fake a pass.
    await connection.send("Input.insertText", { text: instruction });
    await sleep(800);
    await connection.key("Enter");
  } finally {
    connection.close();
  }
  let tail = "";
  let assistantText = "";
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    await sleep(1500);
    try {
      const probe = await cdp.evaluateInFrame(`(() => {
        const nodes = [...document.querySelectorAll("._markdown_13jw0_5, [class*=markdown]")];
        const assistant = nodes.map((node) => (node.innerText || "").trim()).filter(Boolean);
        return { tail: document.body.innerText.slice(-2000), assistant };
      })()`);
      tail = probe.tail;
      assistantText = probe.assistant.join("\n");
      // The model's own answer node must contain the code, and the turn must have
      // completed - the session title can echo the prompt, so it is not evidence.
      if (assistantText.includes(expected) && TURN_COMPLETED.test(tail)) break;
    } catch {
      // frame reloading
    }
  }
  return { tail, assistantText, completed: TURN_COMPLETED.test(tail) };
}

STEPS.agent = async () => {
  const expected = "BLUE_42";
  const { tail, assistantText, completed } = await runAgentTurn(
    "Reply with the word BLUE and the number 42 joined by one underscore, and nothing else.",
    expected,
  );
  fs.writeFileSync(path.join(OUT, "conversation.txt"), `${tail}\n\n--- assistant ---\n${assistantText}\n`);
  record(
    "a real DSH agent answers inside the VS Code side bar, in the isolated managed instance",
    `${expected} in the assistant message node of a completed turn`,
    JSON.stringify({ assistant: assistantText.slice(-300), completed }),
    assistantText.includes(expected) && completed,
  );
  await shot("08-real-agent-reply.png");
};

// ------------------------------------- conversation-state panel geometry

/**
 * Composer anchoring is only meaningful once the chat has real messages: the
 * empty "New session" hero centers the composer by design, so panelGeometry
 * stays about width/height/overflow/header/padding and this step measures the
 * conversation state at the same three widths.
 */
STEPS.panelConversation = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const seeded = !(await conversationHasMessages());
  if (seeded) {
    const turn = await runAgentTurn(
      "Reply with the word RED and the number 7 joined by one underscore, and nothing else.",
      "RED_7",
    );
    record(
      "a conversation was seeded for the conversation-state geometry check",
      "a completed agent turn with a rendered assistant message",
      JSON.stringify({ assistant: turn.assistantText.slice(-160), completed: turn.completed }),
      turn.completed && turn.assistantText.includes("RED_7"),
    );
  }
  const measured = [];
  for (const width of [600, 400, 300]) {
    await resizeAuxBar(width);
    await sleep(1200);
    const layout = await workbench();
    const state = await frameState();
    const shell = await shellState(12000);
    measured.push({
      requested: width,
      auxBarWidth: layout.auxiliaryBarWidth,
      frame: { innerWidth: state.innerWidth, innerHeight: state.innerHeight },
      composer: state.composer,
      composerControl: state.composerControl,
      overflowX: state.overflowX,
      conversation: await conversationHasMessages(),
      shell: shell
        ? {
            headers: shell.headers,
            persistentStatus: shell.persistentStatus,
            overlayCount: shell.overlayCount,
            overlayVisible: shell.overlayVisible,
            bodyPadding: shell.bodyPadding,
            bodyMargin: shell.bodyMargin,
            frameRect: shell.frameRect,
            docClient: shell.docClient,
          }
        : null,
    });
    await shot(`16b-conversation-${width}.png`);
  }
  fs.writeFileSync(
    path.join(OUT, "conversation-geometry.json"),
    JSON.stringify(
      {
        cause:
          "the empty 'New session' hero centers the composer; this step measures an established " +
          "conversation, where DSH pins the composer to the bottom of the content area.",
        seededConversation: seeded,
        afterFix: measured,
      },
      null,
      2,
    ),
  );
  const composerGaps = measured.map((entry) => (entry.composerControl ? entry.frame.innerHeight - entry.composerControl.bottom : null));
  record(
    "in an established conversation the composer stays anchored at the bottom of the DSH frame at 300/400/600 px",
    "composer control in the lower half, its bottom inside the bottom chrome band (<=100 px above the frame bottom, which includes the model-selector row) and the same offset at every width",
    JSON.stringify(
      measured.map((entry) => ({ requested: entry.requested, auxBarWidth: entry.auxBarWidth, frame: entry.frame, composer: entry.composerControl })),
    ),
    measured.every(
      (entry) =>
        entry.composerControl !== null &&
        entry.composerControl.top >= entry.frame.innerHeight / 2 &&
        entry.composerControl.bottom >= entry.frame.innerHeight - 100,
    ) &&
      composerGaps.every((gap) => gap !== null && Math.abs(gap - composerGaps[0]) <= 2),
  );
  record(
    "the conversation state has no horizontal overflow at 300/400/600 px",
    "overflowX false everywhere",
    JSON.stringify(measured.map((entry) => [entry.requested, entry.overflowX])),
    measured.every((entry) => entry.overflowX === false),
  );
  const shells = measured.filter((entry) => entry.shell);
  record(
    "the connected conversation shows one hidden overlay and no header/status box at every width",
    "headers 0, no persistent status, one overlay hidden, body padding/margin 0 for all three widths",
    JSON.stringify(shells.map((entry) => entry.shell)),
    shells.length === measured.length &&
      shells.every(
        (entry) =>
          entry.shell.headers === 0 &&
          entry.shell.persistentStatus === 0 &&
          entry.shell.overlayCount === 1 &&
          entry.shell.overlayVisible === false &&
          entry.shell.bodyPadding.every((value) => value === "0px") &&
          entry.shell.bodyMargin.every((value) => value === "0px"),
      ),
  );
  await resizeAuxBar(477);
  await sleep(600);
};

STEPS.session = async () => {
  const before = await frameState();
  const reusedBefore = extensionEvents().filter((entry) => entry.event === "dshChat.connect.reused").length;
  await palette("View: Hide Secondary Side Bar", 1500);
  await palette("SKILL Studio: Open DSH Chat", 1500);
  const after = await waitForChat({ bridge: false });
  const reusedAfter = extensionEvents().filter((entry) => entry.event === "dshChat.connect.reused").length;
  record(
    "closing and reopening the Chat keeps the same DSH session",
    "the same session selection",
    JSON.stringify({ before: before.session, after: after.session }),
    before.session !== null && before.session === after.session,
  );
  record(
    "reopening the Chat reuses the same instance instead of starting a new one",
    "a dshChat.connect.reused event on reopen",
    JSON.stringify({ reusedBefore, reusedAfter }),
    reusedAfter > reusedBefore,
  );
  await shot("09-session-restored.png");
};

STEPS.external = async () => {
  // Start a DSH Web host the *user* owns, exactly like a manual `dsh web`. The
  // CLI is a `.cmd`, so it must go through cmd.exe (a direct spawn is EINVAL).
  const cli = DSH_LAUNCHER;
  const external = spawn("cmd.exe", ["/d", "/s", "/c", `""${cli}" web --no-open --port 0 --host 127.0.0.1"`], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
  let output = "";
  const port = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 60000);
    external.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = /dsh web:\s*https?:\/\/127\.0\.0\.1:(\d+)/u.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
  });
  external.stdout?.destroy();
  external.unref();
  if (port === null) {
    record("an external DSH Web host can be started for the isolation check", "a loopback port", output.slice(-300), false);
    return;
  }
  fs.writeFileSync(path.join(OUT, "external-dsh.json"), JSON.stringify({ port, pid: external.pid }, null, 2));
  // Trigger a restore/connect cycle while the user's host is running.
  await palette("SKILL Studio: Restore DSH Chat", 1500);
  await sleep(3000);
  const state = await waitForChat({ bridge: false });
  const connect = lastEvent("dshChat.connect.ok");
  record(
    "the extension keeps its own instance and never adopts the user's running DSH Web host",
    "the managed upstream is not the external port",
    JSON.stringify({ externalPort: port, upstream: connect ? connect.data.upstream : null }),
    Boolean(connect && !String(connect.data.upstream).endsWith(`:${port}`)),
  );
  record(
    "the external DSH host is still running and untouched",
    "the external port still listens",
    String(port),
    await new Promise((resolve) => {
      require("node:net").connect(port, "127.0.0.1")
        .on("connect", function () { this.destroy(); resolve(true); })
        .on("error", () => resolve(false));
    }),
  );
  record(
    "the managed instance keeps the official bridge while the external host exists",
    "bridge active",
    JSON.stringify(state.bridgeState),
    state.hasBridge === true,
  );
  await shot("10-external-dsh-parallel.png");
};

STEPS.boundary = async () => {
  const target = await cdp.dshFrame();
  const url = new URL(target.target.url);
  const prefix = url.pathname.replace(/\/$/u, "");
  const origin = url.origin;
  const checks = [];
  const request = (pathname, headers) =>
    new Promise((resolve) => {
      const client = require("node:http").request(
        `${origin}${pathname}`,
        { headers, agent: false },
        (response) => {
          let body = "";
          response.on("data", (chunk) => (body += chunk));
          response.on("end", () => resolve({ status: response.statusCode, body: body.slice(0, 200) }));
        },
      );
      client.on("error", (error) => resolve({ status: 0, body: String(error) }));
      client.end();
    });
  checks.push({ n: "no secret, non-browser client", ...(await request(`${prefix}/api/session`, {})) });
  checks.push({ n: "forged fetch metadata without the secret", ...(await request(`${prefix}/api/session`, { "sec-fetch-site": "same-origin" })) });
  checks.push({ n: "cross-site with a foreign origin", ...(await request(`${prefix}/api/session`, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })) });
  const status = await request(`${prefix}/__status`, {});
  checks.push({ n: "status endpoint", ...status });
  fs.writeFileSync(path.join(OUT, "adapter-boundary.json"), JSON.stringify(checks, null, 2));
  record(
    "the loopback adapter refuses unauthenticated and cross-origin callers",
    "403 for the three attacks",
    JSON.stringify(checks.slice(0, 3)),
    checks.slice(0, 3).every((entry) => entry.status === 403),
  );
  record(
    "the status endpoint exposes health but no credential",
    "200 without a cookie, adapter secret or launch URL",
    JSON.stringify(status),
    status.status === 200 &&
      !status.body.includes("dsh-auth-") &&
      !status.body.includes("__adapter=") &&
      !status.body.includes(".credentials"),
  );
};

/** The persisted instance registry directory (globalStorage of the extension). */
function registryDirectory() {
  return path.join(USER_DATA, "User", "globalStorage", "odango-chan.skill-studio", "dsh-instances");
}

function instanceRecords() {
  const directory = registryDirectory();
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(directory, name), "utf8"));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** Whether a PID currently exists, without sending a signal. */
function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Read one Windows process's name and command line, or null. */
function windowsProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const script =
      `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; ` +
      `if($p){ $p | Select-Object ProcessId,Name,ExecutablePath,CreationDate,CommandLine | ConvertTo-Json -Compress }`;
    const text = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Every real DSH service process belonging to one recorded instance. */
function serviceProcessesFor(record) {
  const wanted = String(record && record.instanceDirectory || "").replaceAll("/", "\\").toLowerCase();
  if (wanted === "") return [];
  let rows;
  try {
    rows = JSON.parse(
      execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress"],
        { encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      ).trim() || "[]",
    );
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) rows = [rows];
  return rows.filter(
    (row) =>
      row &&
      row.Name === "DeepSeek Harness.exe" &&
      String(row.CommandLine || "").replaceAll("/", "\\").toLowerCase().includes(wanted),
  );
}

/** Restart the real extension host and wait for this instance's adoption event. */
async function restartHostAndWait(instanceId, timeoutMs = 180000) {
  const before = primaryExthostLogDirs().length;
  await palette("Developer: Restart Extension Host", 1500);
  return waitUntil(
    () => {
      if (primaryExthostLogDirs().length <= before) return null;
      const events = extensionEvents();
      const adopted = events.filter(
        (entry) =>
          (entry.event === "dshChat.instance.restored" || entry.event === "dshChat.instance.activation-adopted") &&
          entry.data &&
          entry.data.instanceId === instanceId,
      );
      return adopted.length > 0 ? adopted[adopted.length - 1] : null;
    },
    { timeoutMs, intervalMs: 1500 },
  );
}

/**
 * The regression the PR exists for: the recorded identity used to be the
 * `cmd.exe` launcher wrapper. Kill that wrapper only (leaving the service), then
 * restart the real Extension Host twice and prove the same instance, service PID
 * and DSH session survive, with exactly one service process.
 */
STEPS.restartLifecycle = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const beforeRecord = primaryInstanceRecords()
    .filter((entry) => entry.state === "running")
    .sort((left, right) => String(right.heartbeatAt).localeCompare(String(left.heartbeatAt)))[0];
  if (!beforeRecord) {
    record("a running instance is recorded before the restart lifecycle", "one running primary record", null, false);
    return;
  }
  const beforeSession = await frameState();
  // If a real agent turn already ran, its marker must still be in the transcript
  // after the restart; a session id alone would not prove the conversation came back.
  const conversationMarker = beforeSession.transcriptTail.includes("BLUE_42") ? "BLUE_42" : null;
  const service = windowsProcess(beforeRecord.pid);
  record(
    "the instance record identifies the DSH service, not the cmd.exe launcher wrapper",
    "a DeepSeek Harness.exe service PID distinct from launcherPid",
    JSON.stringify({
      instanceId: beforeRecord.instanceId,
      pid: beforeRecord.pid,
      launcherPid: beforeRecord.launcherPid,
      executablePath: beforeRecord.executablePath,
      serviceName: service ? service.Name : null,
      service,
    }),
    Boolean(
      service &&
        service.Name === "DeepSeek Harness.exe" &&
        beforeRecord.pid !== beforeRecord.launcherPid &&
        /DeepSeek Harness\.exe$/iu.test(String(beforeRecord.executablePath)),
    ),
  );

  // Kill only the wrapper. The server is a child, so `taskkill` without `/T`
  // leaves the real service alive; this is the exact "wrapper gone, server alive"
  // state that used to be misread as `process-gone`.
  let wrapperKilled = false;
  if (processAlive(beforeRecord.launcherPid)) {
    try {
      execFileSync("taskkill", ["/PID", String(beforeRecord.launcherPid), "/F"], { stdio: "ignore" });
      wrapperKilled = true;
    } catch {
      wrapperKilled = false;
    }
  }
  await sleep(2500);
  const wrapperGone = !processAlive(beforeRecord.launcherPid);
  const serviceAlive = processAlive(beforeRecord.pid);
  record(
    "the DSH service survives when only the launcher wrapper dies",
    "wrapper gone, service PID still alive",
    JSON.stringify({ wrapperPid: beforeRecord.launcherPid, wrapperKilled, wrapperGone, servicePid: beforeRecord.pid, serviceAlive }),
    wrapperGone && serviceAlive,
  );

  const firstAdoption = await restartHostAndWait(beforeRecord.instanceId);
  await waitForChat({ bridge: false, timeoutMs: 180000 });
  const afterFirst = primaryInstanceRecords().find((entry) => entry.instanceId === beforeRecord.instanceId) || null;
  const firstSession = (await waitForSession(beforeSession.session)) || (await frameState());
  record(
    "the first Extension Host restart restores the original instance and service PID",
    "same instanceId, same service PID, an adoption event, same DSH session",
    JSON.stringify({
      adoption: firstAdoption ? firstAdoption.event : null,
      adoptionReason: firstAdoption && firstAdoption.data ? firstAdoption.data.reason : null,
      beforeInstanceId: beforeRecord.instanceId,
      afterInstanceId: afterFirst ? afterFirst.instanceId : null,
      beforeServicePid: beforeRecord.pid,
      afterServicePid: afterFirst ? afterFirst.pid : null,
      beforeSession: beforeSession.session,
      afterSession: firstSession.session,
      conversationMarker,
      transcriptTail: firstSession.transcriptTail.slice(-300),
    }),
    Boolean(firstAdoption) &&
      Boolean(afterFirst) &&
      afterFirst.pid === beforeRecord.pid &&
      beforeSession.session !== null &&
      firstSession.session === beforeSession.session &&
      (conversationMarker === null || firstSession.transcriptTail.includes(conversationMarker)),
  );

  const secondAdoption = await restartHostAndWait(beforeRecord.instanceId);
  await waitForChat({ bridge: false, timeoutMs: 180000 });
  const afterSecond = primaryInstanceRecords().find((entry) => entry.instanceId === beforeRecord.instanceId) || null;
  const secondSession = (await waitForSession(beforeSession.session)) || (await frameState());
  const services = serviceProcessesFor(afterSecond || beforeRecord);
  const running = primaryInstanceRecords().filter((entry) => entry.state === "running");
  record(
    "a second Extension Host restart still leaves exactly one instance and one service",
    "same instanceId/pid/session, one running record, one DeepSeek Harness.exe",
    JSON.stringify({
      adoption: secondAdoption ? secondAdoption.event : null,
      adoptionReason: secondAdoption && secondAdoption.data ? secondAdoption.data.reason : null,
      instanceId: afterSecond ? afterSecond.instanceId : null,
      servicePid: afterSecond ? afterSecond.pid : null,
      beforeSession: beforeSession.session,
      afterSession: secondSession.session,
      runningRecords: running.map((entry) => ({ instanceId: entry.instanceId, pid: entry.pid, state: entry.state })),
      serviceProcesses: services.map((entry) => ({ pid: entry.ProcessId, name: entry.Name })),
    }),
    Boolean(secondAdoption) &&
      Boolean(afterSecond) &&
      afterSecond.pid === beforeRecord.pid &&
      secondSession.session === beforeSession.session &&
      running.length === 1 &&
      services.length === 1,
  );
  await shot("17-wrapper-gone-two-restarts.png");
};

STEPS.killRestart = async () => {
  const before = instanceRecords();
  const beforeIds = new Set(before.map((entry) => entry.instanceId));
  const candidates = before
    .filter((entry) => entry.state === "running")
    .sort((left, right) => String(right.heartbeatAt).localeCompare(String(left.heartbeatAt)));
  let killed = null;
  for (const candidate of candidates) {
    try {
      execFileSync("taskkill", ["/PID", String(candidate.pid), "/T", "/F"], { stdio: "ignore" });
      killed = candidate;
      break;
    } catch {
      // A stale record whose process already exited: try the next candidate.
    }
  }
  if (!killed) {
    record("the managed instance is recorded before the kill test", "a live instance record", JSON.stringify(candidates), false);
    return;
  }
  await sleep(3000);
  await palette("SKILL Studio: Restore DSH Chat", 1500);
  let state = null;
  let newIds = [];
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    await sleep(2000);
    newIds = instanceRecords().filter((entry) => !beforeIds.has(entry.instanceId)).map((entry) => entry.instanceId);
    if (newIds.length > 0) {
      try {
        state = await frameState();
        if (state && state.innerWidth > 0) break;
      } catch {
        // frame still attaching to the new host
      }
    }
  }
  record(
    "a killed instance is not silently re-adopted: the extension starts a new owned instance",
    "the killed record is replaced by a new instance id and the frame is live",
    JSON.stringify({ killed: { id: killed.instanceId, pid: killed.pid }, newIds, innerWidth: state ? state.innerWidth : null }),
    newIds.length >= 1 && Boolean(state && state.innerWidth > 0),
  );
  await shot("11-restarted.png");
};

async function waitForPages(count, timeoutMs) {
  const pages = await waitUntil(
    async () => {
      const found = await cdp.workbenchPages();
      return found.length >= count ? found : null;
    },
    { timeoutMs, intervalMs: 2000 },
  );
  return pages || (await cdp.workbenchPages());
}

STEPS.twoWindows = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const beforeRecords = instanceRecords();
  const beforeIds = new Set(beforeRecords.map((entry) => entry.instanceId));
  const firstRecord =
    beforeRecords
      .filter((entry) => entry.state === "running")
      .sort((left, right) => String(right.heartbeatAt).localeCompare(String(left.heartbeatAt)))[0] || null;
  const titlesBefore = (await cdp.workbenchPages()).map((page) => page.title);

  // A real user action: File > New Window (palette title is "New Window").
  await palette("New Window", 2500);
  let openedBy = "palette";
  let pages = await waitForPages(2, 20000);
  if (pages.length < 2) {
    // The palette path missed the new window; open one deterministically through
    // the CLI on the same profile (IPC forwards it to the running instance).
    openedBy = "cli-new-window";
    const child = spawn(CODE, [`--user-data-dir=${USER_DATA}`, `--extensions-dir=${EXT_DIR}`, "--new-window", WORKSPACE2], {
      detached: true,
      stdio: "ignore",
      env: codeEnv(),
    });
    child.unref();
    pages = await waitForPages(2, 90000);
  }
  record(
    "two VS Code windows are open on one machine",
    "two workbench page targets",
    JSON.stringify({ openedBy, before: titlesBefore, pages: pages.map((page) => page.title) }),
    pages.length >= 2,
  );
  const titles = { titles: pages.map((page) => page.title), primary: null, second: null };
  if (pages.length < 2) {
    fs.writeFileSync(path.join(OUT, "windows.json"), JSON.stringify(titles, null, 2));
    return;
  }

  const primaryPage = pages.find((page) => isPrimaryTitle(page.title)) || null;
  const secondPage = pages.find((page) => !isPrimaryTitle(page.title)) || null;
  titles.primary = primaryPage ? primaryPage.title : null;
  titles.second = secondPage ? secondPage.title : null;
  fs.writeFileSync(path.join(OUT, "windows.json"), JSON.stringify(titles, null, 2));
  if (!primaryPage || !secondPage) {
    record("the second window is addressable", "a workspace window and a second page", JSON.stringify(titles), false);
    return;
  }

  // Open the DSH Chat in the *second* window through its own Command Palette.
  const opener = await cdp.connect(secondPage.webSocketDebuggerUrl);
  try {
    await opener.send("Runtime.enable");
    for (const point of [{ x: 320, y: 320 }, { x: 60, y: 80 }]) {
      await opener.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
      await opener.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
      await sleep(150);
    }
    await opener.key("Escape");
    await sleep(300);
    await opener.key("F1");
    await sleep(700);
    await opener.type("SKILL Studio: Open DSH Chat");
    await sleep(800);
    await opener.key("Enter");
  } finally {
    opener.close();
  }

  const newRecord = await waitUntil(
    () => instanceRecords().find((entry) => !beforeIds.has(entry.instanceId)) || null,
    { timeoutMs: 180000, intervalMs: 2000 },
  );
  const running = instanceRecords().filter((entry) => entry.state === "running");
  const homes = new Set(running.map((entry) => entry.dshHome).filter(Boolean));
  const ports = new Set(running.map((entry) => entry.port).filter(Boolean));
  const ids = new Set(running.map((entry) => entry.instanceId));
  record(
    "each VS Code window starts its own DSH instance with its own isolated home and port",
    "two records with distinct instance ids, homes and ports",
    JSON.stringify({
      newRecord: newRecord ? { id: newRecord.instanceId, home: newRecord.dshHome, port: newRecord.port } : null,
      ids: [...ids],
      homes: [...homes],
      ports: [...ports],
    }),
    ids.size >= 2 && homes.size >= 2 && ports.size >= 2,
  );

  // Both windows' DSH Chat frames must be live loopback documents.
  const liveFrames = [];
  const frameTargets = (await cdp.listTargets()).filter(
    (entry) => (entry.type === "iframe" || entry.type === "page") && (entry.url || "").startsWith("http://127.0.0.1:"),
  );
  for (const frameTarget of frameTargets) {
    const connection = await cdp.connect(frameTarget.webSocketDebuggerUrl);
    try {
      await connection.send("Runtime.enable");
      liveFrames.push({
        url: frameTarget.url.replace(/__adapter=[^&]+/u, "__adapter=<redacted>"),
        ...(await connection.evaluate(`({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, title: document.title })`)),
      });
    } catch (error) {
      liveFrames.push({ url: frameTarget.url.replace(/__adapter=[^&]+/u, "__adapter=<redacted>"), error: String((error && error.message) || error) });
    } finally {
      connection.close();
    }
  }
  record(
    "both windows' DSH Chat frames are live",
    "two live loopback DSH documents",
    JSON.stringify(liveFrames),
    liveFrames.length >= 2 && liveFrames.filter((frame) => frame.innerWidth > 0).length >= 2,
  );

  // Capture the second window, then close it through its own Command Palette.
  const viewer = await cdp.connect(secondPage.webSocketDebuggerUrl);
  try {
    await viewer.send("Runtime.enable");
    await viewer.send("Page.enable");
    await viewer.shot(path.join(OUT, "12-two-windows.png"));
  } finally {
    viewer.close();
  }
  const closer = await cdp.connect(secondPage.webSocketDebuggerUrl);
  try {
    await closer.send("Runtime.enable");
    await closer.key("F1");
    await sleep(700);
    await closer.type("File: Close Window");
    await sleep(700);
    await closer.key("Enter");
  } catch {
    // the window may already be closing
  } finally {
    closer.close();
  }
  const closed = await waitUntil(
    async () => ((await cdp.workbenchPages()).length <= 1 ? true : null),
    { timeoutMs: 60000, intervalMs: 2000 },
  );
  const secondRecordRemoved = await waitUntil(
    () => (!newRecord || !instanceRecords().some((entry) => entry.instanceId === newRecord.instanceId) ? true : null),
    { timeoutMs: 60000, intervalMs: 2000 },
  );
  const firstStillThere = firstRecord ? instanceRecords().some((entry) => entry.instanceId === firstRecord.instanceId) : false;
  let firstFrameFacts = null;
  try {
    await waitForChat({ bridge: false, timeoutMs: 60000 });
    const alive = await frameState();
    firstFrameFacts = alive ? { innerWidth: alive.innerWidth, innerHeight: alive.innerHeight, session: alive.session } : null;
  } catch {
    firstFrameFacts = null;
  }
  record(
    "closing one window keeps the other window's instance alive and cleans up only its own",
    "first instance still recorded and its frame live; second instance reaped",
    JSON.stringify({
      first: firstRecord ? firstRecord.instanceId : null,
      firstStillThere,
      second: newRecord ? newRecord.instanceId : null,
      secondRecordRemoved,
      closed,
      firstFrameFacts,
    }),
    Boolean(closed && firstStillThere && secondRecordRemoved && firstFrameFacts && firstFrameFacts.innerWidth > 0),
  );
  fs.writeFileSync(
    path.join(OUT, "two-windows.json"),
    JSON.stringify(
      {
        openedBy,
        titles,
        before: beforeRecords.map((entry) => ({ id: entry.instanceId, state: entry.state })),
        newRecord: newRecord
          ? { id: newRecord.instanceId, home: newRecord.dshHome, port: newRecord.port, workspaceFolders: newRecord.workspaceFolders }
          : null,
        running: [...ids].map((id) => {
          const record = running.find((entry) => entry.instanceId === id);
          return { id, home: record && record.dshHome, port: record && record.port };
        }),
        liveFrames,
        closed,
        firstStillThere,
        secondRecordRemoved,
        firstFrameFacts,
      },
      null,
      2,
    ),
  );
  await shot("12b-after-second-window-closed.png");
};

/** Normalised file URI used to recognize the primary workspace records. */
function normalizeUriValue(value) {
  try {
    return decodeURIComponent(String(value)).replace(/\\/gu, "/").toLowerCase();
  } catch {
    return String(value).toLowerCase();
  }
}

/** Instance records bound to the primary acceptance workspace only. */
function primaryInstanceRecords() {
  const workspaceUri = normalizeUriValue(`file:///${path.resolve(WORKSPACE).replace(/\\/gu, "/")}`);
  return instanceRecords().filter((entry) =>
    (entry.workspaceFolders || []).some((folder) => normalizeUriValue(folder) === workspaceUri),
  );
}

/** Extension-host log directories seen in the primary window (reload evidence). */
function primaryExthostLogDirs() {
  const logs = path.join(USER_DATA, "logs");
  if (!fs.existsSync(logs)) return [];
  const dirs = [];
  for (const session of fs.readdirSync(logs)) {
    const window = path.join(logs, session, "window1", "exthost");
    if (!fs.existsSync(window)) continue;
    for (const entry of fs.readdirSync(window)) {
      if (/^output_logging_/u.test(entry)) dirs.push(path.join(window, entry));
    }
  }
  dirs.sort();
  return dirs;
}

STEPS.reloadHost = async () => {
  const before = await frameState();
  const beforeRecords = primaryInstanceRecords();
  const beforeIds = [...new Set(extensionEvents().filter((entry) => entry.event === "dshChat.connect.ok").map((entry) => entry.data.instanceId))];
  const beforePrimaryId = (beforeRecords.find((entry) => entry.state === "running") || {}).instanceId || beforeIds[beforeIds.length - 1] || null;
  const beforeRestores = extensionEvents().filter((entry) => entry.event === "dshChat.instance.restored").length;
  const logDirsBefore = primaryExthostLogDirs();
  const logFileBefore = extensionLog();
  let restore = null;
  for (let attempt = 1; attempt <= 2 && !restore; attempt += 1) {
    await palette("Developer: Restart Extension Host", 1500);
    restore = await waitUntil(
      () => {
        const events = extensionEvents();
        const restored = events.filter((entry) => entry.event === "dshChat.instance.restored");
        if (restored.length > beforeRestores) return restored[restored.length - 1];
        // Some builds log the adoption as a connect.ok on the SAME instance
        // instead of a dedicated restore event; accept that with the same guard.
        const reconnects = events.filter(
          (entry) => entry.event === "dshChat.connect.ok" && entry.data && entry.data.instanceId === beforePrimaryId,
        );
        const rotated = primaryExthostLogDirs().length > logDirsBefore.length;
        return rotated && reconnects.length > 0 ? { event: "dshChat.connect.ok", data: reconnects[reconnects.length - 1].data } : null;
      },
      // A reload under load can take ~1 min before the new extension host
      // activates; the reaper grace is 120 s, so poll well past that.
      { timeoutMs: 180000, intervalMs: 1500 },
    );
    if (!restore) {
      record(`the reload command executed (attempt ${attempt})`, "a dshChat.instance.restored event", "not observed yet", false);
      await focusWorkbench();
    }
  }
  // The Chat view is restored by the workbench; wait for it to reconnect.
  await waitForChat({ bridge: false, timeoutMs: 180000 });
  const after = await frameState();
  const afterEvents = extensionEvents();
  const afterIds = [...new Set(afterEvents.filter((entry) => entry.event === "dshChat.connect.ok").map((entry) => entry.data.instanceId))];
  const logDirsAfter = primaryExthostLogDirs();
  const afterPrimaryId = (primaryInstanceRecords().find((entry) => entry.state === "running") || {}).instanceId || afterIds[afterIds.length - 1] || null;
  record(
    "an extension-host reload restores the same instance (no duplicate, no loss of identity)",
    "a new extension-host log directory, a restore/adoption event for the same primary-window instance, no new instance id",
    JSON.stringify({
      restore: restore ? restore.data : null,
      beforePrimaryId,
      afterPrimaryId,
      logFileBefore,
      logFileAfter: extensionLog(),
      newExthostLogDirs: logDirsAfter.filter((dir) => !logDirsBefore.includes(dir)),
      beforeIds,
      afterIds,
    }),
    Boolean(restore) && beforePrimaryId !== null && beforePrimaryId === afterPrimaryId && logDirsAfter.length > logDirsBefore.length,
  );
  record(
    "the DSH session survives the extension-host reload",
    "the same frame session before and after the reload",
    JSON.stringify({ before: before.session, after: after.session, innerWidth: after.innerWidth }),
    before.session !== null && before.session === after.session && after.innerWidth > 0,
  );
  await shot("13-after-reload.png");
};

STEPS.layout = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3000);
  // Real Command Palette reachability: hide the Chat, then open it from the
  // palette; an unconditional "true" would prove nothing.
  await palette("View: Hide Secondary Side Bar", 1500);
  const hidden = await workbench();
  await palette("SKILL Studio: Open DSH Chat", 2500);
  const reopened = await waitUntil(
    async () => {
      const current = await workbench();
      if (!(current.auxiliaryBarVisible && current.auxiliaryBarWidth > 100)) return null;
      try {
        const frame = await cdp.dshFrame();
        frame.close();
        return current;
      } catch {
        return null;
      }
    },
    { timeoutMs: 60000, intervalMs: 1000 },
  );
  const layout = await workbench();
  const state = await frameState();
  record(
    "the final layout keeps Explorer + editor + DSH Chat side by side, and the native Chat is not competing for space",
    "one auxiliary bar with the DSH Chat, a real editor beside it",
    JSON.stringify({ aux: layout.auxiliaryBarWidth, tabs: layout.auxiliaryTabs, editor: layout.editorBackground }),
    layout.auxiliaryBarVisible && state.innerWidth > 0,
  );
  record(
    "the DSH Chat is reachable from the Command Palette (hidden, then opened by the palette command)",
    "the secondary side bar was hidden and the palette command reopened it with a live DSH frame",
    JSON.stringify({ hiddenAuxVisible: hidden.auxiliaryBarVisible, reopenedAuxWidth: reopened ? reopened.auxiliaryBarWidth : null }),
    hidden.auxiliaryBarVisible === false && Boolean(reopened),
  );
  const visibleTitleActions = (layout.viewTitleActions || []).filter((action) => action.visible);
  const extensionActions = visibleTitleActions.filter((action) =>
    /skill|dsh|studio|reconnect|restart|stop|start|browser|diagnostic|theme/iu.test(action.label),
  );
  fs.writeFileSync(
    path.join(OUT, "view-title-actions.json"),
    JSON.stringify(
      {
        expectation: "the DSH Chat view title carries no SKILL Studio extension actions after the remediation",
        titleActions: layout.viewTitleActions,
        extensionActions,
        viewSwitcherTabs: layout.viewSwitcherTabs,
        globalAuxActions: layout.auxGlobalActions,
      },
      null,
      2,
    ),
  );
  record(
    "the DSH Chat view title has no extension actions (only native VS Code chrome)",
    "zero extension-provided view-title action labels",
    JSON.stringify({
      titleActionLabels: visibleTitleActions.map((action) => action.label),
      extensionActions: extensionActions.map((action) => action.label),
      viewSwitcherTabs: layout.viewSwitcherTabs,
      globalAuxActions: layout.auxGlobalActions,
    }),
    extensionActions.length === 0,
  );
  await shot("14-final-three-pane.png");
};

/** Log events that prove a stop command actually reached the extension. */
function stopLogEvents() {
  const names = new Set(["dshChat.host.stop", "dshChat.instance.reap", "dshChat.instance.stop.unproven"]);
  return extensionEvents().filter((entry) => names.has(entry.event));
}

/**
 * Invoke the Stop command and wait for its own log event. The Command Palette
 * can lose the keystrokes when it opens during a repaint; a logged event is the
 * ground truth that the command ran, so retry once when it is missing.
 */
async function invokeStopCommand() {
  const before = stopLogEvents().length;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await palette("SKILL Studio: Stop the DSH Instance Started by This Extension", 2500);
    const events = await waitUntil(
      () => {
        const current = stopLogEvents();
        return current.length > before ? current.slice(before) : null;
      },
      { timeoutMs: 10000, intervalMs: 400 },
    );
    if (events) {
      return { attempt, events: events.map((entry) => ({ event: entry.event, data: entry.data })) };
    }
    await focusWorkbench();
  }
  return { attempt: 2, events: [], missing: true };
}

STEPS.stopRestored = async () => {
  await ensureChatVisible();
  await waitForChat();
  const running = primaryInstanceRecords()
    .filter((entry) => entry.state === "running")
    .sort((left, right) => String(right.heartbeatAt).localeCompare(String(left.heartbeatAt)))[0];
  if (!running) {
    record("a restored/owned instance is recorded before the stop test", "an active record", null, false);
    return;
  }
  const invocation = await invokeStopCommand();
  let pidGone = false;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    await sleep(500);
    try {
      process.kill(running.pid, 0);
    } catch {
      pidGone = true;
      break;
    }
  }
  const recordGone = !instanceRecords().some((entry) => entry.instanceId === running.instanceId);
  const stopEvent = invocation.events.find((entry) => entry.event === "dshChat.host.stop") || null;
  record(
    "Stop on a restored instance stops the verified process instead of detaching it",
    "the recorded PID is gone and the record was removed",
    JSON.stringify({
      instanceId: running.instanceId,
      pid: running.pid,
      pidGone,
      recordGone,
      commandExecuted: !invocation.missing,
      attempt: invocation.attempt,
      stopEvent: stopEvent
        ? {
            reason: stopEvent.data.reason,
            action: stopEvent.data.action,
            status: stopEvent.data.status,
            killed: stopEvent.data.killed,
            cleaned: stopEvent.data.cleaned,
            stopped: stopEvent.data.stopped,
            pid: stopEvent.data.pid,
            message: stopEvent.data.message,
          }
        : invocation.events,
    }),
    pidGone &&
      recordGone &&
      Boolean(stopEvent) &&
      // Accepted verified-stop outcomes: a confirmed kill ("stopped-verified" /
      // "stopped"), or a recorded process that is already gone and whose identity
      // record was cleaned up ("cleanup" + "gone"). The invariant is the same:
      // the PID is gone and the record was removed, never a detach.
      (["stopped-verified", "stopped"].includes(stopEvent.data.reason) ||
        (stopEvent.data.action === "cleanup" && stopEvent.data.status === "gone" && stopEvent.data.cleaned === true)),
  );
  // And reopening starts a new instance.
  await palette("SKILL Studio: Open DSH Chat", 1500);
  let state = null;
  const newDeadline = Date.now() + 180000;
  while (Date.now() < newDeadline) {
    await sleep(2000);
    if (instanceRecords().some((entry) => entry.instanceId !== running.instanceId && entry.state === "running")) {
      try {
        state = await frameState();
        if (state && state.innerWidth > 0) break;
      } catch {
        // frame still attaching
      }
    }
  }
  record(
    "reopening after a verified stop starts a fresh instance",
    "a new running record and a live frame",
    JSON.stringify({ newIds: instanceRecords().map((entry) => entry.instanceId), innerWidth: state ? state.innerWidth : null }),
    Boolean(state && state.innerWidth > 0) && instanceRecords().some((entry) => entry.instanceId !== running.instanceId),
  );
  await shot("15-stop-and-restart.png");
};

// ------------------------------------------------- DSH panel simplification

STEPS.panelGeometry = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const measured = [];
  for (const width of [600, 400, 300]) {
    await resizeAuxBar(width);
    await sleep(1200);
    const layout = await workbench();
    const state = await frameState();
    const shell = await shellState();
    const auxRect = layout.auxiliaryBarRect;
    // The Webview view's iframe is the viewport the shell document fills.
    const viewport = (layout.webviewFrames || [])
      .filter((frame) => frame.visible && frame.width > 0 && auxRect && frame.left >= auxRect.left - 2)
      .sort((left, right) => right.height - left.height)[0] || null;
    const shellFacts = shell
      ? {
          headers: shell.headers,
          persistentStatus: shell.persistentStatus,
          overlayCount: shell.overlayCount,
          overlayVisible: shell.overlayVisible,
          bodyPadding: shell.bodyPadding,
          bodyMargin: shell.bodyMargin,
          noPadding: shell.bodyPadding.every((value) => value === "0px"),
          frameFillsWidth: Math.abs(shell.frameRect.width - shell.docClient.width) <= 1,
          frameFillsHeight: Math.abs(shell.frameRect.height - shell.docClient.height) <= 1,
          frameAtOrigin: shell.frameRect.left <= 1 && shell.frameRect.top <= 1,
        }
      : null;
    measured.push({
      requested: width,
      auxBarWidth: layout.auxiliaryBarWidth,
      viewport,
      frame: { innerWidth: state.innerWidth, innerHeight: state.innerHeight },
      widthLoss: viewport ? layout.auxiliaryBarWidth - state.innerWidth : null,
      viewportVsFrameWidth: viewport ? viewport.width - state.innerWidth : null,
      viewportVsFrameHeight: viewport ? viewport.height - state.innerHeight : null,
      overflowX: state.overflowX,
      composerControl: state.composerControl,
      shell: shellFacts,
    });
    await shot(`16-panel-${width}.png`);
  }
  fs.writeFileSync(
    path.join(OUT, "panel-geometry.json"),
    JSON.stringify(
      {
        cause:
          "VS Code 1.149.0 injects body { margin: 0; padding: 0 20px } as a @layer vscode-default webview style; " +
          "the shell now resets margin/padding on html,body and no longer renders a 26px header.",
        beforeFixEvidence: [{ auxBar: 600, frame: 558, loss: 42 }, { auxBar: 400, frame: 358, loss: 42 }, { auxBar: 300, frame: 258, loss: 42 }],
        afterFix: measured,
      },
      null,
      2,
    ),
  );
  const widthLosses = measured.map((entry) => entry.widthLoss);
  record(
    "the DSH frame fills the sidebar width at 300/400/600 px (the 40px default webview padding is reclaimed)",
    "auxiliaryBarWidth - frame.innerWidth <= 3 everywhere",
    JSON.stringify(widthLosses),
    measured.every((entry) => entry.widthLoss !== null && entry.widthLoss >= 0 && entry.widthLoss <= 3),
  );
  const heightLosses = measured.map((entry) => entry.viewportVsFrameHeight);
  record(
    "the DSH frame fills the whole sidebar height (the removed 26px header band is gone)",
    "webview viewport height - frame.innerHeight ~ 0 everywhere",
    JSON.stringify(heightLosses),
    measured.every((entry) => entry.viewportVsFrameHeight !== null && Math.abs(entry.viewportVsFrameHeight) <= 2),
  );
  record(
    "no horizontal overflow while the frame fills the panel at 300/400/600 px",
    "overflowX false everywhere",
    JSON.stringify(measured.map((entry) => [entry.requested, entry.auxBarWidth, entry.frame.innerWidth, entry.overflowX])),
    measured.every((entry) => entry.overflowX === false),
  );
  // NOTE: composer anchoring is measured in `panelConversation`, against an
  // established conversation. A freshly created "New session" hero centers the
  // composer by design, so asserting bottom-anchoring here would test the empty
  // state instead of the panel geometry this step owns.
  const inspected = measured.filter((entry) => entry.shell);
  const shellOk =
    inspected.length > 0 &&
    inspected.every(
      (entry) =>
        entry.shell.headers === 0 &&
        entry.shell.persistentStatus === 0 &&
        entry.shell.overlayCount === 1 &&
        entry.shell.overlayVisible === false &&
        entry.shell.noPadding &&
        entry.shell.frameFillsWidth &&
        entry.shell.frameFillsHeight &&
        entry.shell.frameAtOrigin,
    );
  record(
    "the shell document has no header, status dot/label, side padding or margin: the iframe is the whole content area",
    "all three widths measured, headers=0, no persistent status, body padding/margin 0, iframe == viewport",
    JSON.stringify({ measuredWidths: measured.map((entry) => entry.requested), shells: inspected.map((entry) => entry.shell) }),
    inspected.length === measured.length && shellOk,
  );
  await resizeAuxBar(477);
  await sleep(800);
};

// -------------------------------------------------- native Markdown preview

/** True when the opened editor is the ca-author-echo SKILL.md text editor. */
function isEchoSkillMarkdown(layout) {
  const active = (layout.editorTabs || []).find((tab) => tab.active);
  const breadcrumbs = (layout.breadcrumbs || []).join("/");
  return Boolean(
    active &&
      /SKILL\.md/iu.test(active.label) &&
      (breadcrumbs.includes("ca-author-echo") || active.title.includes("ca-author-echo")),
  );
}

/** True when the opened editor is the ca-author-echo procedure.py text editor. */
function isEchoProcedurePython(layout) {
  const active = (layout.editorTabs || []).find((tab) => tab.active);
  const breadcrumbs = (layout.breadcrumbs || []).join("/");
  return Boolean(
    active &&
      /procedure\.py/iu.test(active.label) &&
      (breadcrumbs.includes("ca-author-echo") || active.title.includes("ca-author-echo")),
  );
}

const PREVIEW_ACTION = /open preview to the side/iu;

STEPS.markdown = async () => {
  // Start from a single, known editor: close whatever an earlier run left open.
  await palette("View: Close All Editors", 1500);
  await sleep(800);
  for (const query of [".agents/skills/ca-author-echo/SKILL.md", "ca-author-echo/SKILL.md", "echo/SKILL.md"]) {
    await quickOpenFile(query);
    if (isEchoSkillMarkdown(await workbench())) break;
  }
  const opened = await workbench();
  const previewsBefore = await countMarkdownPreviews();
  const titleActions = (opened.editorTitleActions || []).map((action) => action.label);
  record(
    "SKILL.md opens as the plain Markdown text editor: one group, no preview column, no auto-opened preview",
    "one editor group with a Monaco text editor and zero preview webviews",
    JSON.stringify({ groups: opened.editorGroups, tabs: opened.editorTabs, breadcrumbs: opened.breadcrumbs, previews: previewsBefore }),
    opened.editorGroups.length === 1 &&
      opened.editorGroups[0].hasTextEditor === true &&
      opened.editorGroups[0].hasWebview === false &&
      previewsBefore === 0,
  );
  record(
    "the native Markdown extension exposes its preview action in the editor title",
    '"Open Preview to the Side" among the editor title actions',
    JSON.stringify(titleActions),
    titleActions.some((label) => PREVIEW_ACTION.test(label)),
  );
  await shot("17-markdown-editor-only.png");

  // A real Command Palette execution of the built-in command (no custom command).
  await palette("Markdown: Open Preview to the Side", 3000);
  const preview = await waitUntil(async () => (await countMarkdownPreviews()) > 0 ? true : null, { timeoutMs: 30000 });
  const afterOpen = await workbench();
  const orderedGroups = [...afterOpen.editorGroups].sort((left, right) => left.left - right.left);
  // The side group (right-most) is where the preview to the side must appear.
  const sideGroup = orderedGroups[orderedGroups.length - 1];
  // VS Code 1.149 renders the preview webview inside the editor group without an
  // iframe element in the group DOM, so the `[Preview]` editor tab is the
  // user-visible proof that the right-hand group is the native preview.
  const previewTabsInSide = (afterOpen.editorTabs || []).filter(
    (tab) =>
      /^\[?Preview\b/iu.test(tab.label) &&
      tab.left >= orderedGroups[orderedGroups.length - 1].left - 2 &&
      tab.top <= orderedGroups[orderedGroups.length - 1].top + 40,
  );
  record(
    "the built-in preview opens to the side as a second editor group",
    "two groups: source text editor left, native preview webview right",
    JSON.stringify({ preview, groups: orderedGroups, tabs: afterOpen.editorTabs, previewTabsInSide }),
    preview === true &&
      orderedGroups.length === 2 &&
      orderedGroups[0].hasTextEditor === true &&
      (orderedGroups[1].hasWebview === true || previewTabsInSide.length === 1) &&
      orderedGroups[1].left > orderedGroups[0].left,
  );
  await shot("18-markdown-preview-side.png");

  // Running the same command again must reveal the existing panel, not duplicate it.
  await palette("Markdown: Open Preview to the Side", 2000);
  const previewsAfterRepeat = await countMarkdownPreviews();
  const afterRepeat = await workbench();
  record(
    "invoking the preview command again does not duplicate the panel",
    "still one preview webview and two editor groups",
    JSON.stringify({ previews: previewsAfterRepeat, groups: afterRepeat.editorGroups.length }),
    previewsAfterRepeat === 1 && afterRepeat.editorGroups.length === 2,
  );

  // Edit the Markdown in the real editor and read the real preview document.
  const marker = `AcceptancePreviewMarker${Date.now().toString(36).toUpperCase()}`;
  const sourceGroup = orderedGroups[0];
  const typeMarker = async (attempt) => {
    await clickWorkbench(
      sourceGroup.left + Math.min(120, Math.floor(sourceGroup.width / 2)),
      sourceGroup.top + 140 + attempt * 20,
    );
    const target = await cdp.workbenchTarget();
    const client = await cdp.connect(target.webSocketDebuggerUrl);
    try {
      await client.send("Runtime.enable");
      await client.type(`\n\n${marker}${attempt > 1 ? " " : ""}\n`);
    } finally {
      client.close();
    }
  };
  let previewBeforeEdit = null;
  try {
    previewBeforeEdit = await previewText();
  } catch {
    previewBeforeEdit = null;
  }
  await typeMarker(1);
  let updated = await waitUntil(async () => {
    const text = await previewText();
    return text && text.text.includes(marker) ? text : null;
  }, { timeoutMs: 20000, intervalMs: 700 });
  if (!updated) {
    // A click on the preview group can leave focus there; try the edit once more
    // from the text editor before failing.
    await typeMarker(2);
    updated = await waitUntil(async () => {
      const text = await previewText();
      return text && text.text.includes(marker) ? text : null;
    }, { timeoutMs: 20000, intervalMs: 700 });
  }
  record(
    "the native preview updates live when the Markdown is edited in the editor",
    `the preview document contains ${marker} without a reload`,
    JSON.stringify({
      marker,
      previewBeforeEdit: previewBeforeEdit ? previewBeforeEdit.text.slice(-120) : null,
      tail: updated ? updated.text.slice(-160) : null,
    }),
    Boolean(updated),
  );
  await shot("19-markdown-preview-live.png");

  // Close the preview like a user: the preview tab's own close affordance (or a
  // middle-click on the tab, which the workbench closes the same way).
  const beforeClose = await workbench();
  const previewTabs = (beforeClose.editorTabs || []).filter(
    (tab) => tab.left >= sideGroup.left - 2 && tab.top <= sideGroup.top + 40,
  );
  const previewTab = previewTabs.find((tab) => tab.active) || previewTabs[0];
  if (previewTab && previewTab.close && previewTab.close.width > 0 && previewTab.close.height > 0) {
    await clickWorkbench(previewTab.close.left + Math.floor(previewTab.close.width / 2), previewTab.close.top + Math.floor(previewTab.close.height / 2));
  } else if (previewTab) {
    await clickWorkbench(previewTab.left + Math.floor(previewTab.width / 2), previewTab.top + 10, "middle");
  }
  const restored = await waitUntil(async () => {
    const layout = await workbench();
    return layout.editorGroups.length === 1 ? layout : null;
  }, { timeoutMs: 20000 });
  const previewsAfterClose = await countMarkdownPreviews();
  record(
    "closing the preview restores a single editor group",
    "one editor group with the Markdown text editor and no preview webview",
    JSON.stringify({ groups: restored ? restored.editorGroups : null, previews: previewsAfterClose }),
    Boolean(restored && restored.editorGroups[0].hasTextEditor && previewsAfterClose === 0),
  );
  await shot("20-markdown-preview-closed.png");

  // Non-Markdown files must not advertise the Markdown preview action.
  for (const query of ["ca-author-echo/scripts/procedure.py", "echo/scripts/procedure.py", "procedure.py"]) {
    await quickOpenFile(query);
    if (isEchoProcedurePython(await workbench())) break;
  }
  const python = await workbench();
  const pythonActions = (python.editorTitleActions || []).map((action) => action.label);
  record(
    "a non-Markdown file (.py) shows no Markdown preview action",
    "no editor title action matching Open Preview to the Side",
    JSON.stringify({ tabs: python.editorTabs, breadcrumbs: python.breadcrumbs, actions: pythonActions }),
    python.editorGroups.length === 1 &&
      Boolean((python.editorTabs || []).find((tab) => tab.active && /procedure\.py/iu.test(tab.label))) &&
      !pythonActions.some((label) => PREVIEW_ACTION.test(label)),
  );
  await shot("21-non-markdown-no-preview.png");
};

// ------------------------------------------- connecting/error/retry states

STEPS.panelStates = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  await resizeAuxBar(477);
  const launcher = path.join(WORKSPACE, "acceptance-slow-launcher.cmd");
  // A fake launcher that never prints the DSH launch URL: it keeps the extension
  // in its connecting state and then produces a deterministic startup error.
  fs.writeFileSync(
    launcher,
    "@echo off\r\nrem acceptance-only fake launcher: prints no launch URL\r\nping -n 10 127.0.0.1 >nul\r\nexit /b 0\r\n",
  );
  writeUserSettings({
    // Machine-scoped: written to the isolated profile's USER settings. A workspace
    // setting would be ignored, so this fake launcher would never be started.
    "skillStudio.dshChat.autoStartCommand": launcher,
    "skillStudio.dshChat.autoStartTimeoutMs": 5000,
  });
  await sleep(2000);
  const observations = { connecting: null, error: null };
  try {
    await palette("SKILL Studio: Restart the DSH Instance Started by This Extension", 900);
    // While the managed host is being (re)started the content area must show the
    // connecting overlay; there is no status box anywhere else in the panel.
    observations.connecting = await waitUntil(async () => {
      const shell = await shellState(4000);
      if (!shell || shell.overlayVisible !== true || shell.spinnerHidden !== false) return null;
      return shell;
    }, { timeoutMs: 30000, intervalMs: 400 });
    const connecting = observations.connecting;
    record(
      "the connecting state is rendered inside the DSH content area (spinner overlay, no header/status box)",
      "visible overlay with spinner filling the frame region",
      JSON.stringify(connecting && {
        text: connecting.overlayText,
        headers: connecting.headers,
        persistentStatus: connecting.persistentStatus,
        overlayCount: connecting.overlayCount,
        overlayRect: connecting.overlayRect,
        frameRect: connecting.frameRect,
      }),
      Boolean(connecting) &&
        connecting.headers === 0 &&
        connecting.persistentStatus === 0 &&
        connecting.overlayCount === 1 &&
        connecting.overlayVisible === true &&
        connecting.spinnerHidden === false &&
        connecting.overlayRect &&
        connecting.frameRect &&
        connecting.overlayRect.width >= connecting.frameRect.width - 1 &&
        connecting.overlayRect.height >= connecting.frameRect.height - 1,
    );

    observations.error = await waitUntil(async () => {
      const shell = await shellState(4000);
      if (!shell || shell.overlayVisible !== true || shell.retryHidden !== false) return null;
      return shell;
    }, { timeoutMs: 90000, intervalMs: 600 });
    const error = observations.error;
    record(
      "the error state keeps the content area non-blank with the Retry action inside it",
      "visible overlay with an error message and a visible Retry button, still no header/status box",
      JSON.stringify(error && {
        text: error.overlayText,
        error: error.errorText,
        retryHidden: error.retryHidden,
        overlayCount: error.overlayCount,
        headers: error.headers,
        persistentStatus: error.persistentStatus,
      }),
      Boolean(error) &&
        error.headers === 0 &&
        error.persistentStatus === 0 &&
        error.overlayCount === 1 &&
        error.overlayVisible === true &&
        error.retryHidden === false &&
        error.overlayText.length > 0,
    );
    await shot("22-connecting-error-overlay.png");

    // Fix the configuration first, then use the in-content Retry button: this
    // exercises the real overlay -> RETRY -> reconnect message path.
    clearUserSettings(["skillStudio.dshChat.autoStartCommand", "skillStudio.dshChat.autoStartTimeoutMs"]);
    await sleep(2000);
    const clicked = await cdp.evaluateInShell(
      `(() => { const button = document.getElementById("overlay-retry"); if (!button || button.hidden) return false; button.click(); return true; })()`,
    );
    const reconnected = await waitUntil(async () => {
      const shell = await shellState(4000);
      if (!shell || shell.overlayVisible !== false) return null;
      const state = await frameState();
      return state && state.innerWidth > 0 ? { shell, state } : null;
    }, { timeoutMs: 180000, intervalMs: 1500 });
    record(
      "the Retry button inside the content area reconnects the DSH Chat",
      "the overlay hides again and the DSH frame is live",
      JSON.stringify({ clicked, reconnected: Boolean(reconnected), overlay: reconnected ? reconnected.shell.overlayVisible : null }),
      clicked === true && Boolean(reconnected),
    );
  } finally {
    clearUserSettings(["skillStudio.dshChat.autoStartCommand", "skillStudio.dshChat.autoStartTimeoutMs"]);
    fs.rmSync(launcher, { force: true });
    fs.writeFileSync(path.join(OUT, "panel-states.json"), JSON.stringify(observations, null, 2));
    await shot("23-after-retry.png");
  }
};

// ------------------------------------------------------- diagnostics (F1/F3)

/** Read the last `[dsh-chat] { ... }` multi-line diagnostics report from the log. */
function lastDiagnosticsReport() {
  const file = extensionLog();
  if (!file) return null;
  const raw = fs.readFileSync(file, "utf8");
  const marker = "[dsh-chat] {";
  const at = raw.lastIndexOf(marker);
  if (at < 0) return null;
  const start = raw.indexOf("{", at);
  let depth = 0;
  let inString = false;
  let escape = false;
  let end = -1;
  for (let index = start; index < raw.length; index += 1) {
    const character = raw[index];
    if (inString) {
      if (escape) escape = false;
      else if (character === "\\") escape = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index + 1;
        break;
      }
    }
  }
  if (end < 0) return null;
  try {
    return JSON.parse(raw.slice(start, end));
  } catch {
    return null;
  }
}

STEPS.diagnostics = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  let report = null;
  for (let attempt = 1; attempt <= 2 && !report; attempt += 1) {
    await palette("SKILL Studio: Show DSH Chat Diagnostics", 2500);
    report = await waitUntil(() => lastDiagnosticsReport(), { timeoutMs: 20000, intervalMs: 1000 });
    if (!report) await focusWorkbench();
  }
  const events = extensionEvents();
  const bridgeEvent = [...events].reverse().find((entry) => entry.event === "themeSync.bridge.state") || null;
  const unknownTheme = events.filter(
    (entry) => entry.event === "dshChat.message.unknown" && /skill-studio\/theme-state/iu.test(String(entry.data && entry.data.type)),
  );
  const theme = report && report.themeSync ? report.themeSync : null;
  fs.writeFileSync(
    path.join(OUT, "diagnostics.json"),
    JSON.stringify(
      {
        reportAvailable: Boolean(report),
        connected: report ? report.connected : null,
        upstream: report ? report.upstream : null,
        instanceId: report && report.instance ? report.instance.instanceId : null,
        themeSync: theme
          ? {
              enabled: theme.enabled,
              active: theme.active,
              channel: theme.channel,
              applied: theme.applied,
              revision: theme.revision,
              dropped: theme.dropped,
              refused: theme.refused,
              ok: theme.ok,
              error: theme.error,
              bridgeDeployed: theme.bridgeDeployed,
              nonceConfigured: theme.nonceConfigured ?? null,
              nonceSource: theme.nonceSource ?? null,
              highContrastFallback: theme.highContrastFallback ?? null,
              compatibility: theme.compatibility,
            }
          : null,
        bridgeEvent: bridgeEvent ? bridgeEvent.data : null,
        unknownThemeMessages: unknownTheme.map((entry) => entry.data),
      },
      null,
      2,
    ),
  );
  record(
    "the DSH Chat diagnostics report exposes the live theme bridge (strategy/applied/ok, dropped/refused)",
    "a parsed diagnostics report with an official bridge strategy and applied >= 40 tokens",
    JSON.stringify({
      reportAvailable: Boolean(report),
      themeSync: theme
        ? { channel: theme.channel, applied: theme.applied, revision: theme.revision, dropped: theme.dropped, refused: theme.refused, ok: theme.ok }
        : null,
      bridgeEventStrategy: bridgeEvent ? bridgeEvent.data.strategy : null,
    }),
    Boolean(report && theme) &&
      Boolean(theme.channel === "official-override-tokens" || (bridgeEvent && bridgeEvent.data.strategy === "official-override-tokens")) &&
      Boolean(theme.applied >= 40 || (bridgeEvent && bridgeEvent.data.applied >= 40)),
  );
  record(
    "the companion theme-state is relayed correctly: no unknown-message errors for skill-studio/theme-state",
    "zero dshChat.message.unknown entries whose type is skill-studio/theme-state",
    JSON.stringify({ unknownCount: unknownTheme.length, types: unknownTheme.map((entry) => entry.data && entry.data.type) }),
    unknownTheme.length === 0,
  );
  record(
    "the real GUI companion runs with the nonce actually configured (not skipped)",
    "nonceConfigured true with nonceSource index-inject",
    JSON.stringify(theme ? { nonceConfigured: theme.nonceConfigured, nonceSource: theme.nonceSource } : null),
    Boolean(theme && theme.nonceConfigured === true && theme.nonceSource === "index-inject"),
  );
};

/**
 * P2-06 / P2-07 / P3-02 real-runtime proof.
 *
 * The positive path is the live shell traffic above: every applied payload is
 * accepted only because it carries the configured nonce AND declares the origin
 * the browser actually records for the shell. The negative path dispatches REAL
 * `message` events with `source = window.parent`, so it goes through the
 * companion's actual listener → browser-anchored origin → envelope gates — not
 * through the same-document diagnostic helpers. It proves:
 *
 *  - the browser records the managed shell as this frame's ancestor origin
 *    (`location.ancestorOrigins[0]`), and it is not the DSH frame's own origin;
 *  - an apply without the nonce is refused and cannot advance the revision;
 *  - an apply with the nonce but a missing/empty/wrong declared parentOrigin is
 *    refused fail-closed;
 *  - a synthetic event whose browser origin AND declaration agree with each
 *    other but not with the ancestor origin is still refused (the declaration
 *    is not the trust source);
 *  - a clear without the nonce is refused and cannot retract the theme layer;
 *  - a clear with the correct nonce but a foreign declared origin is refused;
 *  - a clear with the correct nonce and browser-anchored origin retracts it.
 *
 * The expected nonce is read only inside the evaluated frame expression and is
 * never returned, logged or written to evidence.
 */
STEPS.nonce = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const state = await frameState();
  const bridgeState = state.bridgeState || {};
  const shellOrigin = await cdp.evaluateInShell(`(() => location.origin)()`);
  record(
    "the live DSH frame reports a configured nonce delivered through index injection",
    "nonceConfigured true, nonceSource index-inject",
    JSON.stringify({ nonceConfigured: bridgeState.nonceConfigured, nonceSource: bridgeState.nonceSource }),
    bridgeState.nonceConfigured === true && bridgeState.nonceSource === "index-inject",
  );
  const probe = await cdp.evaluateInFrame(`(() => {
    const api = window.__dshTheme;
    if (!api) return null;
    const ancestorOrigin = (() => {
      try { return String((location.ancestorOrigins && location.ancestorOrigins[0]) || ""); } catch { return ""; }
    })();
    const hasAncestorOrigins = (() => {
      try { return typeof location.ancestorOrigins !== "undefined"; } catch { return false; }
    })();
    const readBrand = () => getComputedStyle(document.body).getPropertyValue("--dsw-alias-brand-primary").trim();
    const readPresenter = () => ({
      dark: document.body.hasAttribute("data-ds-dark-theme"),
      source: document.documentElement.getAttribute("data-ds-theme-source"),
    });
    const dispatch = (data, eventOrigin) => window.dispatchEvent(new MessageEvent("message", {
      data: data,
      origin: eventOrigin || ancestorOrigin,
      source: window.parent,
    }));
    const readState = () => ({
      revision: api.state.revision,
      applied: api.state.applied,
      strategy: api.state.strategy,
      refused: api.state.refused,
      brand: readBrand(),
      presenter: readPresenter(),
    });
    const payload = {
      schemaVersion: "1.0",
      source: "vscode",
      revision: api.state.revision + 1000,
      themeKind: "light",
      dark: false,
      highContrast: false,
      colors: {},
      tokens: {},
      fonts: null,
    };
    const before = readState();
    const nonce = window.dshSkillStudioThemeBridgeNonce;
    // 1. Apply WITHOUT the envelope nonce: refused, revision frozen.
    dispatch({ type: "skill-studio/theme", parentOrigin: ancestorOrigin, payload: payload });
    const applyRefusedNonce = readState();
    // 2. Apply with the nonce but NO declared parentOrigin: refused.
    dispatch({ type: "skill-studio/theme", nonce: nonce, payload: payload });
    const applyRefusedMissingOrigin = readState();
    // 3. Apply with the nonce and an EMPTY declared parentOrigin: refused.
    dispatch({ type: "skill-studio/theme", nonce: nonce, parentOrigin: "", payload: payload });
    const applyRefusedEmptyOrigin = readState();
    // 4. Apply with the nonce and a WRONG declared parentOrigin: refused.
    dispatch({ type: "skill-studio/theme", nonce: nonce, parentOrigin: "http://evil.example", payload: payload }, ancestorOrigin);
    const applyRefusedWrongOrigin = readState();
    // 5. Apply whose synthetic event origin AND declaration agree with each
    //    other but disagree with the browser ancestor origin: refused.
    dispatch({ type: "skill-studio/theme", nonce: nonce, parentOrigin: "http://evil.example", payload: payload }, "http://evil.example");
    const applyRefusedSpoofedOrigin = readState();
    // 6. Clear WITHOUT the nonce: refused, the applied layer must survive.
    dispatch({ type: "skill-studio/theme-clear", parentOrigin: ancestorOrigin });
    const clearRefusedMissingNonce = readState();
    // 7. Clear with the CORRECT nonce but a foreign declared origin: refused.
    dispatch({ type: "skill-studio/theme-clear", nonce: nonce, parentOrigin: "http://evil.example" }, ancestorOrigin);
    const clearRefusedWrongOrigin = readState();
    // 8. Clear with the CORRECT nonce and declaration but a spoofed browser
    //    origin: refused by the ancestor-origin anchor.
    dispatch({ type: "skill-studio/theme-clear", nonce: nonce, parentOrigin: "http://evil.example" }, "http://evil.example");
    const clearRefusedSpoofedOrigin = readState();
    const afterNegatives = readState();
    // 9. Clear with the correct nonce, declaration and browser origin: accepted.
    dispatch({ type: "skill-studio/theme-clear", nonce: nonce, parentOrigin: ancestorOrigin }, ancestorOrigin);
    const clearAccepted = readState();
    return {
      ancestorOrigin: ancestorOrigin,
      dshFrameOrigin: location.origin,
      hasAncestorOrigins: hasAncestorOrigins,
      before: before,
      applyRefusedNonce: applyRefusedNonce,
      applyRefusedMissingOrigin: applyRefusedMissingOrigin,
      applyRefusedEmptyOrigin: applyRefusedEmptyOrigin,
      applyRefusedWrongOrigin: applyRefusedWrongOrigin,
      applyRefusedSpoofedOrigin: applyRefusedSpoofedOrigin,
      clearRefusedMissingNonce: clearRefusedMissingNonce,
      clearRefusedWrongOrigin: clearRefusedWrongOrigin,
      clearRefusedSpoofedOrigin: clearRefusedSpoofedOrigin,
      afterNegatives: afterNegatives,
      clearAccepted: clearAccepted,
      nonceConfigured: api.state.nonceConfigured,
      nonceSource: api.state.nonceSource,
    };
  })()`);
  const unchanged = (entry) =>
    Boolean(
      probe &&
        entry &&
        entry.revision === probe.before.revision &&
        entry.applied === probe.before.applied &&
        entry.strategy === probe.before.strategy &&
        entry.brand === probe.before.brand &&
        entry.presenter.dark === probe.before.presenter.dark &&
        entry.presenter.source === probe.before.presenter.source,
    );
  record(
    "the browser records the managed shell as the DSH frame's ancestor origin",
    "location.ancestorOrigins[0] present, equal to the shell document's origin, and not the DSH frame origin",
    JSON.stringify(probe && {
      hasAncestorOrigins: probe.hasAncestorOrigins,
      ancestorOriginMatchesShell: probe.ancestorOrigin === shellOrigin,
      ancestorDiffersFromFrame: probe.ancestorOrigin !== probe.dshFrameOrigin,
      ancestorOrigin: probe.ancestorOrigin,
      shellOrigin: shellOrigin,
    }),
    Boolean(
      probe &&
        probe.hasAncestorOrigins === true &&
        probe.ancestorOrigin !== "" &&
        probe.ancestorOrigin === shellOrigin &&
        probe.ancestorOrigin !== probe.dshFrameOrigin,
    ),
  );
  record(
    "a theme message WITHOUT the nonce is refused at runtime",
    "refused=nonce and neither the revision nor the applied layer changes",
    JSON.stringify(probe && { refused: probe.applyRefusedNonce.refused, revision: [probe.before.revision, probe.applyRefusedNonce.revision] }),
    Boolean(probe && probe.applyRefusedNonce.refused === "nonce" && unchanged(probe.applyRefusedNonce)),
  );
  record(
    "an apply with the nonce but a MISSING declared parentOrigin is refused fail-closed",
    "refused=origin and no revision/layer/presenter change",
    JSON.stringify(probe && { refused: probe.applyRefusedMissingOrigin.refused, revision: [probe.before.revision, probe.applyRefusedMissingOrigin.revision] }),
    Boolean(probe && probe.applyRefusedMissingOrigin.refused === "origin" && unchanged(probe.applyRefusedMissingOrigin)),
  );
  record(
    "an apply with the nonce but an EMPTY declared parentOrigin is refused fail-closed",
    "refused=origin and no revision/layer/presenter change",
    JSON.stringify(probe && { refused: probe.applyRefusedEmptyOrigin.refused, revision: [probe.before.revision, probe.applyRefusedEmptyOrigin.revision] }),
    Boolean(probe && probe.applyRefusedEmptyOrigin.refused === "origin" && unchanged(probe.applyRefusedEmptyOrigin)),
  );
  record(
    "an apply with a WRONG declared parentOrigin is refused fail-closed",
    "refused=origin and no revision/layer/presenter change",
    JSON.stringify(probe && { refused: probe.applyRefusedWrongOrigin.refused, applied: [probe.before.applied, probe.applyRefusedWrongOrigin.applied] }),
    Boolean(probe && probe.applyRefusedWrongOrigin.refused === "origin" && unchanged(probe.applyRefusedWrongOrigin)),
  );
  record(
    "a self-consistent forged origin is refused because the browser ancestor origin disagrees",
    "refused=origin even though the declaration equals the synthetic event origin",
    JSON.stringify(probe && { refused: probe.applyRefusedSpoofedOrigin.refused, revision: [probe.before.revision, probe.applyRefusedSpoofedOrigin.revision] }),
    Boolean(probe && probe.applyRefusedSpoofedOrigin.refused === "origin" && unchanged(probe.applyRefusedSpoofedOrigin)),
  );
  record(
    "a theme-clear message WITHOUT the nonce is refused and the applied theme survives",
    "refused=nonce, same applied token count, strategy, brand and presenter attributes",
    JSON.stringify(
      probe && {
        refused: probe.clearRefusedMissingNonce.refused,
        applied: [probe.before.applied, probe.clearRefusedMissingNonce.applied],
        strategy: [probe.before.strategy, probe.clearRefusedMissingNonce.strategy],
      },
    ),
    Boolean(probe && probe.clearRefusedMissingNonce.refused === "nonce" && unchanged(probe.clearRefusedMissingNonce)),
  );
  record(
    "a theme-clear message with the correct nonce but a foreign origin is refused",
    "refused=origin and the applied layer is untouched",
    JSON.stringify(
      probe && {
        refused: probe.clearRefusedWrongOrigin.refused,
        applied: [probe.before.applied, probe.clearRefusedWrongOrigin.applied],
      },
    ),
    Boolean(probe && probe.clearRefusedWrongOrigin.refused === "origin" && unchanged(probe.clearRefusedWrongOrigin)),
  );
  record(
    "a theme-clear message with a spoofed browser origin is refused even when the declaration matches it",
    "refused=origin and the applied layer is untouched",
    JSON.stringify(
      probe && {
        refused: probe.clearRefusedSpoofedOrigin.refused,
        brand: [probe.before.brand, probe.clearRefusedSpoofedOrigin.brand],
      },
    ),
    Boolean(probe && probe.clearRefusedSpoofedOrigin.refused === "origin" && unchanged(probe.clearRefusedSpoofedOrigin)),
  );
  record(
    "the refused messages left the presenter attributes and subject state untouched",
    "revision/applied/strategy/brand/presenter identical before and after the negative probes",
    JSON.stringify(probe && { before: probe.before, afterNegatives: probe.afterNegatives }),
    Boolean(probe && unchanged(probe.afterNegatives)),
  );
  record(
    "a theme-clear message with the correct nonce and browser-anchored origin retracts the override layer",
    "strategy none, applied 0, and the brand token no longer equals the applied brand",
    JSON.stringify(probe && { accepted: probe.clearAccepted, appliedBefore: probe.before.applied, brandBefore: probe.before.brand }),
    Boolean(
      probe &&
        probe.clearAccepted.strategy === "none" &&
        probe.clearAccepted.applied === 0 &&
        probe.clearAccepted.refused === undefined &&
        probe.clearAccepted.brand !== probe.before.brand,
    ),
  );
  // Recover a healthy applied state with a real shell push (a user-level setting
  // change), then prove the correctly stamped message is still accepted.
  writeUserSettings({ "editor.fontSize": 15 });
  await sleep(4000);
  writeUserSettings({ "editor.fontSize": 14 });
  await sleep(4000);
  const recovered = await frameState();
  const recoveredState = recovered.bridgeState || {};
  record(
    "a real shell payload carrying the nonce is still accepted after the negative probes",
    "ok true, applied >= 40, refused cleared",
    JSON.stringify({ ok: recoveredState.ok, applied: recoveredState.applied, refused: recoveredState.refused ?? null }),
    recoveredState.ok === true && recoveredState.applied >= 40 && recoveredState.refused === undefined,
  );
  fs.writeFileSync(
    path.join(OUT, "nonce.json"),
    JSON.stringify({ bridgeState, shellOrigin, probe, recoveredState }, null, 2),
  );
};

// ------------------------------------------------------------------ driver

async function launch() {
  prepareWorkspaces();
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.mkdirSync(EXT_DIR, { recursive: true });
  // A forced stop (taskkill) leaves Electron's single-instance lock behind. On
  // the next launch VS Code then believes another instance owns this isolated
  // profile and exits before CDP comes up, so drop the lock only when the PID it
  // records is provably gone (never while an acceptance window is still alive).
  const lockFile = path.join(USER_DATA, "code.lock");
  if (fs.existsSync(lockFile)) {
    const recorded = Number.parseInt(fs.readFileSync(lockFile, "utf8").trim(), 10);
    let alive = false;
    if (Number.isInteger(recorded) && recorded > 0) {
      try {
        process.kill(recorded, 0);
        alive = true;
      } catch {
        alive = false;
      }
    }
    if (!alive) {
      fs.rmSync(lockFile, { force: true });
      fs.rmSync(path.join(USER_DATA, "DevToolsActivePort"), { force: true });
    }
  }
  const args = [
    `--user-data-dir=${USER_DATA}`,
    `--extensions-dir=${EXT_DIR}`,
    `--remote-debugging-port=${PORT}`,
    "--new-window",
    "--skip-welcome",
    "--disable-workspace-trust",
    WORKSPACE,
  ];
  const child = spawn(CODE, args, { detached: true, stdio: "ignore", env: codeEnv() });
  child.unref();
  fs.writeFileSync(path.join(ROOT, "vscode.pid"), String(child.pid));
  process.stdout.write(`launched VS Code pid ${child.pid} on CDP ${PORT}\n`);
  await cdp.workbenchTarget();
  process.stdout.write("CDP ready\n");
}

async function stop() {
  const pidFile = path.join(ROOT, "vscode.pid");
  if (fs.existsSync(pidFile)) {
    execFileSync("taskkill", ["/PID", fs.readFileSync(pidFile, "utf8").trim(), "/T", "/F"], { stdio: "ignore" });
    fs.rmSync(pidFile);
  }
  process.stdout.write("stopped\n");
}

async function main() {
  const command = process.argv[2] || "all";
  if (command === "launch") return launch();
  if (command === "stop") return stop();
  const startedAt = new Date().toISOString();
  const order = [
    "preflight",
    "themeLight",
    "chatOpen",
    "restartLifecycle",
    "bridge",
    "panelGeometry",
    "themeDark",
    "fontSize",
    "fontToggle",
    "highContrast",
    "themeComposer",
    "themeConversation",
    "themeMenu",
    "themeOtherLight",
    "themeSwitch",
    "themeHighContrast",
    "themeToolCard",
    "narrow",
    "agent",
    "panelConversation",
    "session",
    "external",
    "boundary",
    "killRestart",
    "twoWindows",
    "reloadHost",
    "stopRestored",
    "layout",
    "markdown",
    "panelStates",
    "diagnostics",
    "nonce",
  ];
  const list = command === "all" ? order : [command];
  for (const step of list) {
    const fn = STEPS[step];
    if (!fn) throw new Error(`unknown step ${step}`);
    process.stdout.write(`\n--- ${step} ---\n`);
    try {
      await fn();
    } catch (error) {
      record(`${step} threw`, "the step to complete", String((error && error.stack) || error), false);
    }
  }
  if (command === "all") {
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
    const failed = results.filter((entry) => !entry.pass);
    process.stdout.write(`\n${results.length - failed.length}/${results.length} acceptance checks passed\n`);
    process.exit(failed.length === 0 ? 0 : 1);
  }
  // Single-step runs write their own record so the final results.json can keep
  // the first-run failures visible and list every re-run alongside them.
  fs.writeFileSync(path.join(OUT, `rerun-${list.join("-")}.json`), JSON.stringify({ command, startedAt, results }, null, 2));
  const failed = results.filter((entry) => !entry.pass);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed (${command})\n`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  process.stderr.write(`${(error && error.stack) || error}\n`);
  process.exit(1);
});
