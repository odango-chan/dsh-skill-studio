import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchReview } from './review-lib.mjs';

/**
 * Session isolation, persistence, and reopen evidence for the native SKILL Studio.
 *
 * Usage: node native-lifecycle.mjs <isolated-dsh-web-url>
 */
const url = process.argv[2];
if (!url) throw new Error('usage: native-lifecycle.mjs <url>');
const outDir = '../../docs/evidence';
await mkdir(outDir, { recursive: true });
const { browser, page } = await launchReview(url, { viewport: { width: 1280, height: 800 } });
const step = (m) => console.log('STEP', m);
const log = (label, value) => console.log(label, JSON.stringify(value));
const debugState = () => page.evaluate(() => window.__dshSkillStudio.controller.debugState());
const SKILL = 'examples/workspace/.agents/skills/ca-author-echo/SKILL.md';
const waitSourcePath = (suffix) => page.waitForFunction((value) => {
  const element = document.querySelector('[data-skill-studio-source]');
  return element !== null && (element.getAttribute('data-source-path') ?? '').endsWith(value);
}, suffix, { timeout: 20000 });
const sidebarLayouts = () => page.evaluate(() => {
  const out = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key === null || !key.startsWith('dsh.sidebar-right.v1.')) continue;
    const sessionId = key.slice('dsh.sidebar-right.v1.'.length);
    const layout = JSON.parse(localStorage.getItem(key)).bySession?.[sessionId]?.layout;
    out[sessionId] = layout === undefined ? 'absent' : {
      tabs: Object.values(layout.tabs).map((tab) => tab.kind),
      expanded: layout.expanded,
      mode: layout.mode,
    };
  }
  return out;
});
const newSessionIn = async (workspace) => {
  await page.getByText(workspace, { exact: true }).first().hover();
  await page.waitForTimeout(300);
  await page.locator(`[aria-label="New session in ${workspace}"]`).first().click({ force: true });
  await page.waitForTimeout(2200);
};
const openSession = async (sessionId) => {
  await page.locator(`[data-row-key="session:${sessionId}"]`).click({ timeout: 30000 });
  await page.waitForTimeout(1800);
};

step('open Studio in a repo Session');
await newSessionIn('dsh-skill-studio');
const studioSession = (await debugState()).mounted;
await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'SKILL Studio', exact: true }).click();
await page.locator(`[data-skill-path="${SKILL}"]`).click();
await waitSourcePath('SKILL.md');
await page.locator('[data-document-markdown]').waitFor({ timeout: 20000 });
await page.waitForTimeout(1200);
const fullscreen = page.locator('[data-sidebar-right-panel="fullscreen"]');
assert.equal(await fullscreen.count(), 0, 'Opening a Skill must not force fullscreen');
await page.getByRole('button', { name: 'Expand Studio', exact: true }).click();
await fullscreen.waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-sidebar-right-panel="fullscreen"]').length === 0);
log('STUDIO SESSION', studioSession);
log('STUDIO TABS', (await debugState()).tabs.map((tab) => tab.kind));
log('STUDIO PANES', await page.locator('[data-dockkit-pane]').count());

step('switch Session');
await newSessionIn('Default workspace');
const otherSession = (await debugState()).mounted;
log('OTHER SESSION', otherSession);
log('STUDIO SURFACES ON SCREEN', await page.locator('[data-skill-studio-source]').count());
log('PER-SESSION LAYOUTS', await sidebarLayouts());

step('reload and confirm the other Session has no Studio state');
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('[class*="frame"]', { timeout: 30000 });
await page.waitForTimeout(2500);
log('MOUNTED AFTER RELOAD', (await debugState()).mounted);
log('STUDIO SURFACES AFTER RELOAD', await page.locator('[data-skill-studio-source]').count());

step('return to the original Session after reload and restore its owned tabs');
await openSession(studioSession);
log('RESTORED SESSION', (await debugState()).mounted);
log('RESTORED TABS', (await debugState()).tabs.map((tab) => ({ kind: tab.kind, tabId: tab.tabId })));

step('repeat open keeps one Source and one Preview tab');
await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'SKILL Studio', exact: true }).click();
await page.locator(`[data-skill-path="${SKILL}"]`).click({ timeout: 30000 });
await waitSourcePath('SKILL.md');
await page.waitForTimeout(1500);
const before = (await debugState()).tabs.length;
const exit = page.getByRole('button', { name: 'Exit fullscreen' });
if (await exit.count()) { await exit.click(); await page.waitForTimeout(1000); }
await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'SKILL Studio', exact: true }).click();
await page.locator(`[data-skill-path="${SKILL}"]`).click({ timeout: 30000 });
await waitSourcePath('SKILL.md');
await page.waitForTimeout(1600);
log('TABS BEFORE/AFTER REOPEN', [before, (await debugState()).tabs.length]);
assert.equal(await page.locator('[data-sidebar-right-panel="fullscreen"]').count(), 0, 'Reopening a Skill must not force fullscreen');
log('FULLSCREEN AFTER REOPEN', await page.locator('[data-sidebar-right-panel="fullscreen"]').count());
await page.screenshot({ path: `${outDir}/native-09-reopened.png` });
console.log('SHOT native-09-reopened');

step('icon sizes the host requests');
const fullscreenExit = page.getByRole('button', { name: 'Exit fullscreen' });
if (await fullscreenExit.count()) await fullscreenExit.click();
await page.waitForTimeout(900);
log('EXPANDED NAV ICON', await page.locator('[aria-label="SKILL Studio"] svg').first().evaluate((el) => el.getAttribute('width')));
await page.locator('[data-sidebar-toggle]').click();
await page.waitForTimeout(900);
log('RAIL NAV ICON', await page.locator('[aria-label="SKILL Studio"] svg').first().evaluate((el) => el.getAttribute('width')));
await page.screenshot({ path: `${outDir}/native-10-rail.png` });
console.log('SHOT native-10-rail');
await page.locator('[data-sidebar-toggle]').click();
await page.waitForTimeout(700);
await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'Plugins', exact: true }).click();
await page.getByText('SKILL Studio', { exact: true }).nth(1).waitFor({ timeout: 15000 }).catch(() => {});
await page.waitForTimeout(2500);
log('PLUGIN CARD ICON', await page.evaluate(() => {
  const images = [...document.querySelectorAll('img')].filter((image) => image.naturalWidth > 0);
  const studio = images.find((image) => (image.getAttribute('src') ?? '').length > 0 && image.width === 36);
  return studio === undefined ? null : { w: studio.width, h: studio.height, src: studio.getAttribute('src')?.slice(0, 24) };
}));
await page.screenshot({ path: `${outDir}/native-11-plugin-card.png` });
console.log('SHOT native-11-plugin-card');
await browser.close();

