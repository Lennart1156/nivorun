// NIVORUN 3.1 road-corridor visual audit.
//
// Two complementary checks, both on the real production build along Kaldvik Pass:
//
//  A) DRIVER views ("driver"): a free camera 2.6 m above the road at tight bends, the crest, the
//     bridge approach and both ends of the stage. In ONE synchronous browser step the audit
//     (1) renders the scene with only the road meshes swapped to a chroma-key magenta material,
//      (2) restores the materials and renders the real game frame via the Engine's render pipeline,
//      (3) reads both frames straight from the WebGL back buffer and compares them pixel for pixel.
//     A pixel counts when the road surface is the VISIBLE surface in the key pass; it fails when the
//     game frame at that exact pixel is conifer green or bark brown. Off-road trees in front of or
//     behind the road, LOD changes and anti-aliasing can never leak in, because both frames share
//     the same camera, LOD set and buffer resolution.
//
//  B) OVERHEAD sweep ("overhead"): a nadir camera 90 m straight above the road, stepping along the
//     stage (every ~88 m, overlapping ~96 m windows). The mask is the projected carriageway ribbon
//     itself and only tree/bush/rock instances are drawn (foliage flat green, rocks flat blue on
//     black), so a tree or rock that stands, leans or overhangs above the road is counted even
//     though it would hide the asphalt behind it (which the driver check cannot see). Gantries,
//     signs, snow poles and other structures are not part of that pass, and objects kept outside
//     the corridor cannot project into the ribbon from above.
//
// Saves one 1280x720 screenshot per station (shots/corridor-*.png) and shots/corridor-report.json.
//
// Usage:
//   npm run build && npm run test:corridor
//   CORRIDOR_URL=https://lennart1156.github.io/nivorun/ node e2e/corridor.mjs
//   CORRIDOR_W=1280 CORRIDOR_H=720 CORRIDOR_QUALITY=medium CORRIDOR_STATIONS=830 node e2e/corridor.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './chrome.mjs';

// Keep in sync with ROAD_HALF_WIDTH in src/game/RoadPath.ts (4.6 m).
const ROAD_HALF_WIDTH = 4.6;
/** Inset of the audit mask from the asphalt edge: snow poles, rails and bank crest stay outside. */
const MASK_INSET = 0.25;
/** Free-camera height above the road for driver-perspective stations (m) and overhead stations. */
const DRIVER_EYE = 2.6;
const OVERHEAD_EYE = 90;
/** Half length (m) of the road ribbon projected for each overhead sweep station. */
const OVERHEAD_HALF = 47;
/** Spacing (m) between overhead sweep stations along the stage. */
const OVERHEAD_STEP = 88;

export const CORRIDOR_STATIONS = [
  { s: 70, name: 'opening-straight', mode: 'driver' },
  { s: 225, name: 'approach-left-bend', mode: 'driver' },
  { s: 465, name: 'approach-tight-right', mode: 'driver' },
  { s: 640, name: 'mid-stage-curves', mode: 'driver' },
  { s: 830, name: 'crest-left-bend', mode: 'driver' },
  { s: 950, name: 'bridge-approach', mode: 'driver' },
  { s: 1150, name: 'after-bridge-bend', mode: 'driver' },
  { s: 1520, name: 'approach-final-hairpin', mode: 'driver' },
  { s: 1680, name: 'final-straight', mode: 'driver' },
  // Expanded by runCorridorAudit into a continuous overhead sweep of the whole stage
  // (top-0046, top-0134, ... every ~88 m), so every metre of carriageway is checked from above.
  { s: 0, name: 'top-sweep', mode: 'overhead-sweep' },
];

