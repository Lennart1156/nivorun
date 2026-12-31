// NIVORUN 5.0 fast visual capture subset: nitro flame close-ups (day / night, with heat-haze
// uniform diagnostics), packed snow and ice surface close-ups, all three garage cars and the
// mobile views. Same steps and camera poses as the matching views in e2e/visual.mjs, but skips
// the long driving views so a software-GL pass finishes in a few minutes.
//
// Usage: npm run build && node e2e/visual-extra.mjs
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const port = 4177;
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
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(String(e)));
const waitState = (states, timeout = 180000) => page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });
const frames = async (n = 3, ms = 200, target = page) => {
  await target.evaluate((count) => new Promise((res) => {
    let k = 0; const tick = () => { if (++k >= count) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
  await target.waitForTimeout(ms);
};
const shot = async (name, opts = {}) => {
  await frames(opts.frames ?? 3, opts.ms ?? 250);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 180000 });
  console.error('shot', name);
};
const setOrbit = async (yawOffset, pitch, dist, height = 0.25) => {
  await page.evaluate(({ yawOffset, pitch, dist, height }) => {
    const e = window.__nivorun, s = e.session, v = s.vehicle;
    const carYaw = Math.atan2(-v.forward.x, -v.forward.z);
    e.rig.setMode('free');
    e.rig.freeYaw = carYaw + Math.PI + yawOffset;
    e.rig.freePitch = pitch; e.rig.freeDist = dist; e.rig.freeHeight = height;
  }, { yawOffset, pitch, dist, height });
};
const finishCountdown = async (target = page) => {
  await target.evaluate(() => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 200 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
  });
};
const setWeather = async (id, settle = 1200) => {
  await page.evaluate((wid) => { window.__nivorun.onWeatherSelect(wid, 'game'); window.__nivorun.sky.snap(wid); }, id);
  await frames(2, settle);
};
try {
  await page.goto(BASE + '?quality=high&adaptive=0', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitState(['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await frames(2, 600);

  await page.evaluate(() => { const e = window.__nivorun; e.onWeatherSelect('overcast', 'menu'); e.sky.snap('overcast'); e.onStartMode('free'); });
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 180000 });
  await finishCountdown();

  // 15b nitro flames day (plus heat-haze uniform diagnostics).
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    s.resetTo(s.spawnAtS(40, 0), 'reset');
    window.__autopilot(s, 3.2, 80);
    s.vehicle.nitro.reset();
    for (let i = 0; i < 50; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
  });
  await setOrbit(Math.PI - 0.55, 0.2, 5.4, 0.35);
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyN');
  await shot('15b-nitro-flames-day');
  const heatDay = await page.evaluate(() => {
    const e = window.__nivorun, u = e.gradePass.uniforms;
    return { heat: +u.uHeat.value.toFixed(3), heatPos: [u.uHeatPos.value.x.toFixed(3), u.uHeatPos.value.y.toFixed(3)], nitroLevel: +e.session.vehicle.nitroLevel.toFixed(2), active: e.session.vehicle.nitroActive, hdr: e.gradePass.enabled, embers: e.session.car.nitroFx.group.children.length };
  });
  console.error('nitro day', JSON.stringify(heatDay));
  await page.keyboard.up('KeyN'); await page.keyboard.up('KeyW');

  // 15c nitro flames night.
  await setWeather('after_dark');
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    s.vehicle.nitro.reset();
    for (let i = 0; i < 45; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
  });
  await setOrbit(Math.PI - 0.55, 0.2, 5.4, 0.35);
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyN');
  await shot('15c-nitro-flames-night');
  const heatNight = await page.evaluate(() => {
    const e = window.__nivorun, u = e.gradePass.uniforms;
    return { heat: +u.uHeat.value.toFixed(3), heatPos: [u.uHeatPos.value.x.toFixed(3), u.uHeatPos.value.y.toFixed(3)], nitroLevel: +e.session.vehicle.nitroLevel.toFixed(2) };
  });
  console.error('nitro night', JSON.stringify(heatNight));
  await page.keyboard.up('KeyN'); await page.keyboard.up('KeyW');
  await setWeather('clear');

  // 18 packed snow road close-up (bumper height).
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    s.resetTo(s.spawnAtS(30, 0), 'reset');
    for (let i = 0; i < 30; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.setMode('bumper'); e.rig.snap(s.vehicle);
    document.querySelector('#hud-toast')?.classList.remove('show');
  });
  await shot('18-snow-road-closeup');

  // 17 ice surface close-up.
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    const ice = s.path.samples.find((p) => p.surface === 'ice' && p.s > 80);
    s.resetTo(s.spawnAtS(ice.s + 10, 0), 'reset');
    for (let i = 0; i < 40; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.setMode('bumper'); e.rig.snap(s.vehicle);
  });
  await shot('17-ice-surface-closeup');

  // 20 all three vehicles in the garage.
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  await frames(1, 400);
  for (const id of ['fjelldal-240', 'nordkapp-s', 'vargen-r7']) {
    await page.evaluate((cid) => { window.__nivorun.onGarageCarSelected(cid); window.__nivorun.ui.showScreen('garage'); }, id);
    await page.waitForFunction((cid) => window.__nivorun.session && window.__nivorun.session.spec.id === cid && window.__nivorun.menuScreen === 'garage', id, { timeout: 60000 });
    await shot(`20-vehicle-${id}`, { frames: 3, ms: 500 });
  }
  await page.evaluate(() => window.__nivorun.ui.showScreen('menu'));
  await frames(2, 500);
  await context.close();

  // Mobile views (390 x 844, touch, medium preset).
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const mp = await mctx.newPage();
  mp.on('console', (m) => { if (m.type() === 'error') errors.push('mobile: ' + m.text()); });
  mp.on('pageerror', (e) => errors.push('mobile: ' + String(e)));
  const mshot = async (name, n = 2) => { await frames(n, 250, mp); await mp.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 120000 }); console.error('shot', name); };
  await mp.goto(BASE + '?quality=medium&adaptive=0', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await mp.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 180000 });
  await mp.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await frames(2, 500, mp);
  await mshot('mobile-01-menu');
  await mp.evaluate(() => window.__nivorun.ui.showScreen('garage'));
  await mshot('mobile-02-garage', 3);
  await mp.evaluate(() => { const e = window.__nivorun; e.onWeatherSelect('after_dark', 'menu'); e.onStartMode('free'); });
  await mp.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 180000 });
  await finishCountdown(mp);
  await mp.evaluate(() => {
    const s = window.__nivorun.session;
    window.__autopilot(s, 3, 0);
    for (let i = 0; i < 120 && s.vehicle.speedKmh > 12; i++) s.update(1 / 60, { throttle: 0.25, brake: 0, steer: 0, handbrake: 0 });
    window.__nivorun.rig.snap(s.vehicle);
  });
  await mshot('mobile-03-night-cockpit', 3);
  await mctx.close();
  console.log(`extras done: ${errors.length} console/page messages`);
  for (const e of errors.slice(0, 8)) console.log('MSG', e);
} catch (err) {
  console.error('EXTRAS FAILED:', err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
