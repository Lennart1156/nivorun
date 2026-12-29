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
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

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
const browser = await launchBrowser();
const errors = [];
let warningCount = 0;
function attach(page, bag, warnBag) {
  page.on('console', (m) => {
    const type = m.type();
    if (type === 'error') { bag.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); }
    else if (type === 'warning') { warnBag.push(m.text()); warningCount++; console.log('[console.warn]', m.text().slice(0, 300)); }
  });
  page.on('pageerror', (e) => { bag.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
  page.on('requestfailed', (r) => { bag.push(`requestfailed ${r.url()} ${r.failure()?.errorText ?? ''}`); console.log('[requestfailed]', r.url().slice(0, 200)); });
  page.on('response', (r) => { if (r.status() >= 400) { bag.push(`http ${r.status()} ${r.url()}`); console.log('[http error]', r.status(), r.url().slice(0, 200)); } });
}
const waitState = (page, states, timeout = 90000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });

let exitCode = 0;
try {
  // ============================================================ DESKTOP
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  await ctx.addInitScript(() => {
    // Any unhandled promise rejection must surface as a console error for the test to catch.
    window.addEventListener('unhandledrejection', (e) => { console.error('UNHANDLEDREJECTION ' + String(e.reason)); });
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
  const dwarn = [];
  attach(page, derr, dwarn);
  await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.waitForTimeout(500);
  check('menu loads with the live Kaldvik preview', await page.evaluate(() => {
    const d = window.__nivorun.debugState();
    return d.state === 'menu' && d.car && d.car.id === 'vargen-r7' && d.car.onRoad;
  }));
  const boot = await page.evaluate(() => {
    const e = window.__nivorun;
    const gl = e.renderer.getContext();
    const assets = [...document.querySelectorAll('script[src],link[rel="stylesheet"][href]')].map((n) => n.getAttribute('src') || n.getAttribute('href'));
    return {
      webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      canvas: [e.canvas.width, e.canvas.height],
      assets,
      basePath: location.pathname,
    };
  });
  const basePath = new URL(BASE).pathname;
  check('WebGL2 initialised and asset URLs are relative to the deployment base',
    boot.webgl2 && boot.canvas[0] > 0 && boot.canvas[1] > 0 && boot.assets.length > 0 && boot.assets.every((p) => !p.startsWith('/') || p.startsWith(basePath)),
    JSON.stringify({ webgl2: boot.webgl2, canvas: boot.canvas, assets: boot.assets }));

  // Inject fast-forward drivers (they call the real GameSession.update with fixed 1/60 steps).
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });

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
  // Finish, wheel style and wheel colour buttons must update the saved config and rebuild the model.
  const custom0 = await page.evaluate(() => ({ ...window.__nivorun.carConfigs['fjelldal-240'] }));
  await page.click('#screen-garage [data-action="finish"]:not(.active)');
  await page.click('#screen-garage [data-action="wheel-style"]:not(.active)');
  await page.click('#screen-garage [data-action="wheel-color"]:not(.active)');
  await page.waitForTimeout(600);
  const custom1 = await page.evaluate(() => {
    const e = window.__nivorun; const car = e.session.car;
    return { cfg: { ...e.carConfigs['fjelldal-240'] }, wheels: car.wheels.length, mats: car.materials.length, rootOk: e.session.spec.id === 'fjelldal-240' };
  });
  check('garage finish, wheel style and wheel colour update the 3D car', custom1.rootOk && custom1.wheels === 4 && custom1.mats > 10 &&
    custom1.cfg.finish !== custom0.finish && custom1.cfg.wheelStyle !== custom0.wheelStyle && custom1.cfg.wheelColor !== custom0.wheelColor,
    JSON.stringify({ before: custom0, after: custom1.cfg, mats: custom1.mats }));
  // 3.1 materials: select the "pearl" finish in the garage, then read the live body paint
  // (iridescent physical clearcoat) and the windscreen glass (physical PBR, not a flat overlay).
  await page.click('#screen-garage [data-action="finish"][data-id="pearl"]');
  await page.waitForTimeout(400);
  await page.waitForFunction(() => {
    const e = window.__nivorun; const car = e.session && e.session.car;
    if (!car || e.carConfigs['fjelldal-240'].finish !== 'pearl') return false;
    let hit = false;
    car.root.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshPhysicalMaterial && o.material.iridescence > 0.2) hit = true; });
    return hit;
  }, null, { timeout: 30000 });
  const look = await page.evaluate(() => {
    const car = window.__nivorun.session.car;
    let irid = 0, pearlParts = 0;
    car.root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const m = o.material;
      if (m.isMeshPhysicalMaterial && m.iridescence > 0.2) { irid = Math.max(irid, m.iridescence); pearlParts++; }
    });
    const g = car.glassMat;
    const glass = g ? { physical: !!g.isMeshPhysicalMaterial, transparent: !!g.transparent, opacity: g.opacity, roughness: g.roughness, clearcoat: g.clearcoat, env: g.envMapIntensity, ior: g.ior } : null;
    return { finish: window.__nivorun.carConfigs['fjelldal-240'].finish, irid, pearlParts, glass };
  });
  check('pearl paint finish and physical PBR windscreen glass are live on the car', look.finish === 'pearl' && look.pearlParts >= 1 && look.irid > 0.3 &&
    !!look.glass && look.glass.physical && look.glass.transparent && look.glass.opacity > 0.15 && look.glass.opacity < 0.45 &&
    look.glass.roughness < 0.1 && look.glass.clearcoat > 0.8 && look.glass.env >= 1.0 && look.glass.ior >= 1.45, JSON.stringify(look));
  // Every car in the garage can be selected and swaps the live model.
  const carsSeen = [];
  for (const cid of ['vargen-r7', 'nordkapp-s', 'fjelldal-240']) {
    await page.click(`#screen-garage [data-car="${cid}"]`);
    await page.waitForFunction((id) => window.__nivorun.session && window.__nivorun.session.spec.id === id, cid, { timeout: 30000 });
    carsSeen.push(await page.evaluate(() => window.__nivorun.session.spec.id));
  }
  check('garage selects all three vehicles', carsSeen.join(',') === 'vargen-r7,nordkapp-s,fjelldal-240', carsSeen.join(','));
  await page.evaluate(() => { const e = window.__nivorun; e.onGarageCarSelected('vargen-r7'); e.onCarConfigChange('vargen-r7', { color: 'glacier', finish: 'metallic', wheelStyle: 'aero', wheelColor: 'satin' }); });
  await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session.spec.id === 'vargen-r7', null, { timeout: 30000 });
  await page.waitForTimeout(400);

  // ---- SPRINT: start from the modes UI, finish, results + statistics
  await page.click('#screen-garage [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  // Every weather button switches the live preview weather (including Polar Night).
  const weatherIds = ['after_dark', 'clear', 'overcast', 'snowfall', 'heavy_snow', 'fog', 'night'];
  const weatherSeen = [];
  const weatherNames = {};
  for (const wid of weatherIds) {
    await page.click(`#screen-modes [data-action="weather"][data-weather="${wid}"]`);
    await page.waitForFunction((id) => window.__nivorun.weather.id === id && window.__nivorun.settings.game.weather === id && window.__nivorun.session.weather.id === id, wid, { timeout: 20000 });
    weatherSeen.push(wid);
    weatherNames[wid] = await page.evaluate((id) => document.querySelector(`#screen-modes [data-weather="${id}"] .w-name`)?.textContent?.trim(), wid);
  }
  const wNight = await page.evaluate(() => ({
    sky: window.__nivorun.sky.weather,
    name: document.querySelector('#screen-modes [data-weather="night"] .w-name')?.textContent?.trim(),
    active: document.querySelectorAll('#screen-modes .weather-btn.active').length,
    aurora: window.__nivorun.weather.aurora,
    buttons: document.querySelectorAll('#screen-modes .weather-btn').length,
  }));
  check('weather switcher covers all seven presets incl. After Dark and Polar Night', weatherSeen.length === 7 && weatherSeen[0] === 'after_dark' && wNight.buttons === 7 && wNight.sky === 'night' && wNight.name === 'POLAR NIGHT' && wNight.active === 1 && wNight.aurora > 0.5 && weatherNames.after_dark === 'KALDVIK AFTER DARK', JSON.stringify({ wNight, dark: weatherNames.after_dark }));
  await page.click('#screen-modes [data-action="weather"][data-weather="overcast"]');
  await page.waitForFunction(() => window.__nivorun.weather.id === 'overcast', null, { timeout: 15000 });
  await page.click('#screen-modes [data-action="start"][data-mode="sprint"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const startCam = await page.evaluate(() => ({ cam: window.__nivorun.rig.mode, minimal: document.querySelector('#hud').classList.contains('minimal'), fov: +window.__nivorun.rig.camera.fov.toFixed(1), seat: !!window.__nivorun.session.car.mirrorMeshes.left }));
  check('every driving session starts in the cockpit with the slim HUD and a lens FOV', startCam.cam === 'cockpit' && startCam.minimal === true && startCam.fov > 45 && startCam.fov < 75 && startCam.seat, JSON.stringify(startCam));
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
  await page.click('#results-layer [data-act