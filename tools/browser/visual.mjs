import { mkdir } from 'node:fs/promises';
import { launchReview, openStudio } from './review-lib.mjs';

const url = process.argv[2];
const outDir = process.argv[3] ?? 'docs/evidence';
await mkdir(outDir, { recursive: true });
const { browser, page } = await launchReview(url);
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log('screenshot:', name); };
const panels = page.getByRole('navigation', { name: 'Global panels' });

async function setTheme(theme) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.waitFor({ timeout: 15000 });
  await settings.getByRole('button', { name: theme, exact: true }).click();
  await settings.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.waitForTimeout(500);
}

try {
  await setTheme('Light');
  await panels.getByRole('button', { name: 'Plugins', exact: true }).click();
  await page.waitForTimeout(900);
  await shot('16-native-plugins-light');

  await setTheme('Dark');
  await shot('17-native-plugins-dark');

  await setTheme('Light');
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1000);
  await openStudio(page);
  await page.locator('[data-skill-path="examples/workspace/.agents/skills/ca-author-echo/SKILL.md"]').click();
  await page.locator('pre[data-active-file-path]').waitFor({ timeout: 30000 });

  const divider = page.getByRole('separator');
  await divider.focus();
  const source = page.locator('.dss-source');
  const before = (await source.boundingBox())?.width ?? 0;
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  const after = (await source.boundingBox())?.width ?? 0;
  if (!(after < before)) throw new Error(`Keyboard resize did not shrink Source (${before} -> ${after})`);
  await shot('18-studio-focus-and-divider-light');

  await page.getByRole('link', { name: 'Echo profile', exact: true }).focus();
  await shot('19-studio-link-focus-light');

  await setTheme('System');
  console.log('VISUAL PASSED');
} finally {
  await browser.close();
}
