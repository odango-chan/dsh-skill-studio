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
  // Wait for both the dialog and that mask to leave before interacting with the Workspace.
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
  // Pages must exercise the same TypeScript Bundle as PR #8, not the old POC.
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).click({ timeout: 45000 });
  const studio = page.locator('[data-dsh-skill-studio]');
  await studio.waitFor({ timeout: 30000 });
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor();

  const echo = '.agents/skills/ca-author-echo/SKILL.md';
  const profile = '.agents/skills/ca-author-echo/references/profile.md';
  const transfer = '.agents/skills/ca-author-transfer/SKILL.md';

  const skill = page.locator('[data-skill-path="' + echo + '"]');
  await skill.waitFor({ timeout: 30000 });
  await page.locator('[data-skill-path="' + transfer + '"]').waitFor({ timeout: 30000 });
  await skill.click();
  const source = page.locator('pre[data-active-file-path="' + echo + '"]');
  await source.waitFor({ timeout: 30000 });
  await page.getByRole('heading', { name: 'CA Author Echo', exact: true }).waitFor({ timeout: 30000 });
  const actual = (await source.textContent())?.trimEnd();
  const expected = (await readFile(new URL('../../examples/workspace/.agents/skills/ca-author-echo/SKILL.md', import.meta.url), 'utf8')).trimEnd();
  assert.equal(actual, expected, 'Source must show the real current SKILL.md');
  await page.getByRole('link', { name: 'Echo profile', exact: true }).click();
  await page.locator('pre[data-active-file-path="' + profile + '"]').waitFor({ timeout: 30000 });
  await page.locator('.dss-header-actions').getByRole('button', { name: 'Back', exact: true }).click();
  await source.waitFor({ timeout: 30000 });
  console.log('Current TypeScript SKILL Studio Bundle: Source, Markdown Preview and relative reference navigation PASS.');
} finally {
  await browser.close();
}
