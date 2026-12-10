"use strict";

/**
 * Theme application commands.
 *
 * The color themes, the file icon theme and the Markdown preview styles are
 * plain manifest contributions, so they exist as soon as the extension is
 * installed — no command is required for them to be selectable. These commands
 * only give a user who wants to try them an explicit, reversible action.
 *
 * The extension must never change the user's theme on activation: the product
 * requirement is "the theme is selectable", not "installing forces it". So
 * nothing here runs unless the user invokes the command or picks the theme.
 */

const vscode = require("vscode");

/** The color theme ids this extension contributes (`contributes.themes`). */
const LIGHT_THEME_ID = "SKILL Studio Light";
const DARK_THEME_ID = "SKILL Studio Dark";
/** The icon theme id this extension contributes (`contributes.iconThemes`). */
const FILE_ICON_THEME_ID = "skill-studio-file-icons";

/** Settings keys VS Code uses for the active theme and icon theme. */
const COLOR_THEME_SETTING = "workbench.colorTheme";
const ICON_THEME_SETTING = "workbench.iconTheme";

/**
 * Apply a contributed color theme at workspace scope.
 *
 * Workspace scope is deliberate: it tries the theme for this project without
 * rewriting the user's global preferences, which is what "do not overwrite user
 * configuration" requires.
 *
 * @param {string} themeId
 * @returns {Promise<{ applied: boolean, themeId: string }>}
 */
async function applyColorTheme(themeId) {
  const configuration = vscode.workspace.getConfiguration();
  await configuration.update(COLOR_THEME_SETTING, themeId, vscode.ConfigurationTarget.Workspace);
  return { applied: configuration.get(COLOR_THEME_SETTING) === themeId, themeId };
}

/**
 * Apply the contributed file icon theme at workspace scope.
 *
 * @returns {Promise<{ applied: boolean, iconTheme: string }>}
 */
async function applyFileIconTheme() {
  const configuration = vscode.workspace.getConfiguration();
  await configuration.update(ICON_THEME_SETTING, FILE_ICON_THEME_ID, vscode.ConfigurationTarget.Workspace);
  return { applied: configuration.get(ICON_THEME_SETTING) === FILE_ICON_THEME_ID, iconTheme: FILE_ICON_THEME_ID };
}

/**
 * Register the theme commands.
 *
 * @param {import("vscode").ExtensionContext} context
 * @param {(event: string, data?: object) => object} log
 */
function registerThemeCommands(context, log) {
  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.applySkillStudioThemeLight", async () => {
      const result = await applyColorTheme(LIGHT_THEME_ID);
      log("theme.light.applied", result);
      return result;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.applySkillStudioThemeDark", async () => {
      const result = await applyColorTheme(DARK_THEME_ID);
      log("theme.dark.applied", result);
      return result;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.applySkillStudioFileIcons", async () => {
      const result = await applyFileIconTheme();
      log("theme.fileIcons.applied", result);
      return result;
    }),
  );
}

module.exports = {
  COLOR_THEME_SETTING,
  DARK_THEME_ID,
  FILE_ICON_THEME_ID,
  ICON_THEME_SETTING,
  LIGHT_THEME_ID,
  applyColorTheme,
  applyFileIconTheme,
  registerThemeCommands,
};
