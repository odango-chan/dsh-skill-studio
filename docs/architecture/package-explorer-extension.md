# Package Explorer — Standalone TypeScript VS Code Extension Design

> Status: Design revision for user review. No implementation is included.
> Tracking: [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)
> Product: SKILL Studio extension set
> Related Python authoring contract: [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16)

## 1. Purpose and boundary

Package Explorer is an independent **Visual Studio Code Extension**, authored in TypeScript. It is a semantic project/resource view for Skill Packages, Schema inputs, reusable Library resources and (when authoritative services exist) dependency/build outputs.

It is not:
- a DSH Client Plugin;
- a DSH Core feature or a DSH Workspace integration;
- a Python package manager such as pip/uv;
- a second filesystem or a replacement for VS Code's Files Explorer;
- a Skill Runtime, Compiler, generic resolver or registry.

The extension may be developed by DSH or another coding agent after this design is approved. That is a development workflow only: the installed extension has **no DSH runtime dependency**, no DSH-specific API, configuration, session, authentication or file bridge.

The extension has its own VS Code extension manifest, TypeScript source, activation, commands, tests, build, version and VSIX lifecycle. It can live in a monorepo or an Extension Pack, but its runtime and release boundaries remain independent.

## 2. Confirmed product decisions

| Decision | Accepted direction |
|---|---|
| VS Code entry | A separate Activity Bar View Container named **Package Explorer** |
| Native Files | Keep the built-in Explorer / Files view intact and available |
| Relationship between views | Two views over the same Workspace and physical files; no mirror or second file store |
| Initial experience | Package Explorer is the product's primary entry and its contributed view is initially visible; do not steal focus on every startup |
| File tree operations | Read-only in the first release: no arbitrary file create/delete/rename/move |
| Editor | Open real files in the central native VS Code editor; normal editor save/edit remains available |
| Library import | Both the Package Explorer title menu and a Skill Package context menu |
| Language | TypeScript-authored extension source and tests; JavaScript in dist/ is generated build output only |
| Formats | One Explorer; Python-native first for the new authoring workflow; YAML behavior is ported later through an internal adapter |
| Development sequence | Runnable Demo → review UX/data model → port proven YAML Explorer behavior to TypeScript → add Python-native adapter and Schema-to-Python generation |

## 3. VS Code workbench integration

### 3.1 Separate Activity Bar container

Contribute a custom Activity Bar View Container, not a view under the built-in explorer container.

Proposed extension manifest shape:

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
            }
          ]
        }
      }
    }

This is an API-shape example, not an implementation commitment to the exact final IDs.

- The Package Explorer icon appears as a distinct Activity Bar item.
- Selecting it opens the Package Explorer view in the Primary Sidebar.
- The built-in Explorer icon continues to open the normal Files, Outline and Timeline views.
- Users may switch between the two Activity Bar entries at any time.
- VS Code allows contributed containers/views to be moved by the user to other supported workbench locations. The extension must respect the user's saved layout.
- visibility: "visible" establishes the initial visibility of the contributed view for a first-time workspace; it does not guarantee that the custom container becomes the active sidebar. The Activity Bar item is the default product entry. If first-run auto-open is later desired, it must be a one-time onboarding action and must never override a user's saved layout or steal focus on every startup. VS Code persists later user choices.
- Do not add a Webview or custom editor for the tree. Use the VS Code Tree View API and a TypeScript TreeDataProvider.

