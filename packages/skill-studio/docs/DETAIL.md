# SKILL Studio Client · Detail

> Version: 0.1.0 · Status: IMPLEMENTED, browser-verified in an isolated native DSH Web profile.

## What this Bundle is

A DeepSeek Harness Bundle that contributes one Client panel. It is the first
formal TypeScript client for `odango-chan/dsh-skill-studio`, replacing the
JavaScript POC as the product source. The POC is retained only as a behavior
reference and as the source of the sample Workspace files.

Fixed platform:

- DSH `0.2.2-rc.5`
- upstream commit `9c2670d3bce5275e0d1610272958121af87787bb`
- Node 24 / pnpm 11

## Entry points and lifecycle

| Part | Path | Role |
|---|---|---|
| Bundle manifest | `package.json` | `dsh.bundle.patch` + `dsh.client` (`platform: web`, `immediately`), `./client` export |
| Loader row | `cordis.patch.yml` | Inserts the Host row `skill-studio` |
| Host | `src/host/index.ts` → `dist/host.js` | Effect-scoped lifecycle logging only; no Host handlers in this read-only release |
| Client | `src/client/index.tsx` → `dist/client.js` | Registers `sidebar.panellist` and keyed `main` via `ctx.slots.inject` / `ctx.slots.register` |

Both registrations live inside `ctx.effect`, so unloading the Bundle releases
the navigation entry and the panel. Reinstalling produces exactly one entry.
The Client artifact is built as a CommonJS bundle wrapped in the DSH
`window.__ModuleLoader__.load({ id, factory })` envelope; React is taken from
the page module table and nothing else is external.

## DSH extension points used

- **Navigation and panel** — root-scoped `sidebar.panellist` (id, order, label
  `SKILL Studio`) and keyed root-scoped `main` (key `dsh-skill-studio`), the
  same public path used by the shipped Plugins page and the POC.
- **Session / Workspace** — the standard `ctx.uiSession.adapter.current`
  observable is injected as the panel's author-session hook; the Session list
  supplies `cwd`. Every read is scoped to the current Session and Workspace
  root.
- **File listing and reading** — native `remote.workspaceFiles.list` and
  `remote.workspaceFiles.read` (the `@deepseek-ai/dsh-api-workspace-files`
  namespace). Studio adds validation, paging, version consistency, discovery
  caps, abort handling, and selection tokens; it never bypasses DSH
  permissions or containment.
- **File tree** — the native root-scoped Component Factory
  `sidebar.files.tree` is rendered with the standard `renderFactorySlot` prop.
  Studio owns the entries it feeds (its own listing state) and the `onOpen`
  callback, so the tree's appearance and keyboard behavior stay DSH's.
- **Theme and UI** — only `--dsw-alias-*` theme tokens plus
  `--dsh-code-font-size` / `--dsh-font-family-mono`, with the design
  document's light/dark fallbacks. No Harness Client package is imported.
- **Locale** — dictionaries registered under `skillStudio`; English and
  Chinese copy are included.

### Fixed-version gap: Markdown rendering and code display

DSH `0.2.2-rc.5` does not expose a public Markdown renderer to external
bundles:

- Chat renders Markdown through internal `MarkdownDelegateProvider` /
  `@deepseek-ai/dsh-client-ui-primitives`; external plugins may not import
  Harness Client packages as modules.
- The only public fence seat, `conversation.chat.markdown.fence`, wraps code
  fences inside the Chat flow; it cannot render an arbitrary document body.
- No Client Service or Factory accepts Markdown for a panel.

Studio therefore ships `src/shared/markdown.ts`: a dependency-free block and
inline parser rendered as React elements. It never uses
`dangerouslySetInnerHTML`, so raw HTML is displayed as text. Supported now:
ATX headings, paragraphs, ordered/unordered lists (one level plus indented
continuation), fenced code with a language label, blockquotes, horizontal
rules, pipe tables, inline code, emphasis/strong/strikethrough, inline links,
autolinks, and reference-style links. Not supported: nested list trees,
footnotes, HTML, remote image loading, and heading-anchor scrolling.

