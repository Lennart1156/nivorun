// NIVORUN visual QA: captures the required inspection views from the real production build
// and prints renderer diagnostics for the performance report.
//
// Usage:
//   npm run build && node e2e/visual.mjs
//   E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/visual.mjs
//   VISUAL_QUALITY=high node e2e/visual.mjs
//   VISUAL_NO_METRICS=1 node e2e/visual.mjs   # screenshots only (fast)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const QUALITY = process.env.VISUAL_QUALITY || 'high';
const VIEW_W = Number(process.env.VISUAL_W || 1280);
const VIEW_H = Number(process.env.VISUAL_H || 720);

let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4174;
  BASE = `http://127.0.0.1:${port}/`;
  server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT, stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { up = (await fetch(BASE)).ok; } catch { /* waiting */ }
    if (!up) await new Promise((r) => setTimeout(r, 500));
  }
  if (!up) { console.error('preview server did not start'); server.kill(); process.exit(1); }
}

const browser = await launchBrowser(['--hide-scrollbars']);
const context = await browser.newContext({ viewport: { width: VIEW_W, height: VIEW_H }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
const consoleWarnings = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
  else if (m.type() === 'warning') consoleWarnings.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push(String(e)));
const waitState = (states, timeout = 120000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });

const settle = async (ms = 900) => {
  // Let a few real animation frames render (software GL can be slow).
  await page.evaluate(() => new Promise((res) => {
    let n = 0;
    const tick = () => { if (++n >= 4) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  await page.waitForTimeout(ms);
};

const shot = async (name) => {
  await settle();
  const path = join(SHOTS, `${name}.png`);
  await page.screenshot({ path });
  console.log('shot', name);
};

const setOrbit = async (yawOffset, pitch, dist, height = 0.25) => {
  await page.evaluate(({ yawOffset, pitch, dist, height }) => {
    const e = window.__nivorun;
    const s = e.session;
    const v = s.vehicle;
    const carYaw = Math.atan2(-v.forward.x, -v.forward.z);
    e.rig.setMode('free');
    e.rig.freeYaw = carYaw + Math.PI + yawOffset;
    e.rig.freePitch = pitch;
    e.rig.freeDist = dist;
    e.rig.freeHeight = height;
  }, { yawOffset, pitch, dist, height });
};

const finishCountdown = async () => {
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 200 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
  });
};

const metrics = {};
const SKIP_METRICS = process.env.VISUAL_NO_METRICS === '1';
const recordMetrics = async (label) => {
  if (SKIP_METRICS) return;
  const m = await page.evaluate(async () => {
    const e = window.__nivorun;
    return await new Promise((resolveM) => {
      const times = [];
      let last = performance.now();
      let n = 0;
      const tick = (now) => {
        times.push(now - last);
        last = now;
        if (++n < 45) requestAnimationFrame(tick);
        else {
          times.sort((a, b) => a - b);
          const avg = times.reduce((a, b) => a + b, 0) / times.length;
          const p1 = times[Math.max(0, Math.floor(times.length * 0.99) - 1)];
          const info = e.renderer.info;
          const mem = performance.memory ? performance.memory.usedJSHeapSize : null;
          resolveM({
            avgFrameMs: +avg.toFixed(2), avgFps: +(1000 / avg).toFixed(1), low1Fps: +(1000 / p1).toFixed(1),
            drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries,
            textures: info.memory.textures, points: info.render.points, jsHeapMB: mem ? +(mem / 1048576).toFixed(1) : null,
            resolution: [innerWidth, innerHeight], pixelRatio: e.pixelRatioEff, state: e.state,
            renderer: (() => { try { const gl = e.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'; } catch { return 'unknown'; } })(),
          });
        }
      };
      requestAnimationFrame(tick);
    });
  });
  metrics[label] = m;
  console.log('metrics', label, JSON.stringify(m));
};

const startMode = async (mode, weather) => {
  await page.evaluate(({ mode, weather }) => {
    const e = window.__nivorun;
    if (weather) e.onWeatherSelect(weather, 'menu');
    e.onStartMode(mode);
  }, { mode, weather });
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 120000 });
  await finishCountdown();
};

try {
  await page.goto(BASE + `?quality=${QUALITY}&adaptive=0`, { waitUntil: 'domcontentloaded' });
  await waitState(['menu']);
  await page.waitForTimeout(1200);
  // Real autopilot driver (fixed 1/60 steps through the real GameSession).
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });

  // 1. Main menu
  await shot('01-main-menu');

  // 2. Garage
  await page.evaluate(() => window.__nivorun.ui.showScreen('garage'));
  await page.waitForTimeout(800);
  await shot('02-garage');
  await page.evaluate(() => window.__nivorun.ui.showScreen('modes'));
  await page.waitForTimeout(300);

  // 3-6. Vehicle exterior + wheels + cockpit from a live session on the pass (clear weather).
  // Drive a short distance with the autopilot, then brake to a stop so the inspection shots are
  // sharp (the speed-based motion blur is off) and the car sits on the road, not against a rail.
  await startMode('free', 'clear');
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    window.__autopilot(s, 3.5, 0);
    for (let i = 0; i < 400 && s.vehicle.speedKmh > 2; i++) s.update(1 / 60, { throttle: 0, brake: 0.8, steer: 0, handbrake: 0 });
    for (let i = 0; i < 20; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(s.vehicle);
  });
  await setOrbit(Math.PI / 2, 0.07, 6.0, 0.3); await shot('03-exterior-full');
  await setOrbit(0.62, 0.15, 5.6, 0.35); await shot('04-front-three-quarter');
  await setOrbit(Math.PI - 0.66, 0.16, 5.6, 0.35); await shot('05-rear-three-quarter');
  await setOrbit(0.61, 0.05, 2.6, 0.3); await shot('06-wheels');
  await page.evaluate(() => window.__nivorun.rig.setMode('cockpit'));
  await shot('07-cockpit');
  await page.evaluate(() => window.__nivorun.rig.setMode('chase'));

  // 8. Kaldvik Pass clear weather - driving view. Follow the road with the autopilot to a scenic
  // section, then slow to a stop so the view down the pass is stable for the weather comparisons.
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    window.__autopilot(s, 11, 0);
    for (let i = 0; i < 500 && s.vehicle.speedKmh > 2; i++) s.update(1 / 60, { throttle: 0, brake: 0.8, steer: 0, handbrake: 0 });
    for (let i = 0; i < 20; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(s.vehicle);
  });
  await shot('08-kaldvik-clear');

  // 9. Snowfall (weather switch live)
  await page.evaluate(() => {
    window.__nivorun.onWeatherSelect('snowfall', 'game');
    window.__nivorun.sky.snap('snowfall');
  });
  await settle(1400);
  await shot('09-kaldvik-snowfall');

  // 10. Night driving: Polar Night preset with aurora, stars and headlights
  await page.evaluate(() => {
    window.__nivorun.onWeatherSelect('night', 'game');
    window.__nivorun.sky.snap('night');
  });
  await settle(1600);
  await shot('10-night-driving');
  await recordMetrics('high_night_chase');
  await page.evaluate(() => { window.__nivorun.onWeatherSelect('clear', 'game'); window.__nivorun.sky.snap('clear'); });
  await settle(1200);
  await recordMetrics('high_clear_chase');
  await page.evaluate(() => { window.__nivorun.onWeatherSelect('heavy_snow', 'game'); window.__nivorun.sky.snap('heavy_snow'); });
  await settle(1400);
  await shot('15-heavy-snow');
  await recordMetrics('high_heavy_snow');
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  await page.waitForTimeout(600);

  // 11. Drifting with snow particles (drift challenge, snowfall is not needed for spray)
  await startMode('drift', 'overcast');
  await page.evaluate(() => { const e = window.__nivorun; e.sky.setWeather('overcast', true); });
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    const v = s.vehicle;
    let phase = 'accel', tAcc = 0, tDrift = 0;
    for (let i = 0; i < 60 * 26; i++) {
      let th = 1, st = 0, hb = 0;
      if (phase === 'accel') {
        tAcc += 1 / 60;
        if (v.speedKmh > 46 || tAcc > 7) { phase = 'init'; tDrift = 0; }
      } else if (phase === 'init') {
        tDrift += 1 / 60; th = 0.6; st = 0.8; hb = tDrift < 0.32 ? 1 : 0;
        if (tDrift > 0.36) phase = 'hold';
      } else {
        tDrift += 1 / 60;
        const d = v.driftAngle;
        st = Math.max(-0.65, Math.min(0.85, 0.55 - 0.8 * d - 0.18 * v.yawRate));
        th = d > 0.15 ? 0.75 : 1;
        if (tDrift > 1.25) break;
        if (v.speedKmh < 24) { phase = 'accel'; tAcc = 0; }
      }
      s.update(1 / 60, { throttle: th, brake: 0, steer: st, handbrake: hb });
    }
    window.__nivorun.rig.snap(v);
  });
  await shot('11-drift-snow');
  await recordMetrics('high_drift_particles');
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  await page.waitForTimeout(600);

  // 12. Road surface close-up: low three-quarter camera behind the stopped car, looking along the
  // packed-snow road, plus a bumper-height view (12b) straight down the surface.
  await startMode('free', 'clear');
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    window.__autopilot(s, 5, 0);
    for (let i = 0; i < 400 && s.vehicle.speedKmh > 2; i++) s.update(1 / 60, { throttle: 0, brake: 0.8, steer: 0, handbrake: 0 });
    for (let i = 0; i < 20; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(s.vehicle);
  });
  await setOrbit(Math.PI - 0.62, 0.1, 7.6, 0.4);
  await shot('12-road-surface');
  await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('bumper'); e.rig.snap(e.session.vehicle); });
  await shot('12b-road-bumper');
  await recordMetrics('high_road_clear');
  await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle); });
  await settle(700);
  await page.evaluate(() => { window.__nivorun.onWeatherSelect('fog', 'game'); window.__nivorun.sky.snap('fog'); });
  await settle(1400);
  await shot('13-fog');
  await page.evaluate(() => { window.__nivorun.onWeatherSelect('overcast', 'game'); window.__nivorun.sky.snap('overcast'); });
  await settle(1200);
  await shot('14-overcast');

  // Other vehicles in the garage (for the report): leave the session once, then switch cars in the menu.
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  for (const id of ['fjelldal-240', 'nordkapp-s', 'vargen-r7']) {
    await page.evaluate((cid) => { window.__nivorun.onGarageCarSelected(cid); window.__nivorun.ui.showScreen('garage'); }, id);
    await page.waitForFunction((cid) => window.__nivorun.session && window.__nivorun.session.spec.id === cid && window.__nivorun.menuScreen === 'garage', id, { timeout: 40000 });
    await page.waitForTimeout(1500);
    await shot(`car-${id}`);
  }

  await page.evaluate(() => window.__nivorun.ui.showScreen('menu'));
  await settle(800);
  await recordMetrics('high_menu');

  if (!SKIP_METRICS) {
    writeFileSync(join(SHOTS, 'visual-metrics.json'), JSON.stringify({ base: BASE, quality: QUALITY, metrics, consoleErrors, consoleWarnings }, null, 2));
  }
  console.log(`\nvisual capture done: ${Object.keys(metrics).length} metric sets, ${consoleErrors.length} errors, ${consoleWarnings.length} warnings`);
} catch (err) {
  console.error('VISUAL RUN FAILED:', err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
} finally {
  await browser.close();
  if (server) server.kill();
}
