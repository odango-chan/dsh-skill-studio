# F07 — Skill Package & Dependency Lifecycle

> Status: DRAFT · Revised: 2026-12-09
> Parent design: [Package Explorer and Skill Python Extension split](../architecture/package-explorer-extension.md)
> Tracking: [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)

## Purpose

Define Skill Package authoring and Dependency lifecycle operations across two independent VS Code Extensions.

- **Package Explorer** is the read-only base UI. It displays Skills, Dependencies and registered resources, provides navigation, and exposes a public API.
- **Skill Python** is the first feature Extension. It owns Python-specific and Schema-import business logic, the initial Dependency Service implementation, and all operations that mutate package/dependency state.
- **SKILL Studio Pack** groups both Extensions for convenient installation; it contains no business logic.

Package Explorer can be installed alone and remains useful in read-only mode. Skill Python depends on Package Explorer and contributes its own actions and providers.

## Ownership and mutation boundary

| Capability | Package Explorer | Skill Python |
|---|---|---|
| Skills / Dependencies tree | Display only | Supplies registered metadata |
| Open / Reveal / Copy Path | Yes | Uses shared navigation API |
| New Skill from Template | No | Yes, initial authoring implementation |
| Add Dependency / Import Schema | No | Yes |
| Dependency Snapshot creation | No | Yes, through Dependency Service |
| Refresh / Update Lock / Remove | No | Yes, through Dependency Service |
| Python DSL language features | No | Yes |
| Python Preview | No | Yes |
| Generate `scripts/procedure.py` | No | Yes |
| Arbitrary file CRUD in Explorer tree | No | No |

Package Explorer itself never writes files, imports resources, runs network operations, changes declarations/lock, creates or removes snapshots, or generates source. A feature Extension contributes its own commands and context/title menu items using VS Code's native contribution points. Package Explorer's public API supplies read-only package context, dependency reads, supplemental resource providers and navigation only.

## Skill Package model

A Skill Package is a directory with a `SKILL.md` entry document and optional Skill-owned resources. The Demo uses a configured Skill root and does not assume DSH's `.agents/skills` location or recursively scan the entire Workspace.

Proposed Demo package:

    <configured-skill-root>/
    └── <skill-name>/
        ├── SKILL.md
        ├── schemas/             # Skill-owned schemas only
        ├── references/
        ├── scripts/
        │   └── procedure.py    # user-owned deterministic Procedure candidate
        └── tests/

The proposed fixed Procedure path is `scripts/procedure.py`. It has a historical layout precedent in ca-runtime-next PR #9, which is closed without merge and uses the older `@procedure` / `@check` API. Treat the path as a Demo candidate pending central Skill/Runtime package-contract acceptance. Do not require `scripts/contract.py`, `scripts/when.py` or `procedure.pyi` for v0.1.

External Schema and contract resources imported from Library are **Dependencies**, not Skill-owned files under `schemas/`.

## Dependency model

Reuse the earlier Skill Studio Dependency model. Do not create a second Package Manager or invent a new lock/snapshot layout.

- Workspace/project configuration contains dependency declarations and the authoritative Lock.
- Immutable dependency snapshots are stored under the established `.skill-studio/dependencies/` area.
- Rebuildable extension cache is separate from immutable snapshots.
- A locked Dependency identifies an exact package identity, version/revision and content digest; the Dependency Service preserves source/provenance.
- Snapshot content is read-only. Users do not directly edit, rename or delete files inside a snapshot.
- A missing, mismatched or corrupt locked snapshot is an explicit error. Never silently substitute the latest remote version.
- Compiler/Runtime consumers receive exact resolved Dependency snapshots as inputs; they do not fetch, install, update or manage locks themselves.
- Do not automatically convert the retired CA-SL `skillc.lock/v0.1` format into the trusted immutable Dependency snapshot model.

The exact legacy declaration schema, Lock representation, package identity rules and snapshot layout must be recovered from the old Skill Studio implementation and tests before implementation. This document intentionally does not invent filenames or new manifest fields.

### Dependency operations

The first Dependency Service implementation is hosted by Skill Python, behind a language-neutral contract.

1. **Add** — choose a Library resource/Importer, inspect identity and source metadata, resolve the exact selected version/revision, validate its content and create an immutable snapshot; update project declaration/lock through the service.
2. **Inspect** — display identity, source, version/revision, digest, status and exported resources. Content is read-only.
3. **Refresh** — re-fetch/revalidate the exact locked revision and repair a missing rebuildable cache if possible. Refresh must not change the project Lock or silently select a newer revision.
4. **Update Lock** — explicit user operation that resolves a selected newer/alternate revision, creates or reuses its immutable snapshot, validates it, and updates the Lock atomically.
5. **Remove** — explicit service operation that updates declarations and Lock; reclaim an immutable snapshot only when it is no longer referenced. Never implement Remove as direct directory deletion from Package Explorer.

The service must expose diagnostics for missing sources, unavailable exact versions, digest mismatches, invalid package contents and lock inconsistency.

## Importer registration and business ownership

Import is business-specific. Package Explorer does not implement a generic Importer registry or parse every possible resource format.

- Skill Python owns the initial Importer implementations and contributes its own **Add Dependency from Library** / **Import Schema** commands.
- Its commands appear in both the Package Explorer title menu and the Skill Package context menu.
- Both entries invoke the same Skill Python Importer + Dependency Service workflow.
- Importer selection, schema parsing, `$ref` closure, package validation and generated Python outputs belong to the Importer.
- Dependency identity, exact revision, immutable snapshot, digest verification, Lock and lifecycle operations belong to the Dependency Service.
- Package Explorer reads the updated declarations/Lock/Snapshot metadata and refreshes its read-only view.
- Future YAML or other language extensions may contribute additional Importers and supplemental ResourceProviders through the same Package Explorer API. They must not patch Package Explorer internals.