const nextFrames = async (page, n = 2) => {
  await page.evaluate((count) => new Promise((res) => {
    let k = 0;
    const tick = () => { if (++k >= count) res(undefined); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
};

/**
 * Driver-view audit, runs inside the page in one synchronous step (see header comment A).
 * Returns pixel counts, sample hit coordinates (CSS pixels) and optionally the mask row spans.
 */
const DRIVER_AUDIT_IN_PAGE = ({ wantSpans }) => {
  const e = window.__nivorun;
  const s = e.session, renderer = e.renderer, scene = s.scene, rw = s.roadWorld, cam = e.rig.camera;
  const roadMats = new Set(Object.values(rw.mats.roadMats));
  const targets = [];
  rw.root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && roadMats.has(o.material)) targets.push(o); });
  const Basic = s.car.mirrorMats.left.constructor;
  const key = new Basic({ color: 0xff00ff, fog: false, toneMapped: false });
  const saved = targets.map((o) => [o, o.material]);

  // (1) chroma-key pass: road meshes magenta, everything else renders and depth-tests normally.
  for (const [o] of saved) o.material = key;
  try {
    renderer.setRenderTarget(null);
    renderer.render(scene, cam);
  } finally {
    for (const [o, m] of saved) o.material = m;
    key.dispose();
  }
  const gl = renderer.getContext();
  const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
  const maskBuf = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, maskBuf);

  // (2) real game frame through the Engine's post-processing pipeline, same camera/state.
  e.renderFrame(0, s, null);
  if (gl.drawingBufferWidth !== W || gl.drawingBufferHeight !== H) {
    return { error: 'drawing buffer size changed between passes' };
  }
  const beautyBuf = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, beautyBuf);

  // (3) compare pixel for pixel at native buffer resolution (gl rows are bottom-up).
  let inside = 0, green = 0, brown = 0;
  const hits = [];
  const spans = wantSpans ? Array.from({ length: innerHeight }, () => []) : null;
  const scaleX = innerWidth / W, scaleY = innerHeight / H;
  // Strict key test: only pure magenta counts (anti-aliased edge pixels blended with snow, sky or
  // foliage fail). A pixel is audited only when it AND its 4 neighbours are pure key, so a 1-2 px
  // road sliver wedged between tree silhouettes at the horizon never picks up post-process AA
  // colour bleed from those trees.
  const isKey = (xx, yy) => {
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) return false;
    const p = (yy * W + xx) * 4;
    return maskBuf[p] > 240 && maskBuf[p + 2] > 240 && maskBuf[p + 1] < 12;
  };
  for (let yGl = 0; yGl < H; yGl++) {
    let spanStart = -1;
    for (let x = 0; x < W; x++) {
      const o = (yGl * W + x) * 4;
      const on = isKey(x, yGl);
      if (spans) {
        if (on && spanStart < 0) spanStart = x;
        else if (!on && spanStart >= 0) {
          const yCss = (H - 1 - yGl) * scaleY;
          const y0 = Math.max(0, Math.floor(yCss)), y1 = Math.min(spans.length - 1, Math.ceil(yCss + scaleY) - 1);
          const iv = [Math.floor(spanStart * scaleX), Math.floor((x - 1) * scaleX)];
          for (let yy = y0; yy <= y1; yy++) spans[yy].push(iv);
          spanStart = -1;
        }
      }
      if (!on || !isKey(x - 1, yGl) || !isKey(x + 1, yGl) || !isKey(x, yGl - 1) || !isKey(x, yGl + 1)) continue;
      const r = beautyBuf[o], g = beautyBuf[o + 1], b = beautyBuf[o + 2];
      inside++;
      // Conifer needles: clearly green over red and a little over blue (blue-grey snow haze stays out).
      const isGreen = g > r * 1.12 && g > b * 1.035 && g > 16 && g < 235;
      // Bark / dead twigs: warm brown, clearly darker than the orange snow poles.
      const isBrown = r > g * 1.08 && g > b * 1.04 && r > 22 && r < 165 && g < 140;
      if (isGreen) {
        green++;
        if (hits.length < 8) {
          hits.push({ x: Math.round((x + 0.5) * scaleX), y: Math.round((1 - (yGl + 0.5) / H) * innerHeight), rgb: [r, g, b], kind: 'green' });
        }
      } else if (isBrown) {
        brown++;
        if (hits.length < 8) {
          hits.push({ x: Math.round((x + 0.5) * scaleX), y: Math.round((1 - (yGl + 0.5) / H) * innerHeight), rgb: [r, g, b], kind: 'brown' });
        }
      }
    }
  }
  return { width: W, height: H, inside, green, brown, veg: green + brown, sample: hits, spans };
};

