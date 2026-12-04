# SKILL Studio · Browser Acceptance Evidence

> 历史验收记录：此页截图及 SHA 对应 PR #8 的旧 `dist/` 构建。正式 Bundle 现已迁至 `lib/`，这些证据不代表本次 Pages 清理后的验证结果。

This directory is the running-client evidence for the first TypeScript SKILL
Studio client. It was produced against an **isolated native DSH Web profile**,
not the developer Desktop profile, and no model credentials were configured or
used.

## Environment

| Fact | Value |
|---|---|
| DSH | `0.2.2-rc.5` (upstream `9c2670d3bce5275e0d1610272958121af87787bb`) |
| Profile | isolated `DSH_HOME` under `artifacts/review-home`, profile `web` |
| Bundle | `@odango-chan/dsh-skill-studio@0.1.0`, linked from `packages/skill-studio` |
| Client artifact | `dist/client.js`, SHA-256 `2BFC2EB11BF58D74F2102D8F163E32357823E1459C5AF0F1AA3333FB6D0835BA` |
| Host artifact | `dist/host.js`, SHA-256 `AE6EA01238B5FF3A7AADF95610F262CBD3484C71D0721D540BD14FDA77AC5757` |
| Browser | Playwright 1.56.1, Chromium 141 |
| Viewports | 1280×800 and 900×640 |
| Product commit | `c10e2a7b6ce22adce2841fb1ba03d2b3b23aa236` |
| Design base | `ee656bc5d0bf280e797f8a9f44b21a1a8470a404` (design PR #7 branch) |

## Commands

```sh
pnpm typecheck                          # 0 errors
pnpm test                               # 16 tests, 16 pass
pnpm build                              # dist/host.js + dist/client.js

# isolated profile installation
DSH_HOME=<repo>/artifacts/review-home dsh plugin --profile web add <repo>/packages/skill-studio
DSH_HOME=<repo>/artifacts/review-home dsh web --patch <keyless onboarding patch> --no-open --port 4175

node tools/browser/acceptance.mjs <printed URL> docs/evidence
node tools/browser/race.mjs <printed URL> docs/evidence
node tools/browser/race-session.mjs <printed URL> docs/evidence
node tools/browser/lifecycle.mjs <printed URL> packages/skill-studio <web log> docs/evidence
node tools/browser/visual.mjs <printed URL> docs/evidence
```

The keyless onboarding patch only sets
`ui-settings-models.config.credentialOnboarding: false`; it does not change
Studio or the Workspace Files service.

Clean-checkout check (detached worktree at `c10e2a7`):

```text
pnpm install --frozen-lockfile   exit 0
typecheck                         exit 0
test                              16 passed
build                             dist/client.js + dist/host.js
check-client                      envelope OK, id=@odango-chan/dsh-skill-studio
client.js SHA-256                 2BFC…D0835BA (identical to the installed build)
```

## Results

| # | Screenshot | What is proven |
|---|---|---|
| 01 | `01-studio-empty-light.png` | Left-nav entry opens Studio; Workspace root and empty state are correct |
| 02 | `02-echo-source-preview-light.png` | `ca-author-echo/SKILL.md`: exact Source and rendered Preview from one read |
| 03 | `03-reference-profile.png` | Relative `references/profile.md` link opens in both columns |
| 04 | `04-back-to-skill.png` | Back returns to `SKILL.md` |
| 05 | `05-missing-reference.png` | Missing target keeps the current document and explains the relative path + Host code |
| 06 | `06-outside-reference.png` | Link escaping the Workspace root is refused before any read; message is textual |
| 07 | `07-transfer-manifest.png` | Native tree opens `ca-author-transfer/manifest.json`; JSON preview matches Source |
| 08 | `08-studio-dark.png` | Dark theme; tokens drive all panel colors |
| 09 | `09-studio-narrow-dark.png` | 900×640: host sidebar collapses to the rail, two content columns scroll independently |
| 10 | `10-non-text-file.png` | Non-UTF-8 image file shows the non-text state with the file path |
| 11 | `11-session-switch-reset.png` | New Session resets Studio to idle; no previous file/read leaks |
| 12 | `12-race-last-selection-wins.png` | Read A delayed 4 s via HTTP interception; selecting B keeps B after A's late answer |
| 13 | `13-lifecycle-installed.png` | Bundle row before uninstall |
| 14 | `14-lifecycle-uninstalled.png` | Uninstall removes the nav entry |
| 15 | `15-lifecycle-reinstalled.png` | Reinstall restores exactly one entry and reopens `ca-author-echo/SKILL.md` |
| 16 | `16-native-plugins-light.png` | Native Plugins panel in light theme for density/divider comparison |
| 17 | `17-native-plugins-dark.png` | Native Plugins panel in dark theme |
| 18 | `18-studio-focus-and-divider-light.png` | Keyboard focus on the divider; ArrowLeft resizes the columns |
| 19 | `19-studio-link-focus-light.png` | Keyboard focus ring on a Markdown link |
| 20 | `20-session-switch-late-read.png` | Session A read delayed 4 s; switching to Session B keeps B idle after A's late answer |

Host lifecycle lines in the isolated web log:

```text
[skill-studio] Host loaded
[skill-studio] Host disposed
[skill-studio] Host loaded
```

The last `loaded` is the reinstall.

Lifecycle checks: after uninstall the nav entry detaches, no `.dss-root`
remains, and the Host logs `disposed`; after reinstall the nav entry returns
once, the Host logs `loaded`, and the same `ca-author-echo/SKILL.md` browse
path opens again.

## Not run / not proven

- **Workspace root switch** — only a Session switch was exercised in the
  browser. The same React key, request token, and abort path covers a root
  change, but a separate walkthrough that changes the root of the active
  Session was not constructed. Marked `NOT_RUN`.
- **16 px / 24 px logo rendering** — the navigation icon is rendered at the
  host's 20 px size and inspected there; 16/24 px variants were not captured.
  Marked `NOT_RUN`.
- **Native sidebar Files-page → Studio selection** — the fixed version exposes
  no cross-slot file event; Studio deliberately uses the native tree Factory in
  its own popover plus plugin-local selection, as the brief allows.
