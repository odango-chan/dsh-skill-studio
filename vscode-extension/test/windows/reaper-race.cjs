#!/usr/bin/env node
"use strict";

/**
 * Real Windows process tests for the detached reaper and the per-instance claim
 * (Issue #25).
 *
 * Every scenario uses the **production** script (`resources/reap-instance.ps1`)
 * and the **production** claim (`chat/instance-claim.js`, kernel named mutex) with
 * real processes: each fake DSH service is a real Node listener started through
 * the same `cmd.exe /d /s /c` wrapper shape the extension uses, and its identity is
 * recovered from the real listening socket with the production CIM probes.
 *
 * Determinism: contention is synchronised through the kernel mutex and through
 * reaper log/barrier files (event waits), never through random sleeps.
 *
 * Run with `npm run test:windows` (Windows CI job).
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const instances = require("../../chat/instances.js");
const claim = require("../../chat/instance-claim.js");

if (process.platform !== "win32") {
  console.log("SKIP: the real reaper/claim race tests need win32");
  process.exit(0);
}

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-reaper-race-"));
const REAPER = path.resolve(__dirname, "..", "..", "resources", "reap-instance.ps1");
const OWNER = instances.OWNER_ID;
/**
 * Optional evidence capture: with `SKILL_STUDIO_REAPER_EVIDENCE_DIR=<path>` the
 * three headline race scenarios copy their real reaper log and resulting record
 * into that directory (this is how docs/evidence/vscode-reaper-race is produced).
 */
const EVIDENCE_DIR = process.env.SKILL_STUDIO_REAPER_EVIDENCE_DIR
  ? path.resolve(process.env.SKILL_STUDIO_REAPER_EVIDENCE_DIR)
  : null;

function captureEvidence(name, logFile, record) {
  if (!EVIDENCE_DIR) return;
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  try {
    fs.copyFileSync(logFile, path.join(EVIDENCE_DIR, `${name}.reaper.log`));
    fs.copyFileSync(recordFileFor(record), path.join(EVIDENCE_DIR, `${name}.record.json`));
  } catch {
    // Evidence capture is best effort and must never change the test result.
  }
}
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate, { timeoutMs = 20000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(intervalMs);
  }
}

let instanceCounter = 0;
function nextInstanceId(label) {
  instanceCounter += 1;
  return `${label}-${process.pid}-${instanceCounter}`.replace(/[^a-z0-9-]/gu, "");
}

function instanceDirectory(name) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Start a real Node listener through the production cmd.exe wrapper shape. */
function startWrappedService(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const script = path.join(directory, "service.cjs");
  fs.writeFileSync(
    script,
    `"use strict";
const http = require("node:http");
const server = http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/plain" });
  response.end("skill-studio-reaper-race-service");
});
server.listen(0, "127.0.0.1", () => {
  process.stdout.write("PORT:" + server.address().port + "\\n");
});
setInterval(() => {}, 1000);
`,
    "utf8",
  );
  const commandLine = `"${process.execPath}" "${script}"`;
  const child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${commandLine}"`], {
    windowsVerbatimArguments: true,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const result = { wrapper: child, wrapperPid: child.pid, port: null, stdout: "", stderr: "" };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`fake service did not print a port: ${result.stderr}`)), 15000);
    child.stderr.on("data", (chunk) => {
      result.stderr += chunk.toString("utf8");
    });
    child.stdout.on("data", (chunk) => {
      result.stdout += chunk.toString("utf8");
      const match = /PORT:(\d+)/u.exec(result.stdout);
      if (!match) return;
      clearTimeout(timer);
      result.port = Number(match[1]);
      resolve(result);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      if (result.port === null) {
        clearTimeout(timer);
        reject(new Error(`fake service exited ${code} before a port: ${result.stderr}`));
      }
    });
  });
}

function killTree(pid) {
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    // already gone
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function startPlainNode() {
  return spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { windowsHide: true, stdio: "ignore" });
}