Official references:
- [VS Code Tree View API — View Containers](https://code.visualstudio.com/api/extension-guides/tree-view)
- [VS Code Activity Bar UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/activity-bar)
- [VS Code Views UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/views)
- [VS Code contribution points](https://code.visualstudio.com/api/references/contribution-points)

### 3.2 Cooperation with native Files Explorer

Package Explorer and Files Explorer are two projections of the **same Workspace files**.

| Package Explorer | Native Files Explorer |
|---|---|
| Understands Skill Package identity and resource roles | Shows actual folders and files |
| Groups files into Skills / Schemas / Scripts / References / Tests | Preserves the physical directory tree |
| Offers package-level actions such as Import Schema and Generate Procedure | Offers the standard filesystem actions provided by VS Code |
| Shows source/dependency/build relationships only when their metadata exists | Does not interpret those relationships |
| Opens the selected real file in the native editor | Opens the selected real file in the native editor |

Rules:
- Never create a shadow copy, virtual duplicate tree or separate source of truth.
- A Package Explorer item resolves to a real URI under the selected Workspace.
- Opening a file uses the normal central editor (for example, vscode.open); do not create a custom editor or force a second editor column.
- Provide **Reveal in Files Explorer** for a selected package/file where the URI can be resolved.
- Changes made in the native editor are reflected in Package Explorer after the relevant file-system event or refresh.
- The Package Explorer tree itself is read-only in v1. This does not make the underlying files read-only: users may edit and save file contents in the normal editor.
- No DSH Workspace Bridge, DSH Profile root or DSH Session identity is involved.

### 3.3 Public IDE references

The interaction pattern is not unique to VS Code:

- **PyCharm / JetBrains Project tool window:** Project and Packages are alternative logical views of one project, with context actions and navigation. Reference: [Project tool window](https://www.jetbrains.com/help/idea/project-tool-window.html).
- **VS Code:** custom Activity Bar containers and Tree Views are first-class extension points. Reference: [Tree View API](https://code.visualstudio.com/api/extension-guides/tree-view).
- **Eclipse:** Project Explorer is a semantic workbench view over project resources. Reference: [Project Explorer](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.user/concepts/concepts-3.htm).

Package Explorer follows the JetBrains-style separation of project view and physical file view, implemented using VS Code's native Activity Bar and Tree View APIs.

## 4. Package Explorer information architecture

The initial view contains one **Skills** tree. Future sections are added only when backed by real source data/services.

    Package Explorer
    └── Skills
        ├── establish-pdu-session-mas
        │   ├── SKILL.md
        │   ├── Schemas
        │   │   └── establishment-request.schema.yaml
        │   ├── References
        │   │   ├── owner-mas-1.6.0-binding.md
        │   │   └── source-semantic-mapping.md
        │   ├── Scripts
        │   │   └── procedure.py
        │   └── Tests
        └── another-skill
            └── ...

The tree is a semantic grouping, not a second filesystem schema:
- Group only files that actually exist.
- Missing optional folders are not created just to fill out the tree.
- Unknown files remain visible under **Other**.
- An incomplete package remains visible with diagnostics; do not hide it.
- The package root and discovery roots are explicit workspace configuration / project metadata. Do not recursively scan the entire Workspace looking for arbitrary SKILL.md files.
- The sample path examples/skills/<name> in ca-runtime-next is a repository fixture location, not automatically the universal root for every user's Workspace. The Demo must allow the Skill root to be selected/configured. The eventual default root belongs to the central Skill Package contract.

Potential future logical sections:
- **Dependencies** — read-only projection of an authoritative dependency snapshot/service. Do not invent version, lock or resolver state.
- **Build Artifacts** — read-only projection of actual Compiler/Runtime BuildResult data. Do not synthesize artifacts from local files or claim execution readiness.

## 5. Read-only tree and commands

### 5.1 Meaning of read-only

The first release does not expose generic per-file or per-folder mutations from Package Explorer:
- no New File / New Folder;
- no Delete;
- no Rename;
- no Move / drag-and-drop reparenting.

This is deliberate. Package structure has semantic meaning, and arbitrary tree mutations could silently break Skill discovery, relative Schema references or Procedure structure.

Read-only applies to the resource tree, **not** to editor content. Users can open and edit source files in the native VS Code editor and save them normally.

Package-level commands may create or update a complete, validated resource set as one domain operation:
- New Skill from Template;
- Import from Library;
- Import Schema;
- Generate / Regenerate Procedure candidate;
- Refresh / Validate.

These operations must preview their destination and conflicts, stage changes, and avoid partial writes. They do not expose arbitrary file CRUD.

### 5.2 Package Explorer title menu

The title menu is available without requiring a particular file selection:

1. **New Skill from Template** — creates a complete minimal Skill scaffold at the configured Skill root.
2. **Import from Library** — opens the Library picker; if no Skill is selected, asks for the target Skill.
3. **Import Schema** — enabled when a target Skill is selected; otherwise asks the user to choose one.
4. **Refresh** — refreshes package discovery and file metadata.
5. **Configure Skill Roots** — selects or updates explicit Skill discovery roots for this Workspace.

### 5.3 Skill Package context menu

Right-clicking a Skill Package root offers:

1. Open SKILL.md.
2. Import from Library.
3. Import Schema.
4. Generate / Regenerate Procedure.
5. Validate Package.
6. Reveal Package in Files Explorer.
7. Copy Package Path.

The Library action targets the selected Skill directly and skips the target-selection step.

### 5.4 File and folder context menus

For a file:
- Open;
- Copy Relative Path;
- Reveal in Files Explorer.

For a logical folder:
- Reveal corresponding physical folder in Files Explorer;
- Copy Relative Path.

No per-file Create/Delete/Rename/Move actions are shown in v1.

## 6. Library model and import

### 6.1 Library is a reusable source catalogue

Library is not the same thing as the lib/ directory inside a Skill, and it is not automatically a remote registry.

The Demo may read from explicitly configured local Library roots. The model should be able to represent reusable assets such as:
- Schema bundles and OpenAPI source packages;
- published Capability / Callable contract packages;
- References and domain knowledge documents;
- Skill templates and examples.

A Library item has a source identity, source path/URI, content digest when available, and resource kind. The importer must preserve provenance. It must not treat a copied Capability contract as a Runtime grant or trust decision.

### 6.2 Two entry points, one import workflow

Both entry points invoke the same importer:
- Package Explorer title menu → **Import from Library** → choose target Skill.
- Skill Package context menu → **Import from Library** → target is preselected.

The workflow:
1. Select one or more Library resources.
2. Inspect kind, source, version/digest and included files.
3. Select target location within the Skill (for example schemas/ or references/); allowed destinations are resource-kind-specific.
4. Preview the complete file list, relative references and conflicts.
5. Choose an explicit conflict action: cancel, skip identical content, or replace the complete selected resource set after confirmation. No silent overwrite.
6. Stage and validate the complete import before publishing it to the Workspace.
7. Refresh Package Explorer and retain source/provenance metadata where the upstream resource format supports it.

The importer never executes Python, installs Python dependencies, runs tests or calls a Runtime.

### 6.3 Dependency boundary

A copied Schema/reference is an in-package resource. It is not automatically an external dependency.

A formal external Dependency Package / Snapshot remains owned by its publisher and authoritative dependency service. Package Explorer may display its identity and status, but it does not:
- create a parallel lock format;
- resolve arbitrary dependencies;
- modify immutable published package bytes;
- turn a source snapshot into a Capability Grant or Runtime Admission.

## 7. Schema import and Python generation

### 7.1 Import supported source formats

Demo scope:
- OpenAPI 3.x YAML/JSON;
- JSON Schema YAML/JSON;
- relative/local $ref closure.

Import must:
- preserve original source files and relative reference structure under the Skill's schemas/ directory;
- inspect OpenAPI operations, operationId, request/response schemas and reusable components;
- preview the selected source, closure, target paths and file conflicts;
- reject unresolved, unsupported, ambiguous or path-escaping references;
- avoid network fetching of remote references in the first Demo;
- stage all changes and publish them atomically at the package-operation level; no partial import on failure.

Schema parsing is not Capability discovery. An OpenAPI operation is not automatically a canonical Capability or Callable.

### 7.2 Three independent inputs to generation

The generator must keep three sources distinct:

| Input | What it establishes | What it cannot establish alone |
|---|---|---|
| OpenAPI / JSON Schema | Request/response fields, types, required values, operation structure and references | Business ordering, authorization, Runtime Capability identity or success |
| Authoritative Capability / Callable / Predicate catalog | Canonical IDs, argument names/types, effects, outputs and guarantees | The business workflow that should be composed |
| SKILL.md and References | Business intent, applicability, workflow order, branches, completion and failure/UNKNOWN policy | A missing or unpublished callable contract |

No Capability ID, callable, argument mapping or business transition may be invented from a Schema name or HTTP operation alone.

### 7.3 Target authoring syntax

The current normative candidate is [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16), not the earlier implementation syntax in PR #15.

The generator should target the PR #16 candidate surface, subject to its acceptance:
- top-level @node functions;
- unique entry inferred by validated control-flow analysis (no @node(entry=True));
- ctx.input under the canonical request Schema;
- result = ctx.use(C.CAPABILITY, ...) with AST assignment capture (no explicit bind=);
- canonical ctx.precondition(P.PREDICATE, ...) / ctx.postcondition(P.PREDICATE, ...);
- ordinary Python if / elif / else;
- immediate ctx.next(node_name);
- terminal ctx.succeed(), ctx.fail(reason), ctx.unknown(reason), ctx.stop();
- cross-Node references such as create_context.context.session_keys;
- the restricted AST grammar and dominance rules in PR #16, including immediate control-transfer semantics and a proven successful-call path before reading output fields.

The v0.1 candidate does not expose @procedure, @check, explicit bind=, a separate Graph DSL, goto(), author-written return, handwritten Evidence maps or dynamic Node registration. Constructs such as try/finally, except, with and async are outside the accepted candidate grammar and must not be generated.

Do not generate PR #15 prototype-only @node(entry=True), explicit bind= or node_name.bind_name.field syntax as if it were the v0.1 contract.

### 7.4 Fixed Procedure path: proposed and evidence-based

There is a real prior package example in [ca-runtime-next PR #9](https://github.com/odango-chan/ca-runtime-next/pull/9):
examples/skills/establish-pdu-session-mas/scripts/procedure.py.

That example also contains SKILL.md, schemas/, references/, scripts/contract.py, scripts/when.py and tests. PR #9 was closed without merge and uses an earlier @procedure / @check authoring API. It is evidence for a useful package path, **not** the current v0.1 authoring contract.

For the Package Explorer Demo, use **scripts/procedure.py as the proposed fixed deterministic Procedure path**. Do not scan arbitrary Python files or guess a root-level procedure.py. Record this path for acceptance in the central Skill/Runtime package contract before calling it frozen. Do not require scripts/contract.py, scripts/when.py or procedure.pyi for the new v0.1 package: PR #16 does not define those files, and PR #15 explicitly does not generate .pyi.

### 7.5 Generation behavior

From Schema alone:
- generate an operation/type inventory and typed authoring hints;
- create a clearly marked Procedure candidate/template only if the user chooses the relevant operation(s);
- leave unresolved Capability and Predicate bindings as visible TODO diagnostics;
- do not fabricate executable calls or business branches.

When authoritative contracts and business references are supplied:
- map selected operations to canonical Capability/Callable IDs;
- map parameters only where names/types/semantics are demonstrably compatible;
- create candidate Nodes and data references;
- preserve user-confirmed ordering and branches;
- run the v0.1 static validation when an accepted validator is available.

The generator must not claim a successful Runtime run. It must never execute generated Python during import or generation.

## 8. Demo plan and acceptance

### 8.1 Demo vertical slice

1. A TypeScript-only, independently packaged VS Code Extension with a custom Activity Bar container.
2. A read-only Skills TreeView that coexists with native Files Explorer.
3. Explicit Skill-root selection/configuration and a small sample workspace fixture.
4. New Skill from Template at package level.
5. Library import available from both title menu and Skill context menu.
6. OpenAPI / JSON Schema import with local-reference validation and safe staging.
7. Schema-to-Python candidate generation at the proposed scripts/procedure.py path, using PR #16 syntax candidate.
8. A MAS Create generation fixture based on the 16-Node / 15-call behavior sample.

### 8.2 Source fixtures and evidence

- **Latest runtime implementation prototype:** [ca-runtime-next PR #15](https://github.com/odango-chan/ca-runtime-next/pull/15), branch feat/node-runtime-slice-20261209, head 11d94f3d12560a104a5e063bc50e547bddac30f5. Its tests/test_mas_create_node_flow.py contains the 16-Node MAS Create / 15 Capability-call Fake Host fixture. It is a test fixture, not a standalone Skill Package and not real Owner/Provider E2E evidence.
- **Current authoring design candidate:** [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16), documentation-only Draft. It deliberately differs from PR #15's implementation syntax.
- **Historical package layout precedent:** [ca-runtime-next PR #9](https://github.com/odango-chan/ca-runtime-next/pull/9), closed without merge. Its scripts/procedure.py location is adopted as the Demo's proposed path, pending central contract acceptance.
- **YAML source of truth:** [ca-skills PR #105](https://github.com/odango-chan/ca-skills/pull/105), an active CA-SL 1.6.0 YAML-only migration. It uses assurance/procedure.yaml and explicitly does not contain a Python Procedure.

### 8.3 Acceptance criteria

- TypeScript source and tests; typecheck, lint and unit tests pass.
- Independent VSIX can be installed in Windows VS Code Desktop.
- Package Explorer has its own Activity Bar icon/container; native Files remains available and independently usable.
- The Package Explorer TreeView is read-only; native editor edits and saves still work.
- Package/file rows open in the central editor; Reveal in Files resolves the same physical URI.
- Title menu and Skill context menu both open the same Library importer.
- Library import and Schema import preview targets/conflicts and never leave partial output.
- OpenAPI/JSON Schema import preserves local references and rejects unsafe/unresolved paths.
- Generated procedure.py follows the PR #16 candidate grammar, with explicit unresolved binding diagnostics.
- MAS fixture checks Node order, Capability identities, argument mapping, branch/transfer behavior and cross-Node dataflow. The fixture is not represented as a live Owner/Provider test.
- No generated Python is executed automatically.
- No DSH dependency, Core bridge, remote session, package manager, dependency resolver, invented lock, fake BuildResult or Runtime readiness claim.

## 9. Formal product landing after Demo

After the Demo is reviewed and its UX/data model are accepted:

1. Port the proven old YAML Package Explorer behavior into the new TypeScript extension: package inventory/grouping, dependency projection, Build Artifact projection, navigation and tests. Port behavior and tests, not old JavaScript source or obsolete CA-SL lock/compiler semantics.
2. Add the Python-native package adapter and Schema-to-Python authoring workflow based on the accepted ca-runtime-next contract.
3. Keep one Package Explorer and one workspace source of truth. YAML and Python may have internal format adapters; do not create two Explorers or silently convert between formats.

## 10. Explicit non-goals

- DSH Client Plugin, DSH Core, DSH Session/Profile, DSH Workspace Bridge or DSH-specific configuration.
- Replacing or hiding native Files Explorer.
- Arbitrary per-file/folder CRUD in the Package Explorer tree for v1.
- Generic Python package/environment management (pip/uv).
- Remote registry / Marketplace / generic dependency resolver.
- Invented Capability or Predicate identities, business workflow or runtime evidence.
- Automatically executing generated Python.
- Treating PR #15 prototype syntax as the PR #16 authoring contract.
- Treating the closed PR #9 package example as a frozen v0.1 package contract.
