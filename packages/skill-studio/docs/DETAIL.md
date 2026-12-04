# SKILL Studio Client 路 Detail

> Version: 0.2.0 路 Status: IMPLEMENTED, read-only, browser-verified in an isolated native DSH Web profile.

## What this Bundle is

A DeepSeek Harness Bundle that contributes one read-only SKILL workspace. It
replaces the previous self-contained panel (and its local Markdown parser) with
DSH's native right-Sidebar Dock/Tab surface: a CodeMirror Source tab beside the
official Document Preview.

The same Bundle also carries the CA Mode Agent Preset and the bundled
`ca-skill-author` Skill; this document covers only the Studio client and the
review surfaces it contributes.

Fixed platform:

- DSH `0.2.2-rc.5`
- upstream commit `9c2670d3bce5275e0d1610272958121af87787bb`
- Node 24 / pnpm 11

## Entry points and lifecycle

| Part | Path | Role |
|---|---|---|
| Bundle manifest | `package.json` | `dsh.bundle.patch` + `dsh.client` (`platform: web`, `immediately`, dependency injection) |
| Loader row | `cordis.patch.yml` | Inserts the consolidated Bundle rows (Studio Host/Client plus the CA preset and bundled Skill) |
| Host | `src/host/index.ts` 鈫?`dist/host.js` | Effect-scoped lifecycle logging only; no Host handlers |
| Client | `src/client/index.tsx` 鈫?`dist/client.js` | Registers the launcher, the right-Sidebar tab type/body/title, and the official navigator usage |

The Client artifact is a CommonJS bundle in the DSH
`window.__ModuleLoader__.load({ id, factory })` envelope; React comes from the
page module table and CodeMirror 6 is bundled.

All registrations live inside `ctx.effect`, so unloading the Bundle releases the
navigation row, the launcher panel, and the tab type. The right-Sidebar layout
that referenced a Studio tab is a native per-Session layout; disabling the
Bundle leaves that layout unrendered rather than mutating it.

## Native extension points used

| Need | Official surface | Studio's part |
|---|---|---|
| Left navigation + entry | `sidebar.panellist` list + keyed root `main` | Panel icon component, launcher panel |
| Session/Workspace binding | standard `useAuthorSession`/`useSessions` slot hooks; `ctx.layout.selectPanel(null)` | Launcher list of `SKILL.md` entry points |
| Source tab | `ctx.sidebarRightTabs.register` + keyed `sidebar.right.pane.tab` and `.title` | Tab definition (`canOpen` gate), CodeMirror body, chip title |
| Pane layout | `ctx.sidebarRight.split`, `openResource`, `openTabs`, `commandTarget`, `toggleFullscreen` | Ordering, the guide-tab replacement, fullscreen presentation, two-pane sync |
| Preview | official `text` tab type of `ui-sidebar-documentpreview` | Opens it with `kind: 'text'`; never renders Markdown itself |
| File navigation | `sidebar.files.navigator` + `sidebar.files.navigator.toggle` Component Factories | `onOpen` forwards to Studio's navigation |
| File reads | `remote.workspaceFiles.read` | Paged, version-checked read; path passed as the Session address path |
| Theme | `--dsw-alias-*`, `--dsh-code-font-size`, `--dsh-font-family-mono` | Studio-owned light/dark syntax palette |

Studio does not import Harness Client packages and does not modify upstream
sources.

## Host model

The right Sidebar is Session-scoped: `ctx.sidebarRight.mounted` is the selected
Session only while the Conversation fills the main column, and is `undefined`
while a global `main` panel replaces it. A global Studio panel therefore cannot
host the official preview. The launcher is a global panel; the Studio itself is
opened after `ctx.layout.selectPanel(null)` returns the Conversation:

1. The launcher resolves the selected Session and its Workspace and approves the
   `dsh-resource://file/session/<id>/<path>` address for the Source tab type.
2. Studio opens the Source tab, waits for its body to report its Pane, and, on a
   non-narrow viewport, captures the native fullscreen target from the focused
   editor and calls `ctx.sidebarRight.toggleFullscreen`.
3. It splits the Source Pane to the right, replaces the new Pane's seeded guide
   tab with the official `text` preview of the same address, and records both
   tab identities.
4. Source navigation replaces the Source tab and then the Preview tab in place.
   When the official Preview navigates on its own, Studio follows the public
   `ctx.sidebarRight.openTabs` membership: the newest `text` tab's address is
   opened as the Source, guarded by a sync flag so the two writes cannot loop.
5. Layouts are keyed by Session. A Session switch hides the other Session's
   panes (native behaviour) and Studio never shares addresses between Sessions.

