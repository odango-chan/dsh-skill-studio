// GENERATED FILE — do not edit.
// Source: dsh-companion/contract.cjs + dsh-companion/client.template.js
// Regenerate with: npm run build:theme
window.__ModuleLoader__.load({
  id: "@odango-chan/dsh-skill-studio-theme-bridge",
  factory() {
    "use strict";
// Client half of the SKILL Studio theme companion.
//
// TEMPLATE: `scripts/build-theme.mjs` inlines `contract.cjs` at the marked
// position and wraps this body in the DSH module-loader factory, producing the
// shipped `client.js`. Edit this file (or `contract.cjs`), never `client.js`.
//
// This is a prebuilt DSH Web client bundle in the CJS-in-factory format the DSH
// module loader expects. Executing the shipped file only REGISTERS a lazy
// factory for the module id that equals the package name; the factory body runs
// at materialization time. Everything with side effects lives inside apply() and
// is registered with ctx.effect so disposal releases it.
//
// Why this file exists: DSH's official third-party theme extension point
// (`ctx.theme.overrideTokens`) is only reachable from a real DSH client plugin.
// In managed mode the VS Code extension deploys this package into the instance
// it started and loads it through the documented `--patch` loader overlay, so
// nothing is installed into the user's DSH profile. In standalone mode (plain
// DSH, no embedding frame) the same bundle applies the SKILL Studio brand
// defaults from the contract without any VS Code dependency.
//
// Verified API facts this file depends on (DSH 0.2.2-rc.5, client-ui-theme):
//  - `ctx.theme.overrideTokens(source, tokens)` takes `{ light, dark }` pairs and
//    throws on a bare string; re-calling with the same source replaces that layer.
//  - Token NAMES are NOT validated, so a typo is silently inert — hence the
//    contract's verified allow-list below plus the live `exportInspectTokens()`.
//  - `setFontSize` / `setFontFamily` write DURABLE settings into the active DSH
//    profile, which is a user-visible side effect an embedder must not cause, so
//    this bridge deliberately never calls them and carries the sizes itself.
//  - `inject: ['theme']` holds activation until the service exists instead of
//    throwing, which keeps a host without the theme plugin from breaking.

const CONTRACT = (() => {
  const module = { exports: {} };
  const exports = module.exports;
  /* --- begin inlined contract.cjs --- */
"use strict";

/**
 * DSH Theme contract — the single source of the SKILL Studio appearance for
 * DeepSeek Harness.
 *
 * This module is deliberately pure: no `vscode`, no DOM, no Node built-ins and
 * no imports. It is the *canonical* definition, owned by the DSH-side plugin so
 * it never depends on VS Code:
 *
 *  1. the DSH theme companion's own `client.js` (inlined by
 *     `scripts/build-theme.mjs`), which also applies the brand defaults when it
 *     runs standalone in plain DSH;
 *  2. the SKILL Studio VS Code extension (`theme/sync.js`, via the generated
 *     `theme/dsh-theme-contract.cjs` copy) and the Webview shell payload;
 *  3. the tests and the acceptance harness.
 *
 * The extension copies below are generated from this file and parity-checked by
 * `npm run check`; the VS Code side must never hand-maintain a second palette.
 * See `docs/design/02-dsh-theme-productization.md` and Issue #19.
 *
 * Design split (see the same document):
 *
 *  - **VS Code owns the base theme.** Surfaces, text, borders, fonts and the
 *    semantic state colours are followed from the editor's resolved
 *    `--vscode-*` values in managed mode.
 *  - **DSH Theme owns the brand.** The brand palette and every brand/interactive
 *    state below are fixed SKILL Studio values and must NOT follow VS Code's
 *    `button.background`/`focusBorder`; otherwise switching VS Code themes
 *    repaints the DSH brand.
 *  - **Semantic colours stay semantic.** Success/error/warning/info continue to
 *    follow the host theme's own semantic ids; nothing is turned green merely
 *    for brand consistency.
 *  - **High contrast wins.** In a high-contrast VS Code theme every rule falls
 *    back to the editor's contrast colours; the brand pair is not forced, and a
 *    user `extraTokens` entry may not override a token a high-contrast rule owns.
 *    When a sparse or custom high-contrast theme omits a probe id, the rule uses
 *    a high-contrast *semantic* fallback derived from the host's contrast
 *    foreground/border/background, never the ordinary Light/Dark palette, and
 *    the fallback is reported through {@link resolveOverrides} diagnostics
 *    instead of being presented as a contrast-verified value.
 *
 * Payload protocol 1.0 (unchanged, compatibility boundary): the embedding shell
 * still sends the same `skill-studio/theme` / `skill-studio/theme-clear`
 * messages with a resolved `tokens` map and `{ light, dark }` pairs. This module
 * only changes *how those pairs are derived*, never the wire contract, the
 * nonce/origin/allow-list validation or the lifecycle.
 */

/** Version of this contract document. Bumped when the palette/rule model changes. */
const CONTRACT_VERSION = "2.0";

/** Theme payload contract spoken with SKILL Studio's embedding shell (frozen). */
const PAYLOAD_SCHEMA = "1.0";

/**
 * `overrideTokens` layer source key. One layer per source, replaced on apply.
 * Kept at the shipped 0.4.0 value so the applied-layer identity and diagnostics
 * do not change; the product split renames the package, not the layer.
 */
const LAYER_SOURCE = "skill-studio-theme-bridge";

/** Compile-time facts about the DSH release the token names were verified against. */
const VERIFIED_DSH_VERSION = "0.2.2-rc.5";

/**
 * SKILL Studio brand palette.
 *
 * Light values are the shipped 0.4.0 brand colours (`#0C8E7B` brand,
 * `#087E72` primary, `#056D64` hover, `#E5F6EF` selected, `#F0F6F4` light
 * interaction, `#20314A` text, `#E1E7EF` border, `#FFFFFF` canvas). Dark values
 * are the shipped dark pair (`#2FB39C`, `#28A08B`, `#1F3A35`, `#15171B`,
 * `#1B1E24`, `#2C313A`, `#E6EBF2`).
 *
 * The derived neutrals are intentionally near-neutral (a green-grey hint, not a
 * green wash) so the brand reads through the interactive accents instead of
 * through every surface.
 */
const BRAND_PALETTE = Object.freeze({
  light: Object.freeze({
    /** Primary brand green for text/accents. */
    accent: "#0C8E7B",
    /** Primary action fill (send, primary button). */
    primary: "#087E72",
    /** Primary action hover. */
    hover: "#056D64",
    /** Primary action pressed. */
    active: "#045A53",
    /** Brand-coloured legible ink on light surfaces (badges, links). */
    ink: "#0B7165",
    /** Foreground drawn on a brand fill. */
    onColor: "#FFFFFF",
    /** Brand selection / user bubble background. */
    selected: "#E5F6EF",
    /** Low-intensity brand surface (toolbars, ghost fills). */
    subtle: "#F0F6F4",
    /** Low-intensity brand hover surface. */
    subtleHover: "#E3F1EC",
    /** Composer / module surface. */
    module: "#F5F9F7",
    /** Card surface used by tool/plan cards. */
    card: "#F7F9F8",
    /** Card hover. */
    cardHover: "#EFF4F2",
    /** Selector chip (attach circle, model select). */
    selector: "#EDF3F0",
    /** User message bubble. */
    bubble: "#F0F6F4",
    /** Disabled primary fill. */
    dimmed: "#C7E3DC",
    /** Focus ring / selected border. */
    focus: "#31A795",
    /** Brand link. */
    link: "#087E72",
    /** Focus ring used on brand fills. */
    floatingFill: "#FFFFFF",
    floatingHover: "#F0F6F4",
    /** Translucent interactive washes. */
    hoverWash: "rgba(12, 142, 123, 0.08)",
    hoverWashAccent: "rgba(12, 142, 123, 0.16)",
    activeWash: "rgba(12, 142, 123, 0.14)",
    /** Thinking ("deep diving") and shimmer accents. */
    shimmer: "rgba(12, 142, 123, 0.38)",
    shimmerFaint: "#7FBFB3",
    /** Brand-owned neutral surfaces for markdown/code chrome. */
    neutralInline: "#EFF4F2",
    neutralPlaceholder: "#E6EDEA",
    neutralBlock: "#F3F6F5",
    neutralBlockBanner: "#EBF0EE",
    /** Card tile overlay. */
    tile: "rgba(240, 246, 244, 0.6)",
    /** On-color for switches. */
    switchThumb: "#FFFFFF",
  }),
  dark: Object.freeze({
    accent: "#2FB39C",
    primary: "#2FB39C",
    hover: "#28A08B",
    active: "#228C7A",
    ink: "#7FD9C4",
    onColor: "#0B1714",
    selected: "#1F3A35",
    subtle: "#1D2326",
    subtleHover: "#232D2A",
    module: "#1B1E24",
    card: "#1E2426",
    cardHover: "#242C2E",
    selector: "#262E31",
    bubble: "#1F3A35",
    dimmed: "#274740",
    focus: "#2FB39C",
    link: "#3FC9B0",
    floatingFill: "#23292B",
    floatingHover: "#2B3431",
    hoverWash: "rgba(47, 179, 156, 0.14)",
    hoverWashAccent: "rgba(47, 179, 156, 0.22)",
    activeWash: "rgba(47, 179, 156, 0.20)",
    shimmer: "rgba(47, 179, 156, 0.45)",
    shimmerFaint: "#2A7A6D",
    neutralInline: "#20262A",
    neutralPlaceholder: "#1A1F22",
    neutralBlock: "#1B1F23",
    neutralBlockBanner: "#171A1E",
    tile: "rgba(255, 255, 255, 0.05)",
    switchThumb: "#E6EBF2",
  }),
});

/**
 * Fallback tones, used only when a probe colour id is unset. These mirror the
 * shipped SKILL Studio colour themes; they are not a second palette, only a
 * degradation path.
 */
const FALLBACK_COLORS = Object.freeze({
  light: Object.freeze({
    canvas: "#FFFFFF",
    surface: "#FFFFFF",
    raised: "#F5F7F6",
    foreground: "#20314A",
    secondary: "#697E97",
    tertiary: "#8FA0B4",
    border: "#E1E7EF",
    accent: "#0C8E7B",
    onColor: "#FFFFFF",
  }),
  dark: Object.freeze({
    canvas: "#15171B",
    surface: "#1B1E24",
    raised: "#22262E",
    foreground: "#E6EBF2",
    secondary: "#98A4B3",
    tertiary: "#7D8896",
    border: "#2C313A",
    accent: "#2FB39C",
    onColor: "#101815",
  }),
});

/**
 * Brand rules: SKILL Studio owns these values. `brand` names a `BRAND_PALETTE`
 * key; `ids`/`hc` are the high-contrast fallbacks (and the managed values when a
 * high-contrast VS Code theme must win over the brand).
 */
const BRAND_RULES = Object.freeze([
  // Brand accent and primary action.
  { token: "--dsw-alias-brand-primary", brand: "primary", ids: ["button.background", "activityBarBadge.background", "focusBorder"], hc: ["button.background", "focusBorder"], fallback: "accent" },
  { token: "--dsw-alias-brand-primary-invert", brand: "onColor", ids: ["button.foreground"], hc: ["button.foreground"], fallback: "onColor" },
  { token: "--dsw-alias-brand-primary-new-colorprimary-new-color", brand: "primary", ids: ["button.background"], hc: ["button.background"], fallback: "accent" },
  { token: "--dsw-alias-brand-text", brand: "ink", ids: ["button.background", "textLink.foreground"], hc: ["button.background"], fallback: "accent" },
  { token: "--dsw-alias-button-primary-fill", brand: "primary", ids: ["button.background"], hc: ["button.background"], fallback: "accent" },
  { token: "--dsw-alias-button-primary-hover", brand: "hover", ids: ["button.hoverBackground"], hc: ["button.hoverBackground"], fallback: "accent" },
  { token: "--dsw-alias-button-primary-dimmed", brand: "dimmed", ids: ["button.secondaryBackground"], hc: ["button.secondaryBackground"], fallback: "surface" },
  // DSH ships the composer's send button on the info fill; for SKILL Studio the
  // send button is the primary action, so the product accent owns it.
  { token: "--dsw-alias-button-info-fill", brand: "primary", ids: ["button.background"], hc: ["button.background"], fallback: "accent" },
  { token: "--dsw-alias-button-info-hover", brand: "hover", ids: ["button.hoverBackground"], hc: ["button.hoverBackground"], fallback: "accent" },
  // Focus, selection, links and product emphasis.
  { token: "--dsw-alias-border-selected", brand: "focus", ids: ["focusBorder"], hc: ["focusBorder"], fallback: "accent" },
  { token: "--dsw-alias-link", brand: "link", ids: ["textLink.foreground", "editorLink.activeForeground"], hc: ["textLink.foreground"], fallback: "accent" },
  { token: "--dsw-alias-state-business-primary", brand: "primary", ids: ["focusBorder", "editorInfo.foreground"], hc: ["focusBorder", "editorInfo.foreground"], fallback: "accent" },
  { token: "--dsw-alias-state-business-tertiary", brand: "selected", ids: ["editorInfo.foreground"], hc: ["editorWidget.background"], fallback: "raised" },
  // Agent "thinking" emphasis.
  { token: "--dsw-alias-label-deep-diving", brand: "primary", ids: ["foreground"], hc: ["foreground"], fallback: "foreground" },
  { token: "--dsw-alias-label-deep-diving-shimmer", brand: "shimmerFaint", ids: ["foreground"], hc: ["foreground"], fallback: "secondary" },
  { token: "--dsw-alias-label-shimmer", brand: "shimmer", ids: ["foreground"], hc: ["foreground"], fallback: "foreground" },
  // Brand-related product surfaces.
  { token: "--dsw-specific-bubble-highlight", brand: "selected", ids: ["list.activeSelectionBackground"], hc: ["list.activeSelectionBackground"], fallback: "raised" },
  { token: "--dsw-specific-sidebar-nav-item-active-accent", brand: "selected", ids: ["list.activeSelectionBackground"], hc: ["list.activeSelectionBackground"], fallback: "raised" },
  { token: "--dsw-specific-sidebar-right-flash", brand: "primary", ids: ["activityBarBadge.background"], hc: ["activityBarBadge.background"], fallback: "accent" },
]);

/**
 * Brand-owned neutrals: fixed values that replace DSH's bluish defaults (the
 * "blue-grey" leftovers) without depending on VS Code. In managed mode they
 * hold across every VS Code theme; in high contrast they defer to the editor.
 */
const NEUTRAL_RULES = Object.freeze([
  // The preview badge and other "bluish" labels read brand ink, not navy.
  { token: "--dsw-alias-label-primary-bluish", neutral: "ink", ids: ["foreground"], hc: ["foreground"], fallback: "foreground" },
  // User message bubble must separate from the canvas in light and dark.
  { token: "--dsw-specific-bubble", neutral: "bubble", ids: ["list.inactiveSelectionBackground", "editorWidget.background"], hc: ["editorWidget.background"], fallback: "raised" },
  // Toolbar / secondary buttons.
  { token: "--dsw-alias-button-tool-bar-fill", neutral: "subtle", ids: ["button.secondaryBackground", "editorWidget.background"], hc: ["button.secondaryBackground"], fallback: "surface" },
  { token: "--dsw-alias-button-tool-bar-hover", neutral: "subtleHover", ids: ["toolbar.hoverBackground", "list.hoverBackground"], hc: ["toolbar.hoverBackground"], fallback: "raised" },
  // Floating and ghost controls over content.
  { token: "--dsw-alias-button-floating-fill", neutral: "floatingFill", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "canvas" },
  { token: "--dsw-alias-button-floating-hover", neutral: "floatingHover", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  { token: "--dsw-alias-button-ghost-active-fill", neutral: "subtle", ids: ["list.activeSelectionBackground"], hc: ["list.activeSelectionBackground"], fallback: "surface" },
  { token: "--dsw-alias-button-ghost-active-hover", neutral: "subtleHover", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  { token: "--dsw-alias-button-ghost-active-border", neutral: "focus", ids: ["focusBorder"], hc: ["focusBorder"], fallback: "accent" },
  // Cards and modules.
  { token: "--dsw-alias-card-fill", neutral: "card", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-alias-card-fill-hover", neutral: "cardHover", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  { token: "--dsw-alias-card-tile-fill", neutral: "tile", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-alias-bg-module-platform", neutral: "module", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-specific-selector", neutral: "selector", ids: ["dropdown.background", "input.background"], hc: ["dropdown.background"], fallback: "raised" },
  { token: "--dsw-specific-tip", neutral: "subtle", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-specific-sidebar-nav-item-active", neutral: "subtle", ids: ["list.inactiveSelectionBackground"], hc: ["list.activeSelectionBackground"], fallback: "raised" },
  { token: "--dsw-alias-switch-thumb", neutral: "switchThumb", ids: ["button.foreground"], hc: ["button.foreground"], fallback: "onColor" },
  // Interactive washes: brand-tinted instead of DSH's navy-tinted black.
  { token: "--dsw-alias-interactive-bg-hover", neutral: "hoverWash", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  { token: "--dsw-alias-interactive-bg-hover-accent", neutral: "hoverWashAccent", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  { token: "--dsw-alias-interactive-bg-active", neutral: "activeWash", ids: ["list.activeSelectionBackground"], hc: ["list.activeSelectionBackground"], fallback: "raised" },
  { token: "--dsw-alias-interactive-bg-hover-solid", neutral: "subtle", ids: ["list.hoverBackground"], hc: ["list.hoverBackground"], fallback: "raised" },
  // Markdown chrome owned by the product (neutral, never a blue or green wash).
  { token: "--dsw-alias-markdown-inline-code", neutral: "neutralInline", ids: ["editor.background"], hc: ["editor.background"], fallback: "raised" },
  { token: "--dsw-alias-markdown-placeholder", neutral: "neutralPlaceholder", ids: ["editor.background"], hc: ["editor.background"], fallback: "raised" },
  { token: "--dsw-alias-markdown-tag", neutral: "subtle", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "raised" },
  { token: "--dsw-alias-markdown-code-segment-selected", neutral: "floatingFill", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-alias-markdown-code-segment-unselected", neutral: "neutralBlock", ids: ["editorGroupHeader.tabsBackground", "editorWidget.background"], hc: ["editorGroupHeader.tabsBackground"], fallback: "raised" },
]);

/**
 * Context rules: values the editor/host owns. In managed mode they follow the
 * resolved VS Code colours; in standalone mode they are not applied at all, so
 * DSH's own base palette stays in charge.
 */
const CONTEXT_RULES = Object.freeze([
  { token: "--dsw-alias-bg-base", ids: ["editor.background"], hc: ["editor.background"], fallback: "canvas" },
  { token: "--dsw-alias-bg-layer-1", ids: ["sideBar.background"], hc: ["sideBar.background"], fallback: "surface" },
  { token: "--dsw-alias-bg-layer-2", ids: ["editorWidget.background", "sideBar.background"], hc: ["editorWidget.background"], fallback: "surface" },
  { token: "--dsw-alias-bg-layer-3", ids: ["editorHoverWidget.background", "editorWidget.background"], hc: ["editorHoverWidget.background"], fallback: "raised" },
  { token: "--dsw-alias-bg-overlay", ids: ["notifications.background", "editorWidget.background"], hc: ["notifications.background"], fallback: "raised" },
  { token: "--dsw-alias-bg-skeleton", ids: ["editorWidget.background"], hc: ["editorWidget.background"], fallback: "raised" },
  { token: "--dsw-alias-border-l1", ids: ["panel.border", "sideBar.border"], hc: ["contrastBorder", "panel.border"], fallback: "border" },
  { token: "--dsw-alias-border-l2", ids: ["sideBar.border", "panel.border"], hc: ["contrastBorder", "panel.border"], fallback: "border" },
  { token: "--dsw-alias-border-l2-darkmode-thin", ids: ["sideBar.border", "panel.border"], hc: ["contrastBorder", "panel.border"], fallback: "border" },
  { token: "--dsw-alias-border-l3", ids: ["editorGroup.border", "panel.border"], hc: ["contrastBorder", "editorGroup.border"], fallback: "border" },
  { token: "--dsw-alias-border-l4", ids: ["editorWidget.border", "panel.border"], hc: ["contrastBorder", "editorWidget.border"], fallback: "border" },
  { token: "--dsw-alias-label-primary", ids: ["foreground", "editor.foreground"], hc: ["foreground"], fallback: "foreground" },
  { token: "--dsw-alias-label-primary-dimmed", ids: ["foreground", "editor.foreground"], hc: ["foreground"], fallback: "foreground" },
  { token: "--dsw-alias-label-primary-foreground", ids: ["button.foreground", "editor.background"], hc: ["button.foreground"], fallback: "onColor" },
  { token: "--dsw-alias-label-primary-inverted", ids: ["editor.background", "sideBar.background"], hc: ["editor.background"], fallback: "canvas" },
  { token: "--dsw-alias-label-secondary", ids: ["descriptionForeground", "foreground"], hc: ["foreground"], fallback: "secondary" },
  { token: "--dsw-alias-label-tertiary", ids: ["disabledForeground", "descriptionForeground"], hc: ["descriptionForeground"], fallback: "tertiary" },
  { token: "--dsw-alias-label-caption", ids: ["descriptionForeground", "foreground"], hc: ["descriptionForeground"], fallback: "tertiary" },
  { token: "--dsw-alias-label-dimmed", ids: ["disabledForeground", "descriptionForeground"], hc: ["disabledForeground"], fallback: "tertiary" },
  { token: "--dsw-alias-label-on-color", ids: ["button.foreground", "editor.background"], hc: ["button.foreground"], fallback: "onColor" },
  // Semantic state colours stay semantic (host-owned).
  { token: "--dsw-alias-state-error-primary", ids: ["errorForeground", "editorError.foreground"], hc: ["errorForeground"], fallback: "foreground" },
  // A success colour has no interactive meaning: when a high-contrast theme omits
  // every success probe it degrades to the contrast TEXT tone, not the focus
  // accent (which would paint "success" in the focus orange of HC themes).
  { token: "--dsw-alias-state-success-primary", ids: ["gitDecoration.addedResourceForeground", "terminal.ansiGreen"], hc: ["gitDecoration.addedResourceForeground"], fallback: "accent", hcFallback: "foreground" },
  { token: "--dsw-alias-state-warn-primary", ids: ["editorWarning.foreground", "list.warningForeground"], hc: ["editorWarning.foreground"], fallback: "foreground" },
  { token: "--dsw-alias-state-warn-label", ids: ["editorWarning.foreground", "list.warningForeground"], hc: ["editorWarning.foreground"], fallback: "foreground" },
  { token: "--dsw-alias-state-idle-primary", ids: ["disabledForeground", "descriptionForeground"], hc: ["disabledForeground"], fallback: "tertiary" },
  // Markdown/code: neutral, clean surfaces from the host theme.
  { token: "--dsw-alias-markdown-code-block", ids: ["textCodeBlock.background", "editorWidget.background"], hc: ["textCodeBlock.background", "editor.background"], fallback: "raised" },
  { token: "--dsw-alias-markdown-code-block-banner", ids: ["editorGroupHeader.tabsBackground", "editorWidget.background"], hc: ["editorGroupHeader.tabsBackground"], fallback: "raised" },
  { token: "--dsw-alias-markdown-citation", ids: ["editorWidget.background", "editor.background"], hc: ["editorWidget.background"], fallback: "raised" },
  // Menus, dropdowns, popups, tooltips.
  { token: "--dsw-alias-menu-group-header-fill", ids: ["menu.background", "editorWidget.background"], hc: ["menu.background"], fallback: "raised" },
  { token: "--dsw-alias-menu-icon", ids: ["foreground", "menu.foreground"], hc: ["foreground"], fallback: "foreground" },
  { token: "--dsw-alias-tooltip-bg", ids: ["editorHoverWidget.background", "editorWidget.background"], hc: ["editorHoverWidget.background"], fallback: "raised" },
  { token: "--dsw-alias-tooltip-label", ids: ["editorHoverWidget.foreground", "foreground"], hc: ["editorHoverWidget.foreground"], fallback: "foreground" },
  { token: "--dsw-specific-menu", ids: ["menu.background", "editorWidget.background"], hc: ["menu.background"], fallback: "raised" },
  { token: "--dsw-menu-surface-fill", ids: ["menu.background", "editorWidget.background"], hc: ["menu.background"], fallback: "raised" },
  { token: "--dsw-specific-input-major", ids: ["input.background", "editorWidget.background"], hc: ["input.background"], fallback: "surface" },
  { token: "--dsw-specific-sidebar-fill", ids: ["sideBar.background"], hc: ["sideBar.background"], fallback: "surface" },
  // Document preview (the native Preview tab / document surface).
  { token: "--dsw-alias-bg-document-preview", ids: ["editorWidget.background", "editor.background"], hc: ["editor.background"], fallback: "surface" },
  { token: "--dsw-alias-label-document-preview", ids: ["descriptionForeground", "foreground"], hc: ["foreground"], fallback: "secondary" },
  { token: "--dsw-alias-bg-document-selection", ids: ["editor.selectionBackground"], hc: ["editor.selectionBackground"], fallback: "raised" },
  // Scrollbars: the real DSH 0.2.2-rc.5 names (the previous mapping targeted
  // nonexistent `scrollbar-thumb-*` tokens and was silently inert).
  { token: "--dsw-alias-scrollbar-bg-l1", ids: ["scrollbarSlider.background"], hc: ["scrollbarSlider.background"], fallback: "border" },
  { token: "--dsw-alias-scrollbar-bg-l2", ids: ["scrollbarSlider.background"], hc: ["scrollbarSlider.background"], fallback: "border" },
  { token: "--dsw-alias-scrollbar-hover-l1", ids: ["scrollbarSlider.hoverBackground", "scrollbarSlider.background"], hc: ["scrollbarSlider.hoverBackground"], fallback: "border" },
  { token: "--dsw-alias-scrollbar-hover-l2", ids: ["scrollbarSlider.hoverBackground", "scrollbarSlider.background"], hc: ["scrollbarSlider.hoverBackground"], fallback: "border" },
]);

/** All token rules, brand first so a later duplicate would win predictably. */
const TOKEN_RULES = Object.freeze([...BRAND_RULES, ...NEUTRAL_RULES, ...CONTEXT_RULES]);

/**
 * Every token name DSH 0.2.2-rc.5 actually defines (see
 * `docs/evidence/theme/dsh-0.2.2-rc.5-tokens.json`, extracted from
 * `@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css`).
 *
 * This is the override allow-list: a name outside it is a typo or a token from a
 * different DSH version and is refused rather than silently written. `--dsw-static-*`
 * is the raw palette and is deliberately absent.
 */
const DSH_TOKEN_NAMES = Object.freeze([
  "--dsw-alias-bg-base",
  "--dsw-alias-bg-document-preview",
  "--dsw-alias-bg-document-selection",
  "--dsw-alias-bg-layer-1",
  "--dsw-alias-bg-layer-2",
  "--dsw-alias-bg-layer-3",
  "--dsw-alias-bg-mask-1",
  "--dsw-alias-bg-mask-2",
  "--dsw-alias-bg-mask-3",
  "--dsw-alias-bg-mask-drop",
  "--dsw-alias-bg-mask-photo",
  "--dsw-alias-bg-module-platform",
  "--dsw-alias-bg-multi-select",
  "--dsw-alias-bg-overlay",
  "--dsw-alias-bg-skeleton",
  "--dsw-alias-border-inverted",
  "--dsw-alias-border-inverted2",
  "--dsw-alias-border-l1",
  "--dsw-alias-border-l2",
  "--dsw-alias-border-l2-darkmode-thin",
  "--dsw-alias-border-l3",
  "--dsw-alias-border-l4",
  "--dsw-alias-border-selected",
  "--dsw-alias-brand-primary",
  "--dsw-alias-brand-primary-invert",
  "--dsw-alias-brand-primary-new-colorprimary-new-color",
  "--dsw-alias-brand-text",
  "--dsw-alias-button-contrast-fill",
  "--dsw-alias-button-elevated-fill",
  "--dsw-alias-button-floating-fill",
  "--dsw-alias-button-floating-hover",
  "--dsw-alias-button-ghost-active-border",
  "--dsw-alias-button-ghost-active-fill",
  "--dsw-alias-button-ghost-active-hover",
  "--dsw-alias-button-info-fill",
  "--dsw-alias-button-info-hover",
  "--dsw-alias-button-primary-dimmed",
  "--dsw-alias-button-primary-fill",
  "--dsw-alias-button-primary-hover",
  "--dsw-alias-button-tool-bar-fill",
  "--dsw-alias-button-tool-bar-fill-invisible",
  "--dsw-alias-button-tool-bar-hover",
  "--dsw-alias-card-fill",
  "--dsw-alias-card-fill-hover",
  "--dsw-alias-card-tile-fill",
  "--dsw-alias-chart-messages",
  "--dsw-alias-chart-system",
  "--dsw-alias-chart-tools",
  "--dsw-alias-code-diff-added",
  "--dsw-alias-code-diff-deleted",
  "--dsw-alias-file-diff-added-bg",
  "--dsw-alias-file-diff-added-gutter",
  "--dsw-alias-file-diff-added-marker",
  "--dsw-alias-file-diff-deleted-bg",
  "--dsw-alias-file-diff-deleted-gutter",
  "--dsw-alias-file-diff-deleted-marker",
  "--dsw-alias-hovercard-bg",
  "--dsw-alias-hovercard-label-primary",
  "--dsw-alias-hovercard-label-secondary",
  "--dsw-alias-hovercard-label-tertiary",
  "--dsw-alias-hovercard-state-done",
  "--dsw-alias-hovercard-state-error",
  "--dsw-alias-illustration-background",
  "--dsw-alias-illustration-backing",
  "--dsw-alias-illustration-detail",
  "--dsw-alias-illustration-inset",
  "--dsw-alias-illustration-shadow",
  "--dsw-alias-illustration-surface",
  "--dsw-alias-interactive-bg-active",
  "--dsw-alias-interactive-bg-hover",
  "--dsw-alias-interactive-bg-hover-accent",
  "--dsw-alias-interactive-bg-hover-danger",
  "--dsw-alias-interactive-bg-hover-solid",
  "--dsw-alias-json-tree-hover",
  "--dsw-alias-json-tree-icon",
  "--dsw-alias-json-tree-keyword",
  "--dsw-alias-json-tree-number",
  "--dsw-alias-json-tree-property",
  "--dsw-alias-json-tree-punctuation",
  "--dsw-alias-json-tree-string",
  "--dsw-alias-label-caption",
  "--dsw-alias-label-deep-diving",
  "--dsw-alias-label-deep-diving-shimmer",
  "--dsw-alias-label-dimmed",
  "--dsw-alias-label-document-preview",
  "--dsw-alias-label-on-color",
  "--dsw-alias-label-primary",
  "--dsw-alias-label-primary-bluish",
  "--dsw-alias-label-primary-dimmed",
  "--dsw-alias-label-primary-foreground",
  "--dsw-alias-label-primary-inverted",
  "--dsw-alias-label-secondary",
  "--dsw-alias-label-shimmer",
  "--dsw-alias-label-tertiary",
  "--dsw-alias-link",
  "--dsw-alias-markdown-citation",
  "--dsw-alias-markdown-code-block",
  "--dsw-alias-markdown-code-block-banner",
  "--dsw-alias-markdown-code-segment-selected",
  "--dsw-alias-markdown-code-segment-unselected",
  "--dsw-alias-markdown-inline-code",
  "--dsw-alias-markdown-placeholder",
  "--dsw-alias-markdown-tag",
  "--dsw-alias-menu-group-header-fill",
  "--dsw-alias-menu-icon",
  "--dsw-alias-scrollbar-bg-l1",
  "--dsw-alias-scrollbar-bg-l2",
  "--dsw-alias-scrollbar-hover-l1",
  "--dsw-alias-scrollbar-hover-l2",
  "--dsw-alias-state-business-primary",
  "--dsw-alias-state-business-tertiary",
  "--dsw-alias-state-done-primary",
  "--dsw-alias-state-error-primary",
  "--dsw-alias-state-error-secondary",
  "--dsw-alias-state-idle-primary",
  "--dsw-alias-state-success-primary",
  "--dsw-alias-state-success-secondary",
  "--dsw-alias-state-success-tertiary",
  "--dsw-alias-state-warn-label",
  "--dsw-alias-state-warn-primary",
  "--dsw-alias-state-warn-secondary",
  "--dsw-alias-state-warn-tertiary",
  "--dsw-alias-switch-thumb",
  "--dsw-alias-toast-action",
  "--dsw-alias-toast-bg",
  "--dsw-alias-toast-label",
  "--dsw-alias-tooltip-bg",
  "--dsw-alias-tooltip-key-bg",
  "--dsw-alias-tooltip-label",
  "--dsw-alias-trajectory-accent",
  "--dsw-alias-turn-trigger-bg",
  "--dsw-alias-turn-trigger-bg-hover",
  "--dsw-menu-surface-fill",
  "--dsw-specific-bubble",
  "--dsw-specific-bubble-highlight",
  "--dsw-specific-file-upload-track",
  "--dsw-specific-guide-hero",
  "--dsw-specific-input-major",
  "--dsw-specific-login-input",
  "--dsw-specific-menu",
  "--dsw-specific-selector",
  "--dsw-specific-sidebar-fill",
  "--dsw-specific-sidebar-glass-collapsed-fill",
  "--dsw-specific-sidebar-glass-collapsed-hover",
  "--dsw-specific-sidebar-glass-fill",
  "--dsw-specific-sidebar-glass-hover",
  "--dsw-specific-sidebar-nav-item-active",
  "--dsw-specific-sidebar-nav-item-active-accent",
  "--dsw-specific-sidebar-right-flash",
  "--dsw-specific-sidebar-tint",
  "--dsw-specific-sidebar-wash-bottom",
  "--dsw-specific-sidebar-wash-bottom-clear",
  "--dsw-specific-sidebar-wash-top",
  "--dsw-specific-sidebar-wash-top-clear",
  "--dsw-specific-tip",
]);

const DSH_TOKEN_SET = new Set(DSH_TOKEN_NAMES);

/** Tokens this contract maps (a subset of the verified names). */
const MAPPED_TOKEN_NAMES = Object.freeze(TOKEN_RULES.map((rule) => rule.token));

/**
 * Tokens a high-contrast rule owns. Every mapped token is high-contrast managed:
 * in a high-contrast theme the rule's `hc`/`ids` resolution (or its high-contrast
 * semantic fallback) is the final authority, so `extraTokens` may not override
 * it. Tokens outside this set remain user-extensible in high contrast.
 */
const HC_MANAGED_TOKENS = new Set(MAPPED_TOKEN_NAMES);

/** Extra-token names must be a DSH alias/specific token; nothing else is legal. */
const EXTRA_TOKEN_PATTERN = /^--dsw-(?:alias|specific)-[a-z0-9-]+$/u;

/** Conservative CSS colour literal: hex, rgb()/hsl() functions, or transparent. */
const COLOR_PATTERN = /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[-+0-9.%,\s/]+\)|transparent)$/iu;

/**
 * Whether a value is a safe CSS colour literal for an override value.
 *
 * `overrideTokens` writes the value into a CSS custom property, so anything that
 * could escape a declaration (`;`, `}`, `url(`, quotes) is refused outright.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function isCssColor(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 96) return false;
  if (/[;{}<>"'\\\u0000-\u001f]/u.test(trimmed)) return false;
  return COLOR_PATTERN.test(trimmed);
}

/** Tone lookup used only when a probe id is unset. */
function toneColor(tone, palette) {
  return palette[tone] ?? palette.foreground;
}

/**
 * Pick the first non-empty value from a probe map.
 * @param {Record<string, string | undefined>} colors
 * @param {readonly string[]} ids
 * @param {string} fallback
 * @returns {string}
 */
function pickColor(colors, ids, fallback) {
  for (const id of ids) {
    const value = colors !== null && typeof colors === "object" ? colors[id] : undefined;
    if (typeof value === "string" && value.trim() !== "") {
      const trimmed = value.trim();
      if (isCssColor(trimmed)) return trimmed;
    }
  }
  return fallback;
}

/** The static fallback pair for one theme kind. */
function fallbackFor(dark) {
  return dark === true ? FALLBACK_COLORS.dark : FALLBACK_COLORS.light;
}

/** One resolved `{ light, dark }` pair from a fixed palette value. */
function palettePair(key) {
  const light = BRAND_PALETTE.light[key];
  const dark = BRAND_PALETTE.dark[key];
  if (typeof light !== "string" || typeof dark !== "string") {
    throw new Error(`unknown brand palette key "${key}"`);
  }
  return { light, dark };
}

/** The first valid colour among `ids`, or null when the host supplied none. */
function pickColorOrNull(colors, ids) {
  for (const id of ids) {
    const value = colors !== null && typeof colors === "object" ? colors[id] : undefined;
    if (typeof value === "string" && value.trim() !== "") {
      const trimmed = value.trim();
      if (isCssColor(trimmed)) return trimmed;
    }
  }
  return null;
}

/**
 * High-contrast semantic fallback tones.
 *
 * Only used when a sparse/custom high-contrast theme omits every probe id of a
 * rule. The tones are derived from the host's own contrast colours so the result
 * keeps the accessibility intent instead of falling back to the ordinary
 * Light/Dark palette (which is what previously reintroduced low-contrast brand
 * and surface values):
 *
 *  - text tones (`foreground`/`secondary`/`tertiary`/`onColor`) use the host's
 *    maximum-contrast text colour;
 *  - `border` uses the host's contrast border;
 *  - `accent` uses the host's focus/contrast border, never the brand accent;
 *  - surfaces (`canvas`/`surface`/`raised`) use the host's editor background.
 *
 * `contrastForeground` is kept as the first candidate for hosts that expose it;
 * VS Code 1.149.0 does not define that color id, so real high-contrast themes
 * resolve through `foreground`/`editor.foreground` (their maximum-contrast text
 * colour). A missing scheme is completed with the scheme-safe #fff/#000 pair.
 *
 * @param {Record<string, string | undefined>} colors
 * @param {boolean} dark
 * @returns {Record<string, string>}
 */
function highContrastFallbackTones(colors, dark) {
  const schemeText = dark === true ? "#FFFFFF" : "#000000";
  const schemeCanvas = dark === true ? "#000000" : "#FFFFFF";
  const foreground = pickColor(colors, ["contrastForeground", "foreground", "editor.foreground"], schemeText);
  const border = pickColor(colors, ["contrastBorder", "contrastActiveBorder", "focusBorder", "panel.border"], foreground);
  const canvas = pickColor(colors, ["editor.background"], schemeCanvas);
  const accent = pickColor(colors, ["focusBorder", "contrastActiveBorder", "contrastBorder"], foreground);
  return {
    canvas,
    surface: canvas,
    raised: canvas,
    foreground,
    secondary: foreground,
    tertiary: foreground,
    border,
    accent,
    onColor: foreground,
  };
}

/**
 * Resolve one rule against a host context.
 *
 * @param {object} rule
 * @param {{
 *   highContrast: boolean,
 *   colors: Record<string, string | undefined>,
 *   fallback: ReturnType<typeof fallbackFor>,
 *   hcFallback: Record<string, string> | null,
 * }} context
 * @returns {{
 *   pair: { light: string, dark: string },
 *   source: "brand" | "neutral" | "context" | "hc-fallback",
 * }}
 */
function resolveRule(rule, context) {
  const brandKey = rule.brand ?? rule.neutral;
  if (brandKey !== undefined && context.highContrast !== true) {
    return { pair: palettePair(brandKey), source: rule.brand !== undefined ? "brand" : "neutral" };
  }
  const colors = context.colors ?? {};
  if (context.highContrast === true) {
    // High contrast: the editor's own contrast colours always win; the brand
    // pair is never forced. A missing probe id must not silently fall through to
    // the ordinary Light/Dark palette, so it degrades to a high-contrast
    // semantic tone and is reported as `hc-fallback`.
    const value = pickColorOrNull(colors, [...(rule.hc ?? []), ...(rule.ids ?? [])]);
    if (value !== null) return { pair: { light: value, dark: value }, source: "context" };
    const tones = context.hcFallback ?? highContrastFallbackTones(colors, false);
    const tone = rule.hcFallback ?? rule.fallback ?? "foreground";
    const fallbackValue = typeof tones[tone] === "string" ? tones[tone] : tones.foreground;
    return { pair: { light: fallbackValue, dark: fallbackValue }, source: "hc-fallback" };
  }
  // Normal Light/Dark context rule: follow the host, degrade to the static tone.
  const value = pickColor(colors, rule.ids ?? [], toneColor(rule.fallback ?? "foreground", context.fallback));
  return { pair: { light: value, dark: value }, source: "context" };
}

/**
 * Validate and copy one extra-token map supplied by a user.
 *
 * Precedence: in the ordinary Light/Dark path extra tokens are applied **after**
 * the brand and context defaults, so a configured token wins. In high contrast
 * they are applied only to tokens no high-contrast rule manages (see
 * {@link HC_MANAGED_TOKENS}); accessibility is the higher priority, so a
 * configured value cannot repaint a managed brand/border/surface token.
 * Unknown names are carried through (the client's allow-list decides their fate)
 * but are reported so diagnostics can show why a value did not take effect.
 *
 * @param {Record<string, { light?: unknown, dark?: unknown }>} extraTokens
 * @returns {{ tokens: Record<string, { light: string, dark: string }>, rejected: string[], unknown: string[] }}
 */
function sanitizeExtraTokens(extraTokens) {
  const tokens = {};
  const rejected = [];
  const unknown = [];
  if (extraTokens === null || typeof extraTokens !== "object") return { tokens, rejected, unknown };
  for (const [name, pair] of Object.entries(extraTokens)) {
    if (!EXTRA_TOKEN_PATTERN.test(name)) {
      rejected.push(name);
      continue;
    }
    if (!DSH_TOKEN_SET.has(name)) {
      unknown.push(name);
      rejected.push(name);
      continue;
    }
    if (pair === null || typeof pair !== "object") {
      rejected.push(name);
      continue;
    }
    if (!isCssColor(pair.light) || !isCssColor(pair.dark)) {
      rejected.push(name);
      continue;
    }
    tokens[name] = { light: pair.light.trim(), dark: pair.dark.trim() };
  }
  return { tokens, rejected, unknown };
}

/**
 * Build the full override layer for a managed (VS Code-driven) appearance.
 *
 * Precedence, final and documented:
 *  1. High contrast (accessibility) owns every token a high-contrast rule
 *     manages; its resolution or high-contrast semantic fallback decides.
 *  2. In the ordinary path, brand/neutral rules and context rules resolve from
 *     the fixed palette / the host's resolved colours.
 *  3. `extraTokens` applies last and wins for ordinary tokens. In high contrast
 *     it only extends tokens no high-contrast rule manages; an entry that would
 *     override a managed token is reported as suppressed instead of applied.
 *
 * @param {{
 *   highContrast?: boolean,
 *   dark?: boolean,
 *   colors?: Record<string, string | undefined>,
 *   extraTokens?: Record<string, { light?: unknown, dark?: unknown }>,
 * }} [options]
 * @returns {{
 *   tokens: Record<string, { light: string, dark: string }>,
 *   sources: { brand: number, neutral: number, context: number, hcFallback: number },
 *   extra: { applied: number, rejected: string[], unknown: string[], suppressedByHighContrast: string[] },
 *   highContrast: null | {
 *     fallback: { used: number, tokens: string[] },
 *     missingProbeIds: string[],
 *     managedTokens: number,
 *   },
 * }}
 */
function resolveOverrides(options = {}) {
  const highContrast = options.highContrast === true;
  const colors = options.colors && typeof options.colors === "object" ? options.colors : {};
  const dark = typeof options.dark === "boolean"
    ? options.dark
    : isDarkColor(pickColor(colors, ["editor.background"], FALLBACK_COLORS.light.canvas));
  const fallback = fallbackFor(dark);
  const hcFallback = highContrast ? highContrastFallbackTones(colors, dark) : null;
  const tokens = {};
  const sources = { brand: 0, neutral: 0, context: 0, hcFallback: 0 };
  const fallbackTokens = [];
  for (const rule of TOKEN_RULES) {
    const { pair, source } = resolveRule(rule, { highContrast, colors, fallback, hcFallback });
    tokens[rule.token] = pair;
    sources[source === "hc-fallback" ? "hcFallback" : source] += 1;
    if (source === "hc-fallback") fallbackTokens.push(rule.token);
  }
  const extra = sanitizeExtraTokens(options.extraTokens ?? {});
  let applied = 0;
  const suppressedByHighContrast = [];
  for (const [name, pair] of Object.entries(extra.tokens)) {
    if (highContrast && HC_MANAGED_TOKENS.has(name)) {
      suppressedByHighContrast.push(name);
      continue;
    }
    tokens[name] = pair;
    applied += 1;
  }
  // Diagnostics for the sparse/custom high-contrast case: which probe ids the
  // host omitted, and which tokens therefore used a semantic fallback. The
  // fallback is a safe degradation, not a claim that contrast was verified.
  let highContrastReport = null;
  if (highContrast) {
    const probeIds = new Set();
    for (const rule of TOKEN_RULES) {
      for (const id of [...(rule.hc ?? []), ...(rule.ids ?? [])]) probeIds.add(id);
    }
    const missingProbeIds = [...probeIds].filter((id) => {
      const value = colors[id];
      return !(typeof value === "string" && value.trim() !== "" && isCssColor(value.trim()));
    });
    highContrastReport = {
      fallback: { used: fallbackTokens.length, tokens: fallbackTokens },
      missingProbeIds,
      managedTokens: HC_MANAGED_TOKENS.size,
    };
  }
  return {
    tokens,
    sources,
    extra: { applied, rejected: extra.rejected, unknown: extra.unknown, suppressedByHighContrast },
    highContrast: highContrastReport,
  };
}

/**
 * The standalone default layer: brand + brand-owned neutrals only.
 *
 * Plain DSH has no VS Code context, so context rules are deliberately absent and
 * DSH's own base palette (surfaces, text, semantic state colours) stays in
 * charge; only the SKILL Studio brand identity is layered on top. The returned
 * pairs carry both schemes, so DSH's own light/dark switch keeps working.
 *
 * @returns {Record<string, { light: string, dark: string }>}
 */
function standaloneOverrides() {
  const tokens = {};
  for (const rule of TOKEN_RULES) {
    const key = rule.brand ?? rule.neutral;
    if (key === undefined) continue;
    tokens[rule.token] = palettePair(key);
  }
  return tokens;
}

/** Determine whether a CSS colour is dark (used for fallback selection only). */
function isDarkColor(value) {
  if (typeof value !== "string") return false;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(value.trim());
  let rgb = null;
  if (hex !== null) {
    const body = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    rgb = [0, 2, 4].map((offset) => Number.parseInt(body.slice(offset, offset + 2), 16));
  } else {
    const fn = /^rgba?\(\s*([0-9.]+)[\s,]+([0-9.]+)[\s,]+([0-9.]+)/iu.exec(value.trim());
    if (fn !== null) rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  }
  if (rgb === null || rgb.some((channel) => !Number.isFinite(channel))) return false;
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] < 128;
}

/**
 * A compact, JSON-safe contract description for diagnostics and for the shell's
 * embedded configuration. Contains no functions.
 *
 * @returns {{
 *   contractVersion: string,
 *   payloadSchema: string,
 *   verifiedDshVersion: string,
 *   tokenMap: Array<object>,
 *   brand: typeof BRAND_PALETTE,
 *   fallbacks: typeof FALLBACK_COLORS,
 *   allowedTokens: readonly string[],
 *   mappedTokens: readonly string[],
 * }}
 */
function describe() {
  return {
    contractVersion: CONTRACT_VERSION,
    payloadSchema: PAYLOAD_SCHEMA,
    verifiedDshVersion: VERIFIED_DSH_VERSION,
    tokenMap: TOKEN_RULES.map((rule) => ({ ...rule })),
    brand: { light: { ...BRAND_PALETTE.light }, dark: { ...BRAND_PALETTE.dark } },
    fallbacks: { light: { ...FALLBACK_COLORS.light }, dark: { ...FALLBACK_COLORS.dark } },
    allowedTokens: [...DSH_TOKEN_NAMES],
    mappedTokens: [...MAPPED_TOKEN_NAMES],
  };
}

module.exports = {
  BRAND_PALETTE,
  BRAND_RULES,
  CONTEXT_RULES,
  CONTRACT_VERSION,
  DSH_TOKEN_NAMES,
  FALLBACK_COLORS,
  HC_MANAGED_TOKENS,
  LAYER_SOURCE,
  MAPPED_TOKEN_NAMES,
  NEUTRAL_RULES,
  PAYLOAD_SCHEMA,
  TOKEN_RULES,
  VERIFIED_DSH_VERSION,
  describe,
  fallbackFor,
  highContrastFallbackTones,
  isCssColor,
  isDarkColor,
  pickColor,
  resolveOverrides,
  sanitizeExtraTokens,
  standaloneOverrides,
};
/* --- end inlined contract.cjs --- */
  return module.exports;
})();

/** Override-layer source key; also the debug marker value. */
const SOURCE = CONTRACT.LAYER_SOURCE;
/** Payload contract this bridge speaks. */
const SCHEMA_VERSION = CONTRACT.PAYLOAD_SCHEMA;
/** Shell → bridge: apply an appearance payload. */
const REQUEST_TYPE = "skill-studio/theme";
/** Shell → bridge: remove the override layer (same envelope gate as REQUEST_TYPE). */
const CLEAR_TYPE = "skill-studio/theme-clear";
/** Bridge → shell: what was applied, and through which strategy. */
const STATE_TYPE = "skill-studio/theme-state";
/** Bridge → shell: the bridge is live, so the shell may use it. */
const READY_TYPE = "skill-studio/theme-bridge-ready";
/**
 * Global the HOST half injects the per-instance nonce into.
 *
 * DSH 0.2.2-rc.5 does not deliver a Loader row's `config` to the client half
 * (`ClientEntries.create()` passes `{ name: id }` only, and the boot graph has
 * no config field). The supported host→page channel is the official
 * `webserver/index-inject` event, which DSH's own theme plugin uses to pass boot
 * state: the companion's host half subscribes and pushes
 * `{ kind: "global", name: NONCE_GLOBAL, value: nonce }`. That is the only place
 * the nonce is exposed — never in a URL, a log line or a diagnostic payload.
 */
const NONCE_GLOBAL = "dshSkillStudioThemeBridgeNonce";
/** Kinds the payload contract allows. */
const THEME_KINDS = new Set(["light", "dark", "high-contrast", "high-contrast-light"]);

/**
 * Alias tokens DSH's own stylesheets actually consume.
 *
 * `ThemeRuntime.overrideTokens` accepts any name, so this list is the only
 * validation that exists. It is the verified DSH 0.2.2-rc.5 alias/specific
 * token set from the shared contract — `--dsw-static-*` is the raw palette and
 * is deliberately absent because overriding it fights the design system.
 */
const ALLOWED_TOKENS = CONTRACT.DSH_TOKEN_NAMES;

/** The allow-list as a Set, for O(1) filtering. */
const ALLOWED = new Set(ALLOWED_TOKENS);

/**
 * Standalone mode: no embedding ancestor frame, so this is plain DSH. The
 * plugin then owns the SKILL Studio brand defaults; the payload path stays for
 * a managed VS Code integration.
 */
const STANDALONE = window.parent === window;

/** Keys the payload contract allows; anything else is refused. */
const PAYLOAD_KEYS = new Set([
  "schemaVersion",
  "source",
  "revision",
  "themeKind",
  "dark",
  "highContrast",
  "colors",
  "tokens",
  "fonts",
  // Tolerated legacy mirrors of `fonts` (pre-0.4 payloads).
  "version",
  "kind",
  "scheme",
  "fontSizes",
  "fontFamilies",
]);

/** Font roles the payload carries and the DSH variables each one owns. */
const FONT_LIMITS = {
  text: { min: 10, max: 22, variable: "--dsh-content-font-size" },
  code: { min: 10, max: 16, variable: "--dsh-code-font-size" },
  terminal: { min: 10, max: 20, variable: "--dsh-terminal-font-size" },
};
/** Font-family variables per role. */
const FAMILY_VARIABLES = {
  text: "--dsh-font-family-text",
  code: "--dsh-font-family-code",
  terminal: "--dsh-font-family-terminal",
};

/** Clamp a requested size into the role's inclusive range, or null. */
function clampFontSize(role, value) {
  const limit = FONT_LIMITS[role];
  if (limit === undefined) return null;
  const px = Math.round(Number(value));
  if (!Number.isFinite(px)) return null;
  return Math.max(limit.min, Math.min(limit.max, px));
}

/**
 * Only a message from a REAL ancestor frame may drive the bridge.
 *
 * `event.source === window.parent` alone is not enough: at top level
 * `window.parent === window`, so a same-page script could post to itself and
 * satisfy the check. Requiring `window.parent !== window` keeps the bridge
 * inert unless the page is actually embedded.
 */
function isFromParent(event) {
  return window.parent !== window && event.source !== null && event.source === window.parent;
}

/**
 * The browser-maintained origin of the document that embedded this frame.
 *
 * The trust boundary has three different values and only two of them may be
 * trusted:
 *
 *  - `event.source` / `event.origin` are supplied by the browser. They identify
 *    the window that actually sent the message and its current origin.
 *  - `location.ancestorOrigins[0]` is the browser's own record of the immediate
 *    ancestor document's origin. This is the only PRE-DETERMINED expected
 *    origin available inside a cross-origin frame: the embedder's document
 *    cannot be read, and no extension host knows the Webview's generated origin
 *    in advance. It therefore anchors the check.
 *  - `data.parentOrigin` is sent by the message author. It is a declaration,
 *    NOT a trust source: a forger can declare any value, including whatever
 *    `event.origin` happens to be. It is accepted only when it agrees with the
 *    browser-maintained ancestor origin above.
 *
 * The per-instance nonce (see `validateEnvelope`) remains the capability that
 * proves the sender is this extension's shell; the origin anchor is the
 * defense-in-depth contract around it, not a replacement.
 *
 * VS Code Desktop renders every managed Webview in Chromium/Electron, so
 * `ancestorOrigins` is available there. A host without it, or an opaque "null"
 * ancestor origin, cannot provide a trustworthy expected origin: return "" and
 * let the caller fail closed instead of believing the sender's declaration.
 *
 * @returns {string} the trusted ancestor origin, or "" when unverifiable
 */
function trustedParentOrigin() {
  try {
    const origins = window.location && window.location.ancestorOrigins;
    if (origins === null || origins === undefined || typeof origins.length !== "number" || origins.length === 0) {
      return "";
    }
    const first = String(origins[0] || "");
    return first === "" || first === "null" ? "" : first;
  } catch {
    return "";
  }
}

/**
 * Validate the envelope EVERY inbound frame message must satisfy, whatever its
 * type.
 *
 * Source identity is checked by the listener (it needs the live DOM event); the
 * listener also compares the browser-supplied `event.origin` against
 * `trustedParentOrigin()` before this function runs. This function owns the
 * checks that must be identical for an apply and a clear, in a fixed order:
 *
 *  1. a browser-verifiable expected parent origin exists;
 *  2. the sender's declared `parentOrigin` is present, non-empty and EQUAL to
 *     that browser-maintained ancestor origin. The declaration alone is never
 *     the trust source, so a missing, empty or mismatched value is refused;
 *  3. the type is one of the two documented message types;
 *  4. the per-instance nonce matches. Managed mode is fail-closed: with no
 *     nonce this instance accepts NOTHING, not even a clear.
 *
 * There is deliberately no per-type shortcut: a message that fails here is
 * refused before any branch can touch the theme.
 *
 * @param {unknown} data the `event.data` of the inbound message
 * @param {string} expectedNonce the per-instance nonce, or "" when unconfigured
 * @param {string} expectedParentOrigin the browser-maintained ancestor origin
 * @returns {{ ok: boolean, reason: string }}
 */
function validateEnvelope(data, expectedNonce, expectedParentOrigin) {
  if (data === null || typeof data !== "object") return { ok: false, reason: "not-an-object" };
  if (expectedParentOrigin === "") return { ok: false, reason: "origin-unverifiable" };
  if (typeof data.parentOrigin !== "string" || data.parentOrigin === "") return { ok: false, reason: "origin" };
  if (data.parentOrigin !== expectedParentOrigin) return { ok: false, reason: "origin" };
  if (data.type !== REQUEST_TYPE && data.type !== CLEAR_TYPE) return { ok: false, reason: "unknown-type" };
  if (expectedNonce === "") return { ok: false, reason: "nonce-unconfigured" };
  if (typeof data.nonce !== "string" || data.nonce !== expectedNonce) return { ok: false, reason: "nonce" };
  return { ok: true, reason: "ok" };
}

/** Validate one payload against the contract; returns null when refused. */
function validatePayload(raw, lastRevision) {
  if (raw === null || typeof raw !== "object") return { payload: null, reason: "not-an-object" };
  for (const key of Object.keys(raw)) {
    if (!PAYLOAD_KEYS.has(key)) return { payload: null, reason: `unknown-field:${key}` };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) return { payload: null, reason: "schema-version" };
  if (raw.source !== "vscode") return { payload: null, reason: "source" };
  if (!Number.isInteger(raw.revision) || raw.revision <= lastRevision) {
    return { payload: null, reason: "stale-revision" };
  }
  if (typeof raw.themeKind !== "string" || !THEME_KINDS.has(raw.themeKind)) {
    return { payload: null, reason: "theme-kind" };
  }
  if (typeof raw.dark !== "boolean") return { payload: null, reason: "dark-flag" };
  if (raw.tokens === null || typeof raw.tokens !== "object") return { payload: null, reason: "tokens" };
  if (raw.fonts !== null && raw.fonts !== undefined && typeof raw.fonts !== "object") {
    return { payload: null, reason: "fonts" };
  }
  // The nonce is NOT part of this contract: it authenticates the message
  // envelope for both apply and clear (see validateEnvelope), so a payload can
  // never opt out of it by being parsed here.
  return { payload: raw, reason: "ok" };
}

/**
 * Apply fonts through DSH's own typography variables on `<body>`.
 *
 * These are DSH's documented consumer properties; `setFontSize` is not used
 * because it writes durable settings into the profile.
 *
 * The bridge does not own these variables: DSH's own ThemePresenter writes
 * `--dsh-content-font-size`, `--dsh-code-font-size`, `--dsh-terminal-font-size`
 * and the family lists onto `<body>` at boot. The lifecycle below therefore
 * snapshots each property the FIRST time the bridge writes it (value, priority
 * and whether it existed) and restores that snapshot when the payload stops
 * asking for the role or the plugin is disposed. That is the single mechanism
 * behind both the `followFontSize` off switch and cleanup, so the bridge can
 * never delete a DSH-managed value it did not set.
 *
 * @type {Map<string, { existed: boolean, value: string, priority: string }>}
 */
const fontOwnership = new Map();

/** Snapshot one inline custom property's current state from `<body>`. */
function readFontProperty(body, variable) {
  const value = body.style.getPropertyValue(variable);
  return { existed: value !== "", value, priority: body.style.getPropertyPriority(variable) };
}

/** Write one property, snapshotting its pre-bridge state the first time. */
function writeOwnedFontProperty(variable, value) {
  const body = document.body;
  if (!fontOwnership.has(variable)) fontOwnership.set(variable, readFontProperty(body, variable));
  body.style.setProperty(variable, value);
}

/** Restore one owned property to its pre-bridge state; false when not owned. */
function restoreOwnedFontProperty(variable) {
  const original = fontOwnership.get(variable);
  if (original === undefined) return false;
  const body = document.body;
  if (original.existed) body.style.setProperty(variable, original.value, original.priority);
  else body.style.removeProperty(variable);
  fontOwnership.delete(variable);
  return true;
}

/**
 * Restore every typography property this bridge changed. Idempotent: a second
 * call is a no-op because ownership is empty. Properties the bridge never
 * touched stay exactly as DSH set them (terminal variables are never written by
 * the bridge, so they are never in the map).
 *
 * @returns {number} how many properties were restored
 */
function restoreFonts() {
  let restored = 0;
  for (const variable of [...fontOwnership.keys()]) {
    if (restoreOwnedFontProperty(variable)) restored += 1;
  }
  return restored;
}

/**
 * Apply the payload's typography.
 *
 * `fonts: null` (or a missing/empty role) means "do not override this role", so
 * an owned property is restored instead of left behind — that is what makes
 * `followFontSize: true → false` reversible. Repeated applies keep the ORIGINAL
 * snapshot, so a value the bridge itself wrote can never become the restore
 * target.
 */
function applyFonts(fonts) {
  const applied = { sizes: {}, families: {}, restored: 0, weight: "", lineHeight: 0 };
  const desired = new Map();
  if (fonts !== null && fonts !== undefined && typeof fonts === "object") {
    const textPx = clampFontSize("text", fonts.uiSize);
    if (textPx !== null) {
      desired.set(FONT_LIMITS.text.variable, `${textPx}px`);
      applied.sizes.text = textPx;
    }
    const codePx = clampFontSize("code", fonts.editorSize);
    if (codePx !== null) {
      desired.set(FONT_LIMITS.code.variable, `${codePx}px`);
      applied.sizes.code = codePx;
    }
    if (typeof fonts.uiFamily === "string" && fonts.uiFamily.trim() !== "") {
      desired.set(FAMILY_VARIABLES.text, fonts.uiFamily);
      applied.families.text = fonts.uiFamily;
    }
    if (typeof fonts.editorFamily === "string" && fonts.editorFamily.trim() !== "") {
      desired.set(FAMILY_VARIABLES.code, fonts.editorFamily);
      applied.families.code = fonts.editorFamily;
    }
    // Weight and line height are part of the payload contract but DSH exposes no
    // verified token for them, so they are carried and reported, not applied.
    applied.weight = typeof fonts.editorWeight === "string" ? fonts.editorWeight : "";
    applied.lineHeight = Number.isFinite(Number(fonts.editorLineHeight)) ? Number(fonts.editorLineHeight) : 0;
  }
  // Roles the new desired state no longer covers go back to DSH's own value.
  for (const variable of [...fontOwnership.keys()]) {
    if (!desired.has(variable) && restoreOwnedFontProperty(variable)) applied.restored += 1;
  }
  for (const [variable, value] of desired) writeOwnedFontProperty(variable, value);
  return applied;
}

/** The client plugin module. */
const plugin = {
  name: "skill-studio-theme-bridge-client",
  // Hold activation until the official service is provided, rather than
  // throwing on a host whose composition has no theme plugin.
  inject: ["theme"],

  apply(ctx, config) {
    // Marker the acceptance harness and the embedding shell can detect
    // without reading any other plugin's DOM.
    document.documentElement.dataset.skillStudioThemeBridge = "1";

    const configNonce = config && typeof config.nonce === "string" ? config.nonce : "";
    // The row config is not delivered to the client half on DSH 0.2.2-rc.5, so
    // the host half relays the same per-instance nonce through the supported
    // index-injection channel (see NONCE_GLOBAL). Config still wins when a host
    // does deliver it, which keeps the client correct without a second source.
    const injectedNonce = (() => {
      try {
        const value = window[NONCE_GLOBAL];
        return typeof value === "string" ? value : "";
      } catch {
        return "";
      }
    })();
    const expectedNonce = configNonce !== "" ? configNonce : injectedNonce;
    const nonceSource = configNonce !== "" ? "config" : injectedNonce !== "" ? "index-inject" : "none";
    // The client half gets no row config on this DSH version, so the shipped
    // package version is the last-resort label for diagnostics.
    const packageVersion =
      (config && typeof config.version === "string" ? config.version : "") || "0.4.0";
    let disposeOverrides;
    let revision = 0;
    let lastPayload = null;
    let lastState = {
      strategy: "pending",
      applied: 0,
      revision: 0,
      tokens: 0,
      schemaVersion: SCHEMA_VERSION,
      contractVersion: CONTRACT.CONTRACT_VERSION,
      mode: STANDALONE ? "standalone" : "managed",
      nonceConfigured: expectedNonce !== "",
      nonceSource,
    };

    /** Post one state reply to the embedding parent. */
    function reply(payload) {
      if (window.parent === window) return;
      try {
        window.parent.postMessage(payload, "*");
      } catch (error) {
        lastState = { ...lastState, postError: String((error && error.message) || error) };
      }
    }

    /**
     * Refuse one inbound message without touching the theme.
     *
     * Shared by the origin, envelope and payload checks so every rejection has
     * the same effect: the revision does not advance, the override layer and the
     * presenter attributes stay exactly as they were, and no rejected value is
     * echoed back (it could be credential-shaped).
     */
    function refuse(reason) {
      lastState = { ...lastState, refused: reason, ok: false };
      reply({ type: STATE_TYPE, ...lastState, refused: reason });
      return lastState;
    }

    /** Token names the live theme service reports, refreshed lazily. */
    let tokenCache = null;
    function liveTokens() {
      if (tokenCache !== null) return tokenCache;
      tokenCache = new Set();
      try {
        for (const token of ctx.theme.exportInspectTokens()) {
          if (token && typeof token.name === "string") tokenCache.add(token.name);
        }
      } catch {
        // An older client may not expose the inspector; the allow-list stands.
      }
      return tokenCache;
    }

    /** Filter an inbound token map down to the allow-list and validate pairs. */
    function sanitizeTokens(raw) {
      const out = {};
      let dropped = 0;
      for (const [name, pair] of Object.entries(raw)) {
        if (!ALLOWED.has(name) && !liveTokens().has(name)) {
          dropped += 1;
          continue;
        }
        if (pair === null || typeof pair !== "object") {
          dropped += 1;
          continue;
        }
        if (typeof pair.light !== "string" || typeof pair.dark !== "string") {
          dropped += 1;
          continue;
        }
        if (!CONTRACT.isCssColor(pair.light) || !CONTRACT.isCssColor(pair.dark)) {
          dropped += 1;
          continue;
        }
        out[name] = { light: pair.light.trim(), dark: pair.dark.trim() };
      }
      return { tokens: out, dropped };
    }

    /**
     * Apply the contract's SKILL Studio brand defaults for plain DSH.
     *
     * Only brand and brand-owned neutral tokens are covered; DSH keeps its own
     * base palette, text and semantic colours. The pairs carry both schemes so
     * DSH's own light/dark switch keeps working without re-application.
     */
    function applyStandaloneDefaults(reason) {
      let applied = 0;
      let error = null;
      try {
        if (disposeOverrides !== undefined) {
          disposeOverrides();
          disposeOverrides = undefined;
        }
        const tokens = CONTRACT.standaloneOverrides();
        const names = Object.keys(tokens);
        if (names.length > 0) {
          disposeOverrides = ctx.theme.overrideTokens(SOURCE, tokens);
          applied = names.length;
        }
      } catch (caught) {
        error = String((caught && caught.message) || caught);
      }
      lastState = {
        strategy: error === null ? "standalone-brand-defaults" : "none",
        applied,
        revision,
        tokens: applied,
        dropped: 0,
        schemaVersion: SCHEMA_VERSION,
        contractVersion: CONTRACT.CONTRACT_VERSION,
        mode: "standalone",
        themeVersion: packageVersion,
        reason: reason || "standalone",
        nonceConfigured: expectedNonce !== "",
        nonceSource,
        ok: error === null,
        error,
      };
      return lastState;
    }

    /** Apply one appearance payload through the official theme service. */
    function applyTheme(message) {
      const validation = validatePayload(message.payload, revision);
      if (!validation.payload) return refuse(validation.reason);
      const payload = validation.payload;
      revision = payload.revision;
      const { tokens, dropped } = sanitizeTokens(payload.tokens);
      // Collapse each pair onto the scheme this payload carries before the layer
      // is applied. DSH's `overrideTokens` composes a layer by picking the slot
      // for its OWN active color scheme; the embedding shell only sets the
      // presenter attribute (`data-ds-dark-theme`), so a mixed light/dark pair
      // would keep the light brand while the frame paints dark. Context tokens
      // already carry the same value in both slots; brand/neutral pairs do not.
      const scheme = payload.dark === true ? "dark" : "light";
      const resolved = {};
      for (const [name, pair] of Object.entries(tokens)) {
        resolved[name] = { light: pair[scheme], dark: pair[scheme] };
      }
      let applied = 0;
      let error = null;
      try {
        // Replace (not stack) our own layer so repeated pushes cannot pile
        // up partial palettes.
        if (disposeOverrides !== undefined) {
          disposeOverrides();
          disposeOverrides = undefined;
        }
        const names = Object.keys(resolved);
        if (names.length > 0) {
          disposeOverrides = ctx.theme.overrideTokens(SOURCE, resolved);
          applied = names.length;
        }
      } catch (caught) {
        error = String((caught && caught.message) || caught);
      }

      // The color scheme attributes are DSH's presenter contract; setting them
      // here keeps the frame correct even if the override layer was rejected.
      const body = document.body;
      if (payload.dark === true) body.setAttribute("data-ds-dark-theme", "");
      else body.removeAttribute("data-ds-dark-theme");
      document.documentElement.setAttribute("data-ds-theme-source", payload.dark === true ? "dark" : "light");
      document.documentElement.style.colorScheme = payload.dark === true ? "dark" : "light";
      const typography = applyFonts(payload.fonts ?? payload.fontFamilies ?? null);
      lastPayload = payload;

      lastState = {
        strategy: error === null ? "official-override-tokens" : "none",
        applied,
        revision,
        tokens: applied,
        dropped,
        typography,
        schemaVersion: payload.schemaVersion,
        contractVersion: CONTRACT.CONTRACT_VERSION,
        mode: "managed",
        themeKind: payload.themeKind,
        nonceConfigured: expectedNonce !== "",
        nonceSource,
        ok: error === null,
        error,
      };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /**
     * Remove our override layer and every attribute/variable we set.
     *
     * Typography is restored through the same ownership snapshot used by
     * `fonts: null`; in standalone mode the map is empty because this plugin
     * never applied fonts, so DSH's own presenter values stay untouched.
     */
    function clearTheme() {
      if (disposeOverrides !== undefined) {
        try {
          disposeOverrides();
        } catch (error) {
          lastState = { ...lastState, clearError: String((error && error.message) || error) };
        }
        disposeOverrides = undefined;
      }
      const restoredFonts = restoreFonts();
      // Only a managed frame owns these attributes; plain DSH's presenter does.
      if (!STANDALONE) {
        const body = document.body;
        body.removeAttribute("data-ds-dark-theme");
        document.documentElement.removeAttribute("data-ds-theme-source");
        document.documentElement.style.removeProperty("color-scheme");
      }
      lastState = { strategy: "none", applied: 0, revision, tokens: 0, restoredFonts, ok: true, mode: STANDALONE ? "standalone" : "managed" };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /**
     * Handle the two legitimate messages, in the order the security gates ran.
     *
     * The listener verifies the sender window and the browser-anchored parent
     * origin, and the shared envelope verifies the declared origin, type and
     * nonce. Only then does this route: a clear removes the layer through
     * exactly the same validated path as an apply. Unknown types never reach
     * here.
     */
    const listener = (event) => {
      if (!isFromParent(event)) return;
      const data = event.data;
      if (data === null || typeof data !== "object") return;
      // `event.origin` is browser-supplied, and the ancestor record is the
      // browser's own memory of who embedded this frame: together they form the
      // pre-determined origin anchor. A synthetic event, a changed ancestor or a
      // nested frame therefore cannot present a matching origin. This runs
      // before the type dispatch, so apply and clear share it.
      const expectedParentOrigin = trustedParentOrigin();
      if (expectedParentOrigin !== "" && event.origin !== expectedParentOrigin) {
        refuse("origin");
        return;
      }
      // One envelope check for every message type: no branch bypasses the
      // parent-origin declaration check or the nonce, and a managed instance
      // without a configured nonce is fail-closed.
      const envelope = validateEnvelope(data, expectedNonce, expectedParentOrigin);
      if (!envelope.ok) {
        refuse(envelope.reason);
        return;
      }
      if (data.type === CLEAR_TYPE) {
        clearTheme();
        return;
      }
      applyTheme(data);
    };

    ctx.effect(() => {
      window.addEventListener("message", listener);
      return () => {
        window.removeEventListener("message", listener);
      };
    }, "skill-studio-theme-bridge: parent message listener");

    ctx.effect(
      () => () => {
        if (disposeOverrides !== undefined) {
          try {
            disposeOverrides();
          } catch {
            // disposal is best effort
          }
          disposeOverrides = undefined;
        }
        restoreFonts();
        // In standalone mode the presenter attributes belong to DSH; this plugin
        // never set them, so disposal must not strip them.
        if (!STANDALONE) {
          document.body.removeAttribute("data-ds-dark-theme");
          document.documentElement.removeAttribute("data-ds-theme-source");
          document.documentElement.style.removeProperty("color-scheme");
        }
        delete document.documentElement.dataset.skillStudioThemeBridge;
      },
      "skill-studio-theme-bridge: override layer",
    );

    // A small diagnostic surface the acceptance harness reads; it exposes only
    // the official inspect call plus the bridge's own state. `__dshTheme` is the
    // future DSH Theme name; the old name stays as a compatibility alias.
    //
    // `apply`/`clear` here are SAME-DOCUMENT diagnostics, not a message channel:
    // a cross-origin embedding parent cannot reach this object, so they cannot
    // be used to bypass the envelope gate the listener enforces. Every
    // parent→frame message goes through listener → origin → validateEnvelope →
    // branch, and never through these helpers.
    const api = {
      source: SOURCE,
      version: packageVersion,
      contractVersion: CONTRACT.CONTRACT_VERSION,
      mode: STANDALONE ? "standalone" : "managed",
      allowedTokens: ALLOWED_TOKENS.length,
      get state() {
        return lastState;
      },
      get payload() {
        return lastPayload;
      },
      get snapshot() {
        return ctx.theme.getTheme();
      },
      inspectTokens() {
        return ctx.theme.exportInspectTokens().length;
      },
      apply: (payload) => applyTheme({ payload }),
      applyStandaloneDefaults: (reason) => applyStandaloneDefaults(reason),
      clear: clearTheme,
    };
    window.__dshTheme = api;
    window.__skillStudioThemeBridge = api;

    // Plain DSH gets the brand defaults immediately; a managed frame waits for
    // the first payload from the VS Code shell.
    if (STANDALONE) {
      applyStandaloneDefaults("startup");
    } else {
      reply({ type: READY_TYPE, strategy: "official", source: SOURCE, version: packageVersion, contractVersion: CONTRACT.CONTRACT_VERSION });
    }
  },
};

return plugin;

  },
});
