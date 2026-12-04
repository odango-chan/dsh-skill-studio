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
  previewFixtures, profileRoster,
} = await import(pathToFileURL(join(packer, 'src/repository.ts')).href);
const { collectModuleNames, packVfsImage, packVfsOverlay } = await import(
  pathToFileURL(join(packer, 'src/pack.ts')).href
);

const source = join(project, 'poc/ca-author');
const workspaces = indexWorkspacePackages(dsh);
// The legacy CA author Host still supplies the bundled authoring Skill.
// The product Client is packaged separately below; do not load two Studio panels.
for (const role of ['host']) {
  const sourcePackage = join(source, role);
  const packageDir = join(staging, role);
  await mkdir(join(packageDir, 'lib'), { recursive: true });
  const manifest = JSON.parse(await readFile(join(sourcePackage, 'package.json'), 'utf8'));
  manifest.exports['.'] = './lib/index.js';
  await cp(join(sourcePackage, 'index.js'), join(packageDir, 'lib/index.js'));
  if (role === 'host') {
    manifest.files = ['lib/index.js', 'skills/**'];
    await cp(join(sourcePackage, 'skills'), join(packageDir, 'skills'), { recursive: true });
  }
  if (role === 'client') {
    manifest.exports['./client'] = './lib/client.js';
    await cp(join(sourcePackage, 'client.js'), join(packageDir, 'lib/client.js'));
  }
  await writeFile(join(packageDir, 'package.json'), JSON.stringify(manifest));
  workspaces.set(manifest.name, packageDir);
}

// Pack the installable TypeScript Studio Bundle built by pnpm build.
// Keep the exact package exports and client module envelope tested in PR #8.
const studioSource = join(project, 'packages/skill-studio');
const studioDir = join(staging, 'skill-studio');
await mkdir(studioDir, { recursive: true });
for (const item of ['package.json', 'cordis.patch.yml', 'icon.svg']) {
  await cp(join(studioSource, item), join(studioDir, item));
}
for (const item of ['dist', 'locale']) {
  await cp(join(studioSource, item), join(studioDir, item), { recursive: true });
}
const studioManifest = JSON.parse(await readFile(join(studioDir, 'package.json'), 'utf8'));
const clientBuilt = await readFile(join(studioDir, 'dist/client.js'), 'utf8');
if (!clientBuilt.includes('window.__ModuleLoader__.load(') ||
    !clientBuilt.includes(studioManifest.name)) {
  throw new Error('The built Studio Client bundle is missing or invalid');
}
workspaces.set(studioManifest.name, studioDir);

const profile = 'web';
const authorPatch = loadOverlayPatches('ca-author-pages', join(source, 'bundle/cordis.patch.yml'))
  .map(patch => 'insert' in patch && Array.isArray(patch.insert)
    ? { ...patch, insert: patch.insert.filter(entry => entry.id !== 'skill-studio-poc-client') }
    : patch);
const studioPatch = loadOverlayPatches('skill-studio-pages', join(studioSource, 'cordis.patch.yml'));
const combinedPatch = [...authorPatch, ...studioPatch];
const roster = new Set(profileRoster(dsh, profile).roster);
collectModuleNames(combinedPatch, roster);
const packed = packVfsImage({
  profile,
  roster: [...roster],
  installation: installationManifest(dsh),
  workspaces,
  resolveFrom: dsh,
  configTrees: configTrees(dsh),
  homePatch: [...platformHomePatch(dsh, profile), ...combinedPatch],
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
console.log('Packed the current TypeScript SKILL Studio Bundle, CA authoring Host/Skill, preset and sample overlay.');
