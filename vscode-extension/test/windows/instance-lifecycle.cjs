#!/usr/bin/env node
"use strict";

/**
 * Real Windows process-tree lifecycle tests for `chat/instances.js`.
 *
 * These tests deliberately do not use mock PIDs. Each fake DSH service is a real
 * Node process listening on a real loopback port, started through a real
 * `cmd.exe /d /s /c` wrapper — the exact process shape the extension creates for
 * `dsh.cmd`. The production identity helpers then probe them with the same
 * PowerShell/CIM and `Get-NetTCPConnection` code the extension uses.
 *
 * The scenario that motivated PR #18's lifecycle fix:
 *
 *   cmd.exe (wrapper) -> node server (listening)
 *
 * Killing only the wrapper leaves the server alive. A record whose `pid` is the
 * wrapper then looks "process-gone" even though the port, the service and the
 * session are still alive. These tests prove the service identity is recovered
 * from the listening socket, and that a PID that was really reused is never
 * adopted or killed.
 *
 * Windows only. Run with `npm run test:windows`.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const instances = require("../../chat/instances.js");

if (process.platform !== "win32") {
  console.log("SKIP: the real Windows process-tree tests need win32");
  process.exit(0);
}

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-win-proc-"));
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate, { timeoutMs = 15000, intervalMs = 150 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(intervalMs);
  }
}

/**
 * Start a real Node HTTP service through the same cmd.exe wrapper shape as the
 * extension: `cmd.exe /d /s /c ""node.exe" "<file>""`.
 *
 * The script path embeds the unique instance directory, which mirrors how every
 * DSH `--patch` argument embeds the instance directory and makes the listener's
 * command line an instance-specific ownership fact.
 */
