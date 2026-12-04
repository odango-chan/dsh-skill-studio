/**
 * Studio-local styling for the entry panel and the Source tab.
 *
 * Structural layout comes from the native right Sidebar (dock/tab panes and the
 * files navigator row); this stylesheet only dresses Studio's own surfaces.
 * Every color is a DSH theme token; the light/dark syntax palette is Studio's
 * own because DSH exposes no per-language token set to plugins.
 */
export const STUDIO_CSS = `
.dss-home, .dss-source {
  --dss-mono: var(--dsh-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace);
  --dss-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  --dss-border-strong: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.4));
  --dss-bg: var(--dsw-alias-bg-base, #FFFFFF);
  --dss-bg-raised: var(--dsw-alias-bg-layer-1, #FFFFFF);
  --dss-bg-sunken: var(--dsw-alias-bg-layer-2, #F4F5F7);
  --dss-ink: var(--dsw-alias-label-primary, #1A1C1F);
  --dss-ink-dim: var(--dsw-alias-label-secondary, #5F6570);
  --dss-accent: var(--dsw-alias-brand-primary, #1A1C1F);
  --dss-error: var(--dsw-alias-state-error-primary, #B3261E);
  --dss-warn: var(--dsw-alias-state-warn-primary, #8A5A00);
  --dss-tok-heading: #1A1C1F;
  --dss-tok-keyword: #A626A4;
  --dss-tok-number: #0550AE;
  --dss-tok-string: #0A7D33;
  --dss-tok-comment: #6A737D;
  --dss-tok-property: #0550AE;
  --dss-tok-function: #6F42C1;
  --dss-tok-type: #B35900;
  --dss-tok-link: #0969DA;
  --dss-tok-meta: #6F42C1;
}
body[data-ds-dark-theme] .dss-home, body[data-ds-dark-theme] .dss-source {
  --dss-bg: var(--dsw-alias-bg-base, #16181C);
  --dss-bg-raised: var(--dsw-alias-bg-layer-1, #1D2025);
  --dss-bg-sunken: var(--dsw-alias-bg-layer-2, #22262C);
  --dss-ink: var(--dsw-alias-label-primary, #E6E8EB);
  --dss-ink-dim: var(--dsw-alias-label-secondary, #9AA0A8);
  --dss-accent: var(--dsw-alias-brand-primary, #E6E8EB);
  --dss-tok-heading: #E6E8EB;
  --dss-tok-keyword: #FF7B72;
  --dss-tok-number: #79C0FF;
  --dss-tok-string: #7EE787;
  --dss-tok-comment: #8B949E;
  --dss-tok-property: #79C0FF;
  --dss-tok-function: #D2A8FF;
  --dss-tok-type: #FFA657;
  --dss-tok-link: #58A6FF;
  --dss-tok-meta: #D2A8FF;
}
.dss-home *, .dss-source *, .dss-home *::before, .dss-source *::before { box-sizing: border-box; }
.dss-home h1, .dss-home h2, .dss-home p { margin: 0; }

/* Entry panel: a plain document page, not a second workbench. */
.dss-home {
  height: 100%;
  overflow: auto;
  color: var(--dss-ink);
  background: var(--dss-bg);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.55;
}
.dss-home-inner { max-width: 880px; margin: 0 auto; padding: 40px 40px 56px; }
.dss-home-header { display: flex; align-items: flex-start; gap: 12px; }
.dss-mark { flex: none; display: block; color: var(--dss-ink); }
.dss-home-titles { min-width: 0; flex: 1 1 auto; }
.dss-home-title { font-size: 22px; font-weight: 600; line-height: 1.25; }
.dss-home-subtitle { margin-top: 3px; font-size: 13px; color: var(--dss-ink-dim); }
.dss-home-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.dss-home-meta {
  display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center;
  margin-top: 20px; padding: 10px 12px;
  border: 0.5px solid var(--dss-border); border-radius: 8px;
  background: var(--dss-bg-raised);
  font-size: 12px; color: var(--dss-ink-dim);
}
.dss-home-meta code { font-family: var(--dss-mono); font-size: 11px; color: var(--dss-ink); overflow-wrap: anywhere; }
.dss-home-section { margin-top: 26px; }
.dss-home-section-title { font-size: 12px; font-weight: 600; letter-spacing: 0.02em; text-transform: uppercase; color: var(--dss-ink-dim); }
.dss-home-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.dss-skill {
  display: flex; width: 100%; align-items: flex-start; gap: 12px;
  padding: 12px 14px; text-align: left;
  border: 0.5px solid var(--dss-border); border-radius: 10px;
  background: var(--dss-bg-raised); color: var(--dss-ink);
  font: inherit; cursor: pointer;
}
.dss-skill:hover { border-color: var(--dss-border-strong); background: var(--dss-bg-sunken); }
.dss-skill:focus-visible { outline: 2px solid var(--dss-accent); outline-offset: 1px; }
.dss-skill[disabled] { opacity: 0.55; cursor: default; }
.dss-skill-mark { flex: none; margin-top: 2px; color: var(--dss-ink-dim); }
.dss-skill-text { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
.dss-skill-name { display: block; font-size: 14px; font-weight: 600; }
.dss-skill-desc { display: block; font-size: 12px; color: var(--dss-ink-dim); }
.dss-skill-path { display: block; font-family: var(--dss-mono); font-size: 11px; color: var(--dss-ink-dim); overflow-wrap: anywhere; }
.dss-home-note, .dss-empty {
  margin-top: 14px; padding: 12px 14px;
  border: 0.5px dashed var(--dss-border); border-radius: 8px;
  font-size: 12px; color: var(--dss-ink-dim);
}
.dss-status { margin-top: 18px; font-size: 12px; color: var(--dss-ink-dim); }
.dss-status[data-phase="error"] { color: var(--dss-error); }
.dss-status-detail { display: block; margin-top: 4px; font-family: var(--dss-mono); font-size: 11px; overflow-wrap: anywhere; }

.dss-button {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 28px; padding: 0 10px;
  border: 0.5px solid var(--dss-border); border-radius: 8px;
  background: transparent; color: var(--dss-ink);
  font: inherit; font-size: 12px; line-height: 1; cursor: pointer; white-space: nowrap;
}
.dss-button:hover { background: var(--dss-bg-sunken); border-color: var(--dss-border-strong); }
.dss-button:focus-visible, .dss-icon-button:focus-visible { outline: 2px solid var(--dss-accent); outline-offset: 1px; }
.dss-button[disabled] { opacity: 0.5; cursor: default; }
.dss-icon-button {
  appearance: none; display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; flex: none;
  border: none; border-radius: 6px; background: transparent; color: var(--dss-ink-dim); cursor: pointer;
}
.dss-icon-button:hover { background: var(--dss-bg-sunken); color: var(--dss-ink); }

/* Source tab: the pane's own body, beside the native workspace navigator. */
.dss-source {
  display: flex; flex-direction: column;
  width: 100%; height: 100%; min-width: 0; min-height: 0;
  color: var(--dss-ink); background: transparent;
  font-family: inherit; font-size: 13px; line-height: 1.5;
}
.dss-source-header {
  display: flex; flex: 0 0 auto; gap: 6px; align-items: center;
  height: 38px; padding: 0 6px 0 16px;
  border-bottom: 0.5px solid var(--dss-border);
}
.dss-source-path {
  display: flex; align-items: baseline; gap: 2px;
  min-width: 0; flex: 1 1 auto; margin-right: 8px;
  font-size: 12px; white-space: nowrap; overflow: hidden;
}
.dss-source-path-dir { color: var(--dss-ink-dim); overflow: hidden; text-overflow: ellipsis; }
.dss-source-path-name { color: var(--dss-ink); font-weight: 500; flex: none; }
.dss-source-meta, .dss-source-readonly { flex: none; font-size: 11px; color: var(--dss-ink-dim); white-space: nowrap; }
.dss-source-readonly { padding: 1px 6px; border: 0.5px solid var(--dss-border); border-radius: 5px; }
.dss-source-row {
  position: relative; isolation: isolate;
  display: flex; flex: 1 1 auto; min-width: 0; min-height: 0;
}
.dss-source-body { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; }
.dss-source-editor { position: absolute; inset: 0; }
.dss-source-note {
  position: absolute; left: 12px; right: 12px; bottom: 12px;
  padding: 8px 10px; border: 0.5px solid var(--dss-border); border-radius: 8px;
  background: var(--dss-bg-raised); color: var(--dss-ink-dim);
  font-size: 12px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
}
.dss-source-error { color: var(--dss-error); }
.dss-source-error code { display: block; margin: 4px 0; font-family: var(--dss-mono); font-size: 11px; overflow-wrap: anywhere; }
.dss-glyph { display: block; flex: none; }
`;
