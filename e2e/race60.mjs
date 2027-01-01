// NIVORUN 6.0 competitive racing E2E: events, AI grid, real race positions, HUD, overtaking,
// finish/classification/career, restart, time-trial ghost record + replay + persistence + toggle,
// long-distance endless race streaming and a mobile layout check.
//
// Usage: npm run build && node e2e/race60.mjs
//        E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/race60.mjs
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
  const port = 4174;
  BASE = `http://127.0.0.1:${port}/`;
  server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT, stdio: 'ignore',
  });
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
  page.on('console', (m) => {
    if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); }
  });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
}
const waitState = (page, states, timeout = 120000) =>
  page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });
const shot = async (page, name) => { await page.screenshot({ path: join(SHOTS, name) }); console.log('SHOT', name); };
// Wait until the browser has painted N animation frames (engine frames are slow under SwiftShader).
const frames = (page, n = 2) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => { i += 1; if (i >= k) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);
const openEvents = async (page) => {
  await page.click('#screen-menu [data-action="screen"][data-screen="events"]');
  await page.waitForFunction(() => !document.getElementById('screen-events').classList.contains('hidden') && document.querySelectorAll('#screen-events .event-card').length === 12, null, { timeout: 20000 });
};

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('__race60_init')) {
        localStorage.clear();
        sessionStorage.setItem('__race60_init', '1');
      }
    } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  attach(page);
  const url = BASE + '?quality=low&adaptive=0';
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await page.waitForTimeout(400);

  // ============================================================ EVENTS SCREEN
  await openEvents(page);
  const evUi = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('#screen-events .event-card')].map((c) => ({
      id: c.dataset.event, title: c.querySelector('h3')?.textContent, locked: c.classList.contains('locked'),
      disabled: c.querySelector('.event-start')?.disabled, objective: c.querySelector('.event-objective b')?.textContent,
    })),
    diffs: [...document.querySelectorAll('#screen-events .diff-btn')].map((b) => b.dataset.value),
    activeDiff: document.querySelector('#screen-events .diff-btn.active')?.dataset.value,
    career: window.__nivorun.career,
  }));
  check('events screen lists the twelve events (6.0 + 7.0 World Tour) with objectives and lock states',
    evUi.cards.length === 12 && evUi.cards[0].id === 'short_sprint' && evUi.cards[0].disabled === false &&
    evUi.cards[1].id === 'time_trial' && evUi.cards[1].disabled === false &&
    evUi.cards[2].id === 'drift_competition' && evUi.cards[2].locked === true && evUi.cards[2].disabled === true &&
    evUi.cards[5].id === 'night_race' && evUi.cards[5].locked === true && evUi.cards.every((c) => c.objective && c.title && c.objective.length > 5),
    JSON.stringify(evUi.cards.map((c) => `${c.id}:${c.locked ? 'locked' : 'open'}`)));
  check('events screen offers three AI difficulty levels', evUi.diffs.join(',') === 'easy,medium,hard' && evUi.activeDiff === 'medium', JSON.stringify(evUi.diffs));
  // Let the screen fade-in finish before the screenshot (software GL frames are slow).
  await page.waitForTimeout(900);
  await frames(page, 3);
  await shot(page, '60-events.png');

  await page.click('#screen-events [data-action="set-difficulty"][data-value="easy"]');
  await page.waitForTimeout(150);
  const diffSet = await page.evaluate(() => ({
    diff: window.__nivorun.settings.game.difficulty,
    saved: JSON.parse(localStorage.getItem('nivorun.settings.v1') || 'null')?.game?.difficulty,
    active: document.querySelector('#screen-events .diff-btn.active')?.dataset.value,
  }));
  check('AI difficulty can be switched from the events screen and persists', diffSet.diff === 'easy' && diffSet.saved === 'easy' && diffSet.active === 'easy', JSON.stringify(diffSet));

  // ============================================================ START RACE
  await page.click('#screen-events [data-action="start-event"][data-event="short_sprint"]');
  await waitState(page, ['playing']);
  await frames(page, 2);
  await page.waitForFunction(() => !document.getElementById('hud-race-pos').classList.contains('hidden'), null, { timeout: 60000 });
  const grid = await page.evaluate(() => {
    const e = window.__nivorun, s = e.session, d = e.debugState();
    const opp = s.opponents.map((o) => ({
      id: o.id, name: o.name, personality: o.personalityId, vehicleId: o.vehicleId, s: o.s, lateral: o.lateral,
      color: o.car.config.color, wheels: o.car.wheels.length, beams: o.car.beams.length, headMode: o.car.headMode,
      inScene: o.car.root.parent === e.scene, hasPhysics: !!o.vehicle.collider && !!o.vehicle.body,
    }));
    return {
      state: s.state, countdown: s.countdown, raceEnabled: s.raceEnabled, eventId: s.raceEventId, mode: s.mode,
      total: s.totalRacers, opponents: s.opponents.length, playerSlot: { s: s.s, lateral: s.lateral },
      finishS: s.raceFinishS, weather: s.weather.id, eventName: s.eventName, opp,
      personalities: [...new Set(s.opponents.map((o) => o.personalityId))].sort(),
      distinctModels: new Set(s.opponents.map((o) => `${o.vehicleId}:${o.car.config.color}`)).size,
      racePosition: s.racePosition, bestRecord: s.bestRecord,
      hud: {
        posHidden: document.getElementById('hud-race-pos').classList.contains('hidden'),
        pos: document.getElementById('hud-pos').textContent, total: document.getElementById('hud-total').textContent,
        name: document.getElementById('hud-race-name').textContent, modeName: document.getElementById('hud-mode-name').textContent,
        cp: document.getElementById('hud-race-cp').textContent, remain: document.getElementById('hud-race-remain').textContent,
        lightsHidden: document.getElementById('hud-lights').classList.contains('hidden'),
        lightsLit: document.querySelectorAll('#hud-lights .lamp-row i.lit').length,
        lightsGo: document.getElementById('hud-lights').classList.contains('go'),
        lightsLabel: document.getElementById('hud-lights-label').textContent,
        countdown: document.getElementById('hud-countdown').textContent,
        timerLabel: document.getElementById('hud-timer-label').textContent,
        touchHidden: document.getElementById('touch-controls').classList.contains('hidden') || true,
      },
      dRace: d.race ? { active: d.race.active, position: d.race.position, total: d.race.total, finishS: d.race.finishS } : null,
    };
  });
  check('Short Sprint starts a real 6-car race on the grid with 5 AI vehicles',
    grid.raceEnabled && grid.eventId === 'short_sprint' && grid.mode === 'sprint' && grid.total === 6 && grid.opponents === 5 &&
    grid.finishS === 1748 && grid.weather === 'winter_day' && grid.state === 'countdown' && grid.countdown > 2.9 &&
    grid.opp.length === 5 && grid.opp.every((o) => o.inScene && o.hasPhysics && o.wheels === 4 && o.beams === 2 && o.headMode >= 1),
    JSON.stringify({ state: grid.state, countdown: grid.countdown, total: grid.total, finishS: grid.finishS, weather: grid.weather }));
  check('AI roster covers every personality and uses distinct real vehicle models',
    grid.personalities.join(',') === 'aggressive,balanced,beginner,technical' && grid.distinctModels >= 4,
    `${grid.personalities.join(',')} models=${grid.distinctModels}`);
  const slots = grid.opp.map((o) => `${o.s.toFixed(2)}:${o.lateral.toFixed(2)}`);
  const playerKey = `${grid.playerSlot.s.toFixed(2)}:${grid.playerSlot.lateral.toFixed(2)}`;
  check('starting grid is staggered and every car has its own slot', new Set([...slots, playerKey]).size === 6 && grid.playerSlot.s < 48 && grid.playerSlot.s < grid.opp[0].s,
    `player=${playerKey} opp=${slots.join('|')}`);
  check('race HUD shows position, total opponents, checkpoints, remaining distance and starting lights',
    !grid.hud.posHidden && grid.hud.pos === String(grid.racePosition) && grid.hud.total === '6' && grid.hud.cp === '0/6' &&
    /KALDVIK SHORT SPRINT/.test(grid.hud.name) && !grid.hud.lightsHidden && grid.hud.lightsLit === 3 && !grid.hud.lightsGo &&
    grid.hud.lightsLabel === 'START LIGHTS' && grid.hud.countdown === '3' && grid.hud.timerLabel === 'RACE TIME' && grid.dRace && grid.dRace.total === 6,
    JSON.stringify(grid.hud));
  const startPos = grid.racePosition;
  const startS = { p: grid.playerSlot.s, ai: grid.opp.map((o) => o.s) };
  await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle, e.settings.camera); });
  await frames(page, 2);
  await shot(page, '60-grid.png');

  // ============================================================ MID-RACE: REAL AI, HUD, OVERTAKE
  const midRun = await page.evaluate(({ startPos }) => {
    const s = window.__nivorun.session;
    const posBefore = startPos;
    let run = window.__autopilot(s, 0.8, 0);
    let t = 0.8, brakeSeen = false, maxTail = 0, maxBrakeHeat = 0, maxAiSteer = 0;
    const sampleAi = () => {
      for (const o of s.opponents) {
        const tail = o.car.tailMat.emissiveIntensity;
        if (o.vehicle.brake > 0.05 || tail > 1.2) brakeSeen = true;
        if (o.vehicle.brake > 0.05) maxAiSteer = Math.max(maxAiSteer, Math.abs(o.vehicle.steerInput));
        maxTail = Math.max(maxTail, tail);
        maxBrakeHeat = Math.max(maxBrakeHeat, o.car.brakeHeat);
      }
    };
    sampleAi();
    // Drive up to ~380 m in short stints, sampling the live AI cars between stints.
    while (t < 45 && s.state === 'running' && s.s < 380) {
      run = window.__autopilot(s, 0.8, 0);
      t += 0.8;
      sampleAi();
    }
    // If the stint has not improved the position yet, keep driving until an overtake happens.
    if (s.racePosition >= posBefore) {
      for (let i = 0; i < 30 && s.state === 'running' && s.racePosition >= posBefore; i++) {
        window.__autopilot(s, 0.5, 0);
        sampleAi();
      }
    }
    return {
      run, position: s.racePosition, posBefore, timer: s.timer, s: s.s,
      overtook: s.racePosition < posBefore,
      brakeSeen, maxTail, maxBrakeHeat, maxAiSteer,
      classification: s.getRaceClassification(),
      racePos: window.__nivorun.debugState().race,
    };
  }, { startPos });
  await frames(page, 2);
  const raceNow = await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    const opp = s.opponents.map((o) => ({
      id: o.id, s: o.s, lateral: o.lateral, speed: o.vehicle.speedKmh, gear: o.vehicle.gearLabel,
      steer: o.vehicle.steerInput, throttle: o.vehicle.throttle, brake: o.vehicle.brake,
      tailEmissive: o.car.tailMat.emissiveIntensity, brakeHeat: o.car.brakeHeat,
      wheelSpin: o.car.wheels.reduce((a, w) => a + Math.abs(w.spin.rotation.x), 0),
      wheelSteer: o.car.wheels.reduce((a, w) => a + Math.abs(w.pivot.rotation.y), 0),
      finished: o.finished, recoveries: o.recoveryCount,
    }));
    return {
      opp, state: s.state, playerS: s.s, playerSpeed: s.vehicle.speedKmh, timer: s.timer,
      position: s.racePosition, total: s.totalRacers,
      hud: {
        pos: document.getElementById('hud-pos').textContent, total: document.getElementById('hud-total').textContent,
        cp: document.getElementById('hud-race-cp').textContent, remain: document.getElementById('hud-race-remain').textContent,
        timer: document.getElementById('hud-timer').textContent, timerLabel: document.getElementById('hud-timer-label').textContent,
        speed: document.getElementById('hud-speed').textContent, gear: document.getElementById('hud-gear').textContent,
        rpmWidth: document.getElementById('hud-rpm-fill').style.width, best: document.getElementById('hud-best').textContent,
        progress: document.getElementById('hud-progress-fill').style.width,
      },
      classification: s.getRaceClassification(),
      checkpointsCleared: s.raceCheckpointCleared(), checkpointsTotal: s.raceCheckpointTotal(),
      remaining: Math.max(0, s.raceFinishS - s.s),
    };
  });
  const expectedOrder = [
    ...raceNow.classification.map((c) => c.id),
  ];
  const byS = [
    { id: 'player', s: raceNow.playerS, finished: false, finishTime: null },
    ...raceNow.opp.map((o) => ({ id: o.id, s: o.s, finished: o.finished, finishTime: null })),
  ].sort((a, b) => (a.finished !== b.finished ? (a.finished ? -1 : 1) : b.s - a.s || a.id.localeCompare(b.id))).map((r) => r.id);
  check('race positions are derived from actual road progress of every racer',
    raceNow.classification.length === 6 && expectedOrder.join(',') === byS.join(',') &&
    raceNow.classification.every((c, i) => c.position === i + 1 && c.isPlayer === (c.id === 'player')) &&
    raceNow.classification.some((c) => c.isPlayer && c.position === raceNow.position),
    `playerS=${raceNow.playerS.toFixed(1)} pos=${raceNow.position} order=${byS.join('>')}`);
  const maxAiLat = Math.max(...raceNow.opp.map((o) => Math.abs(o.lateral)));
  const movedAi = raceNow.opp.filter((o, i) => o.s - startS.ai[i] > 50).length;
  check('AI opponents drive the generated road with physics and stable road following',
    movedAi >= 4 && raceNow.opp.every((o) => Math.abs(o.lateral) < 7.5 && Number.isFinite(o.s) && Number.isFinite(o.speed)) &&
    raceNow.opp.filter((o) => o.speed > 8).length >= 3 && maxAiLat < 7.5,
    `moved=${movedAi}/5 speeds=${raceNow.opp.map((o) => Math.round(o.speed)).join(',')} maxLat=${maxAiLat.toFixed(2)}`);
  check('AI vehicles animate wheels, steering and brake lights through the shared CarVisual system',
    raceNow.opp.every((o) => o.wheelSpin > 0.05 && o.gear.length > 0) && raceNow.opp.some((o) => o.steer !== 0 || o.wheelSteer > 0.005) &&
    (midRun.brakeSeen || raceNow.opp.some((o) => o.brakeHeat > 0 || o.brake > 0.05 || o.tailEmissive > 1)),
    JSON.stringify({ cars: raceNow.opp.map((o) => ({ spin: +o.wheelSpin.toFixed(2), steer: +o.wheelSteer.toFixed(3), gear: o.gear })), brakeSeen: midRun.brakeSeen, maxTail: +midRun.maxTail.toFixed(2), maxBrakeHeat: +midRun.maxBrakeHeat.toFixed(2) }));
  check('the player overtook an AI opponent through real driving',
    midRun.overtook && midRun.position < startPos && raceNow.position <= startPos,
    `grid P${startPos} -> mid P${midRun.position} now P${raceNow.position}`);
  check('racing HUD tracks live position, checkpoints, remaining distance, timer, speed, gear and progress',
    raceNow.hud.pos === String(raceNow.position) && raceNow.hud.total === '6' &&
    raceNow.hud.cp === `${raceNow.checkpointsCleared}/${raceNow.checkpointsTotal}` && raceNow.hud.timerLabel === 'RACE TIME' &&
    Number(raceNow.hud.speed) > 10 && raceNow.hud.gear.length > 0 && parseFloat(raceNow.hud.rpmWidth) > 0 &&
    parseFloat(raceNow.hud.progress) > 5 && /EVENT RECORD/.test(raceNow.hud.best) &&
    (raceNow.remaining >= 1000 ? raceNow.hud.remain.includes('KM') : raceNow.hud.remain.includes('M')),
    JSON.stringify(raceNow.hud));
  await shot(page, '60-race-hud.png');
  // Keep racing for a moment so the overtaking screenshot shows a different part of the stage.
  await page.evaluate(() => window.__autopilot(window.__nivorun.session, 2.2, 0));
  await frames(page, 2);
  await shot(page, '60-overtaking.png');

  // ============================================================ FINISH + RESULTS + CAREER
  const finish = await page.evaluate(() => {
    const s = window.__nivorun.session;
    const run = window.__autopilot(s, 220, 0);
    return {
      run, state: s.state, reason: s.finishReason, timer: s.timer, s: s.s,
      classification: s.getRaceClassification(), position: s.racePosition, playerFinished: s.playerHasFinished,
    };
  });
  await waitState(page, ['results'], 60000);
  await frames(page, 2);
  const results = await page.evaluate(() => {
    const e = window.__nivorun;
    const text = document.querySelector('#results-layer')?.innerText.replace(/\n/g, ' | ').slice(0, 700) ?? '';
    const rows = [...document.querySelectorAll('#results-layer .cls-row')].map((r) => ({
      pos: r.querySelector('.cls-pos')?.textContent, name: r.querySelector('.cls-name')?.textContent,
      time: r.querySelector('.cls-time')?.textContent, player: r.classList.contains('player'),
    }));
    const career = JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null');
    const stats = JSON.parse(localStorage.getItem('nivorun.stats.v1') || 'null');
    return {
      text, rows, career, stats, outcome: e.lastCareerOutcome, eventDef: e.lastEventDef?.id,
      resultsHidden: document.getElementById('results-layer').classList.contains('hidden'),
      sessionClassification: e.session?.getRaceClassification() ?? [],
      sessionTimer: e.session?.timer ?? 0, state: e.state,
    };
  });
  const pos = finish.position;
  const podium = pos <= 3;
  check('race finishes on the real finish line with a full classification',
    finish.run.state === 'finished' && finish.reason === 'finish' && finish.s >= 1747.5 && finish.playerFinished &&
    finish.classification.length === 6 && finish.classification.every((c, i) => c.position === i + 1) &&
    results.sessionClassification.every((c) => c.position >= 1 && c.position <= 6) &&
    results.rows.length === 6 && results.rows.some((r) => r.player && r.pos === `P${pos}`),
    JSON.stringify({ pos, timer: +finish.timer.toFixed(2), rows: results.rows.map((r) => `${r.pos}:${r.name?.split('\n')[0]}:${r.time}`) }));
  check('race results show position, classification table, objective and career XP',
    !results.resultsHidden && /RACE POSITION/.test(results.text) && results.text.includes(`P${pos}`) && /KALDVIK SHORT SPRINT/.test(results.text) &&
    results.rows.length === 6 && results.eventDef === 'short_sprint' && results.outcome &&
    results.outcome.completed === podium && results.outcome.xpGained === (podium ? 220 : 55) &&
    results.outcome.firstCompletion === podium && /DRIVER LEVEL/.test(results.text) && /\+\d+ XP/.test(results.text),
    results.text.slice(0, 240));
  check('career progression and race stats persist after the finish',
    results.career && results.career.events.short_sprint && results.career.events.short_sprint.runs === 1 &&
    results.career.events.short_sprint.completed === podium &&
    Math.abs((results.career.events.short_sprint.bestTime ?? 0) - finish.timer) < 0.05 &&
    results.career.events.short_sprint.bestPosition === pos &&
    results.career.stats.starts === 1 && results.career.stats.finishes === 1 &&
    results.career.stats.podiums === (podium ? 1 : 0) && results.career.stats.wins === (pos === 1 ? 1 : 0) &&
    results.career.xp === results.outcome.xpGained,
    JSON.stringify({ xp: results.career?.xp, event: results.career?.events.short_sprint, stats: results.career?.stats }));
  check('race results do not overwrite solo Sprint records', results.stats && results.stats.sprintBest === null, JSON.stringify({ sprintBest: results.stats?.sprintBest }));
  await shot(page, '60-results.png');

  // ============================================================ RESTART RACE
  await page.evaluate(() => { window.__race60OldSession = window.__nivorun.session; });
  await page.click('#results-layer [data-action="retry"]');
  await waitState(page, ['playing']);
  await page.waitForTimeout(250);
  const restart = await page.evaluate(() => {
    const s = window.__nivorun.session, d = window.__nivorun.debugState();
    return {
      fresh: s !== window.__race60OldSession, state: s.state, countdown: s.countdown, eventId: s.raceEventId,
      opponents: s.opponents.length, timer: s.timer, starts: window.__nivorun.career.stats.starts,
      oldDisposed: window.__race60OldSession.disposed, pos: s.racePosition,
    };
  });
  check('race restart builds a fresh session on the grid and counts the new start',
    restart.fresh && restart.oldDisposed && restart.eventId === 'short_sprint' && restart.opponents === 5 &&
    restart.state === 'countdown' && restart.countdown > 2.8 && restart.timer === 0 && restart.starts === 2,
    JSON.stringify(restart));

  // Quit back to menu through the pause overlay.
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ============================================================ TIME TRIAL GHOST: RECORD, REPLAY, TOGGLE
  await openEvents(page);
  await page.click('#screen-events [data-action="start-event"][data-event="time_trial"]');
  await waitState(page, ['playing']);
  const tt0 = await page.evaluate(() => {
    const e = window.__nivorun, s = e.session, g = s.getGhostDebug();
    return { eventId: e.currentEventId, mode: s.mode, opponents: s.opponents.length, hasRecording: g.hasRecording, visible: g.visible, enabled: g.enabled };
  });
  check('Time Trial event starts solo with no saved ghost yet', tt0.eventId === 'time_trial' && tt0.mode === 'timetrial' && tt0.opponents === 0 && !tt0.hasRecording && !tt0.visible && tt0.enabled, JSON.stringify(tt0));
  const ttRun = await page.evaluate(() => window.__autopilot(window.__nivorun.session, 200, 0));
  await waitState(page, ['results'], 60000);
  const ttSaved = await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('nivorun.ghosts.v1') || 'null');
    const career = JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null');
    const text = document.querySelector('#results-layer')?.innerText.replace(/\n/g, ' | ').slice(0, 600) ?? '';
    const g = store?.best?.timetrial;
    return {
      text, hasStore: !!store, version: store?.version, time: g?.time, samples: g?.samples?.length,
      first: g?.samples?.[0], last: g?.samples?.[g.samples.length - 1],
      career: career?.events?.time_trial, xp: career?.xp, outcome: window.__nivorun.lastCareerOutcome,
      clean: window.__nivorun.session.finalizeGhostRun()?.samples.length ?? 0,
    };
  });
  check('clean Time Trial lap is recorded at 20 Hz and saved as the best ghost',
    ttRun.state === 'finished' && ttRun.reason === 'finish' && ttSaved.hasStore && ttSaved.version === 1 &&
    ttSaved.time > 70 && ttSaved.time < 200 && Math.abs(ttSaved.time - ttRun.timer) < 0.2 && ttSaved.samples > 100 &&
    ttSaved.first?.t === 0 && Math.abs(ttSaved.first?.s - 48) < 3 && ttSaved.last?.t > ttSaved.time - 1 &&
    Math.abs(ttSaved.last?.s - 1748) < 12,
    JSON.stringify({ time: ttSaved.time, samples: ttSaved.samples, first: ttSaved.first, last: ttSaved.last }));
  check('Time Trial event completes the clean-lap objective and awards career XP',
    ttSaved.career && ttSaved.career.completed === true && ttSaved.career.runs === 1 &&
    Math.abs((ttSaved.career.bestTime ?? 0) - ttRun.timer) < 0.05 && ttSaved.outcome?.completed === true &&
    ttSaved.outcome?.xpGained === 160 && /LAP COMPLETE/.test(ttSaved.text),
    JSON.stringify({ career: ttSaved.career, outcome: ttSaved.outcome }));

  // Retry: the saved ghost must replay from its recorded trajectory without physics interference.
  await page.click('#results-layer [data-action="retry"]');
  await waitState(page, ['playing']);
  await page.waitForTimeout(250);
  const ghostRun = await page.evaluate(() => {
    const e = window.__nivorun, s = e.session;
    const g0 = s.getGhostDebug();
    // Advance through the countdown with zero input; stop on the first running frame.
    for (let i = 0; i < 300 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    const gGo = s.getGhostDebug();
    const bodies0 = s.world.bodies.len();
    // Hold the player on the line briefly while the ghost drives away from its recording
    // (1.2 s keeps the ghost close enough to read clearly in the chase-camera screenshot).
    for (let i = 0; i < 72 && s.state === 'running'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    const gAfter = s.getGhostDebug();
    const bodies1 = s.world.bodies.len();
    // Now chase the ghost down the pass.
    const run = window.__autopilot(s, 3, 40);
    const gChase = s.getGhostDebug();
    const world = s.ghostVisual.visual.root;
    let meshes = 0, translucent = 0, opacityMin = 1;
    world.traverse((o) => {
      if (!o.isMesh) return;
      meshes++;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.transparent) { translucent++; opacityMin = Math.min(opacityMin, m.opacity); }
    });
    // Compare the rendered ghost pose with timestamp interpolation of the stored samples.
    const gr = s.ghostRun, t = s.timer;
    let idx = 0;
    while (idx < gr.samples.length - 2 && gr.samples[idx + 1].t <= t) idx++;
    const a = gr.samples[idx], b = gr.samples[Math.min(gr.samples.length - 1, idx + 1)];
    const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    const ex = a.x + (b.x - a.x) * u, ez = a.z + (b.z - a.z) * u;
    return {
      eventId: s.raceEventId, opponents: s.opponents.length, hasRecording: g0.hasRecording, samples: g0.samples,
      go: { active: gGo.active, visible: gGo.visible, x: gGo.x, z: gGo.z },
      after: { active: gAfter.active, visible: gAfter.visible, x: gAfter.x, z: gAfter.z, delta: gAfter.delta, playerS: s.ghostDelta, timer: s.timer },
      chase: { active: gChase.active, visible: gChase.visible, x: gChase.x, z: gChase.z, delta: gChase.delta },
      bodies0, bodies1, bodies2: s.world.bodies.len(),
      meshes, translucent, opacityMin, poseError: Math.hypot(world.position.x - ex, world.position.z - ez),
      timer: s.timer, run,
    };
  });
  await frames(page, 2);
  const ghostHud = await page.evaluate(() => ({
    chipHidden: document.getElementById('hud-ghost-delta').classList.contains('hidden'),
    chipText: document.getElementById('hud-ghost-delta').textContent,
    ghostNow: window.__nivorun.session.getGhostDebug(),
    timer: window.__nivorun.session.timer,
    playerS: window.__nivorun.session.s,
    // HUD chip must agree with the live ghost delta (frame updated after fast-forward).
  }));
  check('saved ghost loads for the next attempt and is visible during playback',
    ghostRun.hasRecording && ghostRun.samples > 100 && ghostRun.opponents === 0 && ghostRun.go.active && ghostRun.go.visible &&
    ghostRun.chase.active && ghostRun.chase.visible && ghostRun.chase.x !== null,
    JSON.stringify({ samples: ghostRun.samples, go: ghostRun.go, chase: ghostRun.chase }));
  check('ghost moves along the recorded trajectory with deterministic timestamp interpolation',
    ghostRun.after.x !== ghostRun.go.x || ghostRun.after.z !== ghostRun.go.z ? Math.abs(ghostRun.after.x - ghostRun.go.x) > 0.5 || Math.abs(ghostRun.after.z - ghostRun.go.z) > 0.5 : false,
    JSON.stringify({ go: ghostRun.go, after: ghostRun.after }));
  check('ghost pose matches the stored samples at the current timestamp', ghostRun.poseError < 0.05, `poseError=${ghostRun.poseError.toFixed(4)} timer=${ghostRun.timer.toFixed(2)}`);
  check('ghost is a translucent visual-only vehicle that adds no physics bodies',
    ghostRun.meshes > 20 && ghostRun.translucent === ghostRun.meshes && ghostRun.opacityMin <= 0.3 &&
    ghostRun.bodies0 === ghostRun.bodies1 && ghostRun.bodies1 === ghostRun.bodies2,
    JSON.stringify({ meshes: ghostRun.meshes, translucent: ghostRun.translucent, op: ghostRun.opacityMin, bodies: [ghostRun.bodies0, ghostRun.bodies1, ghostRun.bodies2] }));
  check('ghost delta HUD chip shows the live comparison against the personal record',
    !ghostHud.chipHidden && /GHOST [+−-]\d+\.\d\dS/.test(ghostHud.chipText) && ghostHud.ghostNow.delta !== null,
    JSON.stringify({ chip: ghostHud.chipText, delta: ghostHud.ghostNow.delta, playerS: ghostHud.playerS }));
  await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle, e.settings.camera); });
  await frames(page, 2);
  await shot(page, '60-ghost.png');

  // Live toggle from Settings > Game while paused.
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="pause-settings"]');
  await page.waitForFunction(() => !document.getElementById('screen-settings').classList.contains('hidden'));
  await page.click('#screen-settings [data-action="settings-tab"][data-tab="game"]');
  const settingsUi = await page.evaluate(() => ({
    diffSelect: !!document.querySelector('#screen-settings select[data-path="game.difficulty"]'),
    diffValue: document.querySelector('#screen-settings select[data-path="game.difficulty"]')?.value,
    ghostToggle: !!document.querySelector('#screen-settings input[data-path="game.ghosts"]'),
    ghostChecked: document.querySelector('#screen-settings input[data-path="game.ghosts"]')?.checked,
  }));
  check('Settings Game tab exposes AI difficulty and ghost car controls',
    settingsUi.diffSelect && settingsUi.ghostToggle && settingsUi.ghostChecked === true && ['easy', 'medium', 'hard'].includes(settingsUi.diffValue),
    JSON.stringify(settingsUi));
  await page.click('#screen-settings label.switch:has(input[data-path="game.ghosts"])');
  await page.waitForTimeout(250);
  const ghostOff = await page.evaluate(() => ({
    setting: window.__nivorun.settings.game.ghosts,
    saved: JSON.parse(localStorage.getItem('nivorun.settings.v1') || 'null')?.game?.ghosts,
    ghost: window.__nivorun.session.getGhostDebug(),
  }));
  await page.click('#screen-settings [data-action="settings-back"]');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="resume"]');
  await waitState(page, ['playing']);
  await frames(page, 2);
  const ghostOffLive = await page.evaluate(() => ({
    ghost: window.__nivorun.session.getGhostDebug(),
    chipHidden: document.getElementById('hud-ghost-delta').classList.contains('hidden'),
  }));
  check('ghost car can be disabled live and hidden from HUD', ghostOff.setting === false && ghostOff.saved === false && !ghostOffLive.ghost.visible && !ghostOffLive.ghost.active && ghostOffLive.chipHidden,
    JSON.stringify({ setting: ghostOff.saved, off: ghostOff.ghost, live: ghostOffLive.ghost }));
  // Switch it back on and confirm the ghost returns.
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="pause-settings"]');
  await page.waitForFunction(() => !document.getElementById('screen-settings').classList.contains('hidden'));
  await page.click('#screen-settings [data-action="settings-tab"][data-tab="game"]');
  await page.click('#screen-settings label.switch:has(input[data-path="game.ghosts"])');
  await page.waitForTimeout(200);
  await page.click('#screen-settings [data-action="settings-back"]');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="resume"]');
  await waitState(page, ['playing']);
  await frames(page, 2);
  const ghostOnLive = await page.evaluate(() => ({
    setting: window.__nivorun.settings.game.ghosts, ghost: window.__nivorun.session.getGhostDebug(),
    chipHidden: document.getElementById('hud-ghost-delta').classList.contains('hidden'),
  }));
  check('ghost car can be re-enabled live', ghostOnLive.setting === true && ghostOnLive.ghost.enabled && ghostOnLive.ghost.visible && ghostOnLive.ghost.active && !ghostOnLive.chipHidden, JSON.stringify(ghostOnLive.ghost));
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ============================================================ RELOAD: GHOST + UNLOCKS PERSIST
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null');
    if (c) { c.xp = 3000; localStorage.setItem('nivorun.career.v1', JSON.stringify(c)); }
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitState(page, ['menu']);
  await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
  await page.waitForTimeout(300);
  await openEvents(page);
  const unlocked = await page.evaluate(() => ({
    xp: window.__nivorun.career.xp, level: window.__nivorun.career.level,
    locked: [...document.querySelectorAll('#screen-events .event-card.locked')].length,
    disabled: [...document.querySelectorAll('#screen-events .event-start:disabled')].length,
    timeTrialRecord: document.querySelector('#screen-events .event-card[data-event="time_trial"] .event-meta div:nth-child(3) b')?.textContent,
    ghostLen: JSON.parse(localStorage.getItem('nivorun.ghosts.v1') || 'null')?.best?.timetrial?.samples?.length ?? 0,
  }));
  check('career XP, event unlocks and ghost save persist after reload',
    unlocked.xp === 3000 && unlocked.level >= 6 && unlocked.locked === 0 && unlocked.disabled === 0 &&
    /^\d\d:\d\d\.\d\d$/.test(unlocked.timeTrialRecord ?? '') && unlocked.ghostLen > 100,
    JSON.stringify(unlocked));
  await page.click('#screen-events [data-action="start-event"][data-event="time_trial"]');
  await waitState(page, ['playing']);
  await page.waitForTimeout(250);
  const ghostAfterReload = await page.evaluate(() => {
    const s = window.__nivorun.session;
    const g0 = s.getGhostDebug();
    for (let i = 0; i < 300 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    const g1 = s.getGhostDebug();
    const first = s.ghostRun?.samples?.[0];
    const p = s.ghostVisual?.root?.position;
    return {
      g0, g1, first, p: p ? { x: p.x, y: p.y, z: p.z } : null, timer: s.timer,
      poseError: p && first ? Math.hypot(p.x - first.x, p.z - first.z) : 999,
      ghostSamples: s.ghostRun?.samples?.length ?? 0,
    };
  });
  check('ghost playback works after reloading the game',
    ghostAfterReload.g0.hasRecording && ghostAfterReload.ghostSamples > 100 && ghostAfterReload.g1.active && ghostAfterReload.g1.visible &&
    ghostAfterReload.poseError < 0.05,
    JSON.stringify({ has: ghostAfterReload.g0.hasRecording, samples: ghostAfterReload.ghostSamples, poseError: ghostAfterReload.poseError, timer: ghostAfterReload.timer }));
  await page.keyboard.press('Escape');
  await waitState(page, ['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(page, ['menu']);

  // ============================================================ LONG-DISTANCE ENDLESS RACE
  await openEvents(page);
  await page.click('#screen-events [data-action="start-event"][data-event="long_distance"]');
  await waitState(page, ['playing']);
  await page.waitForTimeout(250);
  const longStart = await page.evaluate(() => {
    const s = window.__nivorun.session;
    return {
      mode: s.mode, eventId: s.raceEventId, finishS: s.raceFinishS, opponents: s.opponents.length,
      checkpointsTotal: s.raceCheckpointTotal(), pathLen0: s.path.length, weather: s.weather.id,
    };
  });
  check('Long Distance event starts a 3.0 km AI race on the streaming endless road',
    longStart.mode === 'endless' && longStart.eventId === 'long_distance' && longStart.finishS === 3048 && longStart.opponents === 5 &&
    longStart.checkpointsTotal === 5 && longStart.pathLen0 > 1600 && longStart.weather === 'overcast',
    JSON.stringify(longStart));
  const longRun = await page.evaluate(() => {
    const s = window.__nivorun.session;
    const run = window.__autopilot(s, 205, 0);
    return {
      run, state: s.state, reason: s.finishReason, position: s.racePosition, splits: s.splits.length,
      pathLen: s.path.length, class: s.getRaceClassification(), playerS: s.s,
      oppS: s.opponents.map((o) => ({ id: o.id, s: o.s, finished: o.finished, time: o.finishTime, speed: o.vehicle.speedKmh })),
      chunks: s.roadWorld?.chunkCount ?? 0,
    };
  });
  await waitState(page, ['results'], 60000);
  await frames(page, 2);
  const longRes = await page.evaluate(() => {
    const career = JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null');
    const stats = JSON.parse(localStorage.getItem('nivorun.stats.v1') || 'null');
    const text = document.querySelector('#results-layer')?.innerText.replace(/\n/g, ' | ').slice(0, 500) ?? '';
    return { career, stats, text, outcome: window.__nivorun.lastCareerOutcome };
  });
  check('Long Distance race streams the road to 3.0 km, finishes and classifies all six cars',
    longRun.run.state === 'finished' && longRun.reason === 'finish' && longRun.playerS >= 3044 &&
    longRun.splits === 5 && longRun.pathLen > 3048 && longRun.class.length === 6 &&
    longRun.class.every((c, i) => c.position === i + 1 && Number.isFinite(c.gapM) && c.gapM >= 0) &&
    longRun.oppS.every((o) => o.s > 1500 && Number.isFinite(o.speed)),
    JSON.stringify({ pos: longRun.position, splits: longRun.splits, pathLen: Math.round(longRun.pathLen), oppS: longRun.oppS.map((o) => Math.round(o.s)), finishedOpp: longRun.oppS.filter((o) => o.finished).length }));
  check('Long Distance result updates career record without touching solo Endless best',
    longRes.career.events.long_distance && longRes.career.events.long_distance.runs === 1 &&
    longRes.career.events.long_distance.completed === (longRun.position <= 3) && longRes.outcome?.completed === (longRun.position <= 3) &&
    longRes.outcome?.xpGained === (longRun.position <= 3 ? 320 : 80) && longRes.stats.endlessBest === 0 &&
    /RACE POSITION/.test(longRes.text),
    JSON.stringify({ outcome: longRes.outcome, event: longRes.career.events.long_distance, endlessBest: longRes.stats.endlessBest }));

  check('no browser console errors or page errors during the race run', errors.length === 0, errors.slice(0, 3).join(' | '));

  // ============================================================ MOBILE LAYOUT
  // Close the desktop page first so its software-GL frames do not compete with the mobile page.
  await ctx.close();
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mpage = await mctx.newPage();
  attach(mpage);
  mpage.setDefaultNavigationTimeout(90000);
  await mpage.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(mpage, ['menu'], 120000);
  await mpage.waitForTimeout(400);
  await mpage.evaluate(() => window.__nivorun.ui.showScreen('events'));
  await mpage.waitForTimeout(400);
  const mobile = await mpage.evaluate(() => {
    const grid = document.querySelector('#screen-events .events-grid');
    const card = document.querySelector('#screen-events .event-card');
    return {
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      cardW: card?.getBoundingClientRect().width ?? 9999,
      vw: window.innerWidth, docW: document.documentElement.scrollWidth, bodyW: document.body.scrollWidth,
      cards: document.querySelectorAll('#screen-events .event-card').length,
    };
  });
  check('events screen adapts to a 390 px mobile viewport without horizontal overflow',
    mobile.cards === 12 && mobile.cols === 1 && mobile.cardW <= 390 && mobile.docW <= mobile.vw + 1,
    JSON.stringify(mobile));
  await mpage.waitForTimeout(700);
  await frames(mpage, 2);
  await shot(mpage, '60-events-mobile.png');
  await mctx.close();
} catch (e) {
  console.error('RACE 6.0 E2E ABORTED', e);
  failures++;
} finally {
  await browser.close();
  if (server) server.kill();
}
console.log(failures === 0 ? '\nRACE 6.0 E2E: ALL CHECKS PASSED' : `\nRACE 6.0 E2E: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
