# TypeScript Architecture Refactor Checklist — SKILL Studio for VS Code

**Status:** DRAFT · **Date:** 2026-12-09 · **Evidence base:** worktree
`fix/reaper-race-safe-issue-25` @ `d98bdc1` (JS extension v0.4.0, PR #26 tip).
**Prep for the architecture-adjustment refactor — not an implemented change.** No source file was
edited, nothing staged/committed, no build or test was run (the JS implementation is still converging
into `main`). Paths below are relative to the repository `vscode-extension/` directory.
Preparation only: the refactor itself starts after the JavaScript stack is merged.

---

## 1. Current state

### 1.1 Entry points and host split

| File | Lines | Role |
|---|---|---|
| `vscode-extension/package.json` | — | `main: ./dist/node/extension.js` (:32), `browser: ./dist/web/extension.js` (:33), `engines.vscode: ^1.91.0` (:7-8), scripts (:270-284) |
| `vscode-extension/extension.js` | 29 | Node entry; `require("./core.js")`; injects `createChatView` that lazily requires `./chat/host.js` + `./chat/view.js` (:17-28) |
| `vscode-extension/web.js` | 19 | Web entry; `activateCore(context)` with no chat factory (:17) — no Node module reachable |
| `vscode-extension/core.js` | 594 | Shared activation (welcome view, commands, diagnostics, theme commands); no Node builtins; `ENTRY_KIND` from esbuild `define` (:36-38), `activateCore` (:298), `registerChatCommands` (:444), Web fallback (:264) |

The only thing keeping the hosts apart today is build/packaging discipline: esbuild
`platform`/entry split (`scripts/build.mjs:12-15,19-31`), the lazy factory in `extension.js`, and
bundle assertions in `scripts/check-manifest.mjs:284-316` (Node builtins forbidden in the Web bundle).
`diagnostics.js` uses Web Crypto so shared code stays Web-safe (`diagnostics.js:94-115`).

### 1.2 JS module inventory (CJS `.js`, except noted)

| Module | Lines | Host | Responsibility |
|---|---|---|---|
| `core.js` + `diagnostics.js` | 594+165 | shared | activation, views, lifecycle phases, CSPRNG nonce |
| `chat/host.js` | 667 | Node | loopback HTTP/WS adapter, launch-URL auth, header rewrite, access policy (:343) |
| `chat/launcher.js` | 553 | Node | launcher discovery/spawn/parse, `DshHostProcess` (:72, :192, :240, :313) |
| `chat/instances.js` | 1409 | Node/pure | identity probes, verified stop, schema v1/v2, registry, adoption policy (:194, :266, :315, :514, :695, :1158) |
| `chat/instance-claim.js` | 429 | Node | Windows named-mutex claim via helper; non-Windows lease fallback (:81, :156, :274) |
| `chat/shell.js` | 749 | pure | Webview shell HTML, CSP, message protocol (:41-59, :100) |
| `chat/view.js` | 2252 | Node | Webview controller, instance lifecycle, adapter, theme sync, commands (:1478 `stopRecord`, :2208 `spawnReaper`) |
| `theme/commands.js` | 96 | shared | user-initiated theme/icon application (:38, :61) |
| `theme/sync.js` | 534 | pure | VS Code appearance → DSH theme payload (:434), color probe (:492) |
| `dsh-companion/contract.cjs` | 884 | pure, no imports | canonical theme contract: `CONTRACT_VERSION 2.0` (:51), `PAYLOAD_SCHEMA 1.0` (:54), palette (:79), rules (:334), allow-list (:345), `resolveOverrides` (:742), `standaloneOverrides` (:807) |
| `dsh-companion/client.template.js` | 706 | DSH page | companion client body; inlining marker (:35), nonce global (:62) |
| `dsh-companion/index.js` | 71 | DSH host | ESM Cordis row, nonce relay via `webserver/index-inject` (:27, :43) |
| generated: `dsh-companion/client.js` + `theme/dsh-theme-contract.cjs` | 1601+884 | generated | tracked artifacts of `build-theme.mjs`; client loaded by DSH loader, contract copy consumed at `theme/sync.js:42` |
| `resources/claim-instance.ps1` + `reap-instance.ps1` | 78+451 | Windows | mutex helper (:23-28, :57-62); detached reaper (:60-71, :208-227, :268-451) |

Module system: no `"type"` in `vscode-extension/package.json` → `.js` is CJS; `scripts/*.mjs` are ESM;
`dsh-companion/package.json` declares `"type": "module"`; the shipped `client.js` is a generated
CJS-in-factory payload, not Node code; bundles are CJS.

### 1.3 Build, test, CI

- **Build:** `scripts/build.mjs` (esbuild, two entries, `format: "cjs"`, `external: ["vscode"]`,
  `define __SKILL_STUDIO_ENTRY_KIND__`); `scripts/build-tests.mjs` (Web test bundle);
  `scripts/build-theme.mjs` (generates `client.js` + `theme/dsh-theme-contract.cjs`, `--check` parity).
- **Static gate:** `scripts/check-manifest.mjs` (565 lines) — manifest/entries, bundle markers
  (:233-316), generator parity (:459-494), reaper/claim markers (:505-543), `.vscodeignore` (:545-557);
  `npm run check` = theme `--check` + manifest.
- **Tests:** `test/unit/all.cjs:16` runs `run.cjs`, `claim.cjs`, `appearance.cjs`, `tool-evidence.cjs`;
  `test/windows/{instance-lifecycle,reaper-race}.cjs` use real Windows process trees; `test/suite/`
  (Web host via `@vscode/test-web`), `test/desktop/` (Electron), `test/gui/` (manual Windows CDP
  acceptance; `acceptance.cjs:49-56`, `cdp.cjs:24`, evidence rule `tool-evidence.cjs:48`).
- **CI:** `.github/workflows/vscode-extension-poc.yml` — `windows-process` (:39) + `verify` (:57);
  `build && check` (:72-73), `test:unit` (:75), `test:web` (:79), `test:desktop` (:83),
  `package:vsix` (:85), VSIX content assertions (:86-116). **No typecheck and no lint step exist.**
- `dist/` and `package-lock.json` are untracked; `vscode-extension` is **not** a pnpm workspace member.

### 1.4 Dependency and VS Code API constraints

devDependencies are only `@vscode/test-electron 2.5.2`, `@vscode/test-web 0.0.81`, `@vscode/vsce ^3.6.0`,
`esbuild ^0.25.0`, `mocha ^11.0.0` (`vscode-extension/package.json:288-294`). **`typescript` and
`@types/vscode` are absent** (also absent from lockfile/node_modules). CI uses Node 22; root
`tsconfig.base.json` (`strict`, ES2022, Bundler resolution, `verbatimModuleSyntax`) is used only by
`packages/skill-studio/tsconfig.json`.

VS Code surface used: `ExtensionContext`, webview view providers + `retainContextWhenHidden`, CSP/nonce,
**`SecretStorage` only** (`chat/view.js:905,914,923`), `workspace.getConfiguration`, commands,
`env.uiKind`, output channel. No `workspace.fs`, `Task`/terminal or FS provider usage.
`@types/vscode` must be pinned `<= engines.vscode` (1.91.x); comments cite API verification against
VS Code 1.149 (`core.js:420-437`), so raising `engines.vscode` is a product decision.

### 1.5 In-repo TS precedent (out of scope, reusable)

`packages/skill-studio` is an ESM TypeScript DSH plugin with `tsc -p tsconfig.json --noEmit` and tests
via `node --test --experimental-strip-types tests/*.test.ts` — proof that no-emit typecheck and
strip-types test loading work on Node 22. It is the *DSH client bundle*, not this extension.
`docs/poc/vscode-ide-bridge.md:451-507` is an old TS-shaped IDE-bridge sketch for a controller that does
not exist in this tree; do not treat it as current truth.

---

## 2. Extension Host type system

**Current.** `core.js`, `chat/view.js`, `diagnostics.js` are plain JS with sparse JSDoc (11 `@param` in
core.js, 19 in view.js, none in diagnostics). Activation returns an untyped API object
(`core.js:408-417`) exercised by `test/desktop/suite/extension.desktop.test.js:36-37`; chat is injected
as `Function` (`core.js:296`); diagnostics state is mutated via `Object.assign` (`diagnostics.js:61-64`).
**Target.** `HostKind = "desktop-node" | "desktop-web-worker" | "web-worker"`; `DiagnosticsState` /
`DiagnosticsSnapshot` with the `Phase` union (`diagnostics.js:1-9`); `Log = (event, data?) => snapshot`;
`ChatView` interface (`resolveWebviewView`, `dispose`, `adoptOnActivation`, command methods) and
`ChatViewFactory` replacing `createChatView?: Function`; `SkillStudioApi` as activation return type.
**Depends on / risk.** §10, §3, §8 / Medium (mechanical, but the activation API shape is asserted by the
Desktop suite). **Steps:** type `diagnostics.js` first (pure), then `core.js` + API, then the entries;
keep `module.exports` shape unchanged until tests are migrated.

## 3. Node/Web Host boundary

**Current.** Enforced post-hoc by bundle contents only (§1.1); any shared file may import `node:*` and
only fail later in the Web worker. Node-only modules are reachable solely via the Node entry's lazy
factory; Web has no typed "no chat" abstraction (`chat === null`, `core.js:324-327,393-398`).
**Target.** Make the boundary a compile-time invariant: two no-emit configs over the same sources —
`tsconfig.node.json` (proposed; `types: ["node"]`) and `tsconfig.web.json` (proposed; `types: []`,
ES2022+DOM), with Node-only modules excluded from the Web config (source split `shared/`/`node/`/`web/`
is proposed; existing filenames may stay if `include`/`exclude` encodes the partition). Add
`typecheck:web` as the compile-time twin of `WEB_FORBIDDEN`, and an explicit `UnavailableChatController`
instead of `null`.
**Depends on / risk.** §2, §9 / **High** — the original user-visible failure was a wrong entry/spinner
(`check-manifest.mjs:26-38`); typing must not replace the esbuild checks. **Steps:** both configs over
today's JS with `allowJs`; classify each module; wire `typecheck:web`; keep `WEB_FORBIDDEN`/`ENTRY_MARKERS`;
only then move modules, updating `check-manifest.mjs` + `.vscodeignore` in the same commit.

## 4. DSH Companion

**Current.** `contract.cjs` is the single theme source (Issue #19 rule). `scripts/build-theme.mjs`
inlines it at `client.template.js:35` into the generated tracked `client.js` and copies it to
`theme/dsh-theme-contract.cjs` (:73-83); `--check` and `check-manifest.mjs:459-494` enforce byte parity
and token-count floors. `index.js` is an ESM Cordis row; the nonce global name is duplicated between
`index.js:27` and `client.template.js:62`, and message types between `theme/sync.js:52-63`,
`chat/shell.js:41-59` and `client.template.js:44-50`.
**Target.** Type `ThemeKind`, `TokenPair { light, dark }`, `TokenRule`, `ExtraTokens`, `ThemePayload`
(JSDoc at `theme/sync.js:403-478` becomes authoritative), `ResolvedOverrides`,
`CompanionConfig { nonce?: string }`. Keep the contract import-free (still inlinable as text) and
`client.js` a generated
CJS-in-factory payload (not ESM). Type `index.js` against a narrow local Cordis `ctx` interface — no
`@deepseek-ai/*` type dependency (DSH 0.2.2-rc.5 pinned). Parity must become "generated from typed
source", not "byte-equal to a hand-kept twin".
**Depends on / risk.** §8, §9 / **High** for the generation chain, Medium for typing. **Steps:** type
`contract.cjs` via `// @ts-check` first (zero generation churn); if converted to `.ts`, redefine
`build-theme.mjs` to emit the `.cjs` artifacts and compare fresh output; keep
`companionManifest.version === manifest.version` (`check-manifest.mjs:451-457`) and standalone defaults.

## 5. Instance Lifecycle

**Current.** Registry = one JSON file per instance in `globalStorage/dsh-instances/<id>/`
(`InstanceRegistry` `chat/instances.js:1158-1253`); states `running|dormant|cleanup-pending|stopped|stale`
(:106-127); policy `canAdopt` (:1276), `chooseRestorable` (:1310), `janitorDecision` (:1355).
Orchestration in `chat/view.js`: `cleanupStoppedInstances` (:1194), `adoptOnActivation` (:1236),
`restoreOwnedHost` (:1264), `stopRecord` (:1478), `dispose` (:2138), `spawnReaper` (:2208). Contract:
`docs/design/04-dsh-instance-lifecycle.md` §D8-D10 (:126-205), code map (:211-224).
**Target.** `InstanceState` union; `InstanceRecordV1 | InstanceRecordV2` discriminated on `schema: 1|2`;
`StopResult` (`action: kill|cleanup|leave`, `status: verified|gone|mismatch|unknown`, `killed`,
`cleaned`, `killExitCode`); opaque `ClaimHandle`; `StopCallbacks`/`VerifyOptions` replacing ad-hoc
callback bags (`instances.js:670-683`, :1004-1010). Test-asserted status/reason strings must not change.
**Depends on / risk.** §6, §7, §8, §9 / **High** (a typing slip can authorize a wrong kill or drop
recoverable state; Issue #29 fixes live here). **Steps:** write unions and exhaustive `switch` around
existing code with no behavior edits; type the policy functions; keep §11 fixes as later commits; run
the Windows suites as the oracle.

## 6. Process Identity

**Current.** `probeWindowsProcess` (:194), `probeWindowsListener` (:266), `inspectAuthority` (:315),
`missingServiceIdentity` (:358), `serviceRecordFields` (:387), `probeRecordIdentity` (:514),
`decideStop` (:593), `stopVerified` (:695). Identity = service PID + creation time + executable path +
instance-specific command line + instance directory (:346-366); service-vs-`cmd.exe`-wrapper rule at
:3-55 and design §D1/D5; CIM + `Get-NetTCPConnection` with forced UTF-8 stdout (:149); `PROBE_FAILED`
(:137) is deliberately distinct from `null`/missing.
**Target.** `ProcessProbe`/`ListenerProbe` interfaces (tests already inject `execFile`/`platform`);
`ProcessFacts { pid, creationTime, executablePath, commandLine }`; `ListenerFacts`;
`AuthorityInspection = match | foreign | none | unknown`; `ProbeOutcome = ProcessFacts | null | ProbeFailure`;
`ProcessIdentityResult` union `verified|gone|mismatch|unknown` with a reason string-literal
union preserving today's values (`no-recorded-creation-time`, `creation-time-mismatch`,
`executable-mismatch`, `command-line-mismatch`, `probe-error`, …).
**Depends on / risk.** §5, §8 / **High** (false `gone` deletes record/token; false `verified` is worse).
**Steps:** introduce unions as type-only aliases; replace stringly-typed `{status, reason, process}`
without changing values; freeze reason strings as a union; keep injectable probes so POSIX CI still
covers Windows logic (`test/unit/appearance.cjs`).

## 7. Mutex / Reaper

**Current.** Claim = Windows named mutex `Local\skill-studio-instance-claim-<instanceId>`
(`chat/instance-claim.js:81`); Node spawns `claim-instance.ps1` per acquisition (:98, :129, :156) with
the exact stdout protocol `ACQUIRED` / `ACQUIRED-ABANDONED` / `TIMEOUT`, anything else fail-closed
(`claim-instance.ps1:35-69`, `instance-claim.js:107-202`); nested borrows are reference-counted;
non-Windows uses a bounded lease (:274-367). The detached reaper takes the same mutex
(`reap-instance.ps1:208-227`), re-reads after the claim (:242-255), re-verifies full identity (:268-394),
kills only then (:403-410), and re-probes before tombstoning (:412-441) — `taskkill` exit 0 is not proof.
**Target.** `Claim` union (`windows-mutex | lease | unavailable`); typed exact-line helper protocol;
`ClaimOptions`/`ClaimRelease`. Keep the PowerShell files as resources (porting them to TS is **not** in
scope). Make the reaper's field contract a generated/checked artifact (JSON Schema or exported constant
list from the TS `InstanceRecord`), asserted in `check-manifest.mjs:505-543` (today marker strings only).
**Depends on / risk.** §6, §8, §9 / **High** (must not change mutex name, stdout tokens, or reaper
ordering). **Steps:** type `instance-claim.js` without touching spawn logic; assert every call handles
`unavailable`; generate the record-field contract; leave §11 behavior fixes to a follow-up.

## 8. Shared Contracts

**Current.** No contract files or runtime validators; contracts live as JSDoc + docs + tests:
instance record v1/v2 (v2 required fields at `instances.js:346-366`; full record built at
`chat/view.js:1093-1123`: `service`, `launcherPid/…/launcherCommandLine`, `launcher`,
`commandFingerprint`, `args`, `dshHome`, `profile`, `fromDefaultProfile`, `patchPaths`, `nonce`,
`authority`, `port`, `startedAt`, `heartbeatAt`, `state`, `owner`, `ownerMarker`,
`windowId`, `windowProcessId`, `workspaceKey`, `workspaceFolders`, versions; `adapterPort` is persisted
later on connect, `chat/view.js:1881`; real sample
`docs/evidence/vscode-lifecycle/instance-record-after-lifecycle.json`; rule at design §D7 :118-124);
theme contract/payload 1.0 (`contract.cjs`, `theme/sync.js:403-478`, framing at `theme/sync.js:52-63`
and `chat/shell.js:41-59`); tool-evidence rule shared by unit + GUI (`test/gui/tool-evidence.cjs:25-75`);
launcher/companion formats (`dsh-companion/cordis.patch.yml:15-17`; companion version pinned equal to
extension version, `check-manifest.mjs:451-457`).
**Target.** A typed `contracts/` module (proposed) with literal schema tags and hand-rolled guards only
at process/frame boundaries (registry reads, companion payloads, webview messages); one generated JSON
Schema for the instance record for docs/tests and reaper field assertions. No validation framework and
no second theme source.
**Depends on / risk.** §3, §4, §5, §6 / Medium-High (contracts are duplicated across JS, PowerShell and
tests; only some are marker-checked). **Steps:** write interfaces from the anchors; add guards only at
boundaries; generate + wire the JSON Schema; add the nonce/global/message-type cross-file assertions.

## 9. Test and build system

**Current.** Tests import JS sources directly (`test/unit/run.cjs:18-19`, `appearance.cjs:19-23`,
`claim.cjs:21`); Windows suites spawn real trees; Web/Desktop host tests need built `dist/`; GUI
acceptance is manual Windows-only. `check-manifest` is source/bundle-text based; `build-theme --check`
is byte-equality. CI has no typecheck/lint.
**Target.** Add `typecheck` (both host configs) to `npm run check`/CI — the only new gate; no new test
suite. Decide the TS test-loading path (§13 Q1) and convert tests last or never. Keep generated-artifact
gates; if modules move, update in one commit: `check-manifest.mjs:233-275` markers, `:440-448`
diagnostics path, `:505-557` reaper/claim/`.vscodeignore`, and `vscode-extension/.vscodeignore:11-16`.
**Depends on / risk.** all / Medium-High (tests are the only behavioral oracle for lifecycle work).
**Steps:** typecheck non-blocking then blocking; keep `dist/web/test` paths stable; extend existing
suites only.

## 10. VS Code Extension API type constraints

**Current.** No `@types/vscode`/`typescript`; `engines.vscode: ^1.91.0` (`package.json:7-8`); both
`main`/`browser` mandatory with `extensionKind` deliberately absent (`check-manifest.mjs:26-38`);
`activationEvents` enumerate every command/view; `capabilities.untrustedWorkspaces/virtualWorkspaces = true`;
`SecretStorage` is the only secret API; no proposed APIs used.
**Target.** Pin `@types/vscode@~1.91.x` (**must not exceed `engines.vscode`**), add `typescript` to the
extension devDependencies, typecheck exactly the used surface, and type both entries as
`activate(context): SkillStudioApi | Promise<SkillStudioApi>`. Keep manifest/activation events
untouched; any API needing >1.91 is an explicit `engines.vscode` bump decision (user impact).
**Depends on / risk.** §2, §3 / Medium (a types pin newer than the runtime floor compiles but crashes on
older VS Code). **Steps:** add pinned deps; audit every `import("vscode")` JSDoc site; add a type-level
host-kind check; keep the manifest as the runtime truth.

---

## 11. Deferred from Issue #29 — DEFERRED / NOT FIXED

These are carried into the refactor backlog. **None is fixed in this tree; do not claim otherwise** in
PRs, docs or evidence. They land after the type-only phases (§12) so behavior changes are reviewed
against a typed baseline.

### 11.1 MAJOR — Reaper must not tombstone a schema-v2 record while its authority listener still serves

**Anchors.** `resources/reap-instance.ps1:323-342`: schema-v2 + missing recorded PID → immediate
`state=stopped` (`process-gone`) without consulting the authority; `:345-357`: recycled PID
(`creation-time-mismatch` → `pid-reused`) does the same. `Test-AuthorityListening` (`:138-147`) returns
only `listening|none|unknown` for the port and never checks which instance directory owns the listener;
it is used only in the legacy branch (`:330-341`).
**Intended direction.** Before any tombstone on missing/recycled PID, classify the recorded authority
listener with the same instance-directory predicate Node uses (`commandLineMentionsPath`,
`instances.js:240`, applied at :573): owned-by-same-`instanceDirectory` → do **not** tombstone (keep the
record recoverable; optionally re-resolve identity and stop only under full verified identity); foreign
listener → never touch that process, retire the record only with Node's proof; `none` → tombstone
allowed; UNKNOWN → `cleanup-pending`, keep record **and** token. New PS helper returns
`owned|foreign|none|unknown`, mirroring `inspectAuthority` (`instances.js:315-333`).
**Status: DEFERRED / NOT FIXED.** Extend `test/windows/reaper-race.cjs` (listener-still-serving and
foreign-listener scenarios; keep claim/barrier determinism).

### 11.2 P2 — `stopRecord()` must not delete the launch token on an unproven missing record

**Anchors.** `chat/view.js:1510-1516`: when `this.registry.get(instanceId)` is `null` under the claim it
calls `forgetLaunchUrl(instanceId)` and returns `record-gone`. `InstanceRegistry.get`
(`instances.js:1211-1218`) collapses three cases into `null`: file absent, corrupt JSON, and
`instanceId` mismatch.
**Intended direction.** Return a discriminated read (`ok | absent | corrupt | id-mismatch`) and decide on
the caller snapshot plus positive proof (GONE, or MISMATCH with creation-time mismatch at the recorded
authority). Without proof return UNVERIFIED and **keep** the token; "no record now" is not "service gone".
**Status: DEFERRED / NOT FIXED.** Extend `test/unit/appearance.cjs` (injected fs/probe cases) or
`run.cjs` if a view seam is added; keep stop-result strings stable.

### 11.3 P2 — `cleanupStoppedRecord()` must authorize cleanup only for GONE or creation-time MISMATCH

**Anchors.** `chat/instances.js:924-950` authorizes cleanup for `GONE || MISMATCH` (:934) — any
mismatch, including executable/command-line/unknown mismatch. Sibling `resolveStopTarget` already uses
the narrower rule at `:891-896` (`GONE || (MISMATCH && reason === "creation-time-mismatch")`).
**Intended direction.** Extract one shared `provenGone(identity)` predicate used by both: GONE, or
MISMATCH with reason exactly `creation-time-mismatch`; executable/command-line/incomplete/unknown
mismatch keeps the tombstone material and returns UNKNOWN.
**Status: DEFERRED / NOT FIXED.** Reuse the existing cleanup/stop cases in `test/unit/appearance.cjs`
and the Windows suites; no new suite.

---

## 12. Recommended execution order and verification gates

Cross-cutting rule: `npm run build && npm run check` stays green in **every** phase (generated-artifact
and bundle-boundary gate), and `dist/node`/`dist/web` behavior must not change.

| Phase | Work | Exit gate |
|---|---|---|
| **P0 Guardrails** | Add `typescript` + pinned `@types/vscode` and two no-emit tsconfigs over today's JS (`allowJs`, `checkJs:false`); add `typecheck` script + CI step. No source edits. | `npm run typecheck` green on current JS; `npm run build && npm run check`; `npm run test:unit`; existing Web/Desktop jobs unchanged |
| **P1 Shared leaf types** | Type/convert `diagnostics.js`, `theme/sync.js`, `chat/shell.js`, `dsh-companion/contract.cjs` (`@ts-check` first). | `test:unit` (all four suites); `npm run check` (theme parity + manifest); `typecheck` |
| **P2 Lifecycle policy types** | Type `chat/instances.js` unions/results + exhaustive switches; no behavior change. | `test:unit`; `test:windows` (claim, lifecycle, reaper-race); `typecheck` |
| **P3 Node runtime types** | Type `chat/host.js`, `launcher.js`, `instance-claim.js`, `view.js`. | `test:unit` + `test:windows` + `test:web` + `test:desktop` + VSIX content assertions |
| **P4 Entry/core + boundary** | Type `core.js`/entries; split Node/Web tsconfigs so `typecheck:web` cannot see Node types; typed unavailable-chat fallback. | all previous + `WEB_FORBIDDEN` + `test:web` on Chromium + `package:vsix` content check |
| **P5 Contracts + Issue #29** | Typed contracts/guards + generated record schema; then §11.1-§11.3 as reviewed behavior fixes. | `test:unit` + `test:windows` (new reaper/listener + cleanup cases) + updated `docs/evidence/`; reaper logs preserved |
| **P6 Cleanup** | Remove duplicated JSDoc types, collapse ad-hoc guards, update design docs/README/evidence refs. | full CI matrix green; no stale generated artifacts; `.vscodeignore`/VSIX assertions still correct |

No new test suites: extend `test/unit/*.cjs`, `test/windows/*.cjs`, `test/suite/`, `test/desktop/` and
`check-manifest.mjs`. GUI acceptance stays the manual Windows evidence harness unless the owner decides
otherwise.

---

## 13. Open questions / owner decisions needed

1. **Module system & test loading.** Keep sources CJS-flavoured (`.ts` with `module: CommonJS`, tests
   unchanged) or move to ESM `.ts`? If ESM: tests via Node 22 `--experimental-strip-types` (in-repo
   precedent), via esbuild-compiled output (`build-tests.mjs` pattern), or a dev-only runner dependency?
   This gates P1.
2. **TS config/lint scope.** Extend `tsconfig.base.json` (`Bundler`, `verbatimModuleSyntax`) or add an
   extension-local pragmatic config? Is lint (absent today) in scope, or is `tsc` the only static gate?
3. **`@types/vscode` vs `engines.vscode`.** Pin `~1.91.x` (no API risk) or raise `engines.vscode`
   (product decision affecting existing users)? Comments cite verification on VS Code 1.149.
4. **Scope.** Confirm `packages/skill-studio` (already ESM TS) stays out of scope; only
   `vscode-extension/**` converts in this round.
5. **Theme contract after TS.** Keep `contract.cjs` canonical with `@ts-check` (minimal churn) or
   convert to `contract.ts` and generate the shipped `.cjs` artifacts? Issue #19's one-source rule must
   survive either way.
6. **Validation depth.** Hand-rolled guards (no dependency) vs JSON Schema runtime validation vs a
   schema library. Recommendation: hand-rolled guards + one generated JSON Schema; no new runtime dep.
7. **§11.1 semantics when the listener is owned by the same instance directory.** Repair the identity
   from the listener and perform a verified stop, or leave the record `dormant`/recoverable for adoption
   and tombstone only on `none`? Needs an owner ruling before implementation.
8. **Typecheck platform coverage.** Windows-only code is tested on Linux via injected probes; should
   typecheck be platform-neutral (one config) or mirror the shipped configs?
9. **File renames.** Are `shared/`/`node/`/`web/` moves acceptable (forces updates in `.vscodeignore`,
   `check-manifest.mjs`, VSIX assertions, test requires), or should filenames stay stable for review?
10. **GUI acceptance.** Keep `test/gui/acceptance.cjs` manual/Windows-only, or invest in a CI-runnable
    acceptance job (needs real VS Code/DSH + CDP)?
