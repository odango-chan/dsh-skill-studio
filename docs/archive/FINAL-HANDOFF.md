# SKILL Studio legacy repository — final handoff

> Snapshot: 2026-12-10. This document is the final migration index for the legacy source repository. The repository is archive-ready; GitHub's Archive setting is still a separate final administrative action.

## Destination

- New development repository: https://github.com/odango-chan/skill-studio-next
- The new repository starts from a clean TypeScript Foundation. Do not copy the old JavaScript implementation wholesale or add a compatibility layer.

## Architecture accepted into main

- PR #24 merged as 2cd4b586375f167bf1f4880d1d32795f61f7db7b (documentation-only A-line architecture).
- A line: odango-chan.skill-package-explorer (read-only base Extension), odango-chan.skill-python (functional Extension depending on Package Explorer), and odango-chan.skill-studio-pack (install-only Pack).
- Project-scoped read-only API v1; Dependency declaration / Lock / Snapshot / Digest contract restored from historical implementation evidence.
- Schema import preserves raw OpenAPI / JSON Schema content and local references; Schema-to-Python generation is DEFERRED.
- Package Explorer and Skill Python do not generate Procedure. Procedure authoring belongs to the user or the B-line DSH CA Mode workflow.
- Demo Gates 1–4 are NOT_RUN. Design merge is not implementation acceptance.

## B-line implementation retained as historical reference

- VS Code DSH Chat / lifecycle / native Markdown Preview 0.4.0 merged to main by PR #18 at f0eb145dd36540a04843decc09b924ca0d200471.
- Windows GUI and CI evidence remain under docs/evidence/vscode/, docs/evidence/vscode-lifecycle/, docs/evidence/vscode/ui-round/, and docs/evidence/theme/.
- 0.4.0 was not formally released. Remaining follow-ups: Issue #16 (window-close / uninstall cleanup), #29 (reaper service identity), #30 (shared theme / typography / radius / Markdown table sizing), #31 (DSH Workspace follows active VS Code Workspace).

## PR / design convergence

- PR #24: accepted and merged as the A-line architecture baseline.
- PR #17: host-specific Preview and DSH Chat design is incorporated into F00/F03, product reorganization and the feature tree; its old implementation-status text is corrected against PR #18's merged result.
- PR #22: the old architecture checkpoint is rewritten as a final archive snapshot; it is not a live plan.
- The historical feat/studio-ts-client commit is superseded by the implementation merged through PR #18. Its SHA remains in Git history; it is not a development base.

## New repository implementation sequence

1. Minimal TypeScript Foundation and workspace/test/build conventions.
2. Package Explorer as the first installable vertical slice; complete Gate 1.
3. Add Skill Python and its public API / Dependency integration; complete Gates 2–4 only against their defined evidence.
4. Continue broader TypeScript migration after the first two Extensions work independently.
5. Reintroduce B-line DSH integration deliberately, with host boundaries and lifecycle issues tracked separately.

## Preserved historical issues

- #16 DSH Chat host integration and remaining lifecycle edges.
- #20 overall architecture planning (parent).
- #23 Package Explorer / Skill Python architecture (child; design now merged).
- #29 DSH reaper service identity / PID recovery.
- #30 shared Theme / Typography / radius and Markdown table design.
- #31 DSH Workspace follows active VS Code Workspace.
- #1 / #3 early POC history.

The old Issues and PRs remain intact for audit. Active follow-up work is to be recreated or linked in skill-studio-next before the old repository is archived.

## Repository final convergence state

Verified against GitHub on 2026-12-10:

- Default branch: `main`; use the live `main` ref as the final source of truth. The earlier convergence commit was `629329635c98b414c6b3db811ee1c96401ee3148`; this handoff and README received subsequent documentation-only updates.
- Remote branches: `main`, `docs/architecture-checkpoint-2026-12-09`, `docs/native-preview-dsh-chat-design-20261208`, and `feat/studio-ts-client`. These four refs were aligned after the final documentation update; all are unprotected. There is no divergent branch head. The three non-main branch names remain as redundant refs at the same commit as `main`.
- Open Pull Requests: **0**. PR #33 merged; PR #17 and #22 were closed as superseded.
- Issue #23 (design-only Package Explorer architecture) was closed after PR #24 merged. Issue #25 (original Reaper race-safety scope) was closed after PR #26 merged; its narrower unresolved follow-ups remain in Issue #29.
- Issue #20 remains OPEN as a historical architecture umbrella. Open follow-up issues at snapshot: #3, #16, #19, #20, #29, #30 and #31. Their open state is intentional; do not report them as completed.
- Git tags: **0**. GitHub Releases: **0**.
- GitHub repository Archive setting was **not yet enabled** at the time of this verification. Do not describe the repository as archived until GitHub confirms `archived=true`.

