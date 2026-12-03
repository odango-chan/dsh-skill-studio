# CA Author on GitHub Pages

The preview uses DSH's experimental Web Worker runtime and VFS packer at `841f76d3c51966375ebed9b25512ebce4ac02079`. CI builds the pinned upstream preview, then adds the existing CA Author Cordis rows and packages to the Worker image and adds a sample to the upstream workspace fixture. The upstream repository is used as a build dependency.

CI serves the result as static files under `/dsh-skill-studio/`. Chromium must fetch the Worker image and sample overlay, then select the sample workspace session, open CA Author, and compare the displayed `SKILL.md` with the sample source. The preview uses the upstream keyless mock profile.

The workflow uploads the static directory as the `ca-author-pages` artifact after the browser check. Once the workflow is on `main` and the repository's Pages publishing source is GitHub Actions, a manual run from `main` can deploy the artifact using the `github-pages` environment.

This slice shows one sample `SKILL.md` from the selected session using DSH's read-only Workspace Files interface. Editing, reload persistence, native Agent file changes and real model calls have separate acceptance work in Issue #3.
