// NIVORUN visual QA: captures the 20 inspection views, the nitro flame close-ups (15b/15c) and the
// mobile views from the real
// production build at 1920x1080, runs the road-corridor pixel audit (driver + overhead views along
// Kaldvik Pass, saved as corridor-*.png) and prints renderer diagnostics for the performance report.
// Set VISUAL_NO_CORRIDOR=1 to skip the corridor audit in this script (npm run test:corridor runs it alone).
//
// Usage:
//   npm run build && node e2e/visual.mjs
//   E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/visual.mjs
//   VISUAL_QUALITY=high node e2e/visual.mjs
//   VISUAL_W=1280 VISUAL_H=720 VISUAL_NO_METRICS=1 node e2e/visual.mjs   (fast pass)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';
import { runCorridorAudit } from './corridor.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const QUALITY = process.env.VISUAL_QUALITY || 'high';
const VIEW_W = Number(process.env.VISUAL_W || 1920);
const VIEW_H = Number(process.env.VISUAL_H || 1080);
const SKIP_METRICS = process.env.VISUAL_NO_METRICS === '1';
const METRIC_FRAMES = Number(process.env.VISUAL_METRIC_FRAMES || 12);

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
const waitState = (states, timeout = 180000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });

/** Wait for a number of real animation frames (software GL is slow), then a short settle delay. */
const frames = async (n = 3, ms = 200, target = page) => {
  await target.evaluate((count) => new Promise((res) => {
    let k = 0;
    const tick = () => { if (++k >= count) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
  await target.waitForTimeout(ms);
};

const shot = async (name, opts = {}) => {
  await frames(opts.frames ?? 3, opts.ms ?? 200);
  const path = join(SHOTS, `${name}.png`);
  // Software GL at 1920x1080 High can need many seconds per frame: allow the capture to wait for it.
  await page.screenshot({ path, timeout: 180000 });
  console.error('shot', name);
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

const finishCountdown = async (target = page) => {
  await target.evaluate(() => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 200 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
  });
};

/** Drive with the autopilot, brake to rest and snap the camera so close-ups are sharp. */
const driveAndStop = async (seconds = 4) => {
  await page.evaluate((sec) => {
    const e = window.__nivorun, s = e.session;
    window.__autopilot(s, sec, 0);
    for (let i = 0; i < 500 && s.vehicle.speedKmh > 2; i++) s.update(1 / 60, { throttle: 0, brake: 0.8, steer: 0, handbrake: 0 });
    for (let i = 0; i < 20; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(s.vehicle);
  }, seconds);
};

const setWeather = async (id, settle = 1400) => {
  await page.evaluate((wid) => {
    window.__nivorun.onWeatherSelect(wid, 'game');
    window.__nivorun.sky.snap(wid);
  }, id);
  await frames(2, settle);
};

const metrics = {};
let corridorResults = [];
const recordMetrics = async (label) => {
  if (SKIP_METRICS) return;
  const m = await page.evaluate(async (count) => {
    const e = window.__nivorun;
    return await new Promise((resolveM) => {
      const times = [];
      let last = performance.now();
      let n = 0;
      const tick = (now) => {
        times.push(now - last);
        last = now;
        if (++n < count) requestAnimationFrame(tick);
        else {
          times.shift();
          const sorted = times.slice().sort((a, b) => a - b);
          const avg = times.reduce((a, b) => a + b, 0) / times.length;
          const p1 = sorted[Math.max(0, Math.floor(sorted.length * 0.99) - 1)] ?? avg;
          const info = e.renderer.info;
          const mem = performance.memory ? performance.memory.usedJSHeapSize : null;
          resolveM({
            avgFrameMs: +avg.toFixed(2), avgFps: +(1000 / avg).toFixed(1), low1Fps: +(1000 / p1).toFixed(1),
            drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries,
            textures: info.memory.textures, points: info.render.points, jsHeapMB: mem ? +(mem / 1048576).toFixed(1) : null,
            resolution: [innerWidth, innerHeight], pixelRatio: e.pixelRatioEff, state: e.state, camera: e.rig.mode,
            mirrors: e.settings.camera.mirrors, weather: e.weather.id,
            renderer: (() => { try { const gl = e.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'; } catch { return 'unknown'; } })(),
          });
        }
      };
      requestAnimationFrame(tick);
    });
  }, METRIC_FRAMES);
  metrics[label] = m;
  console.error('metrics', label, JSON.stringify(m));
};

const startMode = async (mode, weather) => {
  await page.evaluate(({ mode, weather }) => {
    const e = window.__nivorun;
    if (weather) { e.onWeatherSelect(weather, 'menu'); e.sky.snap(weather); }
    e.onStartMode(mode);
  }, { mode, weather });
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 180000 });
  await finishCountdown();
};

const quitToMenu = async () => {
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  await frames(1, 400);
};

try {
  await page.goto(BASE + `?quality=${QUALITY}&adaptive=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitState(['menu']);
  await frames(2, 800);
  // Real autopilot driver (fixed 1/60 steps through the real GameSession).
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });

  // ---- 01 Main menu (default identity: Kaldvik After Dark)
  await shot('01-main-menu');

  // ---- 02 Garage (default weather preview + compact layout check)
  await page.evaluate(() => window.__nivorun.ui.showScreen('garage'));
  await shot('02-garage', { frames: 3, ms: 500 });
  await page.evaluate(() => window.__nivorun.ui.showScreen('menu'));
  await frames(1, 300);

  // ---- 03-06 Vehicle exterior, full car and wheel close-up (clear daylight so bodywork reads)
  await startMode('free', 'clear');
  await driveAndStop(3.5);
  await setOrbit(0.62, 0.15, 5.6, 0.35); await shot('03-exterior-front-three-quarter');
  await setOrbit(Math.PI - 0.66, 0.16, 5.6, 0.35); await shot('04-exterior-rear-three-quarter');
  await setOrbit(Math.PI / 2, 0.07, 6.0, 0.3); await shot('05-full-car');
  await setOrbit(1.02, 0.06, 3.4, 0.1); await shot('06-wheel-closeup');

  // ---- 07 Cockpit (overcast daylight: even interior light, no sun glare in the windscreen)
  await setWeather('overcast', 1200);
  await page.evaluate(() => { window.__nivorun.rig.setMode('cockpit'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });
  await shot('07-cockpit');

  // ---- 08 Cockpit at night: Kaldvik After Dark, headlights on, wipers sweeping
  await setWeather('after_dark');
  await shot('08-cockpit-night', { frames: 3, ms: 400 });
  await recordMetrics('after_dark_cockpit');

  // ---- 09 Dashboard illumination: look down at the analogue cluster and centre console
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    e.settings.camera.seatZ = 0.16; e.settings.camera.seatY = 0.05; e.settings.camera.tilt = -0.14;
    s.car.headMode = 1;
    for (let i = 0; i < 40; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(s.vehicle);
  });
  await shot('09-dashboard-illumination');
  await page.evaluate(() => {
    const e = window.__nivorun;
    e.settings.camera.seatZ = 0; e.settings.camera.seatY = 0; e.settings.camera.tilt = 0;
    e.rig.snap(e.session.vehicle);
  });

  // ---- 10 Headlights on a snowy road (chase view, after dark)
  await page.evaluate(() => { window.__nivorun.rig.setMode('chase'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });
  await shot('10-headlights-snowy-road', { frames: 3, ms: 300 });
  await recordMetrics('after_dark_chase');

  // ---- 11 Dense forest at night (roadside three-quarter view into the pines)
  await setOrbit(0.5, 0.02, 6.4, 0.5);
  await shot('11-forest-night');
  await page.evaluate(() => { window.__nivorun.rig.setMode('chase'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });

  // ---- 12 Heavy snowfall
  await setWeather('heavy_snow', 1800);
  await shot('12-heavy-snow');
  await recordMetrics('heavy_snow_chase');

  // ---- 13 Dense fog
  await setWeather('fog', 1600);
  await shot('13-dense-fog');

  // ---- 14 Polar night (cockpit, aurora)
  await page.evaluate(() => { window.__nivorun.rig.setMode('cockpit'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });
  await setWeather('night', 1600);
  await shot('14-polar-night');

  // ---- 15 Snow tire tracks: back to the packed-snow opening section, drive a short curve,
  // brake, then look back along the tracks in the daylight.
  await page.evaluate(() => { window.__nivorun.rig.setMode('chase'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });
  await setWeather('overcast', 1200);
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session, v = s.vehicle, cam = e.rig.camera;
    s.resetTo(s.spawnAtS(60, 0), 'reset');
    e.rig.snap(v);
    // Step the real simulation and the effects system together so tracks are laid from the
    // actual wheel contact patches while the car drives straight down the packed snow.
    let t = e.elapsed;
    for (let i = 0; i < 270; i++) {
      const throttle = i < 210 ? 0.5 : 0;
      const brake = i < 210 ? 0 : 0.6;
      const steer = 0;
      s.update(1 / 60, { throttle, brake, steer, handbrake: 0 });
      e.effects.update(1 / 60, cam.position, e.weather, v, t += 1 / 60, e.pixelRatioEff);
    }
    for (let i = 0; i < 20; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.snap(v);
    document.querySelector('#hud-toast')?.classList.remove('show');
  });
  // Look back at the car from the front quarter so the twin tracks trail away behind it.
  await setOrbit(0.5, 0.24, 7.2, 0.5);
  await shot('15-snow-tire-tracks');

  // ---- 15b/15c Nitro exhaust flames: rear three-quarter in daylight and after dark. The car is
  // driven up to speed with the autopilot first: from a standstill on snow the rear-wheel roost
  // throws a spray cloud that hides the exhausts and says nothing about the nitro flames.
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
  await page.keyboard.up('KeyN'); await page.keyboard.up('KeyW');
  await setWeather('after_dark', 1200);
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    s.vehicle.nitro.reset();
    for (let i = 0; i < 45; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, nitro: 1 });
  });
  await setOrbit(Math.PI - 0.55, 0.2, 5.4, 0.35);
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyN');
  await shot('15c-nitro-flames-night');
  await page.keyboard.up('KeyN'); await page.keyboard.up('KeyW');
  await setWeather('overcast', 1200);

  // ---- 3.1 Road-corridor audit (driver-perspective + overhead stations along the whole stage):
  // pauses the simulation, checks every visible carriageway pixel for conifer green / bark brown,
  // saves corridor-*.png and resumes the session afterwards.
  if (process.env.VISUAL_NO_CORRIDOR !== '1') {
    corridorResults = await runCorridorAudit(page, { shotsDir: SHOTS });
    const veg = corridorResults.reduce((a, r) => a + r.veg, 0);
    const roadPx = corridorResults.reduce((a, r) => a + r.inside, 0);
    console.error(`road corridor audit: ${corridorResults.length} stations, ${roadPx} carriageway px, ${veg} vegetation px -> ${veg === 0 ? 'PASS' : 'FAIL'}`);
  }

  // ---- 18 Snow road close-up (bumper height over the packed-snow surface)
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    s.resetTo(s.spawnAtS(30, 0), 'reset');
    for (let i = 0; i < 30; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.setMode('bumper'); e.rig.snap(s.vehicle);
    document.querySelector('#hud-toast')?.classList.remove('show');
  });
  await shot('18-snow-road-closeup');

  // ---- 17 Ice surface close-up: jump to the ice section of Kaldvik Pass
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    const ice = s.path.samples.find((p) => p.surface === 'ice' && p.s > 80);
    s.resetTo(s.spawnAtS(ice.s + 10, 0), 'reset');
    for (let i = 0; i < 40; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    e.rig.setMode('bumper'); e.rig.snap(s.vehicle);
  });
  await shot('17-ice-surface-closeup');

  // ---- 19 Side mirror view: real cockpit camera aimed at the live left mirror glass
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    e.onWeatherSelect('overcast', 'game'); e.sky.snap('overcast');
    e.rig.setMode('cockpit'); e.rig.snap(s.vehicle);
  });
  await frames(4, 300); // mirrors refresh every 4th frame
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session, rig = e.rig, v = s.vehicle, cam = rig.camera;
    rig.update = () => {};
    rig.snap = () => {};
    const mirror = s.car.mirrorMeshes.left;
    const mp = mirror.getWorldPosition(cam.position.clone());
    cam.position.set(-0.3, 1.14 - 0.62, 0.42).applyQuaternion(v.quaternion).add(v.position);
    cam.up.set(0, 1, 0).applyQuaternion(v.quaternion);
    cam.fov = 28; cam.updateProjectionMatrix();
    cam.lookAt(mp.x, mp.y, mp.z);
  });
  await shot('19-side-mirror-view', { frames: 2, ms: 200 });
  await page.evaluate(() => { const rig = window.__nivorun.rig; delete rig.update; delete rig.snap; rig.snap(window.__nivorun.session.vehicle); });

  // ---- 16 Tire spray during a drift (handbrake drift in the drift arena)
  await quitToMenu();
  await startMode('drift', 'overcast');
  await page.evaluate(() => { const e = window.__nivorun; e.sky.setWeather('overcast', true); });
  await page.evaluate(() => {
    const e = window.__nivorun, s = e.session, v = s.vehicle, cam = e.rig.camera;
    let phase = 'accel', tAcc = 0, tDrift = 0, fx = e.elapsed;
    const stepFx = () => e.effects.update(1 / 60, cam.position, e.weather, v, fx += 1 / 60, e.pixelRatioEff);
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
      stepFx();
    }
    window.__nivorun.rig.snap(v);
  });
  await page.evaluate(() => { const r = window.__nivorun.rig; if (r.mode === 'cockpit') r.setMode('chase'); r.snap(window.__nivorun.session.vehicle); });
  await shot('16-tire-spray-drift', { frames: 2, ms: 100 });
  await recordMetrics('drift_spray');
  await quitToMenu();

  // ---- 20 All three vehicles in the garage
  for (const id of ['fjelldal-240', 'nordkapp-s', 'vargen-r7']) {
    await page.evaluate((cid) => { window.__nivorun.onGarageCarSelected(cid); window.__nivorun.ui.showScreen('garage'); }, id);
    await page.waitForFunction((cid) => window.__nivorun.session && window.__nivorun.session.spec.id === cid && window.__nivorun.menuScreen === 'garage', id, { timeout: 60000 });
    await shot(`20-vehicle-${id}`, { frames: 3, ms: 500 });
  }
  await page.evaluate(() => window.__nivorun.ui.showScreen('menu'));
  await frames(2, 600);
  await recordMetrics('menu_after_dark');

  // ---- Mobile views (390 x 844, touch, default quality preset for the device)
  await context.close(); // free the software-GL renderer before the mobile pass
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const mp = await mctx.newPage();
  mp.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('mobile: ' + m.text()); });
  mp.on('pageerror', (e) => consoleErrors.push('mobile: ' + String(e)));
  const mshot = async (name, n = 2) => {
    await frames(n, 250, mp);
    await mp.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 120000 });
    console.error('shot', name);
  };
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

  if (!SKIP_METRICS) {
    writeFileSync(join(SHOTS, 'visual-metrics.json'), JSON.stringify({ base: BASE, quality: QUALITY, view: [VIEW_W, VIEW_H], metricFrames: METRIC_FRAMES, metrics, corridor: corridorResults, consoleErrors, consoleWarnings }, null, 2));
  }
  const corridorVeg = corridorResults.reduce((a, r) => a + r.veg, 0);
  if (corridorResults.length && (corridorVeg > 0 || corridorResults.some((r) => r.inside < 500))) {
    console.error(`CORRIDOR AUDIT FAILED: ${corridorVeg} vegetation pixels on the carriageway`);
    process.exitCode = 1;
  }
  console.log(`\nvisual capture done: ${Object.keys(metrics).length} metric sets, ${corridorResults.length} corridor stations, ${consoleErrors.length} errors, ${consoleWarnings.length} warnings`);
} catch (err) {
  console.error('VISUAL RUN FAILED:', err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
} finally {
  await browser.close();
  if (server) server.kill();
}
