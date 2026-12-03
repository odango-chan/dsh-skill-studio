# SKILL Studio + CA Agent Preset POC

This slice of Issue #3 keeps **SKILL Studio** as the product and DSH sidebar panel. **CA** is a DSH Agent Preset for AI-assisted Skill authoring; it is not a second panel, a separate Agent runtime, or a replacement for the Studio file browser.

Use DSH `841f76d3c51966375ebed9b25512ebce4ac02079` (`0.2.3-alpha.3`). From `poc/ca-author`, run:

```sh
node --test panel.test.mjs
npm install --prefix bundle --offline --ignore-scripts --no-package-lock --install-links
npm pack ./bundle --offline
```

The Bundle contributes:
- one **SKILL Studio** Client panel and its Host lifecycle package;
- a **CA 模式** Agent Preset using DSH's native file, terminal, Skill, and permission tools;
- the bundled `ca-skill-author` Skill, which describes deterministic and dynamic authoring paths and the package's internal layers.

The CA preset is listed by DSH's native Agent Preset registry and appears in Settings → Agent presets. It does not replace Standard or Creator, and it does not add a second Studio panel.

The Studio panel currently demonstrates read-only Skill discovery and source reading through DSH's native `workspaceFiles.list` and `workspaceFiles.read` Remotes. It is not yet the complete Workspace Package Explorer or editable two-pane source workbench. The [Pages POC](../pages/README.md) uses the same Host and Client packages in the browser Worker and remains read-only.

The native smoke test installs the external Bundle in an isolated DSH Web Profile, waits for the first-run notice to close, verifies the Studio panel and CA preset, then uninstalls the Bundle and checks Host disposal. It does not yet prove live model-driven authoring, Workspace edits, editor synchronization, or Runtime execution. Those remain separate acceptance work in Issue #3.
