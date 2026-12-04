# SKILL Studio Client · implementation detail

> Bundle: 0.2.0 · remediation revision: in progress · fixed DSH: 0.2.2-rc.5

## What this Bundle is

A DeepSeek Harness Bundle that contributes one read-only SKILL workspace. The
Source tab is CodeMirror in the native right-Sidebar Dock/Tab surface; Preview
is DSH's official Document Preview. Both panes belong to one Session-scoped
native layout. Studio does not ship a second Markdown parser or a second file
browser.

The same Bundle also carries the CA Mode Agent Preset and the bundled
`ca-skill-author` Skill; this document covers the Studio client and its review
surfaces.

Fixed platform:

- DSH `0.2.2-rc.5`
- upstream commit `9c2670d3bce5275e0d1610272958121af87787bb`
- Node 24 / pnpm 11

## Entry points and lifecycle

| Part | Path | Role |
|---|---|---|
| Bundle manifest | `package.json` | Bundle patch, Client platform and injected DSH dependencies |
| Loader rows | `cordis.patch.yml` | Studio Bundle plus CA preset and bundled Skill |
| Host | `src/host/index.ts` | Effect-scoped lifecycle logging; no Host handlers |
| Client | `src/client/index.tsx` | Launcher, Source tab type/body/title and Controller |
| Source | `src/client/SourceTab.tsx` | Read-only CodeMirror, request identity and explicit fullscreen action |
| Controller | `src/client/studio.ts` | Session-scoped ownership of Source and Preview occurrences |

The Client artifact uses DSH's module-loader envelope. React comes from the
page module table and CodeMirror 6 is bundled.

All registrations live inside `ctx.effect`, so unloading the Bundle releases
the navigation row, launcher panel and tab type. The right-Sidebar layout is
native per-Session state.

## Native extension points used

| Need | Official surface | Studio's part |
|---|---|---|
| Left navigation + entry | `sidebar.panellist` + keyed root `main` | Icon and Skill launcher |
| Session/Workspace binding | standard `useAuthorSession` / `useSessions`; `ctx.layout.selectPanel(null)` | Discover Workspace Skills |
| Source tab | `ctx.sidebarRightTabs.register` + `sidebar.right.pane.tab` / `.title` | Source tab definition and CodeMirror body |
| Pane layout | `ctx.sidebarRight.split`, `openResource`, `openTabs` | Create and track the two Studio-owned tabs |
| Preview | official `text` tab type from `ui-sidebar-documentpreview` | Open it with `kind: 'text'`; never render Markdown locally |
| File navigation | `sidebar.files.navigator` and `sidebar.files.navigator.toggle` | Use the official navigator only in Preview |
| File reads | `remote.workspaceFiles.read` | Paged, version-checked read through the Session path |
| Fullscreen | `commandTarget` + `toggleFullscreen` | Invoke only from the Source toolbar's explicit user action |
| Theme | DSH theme tokens | Studio-owned light/dark syntax palette |

Studio does not import Harness Client packages and does not modify upstream
sources.

## Host model and tab ownership

The right Sidebar is Session-scoped. Its `mounted` Session is available while
the Conversation fills the main column; it is not mounted while a global
`main` panel replaces the Conversation. Therefore a global Studio main panel
cannot host Source while the official Preview remains in the right Sidebar
without changing DSH upstream. This Bundle does not patch DSH. The launcher is
a global panel, so opening a Skill first returns to the selected Session's
Conversation.

Opening a Skill then follows this sequence:

1. Approve the Session file address for Studio's Source tab type.
2. Open or reveal Studio's own Source tab and wait for its occurrence report.
3. Split the Source pane and create an official `text` Preview in the new pane.
   The Preview is opened with `revealIfOpened: false`; it does not replace or
   adopt an unrelated user text tab.
4. Record the exact Source and Preview tab IDs in a plugin-owned, versioned
   `localStorage` record keyed by Session. Only tab IDs and pane hints are
   stored; no file contents or credentials are persisted. On reload, restore
   only IDs that still exist with the expected Source/`text` kinds.
5. Source and Preview updates use those IDs only.
6. When Preview navigates through its native file tree or a line reference,
   follow the content address only if the tab ID equals the recorded
   `previewTab`. If that Preview is closed, clear the tracked ID; do not fall
   back to the last `text` tab in the Session. The next Studio open creates a
   new Preview.
7. If the recorded Source tab disappears, discard the in-memory layout and
   its ownership record. A subsequent open creates a fresh pair instead of
   taking over another tab.

The normal DSH shell remains visible by default. The right Sidebar is narrower
than the full viewport, so its two panes may be compact. Fullscreen is an
optional work mode: the user clicks **Expand Studio** in Source, which focuses
the editor and calls the native fullscreen API. Opening a Skill never toggles
fullscreen and no timing delay is used to force a presentation change. On a
narrow viewport, DSH may independently apply its own responsive fullscreen
policy; Studio does not invoke that transition.

## Source read lifecycle

The Source state is keyed by Session ID, resource address, navigation revision
and reload token. When any part changes:

- the render immediately treats the old state as stale;
- a layout-phase update clears the old CodeMirror document before paint;
- the new read starts with an AbortSignal and a monotonically increasing
  request generation;
- only the latest non-aborted generation may publish success or failure.

This prevents a late response for file A from appearing under file B's path,
including when the Remote implementation does not stop promptly after abort.
A failed read leaves the editor empty and shows the error for the current path.

## Fixed-version findings and limitations

- The pinned version ships `ui-sidebar-documentpreview`. It is a native
  right-Sidebar tab type, not an embeddable React component.
- External bundles cannot import Harness Client packages as modules; Studio
  interacts through public slots and services.
- The official Document Preview's `MarkdownBody` does not provide an
  `openFile` delegate to this bundle. Relative Markdown links are therefore
  not clickable from this Preview composition. The broader DSH Markdown
  renderer has a separate `MarkdownDelegateProvider` / `openFile` facility;
  do not describe the limitation as a platform-wide lack of local-link support.
- `ctx.sidebarRight.openResource` can throw until the right-Sidebar seat has
  minted the on-screen Session store. Studio retries briefly after selecting
  the Conversation rather than reading or rebuilding private layout state.
- Splitting creates a native pane. If the host seeds that pane with a guide,
  Studio replaces only that newly seeded guide tab with its own Preview.

## Verification

Run from the repository root:

```sh
pnpm typecheck
pnpm test
pnpm build
node packages/skill-studio/scripts/check-client.mjs
```

The remediation adds unit coverage for:

- protecting an unrelated user text tab when creating Preview;
- following only the recorded Studio Preview when another text tab is newer;
- refusing to fall back to an ordinary text tab after Studio Preview closes;
- Source request identity across Sessions, addresses, navigation and reloads;
- invalidating older request generations;
- restoring exact Source/Preview occurrence IDs after a page reload, while
  ignoring a newer ordinary user text tab.

The previous screenshots were captured before this remediation and must not be
used as proof of the new default fullscreen behavior, single-navigator layout,
or tab-ownership regression tests. Fresh native browser evidence is pending the
updated CI/browser run.

## Out of scope

Read-only Source: no save, undo, external-change conflict resolution, model
generation, schema import, Python LSP, Runtime execution or Procedure
promotion. Relative file-link activation inside the pinned Document Preview
remains blocked until the public Preview composition exposes a suitable
navigation delegate.
