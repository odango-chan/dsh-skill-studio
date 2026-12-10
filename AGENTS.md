# Repository Status: Archive-ready

This repository is the historical source and evidence archive for SKILL Studio. New development belongs in [odango-chan/skill-studio-next](https://github.com/odango-chan/skill-studio-next). Do not use this repository as the implementation base for the TypeScript refactor.

## Product boundaries

- **A — VS Code Extension Suite:** Package Explorer + Skill Python + an install-only Extension Pack. The two Extensions use VS Code / Workspace APIs and have no DSH runtime dependency.
- **B — DSH product line:** DSH Cordis Plugin Bundle, CA Mode Agent Preset, and the VS Code Secondary Side Bar DSH Chat integration. B reuses DSH Agent / Session / Tool / Permission and plugin lifecycle capabilities.
- A and B share Skill authoring goals and upstream contracts, but must not share an accidental runtime dependency. Package Explorer is not the DSH Workspace Navigator.

## Accepted architecture decisions

- Package Explorer is an independent, read-only base Extension with its own Activity Bar container and versioned Project-scoped API.
- Skill Python is an independent functional Extension that depends on Package Explorer; it owns Python DSL language services, raw Schema/OpenAPI import, and the first Dependency Service implementation.
- The Pack only groups installation; it is not a third runtime service.
- Schema import preserves raw OpenAPI / JSON Schema content and local $ref closure. Schema-to-Python generation is DEFERRED.
- Procedure is authored by the user or the DSH CA Mode workflow; neither A Extension generates or modifies Procedure.
- Runtime, Compiler, Host/Owner/Provider, Evidence and Receipt semantics remain owned by their authoritative upstream projects.
- DSH Web / Cordis Client uses the DSH official Document Preview in its native Dock layout. VS Code Desktop uses the native Markdown Preview on demand; do not force a two-column layout or build a second preview renderer.

## Historical implementation status

- PR #24 merged the A-line design only. Demo Gates 1–4 remain NOT_RUN.
- The B-line 0.4.0 DSH Chat / native Markdown Preview / lifecycle work was merged into main by PR #18. It was not a formal release. Windows GUI evidence and remaining limitations are recorded in this repository.
- Remaining B-line follow-ups include window-close reaper cleanup and uninstall cleanup, DSH workspace following, and shared Theme / Typography design. Track them in skill-studio-next; keep this archive unchanged after finalization.

## Archive rules

- Do not add new implementation, compatibility layers, or new product scope here.
- Preserve the historical PRs, Issues, commits, tags, releases and evidence.
- If a final metadata correction is required for archive integrity, make it explicit and documentation-only.
- Do not claim design Gates passed unless implementation and the corresponding evidence exist.
