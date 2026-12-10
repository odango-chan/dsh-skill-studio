#!/usr/bin/env node
/**
 * Generate the shipped DSH theme artifacts from the single contract source.
 *
 * The canonical theme definition is `dsh-companion/contract.cjs`. Two generated
 * files are derived from it and committed:
 *
 *  - `dsh-companion/client.template.js` + the contract  → `dsh-companion/client.js`
 *    (the self-contained DSH client bundle deployed into a managed instance and
 *    usable standalone);
 *  - the contract                                        → `theme/dsh-theme-contract.cjs`
 *    (the copy the VS Code extension and its Webview payload builder consume).
 *
 * `--check` regenerates in memory and fails when a committed artifact is stale,
 * which is what keeps the VS Code side from silently maintaining a second
 * palette (Issue #19: DSH Theme is the future standalone product; SKILL Studio
 * is only an integrator).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

/** Module id the DSH loader registers; must equal the package name. */
const MODULE_ID = "@odango-chan/dsh-skill-studio-theme-bridge";

function read(relative) {
  return readFileSync(resolve(root, relative), "utf8");
}

/** The generated artifacts, computed deterministically from the sources. */
function generate() {
  const contract = read("dsh-companion/contract.cjs");
  const template = read("dsh-companion/client.template.js");
  const marker = "/*__DSH_THEME_CONTRACT__*/";
  if (template.split(marker).length !== 2) {
    throw new Error(`client.template.js must contain exactly one ${marker} marker`);
  }
  const inlined = template.replace(
    marker,
    ["/* --- begin inlined contract.cjs --- */", contract.trimEnd(), "/* --- end inlined contract.cjs --- */"].join("\n"),
  );
  const client = [
    "// GENERATED FILE — do not edit.",
    "// Source: dsh-companion/contract.cjs + dsh-companion/client.template.js",
    "// Regenerate with: npm run build:theme",
    "window.__ModuleLoader__.load({",
    `  id: ${JSON.stringify(MODULE_ID)},`,
    "  factory() {",
    '    "use strict";',
    inlined,
    "  },",
    "});",
    "",
  ].join("\n");
  return { client, contract };
}

function main() {
  const { client, contract } = generate();
  const outputs = [
    ["dsh-companion/client.js", client],
    ["theme/dsh-theme-contract.cjs", contract],
  ];
  let stale = 0;
  for (const [relative, content] of outputs) {
    const target = resolve(root, relative);
    if (check) {
      let current = "";
      try {
        current = readFileSync(target, "utf8");
      } catch {
        current = "";
      }
      if (current !== content) {
        stale += 1;
        process.stderr.write(`stale generated artifact: ${relative} (run npm run build:theme)\n`);
      }
      continue;
    }
    writeFileSync(target, content, "utf8");
    process.stdout.write(`wrote ${relative} (${Buffer.byteLength(content)} bytes)\n`);
  }
  if (check && stale > 0) process.exit(1);
  if (check) process.stdout.write("theme artifacts are up to date\n");
}

main();
