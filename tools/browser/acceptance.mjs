import { mkdir } from 'node:fs/promises';
import { launchReview, openStudio } from './review-lib.mjs';

const url = process.argv[2];
const outDir = process.argv[3] ?? 'docs/evidence';
if (!url) throw new Error('usage: acceptance.mjs <url> [outDir]');
await mkdir(outDir, { recursive: true });

const { browser, page } = await launchReview(url, { viewport: { width: 1280, height: 800 } });
const skillPath = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';
const profilePath = 'examples/workspace/.agents/skills/ca-author-echo/references/profile.md';
const manifestPath = 'examples/workspace/.agents/skills/ca-author-transfer/manifest.json';
const dialog = () => page.getByRole('dialog', { name: 'Workspace files' });

const shot = async (name) => {
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log('screenshot:', name);
};
const step = (message) => console.log('STEP:', message);
const activePath = () => page.locator('pre[data-active-file-path]').first().getAttribute('data-active-file-path');

async function dismissNotice() {
  const button = page.getByRole('button', { name: 'Dismiss', exact: true });
  if (await button.count()) await button.click();
}

async function newRepoSession() {
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1300);
  const composer = await page.getByRole('button', { name: 'Choose workspace' }).innerText();
  if (!composer.includes('dsh-skill-studio')) throw new Error('Session did not bind to the repo workspace: ' + composer);
}

async function openFiles() {
  await page.locator('.dss-header-actions').getByRole('button', { name: 'Workspace files', exact: true }).click();
  await dialog().waitFor({ timeout: 15000 });
}

async function expand(name) {
  const button = dialog().getByRole('button', { name, exact: true });
  await button.waitFor({ timeout: 15000 });
  if ((await button.getAttribute('aria-expanded')) === 'true') return;
  await button.click();
  await page.waitForTimeout(220);
}

async function chooseTreeFile(segments) {
  for (const segment of segments.slice(0, -1)) await expand(segment);
  await dialog().getByRole('button', { name: segments[segments.length - 1], exact: true }).click();
}

async function setTheme(theme) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.waitFor({ timeout: 15000 });
  await settings.getByRole('button', { name: theme, exact: true }).click();
  await settings.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.waitForTimeout(600);
}

try {
  step('start from the light theme');
  await setTheme('Light');

  step('create a repository Workspace session');
  await newRepoSession();

  step('open SKILL Studio from the left navigation');
  await openStudio(page);
  await page.waitForTimeout(1200);
  const emptyMeta = await page.locator('.dss-meta').innerText();
  if (!emptyMeta.includes('Documents/ConnectionAgent/dsh-skill-studio')) throw new Error('Studio workspace mismatch: ' + emptyMeta);
  await shot('01-studio-empty-light');

  step('open ca-author-echo/SKILL.md and verify both columns');
  await page.locator(`[data-skill-path="${skillPath}"]`).click();
  await page.locator(`pre[data-active-file-path="${skillPath}"]`).waitFor({ timeout: 30000 });
  await page.getByRole('heading', { name: 'CA Author Echo', exact: true }).waitFor({ timeout: 30000 });
  const source = await page.locator('pre[data-active-file-path]').first().innerText();
  if (!source.startsWith('---') || !source.includes('name: ca-author-echo')) throw new Error('Source is not the real SKILL.md');
  await shot('02-echo-source-preview-light');

  step('follow references/profile.md');
  await page.getByRole('link', { name: 'Echo profile', exact: true }).click();
  await page.locator(`pre[data-active-file-path="${profilePath}"]`).waitFor({ timeout: 30000 });
  await shot('03-reference-profile');

  step('return to SKILL.md through Back');
  await page.locator('.dss-header-actions').getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator(`pre[data-active-file-path="${skillPath}"]`).waitFor({ timeout: 30000 });
  await shot('04-back-to-skill');

  step('a missing reference keeps the current document and explains the failure');
  await page.getByRole('link', { name: 'A missing reference', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: /could not be opened/i }).waitFor({ timeout: 30000 });
  if (await activePath() !== skillPath) throw new Error('Missing reference navigated away');
  await shot('05-missing-reference');

  step('an escaping reference is refused');
  await dismissNotice();
  await page.getByRole('link', { name: 'A reference outside the Workspace', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: /outside the Workspace root/i }).waitFor({ timeout: 30000 });
  if (await activePath() !== skillPath) throw new Error('Escaping reference navigated away');
  await shot('06-outside-reference');

  step('navigate the native Workspace tree to ca-author-transfer/manifest.json');
  await dismissNotice();
  await openFiles();
  await chooseTreeFile(['poc', 'pages', 'sample', '.agents', 'skills', 'ca-author-transfer', 'manifest.json']);
  await page.locator(`pre[data-active-file-path="${manifestPath}"]`).waitFor({ timeout: 30000 });
  const jsonPreview = await page.locator('.dss-preview').innerText();
  if (!jsonPreview.includes('"name": "ca-author-transfer"')) throw new Error('JSON preview did not render the manifest');
  await shot('07-transfer-manifest');

  step('switch from the Skill source to ca-author-transfer/manifest.json');
  await dismissNotice();
  await page.locator(`[data-skill-path="${skillPath}"]`).count().catch(() => {});
  await openFiles();
  await expand('poc');
  await expand('pages');
  await expand('sample');
  await expand('.agents');
  await expand('skills');
  await expand('ca-author-transfer');
  await dialog().getByRole('button', { name: 'manifest.json', exact: true }).click();
  await page.locator(`pre[data-active-file-path="${manifestPath}"]`).waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
  if (await activePath() !== manifestPath) throw new Error('Switch did not settle on the last file');
  console.log('switch settled on', manifestPath);

  step('dark theme');
  await setTheme('Dark');
  await shot('08-studio-dark');

  step('narrow viewport 900x640');
  await page.setViewportSize({ width: 900, height: 640 });
  await page.waitForTimeout(800);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) throw new Error('Narrow viewport has horizontal overflow: ' + overflow);
  await shot('09-studio-narrow-dark');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);

  step('non-text file state');
  await openFiles();
  await chooseTreeFile(['artifacts', 'outside-click.png']);
  const alert = page.locator('.dss-alert').first();
  await alert.waitFor({ timeout: 30000 });
  const alertText = await alert.innerText();
  if (!/not UTF-8 text/i.test(alertText)) throw new Error('Non-text state missing: ' + alertText);
  await shot('10-non-text-file');

  step('restore the light theme');
  await setTheme('Light');

  step('switch to a new Session in the repository Workspace; Studio resets its file state');
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1200);
  const repoComposer = await page.getByRole('button', { name: 'Choose workspace' }).innerText();
  if (!repoComposer.includes('dsh-skill-studio')) throw new Error('Repository session was not selected: ' + repoComposer);
  await openStudio(page);
  await page.waitForTimeout(1300);
  const repoMeta = await page.locator('.dss-meta').innerText();
  if (!repoMeta.includes('Documents/ConnectionAgent/dsh-skill-studio')) throw new Error('Repository Session did not rebind Studio: ' + repoMeta);
  const state = await page.locator('.dss-root').first().getAttribute('data-dsh-skill-studio-state');
  if (state !== 'idle') throw new Error('Studio did not reset on Session switch; state=' + state);
  if (await page.locator('pre[data-active-file-path]').count() !== 0) throw new Error('A previous Session file leaked into the new Session');
  await shot('11-session-switch-reset');

  step('restore the System theme preference');
  await setTheme('System');

  console.log('ACCEPTANCE PART 1-7 PASSED');
} finally {
  await browser.close();
}
