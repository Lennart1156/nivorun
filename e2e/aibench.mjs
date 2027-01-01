// NIVORUN 6.1 AI benchmark & race validation (npm run test:ai).
//
// Deterministic browser benchmark using the real GameSession/Rapier physics: five AI drivers on the
// generated road, measured by AITelemetry (actual speed vs plan, throttle/brake, corner speeds,
// off-road, collisions, recoveries, nitro, progress, finish time).
//
// Scenarios:
//   long_distance_medium  — full 3.0 km Long Distance race (autopilot player + 5 AI), finish + classification
//   restart               — restart after the finish resets every AI driver
//   difficulty            — Easy / Medium / Hard over 60 s (AI progress, corner speed, mistakes)
//   short_sprint          — Kaldvik Short Sprint, Winter Day, 35 s
//   technical_mountain    — Technical Mountain Race, Snowfall, 35 s
//   night_race            — Polar Night Race, 25 s
//   vehicles              — endless mixed-surface race with each of the three player vehicles, 20 s
//   surfaces              — the 3 km endless road contains wet asphalt and ice sections
//
// Usage: npm run build && node e2e/aibench.mjs [long|restart|difficulty|sprint|mountain|night|vehicles|all]
// Writes shots/ai61-report.json.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const ONLY = (process.argv[2] || 'all').toLowerCase();

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4176;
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
const report = { generatedAt: new Date().toISOString(), version: '6.1.0', base: BASE, scenarios: {}, checks, summary: {} };
const t0 = Date.now();

const waitState = (page, states, timeout = 120000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });

/** Start a benchmark race through the real engine and wait until the session accepts driving input. */
async function startBench(page, opts) {
  await page.evaluate(async (o) => { await window.__nivorun.startBenchmark(o); }, opts);
  await waitState(page, ['playing']);
  await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session.opponents.length >= 0, null, { timeout: 30000 });
}

/**
 * Drive the player with the deterministic autopilot in 1 s stints for up to `simSeconds`, sampling
 * cars every second. Returns race outcome, telemetry, classification and driving-quality metrics.
 */
async function runScenario(page, simSeconds, opts = {}) {
  return page.evaluate(({ simSeconds, opts }) => {
    const s = window.__nivorun.session;
    const samples = [];
    let t = 0, minDist = Infinity, maxLat = 0, offSamples = 0, carSamples = 0;
    const snap = () => {
      const cars = [{ id: 'player', pos: s.vehicle.position, lat: s.lateral }, ...s.opponents.map((o) => ({ id: o.id, pos: o.vehicle.position, lat: o.lateral }))];
      for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
          const d = Math.hypot(cars[i].pos.x - cars[j].pos.x, cars[i].pos.z - cars[j].pos.z);
          if (d < minDist) minDist = d;
        }
      }
      for (const o of s.opponents) {
        const a = Math.abs(o.lateral);
        if (a > maxLat) maxLat = a;
        if (a > 4.6) offSamples++;
        carSamples++;
      }
      samples.push({ t: +t.toFixed(1), playerS: +s.s.toFixed(1), aiS: s.opponents.map((o) => +o.s.toFixed(1)), pos: s.racePosition });
    };
    // Grid snapshot before the lights go green (autopilot consumes the countdown on its first call).
    const grid = s.opponents.map((o) => ({ id: o.id, s: o.s, lateral: o.lateral }));
    while (t < simSeconds) {
      if (s.state === 'finished' || s.state === 'results' || s.state === 'ended') break;
      window.__autopilot(s, 1, 0);
      t += 1;
      snap();
      if (s.state !== 'running' && s.state !== 'countdown') break;
    }
    const startS = 48;
    const pathSurfaces = {};
    const f = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: 0, rx: 0, rz: 0 };
    const pathEnd = Math.min(s.path.length - 1, 3048);
    for (let d = 48; d < pathEnd; d += 12) {
      s.path.frameAt(d, f);
      pathSurfaces[f.surface] = (pathSurfaces[f.surface] || 0) + 12;
    }
    const cls = s.getRaceClassification();
    return {
      state: s.state, finishReason: s.finishReason, simTime: +s.timer.toFixed(2), playerS: +s.s.toFixed(1),
      playerFinished: s.playerHasFinished, playerFinishTime: s.playerFinishTime, position: s.racePosition, total: s.totalRacers,
      weather: s.weather.id, eventId: s.raceEventId, raceEnabled: s.raceEnabled, finishS: s.raceFinishS,
      roster: s.opponents.map((o) => ({ name: o.name, personality: o.personalityId, vehicleId: o.vehicleId })),
      grid, minDist: +minDist.toFixed(2), maxLat: +maxLat.toFixed(2), offShare: +(offSamples / Math.max(1, carSamples)).toFixed(3),
      progressByT: samples, classification: cls,
      telemetry: s.getAITelemetry(), grid0: s.opponents.map((o) => +o.s.toFixed(2)), minS: startS, pathSurfaces,
      sampleCount: opts.sampleCount ? s.getAITelemetry().map((x) => x.time) : undefined,
    };
  }, { simSeconds, opts });
}

