import { readFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { launchReview } from './review-lib.mjs';

const url = process.argv[2];
const bundlePath = process.argv[3];
const hostLog = process.argv[4];
const outDir = process.argv[5] ?? 'docs/evidence';
if (!url || !bundlePath) throw new Error('usage: lifecycle.mjs <url> <bundlePath> [hostLog] [outDir]');
await mkdir(outDir, { recursive: true });

const { browser, page } = await launchReview(url, { viewport: { width: 1280, height: 800 } });
const panels = page.getByRole('navigation', { name: 'Global panels' });
const step = (message) => console.log('STEP:', message);
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log('screenshot:', name); };

async function waitForLog(fragment, timeoutMs = 20000) {
  if (!hostLog) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const log = await readFile(hostLog, 'utf8').catch(() => '');
    if (log.includes(fragment)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

try {
  step('bundle is installed and its navigation entry exists');
  await panels.getByRole('button', { name: 'Plugins', exact: true }).click();
  const card = page.locator('[data-plugin-package="@odango-chan/dsh-skill-studio"]');
  await card.waitFor({ timeout: 30000 });
  await shot('13-lifecycle-installed');

  step('uninstall the bundle');
  await card.locator('button').first().click();
  const detail = page.locator('[data-plugin-detail="@odango-chan/dsh-skill-studio"]');
  await detail.waitFor({ timeout: 30000 });
  await detail.getByRole('button', { name: /^Uninstall/ }).click();
  const confirm = page.getByRole('dialog', { name: /Uninstall/ });
  await confirm.getByRole('button', { name: 'Uninstall', exact: true }).click();
  await card.waitFor({ state: 'detached', timeout: 60000 });
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).waitFor({ state: 'detached', timeout: 60000 });
  if (await page.locator('.dss-root').count() !== 0) throw new Error('Studio panel registration survived uninstall');
  const disposed = await waitForLog('[skill-studio] Host disposed');
  if (!disposed) throw new Error('Host dispose log was not observed');
  await shot('14-lifecycle-uninstalled');

  step('reinstall the bundle from its package directory');
  await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
  const spec = page.getByRole('textbox', { name: 'Package name or address' });
  await spec.fill(bundlePath);
  await page.getByRole('button', { name: 'Install', exact: true }).click();
  const enableNow = page.getByRole('button', { name: 'Enable now', exact: true });
  const problem = page.getByRole('dialog').getByRole('alert').first();
  await enableNow.or(problem).first().waitFor({ timeout: 120000 });
  if (await problem.isVisible()) throw new Error('DSH refused the reinstall: ' + await problem.innerText());
  await enableNow.click();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).waitFor({ timeout: 60000 });
  const loaded = await waitForLog('[skill-studio] Host loaded');
  if (!loaded) throw new Error('Host loaded log was not observed after reinstall');
  const workspace = page.getByRole('treeitem', { name: /dsh-skill-studio/ }).first();
  if ((await workspace.getAttribute('aria-expanded')) !== 'true') await workspace.click();
  await workspace.hover();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /New session in dsh-skill-studio/ }).first().click();
  await page.waitForTimeout(1200);
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).click();
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor({ timeout: 30000 });
  const skill = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';
  await page.locator(`[data-skill-path="${skill}"]`).waitFor({ timeout: 30000 });
  await page.locator(`[data-skill-path="${skill}"]`).click();
  await page.locator(`pre[data-active-file-path="${skill}"]`).waitFor({ timeout: 30000 });
  await shot('15-lifecycle-reinstalled');
  console.log('LIFECYCLE PASSED');
} finally {
  await browser.close();
}
