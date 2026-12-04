import { chromium } from 'playwright';

/** Launch the isolated review page used by the native Studio evidence scripts. */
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
