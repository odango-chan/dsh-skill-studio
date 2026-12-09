#!/usr/bin/env node
/**
 * Run every unit suite and report one combined result.
 *
 * The suites stay separate files because they cover different surfaces: the
 * transport suite exercises the DSH adapter against a fake host, and the
 * appearance suite covers theme derivation, the launcher, the access-control
 * policy and the contributed assets. Keeping them separate also keeps each
 * failure easy to attribute.
 */
"use strict";

const { execFile } = require("node:child_process");
const path = require("node:path");

const SUITES = ["run.cjs", "claim.cjs", "appearance.cjs", "tool-evidence.cjs"];

function runSuite(file) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.resolve(__dirname, file)], { timeout: 180000 }, (error, stdout, stderr) => {
      resolve({ file, code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

(async () => {
  let failed = 0;
  for (const file of SUITES) {
    process.stdout.write(`\n=== ${file} ===\n`);
    const result = await runSuite(file);
    process.stdout.write(result.stdout || "");
    if (result.stderr) process.stdout.write(result.stderr);
    if (result.code !== 0) failed += 1;
  }
  process.stdout.write(`\n${SUITES.length - failed}/${SUITES.length} suites passed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