function startWrappedService(instanceDirectory) {
  fs.mkdirSync(instanceDirectory, { recursive: true });
  const script = path.join(instanceDirectory, "service.cjs");
  fs.writeFileSync(
    script,
    `"use strict";
const http = require("node:http");
const server = http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/plain" });
  response.end("skill-studio-test-service");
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
  const result = {
    wrapper: child,
    wrapperPid: child.pid,
    port: null,
    stdout: "",
    stderr: "",
  };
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

/** Kill only one PID, never its tree. */
function killOne(pid) {
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    // already gone
  }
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
  return spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
    windowsHide: true,
    stdio: "ignore",
  });
}

test("the listening socket owner is the real service, not the cmd.exe wrapper", async () => {
  const service = await startWrappedService(path.join(ROOT, "identity"));
  try {
    const listener = await waitUntil(() => instances.probeWindowsListener(service.port));
    assert.ok(listener, "the listener must be discoverable by port");
    assert.notEqual(listener.pid, service.wrapperPid, "the wrapper PID must not be recorded as the service");
    assert.match(listener.executablePath, /node\.exe$/iu);
    assert.ok(
      instances.commandLineMentionsPath(listener.commandLine, path.join(ROOT, "identity")),
      "the service command line must embed its instance directory",
    );
  } finally {
    killTree(service.wrapperPid);
  }
});

test("wrapper gone, service alive: the instance is re-identified and adopted", async () => {
  const instanceDirectory = path.join(ROOT, "wrapper-gone");
  const service = await startWrappedService(instanceDirectory);
  let listener = null;
  try {
    listener = await waitUntil(() => instances.probeWindowsListener(service.port));
    assert.ok(listener);
    // A v1 record: the wrapper PID is what the old extension persisted.
    const wrapper = await instances.probeWindowsProcess(service.wrapperPid, { platform: "win32" });
    const record = {
      schema: 1,
      instanceId: "legacy-wrapper-only",
      owner: instances.OWNER_ID,
      pid: service.wrapperPid,
      processCreationTime: wrapper.creationTime,
      executablePath: wrapper.executablePath,
      authority: `127.0.0.1:${service.port}`,
      port: service.port,
      instanceDirectory,
    };
    killOne(service.wrapperPid);
    await waitUntil(async () => !alive(service.wrapperPid));
    assert.equal(alive(listener.pid), true, "the service must survive the wrapper");

    const verified = await instances.verifyInstance(record, {
      probeProcess: instances.probeWindowsProcess,
      probeListener: instances.probeWindowsListener,
      allowReidentify: true,
      redeem: async (authority) => ({ cookie: "dsh-auth-test=1", port: service.port, authority }),
    });
    assert.equal(verified.ok, true, `expected adoption, got ${verified.reason}`);
    assert.equal(verified.state, "alive");
    assert.ok(verified.recordPatch, "a legacy record must be upgraded");
    assert.equal(verified.recordPatch.pid, listener.pid);
    assert.equal(verified.recordPatch.service.pid, listener.pid);
    assert.equal(verified.recordPatch.service.executablePath, listener.executablePath);
  } finally {
    if (listener) killTree(listener.pid);
    killTree(service.wrapperPid);
  }
});

test("a recycled PID is never adopted or killed", async () => {
  const unrelated = startPlainNode();
  try {
    const probe = await waitUntil(() => instances.probeWindowsProcess(unrelated.pid, { platform: "win32" }));
    assert.ok(probe);
    const record = {
      schema: 2,
      instanceId: "recycled",
      owner: instances.OWNER_ID,
      pid: unrelated.pid,
      processCreationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: probe.executablePath,
      // A schema-v2 stop identity is mandatory in full; the recycled PID is then
      // rejected on its creation time before any command-line check.
      serviceCommandLine: `"${probe.executablePath}" -e "setTimeout(() => {}, 60000)"`,
      authority: "127.0.0.1:1",
      port: 1,
      instanceDirectory: path.join(ROOT, "recycled"),
      service: {
        pid: unrelated.pid,
        creationTime: "2000-01-01T00:00:00.0000000Z",
        executablePath: probe.executablePath,
        port: 1,
        authority: "127.0.0.1:1",
      },
    };
    // The identity classifier must reject the recycled PID on creation time alone.
    const identity = await instances.probeRecordIdentity(
      {
        pid: unrelated.pid,
        processCreationTime: "2000-01-01T00:00:00.0000000Z",
        executablePath: probe.executablePath,
      },
      { probeProcess: instances.probeWindowsProcess },
    );
    assert.equal(identity.status, instances.PROCESS_IDENTITY.MISMATCH);
    assert.equal(identity.reason, "creation-time-mismatch");

    const verified = await instances.verifyInstance(record, {
      probeProcess: instances.probeWindowsProcess,
      probeListener: instances.probeWindowsListener,
      allowReidentify: true,
      redeem: async (authority) => ({ cookie: "x", port: 1, authority }),
    });
    assert.equal(verified.ok, false);
    assert.equal(verified.state, "unverified");
    assert.equal(verified.reason, "service-listener-missing");

    let killed = 0;
    const stopped = await instances.stopVerified(record, {
      probeProcess: instances.probeWindowsProcess,
      killTree: async () => {
        killed += 1;
      },
    });
    assert.equal(stopped.action, "leave");
    assert.equal(killed, 0, "a recycled PID must never be taskkilled");
    assert.equal(alive(unrelated.pid), true);
  } finally {
    killTree(unrelated.pid);
  }
});

test("a stale service PID is repaired from the authenticated listener, not duplicated", async () => {
  const instanceDirectory = path.join(ROOT, "stale-pid");
  const service = await startWrappedService(instanceDirectory);
  let listener = null;
  try {
    listener = await waitUntil(() => instances.probeWindowsListener(service.port));
    assert.ok(listener);
    const record = {
      schema: 2,
      instanceId: "stale-service-pid",
      owner: instances.OWNER_ID,
      pid: 999999,
      processCreationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: "C:\\nowhere.exe",
      authority: `127.0.0.1:${service.port}`,
      port: service.port,
      instanceDirectory,
      service: {
        pid: 999999,
        creationTime: "2000-01-01T00:00:00.0000000Z",
        executablePath: "C:\\nowhere.exe",
        port: service.port,
        authority: `127.0.0.1:${service.port}`,
      },
    };
    const verified = await instances.verifyInstance(record, {
      probeProcess: instances.probeWindowsProcess,
      probeListener: instances.probeWindowsListener,
      allowReidentify: true,
      redeem: async (authority) => ({ cookie: "x", port: service.port, authority }),
    });
    assert.equal(verified.ok, true, `expected repair, got ${verified.reason}`);
    assert.equal(verified.reason, "service-reidentified");
    assert.equal(verified.recordPatch.pid, listener.pid);
  } finally {
    if (listener) killTree(listener.pid);
    killTree(service.wrapperPid);
  }
});

test("a foreign owner of the recorded authority is refused, never killed", async () => {
  const ours = path.join(ROOT, "ours");
  const foreign = await startWrappedService(path.join(ROOT, "foreign"));
  let listener = null;
  try {
    listener = await waitUntil(() => instances.probeWindowsListener(foreign.port));
    assert.ok(listener);
    const inspection = await instances.inspectAuthority(
      { port: foreign.port, instanceDirectory: ours },
      { probeListener: instances.probeWindowsListener },
    );
    assert.equal(inspection.status, "foreign");
    assert.equal(inspection.process.pid, listener.pid);
    // A foreign authority may not authorise a kill through a mismatched record.
    const record = {
      schema: 2,
      instanceId: "foreign",
      owner: instances.OWNER_ID,
      pid: 999999,
      processCreationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: "C:\\nowhere.exe",
      // A complete schema-v2 identity is required for a stop/cleanup decision; the
      // recorded process is provably gone, so only the record may be forgotten.
      serviceCommandLine: "\"C:\\nowhere.exe\" --patch c:\\instances\\ours\\companion\\cordis.patch.yml",
      authority: `127.0.0.1:${foreign.port}`,
      port: foreign.port,
      instanceDirectory: ours,
      service: {
        pid: 999999,
        creationTime: "2000-01-01T00:00:00.0000000Z",
        executablePath: "C:\\nowhere.exe",
        port: foreign.port,
        authority: `127.0.0.1:${foreign.port}`,
      },
    };
    const target = await instances.resolveStopTarget(record, {
      probeProcess: instances.probeWindowsProcess,
      probeListener: instances.probeWindowsListener,
    });
    assert.equal(target.cleanupOnly, true);
    assert.equal(target.record.instanceId, record.instanceId);
    assert.equal(alive(listener.pid), true);
  } finally {
    if (listener) killTree(listener.pid);
    killTree(foreign.wrapperPid);
  }
});

test("a verified stop kills the real service and leaves no process", async () => {
  const instanceDirectory = path.join(ROOT, "verified-stop");
  const service = await startWrappedService(instanceDirectory);
  let listener = null;
  try {
    listener = await waitUntil(() => instances.probeWindowsListener(service.port));
    assert.ok(listener);
    const record = {
      ...instances.serviceRecordFields(listener, {
        port: service.port,
        authority: `127.0.0.1:${service.port}`,
        instanceDirectory,
      }),
      instanceId: "verified-stop",
      owner: instances.OWNER_ID,
    };
    let removed = false;
    const result = await instances.stopVerified(record, {
      probeProcess: instances.probeWindowsProcess,
      killTree: instances.killProcessTree,
      waitForGone: instances.waitForProcessGone,
      removeRecord: () => {
        removed = true;
      },
    });
    assert.equal(result.action, "kill");
    assert.equal(result.cleaned, true);
    assert.equal(removed, true);
    assert.equal(alive(listener.pid), false, "the real service must be gone");
    killTree(service.wrapperPid);
    await sleep(500);
    assert.equal(alive(service.wrapperPid), false, "the wrapper must not be left behind");
  } finally {
    if (listener) killTree(listener.pid);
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
  process.stdout.write(`\n${tests.length - failed}/${tests.length} Windows process-tree tests passed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
