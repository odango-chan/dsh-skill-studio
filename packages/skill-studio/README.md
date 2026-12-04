# SKILL Studio 路 native right-Sidebar client

This directory is the installable DeepSeek Harness Bundle for SKILL Studio. It is
a **read-only** authoring workspace that reuses DSH's own surfaces instead of
shipping a second UI:

- **Source** is a native right-Sidebar tab with a read-only **CodeMirror 6**
  editor (Markdown + YAML frontmatter, YAML, Python highlighting).
- **Preview** is DSH's official **Document Preview** tab (`kind: 'text'`) in the
  second pane of the native Dock layout. Studio has no Markdown parser.
- **File navigation** is the official `sidebar.files.navigator` /
  `sidebar.files.navigator.toggle` Component Factory rendered inside the Source
  tab.
- The left-navigation entry and a small launcher panel bind a Skill to the
  selected Session's Workspace and open the two native panes.

Everything is Session-scoped and read-only: no save, no model calls, no Python
LSP, execution, or Runtime in this release.

## What this version does

- Registers one left-navigation row (`sidebar.panellist`) plus a keyed `main`
  launcher panel.
- Registers one right-Sidebar tab type and body for Source, claimed only for
  addresses Studio itself opens; every other Markdown/JSON/YAML open still goes
  to DSH's Document Preview.
- Opens the Session workspace, splits the native pane to the right
  (`ctx.sidebarRight.split`), replaces the seeded guide tab with the official
  Preview (`ctx.sidebarRight.openResource(..., { kind: 'text' })`), and presents
  the panel fullscreen so both panes stay usable at 1280脳800 and 900脳640.
- Keeps the two panes on the same file: Source navigation drives both; the
  official Preview's own navigation (native tree, line references) is followed
  through the public `ctx.sidebarRight.openTabs` observable.
- Uses DSH theme tokens for chrome and Studio-owned light/dark syntax colors for
  the editor; the same document mark renders at the sizes the host requests.

Out of scope for this version: source editing and saving, schema import, Python
LSP, model generation, Runtime execution, Procedure promotion.

## Build and install

From the repository root:

```sh
corepack enable
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

The Bundle is this package directory:

```text
packages/skill-studio
```

Install it in a DSH profile through **Plugins 鈫?Add plugin** with the absolute
package directory, or the plugin manager. The Client artifact is
`lib/client.js`; rebuild and reload DSH after changing it.

Development requirements: Node 24 (`>=22`), pnpm 11. React comes from the DSH
page module table; CodeMirror 6 is bundled into the Client artifact.

## Documentation

- [`docs/DETAIL.md`](docs/DETAIL.md) 鈥?entry points, the native host model,
  extension points, deleted implementation, fixed-version findings, verification
  results, and limitations.
- [`../../docs/evidence/README.md`](../../docs/evidence/README.md) 鈥?the browser
  acceptance record and screenshots.

