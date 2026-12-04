import { mkdir } from 'node:fs/promises';
import { launchReview, openStudio } from './review-lib.mjs';

const url = process.argv[2];
const outDir = process.argv[3] ?? 'docs/evidence';
await mkdir(outDir, { recursive: true });
const { browser, page } = await launchReview(url);
const skillPath = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';

try {
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1000);
  await openStudio(page);
  await page.locator(`[data-skill-path="${skillPath}"]`).waitFor({ timeout: 30000 });

  let delayed = false;
  await page.route('**/api/workspaceFiles/read', async (route) => {
    const body = route.request().postData() ?? '';
    if (!delayed && body.includes('ca-author-echo/SKILL.md')) {
      delayed = true;
      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
    try {
      await route.continue();
    } catch {
      // The selection was abandoned; the browser may have disposed the request.
    }
  });

  await page.locator(`[data-skill-path="${skillPath}"]`).click();
  await page.waitForTimeout(250);
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  const composer = await page.getByRole('button', { name: 'Choose workspace' }).innerText();
  if (!composer.includes('dsh-skill-studio')) throw new Error('New session did not select: ' + composer);
  await openStudio(page);
  await page.waitForTimeout(800);
  const earlyState = await page.locator('.dss-root').first().getAttribute('data-dsh-skill-studio-state');
  if (earlyState !== 'idle') throw new Error('New Session did not start idle: ' + earlyState);
  await page.waitForTimeout(5200);
  const lateState = await page.locator('.dss-root').first().getAttribute('data-dsh-skill-studio-state');
  if (lateState !== 'idle') throw new Error('Late Session-A read changed the new Session: ' + lateState);
  if (await page.locator('pre[data-active-file-path]').count() !== 0) throw new Error('Late Session-A file leaked');
  await page.screenshot({ path: `${outDir}/20-session-switch-late-read.png` });
  console.log('SESSION RACE PASSED');
} finally {
  await browser.close();
}
