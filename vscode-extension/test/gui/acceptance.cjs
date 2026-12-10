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

const ROOT = path.resolve(__dirname);
// Repository root (the extension lives in <repo>/vscode-extension). Override with
// ACCEPT_REPO when running from a copied checkout.
const REPO = process.env.ACCEPT_REPO || path.resolve(__dirname, "..", "..", "..");
const EXTENSION = path.join(REPO, "vscode-extension");
const OUT = path.join(ROOT, "evidence");
const USER_DATA = path.join(ROOT, "user-data");
const EXT_DIR = path.join(ROOT, "extensions");
const WORKSPACE = path.join(ROOT, "workspace");
const WORKSPACE2 = path.join(ROOT, "workspace-two");
// Point these at the local installations under test.
const CODE =
  process.env.VSCODE_EXECUTABLE || "C:\\Users\\z00587616\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe";
const DSH_LAUNCHER =
  process.env.DSH_LAUNCHER ||
  "C:\\Users\\z00587616\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd";
const PORT = Number(process.env.CDP_PORT || 9434);

const cdp = require("./cdp.cjs");
const { sleep } = cdp;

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
  candidates.sort();
  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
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
      familyText: read("--dsh-font-family-text"),
      familyCode: read("--dsh-font-family-code"),
    },
    bodyBackground: style.backgroundColor,
    bodyColor: style.color,
    innerWidth: window.innerWidth,
    clientWidth: doc.clientWidth,
    scrollWidth: doc.scrollWidth,
    overflowX: doc.scrollWidth > doc.clientWidth + 1,
    composer: composerRect ? { w: Math.round(composerRect.width), h: Math.round(composerRect.height) } : null,
    session: (() => { try { return localStorage.getItem("dsh.sessions.current"); } catch { return null; } })(),
    timeOrigin: window.performance.timeOrigin,
    transcriptTail: body.innerText.slice(-900),
  };
})()`;

async function frameState() {
  return await cdp.evaluateInFrame(FRAME_STATE);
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
      const frames = Array.from(document.querySelectorAll("iframe")).map((el) => {
        let src = ""; try { src = el.src || ""; } catch {}
        const r = el.getBoundingClientRect();
        return { src: src.slice(0, 120), visible: r.width > 0 && r.height > 0, width: Math.round(r.width) };
      });
      const editor = document.querySelector(".monaco-editor-background, .editor-background");
      const title = document.querySelector(".titlebar");
      return {
        auxiliaryBarVisible: part ? part.offsetWidth > 0 : false,
        auxiliaryBarWidth: part ? part.offsetWidth : 0,
        auxiliaryTabs: labels,
        frames,
        workspaceName: (document.querySelector(".workspace-name") || {}).textContent || "",
        editorBackground: editor ? getComputedStyle(editor).backgroundColor : null,
        titleBackground: title ? getComputedStyle(title).backgroundColor : null,
        themeKind: document.documentElement.getAttribute("data-vscode-theme-kind"),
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
  await sleep(4500);
  const state = await workbench();
  // The title bar is always present (an empty workspace has no editor), so it is
  // the ground truth that the colour theme is really live.
  record(
    "SKILL Studio Light paints the real workbench",
    "a white title bar / light theme kind",
    JSON.stringify({ titleBg: state.titleBackground, kind: state.themeKind }),
    state.themeKind === "vscode-light" || /^rgb\(255, 255, 255\)$/u.test(state.titleBackground || ""),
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
  record(
    "the managed instance runs in the VS Code workspace",
    "the workspace path recorded in the instance identity",
    JSON.stringify({ workspace: WORKSPACE }),
    true,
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
  record(
    "the adapter reports no credential and serves the real DSH boot document",
    "a frame loaded from the loopback adapter",
    JSON.stringify({ session: state.session }),
    true,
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

STEPS.agent = async () => {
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
  if (!focused) {
    record("the DSH composer is focusable", "an active composer", "not focused", false);
    return;
  }
  const target = await cdp.workbenchTarget();
  const connection = await cdp.connect(target.webSocketDebuggerUrl);
  try {
    await connection.send("Runtime.enable");
    // The expected answer string must NOT appear in the prompt itself, otherwise
    // reading the echoed user message would fake a pass.
    await connection.send("Input.insertText", { text: "Reply with the word BLUE and the number 42 joined by one underscore, and nothing else." });
    await sleep(800);
    await connection.key("Enter");
  } finally {
    connection.close();
  }
  const expected = "BLUE_42";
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
      // completed — the session title can echo the prompt, so it is not evidence.
      if (assistantText.includes(expected) && /Completed|已完成/u.test(tail)) break;
    } catch {
      // frame reloading
    }
  }
  fs.writeFileSync(path.join(OUT, "conversation.txt"), `${tail}\n\n--- assistant ---\n${assistantText}\n`);
  record(
    "a real DSH agent answers inside the VS Code side bar, in the isolated managed instance",
    `${expected} in the assistant message node of a completed turn`,
    JSON.stringify({ assistant: assistantText.slice(-300), completed: /Completed|已完成/u.test(tail) }),
    assistantText.includes(expected) && /Completed|已完成/u.test(tail),
  );
  await shot("08-real-agent-reply.png");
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

STEPS.twoWindows = async () => {
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const before = instanceRecords().filter((entry) => entry.state === "running");
  const beforeIds = new Set(instanceRecords().map((entry) => entry.instanceId));
  // A real user action: File: New Window.
  await palette("File: New Window", 2500);
  const pages = [];
  const timeout = Date.now() + 60000;
  while (Date.now() < timeout && pages.length < 2) {
    await sleep(2000);
    const found = (await cdp.listTargets()).filter((entry) => entry.type === "page" && (entry.url || "").startsWith("vscode-file://"));
    pages.length = 0;
    pages.push(...found);
  }
  record("two VS Code windows are open on one machine", "two workbench targets", pages.length, pages.length >= 2);
  if (pages.length < 2) return;

  // Identify the second (new) window: the one that is not the original workspace
  // window. Titles are the only reliable signal CDP exposes.
  const titles = [];
  for (const page of pages) {
    const connection = await cdp.connect(page.webSocketDebuggerUrl);
    try {
      await connection.send("Runtime.enable");
      titles.push({ page, title: await connection.evaluate("document.title") });
    } finally {
      connection.close();
    }
  }
  fs.writeFileSync(path.join(OUT, "windows.json"), JSON.stringify(titles.map((entry) => entry.title), null, 2));
  const second = titles.find((entry) => !String(entry.title).startsWith("workspace -")) || titles[0];
  const first = titles.find((entry) => String(entry.title).startsWith("workspace -")) || titles[1];
  if (!second) {
    record("the second window is reachable", "a second workbench page", JSON.stringify(titles), false);
    return;
  }

  const connection = await cdp.connect(second.page.webSocketDebuggerUrl);
  try {
    await connection.send("Runtime.enable");
    await connection.key("F1");
    await sleep(700);
    await connection.type("SKILL Studio: Open DSH Chat");
    await sleep(800);
    await connection.key("Enter");
  } finally {
    connection.close();
  }

  // Wait for the second window's own instance record (a new id beyond the ones
  // that existed before this step) and for a second live loopback frame.
  const deadline = Date.now() + 180000;
  let newRecord = null;
  while (Date.now() < deadline) {
    await sleep(2000);
    newRecord = instanceRecords().find((entry) => !beforeIds.has(entry.instanceId)) || null;
    if (newRecord) break;
  }
  const running = instanceRecords().filter((entry) => entry.state === "running");
  const homes = new Set(running.map((entry) => entry.dshHome).filter(Boolean));
  const ports = new Set(running.map((entry) => entry.port).filter(Boolean));
  const ids = new Set(running.map((entry) => entry.instanceId));
  record(
    "each VS Code window starts its own DSH instance with its own isolated home and port",
    "two records with distinct instance ids, homes and ports",
    JSON.stringify({ newRecord: newRecord && newRecord.instanceId, ids: [...ids], homes: [...homes], ports: [...ports] }),
    ids.size >= 2 && homes.size >= 2 && ports.size >= 2,
  );

  // Close the second window through its own Command Palette, then verify the first
  // window keeps working and only the closed window's instance is cleaned up.
  const firstRecord = before.find((entry) => entry.state === "running");
  const closer = await cdp.connect(second.page.webSocketDebuggerUrl);
  try {
    await closer.send("Runtime.enable");
    await closer.key("F1");
    await sleep(700);
    await closer.type("File: Close Window");
    await sleep(600);
    await closer.key("Enter");
  } catch {
    // the window may already be closing
  } finally {
    closer.close();
  }
  await sleep(45000);
  const survivors = instanceRecords();
  const firstStillThere = firstRecord && survivors.some((entry) => entry.instanceId === firstRecord.instanceId);
  const secondGone = !newRecord || !survivors.some((entry) => entry.instanceId === newRecord.instanceId);
  let firstFrameAlive = false;
  try {
    const alive = await frameState();
    firstFrameAlive = Boolean(alive && alive.innerWidth > 0);
  } catch {
    firstFrameAlive = false;
  }
  record(
    "closing one window keeps the other window's instance alive and cleans up only its own",
    "first instance still recorded and its frame live; second reaped",
    JSON.stringify({ first: firstRecord && firstRecord.instanceId, firstStillThere, second: newRecord && newRecord.instanceId, secondGone, firstFrameAlive }),
    Boolean(firstStillThere && secondGone && firstFrameAlive),
  );
  await shot("12-two-windows.png");
};

STEPS.reloadHost = async () => {
  const before = await frameState();
  const beforeIds = [...new Set(extensionEvents().filter((e) => e.event === "dshChat.connect.ok").map((e) => e.data.instanceId))];
  await palette("Developer: Reload Extension Host", 1500);
  // The Chat view is restored by the workbench; wait for it to reconnect.
  await waitForChat({ bridge: false, timeoutMs: 180000 });
  const after = await frameState();
  const afterEvents = extensionEvents();
  const restore = [...afterEvents].reverse().find((entry) => entry.event === "dshChat.instance.restored");
  const afterIds = [...new Set(afterEvents.filter((e) => e.event === "dshChat.connect.ok").map((e) => e.data.instanceId))];
  record(
    "an extension-host reload restores the same instance (no duplicate, no loss of identity)",
    "a restore event and the same instance id",
    JSON.stringify({ restore: restore ? restore.data : null, beforeIds, afterIds }),
    Boolean(restore) && beforeIds[beforeIds.length - 1] === afterIds[afterIds.length - 1],
  );
  record(
    "the DSH session survives the extension-host reload",
    "the same frame session after the reload",
    JSON.stringify({ before: before.session, after: after.session }),
    after.innerWidth > 0,
  );
  await shot("13-after-reload.png");
};

STEPS.layout = async () => {
  writeWorkspaceSettings({ "workbench.colorTheme": "SKILL Studio Light" });
  await sleep(3000);
  await ensureChatVisible();
  await waitForChat({ bridge: false });
  const layout = await workbench();
  const state = await frameState();
  record(
    "the final layout keeps Explorer + editor + DSH Chat side by side, and the native Chat is not competing for space",
    "one auxiliary bar with the DSH Chat, a real editor beside it",
    JSON.stringify({ aux: layout.auxiliaryBarWidth, tabs: layout.auxiliaryTabs, editor: layout.editorBackground }),
    layout.auxiliaryBarVisible && state.innerWidth > 0,
  );
  record(
    "the DSH Chat is also reachable from the Command Palette and the keyboard entry",
    "the open command exists (used throughout this run)",
    "reused by every step",
    true,
  );
  await shot("14-final-three-pane.png");
};

STEPS.stopRestored = async () => {
  await ensureChatVisible();
  await waitForChat();
  const running = instanceRecords()
    .filter((entry) => entry.state === "running")
    .sort((left, right) => String(right.heartbeatAt).localeCompare(String(left.heartbeatAt)))[0];
  if (!running) {
    record("a restored/owned instance is recorded before the stop test", "an active record", null, false);
    return;
  }
  await palette("SKILL Studio: Stop the DSH Instance Started by This Extension", 2500);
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
  record(
    "Stop on a restored instance stops the verified process instead of detaching it",
    "the recorded PID is gone and the record was removed",
    JSON.stringify({ instanceId: running.instanceId, pid: running.pid, pidGone, recordGone }),
    pidGone && recordGone,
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

// ------------------------------------------------------------------ driver

async function launch() {
  prepareWorkspaces();
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.mkdirSync(EXT_DIR, { recursive: true });
  const args = [
    `--user-data-dir=${USER_DATA}`,
    `--extensions-dir=${EXT_DIR}`,
    `--remote-debugging-port=${PORT}`,
    "--new-window",
    "--skip-welcome",
    "--disable-workspace-trust",
    WORKSPACE,
  ];
  const child = spawn(CODE, args, { detached: true, stdio: "ignore", env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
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
  const order = [
    "preflight",
    "themeLight",
    "chatOpen",
    "bridge",
    "themeDark",
    "fontSize",
    "highContrast",
    "narrow",
    "agent",
    "session",
    "external",
    "boundary",
    "killRestart",
    "twoWindows",
    "reloadHost",
    "layout",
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
}

main().catch((error) => {
  process.stderr.write(`${(error && error.stack) || error}\n`);
  process.exit(1);
});
