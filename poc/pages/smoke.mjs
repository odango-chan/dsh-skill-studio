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
  const showcase = page.locator('[data-row-key="session:preview-showcase"]');
  await showcase.waitFor({ timeout: 45000 });
  await showcase.click();
  await page.waitForFunction(
    () => document.querySelector('[data-row-key="session:preview-showcase"]')?.getAttribute('aria-selected') === 'true',
    undefined,
    { timeout: 15000 },
  );
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'CA Author', exact: true }).click({ timeout: 45000 });
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor();

  await page.waitForFunction(
    () => Boolean(
      document.querySelector('[aria-label="SKILL.md source"]')
      || document.querySelector('[role="alert"]')
      || [...document.querySelectorAll('p')].some(node =>
        node.textContent === 'Open a DSH workspace session to view the sample Skill.'),
    ),
    undefined,
    { timeout: 15000 },
  ).catch(() => undefined);

  const panelState = await page.evaluate(() => ({
    source: document.querySelector('[aria-label="SKILL.md source"]')?.textContent ?? null,
    error: document.querySelector('[role="alert"]')?.textContent ?? null,
    noSession: [...document.querySelectorAll('p')].some(node =>
      node.textContent === 'Open a DSH workspace session to view the sample Skill.'),
    panelText: document.body.innerText.slice(-2000),
  }));
  if (panelState.source === null) {
    throw new Error('CA Author did not display SKILL.md: ' + JSON.stringify(panelState));
  }

  const expected = await readFile(new URL('./sample/.agents/skills/ca-author-echo/SKILL.md', import.meta.url), 'utf8');
  assert.equal(panelState.source, expected.replaceAll('\r\n', '\n').replace(/\n$/, ''));
  console.log('CA Author displayed the exact SKILL.md from the selected DSH workspace session.');
} finally {
  await browser.close();
}