/**
 * Overhead-view audit, runs inside the page. A vegetation-and-rock-only pass renders every tree
 * (near and far LOD) and bush instance in flat green and every rock instance in flat blue on
 * black; the projected carriageway ribbon polygon is scan-filled in CSS pixels and every foliage
 * or rock buffer pixel is tested against it. Overhead gantries, signs, snow poles and any other
 * structure are not part of that pass, so they can never be mistaken for an obstruction, and a
 * tree or rock standing on the road is found even though it would hide the asphalt behind it.
 */
const OVERHEAD_VEG_IN_PAGE = ({ left, right, cssW, cssH }) => {
  const e = window.__nivorun;
  const s = e.session, renderer = e.renderer, scene = s.scene, rw = s.roadWorld, cam = e.rig.camera;
  const vegMats = new Set([rw.treeMat, rw.farTreeMat, rw.bushMat]);
  const rockMats = new Set([rw.rockMat]);
  const keep = new Set();
  rw.root.traverse((o) => { if (o.isInstancedMesh && (vegMats.has(o.material) || rockMats.has(o.material))) keep.add(o); });
  const Basic = s.car.mirrorMats.left.constructor;
  const green = new Basic({ color: 0x00ff00, fog: false, toneMapped: false });
  const blue = new Basic({ color: 0x0000ff, fog: false, toneMapped: false });
  const restore = [];
  const matRestore = [];
  scene.traverse((o) => {
    if (o === scene) return;
    if (o.isMesh || o.isInstancedMesh || o.isSprite || o.isPoints || o.isLine) {
      restore.push([o, o.visible]);
      o.visible = keep.has(o);
      if (keep.has(o)) {
        matRestore.push([o, o.material]);
        o.material = rockMats.has(o.material) ? blue : green;
      }
    }
  });
  const prevFog = scene.fog, prevBg = scene.background;
  scene.fog = null;
  scene.background = null;
  let W = 0, H = 0, buf = null;
  try {
    renderer.setRenderTarget(null);
    renderer.render(scene, cam);
    const gl = renderer.getContext();
    W = gl.drawingBufferWidth; H = gl.drawingBufferHeight;
    buf = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  } finally {
    for (const [o, m] of matRestore) o.material = m;
    scene.fog = prevFog;
    scene.background = prevBg;
    for (const [o, v] of restore) o.visible = v;
    green.dispose();
    blue.dispose();
  }
  // Scan-fill the ribbon polygon into CSS-pixel row intervals (even-odd).
  const rows = Array.from({ length: cssH }, () => []);
  const poly = [...left, ...right.slice().reverse()].filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  let inside = 0;
  for (let y = 0; y < cssH; y++) {
    const yc = y + 0.5, xs = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
        xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.min(cssW - 1, xs[k]));
      const x1 = Math.max(0, Math.min(cssW - 1, xs[k + 1]));
      if (x1 > x0) { rows[y].push([x0, x1]); inside += Math.floor(x1) - Math.ceil(x0) + 1; }
    }
  }
  // Test every visible foliage (green) or rock (blue) buffer pixel against the ribbon intervals.
  let greenPx = 0, rockPx = 0;
  const hits = [];
  for (let yGl = 0; yGl < H; yGl++) {
    const yCss = Math.floor((1 - (yGl + 0.5) / H) * cssH + 0.5);
    const row = rows[Math.min(cssH - 1, Math.max(0, yCss))];
    if (!row.length) continue;
    for (let x = 0; x < W; x++) {
      const o = (yGl * W + x) * 4;
      const r = buf[o], g = buf[o + 1], b = buf[o + 2];
      const isGreen = g > 120 && r < 90 && b < 90;
      const isBlue = b > 120 && r < 90 && g < 90;
      if (!isGreen && !isBlue) continue;
      const xCss = ((x + 0.5) / W) * cssW;
      let hit = false;
      for (const iv of row) { if (xCss >= iv[0] && xCss <= iv[1]) { hit = true; break; } }
      if (!hit) continue;
      const kind = isGreen ? 'green' : 'rock';
      if (isGreen) greenPx++; else rockPx++;
      if (hits.length < 8) hits.push({ x: Math.round(xCss), y: yCss, rgb: [r, g, b], kind });
    }
  }
  return { width: W, height: H, inside, green: greenPx, rock: rockPx, brown: 0, veg: greenPx + rockPx, sample: hits };
};