/** Wait for the real listening socket and build a complete schema-v2 record. */
async function serviceRecord(service, instanceDirectoryPath, overrides = {}) {
  const listener = await waitUntil(() => instances.probeWindowsListener(service.port));
  assert.ok(listener, "the fake service listener must be discoverable");
  return {
    ...instances.serviceRecordFields(listener, {
      port: service.port,
      authority: `127.0.0.1:${service.port}`,
      instanceDirectory: instanceDirectoryPath,
    }),
    instanceId: nextInstanceId("instance"),
    owner: OWNER,
    windowId: "test-window",
    windowProcessId: process.pid,
    state: "dormant",
    startedAt: new Date(Date.now() - 3600_000).toISOString(),
    heartbeatAt: new Date(Date.now() - 3600_000).toISOString(),
    extensionVersion: "0.4.0",
    ...overrides,
  };
}

function recordFileFor(record) {
  return path.join(ROOT, `${record.instanceId}.json`);
}

function writeRecord(record) {
  fs.writeFileSync(recordFileFor(record), `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return recordFileFor(record);
}

function readRecord(record) {
  try {
    return JSON.parse(fs.readFileSync(recordFileFor(record), "utf8"));
  } catch {
    return null;
  }
}

function tokenFileFor(record) {
  return path.join(ROOT, `${record.instanceId}.launchToken`);
}

function simulatedSecret(record, value = "launch-token") {
  if (value === null) {
    fs.rmSync(tokenFileFor(record), { force: true });
    return;
  }
  fs.writeFileSync(tokenFileFor(record), value, "utf8");
}

function tokenExists(record) {
  return fs.existsSync(tokenFileFor(record));
}

function startReaper(record, options = {}) {
  const logFile = options.logFile ?? path.join(ROOT, `${record.instanceId}.reaper.log`);
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    REAPER,
    "-RecordFile",
    recordFileFor(record),
    "-WaitSeconds",
    String(options.waitSeconds ?? 0),
    "-ClaimWaitSeconds",
    String(options.claimWaitSeconds ?? 20),
    "-LogFile",
    logFile,
  ];
  if (options.barrier) args.push("-TestClaimBarrier", options.barrier);
  const child = spawn("powershell.exe", args, { windowsHide: true, stdio: "ignore" });
  const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
  return { child, exited, logFile };
}

function readReaperLog(logFile) {
  try {
    return fs
      .readFileSync(logFile, "utf8")
      .split(/\r?\n/u)
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return { event: "unparsed", line };
        }
      });
  } catch {
    return [];
  }
}

async function waitForReaperEvent(logFile, event, timeoutMs = 20000) {
  return await waitUntil(() => readReaperLog(logFile).find((entry) => entry.event === event), { timeoutMs });
}

function logEvents(logFile) {
  return readReaperLog(logFile).map((entry) => entry.event);
}

test("adoption wins: a reaper that saw dormant re-reads the record under the claim and leaves the adopted service alive", async () => {
  const directory = instanceDirectory("adoption-wins");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  writeRecord(record);
  // Simulate the Extension Host adopting: hold the production claim BEFORE the
  // reaper starts, so the reaper must wait for the same kernel mutex.
  const held = await claim.acquireInstanceClaim({ directory: ROOT, instanceId: record.instanceId, kind: "host", waitMs: 10000 });
  assert.equal(held.ok, true, JSON.stringify(held));
  const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 30 });
  try {
    const precheck = await waitForReaperEvent(reaper.logFile, "precheck");
    assert.ok(precheck, "the reaper must have seen the dormant record before adoption persisted running");
    // Adoption commits `running` while still holding the claim, then releases.
    writeRecord({ ...record, state: "running", heartbeatAt: new Date().toISOString() });
    await claim.releaseInstanceClaim(held.claim);
    const exit = await reaper.exited;
    assert.equal(exit.code, 0, JSON.stringify(exit));
    const after = readRecord(record);
    assert.equal(after.state, "running", "the adopted record must not be rewritten by the old reaper");
    assert.equal(alive(record.pid), true, "the adopted DSH service must not be killed");
    const postclaim = (await waitForReaperEvent(reaper.logFile, "postclaim", 3000)) || readReaperLog(reaper.logFile).find((entry) => entry.event === "postclaim-skip");
    assert.ok(postclaim, "the reaper must record its post-claim decision");
    assert.ok(!logEvents(reaper.logFile).includes("stopped-proven-gone"), "no stop may happen");
    assert.ok(!logEvents(reaper.logFile).includes("taskkill"), "the adopted service must never be taskkilled");
    captureEvidence("adoption-wins", reaper.logFile, record);
  } finally {
    killTree(service.wrapperPid);
  }
});

test("reaper wins: adoption cannot acquire the claim while the reaper holds it, and only a proven-gone service is tombstoned", async () => {
  const directory = instanceDirectory("reaper-wins");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  writeRecord(record);
  simulatedSecret(record);
  const barrier = path.join(ROOT, "reaper-wins-barrier");
  fs.rmSync(`${barrier}.ready`, { force: true });
  fs.rmSync(`${barrier}.release`, { force: true });
  const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20, barrier });
  try {
    const ready = await waitUntil(() => fs.existsSync(`${barrier}.ready`), { timeoutMs: 20000 });
    assert.ok(ready, "the reaper must acquire the claim");
    // A real competing acquisition (the adoption side) must be refused while the
    // kernel mutex is held by the reaper.
    const blocked = await claim.acquireInstanceClaim({ directory: ROOT, instanceId: record.instanceId, kind: "host", waitMs: 750 });
    assert.equal(blocked.ok, false, "adoption must not acquire the claim while the reaper holds it");
    assert.equal(blocked.reason, "claim-busy", `unexpected claim result: ${JSON.stringify(blocked)}`);
    fs.writeFileSync(`${barrier}.release`, "release", "utf8");
    const exit = await reaper.exited;
    assert.equal(exit.code, 0, JSON.stringify(exit));
    assert.equal(alive(record.pid), false, "the proven-gone service must be stopped");
    const after = readRecord(record);
    assert.equal(after.state, "stopped", "a proven-gone service must leave a stopped tombstone, not GONE-claimed silence");
    assert.equal(after.stopVerified, true);
    assert.equal(tokenExists(record), true, "the reaper cannot read VS Code secrets; it must not pretend to delete the token");
    const events = logEvents(reaper.logFile);
    assert.ok(events.includes("claim-acquired"));
    assert.ok(events.includes("stopped-proven-gone"), JSON.stringify(events));
    captureEvidence("reaper-wins", reaper.logFile, record);

    // After the reaper released, adoption may acquire the (now free) claim, but the
    // tombstone proves the service gone: the next activation deletes record AND
    // token together, and only after re-proving it gone.
    const free = await claim.acquireInstanceClaim({ directory: ROOT, instanceId: record.instanceId, kind: "host", waitMs: 5000 });
    assert.equal(free.ok, true);
    await claim.releaseInstanceClaim(free.claim);
    const deleted = [];
    const cleanup = await instances.cleanupStoppedRecord(after, {
      probeProcess: instances.probeWindowsProcess,
      removeRecord: (entry) => {
        deleted.push(`record:${entry.instanceId}`);
        fs.rmSync(recordFileFor(entry), { force: true });
      },
      forgetSecret: (instanceId) => {
        deleted.push(`token:${instanceId}`);
        simulatedSecret(record, null);
      },
    });
    assert.equal(cleanup.cleaned, true, JSON.stringify(cleanup));
    assert.deepEqual(deleted.sort(), [`record:${record.instanceId}`, `token:${record.instanceId}`].sort());
    assert.equal(readRecord(record), null, "the tombstone record must be deleted after proof");
    assert.equal(tokenExists(record), false, "the launch token must be deleted with the record");
  } finally {
    killTree(service.wrapperPid);
  }
});

test("a reaper whose holder crashed recovers the abandoned mutex and then stops the dormant service", async () => {
  const directory = instanceDirectory("abandoned-reaper");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  writeRecord(record);
  // Simulate a crashed Extension Host: a child Node process acquires the claim and
  // exits without releasing. Its helper notices the parent is gone, Windows
  // abandons the mutex, and the real reaper must recover it.
  const fixture = path.join(ROOT, "crash-holder.cjs");
  const marker = path.join(ROOT, "crash-holder.marker");
  const claimModule = path.resolve(__dirname, "..", "..", "chat", "instance-claim.js");
  fs.writeFileSync(
    fixture,
    `"use strict";
const fs = require("node:fs");
const claim = require(${JSON.stringify(claimModule)});
(async () => {
  const acquired = await claim.acquireInstanceClaim({ directory: ${JSON.stringify(ROOT)}, instanceId: ${JSON.stringify(record.instanceId)}, kind: "host", waitMs: 20000 });
  fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ ok: acquired.ok }));
  process.exit(0);
})().catch((error) => { fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ ok: false, error: String(error) })); process.exit(3); });
`,
    "utf8",
  );
  const holder = spawn(process.execPath, [fixture], { windowsHide: true, stdio: "ignore" });
  try {
    const markerValue = await waitUntil(() => {
      try {
        return JSON.parse(fs.readFileSync(marker, "utf8"));
      } catch {
        return null;
      }
    });
    assert.ok(markerValue && markerValue.ok, JSON.stringify(markerValue));
    // Abrupt crash: kill the holder tree so its PowerShell helper dies while the
    // kernel mutex is owned. Windows marks it abandoned; the reaper must recover it.
    try {
      execFileSync("taskkill", ["/PID", String(holder.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } catch {
      // already gone
    }
    await waitUntil(() => holder.exitCode !== null);
    const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20 });
    const exit = await reaper.exited;
    assert.equal(exit.code, 0);
    const events = logEvents(reaper.logFile);
    // The crashed holder's mutex is either abandoned (waiter was queued) or already
    // free when the reaper waits; both are automatic kernel recovery. What matters
    // is that the claim was acquired and the reaper acted instead of blocking.
    assert.ok(
      events.includes("claim-acquired") || events.includes("claim-abandoned-recovered"),
      `the reaper must recover the crashed holder's claim: ${JSON.stringify(events)}`,
    );
    assert.equal(alive(record.pid), false, "after crash recovery the reaper must stop the proven service");
    assert.equal(readRecord(record).state, "stopped");
    fs.rmSync(fixture, { force: true });
  } finally {
    holder.kill();
    killTree(service.wrapperPid);
  }
});

