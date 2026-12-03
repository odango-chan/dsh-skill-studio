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
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'CA Author', exact: true }).click({ timeout: 45000 });
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor();
  console.log('CA Author opened at the repository subpath with the sample overlay.');
} finally {
  await browser.close();
}