/**
 * Runs the corridor audit on an already running page (free-drive/session with a road path).
 * Hides the UI and the car, pauses the simulation for a stable camera, then restores everything.
 */
export async function runCorridorAudit(page, {
  shotsDir, stations = CORRIDOR_STATIONS, prefix = 'corridor', log = console.error,
} = {}) {
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const debug = process.env.CORRIDOR_DEBUG === '1';
  const pre = await page.evaluate(() => {
    const e = window.__nivorun;
    const s = e.session;
    if (!e || !s || !s.path || !s.roadWorld) return { ok: false, reason: 'no road session' };
    e.onWeatherSelect('overcast', 'game');
    e.sky.snap('overcast');
    if (e.state === 'playing') e.setPaused(true);
    const ui = document.getElementById('ui-root');
    if (ui) { ui.dataset.corridorPrev = ui.style.display || ''; ui.style.display = 'none'; }
    s.car.root.visible = false;
    return { ok: true, paused: e.state === 'paused', weather: e.weather.id };
  });
  if (!pre.ok) throw new Error('corridor audit needs a road session: ' + pre.reason);

  // Expand the overhead-sweep marker into concrete nadir stations covering the entire road.
  const list = [];
  for (const st of stations) {
    if (st.mode === 'overhead-sweep') {
      const len = await page.evaluate(() => window.__nivorun.session.path.length);
      for (let s = 46; s <= len - 46 + 0.01; s += OVERHEAD_STEP) {
        list.push({ s: Math.round(s), name: `top-${String(Math.round(s)).padStart(4, '0')}`, mode: 'overhead' });
      }
    } else {
      list.push({ ...st, mode: st.mode || 'driver' });
    }
  }
  const results = [];
  try {
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      const mode = st.mode;
      // 1) Place the free camera, refresh tree LOD for it and project the carriageway edges
      //    (-halfWidth+inset .. +halfWidth-inset) for the overhead polygon mask.
      const mask = await page.evaluate(({ stationS, half, inset, viewMode, eyeH, overheadEye, overheadHalf }) => {
        const e = window.__nivorun;
        const s = e.session, path = s.path, rw = s.roadWorld, cam = e.rig.camera;
        const V = cam.position.constructor;
        const mk = () => ({ x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: -1, rx: 1, rz: 0 });
        const clampS = (v) => Math.max(0, Math.min(path.length - 0.01, v));
        const cS = clampS(stationS);
        const f0 = path.frameAt(cS, mk());
        cam.up.set(0, 1, 0);
        if (viewMode === 'overhead') {
          const ry = rw.heightAtSD(cS, 0);
          cam.position.set(f0.x, ry + overheadEye, f0.z);
          cam.up.set(f0.tx, 0, f0.tz).normalize();
          cam.lookAt(f0.x, ry, f0.z);
        } else {
          cam.position.set(f0.x, rw.heightAtSD(cS, 0) + eyeH, f0.z);
          const tS = clampS(stationS + 36);
          const fT = path.frameAt(tS, mk());
          cam.lookAt(fT.x, rw.heightAtSD(tS, 0) + 0.55, fT.z);
        }
        cam.fov = 58; cam.near = 0.08; cam.far = 1400;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        // Refresh tree near/far LOD visibility for the audit camera before any pass renders.
        rw.update(cam.position, s.vehicle ? s.vehicle.s : 0, e.settings.graphics.viewDistance * (e.autoScale < 0.75 ? 0.8 : 1));
        const W = innerWidth, H = innerHeight;
        const dEdge = half - inset;
        const left = [], right = [];
        const sFrom = viewMode === 'overhead' ? stationS - overheadHalf : stationS + 3;
        const sTo = viewMode === 'overhead' ? stationS + overheadHalf : stationS + 90;
        const step = 3;
        for (let sv = sFrom; sv <= sTo + 1e-6; sv += step) {
          const svc = clampS(sv);
          const f = path.frameAt(svc, mk());
          for (const side of [-1, 1]) {
            const d = side * dEdge;
            const p = new V(f.x + f.rx * d, rw.heightAtSD(svc, d) + (viewMode === 'overhead' ? 0 : 0.06), f.z + f.rz * d).project(cam);
            const px = (p.x * 0.5 + 0.5) * W;
            const py = (1 - (p.y * 0.5 + 0.5)) * H;
            (side < 0 ? left : right).push([Math.round(px * 10) / 10, Math.round(py * 10) / 10]);
          }
        }
        return { left, right, W, H };
      }, { stationS: st.s, half: ROAD_HALF_WIDTH, inset: MASK_INSET, viewMode: mode, eyeH: DRIVER_EYE, overheadEye: OVERHEAD_EYE, overheadHalf: OVERHEAD_HALF });

      const name = `${prefix}-${String(i + 1).padStart(2, '0')}-${st.name}`;
      let counts, spans = null;
      if (mode === 'driver') {
        // 2a) Driver view: key-pass + game-frame comparison in one synchronous browser step.
        const r = await page.evaluate(DRIVER_AUDIT_IN_PAGE, { wantSpans: debug });
        if (r.error) throw new Error(`corridor audit at ${name}: ${r.error}`);
        counts = r;
        spans = r.spans;
      } else {
        // 2b) Overhead view: vegetation-and-rock pass (flat green trees/bushes, flat blue rocks) against
        //     the projected carriageway ribbon; then let the normal beauty frame render for the screenshot.
        counts = await page.evaluate(OVERHEAD_VEG_IN_PAGE, {
          left: mask.left, right: mask.right, cssW: mask.W, cssH: mask.H,
        });
        await nextFrames(page, 2);
        await page.waitForTimeout(120);
      }
      await page.screenshot({ path: shotsDir ? join(shotsDir, `${name}.png`) : undefined, timeout: 180000 });
      const row = {
        name, s: st.s, mode, width: counts.width, height: counts.height, inside: counts.inside,
        green: counts.green, brown: counts.brown, rock: counts.rock ?? 0, veg: counts.veg, sample: counts.sample,
        roadPct: counts.inside > 0 ? +((100 * counts.veg) / counts.inside).toFixed(4) : 0,
      };
      if (debug) { row.mask = { left: mask.left, right: mask.right }; if (spans) row.maskSpans = spans; }
      results.push(row);
      log(`corridor ${name} [${mode}]: roadPx=${row.inside} green=${row.green} brown=${row.brown} rock=${row.rock} (${row.roadPct}%)`);
    }
  } finally {
    await page.evaluate(() => {
      const e = window.__nivorun;
      const ui = document.getElementById('ui-root');
      if (ui) { ui.style.display = ui.dataset.corridorPrev || ''; delete ui.dataset.corridorPrev; }
      if (e.session) e.session.car.root.visible = true;
      if (e.state === 'paused') e.setPaused(false);
      e.rig.snap(e.session.vehicle);
    });
    await nextFrames(page, 1).catch(() => undefined);
  }
  return results;
}