test("taskkill failure keeps the record, the identity and the launch token", async () => {
  const directory = instanceDirectory("taskkill-failed");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory, { state: "running", heartbeatAt: new Date().toISOString() });
  const recordFile = writeRecord(record);
  simulatedSecret(record);
  const tokenBefore = fs.readFileSync(tokenFileFor(record), "utf8");
  let pending = null;
  let removed = false;
  const result = await instances.stopVerified(record, {
    probeProcess: instances.probeWindowsProcess,
    killTree: async () => ({ ok: false, exitCode: 5 }),
    removeRecord: () => {
      removed = true;
    },
    forgetSecret: () => {
      removed = true;
    },
    markCleanupPending: (_entry, decision) => {
      pending = decision;
      const latest = JSON.parse(fs.readFileSync(recordFile, "utf8"));
      latest.state = "cleanup-pending";
      latest.cleanupReason = decision.reason;
      fs.writeFileSync(recordFile, JSON.stringify(latest, null, 2), "utf8");
    },
  });
  try {
    assert.equal(result.killed, false);
    assert.equal(result.cleaned, false);
    assert.equal(result.killExitCode, 5);
    assert.equal(pending.reason, "taskkill-failed");
    assert.equal(removed, false, "a failed taskkill must not delete the record or the token");
    assert.equal(alive(record.pid), true, "the real service must still be alive");
    assert.equal(fs.existsSync(recordFile), true);
    assert.equal(JSON.parse(fs.readFileSync(recordFile, "utf8")).state, "cleanup-pending");
    assert.equal(fs.readFileSync(tokenFileFor(record), "utf8"), tokenBefore, "the launch token must be preserved");
  } finally {
    killTree(service.wrapperPid);
  }
});

