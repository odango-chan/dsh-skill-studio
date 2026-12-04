// Build the installable bundle. The Client artifact is wrapped in the DSH
// dynamic-module envelope: React comes from the page module table, every other
// module is bundled, and the factory returns the plugin module object.
//
// The esbuild JavaScript API spawns its native binary with piped stdio, which
// the DSH Windows file sandbox denies (EPERM). The CLI wrapper spawns it with
// inherited stdio instead, so this build drives the wrapper through execFileSync.
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const PACKAGE_ID = '@odango-chan/dsh-skill-studio';
const esbuildBin = fileURLToPath(new URL('../node_modules/esbuild/bin/esbuild', import.meta.url));

function esbuild(args) {
  execFileSync(process.execPath, [esbuildBin, ...args], { stdio: 'inherit' });
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

esbuild([
  'src/host/index.ts',
  '--bundle',
  '--platform=node',
  '--format=esm',
  '--target=node22',
  '--outfile=dist/host.js',
  '--legal-comments=none',
  '--log-level=info',
]);

const banner = `window.__ModuleLoader__.load({ id: ${JSON.stringify(PACKAGE_ID)}, factory(require) { const module = { exports: {} }; const exports = module.exports;`;
const footer = 'return module.exports; } });';

esbuild([
  'src/client/index.tsx',
  '--bundle',
  '--platform=browser',
  '--format=cjs',
  '--target=es2022',
  '--outfile=dist/client.js',
  '--external:react',
  '--jsx=transform',
  '--jsx-factory=React.createElement',
  '--jsx-fragment=React.Fragment',
  '--legal-comments=none',
  `--banner:js=${banner}`,
  `--footer:js=${footer}`,
  '--log-level=info',
]);
