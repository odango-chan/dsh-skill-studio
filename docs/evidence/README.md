# SKILL Studio · native browser acceptance evidence

This directory records the read-only acceptance run for Bundle `0.2.0`, which
reuses DSH's native right Sidebar instead of a Studio-owned workbench. The
screenshots replace the previous implementation's evidence; that implementation
was deleted, not kept as a second entry point.

## Environment

- DSH `0.2.2-rc.5`, upstream `9c2670d3bce5275e0d1610272958121af87787bb`
- Isolated `DSH_HOME` (`artifacts/review-home`), keyless onboarding patch
- Profile plugin installed from `packages/skill-studio` (linked checkout, rebuilt into `lib/`)
- Sample Workspace: `examples/workspace` (the review Session is bound to this checkout)
- Playwright 1.56.1 / Chromium 141, 1280×800 and 900×640, `en-US`
- No model credentials are used; every read is the native Workspace Files Remote

## Commands

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
node packages/skill-studio/scripts/check-client.mjs

# isolated review profile
DSH_HOME=artifacts/review-home \
  <dsh-cli> web --patch artifacts/onboarding-native.cordis.patch.yml --no-open --port 4175

cd tools/browser
node native-evidence.mjs  'http://127.0.0.1:4175/?token=…'
node native-lifecycle.mjs 'http://127.0.0.1:4175/?token=…'
```

`native-evidence.mjs` writes `native-01…11`; `native-lifecycle.mjs` prints the
per-Session layout facts and writes `native-09…11`. Both scripts read only
Studio's diagnostic `window.__dshSkillStudio.controller.debugState()`.

## Result

| Check | Result | Evidence |
|---|---|---|
| Launcher lists Workspace Skills for the selected Session | PASS | `native-01-entry-light` (3 Skills) |
| Source tab is CodeMirror with Markdown/frontmatter + YAML + Python highlighting | PASS | `native-02`, `native-04`, `native-05`; 4 distinct token colors measured |
| Preview is DSH's Document Preview (not a Studio renderer) | PASS | `native-02`: 1 frontmatter block, 2 fenced code blocks, Markdown dropdown, native reload |
| Two native panes, Source left of Preview | PASS | `native-02`: x=0/w=640 and x=640/w=640 |
| Official Workspace navigator inside the Source tab | PASS | `native-03` (tree, search, hidden-entry eye) |
| YAML and Python files switch both panes | PASS | `native-04` (`packages/skill-studio/cordis.patch.yml`), `native-05` (`examples/workspace/.../scripts/procedure.py`); preview shows the matching `yaml`/`python` code renderer |
| Dark theme | PASS | `native-06` (system `prefers-color-scheme: dark`) |
| 900×640 | PASS | `native-07`: 450/450 panes |
| Session switch keeps data out of other Sessions | PASS | `native-08`: 0 Studio surfaces after switching; per-Session layouts keep only their own tabs |
| Reload + reopen same Skill (no duplicate tabs) | PASS | `native-09`: 2 tabs before and after reopen, fullscreen restored |
| Icon sizes the host requests | PASS | `native-01`/`native-10`/`native-11`: 16 nav row, 18 rail, 16 tab chip, 24 launcher, 36 plugin card |
| Relative-reference click navigation inside Preview | BLOCKED | Pinned official Markdown renderer renders relative targets as text (`[data-document-markdown] a` = 0); no second renderer is added |
| Save / model generation / Python execution / Runtime / LSP | NOT_RUN | Out of scope by design |

### Observed facts

- Entry: 3 `SKILL.md` entry points found — the two `examples/workspace` Skills
  (including hidden `.agents`) and the Bundle's `skills/ca-skill-author`.
- Fullscreen presentation: 1 `[data-sidebar-right-panel="fullscreen"]` at
  1280×800 after opening a Skill.
- Persisted native layouts after switching Session:
  - Studio Session: `["skill-studio-source","text"]`, expanded, `push`
  - other Session: `[]`, collapsed, `push`
  - after reload the other Session mounted with 0 Studio surfaces.
- Reopen: tab count 2 → 2; fullscreen 1.

## Screenshots

| File | What it shows |
|---|---|
| `native-01-entry-light.png` | Studio entry panel with Skill cards for the Session Workspace |
| `native-02-skill-source-preview-light.png` | SKILL.md: CodeMirror Source (left) + official Document Preview (right), fullscreen native Dock |
| `native-03-file-tree.png` | Official `sidebar.files.navigator` beside the Source tab |
| `native-04-yaml.png` | YAML file: highlighted Source + official code preview |
| `native-05-python.png` | Python file through hidden entries: highlighted Source + official code preview |
| `native-06-dark.png` | Dark theme |
| `native-07-900x640.png` | 900×640 |
| `native-08-session-switch.png` | Another Session: no Studio surfaces |
| `native-09-reopened.png` | Reopened Skill: one Source + one Preview tab, fullscreen |
| `native-10-rail.png` | Collapsed rail navigation icon (18px) |
| `native-11-plugin-card.png` | Plugin card using the same Studio mark |

## Notes

- The earlier `01…20` screenshots and scripts documented the removed custom
  workbench and its local Markdown renderer. They were deleted because the code
  they verified no longer ships; this file is the current record.
- The relative-reference limitation is a property of the pinned renderer: the
  Source tab still shows the authored link text, and Workspace files open from
  the native tree. A future DSH release with a public link-navigation hook can
  close this without adding a Studio parser.
