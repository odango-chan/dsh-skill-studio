# Package Explorer — Independent VS Code Extension Design

> **Status:** Design review draft 0.1.0  
> **Date:** 2026-12-09  
> **Owner repository:** `odango-chan/dsh-skill-studio`  
> **Tracking:** [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)  
> **Parent architecture:** [Issue #20 — Modular SKILL Studio Extension Suite](https://github.com/odango-chan/dsh-skill-studio/issues/20)  
> **Authoring dependency:** [ca-runtime-next PR #16 — Python-native Skill Authoring v0.1](https://github.com/odango-chan/ca-runtime-next/pull/16)

This document designs Package Explorer as an independently buildable and versioned **VS Code Extension** in the SKILL Studio extension suite. It is a design artifact only. It does not implement the extension, freeze the still-open Python-native package layout, or authorize changes to CA Runtime.

---

## 1. Executive decisions

### 1.1 Product name and responsibility

Use **Package Explorer** as the user-facing name. Do not call it Package Manager.

Package Explorer is a domain-specific project navigation and package-lifecycle surface. It is not a generic package manager like pip/npm, not a second filesystem, not a registry, and not an execution engine.

It has one coherent tree with three possible logical sections:

1. **Skills** — user-authored Skill Packages in the selected Workspace.
2. **Dependencies** — immutable external contract/dependency material, shown only from an authoritative dependency service.
3. **Build Artifacts** — actual immutable outputs produced by a real Compiler/Build adapter; absent when no such result exists.

The tree composes projections from their owners. It does not absorb the Dependency Service or Compiler, and it does not duplicate their state or lifecycle.

### 1.2 Independent extension inside the suite

Package Explorer is a **separate VS Code Extension**, not a DSH Client Plugin.

It must have its own:
- VS Code extension manifest and activation lifecycle;
- source package and test suite;
- build output and VSIX;
- semantic version and release notes;
- CI and desktop acceptance.

It belongs to the curated **SKILL Studio Pack** (VS Code Extension Pack), which is an installation grouping only.

The existing `packages/skill-studio` remains the DSH Client Plugin Bundle. Do not rename it, repurpose it, or claim that a DSH Bundle is a VS Code Extension. SKILL Studio Core is a separate planned VS Code Extension boundary under parent Issue #20. Core owns DSH lifecycle and Workspace binding; Package Explorer consumes its public integration contract.

### 1.3 One Explorer, multiple Skill formats

There is one Package Explorer UI and one common Skill Package inventory/lifecycle model.

Python-native is the first format. If a YAML Skill format remains supported in the future, it is represented through a second **internal format adapter** within the same extension. It does not get a second Explorer or a second VS Code extension merely because its authoring format differs.

The common package identity and file lifecycle are shared; authoring semantics, parsing, validation and execution remain format-specific and owned by their authoritative CA/Runtime tooling.

No YAML compatibility or migration work is part of the first Python-native Demo.

### 1.4 No invented Package manifest

The current Python-native authoring proposal #16 defines DSL syntax and Runtime semantics, not a final Package manifest or directory layout.

Therefore v0.1 does **not** introduce a new `package.json`, `skill.yaml`, `skill.lock`, mandatory version field, fixed `procedure.py` path, or mandatory empty directories.

The Package Explorer must consume the eventual authoritative Skill Package contract. It must not make an unresolved authoring proposal look frozen by hardcoding paths in the UI.

---

## 2. Current-state audit

All statements in this section are classified by evidence, not inferred from a previous status report.

| Area | Current evidence | Classification | Design consequence |
|---|---|---|---|
| SKILL Studio repository | pnpm workspace; `packages/*`; current product package is `packages/skill-studio` | VERIFIED | Add a separate workspace package; do not create a new repository for the Demo |
| Existing Studio package | `packages/skill-studio/package.json` declares DSH 0.2.2-rc.5 and DSH Bundle metadata; it is not a VS Code extension manifest | VERIFIED | Keep DSH Client Plugin and VS Code Extension boundaries distinct |
| Existing DSH Client | Native DSH right-sidebar Source and official Document Preview; currently read-only | VERIFIED | Package Explorer must not duplicate its editor, Preview, Chat or DSH Client Plugin runtime |
| Current Skill discovery | `workspace.ts` recursively scans the Session Workspace for `SKILL.md`, with safety limits; frontmatter reader extracts `name` and `description` | VERIFIED | New Package Explorer needs an explicit canonical Skill root; do not scan the entire Workspace |
| Intended managed Skill root | SR-002 and the overall architecture specify `.agents/skills/<name>/SKILL.md` | PROPOSED requirement in current DSH docs | Use this as the target default, subject to exact DSH/Core Workspace binding verification |
| Package lifecycle requirements | F07 and SR-008 specify directory/ZIP import, export, templates/examples, path checks, conflict handling and cross-Workspace portability | DRAFT requirement | Package Explorer owns the user-facing Skill Package lifecycle commands |
| CA authoring knowledge import | F04.02 specifies importing selected Markdown/OpenAPI/JSON Schema material into a Skill, with references retained under `references/` and explicit source/version/digest information | DRAFT requirement | Distinguish in-package references from external Dependency Packages |
| Python-native syntax | PR #16 defines `@node`, `ctx.input`, `ctx.use()`, Contract-backed pre/postconditions, Python `if/elif/else`, immediate `ctx.next()`, AST result capture and cross-node dominance rules | VERIFIED as a Draft proposal | Package Explorer does not reimplement or reinterpret these semantics |
| Python-native package layout | PR #16 does not freeze a directory layout, package manifest or package version model | VERIFIED | Keep entry paths and manifest fields open until upstream design is accepted |
| New VS Code extension suite | Parent Issue #20 defines Pack, Core, VS Code Extensions, DSH Client Plugins and their different runtime/install boundaries | PROPOSED | Package Explorer is a child VS Code Extension, not a DSH Plugin |
| Old YAML Package Explorer | Old Studio ADR-0004 defines a native Explorer composition of Skills, Dependencies and Build Artifacts; old C4 inventory groups Skill files and opens native editors | VERIFIED historical implementation/design | Reuse product and UX lessons, not its old CA-SL-specific package/lock contracts |
| Old Interface Package import | Old PR #267 imports immutable Interface Package ZIPs and shows read-only Tool/Capability/Schema/Evidence exports | VERIFIED historical implementation | Treat these as Dependency Package examples, not as Skill Packages |
| Old Skill and dependency Example | Old PR #277 bundles three real Skill directories plus separate Owner ToolCatalog and Host Context snapshots; #294 implements confirmed failure-atomic Example replacement | VERIFIED historical implementation | Preserve separation of authored Skill Source and external dependency snapshots, and reuse transaction-safety lessons |
| Old dependency wire/config | Old Studio used `skillc.project/v0.1`, `skillc.lock/v0.1` and CA-SL/Compiler-specific dependency kinds | VERIFIED historical implementation | Do not reuse these as Python-native Package contracts |
| Runtime integration | Current Python Runtime prototype is independent; the new DSH repo does not yet have a production Runtime CLI/Resolver/Host integration | VERIFIED by current README baseline | Do not show fabricated Build Artifacts or claim Runtime readiness |

### 2.1 Important distinction: three different things were previously called “Package”

The new design must not conflate:

**A. Skill Package — authored source**

A user-owned directory containing `SKILL.md`, optional Python-native source files, references, assets and tests. It is what users create, edit, import, export and move between Workspaces.

**B. Dependency Package / Snapshot — externally published contract material**

Examples include a formal Interface Package, an Owner ToolCatalog or a Host Schema Bundle. These have publisher/source identity and immutable content. They are read-only inputs to authoring/build workflows. They are not Skills, not Python libraries and not automatically Runtime authorization.

**C. Build Artifact — generated output**

A real immutable result from a Compiler or another authoritative build adapter. It is neither user-authored Skill Source nor a dependency snapshot.

An imported Schema copied into a Skill's `references/` by F04.02 is a **Skill-owned reference file** after import. It is not automatically the same thing as an externally pinned Dependency Package. The UI must show the distinction based on provenance/ownership, not merely because both contain Schema files.

### 2.2 Historical implementation boundaries

The old Studio implementation is useful precedent for:
- one native Package Explorer tree;
- Skills / Dependencies / Build Artifacts as separate projections;
- Skill file grouping and exact-source navigation;
- immutable, read-only dependency snapshots;
- explicit Add / Refresh / Update Lock / Remove operations when an authoritative Dependency Service exists;
- actual BuildResult-only artifact display;
- selected-root scoping and multi-root confirmation;
- staged import and recoverable replacement.

It is **not** authority for the new Python-native format. In particular, do not carry forward old CA-SL package assumptions, old YAML Procedure paths, old Compiler project configuration, old lock schema, old dependency resolver, or old Build ABI.

---

## 3. Target component architecture

### 3.1 Suite-level placement

```text
SKILL Studio Pack (VS Code Extension Pack; install grouping only)
  |
  +-- SKILL Studio Core (planned VS Code Extension)
  |     - DSH process lifecycle
  |     - DSH instance/session binding
  |     - authoritative Workspace identity
  |     - versioned Workspace Bridge API
  |     - managed deployment of DSH Client Plugins
  |
  +-- Package Explorer (this design; independent VS Code Extension)
  |     - native Explorer TreeView
  |     - Skill inventory and package lifecycle UI
  |     - import/export/template commands
  |     - dependency/artifact projections from their owners
  |
  +-- optional VS Code Theme / language tooling
        - independently installed and versioned
```

The DSH Client Plugin remains a separate execution/deployment component:

```text
SKILL Studio Core
  |
  +-- manages the DSH instance and installs the DSH Client Plugin Bundle
          |
          +-- packages/skill-studio (existing DSH Bundle)
                - DSH-native Source / Preview experience
                - CA Author preset integration
                - DSH-side client behavior
```

The VS Code Extension Pack does not install DSH Client Plugins. Core owns that deployment path, as specified by parent Issue #20.

### 3.2 Package Explorer ownership

| Responsibility | Owner |
|---|---|
| Package Explorer TreeView, commands, UI state, package inventory projection | Package Explorer |
| Skill Package import/export and template lifecycle UX | Package Explorer, using Workspace Provider operations |
| Authoritative Workspace identity, DSH Session binding, permissions and remote file operations | SKILL Studio Core / DSH |
| User-authored Skill files | User Workspace |
| Skill authoring grammar and Runtime semantics | CA Skill / ca-runtime-next authority |
| Dependency source identity, formal package wire format and trust provenance | Publisher / CA authority |
| Dependency snapshot resolution/locking, when available | Dedicated authoritative Dependency Service; not the TreeView |
| Compiler BuildResult | Compiler / Build adapter |
| Runtime execution and evidence | ca-runtime-next / Host / Owner |
| DSH Session quick launcher and DSH-native Source/Preview | Existing DSH Client Plugin Bundle (`StudioHome` / right Sidebar) |
| DSH ↔ VS Code open/reveal synchronization | SKILL Studio Core IDE Bridge (parent Issue #20) |

Package Explorer is allowed to compose owner-provided data, but must not silently become the owner of those data.

The existing DSH Client `StudioHome` is intentionally retained as a **Session-scoped quick launcher**: it may list a Skill name and open that Skill in the DSH-native Source/Preview surface. It is not the Package Explorer. It must use the Skill roots configured for the bound DSH Profile/Session and must not independently recurse through the entire Workspace. It must not grow a second full package tree, file-role inventory, Dependencies/Build Artifacts sections, or Skill Package import/export lifecycle. Package Explorer is the primary VS Code-side project resource view.

Package Explorer file rows open in the central VS Code editor. If a user opens a file from DSH `StudioHome` / Source and wants the corresponding VS Code editor revealed, Core routes that request through the parent IDE Bridge contract. Both surfaces must resolve the same Workspace ID and file URI; neither may maintain a second file copy or competing source of truth.

### 3.3 Standalone and suite-integrated behavior

Package Explorer has two supported operating contexts:

1. **Standalone local Workspace:** use VS Code's native Workspace Folder and filesystem APIs. Skill discovery and Skill Package import/export work without SKILL Studio Core.
2. **SKILL Studio-managed DSH Workspace:** use the exact Workspace identity and file operations exposed by the versioned Core Workspace Bridge. Do not create a local mirror or second Workspace.

If Core is absent, Package Explorer remains usable for local folders but does not claim to access a DSH Session Workspace. If Core is present but the bridge is unavailable, incompatible or unbound, show an explicit unavailable state and stop DSH-scoped operations. Never fall back to an unrelated local directory.

---

## 4. Skill Package contract

### 4.1 Canonical v0.1 package shape

The canonical Skill Package is a **directory**, not a ZIP and not a Python wheel.

Target managed location:

```text
<workspace>/
└── .agents/
    └── skills/
        └── <skill-name>/
            ├── SKILL.md                 # required discovery/authoring entry
            ├── references/              # optional, package-local knowledge/schema
            ├── assets/                  # optional supporting resources
            ├── tests/                   # optional deterministic tests/fixtures
            ├── evals/                   # optional authoring/behavior evaluations
            └── <Python source paths>    # determined by accepted Runtime contract
```

This is a **conceptual layout**, not a requirement to create every directory. Empty directories must not be generated. The final Python source paths and any additional contract files remain subject to ca-runtime-next #16 and the central Skill specification.

The package contract is intentionally small:

- A package root contains one `SKILL.md`.
- The leading YAML frontmatter must provide both `name` and `description`; these are the fields the current DSH Studio discovery code already reads.
- `name` is the stable kebab-case Skill name and must match the managed directory name, as specified by SR-002.
- Missing, malformed or mismatched `name` / `description` makes the package INCOMPLETE. It remains visible for repair and is not silently renamed or omitted.
- `references/`, `assets/`, `tests/` and `evals/` are optional and appear only when used.
- Python source files are real Workspace files. Their exact names and locations are defined by the accepted Runtime/Skill contract, not guessed by Package Explorer.
- A package may be incomplete while being authored. The Explorer keeps it visible and reports missing/invalid metadata rather than hiding it.

### 4.2 What v0.1 deliberately does not add

Do not introduce any of the following without an accepted upstream contract:
- a Studio-owned `package.json`, `skill.yaml` or parallel manifest;
- a required `version`, `publisher` or `format` field in SKILL.md;
- a mandatory `scripts/when.py`, `scripts/contract.py`, `scripts/procedure.py` or root `procedure.py`;
- mandatory `lib/`, `output/`, `tools/`, `checks/` or empty directories;
- a Skill Package semantic-versioning registry;
- a generic Resource Type registry or generic dependency resolver.

A local Skill's initial identity is workspace-scoped:

```text
(workspace identity, canonical package-root URI, SKILL.md frontmatter.name)
```

This is sufficient for local discovery, navigation and safe file operations. It is not a global publisher identity.

There is no semantic version field in the current accepted Skill metadata. For transfer/integrity checks, the importer/exporter may calculate a deterministic content inventory digest for the exact file set. That digest is a **content fingerprint**, not a published version, signature, publisher identity or trust grant. Do not display it as a semantic version.

### 4.3 Skill root and discovery

Target managed root is `<workspace>/.agents/skills`, following SR-002 and the current overall architecture.

Root resolution rules:
- **Local mode:** use `.agents/skills` as the default managed root, with an explicit workspace setting only if the user intentionally chooses another root.
- **DSH-managed mode:** obtain the exact Skill roots from Core's Workspace Bridge. They must match the Skill discovery roots configured for the bound DSH Profile/Session. Package Explorer must not write or shadow DSH Profile `customSkillDirs` or guess the root from the current directory.
- If the Core bridge cannot identify the authoritative roots, DSH Skill discovery is unavailable; do not fall back to a local `.agents/skills` path.

Discovery rules:
1. Bind to exactly one selected Project/Workspace root. In multi-root VS Code, require explicit root selection.
2. Scan only the explicitly supplied/accepted Skill root(s); do not recursively search the entire Workspace.
3. Discover a Skill Package from a direct child containing `SKILL.md`. Do not classify arbitrary directories or a `.py` file as a Skill.
4. Read only bounded frontmatter metadata for the initial inventory.
5. Show incomplete packages with diagnostics; do not claim semantic validation.
6. Preserve stable tree identity and expansion state across refresh.
7. Enforce explicit bounds on files, directories, depth, and metadata size; show TRUNCATED/INCOMPLETE when a bound is reached.

The existing DSH Client currently scans recursively from the Session Workspace root. This is not the desired long-term Package Explorer discovery boundary. The implementation task must align the DSH discovery configuration and Package Explorer to the same explicit root, without changing DSH's global Skill discovery behavior for unrelated user skills.

### 4.4 Format-neutral identity, format-specific semantics

The common Package Explorer layer understands:
- package root and Workspace identity;
- SKILL.md name/description;
- actual file inventory;
- file ownership and source location;
- import/export and file operations;
- incomplete/stale/truncated states.

It does **not** parse Python AST, infer Node graphs, derive Capability bindings, validate Predicates, compile Procedures or execute Skills.

The first Demo is for the **Python-native product phase**, but the common Explorer inventory remains format-neutral. It can discover, browse, import and export a Skill Package without knowing the Procedure entrypoint. This does not mean that every imported Skill is automatically classified as Python-native. Until an authoritative format discriminator and source layout are accepted, it must not label a package as Python-native based on a `.py` suffix, create a Python-specific template, or infer a Procedure path. The initial template may contain only the accepted minimal SKILL.md. Python-specific labels and checks are enabled only after the accepted Runtime/Skill contract provides their exact metadata.

For Python-native:
- use the accepted ca-runtime-next authoring contract and its official parser/metadata interface when one exists;
- use the Python language server/tooling for editor diagnostics;
- use Runtime/Host outputs for execution state;
- never infer Runtime readiness from a visible `procedure.py` file.

For future YAML:
- add an internal YAML format adapter only if the YAML Skill format remains officially supported;
- use the matching CA-SL specification, Compiler and Runtime contract;
- do not treat the old CA-SL v1alpha5 implementation as automatically supported by the new Studio;
- do not translate YAML to Python or Python to YAML.

A package is exactly one accepted authoring/execution format. Mixed Python/YAML Procedure semantics inside one package are not supported.

The first Demo prioritizes Python-native Skills but does not claim format-specific validation before the upstream contract exists. Format detection must rely on an authoritative marker/contract when one is defined. Until then, do not guess format from the presence of `.py` or `.yaml` files. A package can be displayed as a Skill with format state UNKNOWN/NOT_DECLARED without inventing a parser.

---

## 5. Dependency and Build Artifact model

### 5.1 Dependencies are not Skill Packages

A Dependency Package is an externally sourced immutable input. Examples include:
- formal CA Interface Packages;
- Owner ToolCatalog / Capability contract publications;
- Host Context or Schema Bundles;
- other explicitly supported CA contract publications.

These are not:
- user-authored Skill directories;
- Python third-party libraries;
- files merely copied into `references/`;
- proof of Owner authorization or Runtime admission.

The exact dependency kinds, wire format, resolver and lock contract must be supplied by the relevant CA publisher/Dependency Service. Package Explorer must not invent a new manifest or repackage published bytes.

### 5.2 Dependency projection and lifecycle

Package Explorer may show a **Dependencies** section only when the selected Project has declared dependencies or an authoritative Dependency Service is available.

The section is a read-only projection of:
- dependency identity and kind;
- declared source and resolved revision;
- exact pinned content digest and file inventory;
- provenance/publisher information;
- availability and integrity status;
- dependent Skill references, where the authoritative service can prove them.

Dependency bytes are read-only. If a formal Dependency Service exposes lifecycle operations, Package Explorer may offer its commands through that service:
- **Add** — acquire from an explicitly selected supported source and preview before confirmation;
- **Refresh** — detect source drift without changing the current pin;
- **Update Lock** — explicit, validated and user-confirmed pin change;
- **Remove** — remove the declaration/reference; garbage-collect immutable bytes only when no remaining reference uses them.

If no authoritative dependency contract/service exists, do not create a fake dependency lock, resolver, registry or editable Dependency section. Show unresolved external references as diagnostics with source location instead.

The old `skillc.project/v0.1` and `skillc.lock/v0.1` formats belong to the old CA-SL/Compiler integration. They are **not** the new Python-native Skill Package contract and must not be copied into this Demo.

A verified content snapshot only proves which bytes were consumed. It does not prove publisher trust, Owner grant, Capability authorization, Host Admission or Runtime readiness. Keep these states separate (for example `SNAPSHOT_VERIFIED` vs `AUTH_NOT_CHECKED`).

### 5.3 Python environment dependencies

Python environment dependencies (third-party modules, uv/pip lockfiles, interpreter selection and virtual environments) are a separate concern.

Package Explorer does not:
- behave like pip/uv;
- create or update a Python virtual environment;
- install third-party Python libraries;
- interpret a Skill dependency as a Python import dependency;
- silently add `requirements.txt` or `pyproject.toml`.

If the future Runtime defines an execution environment manifest, Package Explorer may display it through an authoritative environment service. It must not own environment resolution.

### 5.4 Build Artifacts

Show **Build Artifacts** only when a real Compiler/Build adapter returns an actual immutable BuildResult.

- The BuildResult owner defines identity, version, digest, file inventory and diagnostics.
- The artifact tree is read-only.
- Export creates a separate user-owned copy.
- No `output/` directory or placeholder artifact is created merely because the view exists.
- If the Python Runtime has no usable BuildResult interface, the section is absent.
- A build result is not Runtime execution, Owner authorization or production qualification.

---

## 6. VS Code Extension contract

### 6.1 Extension identity and view contribution

Candidate source package:

```text
packages/
├── skill-studio/                       # existing DSH Client Plugin Bundle; unchanged
├── package-explorer/                   # new independent VS Code Extension
├── skill-studio-core/                  # planned Core VS Code Extension; separate work
└── skill-studio-pack/                  # planned VS Code Extension Pack; separate work
```

Candidate extension identity: `@odango-chan/skill-studio-package-explorer`. The final VS Code publisher/extension ID is confirmed when the extension manifest is authored.

Contribute one native TreeView:
- view container: built-in `explorer`;
- stable view ID: `skillStudio.packages`;
- user-facing title: **Package Explorer**;
- first-workspace visibility: visible by default where supported;
- no custom Activity Bar container;
- no duplicate physical file tree;
- no custom editor group or third editor column.

VS Code does not guarantee an extension-contributed view can be ordered above the built-in Files view. The design only guarantees it is the first Studio-contributed view and can be visible by default. The host owns final ordering and user reordering. Do not patch internal Workbench state or hide Files.

### 6.2 Public activation and command surface

The extension owns:
- TreeDataProvider and stable tree node identity;
- refresh and selected Project root commands;
- New Skill from a minimal accepted template;
- Import Skill Package (directory/ZIP);
- Export Skill Package (directory/ZIP);
- package-aware create/rename/move/delete for user-owned files, where the Workspace Provider supports them;
- open/reveal source through the native VS Code editor;
- explicit status and diagnostic presentation.

The extension does not own:
- DSH Agent, Chat, Session or permission approval;
- a second Workspace filesystem;
- a custom editor or Markdown renderer;
- a second Python/YAML language server;
- CA-SL/Runtime semantics;
- a generic package registry or resolver.

File rows open the real Workspace source in the **central native VS Code editor** (for example through `vscode.open`). Do not force side-by-side opening, create a custom editor group, or add another pane. Markdown Preview remains an explicit native editor action; Package Explorer only requests file navigation.

### 6.3 Workspace Provider and Core Bridge

Package Explorer uses a narrow Workspace Provider abstraction:

**Local mode**
- resolve the selected VS Code Workspace Folder;
- use `vscode.workspace.fs` and VS Code file/document events;
- use the Workspace Folder URI as the root identity.

**DSH-managed mode**
- activate the compatible SKILL Studio Core extension and obtain its public `exports` API;
- consume a versioned Workspace Bridge;
- bind to the exact DSH Workspace ID, Session identity (when applicable), root URI and current generation;
- route all list/read/write/rename/delete/stat/watch operations through the Core Bridge;
- never access Core private modules or DSH internal Client Plugin stores.

The bridge is a **proposed contract**, not a currently verified API. The descriptor must identify the authoritative roots and workspace generation; the operation families must cover every action that Package Explorer offers.

```ts
interface WorkspaceDescriptor {
  readonly workspaceId: string;
  readonly kind: "local" | "dsh-session";
  readonly rootUri: Uri;
  readonly generation: string;
  readonly skillRoots: readonly Uri[];
  readonly sessionId?: string; // opaque correlation identity; never a credential
}

interface StudioWorkspaceBridgeV1 {
  readonly apiVersion: 1;
  getActiveWorkspace(): Promise<WorkspaceDescriptor | null>;
  onDidChangeWorkspace(listener: (next: WorkspaceDescriptor | null) => void): Disposable;
  listDirectory(uri: Uri): Promise<VersionedDirectoryListing>;
  readFile(uri: Uri): Promise<VersionedBytes>;
  writeFile(uri: Uri, bytes: Uint8Array, expectedVersion: string): Promise<VersionedBytes>;
  createDirectory(uri: Uri): Promise<void>;
  rename(source: Uri, target: Uri, expectedSourceVersion: string, expectedTargetVersion?: string): Promise<void>;
  delete(uri: Uri, expectedVersion: string): Promise<void>;
  stat(uri: Uri): Promise<WorkspaceStat>;
  watch(uri: Uri, listener: (change: WorkspaceChange) => void): Disposable;
  beginPackageTransaction(targetRoot: Uri, expectedRootVersion: string): Promise<PackageTransaction>;
  stagePackageFile(transaction: PackageTransaction, relativePath: string, bytes: Uint8Array): Promise<void>;
  commitPackageTransaction(transaction: PackageTransaction): Promise<VersionedPackageRoot>;
  rollbackPackageTransaction(transaction: PackageTransaction): Promise<void>;
  recoverPackageTransactions(workspaceId: string): Promise<RecoveryResult>;
  getCapabilities(): WorkspaceCapabilities;
}
```

The names and exact payloads are illustrative, not frozen. The contract must expose equivalent operation families if implemented through VS Code FileSystemProvider URIs or another transport.

Required bridge properties:
- stable Workspace ID, canonical root identity, workspace generation and authoritative Skill roots;
- explicit multi-root selection;
- versioned reads/writes or equivalent conflict protection;
- file change notifications;
- path containment validation;
- directory create/rename/delete operations with version guards;
- capability discovery for binary I/O, staging, package publish/commit, rollback/recovery and dirty-buffer coordination;
- cancellation and clear error semantics;
- no credential or DSH token exposure to Package Explorer.

At minimum, capabilities must distinguish ordinary file writes from recoverable whole-package replacement. If the bridge cannot stage, publish and recover a complete package transaction, Package Explorer disables replacement and supports only import into a new unused destination. A capability flag is not proof by itself: the provider implementation must pass fault-injection acceptance.

If the Core bridge is missing, stale or incompatible, DSH-managed operations fail closed. Never silently use a local path with the same display name.

### 6.4 Extension compatibility and lifecycle

- Package Explorer has its own semver and VSIX.
- Core Bridge has its own API major/minor version.
- Package Explorer declares the supported Core API range.
- Local Workspace features remain available without Core.
- DSH integration features are disabled when Core is missing/incompatible.
- Disabling/uninstalling Package Explorer removes its TreeView and commands but does not delete Workspace files, dependencies or Build Artifacts.
- Pack membership is an installation recommendation, not a hard runtime dependency.
- Core remains responsible for installing/uninstalling the DSH Client Plugin Bundle.

---

## 7. Package Explorer UX

### 7.1 Tree structure

```text
Package Explorer
├── Skills
│   ├── <skill-name>
│   │   ├── Skill Definition
│   │   │   └── SKILL.md
│   │   ├── Python Source
│   │   │   └── [actual Python files; no inferred entrypoint]
│   │   ├── References
│   │   ├── Tests & Evals
│   │   ├── Assets
│   │   └── Other
│   └── ...
├── Dependencies                 # only when actual declarations/provider exist
│   ├── <dependency identity>
│   │   ├── Manifest / Provenance
│   │   └── exported contract files (read-only)
└── Build Artifacts              # only when a real BuildResult exists
    └── <build identity>
```

Groups are a navigation convenience, not a package schema. The Explorer groups files by actual path/known ownership and does not require directories to exist. Unknown files remain visible under Other.

Do not retain YAML-specific Assurance groups as the mandatory Python layout. Do not call a Python file `Procedure` solely because its filename resembles an old proposal. Once #16 freezes an entrypoint path, the Python adapter may label that exact source role using the accepted contract.

### 7.2 User actions

| Context | Action | Expected behavior |
|---|---|---|
| Workspace / Skills section | New Skill | Preview minimal file set and destination; create only accepted required files |
| Workspace / Skills section | Import Skill Package | Select directory/ZIP, validate and preview before writing |
| Skill row | Export Skill Package | Export a consistent source snapshot to a selected destination |
| Skill row | Refresh | Refresh inventory and metadata; preserve tree selection/expansion where possible |
| User-owned Skill file | Rename / Move / Delete | Use Workspace Provider; guard root, dirty buffers and ownership |
| Dependency row | Add / Refresh / Update Lock / Remove | Only when delegated Dependency Service exposes the operation |
| Build Artifact row | Export | Export a copy; original artifact remains immutable |

The native VS Code Files view remains available for general filesystem operations. Package Explorer is the semantic project view, not a replacement filesystem.

### 7.3 Status vocabulary

Skill inventory statuses:
- `DISCOVERED` — Skill entry found and basic metadata readable;
- `INCOMPLETE` — package root exists but required discovery metadata is missing/invalid;
- `STALE` — source changed since the current inventory snapshot;
- `TRUNCATED` — scan reached a configured safety bound;
- `UNAVAILABLE` — Workspace/root cannot be read or is no longer bound.

Dependency statuses (only from the authoritative dependency service):
- `SNAPSHOT_VERIFIED`;
- `SOURCE_DRIFT`;
- `MISSING`;
- `CORRUPT`;
- `BLOCKED`;
- `AUTH_NOT_CHECKED` where trust/admission was not evaluated.

Build Artifact status comes from the Compiler/Build owner.

Never infer `SPEC_VALID`, `AUTHORING_READY`, `DETERMINISTIC_READY`, `RUNTIME_VERIFIED`, `ADMITTED` or production qualification from a file tree. Those statuses belong to the authoring, Compiler, Runtime and Host authorities.

---

## 8. Import, export and file safety

### 8.1 Import is a file operation, never an execution operation

Importing a directory or ZIP:
1. Select the target Workspace and destination Skill root explicitly.
2. Read into a bounded staging area.
3. Validate archive structure, normalized relative paths, entry count, uncompressed size, compression ratio, duplicate paths, case/Unicode collisions, symlinks and unsupported file types.
4. Accept either (a) an archive whose root directly contains `SKILL.md`, or (b) exactly one wrapper directory whose root contains `SKILL.md` and which owns every archive entry. The first Demo imports one Skill Package at a time. Multiple candidate roots, nested Skill roots or unrelated entries outside the selected wrapper are rejected with a diagnostic; do not guess, silently select or discard files.
5. Validate required frontmatter `name` and `description` plus directory-name policy; display incomplete/invalid packages rather than silently rewriting them.
6. Check destination conflicts and external references. Show the source inventory, target path, replacement impact and unresolved references.
7. Require explicit user confirmation.
8. Commit only after all validation succeeds; otherwise leave the existing package untouched.

**Import never executes Python**, invokes Runtime, runs tests, installs third-party libraries or grants trust.

### 8.2 Replacement and transaction policy

A replacement must:
- check open dirty documents and preserve or require saving them before the operation;
- capture the exact source and destination versions used by preview;
- abort and require a new preview if either changes before commit;
- stage the complete candidate before touching the active package;
- publish a complete candidate or restore the previous package;
- preserve the previous package if rollback cannot be verified and surface `RECOVERY_REQUIRED`.

The Workspace Provider must declare whether it supports safe staging, rename/publish and recovery. Do not assume local filesystem atomic rename is available in DSH/remote/browser-backed workspaces.

For the first Demo, if the provider cannot prove a safe replacement transaction, support **new-package import only** and disable in-place replacement. Do not downgrade to a sequence of destructive writes.

These rules reuse the safety lessons of old Example replacement PR #294, but the implementation must be designed for the actual Core Workspace Bridge and must not copy old OPFS transaction code blindly.

### 8.3 Export consistency

Export:
- selects a package root and captures a consistent file inventory and version set;
- preserves relative paths and original text/binary bytes;
- refuses path escape and symlink traversal;
- stops with a conflict if a source file changes during export;
- includes package-local `references/`, `assets/`, `tests/` and `evals/` when present;
- reports external references/dependencies that are not embedded in the Skill Package;
- does not silently copy external Dependency snapshots into the Skill Package;
- does not add an unsigned Studio manifest and present it as publisher metadata.

An optional transport digest may be reported for the exported archive; it is not a package release version or signature.

### 8.4 Workspace and native editor consistency

- Multi-root requires explicit selected root; never silently switch roots.
- A Workspace/Session change invalidates in-flight scans and file requests from the previous identity.
- Use host file/document change events to refresh inventory.
- Preserve dirty editor buffers; never silently replace unsaved content.
- File operations use the native Workspace filesystem API or Core Bridge, not a second persistence implementation.
- An unavailable watcher or missing version guard must be surfaced; do not claim the inventory is current.

---

## 9. Monorepo and independent delivery

### 9.1 Proposed package layout

```text
dsh-skill-studio/
├── packages/
│   ├── skill-studio/                    # existing DSH Client Plugin Bundle
│   ├── package-explorer/                # new VS Code Extension
│   ├── skill-studio-core/               # future Core VS Code Extension (parent #20)
│   └── skill-studio-pack/                # future Extension Pack (parent #20)
├── docs/
│   └── architecture/
│       └── package-explorer-extension.md
└── pnpm-workspace.yaml                  # already includes packages/*
```

Only `packages/package-explorer` is in scope for the eventual Demo. The Core and Pack package paths are architectural candidates; this design does not create them.

### 9.2 Independent build/test/release

Package Explorer must be independently operable:
- package-local `package.json` with VS Code extension metadata and explicit engine compatibility;
- package-local build, typecheck, unit tests and extension-host tests;
- package-local VSIX packaging;
- a dedicated GitHub Actions workflow that tests and packages only the extension plus its declared shared packages;
- independent version and release notes;
- a compatibility declaration for the Core Workspace Bridge API.

The root pnpm workspace may orchestrate commands, but Package Explorer's own tests and VSIX build must not require building the DSH Client Plugin Bundle.

A later SKILL Studio Pack lists Package Explorer and Core by VS Code extension ID. Pack membership does not couple their release versions or make the Pack a runtime dependency.

### 9.3 Desktop and Web support

First Demo acceptance targets **VS Code Desktop on Windows**. The architecture must avoid hard dependency on Node-only filesystem access so a future VS Code Web build remains possible, but Web support is not claimed until its extension-host and file-picker constraints are separately tested.

DSH's browser-hosted Web UI and VS Code Web extension host are different deployment environments; a successful DSH Pages preview does not prove VS Code Web Extension compatibility.

---

## 10. Implementation phases and acceptance

### Phase 1 — Design freeze

- Complete this design and reconcile it with #20, F07, SR-002, SR-008 and ca-runtime-next #16.
- Resolve the canonical Skill root and frontmatter validation rules.
- Keep Python source paths and format discriminator open until the authoritative Runtime/Skill contract accepts them.
- Define the minimal Core Workspace Bridge contract or explicitly mark the DSH integration slice blocked until Core supplies it.
- Complete independent design review and independent integration review.

### Phase 2 — Python-first standalone VS Code Demo

Required:
- installable independent VSIX;
- Package Explorer native Explorer view with no new Activity Bar;
- explicit selected Workspace root;
- bounded Skill discovery under the accepted Skill root;
- incomplete package visibility and honest diagnostics;
- file-role grouping without assuming a fixed Procedure path;
- native file open in the central editor;
- New Skill minimal template;
- safe directory/ZIP import and export;
- path traversal, archive bomb, duplicate/case collision and conflict tests;
- import never executes Python;
- local Workspace acceptance on Windows VS Code Desktop.

Dependency and Build Artifact sections are projections only. If no authoritative provider exists, they must not be simulated.

### Phase 3 — SKILL Studio Core integration

- obtain Workspace identity through the versioned Core Bridge;
- bind to the same DSH Session Workspace, not a copied local mirror;
- test root changes, stale session, multi-root, read/write permissions, version conflicts, dirty buffers and file watchers;
- fail closed when Core API is absent/incompatible;
- verify disabling/uninstalling Package Explorer leaves user data unchanged.

### Phase 4 — Authoritative Dependency projection

Only after CA defines the applicable Python-native dependency/lock contracts:
- display declared Dependency Packages and exact provenance;
- verify immutable snapshot bytes;
- delegate Add/Refresh/Update Lock/Remove to the authoritative service;
- distinguish snapshot integrity from trust, Owner authorization and Runtime admission;
- test missing, stale, corrupted and ambiguous dependencies.

Do not copy the old `skillc.project/v0.1` or `skillc.lock/v0.1` formats.

### Phase 5 — Build Artifact projection and future YAML adapter

- Show Build Artifacts only after a real Python Runtime/Compiler BuildResult contract exists.
- Add a YAML adapter only if YAML remains an officially supported Skill format and its matching compiler/runtime contract is accepted.
- Keep one Package Explorer and one common Skill Package inventory; do not introduce a second YAML Explorer.
- Do not migrate or auto-convert old YAML Skills.

### Acceptance matrix

| Gate | Required evidence |
|---|---|
| VS Code Extension identity | VSIX installs independently; extension activates/deactivates cleanly |
| Suite separation | Package Explorer is not bundled as a DSH Client Plugin; Pack is only a recommendation |
| Native Explorer UX | Stable `skillStudio.packages` view in Explorer; no Activity Bar; no custom editor or third column |
| Root safety | Only explicit canonical Skill root scanned; multi-root selection required |
| Package discovery | Multiple and incomplete Skills, duplicate names, malformed frontmatter, scan limits |
| Import | valid directory/ZIP success; unsafe paths, duplicates, corrupt archive and size limit fail closed |
| Replacement | dirty buffer and concurrent source/destination mutation prevent overwrite; rollback/recovery proven or replacement disabled |
| Export | exact file inventory and bytes; concurrent mutation detected; external dependencies reported separately |
| DSH integration | exact Core Workspace ID/Session/root; no local fallback; version and permission errors visible |
| Dependency separation | Skill Source, Dependency Snapshot and BuildResult are distinct; no old lock schema reuse |
| Trust separation | digest verified does not imply authorization/admission/runtime success |
| Regression | DSH Client Bundle, Source/Preview, CA Author and existing Workspace flows remain unaffected |

---

## 11. Open decisions and explicit dependencies

| Decision | Current recommendation | Authority / exit condition |
|---|---|---|
| Managed Skill root | `.agents/skills` | Align SR-002 and DSH Core Skill discovery; verify exact DSH filesystem provider behavior |
| Skill identity | frontmatter `name` + Workspace ID + package root | Central Skill specification; name must match directory |
| Package manifest | no new manifest in v0.1 | Revisit only if CA Skill/Runtime defines one |
| Python Procedure path | do not freeze | ca-runtime-next #16 and central Skill contract |
| Python/YAML discriminator | do not infer from file suffix | Authoritative format metadata/contract; YAML adapter is future work |
| Skill semantic version | not defined | Publisher/Skill distribution contract; content digest is only a fingerprint |
| External dependency model | consume authoritative service; no local resolver | CA publisher / Runtime / Compiler contract |
| Dependency lock format | no new Python-native lock in this design | CA authority; old skillc lock is not reusable |
| Build Artifact interface | absent until real BuildResult API exists | Compiler/Runtime owner |
| Core Workspace Bridge | versioned API required | Parent Issue #20; API names remain provisional |
| Safe replacement | enable only with verified transaction/recovery capability | Workspace Provider capability and failure-injection tests |

### 11.1 Required document alignment

Before implementation starts, update or explicitly track the following document alignment:
- `docs/architecture/总体架构.md`: replace the tentative package tree only after #16 accepts the source paths; preserve the no-Compiler/no-Runtime-duplication boundary.
- `docs/SR/SR-002-PythonSkill工作区与源码编辑.md`: align Skill discovery to the explicit root and avoid claiming that the current recursive scan is final.
- `docs/FD/F07 Package Lifecycle.md` and `docs/SR/SR-008-Package导入导出与示例.md`: link this Extension boundary and specify that directory is the canonical installed package while ZIP is a transport form.
- Parent Issue #20: include Package Explorer as an independent VS Code Extension and keep its Workspace Bridge dependency explicit.

No changes to ca-runtime-next #16 are authorized by this document. If its accepted package structure later differs, update this design through a separately reviewed change rather than adding compatibility heuristics.

---

## 12. Source references for the audit

Current SKILL Studio sources:
- [Current DSH Bundle manifest](https://github.com/odango-chan/dsh-skill-studio/blob/main/packages/skill-studio/package.json)
- [Current Workspace Skill discovery implementation](https://github.com/odango-chan/dsh-skill-studio/blob/main/packages/skill-studio/src/client/workspace.ts)
- [Current SKILL.md frontmatter reader](https://github.com/odango-chan/dsh-skill-studio/blob/main/packages/skill-studio/src/shared/frontmatter.ts)
- [SR-002 — Python Skill Workspace and Source-first editing](https://github.com/odango-chan/dsh-skill-studio/blob/main/docs/SR/SR-002-PythonSkill工作区与源码编辑.md)
- [F07 — Package Lifecycle](https://github.com/odango-chan/dsh-skill-studio/blob/main/docs/FD/F07%20Package%20Lifecycle.md)
- [SR-008 — Package import/export and examples](https://github.com/odango-chan/dsh-skill-studio/blob/main/docs/SR/SR-008-Package导入导出与示例.md)
- [F04 — CA Mode Authoring System](https://github.com/odango-chan/dsh-skill-studio/blob/main/docs/FD/F04%20CA%20Mode%20Authoring%20System.md)
- [Overall architecture](https://github.com/odango-chan/dsh-skill-studio/blob/main/docs/architecture/总体架构.md)
- [Parent Issue #20](https://github.com/odango-chan/dsh-skill-studio/issues/20)
- [Python-native Authoring PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16)

Historical Package Explorer evidence:
- [Old C4 Package Overview](https://github.com/odango-chan/ca-skill-studio-demo/blob/main/docs/design/package-overview-c4.md)
- [Old ADR-0004 — Package-first Workspace and Unified Package Explorer](https://github.com/odango-chan/ca-skill-studio-demo/blob/main/docs/decisions/0004-package-first-workspace.md)
- [Old Dependency / Interface Package architecture](https://github.com/odango-chan/ca-skill-studio-demo/blob/main/docs/architecture/dependency-and-interface-package.md)
- [PR #267 — immutable Interface Package import and read-only exports](https://github.com/odango-chan/ca-skill-studio-demo/pull/267)
- [PR #277 — real Skill Packages and separate dependency snapshots](https://github.com/odango-chan/ca-skill-studio-demo/pull/277)
- [PR #294 — confirmed failure-atomic Example replacement](https://github.com/odango-chan/ca-skill-studio-demo/pull/294)

---

## 13. Review checklist

### Independent design review
- [ ] Skill Package, Dependency Package and Build Artifact are not conflated.
- [ ] Python-like DSL is not treated as an ordinary Python/pip project.
- [ ] No unapproved package manifest, version field or Procedure path is frozen.
- [ ] The canonical Skill root is explicit and bounded.
- [ ] Package Explorer is a separate VS Code Extension, not a DSH Client Plugin.
- [ ] The Explorer composes authoritative services and does not create a generic package manager.
- [ ] Import/export is safe, version-aware and non-executing.
- [ ] YAML support is future adapter work, not a second UI or implicit migration.

### Independent integration review
- [ ] Consistent with parent Issue #20's Pack/Core/DSH Plugin boundaries.
- [ ] Consistent with current DSH Bundle implementation and actual Workspace APIs.
- [ ] Consistent with F07, SR-002, SR-008 and F04.02.
- [ ] Consistent with ca-runtime-next #16 and its open package-layout boundary.
- [ ] Historical old Studio PRs are used as evidence, not as current contracts.
- [ ] No old CA-SL Compiler project/lock contract is imported into Python-native.
- [ ] No fake Runtime, BuildResult, authorization or trust state is introduced.

**Definition of done:** an implementer can create a standalone VS Code Extension package, show and manage Python-native Skill Package directories in the exact authoritative Workspace, safely import/export them, and compose real Dependency/Build projections without inventing CA or Runtime contracts. The design has passed two separate reviews and all unresolved upstream dependencies are explicit.
