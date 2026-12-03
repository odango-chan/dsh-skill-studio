import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [browserTools, launchUrl, bundlePath, hostLogPath] = process.argv.slice(2);
if (!browserTools || !launchUrl || !bundlePath || !hostLogPath) {
  throw new Error('Usage: native-plugin-smoke.mjs <browser tools> <launch URL> <bundle path> <Host log>');
}
const { chromium } = createRequire(resolve(browserTools, 'package.json'))('playwright');

function redactSecrets(value) {
  return value.replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]');
}

async function waitForLog(fragment, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const log = await readFile(hostLogPath, 'utf8').catch(() => '');
    if (log.includes(fragment)) return log;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  const log = await readFile(hostLogPath, 'utf8').catch(() => '');
  throw new Error('Timed out waiting for Host log ' + JSON.stringify(fragment) + '\n' + redactSecrets(log.slice(-6000)));
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'en-US' });
  page.on('pageerror', (error) => console.error('[native-profile pageerror]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('[native-profile console]', message.text().slice(0, 500));
  });

  try {
    await page.goto(launchUrl, { waitUntil: 'domcontentloaded' });
  } catch (error) {
    throw new Error('Failed to open DSH Web launch URL: ' + redactSecrets(error instanceof Error ? error.message : String(error)));
  }
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  try {
    await continueButton.waitFor({ timeout: 5000 });
    await continueButton.click({ timeout: 30000 });
  } catch {
    // A valid launch URL can complete the token exchange without a separate Continue action.
  }
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.waitFor({ timeout: 60000 });
  await panels.getByRole('button', { name: 'Plugins', exact: true }).click();

  await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
  const spec = page.getByRole('textbox', { name: 'Package name or address' });
  await spec.fill(bundlePath);
  await page.getByRole('button', { name: 'Install', exact: true }).click();
  await page.getByRole('heading', { name: 'Install plugin', exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Install', exact: true }).last().click();

  const enableNow = page.getByRole('button', { name: 'Enable now', exact: true });
  await enableNow.waitFor({ timeout: 120000 });
  await enableNow.click();
  // Enabling leaves the install result dialog open; close it before interacting with the panel rail.
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByRole('button', { name: 'Add plugin', exact: true }).waitFor({ timeout: 30000 });
  const authorEntry = panels.getByRole('button', { name: 'CA Author', exact: true });
  await authorEntry.waitFor({ timeout: 60000 });
  await waitForLog('[ca-author-poc] Host loaded');
  await authorEntry.click();
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor({ timeout: 30000 });
  await page.getByText(/Open a DSH workspace session/).waitFor();

  await panels.getByRole('button', { name: 'Plugins', exact: true }).click();
  const packageCard = page.locator('[data-plugin-package="@odango-chan/dsh-skill-studio"]');
  await packageCard.waitFor({ timeout: 30000 });
  await packageCard.locator('button').first().click();
  const detail = page.locator('[data-plugin-detail="@odango-chan/dsh-skill-studio"]');
  await detail.waitFor({ timeout: 30000 });
  await detail.getByRole('button', { name: /^Uninstall/ }).click();
  await page.getByRole('heading', { name: /Uninstall/ }).waitFor();
  await page.getByRole('button', { name: 'Uninstall', exact: true }).click();
  await packageCard.waitFor({ state: 'detached', timeout: 60000 });
  await authorEntry.waitFor({ state: 'detached', timeout: 60000 });
  await waitForLog('[ca-author-poc] Host disposed', 60000);
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor({ state: 'detached', timeout: 30000 });

  console.log('Native DSH Profile installed the external Bundle through Plugins → Add plugin, loaded the CA Author panel, then uninstalled it and disposed the Host.');
} finally {
  await browser.close();
}
