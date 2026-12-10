# SKILL Studio — final architecture checkpoint

> Snapshot date: 2026-12-10  
> Status: FINAL ARCHIVE SNAPSHOT · not a live implementation plan  
> Destination for all new development: [odango-chan/skill-studio-next](https://github.com/odango-chan/skill-studio-next)

## 1. Product lines

SKILL Studio is a family of tools with two distinct runtime boundaries.

| Product line | Components | Runtime boundary | Final status in this repository |
|---|---|---|---|
| **A — VS Code Extension Suite** | Package Explorer, Skill Python, install-only SKILL Studio Pack | VS Code / Workspace APIs; no DSH runtime dependency | Architecture merged by PR #24; implementation not started; Demo Gates 1–4 NOT_RUN |
| **B — DSH product line** | DSH Cordis Plugin Bundle, CA Mode Agent Preset, DSH Web Studio, VS Code DSH Chat integration | DSH Agent / Session / Tool / Permission / Plugin lifecycle | Historical implementation retained in main; VS Code 0.4.0 merged by PR #18, Windows GUI verified, not formally released |

A and B share Skill authoring goals and upstream contracts. They must not be coupled by accidental runtime dependencies. Package Explorer is not the DSH Workspace Navigator.

## 2. Accepted A-line decisions

1. Package Explorer is an independent, read-only base Extension with its own Activity Bar container and versioned Project-scoped public API.
2. Skill Python is an independent functional Extension and depends on Package Explorer through VS Code extension dependency metadata.
3. SKILL Studio Pack is an install-only Extension Pack; it is not a third runtime service.
4. Package Explorer remains useful when Skill Python is absent or disabled; it reads Project Dependencies directly from the language-neutral contract.
5. Skill Python owns Python DSL language services, raw Schema/OpenAPI import, and the first Dependency Service implementation.
6. Schema import preserves original YAML/JSON content and the local reference closure. Schema-to-Python generation, Capability/Callable generation and Procedure generation are DEFERRED.
7. Neither A Extension creates or modifies Procedure. Procedure is authored by the user or by the B-line CA Mode author workflow.
8. Dependency declaration, Lock, Snapshot, Manifest, Digest and lifecycle semantics must follow the restored historical Studio contract. Do not invent a second Dependency model.
9. The A-line Demo Gate sequence remains the acceptance authority. Gate 1–4 have not run.

## 3. Accepted B-line boundaries and verified state

- DSH Web / Cordis Client uses the DSH official Document Preview in its native Dock layout.
- VS Code Desktop uses the built-in Markdown Preview on demand. It defaults to Text Editor, does not force two columns, and does not introduce a third pane or a custom Markdown renderer.
- The real DSH Web UI is hosted in the VS Code Secondary Side Bar; the extension owns its Host / Loopback Adapter / theme / lifecycle integration, not the Chat implementation.
- PR #18 merged the 0.4.0 DSH Chat, native Markdown Preview and Extension Host Restart recovery work into main. The implementation passed Windows GUI acceptance and CI; it was not formally released.
- Remaining follow-ups: Issue #16 (window-close reaper and uninstall cleanup edges), #29 (reaper service identity / PID recovery), #30 (shared Theme / Typography / radius / Markdown table design), #31 (DSH Workspace follows active VS Code Workspace).
- Official VS Code Chat cannot be hidden independently through a supported third-party extension API. Do not patch Workbench or disable all Copilot features.

## 4. New repository rebuild sequence

The next repository starts with a clean TypeScript Foundation. Do not copy the old JavaScript implementation wholesale and do not add a compatibility layer.

1. **Minimal TypeScript Foundation**: establish repository structure, build/test conventions, extension-host test harness, versioned contracts and Windows Desktop smoke path. Keep it deliberately small.
2. **Package Explorer vertical slice**: first installable Extension; complete Gate 1 with read-only semantics, standalone install, workspace discovery and API contract.
3. **Skill Python integration**: implement only the required API consumption, Python DSL services, raw Schema importer and Project Dependency Service; complete Gates 2–4 against explicit evidence.
4. **Broader TypeScript migration**: only after Package Explorer and Skill Python are independently installable and their boundaries are proven.
5. **B-line integration**: reintroduce DSH Chat / Cordis capabilities deliberately after A-line contracts are stable; keep DSH lifecycle and workspace/theme follow-ups as separately scoped work.

## 5. Historical PR and Issue mapping

- PR #24: A-line architecture, API, Dependency contract, packaging, ADR-0004 and Demo Gates; merged into main.
- PR #17: host-specific Preview and DSH Chat design; integrated into F00/F03, product design and feature tree in the archive convergence change.
- PR #22: superseded architecture checkpoint; its useful decisions are rewritten in this final snapshot.
- Issue #15: VS Code native Markdown Preview acceptance; closed.
- Issue #16: DSH Chat UI and Extension Host Restart recovery completed in PR #18; residual cleanup edges remain open.
- Issue #20: overall architecture planning parent.
- Issue #23: Package Explorer / Skill Python architecture child; design is now merged.
- Issue #29: DSH reaper identity / PID recovery.
- Issue #30: shared Theme / Typography / radius / Markdown table sizing.
- Issue #31: DSH Workspace follows the active VS Code Workspace.
- Issues #1 / #3: early POC history, preserved for audit.

All historical Issues, PRs, commits and evidence remain available in this repository. Active follow-ups must be recreated or linked in skill-studio-next before this repository is archived.

## 6. Archive integrity

This repository is archive-ready after the final convergence PR is merged and all remaining branch refs are aligned with main. The GitHub repository Archive setting is an administrative action separate from this document; do not claim it is archived until GitHub confirms that state.