The docked right column is only about 45% of the viewport, and its two panes are
too narrow for an editor plus a preview. Fullscreen presentation is what makes
the target 1280脳800 and 900脳640 layouts usable: both measured 640/640 and
450/450 pane pairs with Source first.

## What was deleted

The previous implementation rendered its own workbench and Markdown:

- `src/client/Studio.tsx` (custom two-column main panel, custom popover tree,
  split divider, custom preview driving) 鈥?replaced by the launcher
  (`StudioHome.tsx`), the native tab body (`SourceTab.tsx`) and the right-Sidebar
  orchestration (`studio.ts`).
- `src/client/MarkdownPreview.tsx` and `src/shared/markdown.ts` (local Markdown
  parser and renderer) 鈥?deleted; official Document Preview renders Markdown.
- `tests/markdown.test.ts` 鈥?deleted with the parser. New tests cover the file
  address grammar, frontmatter metadata extraction, and the existing path and
  read invariants.
- `src/client/styles.ts` 鈥?rewritten for the launcher and the Source tab; it no
  longer describes a workbench layout.
- `src/client/icons.tsx` 鈥?replaced by one size-parametric Studio mark used by
  the navigation row, the tab chip, the launcher, and the plugin artwork.

## Fixed-version findings

- The pinned version already ships `ui-sidebar-documentpreview`; the earlier
  claim that DSH exposed no Markdown preview was wrong. The real constraint is
  that the preview is a right-Sidebar tab type, not an embeddable React
  component, so it is reused as a pane, not imported.
- External plugin bundles cannot import Client packages such as
  `ui-primitives`; they interact through slots and services. Studio therefore
  bundles CodeMirror 6 and draws its own mark.
- The official Markdown renderer only makes HTTP(S) targets clickable. Relative
  file links render as text (`[data-document-markdown] a` count is 0), so
  in-preview relative-reference navigation is a fixed-version limitation; no
  second Markdown/link layer is added.
- `ctx.sidebarRight.openResource` is the only navigation entry point, and it
  throws until the seat has minted the on-screen Session store; Studio retries
  briefly after selecting the Conversation instead of reading layout state.
- Splitting seeds the new pane from the guide; Studio replaces that tab with the
  preview in the same native operation so the pane never shows a stray guide.

## Verification

Commands (all pass locally and in CI):

```sh
pnpm typecheck
pnpm test        # 22 unit tests
pnpm build
node packages/skill-studio/scripts/check-client.mjs
```

Browser acceptance used an isolated `DSH_HOME` bound to this checkout (sample
Skills under `examples/workspace`), a keyless onboarding patch, and Playwright
1.56.1 / Chromium 141. Evidence and screenshots are in
[`docs/evidence/README.md`](../../docs/evidence/README.md); the scripts are in
[`tools/browser`](../../tools/browser/README.md).

| Check | Result |
|---|---|
| Presence of a Studio Bundle and host row | PASS |
| Source/Preview two panes, correct order | PASS (640+640 at 1280脳800; 450+450 at 900脳640) |
| Markdown + YAML + Python syntax highlighting in Source | PASS (4 distinct token colors measured; official preview shows YAML/Python code blocks) |
| Official Document Preview frontmatter and code fences | PASS (1 frontmatter block, 2 fenced code blocks) |
| Workspace file switching through the official navigator, hidden entries included | PASS |
| Relative reference *click* navigation inside Preview | BLOCKED by the pinned Markdown renderer (relative targets render as text) |
| Session switch isolation | PASS (no Studio surfaces; per-Session layouts keep their own tab kinds) |
| Reload + reopen | PASS (same two tabs; no duplicates; fullscreen re-entered) |
| Light/dark themes | PASS (`prefers-color-scheme` controls the system theme) |
| 1280脳800 and 900脳640 | PASS |
| Icon sizes | PASS at the sizes the host requests: 16 nav row, 18 rail, 16 tab chip, 24 launcher, 36 plugin card; the host never requests 20px |
| Save / model generation / Python execution / Runtime / LSP | NOT_RUN (out of scope, absent by design) |

`window.__dshSkillStudio.controller.debugState()` is a read-only diagnostic
(tab kinds, addresses, mounted Session, Studio layouts) used by the acceptance
scripts. It exposes no write path.

## Known limitations

- Read-only: no save, undo, or external-change conflict resolution; a new file
  version is re-read, not merged.
- Fullscreen presentation is chosen automatically for a desktop viewport; users
  can leave it with the native control. On viewports below 768px the native
  automatic fullscreen already applies and Studio does not toggle it.
- The launcher scans the Workspace through the official Remote with safety caps
  and skips dependency/build directories (`node_modules`, `dist`, caches), but a
  very large workspace can still be truncated; discovery notes say so.
- Relative links in Preview and jumping to a reference from Preview are not
  available in the pinned renderer; files open from the native navigator.

