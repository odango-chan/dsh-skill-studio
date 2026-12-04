import { mkdir } from 'node:fs/promises';
import { launchReview, openStudio } from './review-lib.mjs';

const url = process.argv[2];
const outDir = process.argv[3] ?? 'docs/evidence';
await mkdir(outDir, { recursive: true });
const { browser, page } = await launchReview(url);
const skillPath = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';
const manifestPath = 'examples/workspace/.agents/skills/ca-author-transfer/manifest.json';
const dialog = () => page.getByRole('dialog', { name: 'Workspace files' });

async function expand(name) {
  const button = dialog().getByRole('button', { name, exact: true });
  await button.waitFor({ timeout: 15000 });
  if ((await button.getAttribute('aria-expanded')) === 'true') return;
  await button.click();
  await page.waitForTimeout(150);
}

try {
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1000);
  await openStudio(page);
  await page.locator(`[data-skill-path="${skillPath}"]`).waitFor({ timeout: 30000 });

  // Delay every read of A by four seconds; B stays fast. A's HTTP request is
  // issued first, so its late response must be discarded when B settles.
  let delayedA = false;
  await page.route('**/api/workspaceFiles/read', async (route) => {
    const body = route.request().postData() ?? '';
    if (!delayedA && body.includes('ca-author-echo/SKILL.md')) {
      delayedA = true;
      console.log('delaying read A:', body.slice(0, 220));
      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
    await route.continue();
  });

  await page.locator(`[data-skill-path="${skillPath}"]`).click();
  await page.waitForTimeout(300);
  await page.locator('.dss-header-actions').getByRole('button', { name: 'Workspace files', exact: true }).click();
  await dialog().waitFor({ timeout: 15000 });
  for (const name of ['poc', 'pages', 'sample', '.agents', 'skills', 'ca-author-transfer']) await expand(name);
  await dialog().getByRole('button', { name: 'manifest.json', exact: true }).click();
  await page.locator(`pre[data-active-file-path="${manifestPath}"]`).waitFor({ timeout: 10000 });
  console.log('B settled while A was still delayed');
  await page.waitForTimeout(5200);
  const finalPath = await page.locator('pre[data-active-file-path]').first().getAttribute('data-active-file-path');
  if (finalPath !== manifestPath) throw new Error('Late A overwrote B: ' + finalPath);
  const source = await page.locator('pre[data-active-file-path]').first().innerText();
  if (!source.includes('ca-author-transfer')) throw new Error('Source does not belong to B');
  console.log('late A was discarded; final path:', finalPath);
  await page.screenshot({ path: `${outDir}/12-race-last-selection-wins.png` });
  console.log('RACE PASSED');
} finally {
  await browser.close();
}
