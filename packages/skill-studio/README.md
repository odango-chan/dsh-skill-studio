# SKILL Studio · native DSH client

This directory is the installable DeepSeek Harness Bundle for SKILL Studio. It
is a **read-only** authoring workspace that reuses DSH's own surfaces rather
than shipping a second UI:

- **Source** is a native right-Sidebar tab with a read-only **CodeMirror 6**
  editor (Markdown + YAML frontmatter, YAML, Python highlighting).
- **Preview** is DSH's official **Document Preview** tab (`kind: 'text'`) in
  the second pane of the native Dock layout. Studio has no Markdown parser.
- **File navigation** is the official `sidebar.files.navigator` /
  `sidebar.files.navigator.toggle` Component Factory, rendered only by the
  Preview pane. Source does not render a duplicate file tree.
- The left-navigation entry and launcher panel bind a Skill to the selected
  Session's Workspace and open the two native panes.

The normal DSH shell remains visible when a Skill opens. Fullscreen is optional:
the Source toolbar's **Expand Studio** action enters the native fullscreen
presentation only after the user asks for it. Studio owns only the Source and
Preview tab occurrences it creates; it never replaces an unrelated text tab.
Their occurrence IDs and pane hints are stored in a versioned, per-Session
plugin key so the exact pair can be restored after a page reload. Only those
identifiers are stored, never file contents. Both tabs remain Session-scoped
and read-only.

Everything is read-only in this release: no save, no model calls, no Python LSP,
execution, or Runtime.

## What this version does

- Registers one left-navigation row (`sidebar.panellist`) plus a keyed `main`
  launcher panel.
- Registers one right-Sidebar Source tab type, claimed only for addresses
  Studio itself opens; other Markdown/JSON/YAML resources continue to use DSH's
  official Document Preview.
- Opens the selected Session's Conversation, opens Source, splits the native
  pane, and creates a separate official Preview with
  `revealIfOpened: false`. Existing user text tabs are not adopted or replaced.
- Keeps the two Studio-owned panes on the same file. Preview navigation through
  its native file tree updates only the Source tab recorded by Studio. A closed
  Preview is recreated rather than falling back to the last text tab.
- Clears the previous CodeMirror document as soon as the Session/file/navigation
  identity changes. Each read is guarded by an AbortSignal and a request
  generation, so an old response cannot overwrite a newer selection.
- Uses DSH theme tokens for chrome and Studio-owned light/dark syntax colors.

The pinned Document Preview does not expose an `openFile` delegate to this
external bundle, so relative Markdown file links are not clickable in Preview.
This is a limitation of the pinned Document Preview composition, not of DSH's
entire Markdown renderer. Use the Preview pane's native file tree to navigate.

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

Install it in a DSH profile through **Plugins → Add plugin** with the absolute
package directory, or the plugin manager. The Client artifact is
`lib/client.js`; rebuild and reload DSH after changing it.

Development requirements: Node 24 (>=22), pnpm 11. React comes from the DSH
page module table; CodeMirror 6 is bundled into the Client artifact.

## Documentation

- [Client detail](docs/DETAIL.md): native host model, extension points,
  tab ownership, request lifecycle, fixed-version findings and limitations.
- [F02 Source Workbench](../../docs/FD/F02%20Source%20Workbench.md) and
  [F03 Preview & Inspector](../../docs/FD/F03%20Preview%20%26%20Inspector.md):
  feature-level behavior and acceptance boundaries.
- [Browser evidence](../../docs/evidence/README.md): historical screenshots
  and the current verification status.
