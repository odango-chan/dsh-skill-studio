# BEFORE evidence - SKILL Studio VS Code extension 0.4.0 baseline

Real Windows GUI capture of the current baseline so the UI round can be shown before/after.
Baseline = **PR #14 head `66508db3fb66593b434ced0b548d8d4f9da83123`**, extension **0.4.0**.

## Provenance split (read this first)

| File | Where it came from |
| --- | --- |
| `01-before-chat-connected.png` | **Live capture from this session** (isolated profile, real VS Code Desktop 1.149.0, managed DSH 0.2.2-rc.5). |
| `02-before-narrow-300.png`, `03-before-narrow-400.png`, `04-before-narrow-600.png` | **Real capture of the same baseline commit** by the repository's own Windows GUI acceptance harness on 2026-12-08, copied here from `.agents/worktrees/feat-unified-studio-suite/docs/evidence/vscode/07-narrow-*.png`. The live session in this run exited before the width drags. |
| `baseline-narrow.json`, `baseline-bridge-light.json`, `baseline-pixels-for-copied-files.json` | Machine-readable results of that baseline GUI run (widths/composer/overflow, DSH theme bridge state, its own pixel checks of the copied PNGs). |
| `metrics-before.json` | Assembled from the live run + the baseline GUI run, with per-field `source` notes. |

No image or number is synthesized: every screenshot is a real PNG verified with Pillow
(non-blank: >100 unique colors and green-channel std-dev >8), and every metric comes from a
live DOM/CDP read or from the baseline run's recorded JSON.

## Baseline VSIX build

```
cd <repo>\.agents\worktrees\feat-unified-studio-suite\vscode-extension   # git HEAD 66508db
npx vsce package --no-dependencies -o <scratch>\skill-studio-baseline-0.4.0.vsix
# -> 31 files, 77,799 bytes (identical size to the committed 0.4.0.vsix)
```

It was installed into the isolated profile with the real CLI:

```
code.cmd --install-extension <scratch>\skill-studio-baseline-0.4.0.vsix \
  --extensions-dir <scratch>\extensions --user-data-dir <scratch>\user-data --force
```

## Isolated profile and launch

All scratch state lives under `.agents/tmp/ui-round-before/`:

- `user-data/` (VS Code profile), `extensions/` (only `odango-chan.skill-studio-0.4.0`), `workspace/` (copy of `examples/workspace`; the repo copy is untouched)
- CDP port **9434**, window **1440x900 outer** on a 1536x960 logical screen (1920x1200 @125%), `devicePixelRatio` 1.25

Launch (the proven harness flags):

```
Code.exe --user-data-dir=<scratch>\user-data --extensions-dir=<scratch>\extensions \
  --remote-debugging-port=9434 --new-window --skip-welcome --disable-workspace-trust <scratch>\workspace
```

Theme: `SKILL Studio Light` was applied through the real Command Palette command
`SKILL Studio: Apply SKILL Studio Light Theme` (verified: workbench theme class `...skill-studio-light-color-theme-json`,
`--vscode-editor-background: #ffffff`, `--vscode-foreground: #20314a`). Editor font size 14.
The Chat was opened with the real palette command `SKILL Studio: Open DSH Chat`.

Live connected state: AUX bar **477px**, webview iframe **474x793** at (946,63), DSH frame viewport
**434x768**, DSH tokens `#ffffff / #20314a / #e1e7ef`, managed instance `496ab0575c49a6db77989b2f`
(pid 10088, port 57367, DSH 0.2.2-rc.5, extension 0.4.0), one editor group, 8 auxiliary-bar view-title
action items (`Chat`, `DSH Chat`, `Reconnect DSH Chat`, `Open DSH in Browser`, `Show DSH Chat Diagnostics`,
`Maximize Secondary Side Bar`, `Hide Secondary Side Bar`, plus one unlabeled).

## BEFORE numbers (baseline UI)

| State | Aux bar | DSH frame viewport | Composer | Horizontal overflow |
| --- | --- | --- | --- | --- |
| default (live) | 477px | 434x768 | not measured live | false (CSS) |
| 600px | 600px | 558px wide | 516x52 | false |
| 400px | 400px | 358px wide | 316x52 | false |
| 300px | 300px | 258px wide | 216x52 | false |

The 42px loss from aux bar to DSH frame viewport is the webview body padding (40px) plus the
2px floating-card border - that is a **before** layout fact, not a target.

The 26px shell header (state dot + label + 3 icon buttons) sits above the DSH frame inside the
webview; it could not be DOM-measured live because VS Code 1.149 exposes only the webview wrapper
target over CDP, so `metrics-before.json` records it as declared-by-CSS/visible-in-screenshot rather
than measured. See `vscode-extension/chat/shell.js` `header { min-height: 26px; }`.

## What is NOT in this folder

- `05-before-editor-title.png`, `06-before-markdown-preview.png`, `07-before-error-state.png`:
  **not captured**. The isolated window exited (CDP port closed) before the Markdown and error-state
  phases, and no substitute material is used. `metrics-before.json.markdown` records
  `captured:false` plus the real VS Code 1.149 built-in preview command titles read from
  `markdown-language-features/package.json` (code inspection only).
- No AFTER-run files, no product source edits, no commits.

## Useful paths

- scratch: `C:\Users\z00587616\Documents\ConnectionAgent\dsh-skill-studio\.agents\tmp\ui-round-before\`
- driver: `...\ui-round-before\gui.cjs` (reuses `vscode-extension/test/gui/cdp.cjs`), raw step output in `...\ui-round-before\out\`
- baseline GUI run: `.agents\worktrees\feat-unified-studio-suite\docs\evidence\vscode\`
