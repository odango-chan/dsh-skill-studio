# F07 — Package Lifecycle

> Status: DRAFT · Revised: 2026-12-09
> Parent design: [Package Explorer — Standalone TypeScript VS Code Extension](../architecture/package-explorer-extension.md)
> Tracking: [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)

## Purpose

Define the user-visible Skill Package lifecycle owned by the standalone Package Explorer VS Code Extension. Package Explorer is authored in TypeScript, independently packaged as a VSIX, and has no DSH Client, DSH Core, DSH Session, Profile or Workspace Bridge dependency.

## Product boundary

- Package Explorer contributes its own Activity Bar View Container and Skills TreeView.
- The built-in VS Code Files Explorer remains available as a separate physical filesystem view.
- Both views operate on the same Workspace files; Package Explorer does not maintain a second file tree or mirror.
- The Package Explorer tree is read-only in v1: no arbitrary file/folder create, delete, rename or move.
- Package-level domain commands may create or update a complete validated package/resource set: New Skill from Template, Import from Library, Import Schema and Generate Procedure.
- Files opened from Package Explorer use the central native VS Code editor and remain normally editable/savable.

## Skill Package model

A Skill Package is a directory containing a SKILL.md entry document and optional owned resources. The Demo uses a configured Skill root; it does not assume DSH's .agents/skills location or recursively scan the entire Workspace.

Proposed package contents:

    <configured-skill-root>/
    └── <skill-name>/
        ├── SKILL.md
        ├── schemas/
        ├── references/
        ├── scripts/
        │   └── procedure.py
        └── tests/

The scripts/procedure.py path is proposed as the fixed deterministic Procedure entry. It has a concrete historical precedent in ca-runtime-next PR #9, which added examples/skills/establish-pdu-session-mas/scripts/procedure.py. That PR is closed without merge and uses the earlier @procedure/@check API; the path is therefore a strong layout precedent, not yet a frozen v0.1 package contract. The new authoring grammar follows ca-runtime-next PR #16's Draft proposal. Do not require scripts/contract.py, scripts/when.py or procedure.pyi for the new package.

## Lifecycle operations

### Create

- Create a Skill from a minimal approved template.
- Generate the package directory and required SKILL.md metadata as one package operation.
- Do not create empty optional directories.
- The configured Skill root and target directory are previewed before creation.

### Browse and open

- Show actual existing files grouped by semantic role: Skill Definition, Schemas, References, Scripts, Tests and Other.
- Keep incomplete packages visible and show diagnostics rather than hiding them.
- Open file items in the central VS Code editor.
- Provide Reveal in Files Explorer and Copy Relative Path.
- Do not provide per-file or per-folder mutation commands in v1.

### Import from Library

Library import is available from both:
1. Package Explorer title menu — user selects a Library resource and then a target Skill.
2. Skill Package context menu — selected Skill is the target.

Both entry points invoke the same import workflow:
- select Library resources;
- inspect resource kind, source identity, version/content digest and file list;
- preview destination, relative references and conflicts;
- choose an explicit conflict action;
- stage and validate the entire selected resource set;
- publish the complete result and refresh the tree.

The first Demo may use configured local Library roots. It does not build a remote registry or generic resolver. Copying a Capability/Callable contract does not grant Runtime permission or establish trust.

### Import Schema

- Support OpenAPI 3.x YAML/JSON and JSON Schema YAML/JSON.
- Preserve original source files and relative local $ref relationships under schemas/.
- Preview selected operations, referenced files, target paths and conflicts.
- Reject unresolved, unsupported, ambiguous or path-escaping references.
- Do not fetch remote references over the network in the first Demo.
- Stage all writes and leave the existing package unchanged on failure.

### Generate Procedure

The generator uses three separate inputs:
- Schema: operation/request/response structures and types.
- Authoritative Capability/Callable/Predicate catalog: canonical identities, argument and output contracts, effects and guarantees.
- SKILL.md and References: business intent, ordering, branches, completion and failure/UNKNOWN policy.

Schema alone cannot determine a business workflow or canonical Capability identity. Unresolved bindings remain explicit TODO diagnostics. Never fabricate calls, arguments, guarantees or business branches.

Generate the candidate at scripts/procedure.py using the ca-runtime-next PR #16 authoring candidate:
- top-level @node functions and inferred unique entry;
- ctx.input;
- assigned ctx.use(C.CAPABILITY, ...) calls with AST-captured results;
- canonical ctx.precondition / ctx.postcondition Predicate references;
- ordinary if / elif / else;
- immediate ctx.next(node_name);
- terminal succeed/fail/unknown/stop calls;
- cross-Node references such as create_context.context.session_keys.

Do not generate PR #15 prototype-only @node(entry=True), explicit bind= or node_name.bind_name.field syntax as if it were the v0.1 authoring contract. Generated code is a candidate only and is never executed automatically.

## Import/export transport

The installed package is a directory. ZIP is a transport format for package import/export, not a Runtime execution format. ZIP root selection must be deterministic; ambiguous roots, path traversal, symlinks escaping the package and partial writes are rejected. Full package ZIP export/import can be ported from the old YAML Explorer after the Demo validates the new extension boundary.

## Non-goals

- DSH integration of any kind.
- Generic per-file/folder CRUD in Package Explorer v1.
- Python environment/package management (pip/uv).
- Generic remote registry or dependency resolver.
- A new Package manifest, lock format or semantic version scheme without central contract approval.
- Automatic Python execution, Runtime admission or fabricated BuildResult.
- Treating YAML and Python Skills as two separate Explorers.

## Related evidence

- ca-runtime-next PR #15: latest Node Runtime implementation prototype and 16-Node / 15-call MAS Create Fake Host fixture.
- ca-runtime-next PR #16: current Draft authoring contract proposal; differs from PR #15 prototype syntax.
- ca-runtime-next PR #9: historical Skill package layout precedent with scripts/procedure.py; closed without merge.
- ca-skills PR #105: active CA-SL 1.6.0 YAML-only package source, not a Python package.

