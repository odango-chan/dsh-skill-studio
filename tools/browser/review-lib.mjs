import { chromium } from 'playwright';

export async function launchReview(url, options = {}) {
  const browser = await chromium.launch({ headless: options.headless ?? true });
  const page = await browser.newPage({
    viewport: options.viewport ?? { width: 1280, height: 800 },
    locale: 'en-US',
  });
  page.on('pageerror', (error) => console.error('[pageerror]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('[console]', message.text().slice(0, 400));
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[class*="frame"]', { timeout: 30000 });
  await dismissPreviewNotice(page);
  return { browser, page };
}

export async function dismissPreviewNotice(page) {
  const welcome = page.getByRole('dialog', { name: 'Preview Notice', exact: true });
  try {
    await welcome.waitFor({ state: 'visible', timeout: 3000 });
    await welcome.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 10000 });
    await welcome.waitFor({ state: 'detached', timeout: 10000 });
  } catch {
    // Already accepted in this isolated profile.
  }
}

export async function openStudio(page) {
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.waitFor({ timeout: 30000 });
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).click();
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor({ timeout: 30000 });
}

export async function selectWorkspaceSession(page, name = 'dsh-skill-studio') {
  // The workspace row and the session row may share a name; prefer the workspace button.
  const workspace = page.getByRole('button', { name, exact: true });
  if (await workspace.count()) {
    await workspace.first().click();
    await page.waitForTimeout(800);
  }
}

export async function openSkill(page, relativePath) {
  const card = page.locator(`[data-skill-path="${relativePath}"]`);
  await card.waitFor({ timeout: 30000 });
  await card.click();
  await page.locator(`[data-active-file-path="${relativePath}"]`).waitFor({ timeout: 30000 });
}

export async function sourcePath(page) {
  return page.locator('[data-active-file-path]').first().getAttribute('data-active-file-path');
}
