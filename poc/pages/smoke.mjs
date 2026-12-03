import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

  const welcome = page.getByRole('dialog', { name: 'Preview Notice', exact: true });
  await welcome.waitFor({ state: 'visible', timeout: 45000 });
  await welcome.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 30000 });
  await welcome.waitFor({ state: 'detached', timeout: 30000 });
  await page.getByRole('button', { name: 'Add API Key', exact: true }).click({ timeout: 30000 });
  const configureLater = page.getByRole('button', { name: 'Configure later', exact: true });
  await configureLater.waitFor({ timeout: 30000 });
  const apiKeyDialog = page.getByRole('dialog');
  await configureLater.click();
  // The modal's mask remains a pointer-event surface during its exit transition.
  // Wait for both the dialog and that mask to leave before interacting with the Workspace.
  await apiKeyDialog.waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('[role="presentation"] > [aria-hidden="true"]').waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('[data-composer-input][data-placeholder="Describe what you want to build, / commands, @ files or sessions"]')
    .waitFor({ timeout: 30000 });
  await page.waitForFunction(() => {
    const root = document.getElementById('root');
    return root !== null && !root.inert;
  }, undefined, { timeout: 30000 });
  const showcase = page.locator('[data-row-key="session:preview-showcase"]');
  await showcase.waitFor({ timeout: 45000 });
  await showcase.click();
  await page.waitForFunction(
    () => document.querySelector('[data-row-key="session:preview-showcase"]')?.getAttribute('aria-selected') === 'true',
    undefined,
    { timeout: 15000 },
  );
  const panels = page.getByRole('navigation', { name: 'Global panels' });
  await panels.getByRole('button', { name: 'SKILL Studio', exact: true }).click({ timeout: 45000 });
  await page.getByRole('heading', { name: 'SKILL Studio', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Packages', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Skills', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Workspace', exact: true }).waitFor();
  await page.getByRole('region', { name: 'Source', exact: true }).waitFor();

  const echoSkillPath = '.agents/skills/ca-author-echo/SKILL.md';
  const transferSkillPath = '.agents/skills/ca-author-transfer/SKILL.md';
  const echoProcedurePath = '.agents/skills/ca-author-echo/scripts/procedure.py';
  const transferManifestPath = '.agents/skills/ca-author-transfer/resources/manifest.json';
  const workspaceRoot = await page.locator('[data-workspace-explorer]').getAttribute('data-workspace-root');
  if (!workspaceRoot) throw new Error('SKILL Studio did not expose the active Session Workspace root');
  const treePath = (relative) => workspaceRoot.endsWith('/') || workspaceRoot.endsWith(String.fromCharCode(92))
    ? workspaceRoot + relative
    : workspaceRoot + '/' + relative;

  await page.locator('[data-skill-path="' + echoSkillPath + '"]').waitFor({ timeout: 30000 });
  await page.locator('[data-skill-path="' + transferSkillPath + '"]').waitFor({ timeout: 30000 });
  assert.ok(await page.locator('[data-skill-path]').count() >= 2);

  async function assertDisplayed(path, expectedPath) {
    await page.waitForFunction(
      (expected) => document.querySelector('[aria-label="Workspace file source"]')?.getAttribute('data-active-file-path') === expected,
      path,
      { timeout: 30000 },
    );
    const actual = await page.locator('[aria-label="Workspace file source"]').textContent();
    const expected = await readFile(new URL(expectedPath, import.meta.url), 'utf8');
    assert.equal(actual, expected.replaceAll('\r\n', '\n').replace(/\n$/, ''));
  }

  await page.locator('[data-skill-path="' + echoSkillPath + '"]').click();
  await assertDisplayed(treePath(echoSkillPath), './sample/.agents/skills/ca-author-echo/SKILL.md');
  const treeDebug = await page.locator('[data-workspace-explorer]').evaluate((root) => ({
    text: root.innerText.slice(0, 4000),
    rows: [...root.querySelectorAll('[data-files-path]')].map((row) => ({
      path: row.getAttribute('data-files-path'),
      kind: row.getAttribute('data-files-entry'),
      button: Boolean(row.querySelector('button')),
    })),
    fallback: root.innerText.includes('The DSH native Workspace tree is unavailable'),
  }));
  console.log('Workspace tree after Skill reveal:', JSON.stringify(treeDebug));
  await page.locator('[data-files-path="' + treePath(echoProcedurePath) + '"] button').click();
  await assertDisplayed(treePath(echoProcedurePath), './sample/.agents/skills/ca-author-echo/scripts/procedure.py');

  await page.locator('[data-skill-path="' + transferSkillPath + '"]').click();
  await assertDisplayed(treePath(transferSkillPath), './sample/.agents/skills/ca-author-transfer/SKILL.md');
  await page.locator('[data-files-path="' + treePath(transferManifestPath) + '"] button').click();
  await assertDisplayed(treePath(transferManifestPath), './sample/.agents/skills/ca-author-transfer/resources/manifest.json');

  console.log("SKILL Studio browsed the Workspace with DSH native FileTree and displayed SKILL.md, procedure.py and resource files in its Source pane.");
} finally {
  await browser.close();
}
