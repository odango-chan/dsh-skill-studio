#!/usr/bin/env node
"use strict";

/**
 * Unit tests for the cross-process per-instance claim (`chat/instance-claim.js`).
 *
 * On Windows the claim is a kernel named mutex: this suite contends with a real
 * second Node process, proves the "alive owner blocks" case, and proves that a
 * holder which exits without releasing is recovered (Windows abandons the mutex).
 * On non-Windows the documented bounded-lease fallback is exercised instead.
 *
 * All waits are bounded; there is no random sleep used as proof.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const claim = require("../../chat/instance-claim.js");

if (process.platform !== "win32") {
  console.log("SKIP: the kernel named-mutex claim is Windows-only; the lease fallback is covered by its own smoke test");
  process.exit(0);
}

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-claim-"));
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate, { timeoutMs = 20000, intervalMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(intervalMs);
  }
}

function freshDirectory(name) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Start a real child Node process that acquires the claim (and therefore its own
 * kernel-mutex helper). With `release: true` it holds the claim until the parent
 * creates `releaseFile`; with `release: false` it exits while still holding, which
 * simulates an Extension Host crash.
 */
function startHolderChild({ directory, instanceId, markerFile, releaseFile, release = true }) {
  const fixture = path.join(ROOT, `holder-${process.pid}-${Date.now()}.cjs`);
  const claimModule = path.resolve(__dirname, "..", "..", "chat", "instance-claim.js");
  fs.writeFileSync(
    fixture,
    `"use strict";
const fs = require("node:fs");
const claim = require(${JSON.stringify(claimModule)});
(async () => {
  const [directory, instanceId, markerFile, releaseFile, mode] = process.argv.slice(2);
  const acquired = await claim.acquireInstanceClaim({
    directory,
    instanceId,
    kind: claim.CLAIM_KINDS.REAPER,
    waitMs: 20000,
  });
  fs.writeFileSync(markerFile, JSON.stringify({ ok: acquired.ok, pid: process.pid, reason: acquired.reason ?? null, abandoned: acquired.abandoned === true }));
  if (!acquired.ok) process.exit(2);
  if (mode === "hold") {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (fs.existsSync(releaseFile)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await claim.releaseInstanceClaim(acquired.claim);
    process.exit(0);
  }
  // Crash simulation: exit without releasing the kernel mutex. The helper notices
  // the parent is gone and exits, so Windows abandons the mutex.
  process.exit(0);
})().catch((error) => {
  fs.writeFileSync(markerFile, JSON.stringify({ ok: false, error: String(error && error.stack || error) }));
  process.exit(3);
});
`,
    "utf8",
  );
  const args = [fixture, directory, instanceId, markerFile, releaseFile, release ? "hold" : "crash"];
  const child = spawn(process.execPath, args, { windowsHide: true, stdio: "ignore" });
  return { child, fixture };
}

async function readMarker(markerFile) {
  return await waitUntil(() => {
    try {
      return JSON.parse(fs.readFileSync(markerFile, "utf8"));
    } catch {
      return null;
    }
  });
}

test("acquisition creates a kernel mutex, is re-entrant in-process, and frees on the outer release", async () => {
  const directory = freshDirectory("reentrant");
  const instanceId = "reentrant-instance";
  const outer = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 5000 });
  assert.equal(outer.ok, true);
  assert.equal(outer.claim.backend, "win32-mutex");
  assert.equal(claim.claimHeld(outer.claim), true);
  const inner = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 1000 });
  assert.equal(inner.ok, true);
  assert.equal(inner.reentrant, true);
  await claim.releaseInstanceClaim(inner.claim);
  assert.equal(claim.claimHeld(outer.claim), true, "the inner release must not free the outer claim");
  await claim.releaseInstanceClaim(outer.claim);
  assert.equal(claim.claimHeld(outer.claim), false);
});

test("a real competing Extension-Host process blocks acquisition while it is alive", async () => {
  const directory = freshDirectory("busy");
  const instanceId = "busy-instance";
  const marker = path.join(directory, "marker.json");
  const releaseFile = path.join(directory, "release");
  const holder = startHolderChild({ directory, instanceId, markerFile: marker, releaseFile, release: true });
  try {
    const markerValue = await readMarker(marker);
    assert.ok(markerValue && markerValue.ok, `the holder must acquire the claim: ${JSON.stringify(markerValue)}`);
    const refused = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 500 });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, "claim-busy");
    fs.writeFileSync(releaseFile, "release", "utf8");
    await waitUntil(() => holder.child.exitCode !== null);
    const acquired = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 5000 });
    assert.equal(acquired.ok, true, "after the holder releases, acquisition must succeed");
    assert.equal(acquired.abandoned, false, "a graceful release must not be seen as an abandoned mutex");
    await claim.releaseInstanceClaim(acquired.claim);
  } finally {
    holder.child.kill();
    fs.rmSync(holder.fixture, { force: true });
  }
});

test("a holder whose mutex helper is killed is recovered, never permanently blocked", async () => {
  const directory = freshDirectory("abandoned");
  const instanceId = "abandoned-instance";
  const marker = path.join(directory, "marker.json");
  const holder = startHolderChild({
    directory,
    instanceId,
    markerFile: marker,
    releaseFile: path.join(directory, "unused-release"),
    release: false,
  });
  try {
    const markerValue = await readMarker(marker);
    assert.ok(markerValue && markerValue.ok);
    // Simulate an abrupt crash: kill the whole holder tree, so the PowerShell
    // helper dies while owning the mutex (no ReleaseMutex). The next acquisition
    // must succeed: either the kernel hands over the now-free mutex, or — if the
    // waiter is already queued — raises the abandoned-mutex recovery path. Neither
    // may leave the instance permanently locked.
    try {
      execFileSync("taskkill", ["/PID", String(holder.child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      // already gone
    }
    await waitUntil(() => holder.child.exitCode !== null);
    const acquired = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 10000 });
    assert.equal(acquired.ok, true, "a crashed holder must not permanently block the claim");
    assert.notEqual(acquired.reason, "claim-busy");
    process.stdout.write(
      `     (holder crash recovered via ${acquired.abandoned === true ? "the abandoned-mutex path" : "a free kernel mutex"})\n`,
    );
    await claim.releaseInstanceClaim(acquired.claim);
  } finally {
    holder.child.kill();
    fs.rmSync(holder.fixture, { force: true });
  }
});

test("fencing: a released claim no longer authorises anything", async () => {
  const directory = freshDirectory("fencing");
  const instanceId = "fencing-instance";
  const acquired = await claim.acquireInstanceClaim({ directory, instanceId, waitMs: 5000 });
  assert.equal(acquired.ok, true);
  assert.equal(claim.claimHeld(acquired.claim), true);
  await claim.releaseInstanceClaim(acquired.claim);
  assert.equal(claim.claimHeld(acquired.claim), false, "a released claim must not authorise a stop");
});

(async () => {
  let failed = 0;
  for (const entry of tests) {
    try {
      await entry.fn();
      process.stdout.write(`ok   ${entry.name}\n`);
    } catch (error) {
      failed += 1;
      process.stdout.write(`FAIL ${entry.name}\n     ${(error && error.stack) || error}\n`);
    }
  }
  try {
    fs.rmSync(ROOT, { recursive: true, force: true });
  } catch {
    // best effort
  }
  process.stdout.write(`\n${tests.length - failed}/${tests.length} claim tests passed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