// ------------------------------------------------------------------------------------------------
// Standalone CLI (CI step): boots its own preview server + Chromium and fails on any vegetation pixel
// ------------------------------------------------------------------------------------------------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const ROOT = resolve(import.meta.dirname, '..');
  const SHOTS = join(ROOT, 'shots');
  mkdirSync(SHOTS, { recursive: true });
  const W = Number(process.env.CORRIDOR_W || 1280);
  const H = Number(process.env.CORRIDOR_H || 720);
  const QUALITY = process.env.CORRIDOR_QUALITY || 'medium';
  let server = null;
  let BASE = process.env.CORRIDOR_URL;
  if (!BASE) {
    const port = 4175;
    BASE = `http://127.0.0.1:${port}/`;
    server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
      cwd: ROOT, stdio: 'ignore',
    });
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch(BASE)).ok; } catch { /* waiting */ }
      if (!up) await new Promise((r) => setTimeout(r, 500));
    }
    if (!up) { console.error('preview server did not start'); server.kill(); process.exit(1); }
  }
  const browser = await launchBrowser(['--hide-scrollbars']);
  let exitCode = 0;
  const report = {
    project: 'NIVORUN', version: '3.1', base: BASE, quality: QUALITY, view: [W, H], maskInsetM: MASK_INSET,
    corridorRule: 'tree/rock/bush centre >= roadHalfWidth (4.6 m) + shoulderBuffer + objectRadius',
    stations: [], consoleErrors: [], consoleWarnings: [], ok: false,
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') report.consoleErrors.push(m.text());
      else if (m.type() === 'warning') report.consoleWarnings.push(m.text());
    });
    page.on('pageerror', (e) => report.consoleErrors.push(String(e)));
    await page.goto(BASE + `?quality=${QUALITY}&adaptive=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => window.__nivorun && window.__nivorun.state === 'menu', null, { timeout: 180000 });
    await page.evaluate(() => {
      const e = window.__nivorun;
      e.onWeatherSelect('overcast', 'menu');
      e.sky.snap('overcast');
      e.onStartMode('free');
    });
    await page.waitForFunction(() => window.__nivorun.state === 'playing', null, { timeout: 180000 });
    await page.evaluate(() => {
      const s = window.__nivorun.session;
      for (let i = 0; i < 220 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    });
    const only = (process.env.CORRIDOR_STATIONS || '').split(',').map((v) => v.trim()).filter(Boolean).map(Number).filter((v) => Number.isFinite(v) && v >= 0);
    let stations = only.length ? CORRIDOR_STATIONS.filter((st) => only.some((v) => Math.abs(v - st.s) <= 8)) : CORRIDOR_STATIONS;
    // Debug helper: CORRIDOR_TOP_S=<s> runs just the driver stations (if any selected) plus one overhead station.
    const topS = process.env.CORRIDOR_TOP_S ? Number(process.env.CORRIDOR_TOP_S) : null;
    if (topS !== null && Number.isFinite(topS)) {
      const drivers = process.env.CORRIDOR_STATIONS ? stations.filter((st) => st.mode === 'driver') : [];
      stations = [...drivers, { s: topS, name: `top-${String(topS).padStart(4, '0')}`, mode: 'overhead' }];
    }
    const results = await runCorridorAudit(page, { shotsDir: SHOTS, stations });
    report.stations = results;
    const bad = results.filter((r) => r.veg > 0);
    const blind = results.filter((r) => r.inside < 500);
    report.ok = bad.length === 0 && blind.length === 0 && report.consoleErrors.length === 0;
    console.log('\nroad corridor audit');
    console.log('station                              view       road px   green   brown    rock   result');
    for (const r of results) {
      console.log(`${r.name.padEnd(36)} ${r.mode.padEnd(9)} ${String(r.inside).padStart(8)} ${String(r.green).padStart(7)} ${String(r.brown).padStart(7)} ${String(r.rock).padStart(7)}   ${r.veg === 0 ? 'PASS' : 'FAIL'}`);
    }
    console.log(`\n${results.length} stations, ${results.reduce((a, r) => a + r.inside, 0)} carriageway pixels checked, ${results.reduce((a, r) => a + r.veg, 0)} vegetation/rock pixels (${results.reduce((a, r) => a + r.rock, 0)} rock), ${report.consoleErrors.length} console errors, ${report.consoleWarnings.length} warnings`);
    if (blind.length) console.error('corridor mask too small at:', blind.map((r) => r.name).join(', '));
    if (bad.length) console.error('vegetation or rock pixels on the carriageway at:', bad.map((r) => `${r.name} (${JSON.stringify(r.sample)})`).join(' | '));
    if (report.consoleErrors.length) console.error('console errors:', report.consoleErrors.slice(0, 3).join(' | '));
    exitCode = report.ok ? 0 : 1;
  } catch (err) {
    console.error('CORRIDOR AUDIT FAILED:', err && err.stack ? err.stack : String(err));
    exitCode = 1;
  } finally {
    writeFileSync(join(SHOTS, 'corridor-report.json'), JSON.stringify(report, null, 2));
    await browser.close();
    if (server) server.kill();
  }
  console.log(`corridor audit ${report.ok ? 'PASSED' : 'FAILED'}`);
  process.exit(exitCode);
}
