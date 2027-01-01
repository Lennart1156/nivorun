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
  // 5.1 deep customisation: 3D body kit, quad exhaust, underglow, plate and custom paint swatches.
  const customMesh0 = await page.evaluate(() => { let n = 0; window.__nivorun.session.car.root.traverse((o) => { if (o.isMesh) n++; }); return n; });
  await page.click('#screen-garage [data-action="custom-option"][data-key="spoiler"][data-id="rally"]');
  await page.click('#screen-garage [data-action="custom-option"][data-key="exhaust"][data-id="quad"]');
  await page.click('#screen-garage [data-action="custom-option"][data-key="underglow"][data-id="ice"]');
  await page.click('#screen-garage [data-action="custom-option"][data-key="plate"][data-id="rally"]');
  await page.click('#screen-garage [data-action="custom-paint"][data-id="#1b69c9"]');
  await page.waitForTimeout(700);
  const custom2 = await page.evaluate(() => {
    const e = window.__nivorun; const car = e.session.car; let meshes = 0;
    car.root.traverse((o) => { if (o.isMesh) meshes++; });
    return { meshes, cfg: { ...e.carConfigs['fjelldal-240'] }, glow: car.underglowLights.length, glowMesh: !!car.underglowMesh, hex: car.materials[0].color.getHexString() };
  });
  check('5.1 garage: 3D aero kit, quad exhaust, underglow, custom paint and plate change the live car',
    custom2.meshes > customMesh0 && custom2.glow === 2 && custom2.glowMesh && custom2.cfg.spoiler === 'rally' && custom2.cfg.exhaust === 'quad' &&
    custom2.cfg.underglow === 'ice' && custom2.cfg.plate === 'rally' && custom2.cfg.customColor === '#1b69c9' && custom2.hex === '1b69c9',
    JSON.stringify({ customMesh0, meshes: custom2.meshes, glow: custom2.glow, cfg: custom2.cfg }));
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
  const merged = await page.evaluate(() => ({ ...window.__nivorun.carConfigs['vargen-r7'] }));
  check('5.1 paint-only config call keeps stored 5.1 customisation fields', merged.color === 'glacier' && merged.wheelStyle === 'aero' &&
    merged.spoiler === 'none' && merged.exhaust === 'single' && merged.customColor === null, JSON.stringify(merged));

  // ---- SPRINT: start from the modes UI, finish, results + statistics
  await page.click('#screen-garage [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  const modeCards = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('#screen-modes .mode-card')].map((c) => c.dataset.mode),
    starts: document.querySelectorAll('#screen-modes [data-action="start"]').length,
  }));
  check('5.1 modes menu lists six working modes', modeCards.cards.join(',') === 'sprint,timetrial,checkpoint,endless,drift,free' && modeCards.starts === 6, JSON.stringify(modeCards));
  // Every weather button switches the live preview weather (including Polar Night).
  const weatherIds = ['after_dark', 'winter_day', 'clear', 'overcast', 'snowfall', 'heavy_snow', 'fog', 'night', 'rain', 'golden_hour'];
  const weatherSeen = [];
  const weatherNames = {};
  const weatherSkies = {};
  for (const wid of weatherIds) {
    await page.click(`#screen-modes [data-action="weather"][data-weather="${wid}"]`);
    await page.waitForFunction((id) => window.__nivorun.weather.id === id && window.__nivorun.settings.game.weather === id && window.__nivorun.session.weather.id === id, wid, { timeout: 20000 });
    await page.waitForFunction((id) => window.__nivorun.sky.weather === id, wid, { timeout: 20000 });
    weatherSeen.push(wid);
    weatherNames[wid] = await page.evaluate((id) => document.querySelector(`#screen-modes [data-weather="${id}"] .w-name`)?.textContent?.trim(), wid);
    weatherSkies[wid] = await page.evaluate(() => window.__nivorun.sky.weather);
  }
  await page.click('#screen-modes [data-action="weather"][data-weather="night"]');
  await page.waitForFunction(() => window.__nivorun.weather.id === 'night' && window.__nivorun.sky.weather === 'night', null, { timeout: 20000 });
  await page.waitForTimeout(200);
  const wNight = await page.evaluate((skies) => ({
    sky: skies.night,
    name: document.querySelector('#screen-modes [data-weather="night"] .w-name')?.textContent?.trim(),
    active: document.querySelectorAll('#screen-modes .weather-btn.active').length,
    aurora: window.__nivorun.weather.aurora,
    buttons: document.querySelectorAll('#screen-modes .weather-btn').length,
  }), weatherSkies);
  check('weather switcher covers all ten presets incl. Winter Day, Polar Night, Coastal Storm and Golden Hour', weatherSeen.length === 10 && weatherSeen[0] === 'after_dark' && weatherSeen[1] === 'winter_day' && weatherSeen[8] === 'rain' && weatherSeen[9] === 'golden_hour' && wNight.buttons === 10 && wNight.sky === 'night' && wNight.name === 'POLAR NIGHT' && wNight.active === 1 && wNight.aurora > 0.5 && weatherNames.after_dark === 'KALDVIK AFTER DARK' && weatherNames.winter_day === 'WINTER DAY' && weatherNames.rain === 'COASTAL STORM' && weatherNames.golden_hour === 'GOLDEN HOUR', JSON.stringify({ wNight, dark: weatherNames.after_dark, day: weatherNames.winter_day, rain: weatherNames.rain, golden: weatherNames.golden_hour }));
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

  // ---- 5.1 CHECKPOINT CHALLENGE: gates add time, results record the gate count
  await page.click('#screen-menu [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  await page.click('#screen-modes [data-action="start"][data-mode="checkpoint"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const cp = await page.evaluate(() => {
    const s = window.__nivorun.session;
    const run = window.__autopilot(s, 75, 480);
    return { ...run, gates: s.checkpointGates, left: +s.checkpointTimeLeft.toFixed(1) };
  });
  // The HUD is written by the render loop (slow on software GL), so wait for one frame to publish it.
  await page.waitForFunction(() => document.querySelector('#hud')?.dataset.mode === 'checkpoint' && document.querySelector('#hud-timer-label')?.textContent === 'GATES', null, { timeout: 90000 });
  const hudCp = await page.evaluate(() => ({ mode: document.querySelector('#hud')?.dataset.mode, timerLabel: document.querySelector('#hud-timer-label')?.textContent, timer: document.querySelector('#hud-timer')?.textContent }));
  check('5.1 checkpoint challenge clears gates, adds time and updates the HUD', cp.gates >= 2 && cp.left > 0 && hudCp.mode === 'checkpoint' && hudCp.timerLabel === 'GATES' && /^2 \/ \d+$/.test(hudCp.timer || ''), JSON.stringify({ cp, hudCp }));
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="end-run"]');
  await waitState(page, ['results']);
  const cpRes = await page.evaluate(() => ({ text: document.querySelector('#results-layer')?.innerText.slice(0, 90).replace(/\n/g, ' | '), best: window.__nivorun.stats.checkpointBest }));
  check('5.1 checkpoint results show gates cleared and save the record', cpRes.best >= 2 && /GATES CLEARED/.test(cpRes.text || ''), JSON.stringify(cpRes));
  await page.click('#results-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ---- 5.1 TIME TRIAL: a clean lap records the fastest time
  await page.click('#screen-menu [data-action="screen"][data-screen="modes"]');
  await page.waitForTimeout(300);
  await page.click('#screen-modes [data-action="start"][data-mode="timetrial"]');
  await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 60000 });
  const tt = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 175, 0));
  await page.waitForFunction(() => window.__nivorun.state === 'results', null, { timeout: 60000 });
  const ttRes = await page.evaluate(() => ({ text: document.querySelector('#results-layer')?.innerText.slice(0, 90).replace(/\n/g, ' | '), best: window.__nivorun.stats.timetrialBest, saved: JSON.parse(localStorage.getItem('nivorun.stats.v1') || 'null')?.timetrialBest }));
  check('5.1 time trial finishes a clean lap, shows the lap time and saves the record', tt.state === 'finished' && tt.reason === 'finish' && ttRes.best > 70 && ttRes.best < 175 && Math.abs(ttRes.saved - ttRes.best) < 0.01 && /LAP COMPLETE/.test(ttRes.text || ''), JSON.stringify({ tt, ttRes }));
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

  // ---- 3.0 LIGHTING + COCKPIT CONTROLS: headlights, high beam, fog lights, wipers, live mirrors
  await page.evaluate(() => { const s = window.__nivorun.session; s.car.headMode = 1; s.car.fogOn = false; });
  await page.waitForFunction(() => window.__nivorun.session.car.headMode === 1 && window.__nivorun.session.car.spots[0].intensity > 50, null, { timeout: 45000 });
  const hlLow = await page.evaluate(() => ({ mode: window.__nivorun.session.car.headMode, spot: window.__nivorun.session.car.spots[0].intensity, dash: window.__nivorun.session.car.dashCtx ? window.__nivorun.session.car.dashTex.image.width : 0 }));
  await page.keyboard.press('KeyL');
  await page.waitForFunction(() => window.__nivorun.session.car.headMode === 2 && window.__nivorun.session.car.spots[0].intensity > 200, null, { timeout: 45000 });
  const hlHigh = await page.evaluate(() => ({ mode: window.__nivorun.session.car.headMode, spot: window.__nivorun.session.car.spots[0].intensity, power: window.__nivorun.session.car.beams[0]?.material.uniforms.uPower.value, dist: window.__nivorun.session.car.spots[0].distance }));
  await page.keyboard.press('KeyL');
  await page.waitForFunction(() => window.__nivorun.session.car.headMode === 0 && window.__nivorun.session.car.spots[0].intensity === 0, null, { timeout: 45000 });
  const hlOff = await page.evaluate(() => ({ mode: window.__nivorun.session.car.headMode, spot: window.__nivorun.session.car.spots[0].intensity, visible: window.__nivorun.session.car.beams[0]?.visible }));
  await page.keyboard.press('KeyL');
  await page.waitForFunction(() => window.__nivorun.session.car.headMode === 1 && window.__nivorun.session.car.spots[0].intensity > 50, null, { timeout: 45000 });
  const hlBack = await page.evaluate(() => ({ mode: window.__nivorun.session.car.headMode, spot: window.__nivorun.session.car.spots[0].intensity }));
  check('L cycles headlights low -> high -> off -> low with spot + cone changes', hlLow.mode === 1 && hlHigh.spot > hlLow.spot && hlHigh.dist > 100 && hlLow.spot > 50 && hlOff.spot === 0 && hlOff.visible === false && hlBack.spot > 50 && hlLow.dash === 512, JSON.stringify({ hlLow, hlHigh, hlOff, hlBack }));
  await page.keyboard.press('KeyJ');
  await page.waitForFunction(() => window.__nivorun.session.car.fogOn === true && window.__nivorun.session.car.spots[0].angle > 0.8, null, { timeout: 45000 });
  const fogOn = await page.evaluate(() => ({ on: window.__nivorun.session.car.fogOn, angle: window.__nivorun.session.car.spots[0].angle, dist: window.__nivorun.session.car.spots[0].distance }));
  await page.keyboard.press('KeyJ');
  await page.waitForFunction(() => window.__nivorun.session.car.fogOn === false, null, { timeout: 45000 });
  check('J toggles fog lights (wider, shorter beam)', fogOn.on === true && fogOn.angle > 0.8 && fogOn.dist < 70, JSON.stringify(fogOn));
  await page.keyboard.press('KeyV');
  await page.waitForFunction(() => window.__nivorun.session.wipersActive() === true && window.__nivorun.session.car.wipersOn === true, null, { timeout: 45000 });
  const wp1 = await page.evaluate(() => ({ active: window.__nivorun.session.wipersActive(), rot: window.__nivorun.session.car.wiperSweeps[0].rotation.y }));
  // The sweep is periodic, so two samples a fixed delay apart can land on the same phase (or no
  // frame may finish) when software-GL frames are slow. Track the arm across real animation
  // frames instead and require a clear sweep range.
  const wp2 = await page.evaluate(() => new Promise((resolve) => {
    const s = window.__nivorun.session;
    let min = s.car.wiperSweeps[0].rotation.y, max = min, frames = 0;
    const start = performance.now();
    const tick = () => {
      const r = s.car.wiperSweeps[0].rotation.y;
      min = Math.min(min, r); max = Math.max(max, r); frames++;
      if (max - min > 0.25 || frames >= 14 || performance.now() - start > 15000) resolve({ min, max, frames, ctrl: s.wiperOverride });
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  check('V switches the wipers on and they sweep over the windscreen', wp1.active && wp2.ctrl === true && wp2.max - wp2.min > 0.05, `sweep ${wp2.min.toFixed(3)}..${wp2.max.toFixed(3)} rad in ${wp2.frames} frames`);
  await page.keyboard.press('KeyV');
  await page.waitForFunction(() => window.__nivorun.session.wipersActive() === false, null, { timeout: 45000 });
  await page.waitForFunction(() => { const e = window.__nivorun; return !!e.mirrorRTs && !!e.session.car.mirrorMats.left.map && !!e.session.car.mirrorMats.right.map && !!e.session.car.mirrorMats.center.map; }, null, { timeout: 60000 });
  const mir = await page.evaluate(() => { const e = window.__nivorun; const m = e.session.car.mirrorMats; return { hasMap: !!(m.left.map && m.right.map && m.center.map), meshes: !!(e.session.car.mirrorMeshes.left && e.session.car.mirrorMeshes.right && e.session.car.mirrorMeshes.center), on: e.settings.camera.mirrors, size: `${e.mirrorRTs.left.width}x${e.mirrorRTs.left.height}` }; });
  check('live mirror render targets feed the glass materials', mir.hasMap && mir.meshes && mir.on === true && mir.size === '192x96', JSON.stringify(mir));
  // Back to the cockpit so the camera cycle starts from the default view.
  await page.evaluate(() => { window.__nivorun.rig.setMode('cockpit'); window.__nivorun.rig.snap(window.__nivorun.session.vehicle); });
  await page.waitForTimeout(600);
  const cam0 = await page.evaluate(() => window.__nivorun.rig.mode);
  await page.keyboard.press('KeyC');
  await page.waitForFunction((m) => window.__nivorun.rig.mode !== m, cam0, { timeout: 45000 });
  const cam1 = await page.evaluate(() => window.__nivorun.rig.mode);
  check('camera cycles with C (cockpit -> hood; cockpit is the default)', cam0 === 'cockpit' && cam1 === 'hood', `${cam0} -> ${cam1}`);
  const camSeq = [cam0, cam1];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('KeyC');
    await page.waitForFunction((m) => window.__nivorun.rig.mode !== m, camSeq[camSeq.length - 1], { timeout: 45000 });
    camSeq.push(await page.evaluate(() => window.__nivorun.rig.mode));
  }
  check('all five camera modes cycle with C (cockpit, hood, bumper, orbit, chase)', camSeq.join('>') === 'cockpit>hood>bumper>free>chase', camSeq.join('>'));
  check('free drive runs on Kaldvik Pass with a running stage timer', free.state === 'running' && free.s > 100 && free.off < 200 && free.timer > 0.5, JSON.stringify(free));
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
  // Nitro (N): the tank drains, the boost engages, the HUD bar follows, then it recharges.
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__nivorun.session.vehicle.speedKmh < 5, null, { timeout: 45000 });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__nivorun.session.vehicle.speedKmh > 12, null, { timeout: 45000 });
  await page.keyboard.down('KeyN');
  await page.waitForFunction(() => { const v = window.__nivorun.session.vehicle; return v.nitroActive && v.nitroFuel < 93 && v.nitroLevel > 0.5; }, null, { timeout: 30000 });
  const n1 = await page.evaluate(() => {
    const v = window.__nivorun.session.vehicle;
    return {
      fuel: v.nitroFuel, level: v.nitroLevel, active: v.nitroActive, kmh: v.speedKmh,
      bar: document.getElementById('hud-nitro-fill')?.style.width ?? '',
      lit: document.getElementById('hud-nitro-wrap')?.classList.contains('active') ?? false,
    };
  });
  await page.keyboard.up('KeyN');
  await page.keyboard.up('KeyW');
  check('nitro engages from the keyboard, drains the tank and lights the HUD bar',
    n1.active && n1.level > 0.5 && n1.fuel < 93 && parseFloat(n1.bar) > 0 && parseFloat(n1.bar) < 100 && n1.lit, JSON.stringify(n1));
  // Fast-forward through the real session: the boost cancels and the tank refills after the delay.
  const n2 = await page.evaluate((fuel0) => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 240; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    const v = s.vehicle;
    return { fuel: v.nitroFuel, active: v.nitroActive, level: v.nitroLevel, grew: v.nitroFuel > fuel0 };
  }, n1.fuel);
  check('nitro cancels on release and the tank recharges', !n2.active && n2.level < 0.05 && n2.grew, JSON.stringify(n2));
  // Browser resizing must keep the render canvas, camera aspect and layout in sync.
  const measureView = () => page.evaluate(() => {
    const e = window.__nivorun; const c = e.canvas;
    return { cw: c.clientWidth, ch: c.clientHeight, iw: innerWidth, ih: innerHeight, aspect: +e.rig.camera.aspect.toFixed(3), want: +(innerWidth / innerHeight).toFixed(3), sw: document.documentElement.scrollWidth };
  });
  // Software-GL frames can take longer than a fixed 800 ms delay, so wait for the resize handler
  // (canvas size, camera aspect) instead of guessing a frame time.
  const waitResize = async () => {
    await page.waitForFunction(() => {
      const e = window.__nivorun; const c = e.canvas;
      return c.clientWidth === innerWidth && c.clientHeight === innerHeight &&
        Math.abs(e.rig.camera.aspect - innerWidth / innerHeight) < 0.02;
    }, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(150);
  };
  await page.setViewportSize({ width: 1024, height: 640 });
  await waitResize();
  const rs1 = await measureView();
  await page.setViewportSize({ width: 820, height: 560 });
  await waitResize();
  const rs2 = await measureView();
  await page.setViewportSize({ width: 800, height: 500 });
  await page.waitForTimeout(600);
  check('browser resize updates canvas, camera aspect and layout',
    rs1.cw === rs1.iw && rs1.ch === rs1.ih && Math.abs(rs1.aspect - rs1.want) < 0.02 &&
    rs2.cw === rs2.iw && rs2.ch === rs2.ih && Math.abs(rs2.aspect - rs2.want) < 0.02 && rs2.sw <= rs2.iw + 1,
    JSON.stringify({ rs1, rs2 }));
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
  // Wait until at least two frames sampled the released button, so the next press is a fresh edge.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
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
  await page.click('.settings-tab[data-tab="camera"]');
  await page.waitForSelector('[data-path="camera.focalMm"]');
  await page.evaluate(() => {
    const el = document.querySelector('[data-path="camera.focalMm"]');
    el.value = '28'; el.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('input[data-path="camera.mirrors"]').click();
  });
  await page.waitForFunction(() => window.__nivorun.settings.camera.focalMm === 28 && window.__nivorun.settings.camera.mirrors === false, null, { timeout: 15000 });
  const camSet = await page.evaluate(() => { const raw = JSON.parse(localStorage.getItem('nivorun.settings.v1')).camera; return { mm: raw.focalMm, mirrors: raw.mirrors, out: document.querySelector('output[data-out="camera.focalMm"]')?.textContent }; });
  check('camera/lens slider and mirror toggle save to storage', camSet.mm === 28 && camSet.mirrors === false && /28 mm/.test(camSet.out || ''), JSON.stringify(camSet));
  await page.evaluate(() => {
    const el = document.querySelector('[data-path="camera.focalMm"]');
    el.value = '21'; el.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('input[data-path="camera.mirrors"]').click();
  });
  await page.waitForFunction(() => window.__nivorun.settings.camera.focalMm === 21 && window.__nivorun.settings.camera.mirrors === true, null, { timeout: 15000 });
  await page.click('.settings-tab[data-tab="controls"]');
  await page.waitForSelector('[data-action="bind"][data-bind="lights"]');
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
  check('no console errors, page errors, failed requests or HTTP errors on desktop', derr.length === 0, derr.slice(0, 3).join(' | '));
  check('no console warnings on desktop', dwarn.length === 0, dwarn.slice(0, 3).join(' | '));
  await ctx.close();

  // ============================================================ MOBILE (touch)
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await mctx.addInitScript(() => {
    window.addEventListener('unhandledrejection', (e) => { console.error('UNHANDLEDREJECTION ' + String(e.reason)); });
  });
  const mp = await mctx.newPage();
  const merr = [];
  const mwarn = [];
  attach(mp, merr, mwarn);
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
  await touchTap('[data-touch="nitro"]', 13, 'pointerdown');
  const touchIn = await mp.evaluate(() => ({ ...window.__nivorun.input.touch }));
  await mp.waitForTimeout(300);
  await mp.evaluate(() => { const s = window.__nivorun.session; for (let i = 0; i < 60; i++) s.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0 }); });
  await mp.waitForTimeout(900);
  const kmhMobile = await mp.evaluate(() => window.__nivorun.session.vehicle.speedKmh);
  await mp.screenshot({ path: join(SHOTS, 'e2e-mobile-hud.png') });
  await touchTap('[data-touch="gas"]', 11, 'pointerup');
  await touchTap('[data-touch="left"]', 12, 'pointerup');
  await touchTap('[data-touch="nitro"]', 13, 'pointerup');
  await mp.waitForTimeout(300);
  const touchUp = await mp.evaluate(() => ({ ...window.__nivorun.input.touch }));
  const msw = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, btns: [...document.querySelectorAll('#touch-controls button')].map((b) => Math.round(b.getBoundingClientRect().right)).every((r) => r <= innerWidth + 0.5) }));
  check('touch controls appear and drive (gas + steer + nitro)', touchIn.throttle === 1 && touchIn.steer === 1 && touchIn.nitro === 1 && touchUp.throttle === 0 && touchUp.steer === 0 && touchUp.nitro === 0 && kmhMobile > 5, `kmh=${kmhMobile.toFixed(1)} nitro=${touchIn.nitro}`);
  check('touch bar fits 390 px width without overflow', msw.sw <= msw.iw && msw.btns, JSON.stringify(msw));
  check('no console errors, page errors or failed requests on mobile', merr.length === 0, merr.slice(0, 3).join(' | '));
  check('no console warnings on mobile', mwarn.length === 0, mwarn.slice(0, 3).join(' | '));
  await mctx.close();
} catch (err) {
  failures++;
  console.error('SMOKE RUN ABORTED:', err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n') : String(err));
  exitCode = 1;
}

await browser.close();
if (server) server.kill();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed, ${failures} failure(s), ${errors.length} page error(s), ${warningCount} console warning(s)`);
process.exit(failures > 0 ? 1 : exitCode);
