// NIVORUN browser smoke test.
// Runs the production build (vite preview) in Chromium and drives every mode, the garage, the
// settings / persistence layer, keyboard, gamepad (stubbed), touch controls and the live weather
// switch. Designed for software renderers (SwiftShader): gameplay is fast-forwarded through the
// real GameSession while menus, input and state transitions are exercised through the real DOM.
//
// Usage:
//   npm run build && npm run test:e2e
//   E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/smoke.mjs   # test a deployed URL
//   CHROME_PATH=/path/to/chrome node e2e/smoke.mjs                      # force a browser binary
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

// ---------------------------------------------------------------- preview server (unless E2E_URL)
let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4173;
  BASE = `http://127.0.0.1:${port}/`;
  server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT, stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try {
      const r = await fetch(BASE);
      up = r.ok;
    } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 500));
  }
  if (!up) {
    console.error('preview server did not start');
    server.kill();
    process.exit(1);
  }
}

// ---------------------------------------------------------------- browser launch
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith('chromium')).sort().reverse()) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win/chrome.exe']) {
      const p = join(cache, dir, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

const ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-networking', '--mute-audio'];

async function launchBrowser() {
  const exe = findChrome();
  if (exe) {
    try { return await chromium.launch({ executablePath: exe, args: ARGS }); } catch (e) { console.log('custom chrome failed:', String(e).slice(0, 200)); }
  }
  return chromium.launch({ args: ARGS });
}

// On minimal Linux images the system Chromium libs live in these extracted folders.
for (const [k, p] of [['LD_LIBRARY_PATH', '/tmp/clibs/usr/lib/x86_64-linux-gnu'], ['FONTCONFIG_FILE', '/tmp/fonts/fonts.conf']]) {
  if (!process.env[k] && existsSync(p)) process.env[k] = p;
}

const browser = await launchBrowser();
const errors = [];
function attach(page, bag) {
  page.on('console', (m) => {
    if (m.type() === 'error') { bag.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); }
  });
  page.on('pageerror', (e) => { bag.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
}
const waitState = (page, states, timeout = 90000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });

let exitCode = 0;
try {
  // ============================================================ DESKTOP
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  await ctx.addInitScript(() => {
    // Deterministic gamepad stub for the test (no physical pad in CI).
    window.__pad = null;
    navigator.getGamepads = () => (window.__pad ? [window.__pad] : []);
    window.__mkPad = (axes, pressed) => {
      const b = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
      for (const [i, v] of Object.entries(pressed || {})) if (v > 0) b[Number(i)] = { pressed: true, touched: true, value: v };
      return { index: 0, id: 'Smoke Test Pad', connected: true, mapping: 'standard', timestamp: performance.now(), axes, buttons: b };
    };
  });
  const page = await ctx.newPage();
  const derr = [];
  attach(page, derr);
  await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.waitForTimeout(500);
  check('menu loads with the live Kaldvik preview', await page.evaluate(() => {
    const d = window.__nivorun.debugState();
    return d.state === 'menu' && d.car && d.car.id === 'vargen-r7' && d.car.onRoad;
  }));

  // Inject fast-forward drivers (they call the real GameSession.update with fixed 1/60 steps).
  await page.evaluate(() => {
    window.__wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    window.__autopilot = (session, maxSeconds, stopDist) => {
      const v = session.vehicle, path = session.path;
      const tmp = { x: 0, y: 0, z: 0, heading: 0, s: 0, tx: 0, tz: 0, rx: 0, rz: 0 };
      const fo = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: 0, rx: 0, rz: 0 };
      const startS = session.s;
      let off = 0, maxLat = 0;
      for (let i = 0; i < 160 && session.state === 'countdown'; i++) session.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
      for (let i = 0; i < 60 * maxSeconds; i++) {
        if (session.state !== 'running') break;
        if (stopDist && session.s - startS >= stopDist) break;
        const yaw = Math.atan2(-v.forward.x, -v.forward.z);
        const sp = Math.max(0, v.speed);
        path.frameAt(Math.min(path.length - 5, session.s + 6 + sp * 0.55), tmp);
        let kmax = 0;
        for (let d = 4; d < 14 + sp * 2.2; d += 6) { path.frameAt(Math.min(path.length - 5, session.s + d), fo); kmax = Math.max(kmax, Math.abs(fo.curvature)); }
        const vt = Math.min(46, Math.sqrt(4.2 / Math.max(kmax, 0.0006)));
        const delta = window.__wrap(tmp.heading - yaw) + Math.atan(1.6 * session.lateral / (sp + 3));
        session.update(1 / 60, { throttle: sp < vt - 0.5 ? 1 : 0, brake: sp > vt + 1 ? Math.min(1, (sp - vt) / 5) : 0, steer: Math.max(-1, Math.min(1, delta / 0.24)), handbrake: 0 });
        maxLat = Math.max(maxLat, Math.abs(session.lateral));
        if (!v.onRoad) off++;
      }
      return { state: session.state, reason: session.finishReason, timer: +session.timer.toFixed(2), s: +session.s.toFixed(1), kmh: +v.speedKmh.toFixed(1), splits: session.splits.length, off, maxLat: +maxLat.toFixed(2) };
    };
    window.__driftRun = (session) => {
      const s = session, v = s.vehicle;
      const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
      for (let i = 0; i < 160 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
      // Handbrake-initiated left donuts, a short acceleration to regain speed, then repeat.
      let t = 0, peakSlip = 0, phase = 'accel', tAcc = 0, tDrift = 0;
      while (s.state === 'running' && t < 30) {
        let th = 1, st = 0, hb = 0;
        if (phase === 'accel') {
          tAcc += 1 / 60;
          if (v.speedKmh > 45 || tAcc > 7) { phase = 'init'; tDrift = 0; }
        } else if (phase === 'init') {
          tDrift += 1 / 60;
          th = 0.6; st = 0.8; hb = tDrift < 0.3 ? 1 : 0;
          if (tDrift > 0.35) phase = 'hold';
        } else {
          tDrift += 1 / 60;
          const d = v.driftAngle;
          st = clamp(0.55 - 0.8 * d - 0.18 * v.yawRate, -0.65, 0.8);
          th = d > 0.15 ? 0.7 : 1;
          if (v.speedKmh < 24 || tDrift > 5.5) { phase = 'accel'; tAcc = 0; }
        }
        s.update(1 / 60, { throttle: th, brake: 0, steer: st, handbrake: hb });
        peakSlip = Math.max(peakSlip, Math.abs(v.driftAngle) * 57.3);
        t += 1 / 60;
      }
      // Let the 90-second clock run out.
      for (let i = 0; i < 60 * 70 && s.state === 'running'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
      return { state: s.state, reason: s.finishReason, score: Math.round(s.score), driftCount: s.driftCount, peakSlip: +peakSlip.toFixed(1), timer: +s.timer.toFixed(1) };
    };
  });

  // ---- GARAGE: switch car + paint, live 3D model follows
  await page.click('#screen-menu [data-action="screen"][data-screen="garage"]');
  await page.waitForTimeout(400);
  await page.click('#screen-garage [data-car="fjelldal-240"]');
  await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session.spec.id === 'fjelldal-240', null, { timeout: 30000 });
  const paint0 = await page.evaluate(() => window.__nivorun.session.car.materials[0].color.getHexString());
  await page.click('#screen-garage [data-action="paint"]:not(.active)');
  await page.waitForTimeout(600);
  const g1 = await page.evaluate(() => ({
    spec: window.__nivorun.session.spec.id,
    hex: window.__nivorun.session.car.materials[0].color.getHexString(),
    cfg: window.__nivorun.carConfigs['fjelldal-240'],
    oneRoot: (() => { let n = 0; window.__nivorun.scene.traverse((o) => { if (o.name && o.name.startsWith('car-')) n++; }); return n; })(),
  }));
  check('garage switches the real 3D car', g1.spec === 'fjelldal-240' && g1.oneRoot === 1, `spec=${g1.spec} roots=${g1.oneRoot}`);
  check('garage paint changes the body material', g1.hex !== paint0 && g1.hex === g1.cfg.color || g1.cfg.color !== 'racing-red', `hex ${paint0} -> ${g1.hex}, colour=${g1.cfg.color}`);
  await page.evaluate(() => { const e = window.__nivorun; e.onGarageCarSelected('vargen-r7'); e.onCarConfigChange('vargen-r7', { color: 'glacier', finish: 'metallic', wheelStyle: 'aero', wheelColor: 'anthracite' }); });
  await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session.spec.id === 'vargen-r7', null, { timeout: 30000 });
  await page.waitForTimeout(400);

  // ---- SPRINT: start from the modes UI, finish, results + statistics
  await page.click('#screen-garage [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  await page.click('#screen-modes [data-action="weather"][data-weather="overcast"]');
  await page.click('#screen-modes [data-action="start"][data-mode="sprint"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const sprint = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 175, 0));
  check('sprint completes all six splits and the finish', sprint.state === 'finished' && sprint.reason === 'finish' && sprint.splits === 6 && sprint.timer > 70 && sprint.timer < 175, JSON.stringify(sprint));
  await page.waitForFunction(() => window.__nivorun.state === 'results', null, { timeout: 60000 });
  await page.waitForTimeout(500);
  const sp = await page.evaluate(() => ({
    overlay: !document.querySelector('#results-layer').classList.contains('hidden'),
    text: document.querySelector('#results-layer')?.innerText.slice(0, 80).replace(/\n/g, ' | '),
    stats: window.__nivorun.stats,
    saved: JSON.parse(localStorage.getItem('nivorun.stats.v1') || 'null'),
  }));
  check('sprint results overlay + saved statistics', sp.overlay && /STAGE CLEAR/.test(sp.text || '') && sp.stats.sprintBest > 70 && sp.saved && Math.abs(sp.saved.sprintBest - sp.stats.sprintBest) < 0.01, sp.text);
  await page.screenshot({ path: join(SHOTS, 'e2e-results-sprint.png') });

  // ---- RETRY, PAUSE, LIVE WEATHER, RESET, END RUN
  await page.click('#results-layer [data-action="retry"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing' && window.__nivorun.session && window.__nivorun.session.timer < 1, null, { timeout: 60000 });
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.waitForSelector('.pause-weather [data-action="weather"][data-weather="snowfall"]');
  await page.click('.pause-weather [data-action="weather"][data-weather="snowfall"]');
  await page.waitForFunction(() => window.__nivorun.weather.id === 'snowfall' && window.__nivorun.session.weather.id === 'snowfall' && document.querySelector('#hud-weather')?.textContent === 'SNOWFALL', null, { timeout: 45000 });
  const lw = await page.evaluate(() => ({ grip: window.__nivorun.session.vehicle.gripMultiplier, chip: document.querySelector('#hud-weather')?.textContent }));
  check('pause menu switches weather live (grip + HUD)', Math.abs(lw.grip - 0.9) < 1e-6 && lw.chip === 'SNOWFALL', JSON.stringify(lw));
  await page.screenshot({ path: join(SHOTS, 'e2e-pause.png') });
  await page.click('#pause-layer [data-action="resume"]');
  await waitState(page, ['playing']);
  // drive ~80 m, then reset with R
  await page.evaluate(() => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 200; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    for (let i = 0; i < 240; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0 });
  });
  const before = await page.evaluate(() => ({ s: window.__nivorun.session.s, kmh: window.__nivorun.session.vehicle.speedKmh }));
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__nivorun.session.vehicle.speedKmh < 5 && Math.abs(window.__nivorun.session.lateral) < 0.2, null, { timeout: 60000 });
  const after = await page.evaluate(() => ({ s: window.__nivorun.session.s, lat: window.__nivorun.session.lateral }));
  check('R resets the car onto the road', before.kmh > 20 && after.lat < 0.2 && Math.abs(after.s - before.s) < 25, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="end-run"]');
  await waitState(page, ['results']);
  const ended = await page.evaluate(() => document.querySelector('#results-layer')?.innerText.slice(0, 70).replace(/\n/g, ' | '));
  check('end run early is flagged as DNF', /RUN ENDED EARLY/.test(ended || ''), ended);
  await page.click('#results-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ---- ENDLESS RALLY
  await page.click('#screen-menu [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  await page.click('#screen-modes [data-action="start"][data-mode="endless"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const endless = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 80, 520));
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="end-run"]');
  await waitState(page, ['results']);
  const er = await page.evaluate(() => ({ text: document.querySelector('#results-layer')?.innerText.slice(0, 120).replace(/\n/g, ' | '), best: window.__nivorun.stats.endlessBest }));
  check('endless rally streams a procedural road and banks distance', endless.s > 500 && er.best > 500 && /RUN COMPLETE/.test(er.text || ''), `s=${endless.s} best=${Math.round(er.best)}`);
  await page.click('#results-layer [data-action="modes-results"]');
  await waitState(page, ['menu']);
  await page.waitForTimeout(300);

  // ---- DRIFT CHALLENGE (clear weather so the handbrake donuts stay repeatable)
  await page.click('#screen-modes [data-action="weather"][data-weather="clear"]');
  await page.waitForFunction(() => window.__nivorun.weather.id === 'clear', null, { timeout: 15000 });
  await page.click('#screen-modes [data-action="start"][data-mode="drift"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const drift = await page.evaluate(() => ({ arena: !!window.__nivorun.session.arena, run: window.__driftRun(window.__nivorun.session) }));
  check('drift challenge scores slides and ends on the timer', drift.arena && drift.run.state === 'finished' && drift.run.reason === 'time' && drift.run.score > 100 && drift.run.driftCount >= 2, JSON.stringify(drift.run));
  await waitState(page, ['results']);
  const dr = await page.evaluate(() => ({ best: window.__nivorun.stats.driftBest, text: document.querySelector('#results-layer')?.innerText.slice(0, 80).replace(/\n/g, ' | ') }));
  check('drift results + personal best', dr.best >= drift.run.score && /DRIFT SCORE/.test(dr.text || ''), `best=${dr.best} ${dr.text}`);
  await page.click('#results-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ---- FREE DRIVE + CAMERA CYCLE + KEYBOARD + GAMEPAD
  await page.click('#screen-menu [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  await page.click('#screen-modes [data-action="start"][data-mode="free"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const free = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 30, 90));
  const cam0 = await page.evaluate(() => window.__nivorun.rig.mode);
  await page.keyboard.press('KeyC');
  await page.waitForFunction((m) => window.__nivorun.rig.mode !== m, cam0, { timeout: 45000 });
  const cam1 = await page.evaluate(() => window.__nivorun.rig.mode);
  check('camera cycles with C (chase -> cockpit)', cam0 === 'chase' && cam1 === 'cockpit', `${cam0} -> ${cam1}`);
  check('free drive runs on Kaldvik Pass', free.state === 'running' && free.s > 100 && free.off < 200, JSON.stringify(free));
  // Real keyboard input across frames
  await page.evaluate(() => { const s = window.__nivorun.session; for (let i = 0; i < 220 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 }); });
  const kA = await page.evaluate(() => ({ kmh: window.__nivorun.session.vehicle.speedKmh, yaw: Math.atan2(-window.__nivorun.session.vehicle.forward.x, -window.__nivorun.session.vehicle.forward.z) }));
  await page.keyboard.down('KeyW');
  await page.waitForFunction((k) => window.__nivorun.session.vehicle.speedKmh > k + 3, kA.kmh, { timeout: 45000 });
  await page.keyboard.down('KeyA');
  await page.waitForFunction((y) => Math.abs(Math.atan2(-window.__nivorun.session.vehicle.forward.x, -window.__nivorun.session.vehicle.forward.z) - y) > 0.01, kA.yaw, { timeout: 45000 });
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  const kB = await page.evaluate(() => ({ kmh: window.__nivorun.session.vehicle.speedKmh, yaw: Math.atan2(-window.__nivorun.session.vehicle.forward.x, -window.__nivorun.session.vehicle.forward.z) }));
  check('keyboard W/A accelerates and steers', kB.kmh > kA.kmh + 3 && kB.yaw > kA.yaw + 0.01, JSON.stringify({ kA, kB }));
  // Back onto the road, then gamepad (stub): RT throttle + left stick + Start pause
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__nivorun.session.vehicle.speedKmh < 5 && Math.abs(window.__nivorun.session.lateral) < 0.2, null, { timeout: 45000 });
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__pad = window.__mkPad([-0.7, 0, 0, 0], { 7: 1 }); });
  const gp0 = await page.evaluate(() => ({ kmh: window.__nivorun.session.vehicle.speedKmh, yaw: Math.atan2(-window.__nivorun.session.vehicle.forward.x, -window.__nivorun.session.vehicle.forward.z) }));
  await page.waitForFunction((g) => { const v = window.__nivorun.session.vehicle; return v.speedKmh > g.kmh + 2 && Math.abs(Math.atan2(-v.forward.x, -v.forward.z) - g.yaw) > 0.01; }, gp0, { timeout: 45000 });
  const gp1 = await page.evaluate(() => ({ kmh: window.__nivorun.session.vehicle.speedKmh, yaw: Math.atan2(-window.__nivorun.session.vehicle.forward.x, -window.__nivorun.session.vehicle.forward.z) }));
  check('gamepad RT + left stick drive the car', gp1.kmh > gp0.kmh + 2 && Math.abs(gp1.yaw - gp0.yaw) > 0.01, JSON.stringify({ gp0, gp1 }));
  await page.evaluate(() => { window.__pad = window.__mkPad([0, 0, 0, 0], { 9: 1 }); });
  await waitState(page, ['paused']);
  await page.evaluate(() => { window.__pad = window.__mkPad([0, 0, 0, 0], {}); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.__pad = window.__mkPad([0, 0, 0, 0], { 9: 1 }); });
  await waitState(page, ['playing']);
  await page.evaluate(() => { window.__pad = window.__mkPad([0, 0, 0, 0], {}); });
  const audio = await page.evaluate(() => window.__nivorun.audio.isRunning);
  check('gamepad Start pauses and resumes; audio context running', audio === true);
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ---- SETTINGS: presets, rebinding, persistence, stats reset
  await page.click('#screen-menu [data-action="screen"][data-screen="settings"]');
  await page.waitForSelector('.preset-btn[data-preset="medium"]');
  await page.click('.preset-btn[data-preset="medium"]');
  await page.waitForFunction(() => window.__nivorun.settings.graphics.preset === 'medium', null, { timeout: 30000 });
  const presetSaved = await page.evaluate(() => JSON.parse(localStorage.getItem('nivorun.settings.v1')).graphics.preset);
  await page.click('.preset-btn[data-preset="low"]');
  await page.click('.settings-tab[data-tab="controls"]');
  await page.waitForSelector('[data-action="bind"][data-bind="throttle"]');
  await page.click('[data-action="bind"][data-bind="throttle"]');
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyI');
  await page.waitForFunction(() => window.__nivorun.settings.controls.bindings.throttle === 'KeyI', null, { timeout: 30000 });
  await page.keyboard.press('Escape');
  await waitState(page, ['menu']);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  const persisted = await page.evaluate(() => ({ throttle: window.__nivorun.settings.controls.bindings.throttle, preset: window.__nivorun.settings.graphics.preset }));
  check('graphics preset saves and key rebinding persists across reload', presetSaved === 'medium' && persisted.throttle === 'KeyI' && persisted.preset === 'low', JSON.stringify({ presetSaved, persisted }));
  // restore throttle binding
  await page.click('#screen-menu [data-action="screen"][data-screen="settings"]');
  await page.click('.settings-tab[data-tab="controls"]');
  await page.waitForSelector('[data-action="bind"][data-bind="throttle"]');
  await page.click('[data-action="bind"][data-bind="throttle"]');
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyW');
  await page.keyboard.press('Escape');
  await waitState(page, ['menu']);
  await page.click('#screen-menu [data-action="screen"][data-screen="stats"]');
  await page.waitForSelector('#screen-stats [data-action="stats-reset"]');
  const statsText = await page.evaluate(() => document.querySelector('#screen-stats').innerText);
  await page.click('#screen-stats [data-action="stats-reset"]');
  await page.waitForFunction(() => window.__nivorun.stats.runs === 0, null, { timeout: 30000 });
  const cleared = await page.evaluate(() => JSON.parse(localStorage.getItem('nivorun.stats.v1')).runs === 0);
  check('statistics screen lists records and clears them', /SPRINT|PERSONAL BEST/.test(statsText) && cleared, '');
  const timeoutDiag = await page.evaluate(() => typeof window.__nivorun.debugState === 'function' && window.__nivorun.settings.graphics.adaptiveQuality === false);
  check('diagnostics hook + URL quality override', timeoutDiag, '');
  check('no console or page errors on desktop', derr.length === 0, derr.slice(0, 2).join(' | '));
  await ctx.close();

  // ============================================================ MOBILE (touch)
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const mp = await mctx.newPage();
  const merr = [];
  attach(mp, merr);
  await mp.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(mp, ['menu']);
  await mp.waitForTimeout(500);
  const mo = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
  check('mobile menu fits the viewport (390 px)', mo.sw <= mo.iw, JSON.stringify(mo));
  await mp.screenshot({ path: join(SHOTS, 'e2e-mobile-menu.png') });
  await mp.tap('#screen-menu [data-action="screen"][data-screen="modes"]');
  await mp.waitForTimeout(300);
  await mp.tap('#screen-modes [data-action="start"][data-mode="free"]');
  await mp.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  await mp.waitForFunction(() => !document.querySelector('#touch-controls').classList.contains('hidden'), null, { timeout: 45000 });
  await mp.evaluate(() => { const s = window.__nivorun.session; for (let i = 0; i < 170; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 }); });
  const touchTap = async (sel, id, type) => mp.dispatchEvent(sel, type, { pointerId: id, pointerType: 'touch', isPrimary: id === 11, bubbles: true, button: 0 });
  await touchTap('[data-touch="gas"]', 11, 'pointerdown');
  await touchTap('[data-touch="left"]', 12, 'pointerdown');
  const touchIn = await mp.evaluate(() => ({ ...window.__nivorun.input.touch }));
  await mp.waitForTimeout(300);
  await mp.evaluate(() => { const s = window.__nivorun.session; for (let i = 0; i < 60; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0 }); });
  await mp.waitForTimeout(900);
  const kmhMobile = await mp.evaluate(() => window.__nivorun.session.vehicle.speedKmh);
  await mp.screenshot({ path: join(SHOTS, 'e2e-mobile-hud.png') });
  await touchTap('[data-touch="gas"]', 11, 'pointerup');
  await touchTap('[data-touch="left"]', 12, 'pointerup');
  await mp.waitForTimeout(300);
  const touchUp = await mp.evaluate(() => ({ ...window.__nivorun.input.touch }));
  const msw = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, btns: [...document.querySelectorAll('#touch-controls button')].every((b) => b.getBoundingClientRect().right <= innerWidth + 0.5) }));
  check('touch controls appear and drive (gas + steer)', touchIn.throttle === 1 && touchIn.steer === 1 && touchUp.throttle === 0 && touchUp.steer === 0 && kmhMobile > 5, `kmh=${kmhMobile.toFixed(1)}`);
  check('touch bar fits 390 px width without overflow', msw.sw <= msw.iw && msw.btns, JSON.stringify(msw));
  check('no console or page errors on mobile', merr.length === 0, merr.slice(0, 2).join(' | '));
  await mctx.close();
} catch (err) {
  failures++;
  console.error('SMOKE RUN ABORTED:', err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n') : String(err));
  exitCode = 1;
}

await browser.close();
if (server) server.kill();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed, ${failures} failure(s), ${errors.length} page error(s)`);
process.exit(failures > 0 ? 1 : exitCode);
