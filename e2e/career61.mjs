// NIVORUN 6.1 career, records and save migration browser test (npm run test:career).
// Covers the career overview screen, backup export download, wipe, backup import, rejection of
// damaged / future files with the existing save kept, and legacy 6.0 career import.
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
  const port = 4177;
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
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
  await ctx.addInitScript(() => {
    try { if (!sessionStorage.getItem('__c61_init')) { localStorage.clear(); sessionStorage.setItem('__c61_init', '1'); } } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 300)); });
  await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 120000 });
  console.log('CAREER ready');

  // Seed a realistic 6.0-era career save plus legacy stats, then reload so the game loads it.
  const seed = await page.evaluate(() => {
    const career = {
      version: 1, xp: 1650, level: 5,
      stats: { starts: 12, finishes: 9, wins: 2, podiums: 5, bestPosition: 1 },
      events: {
        short_sprint: { runs: 4, completed: true, bestTime: 95.42, bestPosition: 1, bestScore: 0, bestXp: 220, lastPlayed: 1700000000000 },
        long_distance: { runs: 2, completed: true, bestTime: 181.9, bestPosition: 2, bestScore: 0, bestXp: 320, lastPlayed: 1700000500000 },
        drift_competition: { runs: 1, completed: false, bestTime: null, bestPosition: null, bestScore: 8200, bestXp: 0, lastPlayed: 1700000600000 },
      },
      updatedAt: 1700000700000,
    };
    const settings = JSON.parse(localStorage.getItem('nivorun.settings.v1') || 'null') || {};
    const stats = { sprintBest: 95.42, sprintBestWeather: 'winter_day', timetrialBest: null, checkpointBest: 0, endlessBest: 3120, driftBest: 8200, totalDistanceKm: 84.5, topSpeedKmh: 171, totalDrifts: 37, runs: 17, lastUpdated: 1700000700000 };
    localStorage.setItem('nivorun.career.v1', JSON.stringify(career));
    localStorage.setItem('nivorun.stats.v1', JSON.stringify(stats));
    localStorage.setItem('nivorun.settings.v1', JSON.stringify({ ...settings, game: { ...(settings.game || {}), driverName: 'BIRGER', difficulty: 'hard', weather: 'winter_day', ghosts: true }, audio: { ...(settings.audio || {}), master: 0.42 } }));
    return { career, stats };
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 120000 });

  // ---- career overview screen
  await page.click('#screen-menu [data-action="screen"][data-screen="stats"]');
  await page.waitForFunction(() => !document.getElementById('screen-stats').classList.contains('hidden'), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  const overview = await page.evaluate(() => {
    const root = document.getElementById('screen-stats');
    const evs = [...root.querySelectorAll('.career-event')].map((el) => ({ text: el.innerText.replace(/\n/g, ' | '), done: el.classList.contains('done'), locked: el.classList.contains('locked') }));
    return {
      level: root.querySelector('.cl-badge b')?.textContent,
      xp: root.querySelector('.cl-line b')?.textContent,
      stats: [...root.querySelectorAll('.career-stats > div')].map((d) => d.innerText.replace(/\n/g, ':')),
      events: evs,
      buttons: [...root.querySelectorAll('[data-action^="career-"]')].filter((b) => b.tagName === 'BUTTON').map((b) => b.dataset.action),
      hasReset: !!root.querySelector('[data-action="stats-reset"]'),
      statusRole: root.querySelector('#career-backup-status')?.getAttribute('role'),
      fileInputHidden: root.querySelector('#career-import-file')?.hidden,
      text: root.innerText.slice(0, 1600),
    };
  });
  check('Career overview shows driver level, XP, race record and personal bests from the saved career',
    overview.level === '5' && /1650 XP/.test(overview.xp || '') &&
    overview.stats.includes('RACE STARTS:12') && overview.stats.includes('FINISHES:9') && overview.stats.includes('WINS:2') && overview.stats.includes('PODIUMS:5') && overview.stats.includes('BEST FINISH:P1') &&
    overview.events.length === 12 && overview.events[0].done && !overview.events[1].done && !overview.events[2].done && overview.events[3].done &&
    /P1 · 01:35\.42/.test(overview.events[0].text) && /P2 · 03:01\.90/.test(overview.events[3].text) && /8,200 PTS/.test(overview.events[2].text),
    JSON.stringify({ level: overview.level, xp: overview.xp, stats: overview.stats, events: overview.events.map((e) => e.text.slice(0, 110)) }));
  check('Career screen shows export, import and reset buttons and an accessible status line',
    overview.buttons.includes('career-export') && overview.buttons.includes('career-import') && overview.hasReset === true &&
    overview.statusRole === 'status' && overview.fileInputHidden === true,
    JSON.stringify({ buttons: overview.buttons, reset: overview.hasReset }));

  // ---- export backup via the real button (browser download)
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.click('#screen-stats [data-action="career-export"]'),
  ]);
  const dlPath = await download.path();
  const { readFileSync, writeFileSync } = await import('node:fs');
  const exportedText = readFileSync(dlPath, 'utf8');
  writeFileSync(join(SHOTS, 'career-backup-export.json'), exportedText);
  let exported = null;
  try { exported = JSON.parse(exportedText); } catch { /* handled below */ }
  check('EXPORT BACKUP downloads a valid NIVORUN JSON backup named with a timestamp',
    !!exported && exported.app === 'NIVORUN' && exported.kind === 'career-backup' && exported.version === 2 &&
    exported.gameVersion === '7.0.0' && exported.career.xp === 1650 && exported.career.events.short_sprint.bestTime === 95.42 &&
    exported.settings.game.driverName === 'BIRGER' && exported.stats.sprintBest === 95.42 && /^nivorun-backup-\d{8}-\d{6}\.json$/.test(download.suggestedFilename()),
    `${download.suggestedFilename()} (${exportedText.length} bytes)`);
  const exportStatus = await page.evaluate(() => document.getElementById('career-backup-status')?.textContent || '');
  check('Export shows a success message on the career screen', /BACKUP EXPORTED/.test(exportStatus), exportStatus);

  // ---- wipe through the UI (reset statistics)
  await page.click('#screen-stats [data-action="stats-reset"]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('nivorun.career.v1') || '{}').xp === 0, null, { timeout: 10000 });
  const wiped = await page.evaluate(() => ({ uiLevel: document.querySelector('#screen-stats .cl-badge b')?.textContent, xp: window.__nivorun.career.xp, stats: window.__nivorun.stats.runs }));
  check('RESET STATISTICS clears the career overview (starting point for the import test)', wiped.xp === 0 && wiped.uiLevel === '1' && wiped.stats === 0, JSON.stringify(wiped));

  // ---- import the exported backup through the hidden file input
  await page.setInputFiles('#career-import-file', { name: download.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(exportedText, 'utf8') });
  await page.waitForFunction(() => /BACKUP IMPORTED/.test(document.getElementById('career-backup-status')?.textContent || ''), null, { timeout: 15000 });
  const imported = await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null');
    const st = JSON.parse(localStorage.getItem('nivorun.stats.v1') || 'null');
    const se = JSON.parse(localStorage.getItem('nivorun.settings.v1') || 'null');
    return {
      xp: c?.xp, level: c?.level, best: c?.events?.short_sprint?.bestTime, wins: c?.stats?.wins,
      statsRuns: st?.runs, driver: se?.game?.driverName, difficulty: se?.game?.difficulty,
      uiLevel: document.querySelector('#screen-stats .cl-badge b')?.textContent,
      engineXp: window.__nivorun.career.xp, engineStatsRuns: window.__nivorun.stats.runs, engineDriver: window.__nivorun.settings.game.driverName,
      status: document.getElementById('career-backup-status')?.textContent || '',
    };
  });
  check('IMPORT BACKUP restores career, settings and records and updates the career screen',
    imported.xp === 1650 && imported.level === 5 && imported.best === 95.42 && imported.wins === 2 && imported.statsRuns === 17 &&
    imported.driver === 'BIRGER' && imported.difficulty === 'hard' && imported.uiLevel === '5' &&
    imported.engineXp === 1650 && imported.engineStatsRuns === 17 && imported.engineDriver === 'BIRGER' && /level 5/i.test(imported.status),
    JSON.stringify(imported));

  // ---- invalid files are rejected and keep the existing save
  const snapshotBefore = await page.evaluate(() => ({ career: localStorage.getItem('nivorun.career.v1'), settings: localStorage.getItem('nivorun.settings.v1'), stats: localStorage.getItem('nivorun.stats.v1') }));
  const badFiles = [
    ['not-json.json', '{"app":"NIVORUN", "kind": ', /not valid json/i],
    ['future.json', JSON.stringify({ app: 'NIVORUN', kind: 'career-backup', version: 99, career: { xp: 1, events: {} } }), /newer version/i],
    ['damaged.json', JSON.stringify({ app: 'NIVORUN', kind: 'career-backup', version: 1, career: { xp: -50, events: {} } }), /xp value is invalid/i],
    ['wrong.json', JSON.stringify({ hello: 'world' }), /not a nivorun backup/i],
  ];
  for (const [name, text, pattern] of badFiles) {
    await page.setInputFiles('#career-import-file', { name, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
    await page.waitForFunction(() => /IMPORT FAILED/.test(document.getElementById('career-backup-status')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
    const res = await page.evaluate(() => ({
      status: document.getElementById('career-backup-status')?.textContent || '',
      career: localStorage.getItem('nivorun.career.v1'), settings: localStorage.getItem('nivorun.settings.v1'), stats: localStorage.getItem('nivorun.stats.v1'),
      xp: window.__nivorun.career.xp,
    }));
    check(`Invalid backup "${name}" is rejected with a clear message and the existing save is kept`,
      /IMPORT FAILED/.test(res.status) && pattern.test(res.status) && res.career === snapshotBefore.career && res.settings === snapshotBefore.settings && res.stats === snapshotBefore.stats && res.xp === 1650,
      res.status.slice(0, 110));
  }

  // ---- legacy 6.0 career document (no wrapper) still imports
  const legacy = JSON.stringify({ version: 1, xp: 900, level: 3, stats: { starts: 5, finishes: 4, wins: 1, podiums: 2, bestPosition: 1 }, events: { short_sprint: { runs: 2, completed: true, bestTime: 101.2, bestPosition: 2, bestScore: 0, bestXp: 220, lastPlayed: 1 } }, updatedAt: 2 });
  await page.setInputFiles('#career-import-file', { name: 'legacy-60-career.json', mimeType: 'application/json', buffer: Buffer.from(legacy, 'utf8') });
  await page.waitForFunction(() => /BACKUP IMPORTED/.test(document.getElementById('career-backup-status')?.textContent || ''), null, { timeout: 10000 });
  const legacyRes = await page.evaluate(() => ({
    xp: JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null')?.xp,
    level: document.querySelector('#screen-stats .cl-badge b')?.textContent,
    best: JSON.parse(localStorage.getItem('nivorun.career.v1') || 'null')?.events?.short_sprint?.bestTime,
    status: document.getElementById('career-backup-status')?.textContent || '',
  }));
  check('A legacy 6.0 career save imports and migrates without the backup wrapper',
    legacyRes.xp === 900 && legacyRes.best === 101.2 && legacyRes.level === '3' && /BACKUP IMPORTED/.test(legacyRes.status),
    JSON.stringify({ xp: legacyRes.xp, level: legacyRes.level, best: legacyRes.best }));

  // ---- screenshots of the career screen (desktop kept on disk, mobile checked)
  await page.screenshot({ path: join(SHOTS, '61-career.png') });
  console.log('SHOT 61-career.png');

  // ---- save migration check: 6.0 legacy stats seed a fresh career
  const migrated = await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('nivorun.stats.v1', JSON.stringify({ sprintBest: 99.5, sprintBestWeather: 'winter_day', timetrialBest: 104.1, checkpointBest: 3, endlessBest: 1200, driftBest: 500, totalDistanceKm: 12, topSpeedKmh: 150, totalDrifts: 3, runs: 6, lastUpdated: 1700000000000 }));
    window.__nivorun.career = { version: 1, xp: 0, level: 1, stats: { starts: 0, finishes: 0, wins: 0, podiums: 0, bestPosition: null }, events: {}, updatedAt: 0 };
    window.__nivorun.ui.refreshPanel();
    return true;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 120000 });
  const seedCheck = await page.evaluate(() => ({ xp: window.__nivorun.career.xp, migratedFrom: window.__nivorun.career.migratedFrom, level: window.__nivorun.career.level, sprint: window.__nivorun.stats.sprintBest }));
  check('A fresh 6.1 session migrates legacy 5.x statistics into a seeded career and keeps records',
    seedCheck.xp > 0 && seedCheck.migratedFrom === 'stats.v1' && seedCheck.level >= 2 && seedCheck.sprint === 99.5 && migrated === true,
    JSON.stringify(seedCheck));
} catch (e) {
  console.error('CAREER ERROR', e);
  check('career test completed without throwing', false, String(e).slice(0, 300));
} finally {
  await browser.close();
  if (server) server.kill();
}
check('browser console has no errors during the career test', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`CAREER TEST: ${failures === 0 ? 'ALL PASSED' : failures + ' FAILED'}`);
process.exitCode = failures === 0 ? 0 : 1;
