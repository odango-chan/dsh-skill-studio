import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [browserTools, url] = process.argv.slice(2);
if (!browserTools || !url) throw new Error('Usage: smoke.mjs <browser tools directory> <preview URL>');
const { chromium } = createRequire(resolve(browserTools, 'package.json'))('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'en-US' });
  page.on('pageerror', (error) => console.error(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      console.error(message.text().slice(0, 500));
    }
  });
  const image = page.waitForResponse((response) => response.url().endsWith('/vfs-image.tar.gz'));
  const overlay = page.waitForResponse((response) => response.url().endsWith('/fixtures/skill-studio.tar.gz'));
  const checked = Promise.all([image, overlay]);
  const [base, sample] = await Promise.all([checked, page.goto(url)]).then(([responses]) => responses);
  if (!base.ok() || !sample.ok()) throw new Error('The Worker image or sample overlay failed to load');

  const welcome = page.getByRole('dialog', { name: 'Preview Notice', exact: true });
  await welcome.waitFor({ state: 'visible', timeout: 45000 });
  await welcome.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 30000 });
  await welcome.waitFor({ state: 'detached', timeout: 30000 });
  await page.getByRole('button', { name: 'Add API Key', exact: true }).click({ timeout: 30000 });
  const configureLater = page.getByRole('button', { name: 'Configure later', exact: true });
  await configureLater.waitFor({ timeout: 30000 });
  const apiKeyDialog = page.getByRole('dialog');
  await configureLater.click();
  // The modal's mask remains a pointer-event surface during its exit transition.
  await apiKeyDialog.waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('[role="presentation"] > [aria-hidden="true"]').waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('[data-composer-input][data-placeholder="Describe what you want to build, / commands, @ files or sessions"]')
    .waitFor({ timeout: 30000 });
  await page.waitForFunction(() => {
    const root = document.getElementById('root');
    return root !== null && !root.inert;
  }, undefined, { timeout: 30000 });
  const showcase = page.locator('[data-row-key="session:preview-showcase"]');
  await showcase.waitFor({ timeout: 45000 });
  await showcase.click();
  await page.waitForFunction(
    () => document.querySelector('[data-row-key="session:preview-showcase"]')?.getAttribute('aria-selected') === 'true',
    undefined,
    { timeout: 15000 },
  );

  // Pages must exercise the same TypeScript Bundle as the Host acceptance, not the old POC.
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).click({ timeout: 45000 });
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor({ timeout: 30000 });
  const entry = page.locator('[data-skill-studio-home]');
  await entry.waitFor({ timeout: 30000 });

  const echo = '.agents/skills/ca-author-echo/SKILL.md';
  const skill = page.locator('[data-skill-path="' + echo + '"]');
  await skill.waitFor({ timeout: 45000 });
  await skill.click();

  // Source is the native right-Sidebar CodeMirror tab; Preview is DSH's Document Preview tab.
  await page.locator('[data-skill-studio-source]').waitFor({ timeout: 45000 });
  await page.locator('.cm-content').first().waitFor({ timeout: 45000 });
  const expected = (await readFile(new URL('../../examples/workspace/.agents/skills/ca-author-echo/SKILL.md', import.meta.url), 'utf8')).trimEnd();
  await page.waitForFunction(
    (needle) => (document.querySelector('[data-skill-studio-source]')?.textContent ?? '').includes(needle),
    'CA Author Echo',
    { timeout: 45000 },
  );
  const preview = page.locator('[data-document-markdown]').first();
  await preview.waitFor({ timeout: 45000 });
  const previewText = (await preview.innerText()).trim();
  assert.ok(previewText.includes('CA Author Echo'), 'Document Preview must render the opened SKILL.md');
  assert.ok(expected.includes('Authoring contract'), 'The sample SKILL.md used by the smoke must carry the fenced examples');
  assert.equal(await page.locator('[data-dockkit-pane]').count(), 2, 'Studio must keep exactly two native panes');
  assert.equal(
    await page.getByRole('button', { name: /^(Show|Hide) file tree$/ }).count(),
    1,
    'Only the official Preview pane should expose the Workspace file-tree toggle',
  );
  const fullscreen = page.locator('[data-sidebar-right-panel="fullscreen"]');
  assert.equal(await fullscreen.count(), 0, 'Opening a Skill must not force the right Sidebar into fullscreen');
  await page.getByRole('button', { name: 'Expand Studio', exact: true }).click();
  await fullscreen.waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-sidebar-right-panel="fullscreen"]').length === 0);
  console.log('Current native SKILL Studio Bundle: entry, Source, official Preview, default docked mode and explicit fullscreen action PASS.');
} finally {
  await browser.close();
}
