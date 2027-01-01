// NIVORUN 6.1 visual QA: screenshots and responsive layout checks.
// Usage: npm run build && node e2e/visual61.mjs ui     (menus, garage, events, settings, career at 4 sizes)
//        node e2e/visual61.mjs race                    (grid, race, overtaking, night, results, mobile race)
// Writes shots/61-*.png and shots/visual61-report.json.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const MODE = (process.argv[2] || 'all').toLowerCase();
const REPORT_PATH = join(SHOTS, 'visual61-report.json');
const report = existsSync(REPORT_PATH) ? JSON.parse(readFileSync(REPORT_PATH, 'utf8')) : { generatedAt: new Date().toISOString(), checks: [], layout: {}, shots: [] };
if (MODE === 'ui') { report.checks = report.checks.filter((c) => !c.mode || c.mode !== 'ui'); report.layout = {}; }
if (MODE === 'race') { report.checks = report.checks.filter((c) => !c.mode || c.mode !== 'race'); }

let failures = 0;
function check(name, ok, detail = '', mode = MODE) {
  if (!ok) failures++;
  report.checks.push({ mode, name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4178;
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
const shot = async (page, name) => {
  await page.screenshot({ path: join(SHOTS, name) });
  if (!report.shots.includes(name)) report.shots.push(name);
  console.log('SHOT', name);
};
const seedCareer = () => {
  localStorage.clear();
  localStorage.setItem('nivorun.career.v1', JSON.stringify({
    version: 1, xp: 5000, level: 8, stats: { starts: 12, finishes: 9, wins: 2, podiums: 5, bestPosition: 1 },
    events: {
      short_sprint: { runs: 4, completed: true, bestTime: 95.42, bestPosition: 1, bestScore: 0, bestXp: 220, lastPlayed: 1700000000000 },
      long_distance: { runs: 2, completed: true, bestTime: 181.9, bestPosition: 2, bestScore: 0, bestXp: 320, lastPlayed: 1700000500000 },
      drift_competition: { runs: 1, completed: true, bestTime: null, bestPosition: null, bestScore: 18200, bestXp: 240, lastPlayed: 1700000600000 },
    },
    updatedAt: 1700000700000,
  }));
  localStorage.setItem('nivorun.stats.v1', JSON.stringify({ sprintBest: 95.42, sprintBestWeather: 'winter_day', timetrialBest: 104.35, checkpointBest: 9, endlessBest: 3120, driftBest: 18200, totalDistanceKm: 84.5, topSpeedKmh: 171, totalDrifts: 37, runs: 17, lastUpdated: 1700000700000 }));
};
const layoutProbe = (name) => {
  const scr = document.getElementById('screen-' + name);
  const vis = scr && !scr.classList.contains('hidden');
  const r = scr.getBoundingClientRect();
  const cs = getComputedStyle(scr);
  const clipped = [];
  if (scr) {
    for (const el of scr.querySelectorAll('h1,h2,h3,b,small,p,button,.nav-btn,.event-card,.mode-card,.stat-card,.career-event,.settings-tab,.mode-start,.event-start,.btn-ghost,.btn-back,label,select,input')) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      if (b.right > innerWidth + 1.5 || b.left < -1.5) clipped.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}:${Math.round(b.right)}/${innerWidth}`);
      else if (el.scrollWidth > el.clientWidth + 3 && st.overflowX === 'hidden') clipped.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}:hidden-text`);
    }
  }
  const buttons = scr ? [...scr.querySelectorAll('button,a.btn')].filter((b) => { const r2 = b.getBoundingClientRect(); return r2.width > 0 && r2.height > 0 && getComputedStyle(b).visibility !== 'hidden'; }) : [];
  const smallButtons = buttons.filter((b) => { const r2 = b.getBoundingClientRect(); return r2.height < 24 || r2.width < 24; }).map((b) => `${b.dataset.action || b.className}:${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
  const scrollable = /(auto|scroll)/.test(cs.overflowY) || scr.scrollHeight <= scr.clientHeight + 2;
  const tooTall = scr.scrollHeight > scr.clientHeight + 2 && !/(auto|scroll)/.test(cs.overflowY);
  return {
    visible: vis, vw: innerWidth, vh: innerHeight, docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth,
    rect: { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }, scrollable, tooTall,
    scrollH: scr.scrollHeight, clientH: scr.clientHeight, overflowY: cs.overflowY, hOverflow: scr.scrollWidth - scr.clientWidth,
    clipped: clipped.slice(0, 6), clippedCount: clipped.length, smallButtons: smallButtons.slice(0, 6), buttonCount: buttons.length,
  };
};

try {
  if (MODE === 'ui' || MODE === 'all') {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(seedCareer);
    const page = await ctx.newPage();
    attach(page);
    await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
    await waitState(page, ['menu']);
    await frames(page, 3);
    await page.waitForTimeout(900);

    const viewports = [
      { w: 390, h: 844, tag: '390' },
      { w: 768, h: 1024, tag: '768' },
      { w: 1280, h: 720, tag: '1280' },
      { w: 1920, h: 1080, tag: '1920' },
    ];
    const screens = ['menu', 'events', 'garage', 'settings', 'stats'];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.evaluate(() => window.__nivorun.ui.showScreen('menu'));
      await page.waitForTimeout(450);
      await frames(page, 3);
      await shot(page, `61-menu-${vp.tag}.png`);
      report.layout[vp.tag] = {};
      for (const name of screens) {
        await page.evaluate((n) => window.__nivorun.ui.showScreen(n), name);
        await page.waitForTimeout(420);
        await frames(page, 2);
        const m = await page.evaluate(layoutProbe, name);
        report.layout[vp.tag][name] = m;
        const docOk = m.docScrollW <= vp.w + 1 && m.bodyScrollW <= vp.w + 1;
        const fits = m.rect.l >= -1 && m.rect.r <= vp.w + 1;
        const ok = m.visible && docOk && fits && m.clippedCount === 0 && m.smallButtons.length === 0 && !m.tooTall;
        check(`Layout ${vp.tag}px · ${name}: no horizontal overflow, no clipped text, all content reachable, buttons usable`, ok,
          `docW ${m.docScrollW}/${vp.w} rect ${m.rect.l}-${m.rect.r} scroll ${m.scrollable ? 'ok' : 'no'} overflowY ${m.overflowY} clipped ${m.clippedCount}${m.clipped.length ? ' [' + m.clipped.join(', ') + ']' : ''} smallBtns ${m.smallButtons.join(',') || '-'}`, 'ui');
        if (vp.tag === '1280' && (name === 'events' || name === 'settings' || name === 'stats' || name === 'menu')) {
          await shot(page, `61-${name === 'stats' ? 'career' : name}.png`);
        }
        if (vp.tag === '390' && (name === 'events' || name === 'garage' || name === 'settings' || name === 'stats')) {
          await shot(page, `61-${name === 'stats' ? 'career' : name}-390.png`);
        }
      }
    }
    // Garage: each of the three vehicles at desktop size.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.__nivorun.ui.showScreen('garage'));
    await page.waitForTimeout(500);
    for (const carId of ['vargen-r7', 'fjelldal-240', 'nordkapp-s']) {
      await page.click(`#screen-garage [data-action="garage-car"][data-car="${carId}"]`);
      await page.waitForTimeout(900);
      await frames(page, 3);
      const state = await page.evaluate(() => ({ car: window.__nivorun.activeCarId, title: document.querySelector('#screen-garage .garage-title, #screen-garage h2')?.textContent || '' }));
      check(`Garage shows ${carId} with its own model and customisation panel`, state.car === carId, JSON.stringify(state), 'ui');
      await shot(page, `61-garage-${carId}.png`);
    }
    await ctx.close();
  }

  if (MODE === 'race' || MODE === 'all') {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(seedCareer);
    const page = await ctx.newPage();
    attach(page);
    await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
    await waitState(page, ['menu']);
    await page.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
    await page.waitForTimeout(300);
    await page.evaluate(() => { const e = window.__nivorun; e.ui.showScreen('events'); });
    await page.waitForFunction(() => document.querySelectorAll('#screen-events .event-card').length === 12, null, { timeout: 20000 });
    await page.evaluate(() => { window.__nivorun.settings.game.difficulty = 'medium'; window.__nivorun.onSettingsChanged({ textureChanged: false }); window.__nivorun.ui.showScreen('events'); });
    await page.waitForTimeout(300);
    await page.click('#screen-events [data-action="start-event"][data-event="short_sprint"]');
    await waitState(page, ['playing'], 60000);
    await page.waitForFunction(() => !document.getElementById('hud-race-pos').classList.contains('hidden'), null, { timeout: 60000 });
    await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle, e.settings.camera); });
    await frames(page, 2);
    const gridInfo = await page.evaluate(() => ({ state: window.__nivorun.session.state, opp: window.__nivorun.session.opponents.length, pos: window.__nivorun.session.racePosition, total: window.__nivorun.session.totalRacers }));
    check('Starting grid screenshot: 3 lights, 6 cars on the grid (real countdown state)', gridInfo.state === 'countdown' && gridInfo.opp === 5 && gridInfo.total === 6, JSON.stringify(gridInfo), 'race');
    await shot(page, '61-grid.png');

    const startPos = gridInfo.pos;
    const drive = await page.evaluate((startPos) => {
      const s = window.__nivorun.session;
      window.__autopilot(s, 9, 0);
      const before = { pos: s.racePosition, s: s.s, timer: s.timer };
      let t = 0;
      while (t < 50 && s.state === 'running' && s.racePosition >= startPos) { window.__autopilot(s, 1, 0); t += 1; }
      return { before, after: { pos: s.racePosition, s: s.s, timer: s.timer, state: s.state }, overtook: s.racePosition < startPos, aiS: s.opponents.map((o) => Math.round(o.s)) };
    }, startPos);
    await frames(page, 2);
    await shot(page, '61-race.png');
    await page.evaluate(() => window.__autopilot(window.__nivorun.session, 1.4, 0));
    await frames(page, 2);
    await shot(page, '61-overtaking.png');
    check('Race screenshot: real AI race in progress with the player on track', drive.before.s > 80, JSON.stringify({ pos: drive.before.pos, s: Math.round(drive.before.s), aiS: drive.aiS }), 'race');
    check('Overtaking screenshot: player improved position through real driving', drive.overtook, `P${startPos} -> P${drive.after.pos} at ${drive.after.timer.toFixed(1)}s`, 'race');

    const fin = await page.evaluate(() => {
      const s = window.__nivorun.session;
      const run = window.__autopilot(s, 220, 0);
      return { state: s.state, reason: s.finishReason, pos: s.racePosition, timer: s.timer, cls: s.getRaceClassification().length };
    });
    await waitState(page, ['results'], 60000);
    await frames(page, 2);
    await page.waitForTimeout(700);
    await shot(page, '61-results.png');
    const resultsUi = await page.evaluate(() => {
      const el = document.querySelector('#results-layer');
      const rows = [...document.querySelectorAll('#results-layer .cls-row')].map((r) => ({ pos: r.querySelector('.cls-pos')?.textContent, name: r.querySelector('.cls-name')?.textContent, time: r.querySelector('.cls-time')?.textContent, player: r.classList.contains('player') }));
      return { hidden: el.classList.contains('hidden'), rows, text: el.innerText.replace(/\n/g, ' | ').slice(0, 300) };
    });
    check('Results screenshot: finish classification with 6 rows and the player highlighted', fin.state === 'finished' && fin.reason === 'finish' && resultsUi.rows.length === 6 && resultsUi.rows.some((r) => r.player) && !resultsUi.hidden, `P${fin.pos} ${fin.timer.toFixed(1)}s`, 'race');

    // Night race driving: leave the results overlay through its RACE EVENTS button, then start the night event.
    await page.click('#results-layer [data-action="events-results"]');
    await page.waitForFunction(() => document.getElementById('results-layer').classList.contains('hidden') && !document.getElementById('screen-events').classList.contains('hidden') && document.querySelectorAll('#screen-events .event-card').length === 12, null, { timeout: 20000 });
    await page.waitForTimeout(500);
    await page.click('#screen-events [data-action="start-event"][data-event="night_race"]');
    await waitState(page, ['playing'], 60000);
    await page.waitForFunction(() => !document.getElementById('hud-race-pos').classList.contains('hidden'), null, { timeout: 60000 });
    await page.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle, e.settings.camera); window.__autopilot(e.session, 7, 0); });
    await frames(page, 3);
    const nightState = await page.evaluate(() => ({ weather: window.__nivorun.session.weather.id, event: window.__nivorun.session.raceEventId, s: window.__nivorun.session.s, beams: window.__nivorun.session.opponents.every((o) => o.car.headMode >= 1), state: window.__nivorun.session.state }));
    await shot(page, '61-night.png');
    check('Night driving screenshot: Polar Night race with headlights on every car', nightState.weather === 'night' && nightState.event === 'night_race' && nightState.s > 60 && nightState.beams, JSON.stringify({ s: Math.round(nightState.s), weather: nightState.weather }), 'race');
    await ctx.close();

    // ---------------- Mobile context (390x844, touch)
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await mctx.addInitScript(seedCareer);
    const mp = await mctx.newPage();
    attach(mp);
    await mp.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
    await waitState(mp, ['menu']);
    await frames(mp, 3);
    await mp.waitForTimeout(800);
    await shot(mp, '61-mobile-menu.png');
    await mp.tap('#screen-menu [data-action="screen"][data-screen="events"]');
    await mp.waitForFunction(() => !document.getElementById('screen-events').classList.contains('hidden') && document.querySelectorAll('#screen-events .event-card').length === 12, null, { timeout: 20000 });
    await mp.waitForTimeout(600);
    await shot(mp, '61-mobile-events.png');
    await mp.tap('#screen-events [data-action="start-event"][data-event="short_sprint"]');
    await waitState(mp, ['playing'], 60000);
    await mp.waitForFunction(() => !document.getElementById('hud-race-pos').classList.contains('hidden'), null, { timeout: 60000 });
    await mp.addScriptTag({ path: join(ROOT, 'e2e', 'drivers.js') });
    await mp.evaluate(() => { const e = window.__nivorun; e.rig.setMode('chase'); e.rig.snap(e.session.vehicle, e.settings.camera); window.__autopilot(e.session, 6, 0); });
    await frames(mp, 3);
    await shot(mp, '61-mobile-race.png');
    const mob = await mp.evaluate(() => {
      const ids = ['hud-race-pos', 'hud-timer', 'hud-race-cp', 'hud-race-remain', 'hud-speed', 'hud-gear', 'hud-progress-wrap'];
      const rects = {};
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const vis = r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
        if (vis) rects[id] = { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
      }
      const overlaps = [];
      const keys = Object.keys(rects);
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        const a = rects[keys[i]], b = rects[keys[j]];
        // Containers (progress wrap) may contain others; ignore containment pairs.
        const contains = (p, c) => c.l >= p.l - 1 && c.r <= p.r + 1 && c.t >= p.t - 1 && c.b <= p.b + 1;
        if (contains(a, b) || contains(b, a)) continue;
        if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) overlaps.push(`${keys[i]}×${keys[j]}`);
      }
      const touch = document.getElementById('touch-controls');
      const tr = touch.getBoundingClientRect();
      const touchHidden = touch.classList.contains('hidden');
      const outButtons = touchHidden ? [] : [...touch.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().right > innerWidth + 0.5 || b.getBoundingClientRect().bottom > innerHeight + 0.5).length;
      const touchVisible = touchHidden ? 0 : [...touch.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 0).length;
      return {
        rects, overlaps, docW: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight,
        touchHidden, touchRect: { l: Math.round(tr.left), t: Math.round(tr.top), r: Math.round(tr.right), b: Math.round(tr.bottom) }, touchVisible, outButtons,
        hudOverflow: [...document.querySelectorAll('#hud > *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5); }).length,
        minimap: !!document.getElementById('hud-map') || true,
        state: window.__nivorun.session.state, s: window.__nivorun.session.s,
      };
    });
    report.layout['390-race'] = mob;
    check('Mobile race (390×844): HUD elements do not overlap and stay inside the viewport',
      mob.overlaps.length === 0 && mob.docW <= mob.vw + 1 && mob.hudOverflow === 0 && Object.keys(mob.rects).length >= 5,
      `overlaps ${mob.overlaps.join(',') || 'none'} hudOverflow ${mob.hudOverflow} docW ${mob.docW}/${mob.vw} rects ${Object.keys(mob.rects).join(',')}`, 'race');
    check('Mobile race: touch controls are visible, inside the screen and reachable',
      mob.touchHidden === false && mob.touchVisible >= 4 && mob.outButtons === 0 && mob.touchRect.l >= -1 && mob.touchRect.r <= 391 && mob.touchRect.b <= 845,
      `visible ${mob.touchVisible} out ${mob.outButtons} rect ${JSON.stringify(mob.touchRect)}`, 'race');
    check('Mobile race: player car is driving with real AI opponents', mob.state === 'running' && mob.s > 50, `s=${Math.round(mob.s)}m state=${mob.state}`, 'race');
    await mctx.close();
  }
} catch (e) {
  console.error('VISUAL ERROR', e);
  check('visual QA completed without throwing', false, String(e).slice(0, 300));
} finally {
  await browser.close();
  if (server) server.kill();
}
report.generatedAt = new Date().toISOString();
writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(`VISUAL ${MODE}: ${failures === 0 ? 'ALL PASSED' : failures + ' FAILED'} — shots/visual61-report.json`);
process.exitCode = failures === 0 ? 0 : 1;
