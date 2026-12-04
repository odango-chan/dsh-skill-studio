import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchReview } from './review-lib.mjs';

/**
 * Browser evidence for the native SKILL Studio redesign.
 *
 * Usage: node native-evidence.mjs <isolated-dsh-web-url>
 * Writes docs/evidence/native-*.png and prints the observed facts.
 */
const url = process.argv[2];
if (!url) throw new Error('usage: native-evidence.mjs <url>');
const outDir = '../../docs/evidence';
await mkdir(outDir, { recursive: true });

const { browser, page } = await launchReview(url, { viewport: { width: 1280, height: 800 } });
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log('SHOT', name); };
const step = (m) => console.log('STEP', m);
const log = (label, value) => console.log(label, JSON.stringify(value));
const debugState = () => page.evaluate(() => window.__dshSkillStudio.controller.debugState());
const SKILL = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';
const waitOpened = async () => {
  await page.waitForFunction(() => {
    const status = window.__dshSkillStudio.controller.status.getSnapshot();
    return status.phase === 'opened' || status.phase === 'error';
  }, undefined, { timeout: 30000 });
};
const waitSourcePath = (suffix) => page.waitForFunction((value) => {
  const element = document.querySelector('[data-skill-studio-source]');
  return element !== null && (element.getAttribute('data-source-path') ?? '').endsWith(value);
}, suffix, { timeout: 20000 });
const rowByName = (name) => page.locator('[data-files-navigator-row]').getByRole('button', { name, exact: true }).first();
const ensureExpanded = async (name) => {
  const row = rowByName(name);
  await row.waitFor({ timeout: 20000 });
  if ((await row.getAttribute('aria-expanded')) === 'false') await row.click();
  await page.waitForTimeout(450);
};
const newRepoSession = async () => {
  await page.getByText('dsh-skill-studio', { exact: true }).first().hover();
  await page.waitForTimeout(300);
  await page.locator('[aria-label="New session in dsh-skill-studio"]').first().click({ force: true });
  await page.waitForTimeout(2200);
};

step('entry panel');
await newRepoSession();
await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'SKILL Studio', exact: true }).click();
await page.locator('[data-skill-path]').first().waitFor({ timeout: 30000 });
await shot('native-01-entry-light');
log('ENTRY SKILLS', await page.locator('[data-skill-path]').evaluateAll((els) => els.map((el) => el.getAttribute('data-skill-path'))));
log('ENTRY MARK SIZE', await page.locator('[data-skill-studio-home] .dss-mark').first().evaluate((el) => el.getAttribute('width')));

step('SKILL.md Source + official Preview');
await page.locator(`[data-skill-path="${SKILL}"]`).click();
await waitSourcePath('SKILL.md');
await page.locator('[data-document-markdown]').waitFor({ timeout: 20000 });
await page.waitForTimeout(1500);
await shot('native-02-skill-source-preview-light');
const panes = await page.locator('[data-dockkit-pane]').evaluateAll((els) => els.map((el) => {
  const rect = el.getBoundingClientRect();
  return { x: Math.round(rect.x), w: Math.round(rect.width) };
}).sort((a, b) => a.x - b.x));
assert.equal(panes.length, 2, 'Studio must render exactly two native panes');
log('PANES', panes);
assert.equal(
  await page.getByRole('button', { name: /^(Show|Hide) file tree$/ }).count(),
  1,
  'Only the official Preview pane should expose the Workspace file-tree toggle',
);
const fullscreen = page.locator('[data-sidebar-right-panel="fullscreen"]');
assert.equal(await fullscreen.count(), 0, 'Opening a Skill must keep the normal DSH shell visible');
log('FULLSCREEN ON OPEN', await fullscreen.count());
await page.getByRole('button', { name: 'Expand Studio', exact: true }).click();
await fullscreen.waitFor({ timeout: 15000 });
log('FULLSCREEN AFTER EXPLICIT ACTION', await fullscreen.count());
await shot('native-12-expanded-studio');
await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-sidebar-right-panel="fullscreen"]').length === 0);
log('FRONTMATTER', await page.locator('[data-document-frontmatter]').count(), 'MARKDOWN', await page.locator('[data-document-markdown]').count());
log('CODE FENCES IN PREVIEW', await page.locator('[data-document-markdown] pre').count());
log('RELATIVE LINKS IN PREVIEW', await page.evaluate(() => document.querySelectorAll('[data-document-markdown] a').length));
log('SOURCE HIGHLIGHT COLORS', await page.evaluate(() => {
  const colors = new Set();
  for (const span of document.querySelectorAll('.cm-content span')) {
    if ((span.textContent ?? '').trim() === '') continue;
    colors.add(getComputedStyle(span).color);
  }
  return [...colors];
}));

step('native workspace navigator');
await page.getByRole('button', { name: 'Show file tree' }).first().click();
await page.waitForTimeout(1000);
await shot('native-03-file-tree');

step('YAML');
await ensureExpanded('packages');
await ensureExpanded('skill-studio');
await rowByName('cordis.patch.yml').click();
await waitSourcePath('cordis.patch.yml');
await page.waitForTimeout(1800);
await shot('native-04-yaml');
log('YAML PREVIEW', (await page.locator('[data-textpreview-content]').first().innerText()).slice(0, 60));

step('Python through hidden entries');
const eye = page.getByRole('button', { name: 'Show hidden entries' }).first();
if (await eye.count()) await eye.click();
await page.waitForTimeout(800);
await ensureExpanded('examples');
await ensureExpanded('workspace');
await ensureExpanded('.agents');
await ensureExpanded('skills');
await ensureExpanded('ca-author-echo');
await ensureExpanded('scripts');
await rowByName('procedure.py').click();
await waitSourcePath('procedure.py');
await page.waitForTimeout(1800);
await shot('native-05-python');
log('PY PREVIEW', (await page.locator('[data-textpreview-content]').first().innerText()).slice(0, 80));

step('dark theme through the system preference');
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(1500);
await shot('native-06-dark');
log('DARK ATTR', await page.evaluate(() => document.body.getAttribute('data-ds-dark-theme')));
await page.emulateMedia({ colorScheme: 'light' });
await page.waitForTimeout(600);

step('900 x 640');
await page.setViewportSize({ width: 900, height: 640 });
await page.waitForTimeout(1500);
await shot('native-07-900x640');
log('PANES 900', await page.locator('[data-dockkit-pane]').evaluateAll((els) => els.map((el) => {
  const rect = el.getBoundingClientRect();
  return { x: Math.round(rect.x), w: Math.round(rect.width) };
}).sort((a, b) => a.x - b.x)));
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(800);

step('switch Session');
await page.getByText('Default workspace', { exact: true }).first().hover();
await page.waitForTimeout(300);
await page.locator('[aria-label="New session in Default workspace"]').first().click({ force: true });
await page.waitForTimeout(2000);
await shot('native-08-session-switch');
log('STUDIO SURFACES AFTER SWITCH', await page.locator('[data-skill-studio-source]').count());
log('LAYOUTS', (await debugState()).layouts.map((layout) => ({ sessionId: layout.sessionId, sourceAddress: layout.sourceAddress })));

await browser.close();


