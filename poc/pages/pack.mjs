import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));
const [dsh, staging] = process.argv.slice(2).map((arg) => resolve(arg));
if (!dsh || !staging) throw new Error('Usage: pack.mjs <DSH checkout> <pack staging directory>');

const packer = join(dsh, 'packages/experimental/webworker-packer');
const requirePacker = createRequire(join(packer, 'package.json'));
const { loadOverlayPatches } = await import(
  pathToFileURL(requirePacker.resolve('@deepseek-ai/dsh-app-boot')).href
);
const {
  configTrees, indexWorkspacePackages, installationManifest, platformHomePatch,
  previewFixtures, previewProfilePatch, profileRoster,
} = await import(pathToFileURL(join(packer, 'src/repository.ts')).href);
const { collectModuleNames, packVfsImage, packVfsOverlay } = await import(
  pathToFileURL(join(packer, 'src/pack.ts')).href
);

const source = join(project, 'poc/ca-author');
const workspaces = indexWorkspacePackages(dsh);
for (const role of ['host', 'client']) {
  const sourcePackage = join(source, role);
  const packageDir = join(staging, role);
  await mkdir(join(packageDir, 'lib'), { recursive: true });
  const manifest = JSON.parse(await readFile(join(sourcePackage, 'package.json'), 'utf8'));
  manifest.exports['.'] = './lib/index.js';
  await cp(join(sourcePackage, 'index.js'), join(packageDir, 'lib/index.js'));
  if (role === 'host') {
    await cp(join(sourcePackage, 'skills'), join(packageDir, 'skills'), { recursive: true });
  }
  if (role === 'client') {
    manifest.exports['./client'] = './lib/client.js';
    await cp(join(sourcePackage, 'client.js'), join(packageDir, 'lib/client.js'));
  }
  await writeFile(join(packageDir, 'package.json'), JSON.stringify(manifest));
  workspaces.set(manifest.name, packageDir);
}

const profile = 'web';
const authorPatch = loadOverlayPatches('ca-author-pages', join(source, 'bundle/cordis.patch.yml'));
const roster = new Set(profileRoster(dsh, profile).roster);
collectModuleNames(authorPatch, roster);
const packed = packVfsImage({
  profile,
  roster: [...roster],
  installation: installationManifest(dsh),
  workspaces,
  resolveFrom: dsh,
  configTrees: configTrees(dsh),
  homePatch: platformHomePatch(dsh, profile),
  profilePatch: [...previewProfilePatch(dsh, profile), ...authorPatch],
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
const baseFixture = previewFixtures(dsh)[0];
const base = fixtures.fixtures.find((fixture) => fixture.id === baseFixture?.id);
if (!base) throw new Error('The upstream workspace fixture is missing');
const sample = packVfsOverlay([{ mount: 'workspace', directory: join(project, 'poc/pages/sample') }]);
await writeFile(join(output, 'fixtures/ca-author.tar.gz'), sample.image);
fixtures.fixtures.unshift({
  id: 'ca-author',
  label: 'SKILL Studio sample',
  description: 'A sample Python Skill in the browser workspace.',
  overlays: [...base.overlays, 'fixtures/ca-author.tar.gz'],
});
fixtures.defaultFixture = 'ca-author';
await writeFile(fixtureFile, JSON.stringify(fixtures, null, 2) + '\n');
console.log('Packed SKILL Studio Host, Client, CA preset, authoring Skill and sample overlay.');
