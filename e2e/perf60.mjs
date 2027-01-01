// NIVORUN 6.0 performance probe (informational, not a pass/fail gate).
// Measures CPU simulation cost per fixed 1/60 s step for a 6-car AI race versus a solo
// Time Trial in headless Chromium, plus the wall-clock animation-frame interval at 1280x720
// low quality under software GL, and writes shots/perf60-report.json.
//
// Usage: npm run build && node e2e/perf60.mjs
//        E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/perf60.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './chrome.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });

let server = null;
let BASE = process.env.E2E_URL;
if (!BASE) {
  const port = 4175;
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
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try { if (!sessionStorage.getItem('__perf60_init')) { localStorage.clear(); sessionStorage.setItem('__perf60_init', '1'); } } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const waitState = (states, timeout = 120000) =>
    page.waitForFunction((st) => window.__nivorun && st.includes(window.__nivorun.state), states, { timeout });
  const openEvents = async () => {
    await page.click('#screen-menu [data-action="screen"][data-screen="events"]');
    await page.waitForFunction(() => !document.getElementById('screen-events').classList.contains('hidden') && document.querySelectorAll('#screen-events .event-card').length === 12, null, { timeout: 20000 });
  };
  await page.goto(BASE + '?quality=low&adaptive=0', { waitUntil: 'domcontentloaded' });
  await waitState(['menu']);
  await page.waitForTimeout(400);

  const measureSteps = (steps) => page.evaluate((n) => {
    const s = window.__nivorun.session;
    for (let i = 0; i < 400 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    const zero = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    const t0 = performance.now();
    let ran = 0;
    for (let i = 0; i < n && s.state === 'running'; i++) { s.update(1 / 60, zero); ran++; }
    const wall = performance.now() - t0;
    return { steps: ran, wallMs: wall, msPerStep: wall / Math.max(1, ran), stepsPerSecond: (ran * 1000) / Math.max(0.001, wall), opponents: s.opponents.length, state: s.state };
  }, steps);

  const measureFrames = (frames) => page.evaluate((n) => new Promise((res) => {
    const times = [];
    let last = 0, count = 0;
    const tick = (t) => {
      if (last) times.push(t - last);
      last = t; count++;
      if (count >= n) {
        const sorted = [...times].sort((a, b) => a - b);
        res({ frames: times.length, medianMs: sorted[Math.floor(sorted.length / 2)], minMs: sorted[0], maxMs: sorted[sorted.length - 1], fps: 1000 / sorted[Math.floor(sorted.length / 2)] });
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), frames);

  // ---- 6-car AI race (Short Sprint, Easy)
  await openEvents();
  await page.click('#screen-events [data-action="start-event"][data-event="short_sprint"]');
  await waitState(['playing']);
  const race = await measureSteps(900);
  const raceFrames = await measureFrames(8);

  // ---- Solo time trial (no opponents, no saved ghost)
  await page.keyboard.press('Escape');
  await waitState(['paused']);
  await page.click('#pause-layer [data-action="quit-menu"]');
  await waitState(['menu']);
  await openEvents();
  await page.click('#screen-events [data-action="start-event"][data-event="time_trial"]');
  await waitState(['playing']);
  const solo = await measureSteps(900);
  const soloFrames = await measureFrames(8);

  const report = {
    date: new Date().toISOString(),
    environment: {
      viewport: '1280x720', quality: 'low', hardwareConcurrency: await page.evaluate(() => navigator.hardwareConcurrency),
      userAgent: await page.evaluate(() => navigator.userAgent), note: 'Headless Chromium in a cloud VM, software GL (SwiftShader); frame times are not GPU benchmarks.',
    },
    race6: { ...race, frames: raceFrames },
    soloTimeTrial: { ...solo, frames: soloFrames },
    errors,
  };
  writeFileSync(join(SHOTS, 'perf60-report.json'), JSON.stringify(report, null, 2));
  console.log(`RACE 6 cars: ${race.msPerStep.toFixed(3)} ms/step (${Math.round(race.stepsPerSecond)} steps/s), ${race.opponents} AI cars`);
  console.log(`SOLO TT:     ${solo.msPerStep.toFixed(3)} ms/step (${Math.round(solo.stepsPerSecond)} steps/s), ${solo.opponents} opponents`);
  console.log(`FRAMES low:  race median ${raceFrames.medianMs.toFixed(0)} ms (${raceFrames.fps.toFixed(1)} fps), solo median ${soloFrames.medianMs.toFixed(0)} ms (${soloFrames.fps.toFixed(1)} fps)`);
  console.log(`errors: ${errors.length}`);
  process.exitCode = errors.length ? 1 : 0;
} finally {
  await browser.close();
  if (server) server.kill();
}
