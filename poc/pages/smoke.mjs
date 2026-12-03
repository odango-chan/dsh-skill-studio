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
  const overlay = page.waitForResponse((response) => response.url().endsWith('/fixtures/ca-author.tar.gz'));
  const checked = Promise.all([image, overlay]);
  const [base, sample] = await Promise.all([checked, page.goto(url)]).then(([responses]) => responses);
  if (!base.ok() || !sample.ok()) throw new Error('The Worker image or sample overlay failed to load');

  await page.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 45000 });
  await page.getByRole('tree', { name: 'Sessions' })
    .getByRole('treeitem')
    .filter({ hasText: 'WebWorker Preview Showcase' })
    .click({ timeout: 45000 });
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'CA Author', exact: true }).click({ timeout: 45000 });
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor();
  const source = page.getByLabel('SKILL.md source', { exact: true });
  await source.waitFor({ timeout: 30000 });
  const expected = await readFile(new URL('./sample/.agents/skills/ca-author-echo/SKILL.md', import.meta.url), 'utf8');
  assert.equal(await source.textContent(), expected.replaceAll('\r\n', '\n').replace(/\n$/, ''));
  console.log('CA Author displayed the exact SKILL.md from the selected DSH workspace session.');
} finally {
  await browser.close();
}
