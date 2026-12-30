// NIVORUN 3.2 long-distance Endless Rally browser test.
//
// Drives the real production build in Chromium (software GL / SwiftShader on CI) in the live
// Endless Rally session, using the same look-ahead autopilot as e2e/drivers.js, and checks the
// world keeps working far past the old ~5,500 m stop:
//
//   checkpoints:  5,400 m  5,500 m  5,600 m  8,000 m  10,000 m  20,000 m
//   fails on:     session stops or finishes, car reset ("fell below the world"), lost suspension
//                 support (no grounded wheel), chunk gaps, path no longer ahead, non-finite values,
//                 page errors.
//   screenshots:  shots/longdrive-<checkpoint>.png (real game camera, 'playing' state)
//   report:       shots/longdrive-report.json (includes the ?debug=1 ground debug trace summary)
//
// Usage:
//   npm run build && npm run test:long
//   LONGDRIVE_URL=https://lennart1156.github.io/nivorun/ node e2e/longdrive.mjs
//   LONGDRIVE_MAX=11000 LONGDRIVE_QUALITY=low node e2e/longdrive.mjs      (quick local run)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './chrome.mjs';

const CHECKPOINTS = (process.env.LONGDRIVE_CHECKPOINTS || '5400,5500,5600,8000,10000,20000')
  .split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
const MAX_TARGET = Number(process.env.LONGDRIVE_MAX || CHECKPOINTS[CHECKPOINTS.length - 1]);

// Limits that define a PASS.
const LIMITS = {
  maxResets: 0,
  maxGroundFaults: 0,
  maxChunkGaps: 0,
  maxNonFinite: 0,
  maxOnRoadSupportLoss: 0.3, // seconds with zero grounded wheels while on the carriageway
  maxAnySupportLoss: 0.7, // seconds with zero grounded wheels anywhere (e.g. a short jump)
  minPathAhead: 1100, // generated path length - car station (lookahead target is 1,500 m)
  maxStationJump: 1.5, // metres of road station change per 1/60 s step
};

