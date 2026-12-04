# Browser review of the official SKILL Studio Bundle

`.github/workflows/pages.yml` builds `packages/skill-studio/` with `pnpm verify`. The Bundle exports `lib/host.js` and `lib/client.js`, the only compiled entries used by the native plugin and the static DSH Web Worker packer. The Worker preview is built with `tools/pages/pack.mjs` and `examples/workspace/`.

On PRs, the workflow runs TypeScript checks, the bundled CA preset and Skill integration, Worker packing, browser smoke and native install/uninstall smoke; it never deploys a PR. Pushes to `main` deploy only after the checks succeed. Browser URL: https://odango-chan.github.io/dsh-skill-studio/.

Pages runs a static, keyless DSH Web Worker preview. It is not a Hosted DSH service, and does not execute user Python or provide a real model-powered authoring Session.