This gap is recorded as the minimum supplement, not as a claim of native
rendering. A future DSH release that publishes a Markdown renderer can replace
`MarkdownPreview.tsx` without changing the data flow.

### Fixed-version gap: cross-slot file selection

The shipped Files page (`ui-sidebar-files`) owns its selection and exposes no
cross-slot "current file" event. Studio therefore keeps a Session-scoped
selection state inside the panel and renders the same native tree Factory in
its Workspace-files popover; `onOpen` updates that state. This is the minimal
plugin-local state the brief allows when the host has no public transfer
channel. A future DSH event can replace the popover without changing the
document loader.

## Reading and identity contract

```text
identity = sessionId + workspaceRoot + workspaceRelativePath + readVersion
```

- Reads use 1,000-line pages; all pages must report the same `version` or the
  read fails as "file changed while it was being read".
- A selection token and an `AbortController` are replaced on every new
  selection; an answer is applied only when the controller is not aborted and
  the token is still current and session/root/path match. This is the A/B race
  guard.
- Leaving the Session or Workspace unmounts the bound workbench (React key) and
  aborts pending reads.
- Files are capped at 20,000 lines, discovery at 2,000 directories / 20,000
  entries / depth 16 / 200 Skills. Caps are surfaced as truncation notices.

Relative references resolve from the current document's directory. `..`
segments are normalized; a target that would leave the Workspace root, a
Windows absolute path, a backslash path, a control character, or a non-HTTP
scheme is refused before any Remote call. A missing target keeps the current
preview and reports the relative path and code in the page notice; Back
returns to the previous document.

## States

Distinct states are rendered for: no Session, no Workspace root, no file
selected (Skill list + native tree entry), reading, empty Skill discovery,
non-UTF-8 / non-text file, read failure with Retry, truncated source,
missing/outside reference, and the native tree's own empty/loading/error lines.
Source and Preview are driven by one `WorkspaceDocument`, so they cannot
disagree about file or version.

## Verification (2026-12-04)

Environment: isolated native DSH Web profile (`DSH_HOME` under `artifacts/`),
bundle installed by `dsh plugin --profile web add <package dir>`, Chromium via
Playwright 1.56.1 at 1280×800 and 900×640.

Commands:

```sh
pnpm typecheck                 # tsc --noEmit, 0 errors
pnpm test                      # 16 tests, 16 pass
pnpm build                     # dist/host.js, dist/client.js
```

Browser acceptance (script: `tools/browser/acceptance.mjs`, `race.mjs`,
`lifecycle.mjs`, `visual.mjs`):

- navigation entry opens the panel; branding, workspace and active relative
  path match the Session;
- `ca-author-echo/SKILL.md` source matches disk; Preview renders its heading,
  list, links, and frontmatter card;
- following `references/profile.md` updates both columns; Back restores the
  Skill;
- missing reference explains the target and keeps the current document;
- a link that escapes the root is refused with a non-color message;
- the native tree opens `ca-author-transfer/manifest.json`, and its JSON
  preview matches Source;
- with the echo read artificially delayed by 4 s, selecting the manifest while
  A was pending keeps B on screen after A's late response;
- new Session in the same Workspace resets Studio to idle with no leaked file;
- light, dark, and 900×640 screenshots, plus native Plugins panel comparisons;
- keyboard divider focus/arrow resize and link focus screenshots;
- uninstall removes the nav entry and disposes the Host; reinstall restores one
  entry and reopens the panel.

Screenshots: [`docs/evidence`](../../docs/evidence/README.md).

## Limitations

- Read-only: no save, schema import, LSP, generation, Runtime, or Procedure
  view.
- Markdown subset and security policy described above; no external images.
- File selection lives in the panel and its native-tree popover; the shipped
  Files page selection is not observed because the fixed version exposes no
  cross-slot channel.
- The native tree currently shows hidden entries without the Files page's eye
  toggle; Studio passes hidden metadata but does not filter.
- A Workspace-root change is covered by the same session/root key and abort
  logic as a Session change, but the browser walkthrough only changed Session.
- No model credentials are needed or used.