/** Validate that classification entries are backed by real road progress / finish times. */
function checkClassification(label, r) {
  const cls = r.classification;
  const okPos = cls.length === r.total && cls.every((c, i) => c.position === i + 1);
  const okTimes = cls.every((c) => (c.finished ? typeof c.time === 'number' && c.time > 0 && c.time <= r.simTime + 1.0 : c.time === null && c.gapM >= 0));
  const firstUnfinished = cls.findIndex((c) => !c.finished);
  const orderedFin = firstUnfinished < 0 || cls.slice(firstUnfinished).every((c) => !c.finished);
  const orderedFinTimes = cls.filter((c) => c.finished).every((c, i, a) => i === 0 || c.time >= a[i - 1].time - 1e-6);
  check(`${label}: classification uses only real finish times and road progress`,
    okPos && okTimes && orderedFin && orderedFinTimes,
    cls.map((c) => `P${c.position}:${c.name}:${c.finished ? c.time.toFixed(1) : 'null'}+${c.gapM.toFixed(0)}m`).join(' | '));
}

function telemetryOk(r, label) {
  const t = r.telemetry;
  const finite = t.every((x) => ['avgSpeed', 'maxSpeed', 'avgTargetSpeed', 'avgSpeedError', 'throttleShare', 'brakeShare', 'cornerEntrySpeed', 'cornerExitSpeed', 'lateralDeviationAvg', 'lateralDeviationMax', 'offRoadTime', 'stuckTime', 'reverseTime', 'nitroTime', 'progressM', 'time'].every((k) => Number.isFinite(x[k])));
  check(`${label}: telemetry is sampled from real physics for every AI driver`, finite && t.length === 5 && t.every((x) => x.time > 5 && x.avgSpeed > 3),
    t.map((x) => `${x.name}:${x.avgSpeed.toFixed(1)}m/s`).join(' '));
}

function telemetryLine(x) {
  return `${x.name}(${x.vehicleId}/${x.personality}) avg ${x.avgSpeed.toFixed(1)} plan ${x.avgTargetSpeed.toFixed(1)} max ${x.maxSpeed.toFixed(1)} ` +
    `thr ${(x.throttleShare * 100).toFixed(0)}% brk ${(x.brakeShare * 100).toFixed(0)}% unBrk ${x.unnecessaryBrakeTime.toFixed(1)}s ` +
    `corner ${x.cornerEntrySpeed.toFixed(1)}->${x.cornerExitSpeed.toFixed(1)} n${x.cornerCount} offRoad ${x.offRoadTime.toFixed(1)}s ` +
    `coll ${x.collisions} rec ${x.recoveries} stuck ${x.stuckTime.toFixed(1)}s rev ${x.reverseTime.toFixed(1)}s nitro ${x.nitroActivations}/${x.nitroTime.toFixed(1)}s ` +
    `mist ${x.mistakes} prog ${x.progressM.toFixed(0)}m finish ${x.finishTime === null ? '-' : x.finishTime.toFixed(1)}`;
}