test("taskkill success without a confirmed exit keeps the record and the launch token", async () => {
  const directory = instanceDirectory("taskkill-unconfirmed");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory, { state: "running", heartbeatAt: new Date().toISOString() });
  const recordFile = writeRecord(record);
  simulatedSecret(record);
  let pending = null;
  let removed = false;
  const result = await instances.stopVerified(record, {
    probeProcess: instances.probeWindowsProcess,
    killTree: async () => ({ ok: true, exitCode: 0 }),
    // The real service is deliberately still alive: "taskkill exit 0" is not proof.
    waitForGone: async () => false,
    removeRecord: () => {
      removed = true;
    },
    forgetSecret: () => {
      removed = true;
    },
    markCleanupPending: (_entry, decision) => {
      pending = decision;
      const latest = JSON.parse(fs.readFileSync(recordFile, "utf8"));
      latest.state = "cleanup-pending";
      latest.cleanupReason = decision.reason;
      fs.writeFileSync(recordFile, JSON.stringify(latest, null, 2), "utf8");
    },
  });
  try {
    assert.equal(result.killed, true);
    assert.equal(result.cleaned, false, "an unconfirmed exit must not clean up");
    assert.equal(pending.reason, "process-still-alive");
    assert.equal(removed, false);
    assert.equal(alive(record.pid), true);
    assert.equal(JSON.parse(fs.readFileSync(recordFile, "utf8")).state, "cleanup-pending");
    assert.equal(tokenExists(record), true);
  } finally {
    killTree(service.wrapperPid);
  }
});

