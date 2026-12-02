import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const dsh = spawn('dsh', ['--profile', 'web', '--no-open', '--port', '3080'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
const stopped = once(dsh, 'exit').catch(() => {});
let logs = '';
let spawnFailed = false;
for (const stream of [dsh.stdout, dsh.stderr]) {
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => { logs = (logs + chunk).slice(-65536); });
}
dsh.on('error', () => { spawnFailed = true; });

async function waitFor(check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = check();
    if (result) return result;
    if (spawnFailed || dsh.exitCode !== null) throw new Error('DSH exited');
    await delay(250);
  }
  throw new Error('Timed out');
}

let browser;
let stage = 'Host activation and DSH Web launch URL';
try {
  const url = await waitFor(() => {
    if (!logs.includes('[ca-author-poc] Host loaded')) return undefined;
    return logs.match(/dsh web:\s+(http:\/\/127\.0\.0\.1:3080\/[^\s]+)/)?.[1];
  });

  stage = 'authenticated Web navigation and sidebar registration';
  browser = await chromium.launch();
  const page = await browser.newPage({ locale: 'en-US' });
  await page.goto(url);
  const entry = page.getByRole('button', { name: 'CA Author', exact: true });
  await entry.click({ timeout: 15000 });

  stage = 'read-only main panel';
  await page.getByRole('heading', { name: 'CA Author', exact: true }).waitFor({ timeout: 10000 });
  console.log('CA Author opened in DSH Web.');
} catch {
  // Browser and process errors can contain the private pairing URL.
  console.error('CA Author smoke failed during: ' + stage);
  process.exitCode = 1;
} finally {
  await browser?.close();
  dsh.kill('SIGTERM');
  await Promise.race([stopped, delay(3000, undefined, { ref: false })]);
  if (dsh.exitCode === null && dsh.signalCode === null) dsh.kill('SIGKILL');
}
