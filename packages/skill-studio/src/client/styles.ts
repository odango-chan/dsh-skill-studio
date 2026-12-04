/**
 * Studio-local styling. Every color comes from DSH theme tokens; the literal
 * fallbacks only apply when a token is absent (the design document's light and
 * dark fallbacks). All selectors are scoped under `.dss-root`.
 */
export const STUDIO_CSS = `
.dss-root {
  --dss-mono: var(--dsh-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace);
  --dss-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  --dss-border-strong: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.4));
  --dss-bg: var(--dsw-alias-bg-base, #F4F7F5);
  --dss-bg-raised: var(--dsw-alias-bg-layer-1, #FFFFFF);
  --dss-bg-sunken: var(--dsw-alias-bg-layer-2, #EDF1EF);
  --dss-ink: var(--dsw-alias-label-primary, #193C39);
  --dss-ink-dim: var(--dsw-alias-label-secondary, #5A6B67);
  --dss-accent: var(--dsw-alias-brand-primary, #176456);
  --dss-error: var(--dsw-alias-state-error-primary, #B3261E);
  --dss-warn: var(--dsw-alias-state-warn-primary, #8A5A00);
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--dss-ink);
  background: var(--dss-bg);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
}
.dss-root *, .dss-root *::before, .dss-root *::after { box-sizing: border-box; }
.dss-root h1, .dss-root h2, .dss-root h3, .dss-root h4, .dss-root h5, .dss-root h6, .dss-root p { margin: 0; }

.dss-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dss-border);
  background: var(--dss-bg);
}
.dss-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dss-mark { flex: none; display: block; color: var(--dss-ink); }
.dss-brand-text { min-width: 0; }
.dss-title { font-size: 18px; font-weight: 600; line-height: 1.25; letter-spacing: 0.01em; }
.dss-subtitle { margin-top: 2px; font-size: 12px; color: var(--dss-ink-dim); }
.dss-header-actions { display: flex; align-items: center; gap: 4px; flex: none; }

.dss-button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dss-ink-dim);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.dss-button:hover { background: var(--dss-bg-sunken); color: var(--dss-ink); }
.dss-button:active { background: var(--dss-border); }
.dss-button:focus-visible {
  outline: 2px solid var(--dss-accent);
  outline-offset: 1px;
}
.dss-button[aria-pressed="true"], .dss-button[aria-expanded="true"] {
  color: var(--dss-accent);
  background: var(--dss-bg-sunken);
}
.dss-button[disabled] { opacity: 0.45; cursor: default; }
.dss-button[disabled]:hover { background: transparent; color: var(--dss-ink-dim); }
.dss-icon { display: block; flex: none; }

.dss-meta {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--dss-border);
  font-size: 12px;
  color: var(--dss-ink-dim);
  background: var(--dss-bg);
}
.dss-meta-item {
  min-width: 0;
  max-width: 46%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dss-meta-item.dss-meta-active { color: var(--dss-ink); max-width: 52%; }
.dss-meta-sep { color: var(--dss-border-strong); }

.dss-body {
  display: grid;
  flex: 1 1 auto;
  min-height: 0;
  grid-template-rows: minmax(0, 1fr);
}
.dss-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--dss-bg);
}
.dss-column-header {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  flex: none;
  padding: 0 12px;
  border-bottom: 1px solid var(--dss-border);
  font-size: 12px;
  color: var(--dss-ink-dim);
  overflow: hidden;
}
.dss-column-title { font-weight: 600; color: var(--dss-ink); flex: none; }
.dss-column-path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dss-column-badge {
  flex: none;
  margin-left: auto;
  font-size: 11px;
  color: var(--dss-ink-dim);
}
.dss-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 12px 16px 24px;
  overscroll-behavior: contain;
}
.dss-source-pre {
  margin: 0;
  min-width: min-content;
  color: var(--dss-ink);
  font-family: var(--dss-mono);
  font-size: var(--dsh-code-font-size, 12px);
  line-height: 1.55;
  white-space: pre;
  tab-size: 2;
}

.dss-divider {
  position: relative;
  width: 6px;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
}
.dss-divider::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: 1px;
  background: var(--dss-border);
}
.dss-divider:hover::before, .dss-divider:focus-visible::before { left: 1px; width: 2px; background: var(--dss-accent); }
.dss-divider:focus-visible { outline: none; }

.dss-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 16px 0;
  padding: 8px 10px;
  border: 1px solid var(--dss-border);
  border-radius: 6px;
  background: var(--dss-bg-raised);
  font-size: 12px;
  line-height: 1.45;
}
.dss-notice.dss-notice-error { border-color: color-mix(in srgb, var(--dss-error) 45%, var(--dss-border)); }
.dss-notice-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.dss-notice-error .dss-notice-text { color: var(--dss-error); }
.dss-notice .dss-button { height: 22px; padding: 0 6px; }

.dss-empty {
  max-width: 620px;
  margin: 0 auto;
  padding: 28px 8px;
}
.dss-empty-title { font-size: 16px; font-weight: 600; }
.dss-hint { margin-top: 6px; color: var(--dss-ink-dim); font-size: 13px; }
.dss-empty-actions { display: flex; gap: 8px; margin-top: 12px; }
.dss-button-emphasis {
  border-color: var(--dss-border-strong);
  background: var(--dss-bg-raised);
  color: var(--dss-ink);
}
.dss-button-emphasis:hover { background: var(--dss-bg-sunken); }
.dss-empty-section { margin-top: 22px; }
.dss-empty-heading {
  font-size: 12px;
  font-weight: 600;
  color: var(--dss-ink-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.dss-skill-list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.dss-skill-button {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--dss-border);
  border-radius: 6px;
  background: transparent;
  color: var(--dss-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dss-skill-button:hover { background: var(--dss-bg-sunken); }
.dss-skill-button:focus-visible { outline: 2px solid var(--dss-accent); outline-offset: 1px; }
.dss-skill-button[aria-pressed="true"] { border-color: var(--dss-accent); }
.dss-skill-name { font-weight: 600; font-size: 13px; }
.dss-skill-path { font-family: var(--dss-mono); font-size: 11px; color: var(--dss-ink-dim); overflow-wrap: anywhere; }
.dss-skill-meta { font-size: 12px; color: var(--dss-ink-dim); }

.dss-muted { color: var(--dss-ink-dim); font-size: 12px; }
.dss-alert {
  display: grid;
  gap: 6px;
  justify-items: start;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dss-error) 40%, var(--dss-border));
  border-radius: 6px;
  background: var(--dss-bg-raised);
}
.dss-error-text { color: var(--dss-error); overflow-wrap: anywhere; }
.dss-error-code { font-family: var(--dss-mono); font-size: 11px; color: var(--dss-ink-dim); }
.dss-loading { display: inline-flex; align-items: center; gap: 8px; color: var(--dss-ink-dim); font-size: 12px; }
.dss-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--dss-border);
  border-top-color: var(--dss-accent);
  border-radius: 50%;
  animation: dss-spin 0.9s linear infinite;
  flex: none;
}
@keyframes dss-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dss-spinner { animation: none; } }

.dss-popover {
  position: absolute;
  z-index: 30;
  top: 96px;
  right: 16px;
  display: flex;
  flex-direction: column;
  width: min(380px, calc(100% - 32px));
  max-height: min(70vh, 580px);
  border: 1px solid var(--dss-border-strong);
  border-radius: 10px;
  background: var(--dss-bg-raised);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
  overflow: hidden;
}
.dss-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 8px 8px 12px;
  border-bottom: 1px solid var(--dss-border);
  flex: none;
}
.dss-popover-title { font-size: 13px; font-weight: 600; }
.dss-popover-root {
  padding: 4px 12px 6px;
  font-family: var(--dss-mono);
  font-size: 11px;
  color: var(--dss-ink-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: none;
}
.dss-tree { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 4px 6px 10px; }
.dss-tree-state { padding: 8px 6px; font-size: 12px; color: var(--dss-ink-dim); }

.dss-markdown {
  max-width: 860px;
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.dss-markdown > :last-child { margin-bottom: 0; }
.dss-heading { color: var(--dss-ink); font-weight: 600; line-height: 1.3; }
.dss-heading-1 { margin: 4px 0 14px; font-size: 22px; }
.dss-heading-2 { margin: 22px 0 10px; font-size: 17px; padding-bottom: 4px; border-bottom: 1px solid var(--dss-border); }
.dss-heading-3 { margin: 18px 0 8px; font-size: 15px; }
.dss-heading-4, .dss-heading-5, .dss-heading-6 { margin: 16px 0 8px; font-size: 14px; }
.dss-markdown p { margin: 0 0 12px; }
.dss-markdown ul, .dss-markdown ol { margin: 0 0 12px; padding-left: 22px; }
.dss-markdown li { margin: 3px 0; }
.dss-markdown blockquote {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-left: 3px solid var(--dss-accent);
  background: var(--dss-bg-sunken);
  border-radius: 0 6px 6px 0;
  color: var(--dss-ink-dim);
}
.dss-markdown blockquote > :last-child { margin-bottom: 0; }
.dss-markdown hr { height: 1px; margin: 18px 0; border: 0; background: var(--dss-border); }
.dss-link { color: var(--dss-accent); text-decoration: none; }
.dss-link:hover { text-decoration: underline; text-underline-offset: 2px; }
.dss-link:focus-visible { outline: 2px solid var(--dss-accent); outline-offset: 1px; border-radius: 2px; }
.dss-link-refused { color: var(--dss-ink-dim); text-decoration: line-through; }
.dss-inline-code {
  padding: 1px 5px;
  border: 1px solid var(--dss-border);
  border-radius: 4px;
  background: var(--dss-bg-sunken);
  font-family: var(--dss-mono);
  font-size: 0.92em;
}
.dss-image-placeholder { color: var(--dss-ink-dim); font-size: 12px; }
.dss-codeblock {
  margin: 0 0 14px;
  border: 1px solid var(--dss-border);
  border-radius: 6px;
  background: var(--dss-bg-sunken);
  overflow: hidden;
}
.dss-codeblock-lang {
  padding: 4px 10px;
  border-bottom: 1px solid var(--dss-border);
  color: var(--dss-ink-dim);
  font-size: 11px;
  letter-spacing: 0.03em;
}
.dss-codeblock-pre { margin: 0; padding: 10px 12px; overflow: auto; }
.dss-codeblock-pre code {
  font-family: var(--dss-mono);
  font-size: var(--dsh-code-font-size, 12px);
  line-height: 1.55;
  white-space: pre;
}
.dss-table-wrap { margin: 0 0 14px; overflow-x: auto; }
.dss-markdown table { border-collapse: collapse; font-size: 13px; }
.dss-markdown th, .dss-markdown td { padding: 5px 10px; border: 1px solid var(--dss-border); text-align: left; vertical-align: top; }
.dss-markdown th { background: var(--dss-bg-sunken); font-weight: 600; }

.dss-frontmatter, .dss-info-card {
  margin: 0 0 18px;
  padding: 10px 12px;
  border: 1px solid var(--dss-border);
  border-radius: 6px;
  background: var(--dss-bg-sunken);
  display: grid;
  gap: 6px;
}
.dss-frontmatter-row { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 10px; font-size: 13px; }
.dss-frontmatter-key { color: var(--dss-ink-dim); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; padding-top: 2px; }
.dss-info-card-title { font-size: 12px; font-weight: 600; color: var(--dss-ink-dim); text-transform: uppercase; letter-spacing: 0.04em; }
.dss-info-card pre { margin: 0; font-family: var(--dss-mono); font-size: var(--dsh-code-font-size, 12px); white-space: pre-wrap; overflow-wrap: anywhere; }
.dss-outline { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; font-size: 12px; }
.dss-outline code { font-family: var(--dss-mono); }
.dss-outline-label { color: var(--dss-ink-dim); font-size: 11px; }
.dss-json-pre {
  margin: 0;
  color: var(--dss-ink);
  font-family: var(--dss-mono);
  font-size: var(--dsh-code-font-size, 12px);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dss-only-narrow { display: none; }
@media (max-width: 900px) {
  .dss-header { padding: 10px 12px; }
  .dss-meta { padding: 5px 12px; gap: 10px; }
  .dss-scroll { padding: 10px 12px 20px; }
  .dss-popover { top: 88px; right: 12px; }
}
@media (max-width: 640px) {
  .dss-subtitle { display: none; }
  .dss-title { font-size: 16px; }
  .dss-meta-item { max-width: 40%; }
  .dss-meta-item.dss-meta-active { display: none; }
  .dss-column-header { padding: 0 8px; }
  .dss-column-badge { display: none; }
  .dss-body { grid-template-columns: minmax(0, 1fr) 6px minmax(0, 1fr) !important; }
  .dss-markdown { font-size: 13px; }
  .dss-heading-1 { font-size: 19px; }
  .dss-heading-2 { font-size: 16px; }
}
`;