test("a schema-v2 record with missing identity is never stopped and keeps its recovery material", async () => {
  const directory = instanceDirectory("identity-missing");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  // Remove the instance-specific command line and the unique directory: the stop
  // identity is incomplete, so the reaper must fail closed.
  record.serviceCommandLine = null;
  record.instanceDirectory = null;
  writeRecord(record);
  simulatedSecret(record);
  const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20 });
  try {
    const exit = await reaper.exited;
    assert.equal(exit.code, 0);
    assert.equal(alive(record.pid), true, "an incomplete identity must never authorise a kill");
    const after = readRecord(record);
    assert.equal(after.state, "cleanup-pending");
    assert.equal(after.cleanupReason, "no-recorded-service-command-line");
    assert.equal(tokenExists(record), true);
    const events = logEvents(reaper.logFile);
    assert.ok(events.includes("identity-unknown"), JSON.stringify(events));
    assert.ok(!events.includes("taskkill"), "no kill may be attempted");
  } finally {
    killTree(service.wrapperPid);
  }
});

test("PID reuse: a foreign process is never touched and the old record is only tombstoned", async () => {
  const directory = instanceDirectory("pid-reuse");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  killTree(service.wrapperPid);
  await waitUntil(() => !alive(record.pid));
  const unrelated = startPlainNode();
  try {
    const probe = await waitUntil(() => instances.probeWindowsProcess(unrelated.pid));
    assert.ok(probe);
    // Same PID, different process (creation time mismatch) => original service is
    // provably gone; the live PID must not be touched.
    writeRecord({
      ...record,
      pid: unrelated.pid,
      processCreationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: probe.executablePath,
      service: { ...record.service, pid: unrelated.pid, creationTime: "2000-01-01T00:00:00.0000000Z", executablePath: probe.executablePath },
    });
    const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20 });
    const exit = await reaper.exited;
    assert.equal(exit.code, 0);
    assert.equal(alive(unrelated.pid), true, "a recycled PID must never be taskkilled");
    const after = readRecord(record);
    assert.equal(after.state, "stopped", "a proven-gone original service may be tombstoned");
    assert.equal(after.cleanupReason, "pid-reused");
    assert.ok(!logEvents(reaper.logFile).includes("taskkill"));
  } finally {
    killTree(unrelated.pid);
  }
});

