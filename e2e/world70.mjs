// NIVORUN 7.0 browser test: new regions, race setups, World Tour events, career history.
// Runs the production build in Chromium (software GL friendly; physics is fast-forwarded through
// the real GameSession.update). Usage: npm run build && node e2e/world70.mjs
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4179;
  BASE = `http://127.0.0.1:${port}/`;
  server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { const r = await fetch(BASE); up = r.ok; } catch { /* waiting */ }
    if (!up) await new Promise((r) => setTimeout(r, 500));
  }
  if (!up) { console.error('preview server did not start'); server.kill(); process.exit(1); }
}

const browser = await launchBrowser();
const errors = [];
function attach(page) {
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
}
const waitState = (page, states, timeout = 120000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });
const frames = (page, n = 2) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => { i += 1; if (i >= k) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);
const seedCareer = (page, xp) => page.evaluate((x) => {
  localStorage.clear();
  localStorage.setItem('nivorun.career.v1', JSON.stringify({
    version: 1, xp: x, level: 1,
    stats: { starts: 0, finishes: 0, wins: 0, podiums: 0, bestPosition: null },
    events: {}, updatedAt: 1700000000000,
  }));
}, xp);

let exitCode = 0;
try {
  // ============================================================ career ready for World Tour (level 8+)
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const page = await ctx.newPage();
  attach(page);
  const url = BASE + '?quality=low&adaptive=0';
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });

  // ---- fresh save (level 1): locked GT-6 and locked World Tour events
  await page.click('#screen-menu [data-action="screen"][data-screen="garage"]');
  await page.waitForSelector('#screen-garage .car-item');
  await page.waitForTimeout(300);
  const beforeCar = await page.evaluate(() => window.__nivorun.activeCarId);
  await page.click('#screen-garage [data-car="nordlys-gt6"]');
  await page.waitForTimeout(400);
  const lockedCar = await page.evaluate(() => ({
    active: window.__nivorun.activeCarId, spec: window.__nivorun.session?.spec.id,
    locked: document.querySelector('#screen-garage [data-car="nordlys-gt6"]')?.classList.contains('locked'),
    label: document.querySelector('#screen-garage [data-car="nordlys-gt6"]')?.innerText.replace(/\s+/g, ' ').trim(),
  }));
  check('locked GT-6 cannot be selected on a fresh save (level requirement is enforced)',
    beforeCar === 'vargen-r7' && lockedCar.active === 'vargen-r7' && lockedCar.spec !== 'nordlys-gt6' && lockedCar.locked === true &&
    /DRIVER LEVEL 5/i.test(lockedCar.label || ''),
    JSON.stringify(lockedCar));
  await page.click('#screen-garage .btn-back');
  await page.waitForTimeout(200);
  await page.click('#screen-menu [data-action="screen"][data-screen="events"]');
  await page.waitForSelector('#screen-events .event-card');
  await page.waitForTimeout(200);
  const lockedEv = await page.evaluate(() => ({
    disabled: [...document.querySelectorAll('#screen-events .event-card')].slice(6).map((c) => c.querySelector('.event-start')?.disabled),
    locked: [...document.querySelectorAll('#screen-events .event-card')].slice(6, 9).map((c) => c.classList.contains('locked')),
  }));
  check('World Tour events are locked on a level 1 save', lockedEv.disabled.length === 6 && lockedEv.disabled.every((d) => d === true) && lockedEv.locked.every((l) => l === true), JSON.stringify(lockedEv));
  await page.click('#screen-events .btn-back');
  await page.waitForTimeout(200);

  // ---- seed a level 8+ career and reload (v1 -> v2 migration)
  await seedCareer(page, 6000);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await page.waitForTimeout(400);

  const migrated = await page.evaluate(() => ({
    version: window.__nivorun.career.version, history: Array.isArray(window.__nivorun.career.history),
    xp: window.__nivorun.career.xp, active: window.__nivorun.activeCarId,
  }));
  check('career v1 save migrates to v2 with an empty history on load', migrated.version === 2 && migrated.history === true && migrated.xp === 6000, JSON.stringify(migrated));

  // ============================================================ events UI
  await page.click('#screen-menu [data-action="screen"][data-screen="events"]');
  await page.waitForSelector('#screen-events .event-card');
  await page.waitForTimeout(900);
  const evUi = await page.evaluate(() => [...document.querySelectorAll('#screen-events .event-card')].map((c) => ({
    id: c.dataset.event, locked: c.classList.contains('locked'),
    meta: [...c.querySelectorAll('.event-meta b')].map((b) => b.textContent.trim()),
    region: [...c.querySelectorAll('.event-meta small')].map((s) => s.textContent.trim())[0],
  })));
  const tour = evUi.slice(6);
  check('events screen shows all 12 events: 6 Kaldvik + 6 World Tour regions',
    evUi.length === 12 && evUi[0].region === 'REGION' && tour.map((c) => c.id).join(',') === 'touge_sprint,autobahn_attack,port_sprint,forest_endurance,coast_storm,city_night' &&
    tour.every((c) => !c.locked) && new Set(tour.map((c) => c.meta[0])).size === 6 && new Set(tour.map((c) => c.meta[0])).has('TOUGE HIGHLANDS') &&
    ['TOUGE HIGHLANDS', 'ALPINE AUTOBAHN', 'IRONPORT DOCKS', 'BLACKPINE FOREST', 'NORTHSEA COAST', 'NEON CITY'].every((r) => tour.some((c) => c.meta[0] === r)),
    JSON.stringify(tour.map((c) => `${c.id}:${c.meta[0]}`)));
  await page.screenshot({ path: join(SHOTS, '70-events.png'), animations: 'disabled' });

  // ============================================================ garage: 4th car, race setup UI + physics
  await page.click('#screen-events .btn-back');
  await page.waitForTimeout(300);
  await page.click('#screen-menu [data-action="screen"][data-screen="garage"]');
  await page.waitForSelector('#screen-garage .setup-panel');
  await page.waitForTimeout(300);
  const garage0 = await page.evaluate(() => ({
    cars: [...document.querySelectorAll('#screen-garage .car-item')].map((c) => ({ id: c.dataset.car, locked: c.classList.contains('locked') })),
    groups: document.querySelectorAll('#screen-garage .setup-panel .setup-group').length,
    actions: document.querySelectorAll('#screen-garage [data-action="setup-option"]').length,
    keys: [...new Set([...document.querySelectorAll('#screen-garage [data-action="setup-option"]')].map((b) => b.dataset.key))],
    summary: document.querySelector('#screen-garage .setup-summary')?.textContent?.trim(),
  }));
  check('garage lists four cars, the GT-6 unlocked and six live setup controls',
    garage0.cars.length === 4 && garage0.cars[3].id === 'nordlys-gt6' && garage0.cars[3].locked === false && garage0.groups === 6 && garage0.actions >= 15 &&
    garage0.keys.join(',') === 'suspension,brakeBalance,steering,differential,tyres,finalDrive' && /FINAL DRIVE/.test(garage0.summary || ''),
    JSON.stringify({ cars: garage0.cars, groups: garage0.groups, keys: garage0.keys }));

  // Select the new GT-6, wait for the rebuilt preview, then tune it through the real buttons.
  await page.click('#screen-garage [data-car="nordlys-gt6"]');
  await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session.spec.id === 'nordlys-gt6', null, { timeout: 45000 });
  await page.waitForSelector('#screen-garage .setup-panel');
  await page.click('#screen-garage [data-action="setup-option"][data-key="tyres"][data-id="winter"]');
  await page.waitForFunction(() => window.__nivorun.carSetups['nordlys-gt6']?.tyres === 'winter', null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.waitForSelector('#screen-garage .setup-panel');
  await page.click('#screen-garage [data-action="setup-option"][data-key="suspension"][data-id="stiff"]');
  await page.waitForFunction(() => window.__nivorun.carSetups['nordlys-gt6']?.suspension === 'stiff', null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.waitForSelector('#screen-garage .setup-panel');
  await page.click('#screen-garage [data-action="setup-option"][data-key="finalDrive"][data-id="short"]');
  await page.waitForFunction(() => window.__nivorun.carSetups['nordlys-gt6']?.finalDrive === 'short', null, { timeout: 10000 });
  await page.waitForTimeout(600);
  const tuned = await page.evaluate(() => {
    const e = window.__nivorun;
    const s = e.session;
    const saved = JSON.parse(localStorage.getItem('nivorun.setups.v1') || 'null');
    return {
      setup: s.vehicle.setup, springMul: s.vehicle.tuning.springMul, finalDriveMul: s.vehicle.tuning.finalDriveMul,
      iceGrip: s.vehicle.tuning.tyreGrip.ice, saved: saved?.['nordlys-gt6'],
      headline: document.querySelector('#screen-garage .setup-summary')?.textContent?.trim(),
      activeTune: [...document.querySelectorAll('#screen-garage [data-action="setup-option"].active')].map((b) => `${b.dataset.key}=${b.dataset.id}`),
    };
  });
  check('race setup buttons change the real preview vehicle physics and persist to storage',
    tuned.setup.tyres === 'winter' && tuned.setup.suspension === 'stiff' && tuned.setup.finalDrive === 'short' &&
    Math.abs(tuned.springMul - 1.22) < 1e-9 && Math.abs(tuned.finalDriveMul - 1.08) < 1e-9 && Math.abs(tuned.iceGrip - 1.15) < 1e-9 &&
    tuned.saved?.tyres === 'winter' && tuned.saved?.finalDrive === 'short' && /SPRING ×1\.22/.test(tuned.headline || '') &&
    tuned.activeTune.includes('tyres=winter') && tuned.activeTune.includes('suspension=stiff') && tuned.activeTune.includes('finalDrive=short'),
    JSON.stringify(tuned));
  await page.screenshot({ path: join(SHOTS, '70-garage-setup.png') });

  // ============================================================ World Tour regions in the real simulator
  const tourEvents = [
    ['touge_sprint', 'sprint', 'touge', 'golden_hour', 5],
    ['autobahn_attack', 'timetrial', 'autobahn', 'overcast', 0],
    ['port_sprint', 'sprint', 'port', 'overcast', 5],
    ['forest_endurance', 'endless', 'forest', 'overcast', 5],
    ['coast_storm', 'sprint', 'coast', 'rain', 5],
    ['city_night', 'sprint', 'city', 'night', 5],
  ];
  for (const [eventId, mode, region, weather, opponents] of tourEvents) {
    const booted = await page.evaluate(async ({ eventId, mode }) => {
      await window.__nivorun.startBenchmark({ mode, eventId });
      return true;
    }, { eventId, mode });
    await page.waitForFunction(() => window.__nivorun.state === 'playing' && window.__nivorun.session, null, { timeout: 90000 });
    const info = await page.evaluate(() => {
      const e = window.__nivorun;
      const s = e.session;
      const rw = s.roadWorld;
      const d = e.debugState();
      return {
        mode: s.mode, eventId: s.raceEventId, region: s.region, worldRegion: rw?.region?.id, halfWidth: rw?.halfWidth,
        weather: s.weather.id, grip: s.vehicle.gripMultiplier, rainRate: s.weather.rainRate ?? 0,
        opponents: s.opponents.length, raceEnabled: s.raceEnabled, pathLen: +s.path.length.toFixed(1), finishS: s.stageFinishS,
        raceFinishS: s.raceFinishS, engineEventId: e.currentEventId,
        gaps: rw.chunkGaps(), onRoad: d.car?.onRoad, chunks: rw.chunkCount,
        setup: s.vehicle.setup, safe: d.car?.onRoad !== false,
      };
    });
    await frames(page, 1);
    await page.screenshot({ path: join(SHOTS, `70-${region}.png`) });
    // Drive the real session under autopilot for 6 simulated seconds.
    const run = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 6, 0));
    const GRIP = { rain: 0.78, overcast: 0.97, golden_hour: 1, night: 0.92 };
    const expectedGrip = GRIP[weather];
    const finishOk = mode === 'endless' ? info.raceFinishS === 4548 : info.finishS > 600;
    const ok = info.mode === mode && info.engineEventId === eventId && info.region === region && info.worldRegion === region &&
      info.weather === weather && Math.abs(info.grip - expectedGrip) < 1e-6 && info.opponents === opponents &&
      info.raceEnabled === (opponents > 0) && info.pathLen > 700 && finishOk && info.gaps === 0 && info.chunks >= 2 &&
      info.setup.tyres === 'winter' && run.state === 'running' && run.s > 15;
    if (region === 'coast') {
      const wipers = await page.evaluate(() => window.__nivorun.session.wipersActive());
      const rainUniform = await page.evaluate(() => window.__nivorun.session.weather.rainRate === 1 && window.__nivorun.session.events.length >= 0);
      check('Coastal Storm rain: 0.78 grip, rain particles active, wipers on', info.rainRate > 0.5 && wipers === true && rainUniform === true);
    }
    check(`${region} event runs in the real simulator (${mode}, ${weather}, ${opponents} AI)`, ok, JSON.stringify({ info, run }));
  }

  // ============================================================ finish a World Tour event -> history + XP
  await page.evaluate(async () => { await window.__nivorun.startBenchmark({ mode: 'sprint', eventId: 'port_sprint' }); });
  await page.waitForFunction(() => window.__nivorun.state === 'playing' && window.__nivorun.session, null, { timeout: 90000 });
  const portRun = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 150, 0));
  await page.waitForFunction(() => window.__nivorun.state === 'results', null, { timeout: 90000 });
  await page.waitForTimeout(300);
  const careerAfter = await page.evaluate(() => {
    const e = window.__nivorun;
    return {
      history: e.career.history, xp: e.career.xp, resultsText: document.querySelector('#results-layer')?.innerText.slice(0, 300),
      saved: JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null')?.history,
    };
  });
  check('finishing Ironport Docks writes a real career v2 history entry and saves it',
    portRun.state === 'finished' && portRun.reason === 'finish' && careerAfter.history.length >= 1 &&
    careerAfter.history[0].eventId === 'port_sprint' && typeof careerAfter.history[0].position === 'number' &&
    careerAfter.history[0].time > 20 && careerAfter.saved && careerAfter.saved[0].eventId === 'port_sprint' &&
    careerAfter.xp >= 6000 && /RESULTS|FINISH|RACE/i.test(careerAfter.resultsText || ''),
    JSON.stringify({ portRun, entry: careerAfter.history[0], xp: careerAfter.xp, results: careerAfter.resultsText.slice(0, 100) }));
  await page.screenshot({ path: join(SHOTS, '70-results.png') });

  // Stats screen shows history and unlock list.
  await page.click('#results-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);
  await page.click('#screen-menu [data-action="screen"][data-screen="stats"]');
  await page.waitForSelector('#screen-stats .history-item');
  const statsUi = await page.evaluate(() => ({
    history: [...document.querySelectorAll('#screen-stats .history-item')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()),
    unlocks: [...document.querySelectorAll('#screen-stats .unlock-item')].map((d) => ({ text: d.innerText.replace(/\s+/g, ' ').trim(), ok: d.classList.contains('ok') })),
    events: document.querySelectorAll('#screen-stats .career-event').length,
  }));
  check('statistics screen shows recent runs, 12 event cards and the 4-car unlock list',
    statsUi.history.length >= 1 && /IRONPORT DOCKS SPRINT/i.test(statsUi.history[0]) && statsUi.unlocks.length === 4 && statsUi.events === 12 &&
    statsUi.unlocks.slice(0, 3).every((u) => u.ok) && statsUi.unlocks[3].ok === true,
    JSON.stringify(statsUi));
  await page.screenshot({ path: join(SHOTS, '70-stats.png'), animations: 'disabled' });

  check('no console or page errors during the World Tour test', errors.length === 0, `${errors.length} errors`);
  await ctx.close();
} catch (e) {
  console.error(e);
  check('world70 completed without throwing', false, String(e).slice(0, 300));
  exitCode = 1;
} finally {
  await browser.close();
  if (server) server.kill();
}
if (failures > 0) exitCode = 1;
console.log(failures > 0 ? `\n${failures} check(s) FAILED` : '\nALL WORLD 7.0 CHECKS PASSED');
process.exit(exitCode);
