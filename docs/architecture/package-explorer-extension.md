# Package Explorer — Read-only Base Extension Design

> Status: DRAFT · Revised: 2026-12-09
> Tracking: [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)
> Parent product: SKILL Studio Extension Pack

## 1. Purpose and boundary

Package Explorer is the small, stable, independently installable **read-only base VS Code Extension** for the SKILL Studio extension family. It provides the primary Activity Bar entry, a semantic read-only view of Skill Packages and Dependencies, navigation to real Workspace resources, and a versioned public API for other extensions.

Package Explorer is deliberately not the place where language-specific or business-specific behavior is implemented. It does not import packages, write files, generate Python, parse OpenAPI, manage Dependency snapshots, update locks, run validators or execute Skills.

It is not:
- a DSH Client Plugin, DSH Core feature or DSH Workspace integration;
- a Python language extension, Python generator or Importer;
- a generic package manager or Python environment manager;
- a replacement for VS Code's built-in Files Explorer;
- a second filesystem or a mirror of Workspace contents.

The extension may be developed by DSH or another coding agent after design approval. That is only a development workflow: the installed extension has **no DSH runtime dependency**, DSH-specific API, configuration, session, authentication or file bridge.

## 2. Confirmed product decisions

| Decision | Accepted direction |
|---|---|
| Package Explorer ownership | Independent TypeScript VS Code Extension; small read-only base UI |
| VS Code entry | Its own Activity Bar View Container named **Package Explorer** |
| Native Files | Keep the built-in Files Explorer intact; both views show the same Workspace files |
| Read-only boundary | Package Explorer itself performs no filesystem or Dependency lifecycle mutations |
| Editor | Opens real files in the central native VS Code editor; editor content remains normally editable/savable |
| Dependencies | Read the neutral declarations/Lock/Snapshot contract and display only |
| Business import | Owned by a separate feature extension; Python-specific Importers live in **Skill Python** |
| Python features | Python DSL support, Python Preview, Schema import and Procedure generation live in Skill Python |
| Extension API | Versioned public API for package context, resource providers, dependency providers and navigation |
| Menu integration | Other extensions contribute their own Commands and VS Code menu entries; Package Explorer does not own their business commands |
| Installation | Package Explorer can be installed alone; Skill Python depends on it; SKILL Studio Pack groups both |
| Source language | TypeScript for maintained extension source and tests; generated JavaScript in dist/ only |
| Demo | Validate both independent installation and combined Extension Pack experience before formal landing |

## 3. Extension topology and installation

The product is composed of two independently packaged Extensions and one optional installation bundle:

    SKILL Studio Pack (VS Code Extension Pack; install grouping only)
    ├── Package Explorer
    │   └── read-only base UI + public API
    └── Skill Python
        ├── depends on Package Explorer
        ├── Python DSL language features
        ├── Python Preview and Procedure authoring
        ├── Schema / OpenAPI Importers
        └── initial Dependency Service implementation

### 3.1 Package Explorer

- Own extension manifest, TypeScript source, tests, build, version and VSIX.
- No hard dependency on Skill Python.
- Can be installed and used alone in read-only mode.
- Reads the language-neutral project Dependency declarations, Lock and immutable snapshots, and displays them read-only.
- Provides Skills / Dependencies navigation, package context and read-only metadata.
- Does not contain Python grammar, Schema parsing, Importer logic or Dependency write operations.

### 3.2 Skill Python

- A separate VS Code Extension with its own manifest, source, tests, build, version and VSIX.
- Declares Package Explorer as an extension dependency so its public API and view are present when Skill Python is installed.
- Implements Python-native authoring and language-specific business operations.
- Implements Dependency write/lifecycle operations behind the language-neutral Dependency contract; Package Explorer reads the resulting declarations/Lock/Snapshots directly.
- May register supplemental resource providers with Package Explorer and contributes its own commands/menu items through normal VS Code contribution points.
- Owns the first implementation of the Dependency Service because the first concrete Importer and generated artifacts are Python-oriented. The Dependency Service contract itself remains language-neutral and must not encode Python-only assumptions.

