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
  // A fresh DSH home shows a blocking, versioned Preview Notice. Its click
  // starts an asynchronous settings write; do not interact with the sidebar
  // until the dialog has actually released the application root.
  await page.waitForSelector('[class*="frame"]', { timeout: 30000 });
  const welcome = page.getByRole('dialog', { name: 'Preview Notice', exact: true });
  await welcome.waitFor({ state: 'visible', timeout: 30000 });
  await welcome.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 30000 });
  await welcome.waitFor({ state: 'detached', timeout: 30000 });
  await page.getByRole('button', { name: 'Add API Key', exact: true }).click({ timeout: 30000 });
  const configureLater = page.getByRole('button', { name: 'Configure later', exact: true });
  await configureLater.waitFor({ timeout: 30000 });
  const apiKeyDialog = page.getByRole('dialog');
  await configureLater.click();
  await apiKeyDialog.waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('[role="presentation"] > [aria-hidden="true"]').waitFor({ state: 'detached', timeout: 30000 });
  await page.waitForFunction(() => {
    const root = document.getElementById('root');
    return root !== null && !root.inert;
  }, null, { timeout: 30000 });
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
  const authorEntry = panels.getByRole('button', { name: 'SKILL Studio', exact: true });
  await authorEntry.waitFor({ timeout: 60000 });
  await waitForLog('[skill-studio-poc] Host loaded');
  await authorEntry.click();
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor({ timeout: 30000 });
  await page.getByText(/Open a DSH workspace session/).waitFor();

  // The bundle contributes CA as an Agent Preset, not as a second Studio panel.
  await page.getByRole('button', { name: 'Account menu', exact: true, includeHidden: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.waitFor({ timeout: 30000 });
  await settings.getByRole('button', { name: 'Agent presets', exact: true }).click();
  await settings.locator('[data-agent-preset-id="ca"]').waitFor({ timeout: 30000 });
  await settings.getByText('CA 模式', { exact: true }).waitFor({ timeout: 30000 });
  await settings.getByRole('button', { name: 'Close', exact: true }).last().click();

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
  await waitForLog('[skill-studio-poc] Host disposed', 60000);
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor({ state: 'detached', timeout: 30000 });

  console.log('Native DSH Profile installed the external Bundle through Plugins → Add plugin, loaded the SKILL Studio panel, then uninstalled it and disposed the Host.');
} finally {
  await browser.close();
}