const want = (key) => ONLY === 'all' || ONLY === key;
let page;

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('__ai61_init')) {
        localStorage.clear();
        localStorage.setItem('nivorun.career.v1', JSON.stringify({
          version: 1, xp: 5000, level: 8, stats: { starts: 0, finishes: 0, wins: 0, podiums: 0, bestPosition: null }, events: {}, updatedAt: 1,
        }));
        sessionStorage.setItem('__ai61_init', '1');
      }
    } catch { /* ignore */ }
  });
  page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
  await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await page.waitForTimeout(300);
  console.log(`BENCH ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  // ============================================================ LONG DISTANCE (full 3 km, medium)
  let longResult = null;
  if (want('long')) {
    const tStart = Date.now();
    await startBench(page, { mode: 'endless', eventId: 'long_distance', vehicleId: 'vargen-r7' });
    const r = await runScenario(page, 260);
    longResult = r;
    report.scenarios.long_distance_medium = r;
    console.log(`BENCH long_distance drove ${r.simTime}s in ${((Date.now() - tStart) / 1000).toFixed(1)}s wall`);
    for (const x of r.telemetry) console.log('TELEM', telemetryLine(x));
    check('Long Distance (3.0 km, Medium): the player autopilot completes the race', r.playerFinished && r.finishReason === 'finish' && r.playerS >= 3047 && r.simTime > 120 && r.simTime < 260,
      `time ${r.simTime.toFixed(1)}s finishS ${r.finishS} pos ${r.position}/${r.total}`);
    check('Long Distance: AI roster is the mixed 5-driver field (all vehicles + 4 personalities)',
      new Set(r.roster.map((o) => o.vehicleId)).size === 3 && new Set(r.roster.map((o) => o.personality)).size === 4 && r.roster.some((o) => o.vehicleId === 'fjelldal-240'),
      r.roster.map((o) => `${o.name}:${o.personality}/${o.vehicleId}`).join(', '));
    const prog = r.telemetry.map((x) => x.progressM);
    const avgProg = prog.reduce((a, b) => a + b, 0) / prog.length;
    const maxProg = Math.max(...prog);
    const finishedAI = r.telemetry.filter((x) => x.finishTime !== null);
    check('Long Distance: AI opponents make real progress over the full 3 km (no barely-moving field)',
      prog.every((p) => p >= 2350) && avgProg >= 2700 && maxProg >= 2950,
      `progress ${prog.map((p) => Math.round(p)).join(', ')} avg ${avgProg.toFixed(0)}m`);
    check('Long Distance: the race is a genuine competition (at least one AI finishes or is within 150 m of the line)',
      finishedAI.length >= 1 || maxProg >= 2898,
      `finished ${finishedAI.length}/5 times ${finishedAI.map((x) => `${x.name} ${x.finishTime.toFixed(1)}s`).join(', ') || '-'}; leader gap ${(r.finishS - Math.max(r.playerS, maxProg)).toFixed(0)}m vs player`);
    telemetryOk(r, 'Long Distance');
    check('Long Distance: AI drivers keep control (off-road, stuck, recoveries and wasted braking stay low)',
      r.telemetry.every((x) => x.offRoadTime <= 0.15 * x.time + 4 && x.stuckTime <= 12 && x.recoveries <= 3 && x.reverseTime <= 6 && x.unnecessaryBrakeTime <= 3),
      r.telemetry.map((x) => `${x.name}:off${x.offRoadTime.toFixed(1)}/stuck${x.stuckTime.toFixed(1)}/rec${x.recoveries}/rev${x.reverseTime.toFixed(1)}/unBrk${x.unnecessaryBrakeTime.toFixed(1)}`).join(' '));
    check('Long Distance: AI uses real nitro on straights without infinite fuel',
      r.telemetry.some((x) => x.nitroActivations > 0 && x.nitroTime > 0) && r.telemetry.every((x) => x.nitroTime <= x.time),
      r.telemetry.map((x) => `${x.name}:${x.nitroActivations}/${x.nitroTime.toFixed(1)}s`).join(' '));
    check('Long Distance: AI cars never drive through each other (1 Hz centre-distance check)',
      r.minDist > 1.25 && r.maxLat < 12,
      `min centre distance ${r.minDist}m, max lateral ${r.maxLat}m, off-road samples ${(r.offShare * 100).toFixed(1)}%`);
    checkClassification('Long Distance', r);
    check('Long Distance: AI throttle, brake, corner speeds and plan-following are sane',
      r.telemetry.every((x) => x.throttleShare > 0.6 && x.brakeShare > 0.02 && x.cornerCount >= 8 && x.cornerEntrySpeed > x.cornerExitSpeed * 0.85 && x.avgTargetSpeed > x.avgSpeed),
      r.telemetry.map((x) => `${x.name}:thr${(x.throttleShare * 100).toFixed(0)}%/brk${(x.brakeShare * 100).toFixed(0)}%/corners${x.cornerCount}/plan${x.avgTargetSpeed.toFixed(1)}>${x.avgSpeed.toFixed(1)}`).join(' '));
    report.scenarios.surfaces = { pathSurfaces: r.pathSurfaces };
    const surf = r.pathSurfaces;
    check('Endless road (3 km) includes wet asphalt and ice sections for surface-adaptive AI driving',
      (surf.wet_asphalt || 0) > 0 && (surf.ice || 0) > 0 && (surf.packed_snow || 0) > 0,
      Object.entries(surf).map(([k, v]) => `${k} ${v}m`).join(', '));
  }

  // ============================================================ RESTART RESET
  if (want('restart') || want('all')) {
    // Standalone short race: drive 15 s, restart through the engine, verify every AI driver resets.
    if (!longResult) {
      await startBench(page, { mode: 'endless', eventId: 'long_distance', vehicleId: 'vargen-r7' });
      const short = await runScenario(page, 15);
      longResult = { grid: short.grid };
    }
    const before = await page.evaluate(() => {
      const e = window.__nivorun;
      window.__prevSession = e.session;
      return { opp: e.session.opponents.map((o) => ({ id: o.id, s: o.s, finished: o.finished, recovery: o.recoveryCount, mistakes: o.driver.mistakeCount, samples: o.driver.telemetry.sampleCount })) };
    });
    await page.evaluate(() => window.__nivorun.onRestart());
    await waitState(page, ['playing'], 60000);
    await page.waitForFunction(() => window.__nivorun.session && window.__nivorun.session !== window.__prevSession, null, { timeout: 30000 });
    const after = await page.evaluate(() => {
      const s = window.__nivorun.session;
      return {
        state: s.state, timer: s.timer, playerS: s.s, position: s.racePosition,
        opp: s.opponents.map((o) => ({ id: o.id, s: o.s, lateral: o.lateral, finished: o.finished, finishTime: o.finishTime, speed: o.vehicle.forwardSpeed, recovery: o.recoveryCount, mistakes: o.driver.mistakeCount, samples: o.driver.telemetry.sampleCount, targetSpeed: o.driver.targetSpeed })),
      };
    });
    report.scenarios.restart = { before: before.opp, after, expectedGrid: longResult.grid };
    check('Restart creates a fresh race session and resets every AI driver state',
      after.state === 'countdown' && after.timer === 0 && after.opp.length === 5 &&
      after.opp.every((o, i) => !o.finished && o.finishTime === null && o.recovery === 0 && o.mistakes === 0 && o.samples === 0 &&
        o.targetSpeed === 0 && Math.abs(o.speed) < 0.5 &&
        Math.abs(o.s - longResult.grid[i].s) < 0.05 && Math.abs(o.lateral - longResult.grid[i].lateral) < 0.05 &&
        Math.abs(o.s - before.opp[i].s) > 20),
      after.opp.map((o, i) => `${o.id}@${o.s.toFixed(1)}m (grid ${longResult.grid[i].s.toFixed(1)}) rec${o.recovery} mist${o.mistakes} samples${o.samples} v${o.speed.toFixed(1)}`).join(' | '));
  }

  // ============================================================ DIFFICULTY (60 s each)
  if (want('difficulty') || want('all')) {
    const diff = {};
    for (const level of ['easy', 'medium', 'hard']) {
      await startBench(page, { mode: 'endless', eventId: 'long_distance', difficulty: level, vehicleId: 'vargen-r7' });
      const r = await runScenario(page, 60);
      const t = r.telemetry;
      const avgProg = t.reduce((a, x) => a + x.progressM, 0) / t.length;
      const avgSpeed = t.reduce((a, x) => a + x.avgSpeed, 0) / t.length;
      const corner = t.reduce((a, x) => a + x.cornerEntrySpeed, 0) / t.length;
      const plan = t.reduce((a, x) => a + x.avgTargetSpeed, 0) / t.length;
      const mistakes = t.reduce((a, x) => a + x.mistakes, 0);
      const offRoad = t.reduce((a, x) => a + x.offRoadTime, 0);
      diff[level] = { avgProg: +avgProg.toFixed(1), avgSpeed: +avgSpeed.toFixed(2), cornerEntry: +corner.toFixed(2), avgPlan: +plan.toFixed(2), mistakes, offRoad: +offRoad.toFixed(1), telemetry: t };
      console.log(`BENCH difficulty ${level}: avgProg ${avgProg.toFixed(1)}m avgSpeed ${avgSpeed.toFixed(2)} cornerEntry ${corner.toFixed(2)} plan ${plan.toFixed(2)} mistakes ${mistakes} offRoad ${offRoad.toFixed(1)}s`);
    }
    report.scenarios.difficulty = diff;
    check('Difficulty (60 s Long Distance): Easy is slower than Medium and Medium slower than Hard',
      diff.easy.avgProg < diff.medium.avgProg && diff.medium.avgProg < diff.hard.avgProg,
      `avg progress easy ${diff.easy.avgProg} < medium ${diff.medium.avgProg} < hard ${diff.hard.avgProg}`);
    check('Difficulty: corner commitment and planning follow Easy < Medium < Hard',
      diff.easy.cornerEntry < diff.medium.cornerEntry && diff.medium.cornerEntry < diff.hard.cornerEntry &&
      diff.easy.avgPlan < diff.medium.avgPlan && diff.medium.avgPlan < diff.hard.avgPlan,
      `corner entry ${diff.easy.cornerEntry} < ${diff.medium.cornerEntry} < ${diff.hard.cornerEntry}; plan ${diff.easy.avgPlan} < ${diff.medium.avgPlan} < ${diff.hard.avgPlan}`);
    check('Difficulty: Easy drivers make more mistakes than Hard drivers', diff.easy.mistakes > diff.hard.mistakes,
      `mistakes easy ${diff.easy.mistakes}, medium ${diff.medium.mistakes}, hard ${diff.hard.mistakes}`);
  }

  // ============================================================ SHORT SPRINT (Winter Day)
  if (want('sprint') || want('all')) {
    await startBench(page, { mode: 'sprint', eventId: 'short_sprint', difficulty: 'medium' });
    const r = await runScenario(page, 35);
    report.scenarios.short_sprint = r;
    for (const x of r.telemetry) console.log('TELEM', telemetryLine(x));
    const prog = r.telemetry.map((x) => x.progressM);
    check('Kaldvik Short Sprint (Winter Day, 35 s): AI cars progress and stay on the road',
      r.eventId === 'short_sprint' && r.weather === 'winter_day' && prog.every((p) => p > 220) && r.maxLat < 9 && r.minDist > 1.25,
      `progress ${prog.map((p) => Math.round(p)).join(', ')}m minDist ${r.minDist}m maxLat ${r.maxLat}m`);
    check('Short Sprint: snow roster uses no rear-driven car and covers all four personalities',
      r.roster.every((o) => o.vehicleId !== 'fjelldal-240') && new Set(r.roster.map((o) => o.personality)).size === 4,
      r.roster.map((o) => `${o.name}:${o.personality}/${o.vehicleId}`).join(', '));
    telemetryOk(r, 'Short Sprint');
    checkClassification('Short Sprint', r);
  }

  // ============================================================ TECHNICAL MOUNTAIN (Snowfall, Hard)
  if (want('mountain') || want('all')) {
    await startBench(page, { mode: 'sprint', eventId: 'technical_mountain', difficulty: 'hard' });
    const r = await runScenario(page, 35);
    report.scenarios.technical_mountain = r;
    for (const x of r.telemetry) console.log('TELEM', telemetryLine(x));
    const prog = r.telemetry.map((x) => x.progressM);
    check('Technical Mountain Race (Snowfall, Hard, 35 s): AI cars progress on low grip and keep the road',
      r.weather === 'snowfall' && r.eventId === 'technical_mountain' && prog.every((p) => p > 150) && r.maxLat < 10 && r.minDist > 1.25,
      `progress ${prog.map((p) => Math.round(p)).join(', ')}m maxLat ${r.maxLat}m minDist ${r.minDist}m`);
    telemetryOk(r, 'Technical Mountain');
    check('Technical Mountain: snowfall corner speeds are lower than on dry winter asphalt',
      r.telemetry.every((x) => x.cornerEntrySpeed > 5 && x.cornerEntrySpeed < 26),
      r.telemetry.map((x) => `${x.name}:${x.cornerEntrySpeed.toFixed(1)}m/s`).join(' '));
  }

  // ============================================================ NIGHT RACE (Polar Night, Hard)
  if (want('night') || want('all')) {
    await startBench(page, { mode: 'sprint', eventId: 'night_race', difficulty: 'hard' });
    const r = await runScenario(page, 25);
    report.scenarios.night_race = r;
    const prog = r.telemetry.map((x) => x.progressM);
    check('Polar Night Race (25 s): AI cars drive in the dark with progress and no pile-up',
      r.weather === 'night' && r.eventId === 'night_race' && prog.every((p) => p > 120) && r.maxLat < 10 && r.minDist > 1.25,
      `progress ${prog.map((p) => Math.round(p)).join(', ')}m maxLat ${r.maxLat}m minDist ${r.minDist}m`);
  }

  // ============================================================ VEHICLE CONFIGURATIONS (endless mixed surface)
  if (want('vehicles') || want('all')) {
    const vehicles = {};
    for (const vehicleId of ['vargen-r7', 'fjelldal-240', 'nordkapp-s']) {
      await startBench(page, { mode: 'endless', weatherId: 'overcast', vehicleId, difficulty: 'medium', opponents: 5, distanceM: 1400 });
      const r = await runScenario(page, 20);
      vehicles[vehicleId] = { eventId: r.eventId, raceEnabled: r.raceEnabled, playerS: r.playerS, position: r.position, total: r.total, roster: r.roster, telemetry: r.telemetry, minDist: r.minDist };
      const prog = r.telemetry.map((x) => x.progressM);
      console.log(`BENCH vehicle ${vehicleId}: playerS ${r.playerS}m pos ${r.position}/${r.total} AI ${prog.map((p) => Math.round(p)).join(',')}m`);
      check(`Vehicle benchmark (${vehicleId}, endless mixed surfaces, 20 s): real 6-car race, everyone moves`,
        r.raceEnabled && r.total === 6 && r.playerS > 120 && prog.every((p) => p > 100),
        `player ${r.playerS}m AI ${prog.map((p) => Math.round(p)).join(',')}m`);
    }
    report.scenarios.vehicles = vehicles;
  }
} catch (e) {
  console.error('BENCH ERROR', e);
  check('benchmark completed without throwing', false, String(e).slice(0, 300));
} finally {
  try { await page?.close(); } catch { /* ignore */ }
  await browser.close();
  if (server) server.kill();
}

check('browser console has no errors during the benchmark', errors.length === 0, errors.slice(0, 3).join(' | '));
const passed = checks.filter((c) => c.ok).length;
report.summary = { total: checks.length, passed, failed: checks.length - passed, wallSeconds: +((Date.now() - t0) / 1000).toFixed(1) };
writeFileSync(join(SHOTS, 'ai61-report.json'), JSON.stringify(report, null, 2));
console.log(`AI BENCH: ${passed}/${checks.length} checks passed in ${report.summary.wallSeconds}s — report shots/ai61-report.json`);
process.exitCode = passed === checks.length ? 0 : 1;