### 3.3 SKILL Studio Pack

- A VS Code Extension Pack listing Package Explorer and Skill Python.
- It is only an installation convenience; it does not contain runtime code or become a third service layer.
- Installing Package Explorer alone gives read-only browsing.
- Installing Skill Python brings in Package Explorer through the extension dependency.
- Installing SKILL Studio Pack installs the complete first Python authoring experience.

Future YAML or other language extensions may contribute their own language/import features through the same public API. Do not create a second Package Explorer. Extract Dependency Service into a separate shared extension only if multiple independent language extensions genuinely need a common implementation; do not create that extra extension pre-emptively.

## 4. VS Code workbench integration

### 4.1 Separate Activity Bar container

Contribute a custom Activity Bar View Container, not a view under the built-in Explorer container.

Proposed manifest shape:

    {
      "contributes": {
        "viewsContainers": {
          "activitybar": [
            {
              "id": "skillStudio.packageExplorer",
              "title": "Package Explorer",
              "icon": "media/package-explorer.svg"
            }
          ]
        },
        "views": {
          "skillStudio.packageExplorer": [
            {
              "id": "skillStudio.packageExplorer.skills",
              "name": "Skills",
              "visibility": "visible"
            },
            {
              "id": "skillStudio.packageExplorer.dependencies",
              "name": "Dependencies",
              "visibility": "visible"
            }
          ]
        }
      }
    }

This is an API-shape example, not a final commitment to exact extension IDs.

- Package Explorer has a distinct Activity Bar item.
- The built-in Explorer icon continues to open the normal Files, Outline and Timeline views.
- The Activity Bar item is the Package Explorer entry; the extension must not force focus on every startup or override a user's saved layout.
- Users can move the contributed views/container using native VS Code workbench controls.
- Use VS Code Tree View APIs and TypeScript TreeDataProviders; do not create a custom Webview tree.

