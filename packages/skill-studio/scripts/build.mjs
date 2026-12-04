// Build the installable bundle. The Client artifact is wrapped in the DSH
// dynamic-module envelope: React comes from the page module table, every other
// module is bundled, and the factory returns the plugin module object.
import { mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const PACKAGE_ID = '@odango-chan/dsh-skill-studio';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

await build({
  entryPoints: ['src/host/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/host.js',
  legalComments: 'none',
  logLevel: 'info',
});

const banner = `window.__ModuleLoader__.load({ id: ${JSON.stringify(PACKAGE_ID)}, factory(require) { const module = { exports: {} }; const exports = module.exports;`;
const footer = 'return module.exports; } });';

await build({
  entryPoints: ['src/client/index.tsx'],
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  outfile: 'dist/client.js',
  external: ['react'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  legalComments: 'none',
  banner: { js: banner },
  footer: { js: footer },
  logLevel: 'info',
});
