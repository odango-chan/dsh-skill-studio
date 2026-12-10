"use strict";

/**
 * Web entry (`browser`): used by VS Code for the Web (vscode.dev, github.dev)
 * and by `@vscode/test-web`.
 *
 * A Web Worker extension host has no Node runtime, so it cannot start the
 * loopback adapter or read the DSH credential document. This entry keeps the
 * SKILL Studio welcome view and registers the DSH Chat commands/views so the
 * workbench layout stays the same, with an explicit explanation in place of a
 * connection it cannot make.
 */

const { activateCore, deactivate, detectHostKind } = require("./core.js");

/**
 * @param {import("vscode").ExtensionContext} context
 */
function activate(context) {
  return activateCore(context);
}

module.exports = { activate, deactivate, detectHostKind };
