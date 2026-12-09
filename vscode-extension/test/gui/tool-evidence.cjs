"use strict";

/**
 * Pure evidence rules for the real tool-card GUI acceptance.
 *
 * The acceptance step asks a real DSH agent to read a sentinel file and then
 * decides whether a real read result rendered. Only ONE shape proves that:
 *
 *   the SAME `[data-tool=read]` row has `data-state="ok"` AND that row's own
 *   textContent contains the sentinel, which lives only in the workspace file
 *   and never in the prompt.
 *
 * Everything weaker is a known false positive:
 *   - the prompt names the sentinel file path, so path/label matches prove only
 *     that the user asked for the read, not that its result rendered;
 *   - a label/title is input metadata, not result content;
 *   - the agent can echo the sentinel into another tool row or its reply;
 *   - `error` / `stopped` rows are terminal failures, never a successful read.
 *
 * The rules live in this dependency-free module so `test/unit/tool-evidence.cjs`
 * can cover every false-positive path in plain Node, and the GUI acceptance runs
 * the exact same function instead of a hand-copied variant.
 */

/** `data-tool` value of DSH's built-in read tool. */
const READ_TOOL = "read";
/** `data-state` value DSH renders once a tool call finished successfully. */
const OK_STATE = "ok";

/** Normalise a probed state for diagnostics: an absent state is still a rejection. */
function describeState(state) {
  return typeof state === "string" && state.length > 0 ? state : "(missing)";
}

/**
 * Decide whether the probed tool rows prove that a real read result rendered.
 *
 * @param {Array<{ callId?: string|null, tool?: string|null, state?: string|null, text?: string, labels?: string[] }>} calls
 *   Raw rows from the tool-call DOM. `text` is the row's own textContent (summary,
 *   input and the expanded result body), never whole-page text. `labels` is
 *   accepted for shape compatibility but deliberately ignored: aria-labels and
 *   titles describe the input, not the result.
 * @param {string} sentinel Random content that exists only in the read file.
 * @returns {{ pass: boolean, matchedCallId: string|null, readRowCount: number, okReadRowCount: number, rejectedReadStates: string[] }}
 *   `rejectedReadStates` lists every non-`ok` read-row state (deduplicated) so
 *   the evidence file shows *why* a read row was not the success basis.
 */
function evaluateToolCardEvidence(calls, sentinel) {
  const rows = Array.isArray(calls) ? calls : [];
  const readRows = rows.filter((call) => call && call.tool === READ_TOOL);
  const okReadRows = readRows.filter((call) => call.state === OK_STATE);

  const rejectedReadStates = [];
  for (const call of readRows) {
    const state = describeState(call.state);
    if (state !== OK_STATE && !rejectedReadStates.includes(state)) rejectedReadStates.push(state);
  }

  // An empty sentinel can never be proof: `includes("")` is always true.
  const needle = typeof sentinel === "string" ? sentinel : "";
  const matched =
    needle.length > 0
      ? okReadRows.find((call) => typeof call.text === "string" && call.text.includes(needle))
      : undefined;

  return {
    pass: Boolean(matched),
    matchedCallId: matched && matched.callId != null ? String(matched.callId) : null,
    readRowCount: readRows.length,
    okReadRowCount: okReadRows.length,
    rejectedReadStates,
  };
}

module.exports = { evaluateToolCardEvidence, READ_TOOL, OK_STATE };
