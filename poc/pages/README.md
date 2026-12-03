# SKILL Studio on GitHub Pages

The preview uses DSH's experimental Web Worker runtime and VFS packer at `9c2670d3bce5275e0d1610272958121af87787bb`. CI builds the pinned upstream preview, then adds the SKILL Studio Bundle and CA Agent Preset to the Worker image and overlays a sample Workspace. The upstream repository is used as a build dependency; no DSH source is modified.

SKILL Studio discovers `SKILL.md` files by recursively walking DSH `workspaceFiles.list` directory listings, including hidden directories and files ignored by `.gitignore`. It reads frontmatter for the Skill list, walks the selected Skill directory for related files, and reads selected text files through the bounded, paginated Workspace Files Remote. This avoids the ripgrep subprocess dependency that is unavailable in the browser-only Worker runtime. It does not write to the Workspace. The browser acceptance opens the selected native Session, discovers two Skills (one deliberately ignored by `.gitignore`), then compares the displayed `SKILL.md`, `procedure.py`, and resource file with their source files.

The preview also packs the CA Agent Preset and its `ca-skill-author` Skill into the same Worker image. The native DSH Profile smoke separately verifies that CA appears in the Agent Preset roster.

CI serves the result as static files under `/dsh-skill-studio/`. The preview uses the upstream keyless mock profile. The workflow uploads the static directory as the `skill-studio-pages` artifact after the browser check. The workflow is now on `main`; manual main run [#47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788) completed the Preview, Pages Artifact and Deploy jobs successfully. The deployed site is a static DSH Web Worker preview, not a Hosted DSH Web service.

This is a read-only Skill discovery and browsing slice. Full Workspace Package Explorer, editable source buffers, reload persistence, live model-driven Agent file changes, Python language services, and real Runtime execution have separate acceptance work in Issue #3. Issue #3 remains open.
