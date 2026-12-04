// Pack the one official Studio Bundle into the pinned DSH Web Worker preview.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));
const dsh = process.argv[2] === undefined ? undefined : resolve(process.argv[2]);
if (!dsh) throw new Error('Usage: pack.mjs <DSH checkout>');
const packer = join(dsh, 'packages/experimental/webworker-packer');
const requirePacker = createRequire(join(packer, 'package.json'));
const { loadOverlayPatches } = await import(pathToFileURL(requirePacker.resolve('@deepseek-ai/dsh-app-boot')).href);
const { configTrees, indexWorkspacePackages, installationManifest, platformHomePatch, previewFixtures, profileRoster } =
  await import(pathToFileURL(join(packer, 'src/repository.ts')).href);
const { collectModuleNames, packVfsImage, packVfsOverlay } =
  await import(pathToFileURL(join(packer, 'src/pack.ts')).href);

const studio = join(project, 'packages/skill-studio');
const manifest = JSON.parse(await readFile(join(studio, 'package.json'), 'utf8'));
if (manifest.exports?.['.'] !== './lib/host.js' || manifest.exports?.['./client'] !== './lib/client.js') {
  throw new Error('DSH Bundle must export lib/host.js and lib/client.js');
}
const [host, client] = await Promise.all([
  readFile(join(studio, 'lib/host.js'), 'utf8'),
  readFile(join(studio, 'lib/client.js'), 'utf8'),
]);
if (!host.includes('apply') || !client.includes('window.__ModuleLoader__.load(') || !client.includes(manifest.name)) {
  throw new Error('Official Studio Bundle was not built correctly');
}
const workspaces = indexWorkspacePackages(dsh);
workspaces.set(manifest.name, studio);
const patch = loadOverlayPatches('skill-studio-pages', join(studio, 'cordis.patch.yml'));
const roster = new Set(profileRoster(dsh, 'web').roster);
collectModuleNames(patch, roster);
const packed = packVfsImage({
  profile: 'web', roster: [...roster],
  installation: installationManifest(dsh), workspaces, resolveFrom: dsh,
  configTrees: configTrees(dsh), homePatch: [...platformHomePatch(dsh, 'web'), ...patch],
});
if (packed.missing.length) throw new Error('Incomplete Worker image: ' + packed.missing.join(', '));
const output = join(dsh, 'apps/web/dist/preview');
await writeFile(join(output, 'vfs-image.tar.gz'), packed.image);
for (const archive of packed.lazyArchives) {
  const target = join(output, archive.name);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, archive.image);
}
const fixtureFile = join(output, 'fixtures.json');
const fixtures = JSON.parse(await readFile(fixtureFile, 'utf8'));
const base = fixtures.fixtures.find(f => f.id === previewFixtures(dsh)[0]?.id);
if (!base) throw new Error('Upstream fixture is missing');
const overlay = packVfsOverlay([{ mount: 'workspace', directory: join(project, 'examples/workspace') }]);
await writeFile(join(output, 'fixtures/skill-studio.tar.gz'), overlay.image);
fixtures.fixtures.unshift({
  id: 'skill-studio', label: 'SKILL Studio sample',
  description: 'Read-only Python Skill examples for browser UI review.',
  overlays: [...base.overlays, 'fixtures/skill-studio.tar.gz'],
});
fixtures.defaultFixture = 'skill-studio';
await writeFile(fixtureFile, JSON.stringify(fixtures, null, 2) + '\n');
console.log('Packed the single TypeScript Studio Bundle, CA preset/Skill and example Workspace.');