## Schema Dependency import

Demo-supported inputs:
- OpenAPI 3.x YAML/JSON;
- JSON Schema YAML/JSON;
- supported relative/local `$ref` closure.

Import behavior:
- Preserve original source bytes, paths and provenance inside the immutable snapshot.
- Resolve only the supported reference closure; no network fetching in the first Demo.
- Reject unresolved, unsupported, ambiguous, path-escaping or unsafe references.
- Validate the package identity/version/revision and content digest before locking.
- Do not copy imported external Schema files into the Skill's own `schemas/` directory.
- Do not treat an OpenAPI operation as a canonical Capability or Callable.
- Schema-only packages expose Schema resources only; they do not implicitly provide Capability, Callable, Owner trust, Runtime Grant or execution permission.

### Generated Python consumption resources

An Importer may generate Python consumption resources from the locked Schema Dependency:

    .skill-studio/dependencies/<dependency-alias>/<snapshot-id>/
    ├── source/                 # immutable original Schema package/closure
    └── generated/
        └── python/             # immutable generated consumption resources

This is a conceptual view of the existing Dependency snapshot area, not a new path/manifest contract. Exact filenames and generator metadata are importer-specific.

- Generated outputs are read-only and bound to the source digest plus generator version.
- Regeneration must not edit an existing immutable snapshot in place.
- Generated Dependency resources are not Skill-authored source and are not written under `scripts/`.
- Do not require `.pyi` files or invent a universal output set. Generate only what the selected Schema Importer can authoritatively produce.
- If the dependency lacks enough information for an executable Python binding, expose types/schema metadata only and report the limitation.

## Python Preview and Procedure generation

These are Skill Python features, not Package Explorer features.

### Preview as Python

- Generate a read-only virtual Python document from the selected Skill and its relevant registered Dependencies.
- Use VS Code's virtual document/content provider and Python language mode for native syntax highlighting.
- Do not persist the preview as a package file or treat it as executable source.
- Clearly distinguish Preview from the real deterministic Procedure.

### Generate Procedure

- Proposed fixed user-authored Procedure path: `scripts/procedure.py`.
- Use three distinct sources: Schema; authoritative Capability/Callable/Predicate catalog; and SKILL.md/References business semantics.
- Schema alone cannot determine business ordering, branches or canonical Capability identity.
- Unresolved bindings remain explicit TODO diagnostics; never invent IDs, arguments, guarantees or workflow transitions.
- Target the ca-runtime-next PR #16 Draft authoring candidate: top-level `@node`, inferred unique entry, AST assignment capture for `ctx.use()`, canonical Predicate references, ordinary Python branches, immediate `ctx.next()`, terminal outcomes and cross-Node references.
- Do not mix PR #15 prototype-only `@node(entry=True)` / explicit `bind=` syntax with PR #16.
- Preview the target and conflicts before writing. Existing `procedure.py` must never be silently overwritten.
- Generated code is a candidate and is never executed automatically.

## Package template and ZIP transport

Package creation and ZIP import/export are feature actions, not Package Explorer operations. The first implementation may live in Skill Python:

- Create a minimal Skill Package from an approved template.
- ZIP import/export is transport for a directory package, not a Runtime execution format.
- ZIP root selection must be deterministic; ambiguous roots, path traversal, absolute paths, escaping symlinks, duplicate normalized paths, special files and resource-limit violations fail closed.
- Preview targets and conflicts before writing; stage and validate complete operations; no partial package writes.
- Never execute Python, run tests or install Python dependencies as a side effect of importing a package.

## Acceptance criteria

- Package Explorer alone installs and provides read-only Skills / Dependencies browsing.
- Package Explorer contains no Importer, Dependency mutation, file write or Python authoring operation.
- Skill Python contributes Add Dependency / Import Schema in both title and Skill context menus without modifying Package Explorer source.
- Skill Python registers supplemental resource providers through the public API; Package Explorer reads the shared Dependency contract itself.
- Dependency declarations + Lock resolve to exact immutable snapshots under the established `.skill-studio/dependencies/` area.
- Refresh does not update Lock; Update Lock is explicit.
- Missing, mismatched or corrupt locked snapshots fail closed; no latest-version substitution.
- Imported Schema and generated Python consumption resources remain inside immutable Dependency snapshots, not Skill-owned `schemas/`.
- Python Preview is virtual/read-only; real Procedure generation targets proposed `scripts/procedure.py` and requires explicit overwrite confirmation.
- No automatic execution, fabricated Capability binding, fake Runtime readiness or DSH dependency.

## Related evidence

- ca-runtime-next PR #15: implementation prototype and 16-Node / 15-call MAS Create Fake Host fixture.
- ca-runtime-next PR #16: current Draft authoring contract candidate; differs from PR #15 prototype syntax.
- ca-runtime-next PR #9: historical `scripts/procedure.py` layout precedent; closed without merge.
- ca-skills PR #105: active CA-SL 1.6.0 YAML-only source; not the Python package source.
- Legacy Skill Studio dependency work: preserve the earlier declarations/Lock, immutable snapshot, digest, cache separation and explicit lifecycle semantics; inspect the old implementation/tests before freezing exact paths and schemas.

