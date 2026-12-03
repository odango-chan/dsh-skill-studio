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
  await page.getByRole('heading', { name: 'Skills', exact: true }).waitFor();

  const echoSkillPath = '.agents/skills/ca-author-echo/SKILL.md';
  const transferSkillPath = '.agents/skills/ca-author-transfer/SKILL.md';
  const echoProcedurePath = '.agents/skills/ca-author-echo/scripts/procedure.py';
  const transferManifestPath = '.agents/skills/ca-author-transfer/resources/manifest.json';

  await page.waitForTimeout(1500);
  console.log('CA Author panel text:', (await page.locator('body').innerText()).slice(-2500));
  await page.locator('[data-skill-path="' + echoSkillPath + '"]').waitFor({ timeout: 30000 });
  await page.locator('[data-skill-path="' + transferSkillPath + '"]').waitFor({ timeout: 30000 });
  assert.ok(await page.locator('[data-skill-path]').count() >= 2);

  async function assertDisplayed(path, expectedPath) {
    await page.waitForFunction(
      (expected) => document.querySelector('[aria-label="Skill file source"]')?.getAttribute('data-active-file-path') === expected,
      path,
      { timeout: 30000 },
    );
    const actual = await page.locator('[aria-label="Skill file source"]').textContent();
    const expected = await readFile(new URL(expectedPath, import.meta.url), 'utf8');
    assert.equal(actual, expected.replaceAll('\r\n', '\n').replace(/\n$/, ''));
  }

  await page.locator('[data-skill-path="' + echoSkillPath + '"]').click();
  await assertDisplayed(echoSkillPath, './sample/.agents/skills/ca-author-echo/SKILL.md');
  await page.locator('[data-file-path="' + echoProcedurePath + '"]').click();
  await assertDisplayed(echoProcedurePath, './sample/.agents/skills/ca-author-echo/scripts/procedure.py');

  await page.locator('[data-skill-path="' + transferSkillPath + '"]').click();
  await assertDisplayed(transferSkillPath, './sample/.agents/skills/ca-author-transfer/SKILL.md');
  await page.locator('[data-file-path="' + transferManifestPath + '"]').click();
  await assertDisplayed(transferManifestPath, './sample/.agents/skills/ca-author-transfer/resources/manifest.json');

  console.log('CA Author discovered both hidden Skills and displayed their SKILL.md, procedure.py and resource files.');
} finally {
  await browser.close();
}
