#!/usr/bin/env node
/**
 * Unit tests for the real tool-card evidence rule used by the GUI acceptance.
 *
 * Each case is one false-positive path a review of the acceptance found: a path
 * or label match, another tool's sentinel, an `error`/`stopped` read row, or a
 * sentinel that never rendered into a result. These run in plain Node, without
 * VS Code or DSH, so the rule stays covered on CI even when the GUI step cannot
 * run.
 */
"use strict";

const assert = require("node:assert");

const { evaluateToolCardEvidence } = require("../gui/tool-evidence.cjs");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const SENTINEL = "SKILL_STUDIO_TOOL_SENTINEL_unit_test_only";
const PATH_ONLY = "C:\\workspace\\.acceptance\\tool-sentinel.txt";

/** One probed `[data-chat-call-id]` row; text is the row's own textContent. */
function row(overrides = {}) {
  return { callId: "call_read", tool: "read", state: "ok", text: "", labels: [], ...overrides };
}

// ------------------------------------------------------------ read row states

test("a read row that ended in error with only the path is not success", () => {
  const evidence = evaluateToolCardEvidence([row({ state: "error", text: `Read failed ${PATH_ONLY}: ENOENT` })], SENTINEL);
  assert.equal(evidence.pass, false);
  assert.equal(evidence.matchedCallId, null);
  assert.equal(evidence.readRowCount, 1);
  assert.equal(evidence.okReadRowCount, 0);
  assert.deepEqual(evidence.rejectedReadStates, ["error"]);
});

test("a stopped read row with only the path is not success", () => {
  const evidence = evaluateToolCardEvidence([row({ state: "stopped", text: `Read ${PATH_ONLY}` })], SENTINEL);
  assert.equal(evidence.pass, false);
  assert.equal(evidence.matchedCallId, null);
  assert.equal(evidence.readRowCount, 1);
  assert.equal(evidence.okReadRowCount, 0);
  assert.deepEqual(evidence.rejectedReadStates, ["stopped"]);
});

// --------------------------------------------------------- false-positive rows

test("another tool row carrying the sentinel is not a read result", () => {
  const evidence = evaluateToolCardEvidence(
    [
      row({ callId: "call_read", state: "ok", text: `Read ${PATH_ONLY}` }),
      row({ callId: "call_shell", tool: "bash", state: "ok", text: `cat ${PATH_ONLY}\n${SENTINEL}` }),
    ],
    SENTINEL,
  );
  assert.equal(evidence.pass, false, "a non-read row must never satisfy the read evidence");
  assert.equal(evidence.matchedCallId, null);
  assert.equal(evidence.readRowCount, 1);
  assert.equal(evidence.okReadRowCount, 1);
});

test("a write row containing the sentinel is not a read result", () => {
  const evidence = evaluateToolCardEvidence(
    [row({ callId: "call_write", tool: "write", state: "ok", text: `Wrote ${SENTINEL} to ${PATH_ONLY}` })],
    SENTINEL,
  );
  assert.equal(evidence.pass, false);
  assert.equal(evidence.matchedCallId, null);
  assert.equal(evidence.readRowCount, 0);
  assert.equal(evidence.okReadRowCount, 0);
});

test("an ok read row with only the input path (no sentinel content) is not success", () => {
  const evidence = evaluateToolCardEvidence([row({ state: "ok", text: `Read ${PATH_ONLY}` })], SENTINEL);
  assert.equal(evidence.pass, false);
  assert.equal(evidence.matchedCallId, null);
  assert.equal(evidence.readRowCount, 1);
  assert.equal(evidence.okReadRowCount, 1);
  assert.deepEqual(evidence.rejectedReadStates, []);
});

test("a sentinel that only appears in labels is not result content", () => {
  const evidence = evaluateToolCardEvidence(
    [row({ state: "ok", text: `Read ${PATH_ONLY}`, labels: [SENTINEL, `Read ${PATH_ONLY}`] })],
    SENTINEL,
  );
  assert.equal(evidence.pass, false, "aria-labels/titles describe the input, not the rendered result");
  assert.equal(evidence.matchedCallId, null);
});

test("an empty sentinel can never be proof", () => {
  const evidence = evaluateToolCardEvidence([row({ state: "ok", text: `${PATH_ONLY} 1 second line` })], "");
  assert.equal(evidence.pass, false);
  assert.equal(evidence.matchedCallId, null);
});

// ------------------------------------------------------------- success basis

test("the same ok read row containing the sentinel in its result text is success", () => {
  const evidence = evaluateToolCardEvidence(
    [
      row({
        callId: "call_read",
        state: "ok",
        // Exactly the shape a probed row has: summary + path + expanded body.
        text: `Read ${PATH_ONLY}Code block${PATH_ONLY}1 ${SENTINEL}2 second line for the read toolInspect`,
      }),
    ],
    SENTINEL,
  );
  assert.equal(evidence.pass, true);
  assert.equal(evidence.matchedCallId, "call_read");
  assert.equal(evidence.readRowCount, 1);
  assert.equal(evidence.okReadRowCount, 1);
  assert.deepEqual(evidence.rejectedReadStates, []);
});

test("the success basis is the ok read row that owns the sentinel, not a sibling read row", () => {
  const evidence = evaluateToolCardEvidence(
    [
      row({ callId: "call_read_path", state: "ok", text: `Read ${PATH_ONLY}` }),
      row({ callId: "call_read_result", state: "ok", text: `Read ${PATH_ONLY} ${SENTINEL}` }),
    ],
    SENTINEL,
  );
  assert.equal(evidence.pass, true);
  assert.equal(evidence.matchedCallId, "call_read_result");
  assert.equal(evidence.readRowCount, 2);
  assert.equal(evidence.okReadRowCount, 2);
});

test("an ok read row containing the sentinel passes even when other read rows failed", () => {
  const evidence = evaluateToolCardEvidence(
    [
      row({ callId: "call_failed", state: "error", text: `Read ${PATH_ONLY}: denied` }),
      row({ callId: "call_ok", state: "ok", text: `Read ${PATH_ONLY} ${SENTINEL}` }),
    ],
    SENTINEL,
  );
  assert.equal(evidence.pass, true);
  assert.equal(evidence.matchedCallId, "call_ok");
  assert.equal(evidence.readRowCount, 2);
  assert.equal(evidence.okReadRowCount, 1);
  assert.deepEqual(evidence.rejectedReadStates, ["error"]);
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await Promise.race([
        fn(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("test timed out after 20 s")), 20000)),
      ]);
      process.stdout.write(`  ok  ${name}\n`);
    } catch (error) {
      failures += 1;
      process.stdout.write(`  FAIL ${name}\n`);
      process.stdout.write(`       ${(error && error.stack) || error}\n`);
    }
  }
  process.stdout.write(`\n${tests.length - failures}/${tests.length} unit tests passed\n`);
  process.exit(failures === 0 ? 0 : 1);
})();