Official references:
- [VS Code Tree View API](https://code.visualstudio.com/api/extension-guides/tree-view)
- [VS Code Activity Bar UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/activity-bar)
- [VS Code Views UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/views)
- [VS Code contribution points](https://code.visualstudio.com/api/references/contribution-points)

### 4.2 Cooperation with native Files Explorer

Package Explorer and Files Explorer are two projections of the **same Workspace files**.

| Package Explorer | Native Files Explorer |
|---|---|
| Shows Skills and registered Dependency/resource metadata | Shows the physical directory tree |
| Groups real package resources by semantic role | Preserves physical folder structure |
| Opens real files in the central editor | Provides native file-system commands |
| Shows registered read-only Dependency snapshots | Does not need to interpret Skill dependency semantics |
| Offers Reveal in Files / Copy Relative Path | Offers standard filesystem actions |

Rules:
- Never create a shadow copy, virtual duplicate tree or separate source of truth.
- A file/resource item resolves to a real URI where one exists.
- Open files with the normal VS Code editor; do not create a custom editor or force a second editor column.
- Provide Reveal in Files Explorer for resources with a real Workspace URI.
- Native editor changes are reflected after file-system events or refresh.
- Package Explorer itself does not create, delete, rename, move, import or rewrite files.
- Read-only describes Package Explorer's own tree and commands. It does not make files opened in the normal editor read-only.
- No DSH Workspace Bridge, DSH Profile root or DSH Session identity is involved.

## 5. Read-only information architecture

The base view contains:

    Package Explorer
    ├── Skills
    │   └── <skill-name>
    │       ├── SKILL.md
    │       ├── schemas/              (Skill-owned files, if present)
    │       ├── references/
    │       ├── scripts/
    │       │   └── procedure.py      (if present)
    │       ├── tests/
    │       └── Other
    └── Dependencies
        └── <dependency-alias>
            └── <locked-snapshot>
                ├── Source
                └── Generated Resources (if a provider exposes them)

Rules:
- Show only resources that exist or are supplied by a registered provider.
- Do not create empty folders to fill the tree.
- Keep incomplete packages visible and show diagnostics rather than hiding them.
- The Skill root is explicitly configurable in the Demo. Do not recursively scan the entire Workspace or assume DSH's `.agents/skills` root.
- The Dependencies view is a read-only projection of the accepted language-neutral Dependency declarations, project Lock and immutable snapshot metadata. It works even when Skill Python is not installed.
- Package Explorer must not resolve, fetch, install, refresh, update, remove or mutate Dependencies. It only reads the existing contract and reports missing/mismatched/corrupt locked snapshots.
- The exact declaration/Lock schema and snapshot layout must be recovered from the legacy Skill Studio source/tests before implementation; Package Explorer must not invent a parallel format.
- Feature Extensions may register supplemental read-only resources beneath a Dependency (for example generated Python consumption resources), but cannot replace the authoritative dependency identity/Lock data.

### 5.1 Read-only commands

Package Explorer itself contributes only navigation and inspection commands:

- Open Resource;
- Reveal in Files Explorer;
- Copy Relative Path;
- Refresh View (re-read only; no dependency refresh or network operation);
- Inspect Package Metadata;
- Inspect Dependency Snapshot Metadata (when a provider is registered).

No New Skill, Import, Update, Remove, Generate, Validate, Build or arbitrary file CRUD command is owned by Package Explorer.

## 6. Public extension API and contribution model

Package Explorer exposes a versioned public API from its VS Code Extension activation exports. Other Extensions discover the installed Package Explorer extension, activate it, check the API version, and use the returned API. The exact extension identifier is to be finalized with repository/package naming.

Proposed API surface:

    export interface PackageExplorerApiV1 {
      readonly apiVersion: 1;

      getActivePackage(): SkillPackageContext | undefined;
      getDependencies(packageUri: vscode.Uri): Promise<readonly DependencyInfo[]>;

      readonly onDidChangeActivePackage:
        vscode.Event<SkillPackageContext | undefined>;
      readonly onDidChangeDependencies:
        vscode.Event<vscode.Uri>;

      registerResourceProvider(
        provider: PackageResourceProvider
      ): vscode.Disposable;

      revealResource(uri: vscode.Uri): Promise<void>;
    }

The public context and provider contracts are read-only:

- `SkillPackageContext`: canonical package URI, package name, configured root, and detected/declared format when known.
- `PackageResourceProvider`: supplies additional logical/read-only resource nodes for a selected package. It cannot ask Package Explorer to write files.
- `getDependencies`: reads authoritative dependency declarations, Lock and immutable Snapshot metadata using the shared language-neutral contract. It is read-only and never resolves or changes dependency state.
- `onDidChangeDependencies`: notifies consumers when the project declaration/Lock files change.
- `PackageResourceProvider`: supplies supplemental logical/read-only resource nodes, including generated language-specific resources beneath an existing package or Dependency. It cannot ask Package Explorer to write files.
- `onDidChangeActivePackage`: informs a feature Extension when the selected package changes.
- `revealResource`: navigates to an already existing resource; it does not create it.

### 6.1 Commands and context menus

Use native VS Code Extension Contribution Points for feature actions:

- Feature extensions contribute their own Commands.
- Feature extensions contribute entries to `menus.view/title` and `menus.view/item/context`.
- Package Explorer exposes stable View IDs and stable TreeItem `contextValue` values such as `skillPackage`, `dependency`, `dependencySnapshot` and `packageResource`.
- Feature commands obtain the selected package through the public API.
- A feature Extension may dispose its providers on deactivation; its menu contributions disappear when the Extension is disabled/uninstalled.

Do not create a second custom menu registry just to duplicate VS Code's native menu contribution system. The public API is for read-only context/data/navigation; business actions remain owned and contributed by the feature Extension.

### 6.2 API compatibility

- Version the API explicitly.
- Additive optional fields are preferred within a major API version.
- Breaking changes require a new API version and a migration window.
- Package Explorer must remain functional when no feature provider is installed or when a provider fails; show a clear diagnostic and keep base browsing available.
- Provider output is data, not trusted executable instructions.
- Providers must not mutate the package tree's underlying files through this API.

## 7. Dependency model and ownership

Package Explorer reads and displays Dependencies directly from the shared language-neutral declarations/Lock/Snapshot contract, but never manages or mutates them.

The Dependency model should reuse the previously established Skill Studio concepts rather than invent a new Package Manager:
- dependency declarations and the project lock are authoritative project configuration;
- each installed dependency is represented by an immutable, content-addressed / digest-verified snapshot;
- snapshots live under the established `.skill-studio/dependencies/` storage area;
- rebuildable extension caches remain separate from immutable snapshots;
- dependency identity, version/revision, source and digest are visible for inspection;
- a missing, mismatched or corrupt locked snapshot is an error; never silently substitute the latest remote version;
- Refresh does not silently update the project lock;
- changing the locked version/snapshot requires an explicit Update Lock operation;
- Remove is a Dependency Service operation that updates declarations/lock and only reclaims snapshots when no longer referenced. It is not direct folder deletion by the user.

Do not invent a new lock filename, manifest schema or snapshot layout in this design. Recover and port the exact legacy Skill Studio contract and its tests before implementation. Do not automatically convert the retired CA-SL `skillc.lock/v0.1` format into the trusted immutable Dependency snapshot model.

### 7.1 Ownership split

| Responsibility | Package Explorer | Skill Python |
|---|---|---|
| Show dependency tree and metadata | Yes, read-only from shared declarations/Lock/Snapshots | Changes state through Dependency Service |
| Inspect dependency snapshot | Generic read-only view | Supplies optional language-specific detail/actions |
| Add/import dependency | No | Yes |
| Parse OpenAPI / JSON Schema | No | Yes, via Importer |
| Create immutable snapshot | No | Initial Dependency Service implementation |
| Refresh exact locked snapshot | No | Yes; lock unchanged |
| Update project lock | No | Explicit Update Lock command |
| Remove dependency | No | Dependency Service operation |
| Digest / integrity validation | Read-only verification/status | Service verifies before state changes |
| Generate Python consumption resources | No | Yes |

The Dependency Service API and snapshot contract remain language-neutral. Skill Python hosts the first implementation because the first Importer/generation workflow is Python-oriented. If a separate YAML feature later needs the same service, reuse/extract the service behind the same contract; do not move those operations into Package Explorer.

## 8. Skill Python Extension responsibilities

Skill Python is the first feature Extension built on Package Explorer. It owns all Python-specific and Schema-import business logic.

### 8.1 Python DSL language support

- Reuse VS Code's normal Python language mode and highlighting.
- Add Skill DSL semantic highlighting for constructs such as `@node`, `ctx.input`, `ctx.use`, `ctx.next`, `ctx.precondition`, `ctx.postcondition`, terminal outcomes, canonical Capability/Predicate references and cross-Node data references.
- Add completion, Hover, definition navigation and diagnostics only where backed by the accepted ca-runtime-next authoring contract and authoritative catalogs.
- Do not implement a second generic Python grammar.
- Use semantic tokens / language providers first; adopt a dedicated Language Server only when implementation complexity justifies it.

### 8.2 Skill → Python Preview

- Provide a **Preview as Python** command for the selected Skill.
- Generate a read-only virtual Python document using VS Code's virtual document/content provider APIs.
- Give the document Python language identity so native Python highlighting is reused.
- Do not write this preview into the Skill Package or Dependency snapshot.
- Clearly label it as a generated view, not executable source and not the persisted Procedure.
- Refresh/regenerate the virtual document when its source Skill or relevant dependencies change.
- Keep preview output read-only; user edits must go to the actual Skill source or Procedure.

### 8.3 Schema / OpenAPI Importer

- Provide an **Add Dependency from Library** / **Import Schema** action from both the Package Explorer title menu and Skill Package context menu.
- These menu items are contributed by Skill Python; Package Explorer-only installation remains strictly read-only and shows no import action.
- Both menu entries invoke the same Skill Python importer and Dependency Service.
- Support OpenAPI 3.x YAML/JSON and JSON Schema YAML/JSON in the Demo.
- Preserve original source bytes/paths and the complete supported local `$ref` closure in the immutable Dependency snapshot.
- Reject unresolved, unsupported, ambiguous, remote (in the first Demo), path-escaping or cyclic references that the importer cannot safely resolve.
- Do not copy imported external schemas into the Skill's own `schemas/` directory. Skill-authored schemas remain distinct from external Dependency resources.

### 8.4 Generated Python dependency resources

- The Importer may generate Python consumption resources from a locked Schema Dependency.
- Generated resources are stored under that immutable snapshot's `generated/python/` area and are read-only, tied to the exact source digest and generator version.
- The exact generated filenames and whether a given Schema produces runtime modules, type stubs or only metadata are importer-specific; do not require `procedure.pyi` or invent a universal output set.
- Generated resources are not user-authored Skill source and are not written into `scripts/`.
- Re-generation creates a new snapshot or a new content-addressed generation result; it never edits an existing immutable snapshot in place.

### 8.5 Procedure generation

The deterministic Procedure is distinct from Python Preview and generated dependency resources.

- Proposed fixed user-authored Procedure path: `scripts/procedure.py`.
- The path has a historical precedent in [ca-runtime-next PR #9](https://github.com/odango-chan/ca-runtime-next/pull/9), which is closed without merge and uses an earlier `@procedure` / `@check` API. It is a Demo path candidate, not a frozen v0.1 package contract.
- Generate from three independent inputs: Schema, authoritative Capability/Callable/Predicate catalog, and SKILL.md/References business semantics.
- Schema alone cannot determine a business workflow or canonical Capability identity. Unresolved bindings remain explicit TODO diagnostics; never fabricate calls, arguments, guarantees or business branches.
- Target the current Draft authoring candidate in [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16), including top-level `@node`, inferred unique entry, AST assignment capture for `ctx.use()`, canonical Predicate references, ordinary Python branches, immediate `ctx.next()`, terminal outcomes and cross-Node references.
- Do not mix PR #15 prototype-only `@node(entry=True)` / explicit `bind=` syntax with PR #16.
- Show a diff/overwrite confirmation before writing the real `scripts/procedure.py`; never silently overwrite user edits.
- Never execute generated Python automatically.

## 9. Demo plan and acceptance

### 9.1 Package Explorer base Demo

1. Independent TypeScript VS Code Extension and VSIX.
2. Dedicated Activity Bar View Container with read-only Skills and Dependencies views.
3. Coexistence with native Files Explorer over the same Workspace files.
4. Read-only file/resource navigation, metadata inspection and Reveal in Files.
5. Public API v1 with active package context, read-only dependency access, supplemental resource provider and navigation.
6. Reads the shared Dependency declaration/Lock/Snapshot contract even when Skill Python is not installed.
7. No file writes, importer, Dependency mutation, Python generation or DSH dependency.

### 9.2 Skill Python Demo

1. Independent TypeScript VS Code Extension declaring Package Explorer as an extension dependency.
2. Read the common Dependency model and register supplemental generated-Python resource nodes.
3. Contribute Add Dependency / Import Schema actions to Package Explorer title and Skill context menus.
4. Import OpenAPI / JSON Schema into an immutable Dependency snapshot, preserving supported local references.
5. Show source and generated Python consumption resources as read-only Dependency content.
6. Provide Preview as Python as a read-only virtual document with Python highlighting.
7. Generate a reviewable `scripts/procedure.py` candidate using the PR #16 grammar candidate and MAS Create fixture.
8. No automatic Python execution, fabricated Capability mapping or claimed live Owner/Provider E2E.

### 9.3 Extension Pack Demo

- Install Package Explorer alone and verify it remains read-only and useful.
- Install Skill Python and verify Package Explorer is installed as its declared dependency.
- Install SKILL Studio Pack and verify both Extensions appear as separate installed Extensions.
- Disable/uninstall Skill Python and verify Package Explorer returns to the standalone read-only experience without errors.

### 9.4 Source fixtures and evidence

- [ca-runtime-next PR #15](https://github.com/odango-chan/ca-runtime-next/pull/15): implementation prototype and 16-Node / 15-call MAS Create Fake Host fixture. It is not a standalone Skill Package or real Owner/Provider E2E.
- [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16): current Draft authoring design candidate; differs from PR #15 prototype syntax.
- [ca-runtime-next PR #9](https://github.com/odango-chan/ca-runtime-next/pull/9): closed, unmerged historical package layout precedent for `scripts/procedure.py`.
- [ca-skills PR #105](https://github.com/odango-chan/ca-skills/pull/105): active CA-SL 1.6.0 YAML-only package source; not the Python package source.

### 9.5 Acceptance criteria

- Package Explorer installs and works alone with read-only behavior.
- Native Files remains available; both views resolve the same real Workspace files.
- No write/import/generate/update/remove operation is implemented in Package Explorer.
- Skill Python can register supplemental resource nodes and contribute its own menus without modifying Package Explorer source.
- Package Explorer remains functional when Skill Python is disabled or absent.
- Dependency snapshots are immutable and digest-verified; lock changes are explicit and owned by Skill Python's Dependency Service.
- Python Preview is virtual/read-only and does not create a package file.
- Schema source and generated Python consumption resources remain inside the immutable Dependency snapshot; no copying into Skill-owned `schemas/`.
- Procedure generation targets the proposed `scripts/procedure.py` and requires explicit confirmation before replacing existing content.
- All maintained extension source and tests are TypeScript.
- No DSH dependency, generic Python package manager, fabricated lock, automatic Python execution or fake Runtime readiness claim.

## 10. Formal product landing after Demo

1. Port the proven old Package Explorer read-only resource/dependency views and navigation behavior to the new TypeScript base Extension.
2. Recover the old Skill Studio Dependency declarations/Lock/Snapshot read contract and tests so Package Explorer can display it read-only.
3. Recover the old Skill Studio Dependency Service write/lifecycle contract and tests. Preserve immutable snapshots under `.skill-studio/dependencies/`, digest verification, separate rebuildable cache, explicit Update Lock, and fail-closed behavior for missing/corrupt locked snapshots.
4. Implement the first Dependency Service and Schema Importer in Skill Python, behind language-neutral contracts.
4. Add Python DSL semantic language support, virtual Python Preview and Procedure generation in Skill Python.
5. Publish SKILL Studio Pack as an installation convenience.
6. Keep Package Explorer read-only and independent. Future YAML support may be another Extension using the same API; do not create a second Explorer.

## 11. Explicit non-goals

- DSH Client Plugin, DSH Core, DSH Session/Profile, DSH Workspace Bridge or DSH-specific configuration.
- Business-specific Importers or Dependency mutations inside Package Explorer.
- Arbitrary file/folder CRUD in Package Explorer.
- Python environment/package management such as pip/uv.
- A new generic remote registry or resolver without separate design approval.
- Invented Dependency storage paths, lock schema or automatic conversion from retired `skillc.lock/v0.1`.
- Automatic execution of generated Python.
- Treating PR #15 prototype syntax as the PR #16 authoring contract.
- Treating the closed PR #9 package example as a frozen v0.1 package contract.
- Separate YAML and Python Package Explorer views.

