"use strict";

/**
 * Node entry (`main`): used by the VS Code Desktop extension host.
 *
 * This entry is the only one that can host the real DSH Chat, because the
 * loopback adapter needs Node's `http`/`net` and must read the DSH signing
 * secret from `$DSH_HOME/.credentials.yaml`.
 */

const { activateCore, deactivate, detectHostKind } = require("./core.js");

/**
 * @param {import("vscode").ExtensionContext} context
 */
function activate(context) {
  return activateCore(context, {
    createChatView({ context: chatContext, log, state, patch, output }) {
      const hostApi = require("./chat/host.js");
      const { DshChatView } = require("./chat/view.js");
      return new DshChatView({
        context: chatContext,
        hostApi,
        log,
        state,
        patch,
        output,
      });
    },
  });
}

module.exports = { activate, deactivate, detectHostKind };