test("a reaper never stops a record that is not this extension's own", async () => {
  const directory = instanceDirectory("not-ours");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory, { owner: "someone-else" });
  writeRecord(record);
  const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20 });
  try {
    const exit = await reaper.exited;
    assert.equal(exit.code, 0);
    assert.equal(probeAlive(record.pid), true);
    const after = readRecord(record);
    assert.equal(after.owner, "someone-else");
    assert.notEqual(after.state, "stopped");
  } finally {
    killTree(service.wrapperPid);
  }
});

function probeAlive(pid) {
  return alive(pid);
}

test("a non-ASCII instance path is decoded as UTF-8, stopped, and never corrupted by the reaper", async () => {
  const directory = instanceDirectory("非ASCII-实例目录");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  // The Node-side production probes must also report the real Unicode command
  // line: PowerShell 5.1 defaults to ANSI stdout, so this is what makes the
  // per-instance ownership fact usable on a CJK profile.
  assert.ok(
    instances.commandLineMentionsPath(record.serviceCommandLine, directory),
    `the listener probe must preserve the CJK instance path: ${record.serviceCommandLine}`,
  );
  const authority = await instances.inspectAuthority(record, { probeListener: instances.probeWindowsListener });
  assert.equal(authority.status, "match", "a CJK-path instance must be identifiable by the Node probe");
  writeRecord(record);
  simulatedSecret(record);
  const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 20 });
  try {
    const exit = await reaper.exited;
    assert.equal(exit.code, 0, JSON.stringify(exit));
    assert.equal(alive(record.pid), false, "the real CJK-path service must be stopped");
    const after = readRecord(record);
    assert.equal(after.state, "stopped");
    assert.equal(
      after.instanceDirectory,
      directory,
      "the reaper must read/write the Node-written UTF-8 record without ANSI mojibake",
    );
    assert.equal(after.serviceCommandLine, record.serviceCommandLine);
    assert.ok(
      instances.commandLineMentionsPath(after.serviceCommandLine, directory),
      "the persisted command line must embed the CJK instance directory",
    );
    assert.ok(
      !logEvents(reaper.logFile).includes("identity-unknown"),
      `a correct UTF-8 identity must not be classified as unknown: ${JSON.stringify(logEvents(reaper.logFile))}`,
    );
    captureEvidence("non-ascii-path", reaper.logFile, record);
  } finally {
    killTree(service.wrapperPid);
  }
});

test("a reaper does not stop anything while a live owner holds the claim (claim-timeout)", async () => {
  const directory = instanceDirectory("claim-timeout");
  const service = await startWrappedService(directory);
  const record = await serviceRecord(service, directory);
  writeRecord(record);
  simulatedSecret(record);
  const held = await claim.acquireInstanceClaim({
    directory: ROOT,
    instanceId: record.instanceId,
    kind: "host",
    waitMs: 10000,
  });
  assert.equal(held.ok, true, JSON.stringify(held));
  try {
    const reaper = startReaper(record, { waitSeconds: 0, claimWaitSeconds: 2 });
    const exit = await reaper.exited;
    assert.equal(exit.code, 0);
    assert.equal(alive(record.pid), true, "the reaper must not kill while a live claim holder exists");
    const after = readRecord(record);
    assert.equal(after.state, "dormant", "the live owner's record must not be rewritten");
    assert.equal(tokenExists(record), true);
    const events = logEvents(reaper.logFile);
    assert.ok(events.includes("claim-timeout"), JSON.stringify(events));
    assert.ok(!events.includes("taskkill"), "no taskkill may happen without the claim");
  } finally {
    await claim.releaseInstanceClaim(held.claim);
    killTree(service.wrapperPid);
  }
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
  process.stdout.write(`\n${tests.length - failed}/${tests.length} reaper race tests passed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