const nextFrames = async (page, n = 3) => {
  await page.evaluate((count) => new Promise((res) => {
    let k = 0;
    const tick = () => { if (++k >= count) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
};

/** Installs the autopilot + metrics state in the page (runs once, real GameSession.update calls). */
const INSTALL_DRIVER = () => {
  const e = window.__nivorun;
  const session = e.session;
  const v = session.vehicle;
  const path = session.path;
  const rw = session.roadWorld;
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const tmp = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: -1, rx: 1, rz: 0 };
  const fo = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: -1, rx: 1, rz: 0 };
  const cam = { x: 0, y: 0, z: 0 };
  const st = {
    sessions: new WeakSet(),
    steps: 0,
    resets: 0,
    groundFaults: 0,
    nonFinite: 0,
    longestLossAny: 0,
    longestLossOnRoad: 0,
    runLossAny: 0,
    runLossOnRoad: 0,
    offSeconds: 0,
    minRoadY: Infinity,
    maxRoadY: -Infinity,
    minPathAhead: Infinity,
    maxJump: 0,
    prevS: session.s,
    prevTimer: session.timer,
    prevResets: session.resetCount,
    stallT: 0,
    reverseT: 0,
    stepping: false,
    checkpointSamples: [],
  };
  st.sessions.add(session);
  // The engine loop keeps rendering real animation frames between driver calls and during the
  // checkpoint screenshots. With neutral input those frames coasted the car off the autopilot line
  // (and crashed it during a slow software-GL screenshot), so the drive depended on render timing.
  // The simulation now advances only while the autopilot steps it.
  const engineUpdate = session.update.bind(session);
  session.update = (dt, input) => { if (st.stepping) engineUpdate(dt, input); };

  window.__ldDrive = (targetS, maxSteps) => {
    let n = 0;
    // Real animation frames between driver calls render the frozen state; they do not move the car.
    st.prevS = session.s;
    st.prevTimer = session.timer;
    let done = session.s >= targetS;
    st.stepping = true;
    try {
    while (!done && n < maxSteps) {
      n++;
      const yaw = Math.atan2(-v.forward.x, -v.forward.z);
      const sp = Math.max(0, v.speed);
      const sNow = session.s;
      path.frameAt(Math.min(path.length - 5, Math.max(0, sNow) + 6 + sp * 0.55), tmp);
      let kmax = 0;
      for (let d = 4; d < 14 + sp * 2.2; d += 6) {
        path.frameAt(Math.min(path.length - 5, Math.max(0, sNow) + d), fo);
        kmax = Math.max(kmax, Math.abs(fo.curvature));
      }
      const vt = Math.min(46, Math.sqrt(4.2 / Math.max(kmax, 0.0006)));
      if (sp < 1 && st.reverseT <= 0) st.stallT += 1 / 60; else st.stallT = 0;
      let input;
      if (st.reverseT > 0) {
        // Short reverse move if the car ever gets stuck against a rail; steer toward the road.
        st.reverseT -= 1 / 60;
        input = { throttle: 0, brake: 1, steer: Math.max(-1, Math.min(1, -Math.sign(session.lateral || 1) * 0.8)), handbrake: 0 };
      } else {
        if (st.stallT > 2.5) { st.reverseT = 1.4; st.stallT = 0; }
        const delta = wrap(tmp.heading - yaw) + Math.atan(1.6 * session.lateral / (sp + 3));
        input = {
          throttle: sp < vt - 0.5 ? 1 : 0,
          brake: sp > vt + 1 ? Math.min(1, (sp - vt) / 5) : 0,
          steer: Math.max(-1, Math.min(1, delta / 0.24)),
          handbrake: 0,
        };
      }
      session.update(1 / 60, input);
      cam.x = v.position.x; cam.y = v.position.y + 2; cam.z = v.position.z;
      rw.update(cam, session.s, 1);

      st.steps++;
      if (session.resetCount > st.prevResets) {
        st.resets += session.resetCount - st.prevResets;
        st.prevResets = session.resetCount;
      }
      const p = v.position, vel = v.velocity;
      if (![p.x, p.y, p.z, vel.x, vel.y, vel.z, session.s, session.lateral, v.yawRate, v.rpm, v.speedKmh].every(Number.isFinite)) st.nonFinite++;
      for (const w of v.wheelGround) {
        if (![w.height, w.nx, w.ny, w.nz, w.s, w.lateral, w.hint].every(Number.isFinite)) st.nonFinite++;
      }
      if (v.groundFaults > st.groundFaults) st.groundFaults = v.groundFaults;
      const roadY = rw.heightAtSD(Math.max(0, Math.min(path.length - 0.001, session.s)), 0);
      if (Number.isFinite(roadY)) { st.minRoadY = Math.min(st.minRoadY, roadY); st.maxRoadY = Math.max(st.maxRoadY, roadY); }
      const ahead = path.length - session.s;
      if (Number.isFinite(ahead)) st.minPathAhead = Math.min(st.minPathAhead, ahead);
      // Station change per physics step (one update() call can run two 1/60 s substeps).
      const sub = Math.max(1, Math.round((session.timer - st.prevTimer) * 60));
      const jump = Math.abs(session.s - st.prevS) / sub;
      if (jump > st.maxJump && jump < 50) st.maxJump = jump;
      st.prevS = session.s;
      st.prevTimer = session.timer;
      if (!v.onRoad) st.offSeconds += 1 / 60;
      const onRoad = Math.abs(session.lateral) < 4.2;
      if (v.groundedWheels === 0) {
        st.runLossAny += 1 / 60;
        if (onRoad) st.runLossOnRoad += 1 / 60;
        st.longestLossAny = Math.max(st.longestLossAny, st.runLossAny);
        st.longestLossOnRoad = Math.max(st.longestLossOnRoad, st.runLossOnRoad);
      } else {
        st.runLossAny = 0;
        st.runLossOnRoad = 0;
      }
      done = session.s >= targetS || session.state !== 'running';
    }
    } finally {
      st.stepping = false;
    }
    const idxs = rw.loadedChunkIndices;
    const stats = rw.stats;
    return {
      steps: st.steps,
      done,
      state: session.state,
      s: +session.s.toFixed(2),
      lateral: +session.lateral.toFixed(2),
      kmh: +v.speedKmh.toFixed(1),
      y: +v.position.y.toFixed(2),
      roadY: +rw.heightAtSD(Math.max(0, Math.min(path.length - 0.001, session.s)), 0).toFixed(2),
      groundedWheels: v.groundedWheels,
      onRoad: v.onRoad,
      pathLength: +path.length.toFixed(1),
      samples: path.samples.length,
      pathAhead: +(path.length - session.s).toFixed(1),
      chunks: idxs.length ? [idxs[0], idxs[idxs.length - 1]] : [],
      chunkCount: stats.chunks,
      nextChunk: stats.nextChunk,
      chunkGaps: rw.chunkGaps(),
      resets: st.resets,
      resetCount: session.resetCount,
      groundFaults: st.groundFaults,
      nonFinite: st.nonFinite,
      longestLossAny: +st.longestLossAny.toFixed(3),
      longestLossOnRoad: +st.longestLossOnRoad.toFixed(3),
      offSeconds: +st.offSeconds.toFixed(2),
      minRoadY: +st.minRoadY.toFixed(2),
      maxRoadY: +st.maxRoadY.toFixed(2),
      minPathAhead: +st.minPathAhead.toFixed(1),
      maxJump: +st.maxJump.toFixed(3),
      stallT: +st.stallT.toFixed(2),
    };
  };
  return true;
};

const checkSnapshot = (snap, label) => {
  const bad = [];
  if (snap.state !== 'running') bad.push(`session state is ${snap.state}`);
  if (snap.resets > LIMITS.maxResets) bad.push(`resets=${snap.resets}`);
  if (snap.groundFaults > LIMITS.maxGroundFaults) bad.push(`groundFaults=${snap.groundFaults}`);
  if (snap.chunkGaps > LIMITS.maxChunkGaps) bad.push(`chunkGaps=${snap.chunkGaps}`);
  if (snap.nonFinite > LIMITS.maxNonFinite) bad.push(`nonFinite=${snap.nonFinite}`);
  if (snap.longestLossOnRoad > LIMITS.maxOnRoadSupportLoss) bad.push(`on-road support loss ${snap.longestLossOnRoad}s`);
  if (snap.longestLossAny > LIMITS.maxAnySupportLoss) bad.push(`support loss ${snap.longestLossAny}s`);
  if (snap.minPathAhead < LIMITS.minPathAhead) bad.push(`path ahead dropped to ${snap.minPathAhead} m`);
  if (snap.maxJump > LIMITS.maxStationJump) bad.push(`station jump ${snap.maxJump} m/step`);
  if (snap.chunkCount < 4) bad.push(`only ${snap.chunkCount} chunks loaded`);
  return bad.map((b) => `${label}: ${b}`);
};

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const ROOT = resolve(import.meta.dirname, '..');
  const SHOTS = join(ROOT, 'shots');
  mkdirSync(SHOTS, { recursive: true });
  const W = Number(process.env.LONGDRIVE_W || 1280);
  const H = Number(process.env.LONGDRIVE_H || 720);
  const QUALITY = process.env.LONGDRIVE_QUALITY || 'medium';
  let server = null;
  let BASE = process.env.LONGDRIVE_URL;
  if (!BASE) {
    const port = 4176;
    BASE = `http://127.0.0.1:${port}/`;
    server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch(BASE)).ok; } catch { /* waiting */ }
      if (!up) await new Promise((r) => setTimeout(r, 500));
    }
    if (!up) { console.error('preview server did not start'); server.kill(); process.exit(1); }
  }
  const browser = await launchBrowser(['--hide-scrollbars']);
  const report = {
    project: 'NIVORUN', version: '3.2', base: BASE, quality: QUALITY, view: [W, H], limits: LIMITS,
    checkpoints: [], failures: [], consoleErrors: [], ok: false, maxS: 0, startedAt: new Date().toISOString(),
  };
  let exitCode = 0;
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
    page.on('pageerror', (err) => report.consoleErrors.push(String(err)));
    await page.goto(BASE + `?quality=${QUALITY}&adaptive=0&debug=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 180000 });
    // Start Endless Rally through the real menu action, then let the countdown run out.
    await page.click('#screen-menu [data-action="screen"][data-screen="modes"]');
    await page.waitForTimeout(300);
    await page.click('#screen-modes [data-action="start"][data-mode="endless"]');
    await page.waitForFunction(() => window.__nivorun.state === 'playing' && window.__nivorun.session && window.__nivorun.session.state === 'running', null, { timeout: 180000 });
    await page.evaluate(() => {
      const e = window.__nivorun;
      const info = e.session.mode;
      if (info !== 'endless') throw new Error('not in endless mode: ' + info);
    });
    await page.evaluate(INSTALL_DRIVER);
    console.log(`long drive: base=${BASE} quality=${QUALITY} checkpoints=${CHECKPOINTS.join(', ')}`);

    let lastSnap = null;
    let progressAtLastCheck = 0;
    let stalledCalls = 0;
    for (const cp of CHECKPOINTS) {
      if (cp > MAX_TARGET) break;
      const t0 = Date.now();
      for (;;) {
        const snap = await page.evaluate((target) => window.__ldDrive(target, 900), cp);
        lastSnap = snap;
        const bad = checkSnapshot(snap, `s=${snap.s}`);
        if (bad.length) { report.failures.push(...bad); throw new Error(bad.join('; ')); }
        if (snap.s > report.maxS) report.maxS = snap.s;
        if (snap.done) break;
        if (snap.s > progressAtLastCheck + 2) { progressAtLastCheck = snap.s; stalledCalls = 0; } else if (++stalledCalls >= 8) {
          throw new Error(`car made no progress at s=${snap.s} (kmh=${snap.kmh}, lateral=${snap.lateral}, stallT=${snap.stallT})`);
        }
      }
      // Let the real render loop draw the frame at this station (camera follows the car in 'playing').
      await nextFrames(page, 4);
      const shot = join(SHOTS, `longdrive-${cp}.png`);
      await page.screenshot({ path: shot, timeout: 180000 });
      const entry = {
        checkpoint: cp, screenshot: `shots/longdrive-${cp}.png`, seconds: +((Date.now() - t0) / 1000).toFixed(1),
        s: lastSnap.s, lateral: lastSnap.lateral, kmh: lastSnap.kmh, y: lastSnap.y, roadY: lastSnap.roadY,
        pathLength: lastSnap.pathLength, samples: lastSnap.samples, pathAhead: lastSnap.pathAhead,
        chunks: lastSnap.chunks, chunkCount: lastSnap.chunkCount, nextChunk: lastSnap.nextChunk,
        resets: lastSnap.resets, groundFaults: lastSnap.groundFaults, chunkGaps: lastSnap.chunkGaps,
        longestLossAny: lastSnap.longestLossAny, longestLossOnRoad: lastSnap.longestLossOnRoad,
        minRoadY: lastSnap.minRoadY, maxRoadY: lastSnap.maxRoadY, offSeconds: lastSnap.offSeconds,
        maxJump: lastSnap.maxJump, steps: lastSnap.steps,
      };
      report.checkpoints.push(entry);
      console.log(`  ${String(cp).padStart(6)} m  s=${lastSnap.s.toFixed(1)}  lat=${lastSnap.lateral.toFixed(2)}  y=${lastSnap.y.toFixed(1)} (road ${lastSnap.roadY.toFixed(1)}, min ${lastSnap.minRoadY})  ` +
        `kmh=${lastSnap.kmh.toFixed(0)}  path=${lastSnap.pathLength.toFixed(0)} m  chunks ${lastSnap.chunks[0]}..${lastSnap.chunks[1]}  resets=${lastSnap.resets}  ` +
        `groundFaults=${lastSnap.groundFaults}  gaps=${lastSnap.chunkGaps}  loss=${lastSnap.longestLossAny}s  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    }
    // Ground debug trace (developed mode ?debug=1): summarize incidents and the latest frame.
    const dbg = await page.evaluate(() => {
      const d = window.__nivorun.debugState();
      const g = d && d.ground;
      return g ? { enabled: g.enabled, incidents: g.incidents.length, recent: g.recent.length, last: g.recent[g.recent.length - 1] || null } : null;
    });
    report.groundDebug = dbg;
    if (dbg) {
      if (!dbg.enabled) report.failures.push('ground debug trace not enabled with ?debug=1');
      if (dbg.incidents > 0) report.failures.push(`ground debug incidents: ${dbg.incidents}`);
    }
    if (report.consoleErrors.length) report.failures.push(`console errors: ${report.consoleErrors.slice(0, 3).join(' | ')}`);
    report.ok = report.failures.length === 0;
    exitCode = report.ok ? 0 : 1;
  } catch (err) {
    console.error('LONG DRIVE TEST FAILED:', err && err.stack ? err.stack : String(err));
    report.failures.push(String(err && err.message ? err.message : err));
    exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    writeFileSync(join(SHOTS, 'longdrive-report.json'), JSON.stringify(report, null, 2));
    await browser.close();
    if (server) server.kill();
  }
  console.log(`long drive ${report.ok ? 'PASSED' : 'FAILED'}: max s=${report.maxS} m, ${report.checkpoints.length} checkpoints, ${report.failures.length} failures`);
  if (report.failures.length) console.error(report.failures.join('\n'));
  process.exit(exitCode);
}
