// NIVORUN 5.1 visual capture: customised showroom car, six-mode menu and checkpoint HUD.
// Usage: npm run build && node e2e/visual-51.mjs
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const port = 4178;
const BASE = `http://127.0.0.1:${port}/`;
const server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  try { up = (await fetch(BASE)).ok; } catch { /* waiting */ }
  if (!up) await new Promise((r) => setTimeout(r, 500));
}
if (!up) { console.error('preview server did not start'); server.kill(); process.exit(1); }

const browser = await launchBrowser(['--hide-scrollbars']);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`error: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(String(e)));
const frames = async (n = 3, ms = 300) => {
  await page.evaluate((count) => new Promise((res) => {
    let k = 0; const tick = () => { if (++k >= count) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
  await page.waitForTimeout(ms);
};
const shot = async (name) => {
  await frames(3, 300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 120000 });
  console.error('shot', name);
};

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu' && window.__nivorun.session, null, { timeout: 120000 });
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });

  // ---- garage: full rally build through the real UI buttons
  await page.click('#screen-menu [data-action="screen"][data-screen="garage"]');
  await page.waitForTimeout(800);
  const picks = [
    ['custom-paint', '#1b69c9', null], ['custom-option', 'rally', 'spoiler'], ['custom-option', 'rally', 'splitter'],
    ['custom-option', 'rally', 'skirts'], ['custom-option', 'rally', 'diffuser'], ['custom-option', 'quad', 'exhaust'],
    ['custom-option', 'dark', 'tint'], ['custom-option', 'xenon', 'headlights'], ['custom-option', 'ice', 'underglow'],
    ['custom-option', 'rally', 'plate'],
  ];
  for (const [action, id, key] of picks) {
    const sel = key
      ? `#screen-garage [data-action="${action}"][data-key="${key}"][data-id="${id}"]`
      : `#screen-garage [data-action="${action}"][data-id="${id}"]`;
    await page.click(sel);
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => window.__nivorun.setGarageView(0));
  await frames(3, 800);
  const g = await page.evaluate(() => {
    const e = window.__nivorun; const car = e.session.car; let meshes = 0;
    car.root.traverse((o) => { if (o.isMesh) meshes++; });
    return { cfg: e.carConfigs[e.activeCarId], meshes, glow: car.underglowLights.length, room: !!(e.showroom && e.showroom.visible), pad: e.showroom ? e.showroom.children.length : 0 };
  });
  console.error('garage', JSON.stringify({ cfg: g.cfg, meshes: g.meshes, glow: g.glow, room: g.room, pad: g.pad }));
  await shot('51-garage-custom');
  await page.evaluate(() => { const el = document.querySelector('.garage-panel-body'); if (el) el.scrollTop = 420; });
  await shot('51-garage-options');

  // ---- modes menu (six cards)
  await page.click('#screen-garage [data-action="screen"][data-screen="modes"]');
  await frames(4, 700);
  const cards = await page.evaluate(() => [...document.querySelectorAll('#screen-modes .mode-card')].length);
  console.error('mode cards', cards);
  await shot('51-modes');

  // ---- checkpoint challenge: HUD after clearing gates
  await page.click('#screen-modes [data-action="start"][data-mode="checkpoint"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 90000 });
  const cp = await page.evaluate(() => {
    const s = window.__nivorun.session;
    const run = window.__autopilot(s, 75, 470);
    return { ...run, gates: s.checkpointGates, left: +s.checkpointTimeLeft.toFixed(1), dirt: +s.car.dirtLevel.toFixed(2) };
  });
  await page.evaluate(() => window.__nivorun.rig.setMode('chase'));
  await page.waitForTimeout(700);
  console.error('checkpoint', JSON.stringify(cp));
  await shot('51-checkpoint-hud');
  console.error('errors', errors.length, errors.slice(0, 5).join(' | '));
} catch (e) {
  console.error('VISUAL 5.1 FAILED', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
