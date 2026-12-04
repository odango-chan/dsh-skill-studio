# SKILL Studio · TypeScript Client

This directory is the installable DeepSeek Harness Bundle for the first formal
SKILL Studio client. It is a **read-only browser**: real Workspace source in the
left column, the same file rendered safely as Markdown (or useful read-only
information) in the right column, and package-relative reference navigation
over the native Workspace Files service.

## What this version does

- Registers one left-navigation entry (`sidebar.panellist`) and one keyed
  `main` panel through the public DSH Slot API. Clicking the entry reopens the
  same panel; uninstall removes both.
- Binds the panel to the **current Session's Workspace root**. Paths, source,
  preview, and history are keyed by session + root + relative path + read
  version, and every read is abortable and token-checked so a late answer can
  never replace a newer selection.
- Uses the native `sidebar.files.tree` Component Factory for the Workspace file
  popover, and the native Workspace Files Remote for listing and paged reads.
- Renders Markdown with a small dependency-free React renderer: raw HTML is
  never parsed or injected, unsafe link schemes are refused, and relative
  links resolve from the current document's directory after Workspace
  containment checks.
- Keeps the main editing area to **Source | Preview** only, with a keyboard and
  pointer adjustable divider.

The one official Bundle also ships the CA Agent Preset and\n`skills/ca-skill-author/SKILL.md`. Build artifacts use DSH's `lib/`\nconvention for both native installations and the Pages Worker packer.\n\nOut of scope for this version: source editing and saving, schema import,
Python LSP, model generation, Runtime execution, Procedure promotion.

## Build and install

From the repository root:

```sh
corepack enable
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

The Bundle is this package directory:

```text
packages/skill-studio
```

Install it in the running DSH profile through **Plugins → Add plugin** with the
absolute package directory, or through the plugin manager. The profile links
the checkout, so rebuild and restart/reload DSH after changing the Client
artifact.

Development requirements: Node 24 (`>=22`), pnpm 11. The Bundle has no runtime
dependencies; React comes from the DSH page module table.

## Documentation

- [`docs/DETAIL.md`](docs/DETAIL.md) — supported syntax, DSH extension points,
  the fixed-version boundary between global main panels and native document preview, verification evidence, and
  limitations.
- [`../../docs/evidence/README.md`](../../docs/evidence/README.md) — the
  browser acceptance record and screenshots.
