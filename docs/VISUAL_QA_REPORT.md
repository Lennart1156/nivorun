# NIVORUN 3.1 — Visual QA Report

Report date: 2026-12-29. Build under test: production bundle `dist/assets/index-CncG4X0R.js`
(Vite production build, `npm run build`). Previous report (3.0) is archived at the end of this file.

## 1. Scope and environment

| Item | Value |
| --- | --- |
| Views captured | 20 required 1080p views (`shots/01` … `shots/20-vehicle-*`) + 3 mobile views (`shots/mobile-*`) |
| Corridor audit | 29 stations on Kaldvik Pass (`shots/corridor-01` … `shots/corridor-29`, 1280 × 720, `?quality=medium&adaptive=0`) + 1 negative-control screenshot |
| Desktop viewport | 1920 × 1080, device pixel ratio 1, `?quality=high&adaptive=0` |
| Mobile viewport | 390 × 844, DPR 2, touch, `?quality=medium&adaptive=0` |
| Browser | Chromium (Playwright) with SwiftShader software GL |
| Renderer string | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)` |
| Machine | CPU-only VM, no hardware GPU (all frame times are software-rasteriser numbers, not GPU benchmarks) |
| Capture tools | `e2e/visual.mjs` (20 views + mobile + corridor audit), `e2e/corridor.mjs` (corridor audit alone), `e2e/smoke.mjs` (39 browser checks) |

**Method notes**

- `shots/` is git-ignored. CI uploads it as the artifact `nivorun-e2e-screenshots` (14 days);
  `shots/corridor-report.json` holds the machine-readable corridor audit, `shots/visual-metrics.json`
  the render statistics.
- Before/after images for this cycle: `shots/v3.0-before/` holds the 3.0 screenshots (same view
  names) and the new `shots/0*`/`1*`/`20-*` files hold 3.1. `shots/corridor-negative-control-bad-corridor.png`
  is the deliberate broken-corridor control (see §2.4).
- The 1080p capture is slow on software GL (1–2.5 min per view). Views 01–05 were captured by
  `node e2e/visual.mjs`; views 06–20 and the three mobile views were captured in a staged resume
  pass on the same build after a Cloud runner restart (temporary local helper, not committed).
  All 20 desktop and 3 mobile views come from the same production bundle `index-CncG4X0R.js`;
  `shots/visual-metrics.json` records the staged capture in its `base` field.
- No external or copyrighted assets were added (no RAVE34, no downloaded models, textures, fonts or
  audio). Everything new is procedural code in this repository; `public/ASSET_LICENSES.md` was
  updated.
- No hardware GPU is available here, so no 60 FPS claim is made; see §7.

## 2. Road corridor — no vegetation on the carriageway

### 2.1 Rule (single source of truth)

`src/config/environment.ts` defines `ROAD_CORRIDOR` and

```
clearance(centre) >= roadHalfWidth + shoulderBuffer + objectRadius
```

- `roadHalfWidth = 4.6 m` (imported from `RoadPath.ts`, the same value the road mesh and physics use).
- `shoulderBuffer = 2.2 m` — ploughed snowbank, marker poles (0.55 m outside the edge), guardrail
  (0.86 m outside the edge) and a safety margin. Trees therefore keep their whole canopy at least
  2.2 m outside the asphalt; low bushes use `bushShoulderBuffer = 1.5 m` (still clear of poles and rail).
- `objectRadius` is computed **per instance** from the real geometry bound and instance scale:
  pines `(pineCanopyBase · bough + pineStemOffset) · scale · xzScale` with three species
  (`classic` bough 1.0, `slim` 0.84, `bushy` 1.1; heights 11.4 / 12.1 / 10.4 m; different tier counts
  and snow loads), rocks `1.36 · max(sx, sz)`, bushes `0.85 · scale`.
- The lateral offset is drawn starting **at** that per-tree clearance (`need`), so the config is
  authoritative: widening or narrowing the corridor moves the forest edge.
- The authoritative distance check is `distanceToRoadCentre(path, x, z)` in `src/game/Vegetation.ts`:
  the exact horizontal distance from the object centre to the **whole road centreline polyline**
  (global segment projection `nearestIndex(x, z, -1)` plus exact projection on the neighbouring
  segments). A local hint window was tested first and rejected: at a hairpin it missed the other
  branch by up to 2.97 m. Curves, crests, bridge approaches and nearby road sections are therefore
  all covered.
- The same generator is used for every chunk (streamed or pre-built), for near and far LOD instancing
  (the LOD `InstancedMesh` pair is built from the same accepted placement list) and for endless-road
  chunks (seeded per chunk). Trees, rocks and bushes are rejected before any mesh or collider is
  created — nothing is hidden at render time.
- Density: target 150 trees per 160 m chunk (three variants, per-instance tint), 10–16 rocks,
  30 low bushes with snow caps; trees get slightly smaller near the forest edge (`×0.86` below 16 m
  lateral); clearings, cabins, the start/finish area, the ravine and steep rock faces are respected.

### 2.2 Unit tests (`tests/corridor.test.ts`, 6 tests, all green)

- Geometry bounds of the pine near/far meshes and of the bush twig reach match the corridor
  constants; rock placements use the `rockBodyBase` bound (1.36 · max(sx, sz)), which is above the
  rock mesh's worst-case horizontal reach.
- Every generated tree, rock and bush in **all** Kaldvik chunks is outside the corridor (exact
  centreline distance vs per-instance clearance), with a minimum-count sanity check per chunk.
- Rejection stress test: samples placed at the old 9.5 m offset on curves, crests and the bridge
  approach are all rejected.
- Endless road: seeds 20261228, 7, 99 and 4711 — every object outside the corridor.
- Rocks and bushes obey their own (slightly different) corridor constants.
- A wider configurable corridor (`shoulderBuffer` 4 m) yields proportionally larger clearances.

`tests/render.test.ts` (7 tests) additionally locks the corridor margins (buffer > guardrail line,
bush buffer, scale/target ranges).

### 2.3 Browser corridor audit (`npm run test:corridor` → `e2e/corridor.mjs`)

Run on the final production build in overcast daylight (so foliage reads green, not night-blue),
with the car and HUD hidden and the simulation paused for a stable camera:

- **9 driver stations** (`driver`, 2.6 m above the road at 70, 225, 465, 640, 830, 950, 1150, 1520,
  1680 m): opening straight, left bend, tight right bend, mid-stage curves, crest-left bend, bridge
  approach, after bridge, final hairpin approach, final straight. In one synchronous browser step
  the audit renders (a) a chroma-key pass where only the road meshes are swapped to pure magenta
  (all terrain, trees, banks and sky still depth-test normally) and (b) the real game frame through
  the engine's post-processing pipeline, then compares both buffers pixel for pixel. A pixel is
  audited only if it and its four neighbours are pure magenta in the key pass (no anti-aliased edge
  bleed); it fails if the game frame there is conifer green or bark brown.
- **20 overhead stations** (`overhead`, nadir camera 90 m above the road, stations at 46, 134, 222,
  …, 1718 m, spacing 88 m, ribbon window ±47 m → the road from 0 m to about 1765 m of the 1803 m
  stage is covered from above; the remaining ~38 m behind the flying finish are covered only by the
  last driver station). The projected carriageway ribbon (±4.35 m from the centreline, at the
  real road height) is scan-filled in screen space, and a **vegetation-and-rock-only pass** draws
  every tree (near and far LOD) and bush instance in flat green and every rock instance in flat
  blue on black. Any foliage or rock pixel inside the ribbon fails. Gantries, signs, snow poles
  and snow do not exist in that pass, so they cannot be misread as an obstruction, and a tree or
  rock standing, leaning or overhanging above the road is caught even though it would hide the
  asphalt behind it. Rocks were added to this pass in the follow-up commit after review.

**Result on the final build** (log `corridor audit PASSED`, exit 0):

| Group | Stations | Carriageway pixels checked | Foliage pixels (green) | Bark pixels (brown) | Rock pixels (blue) | Console errors / warnings |
| --- | --- | --- | --- | --- | --- | --- |
| Driver stations | 9 | 1,717,145 | 0 | 0 | not drawn in this pass | 0 / 0 |
| Overhead sweep | 20 | 840,210 (41,391–42,347 per station) | 0 | — | 0 | 0 / 0 |
| **Total** | **29** | **2,557,355** | **0** | **0** | **0** | **0 / 0** |

Driver stations in detail:

| Station (s in m) | Road px | Green | Brown |
| --- | --- | --- | --- |
| 01 opening straight (70) | 200,313 | 0 | 0 |
| 02 approach left bend (225) | 197,935 | 0 | 0 |
| 03 approach tight right (465) | 168,489 | 0 | 0 |
| 04 mid-stage curves (640) | 202,601 | 0 | 0 |
| 05 crest-left bend (830) | 171,090 | 0 | 0 |
| 06 bridge approach (950) | 197,674 | 0 | 0 |
| 07 after-bridge bend (1150) | 189,268 | 0 | 0 |
| 08 approach final hairpin (1520) | 196,921 | 0 | 0 |
| 09 final straight (1680) | 192,854 | 0 | 0 |

Screenshots: `shots/corridor-01-opening-straight.png` … `shots/corridor-09-final-straight.png`
(eye level) and `shots/corridor-10-top-0046.png` … `shots/corridor-29-top-1718.png` (overhead).
They show the three pine variants (classic, slim, bushy), snow-capped roadside bushes well outside
the snowbank and guardrail, one continuous snow/ice/asphalt ribbon free of trunks, boughs and
debris, and pink split gantries crossing above the road cleanly.

### 2.4 The audit is proven to fail

Unit tests and a pixel audit only mean something if they can fail. Two controls were run locally:

1. `shoulderBuffer` and `bushShoulderBuffer` temporarily set to `−4.0 m` (forest edge pushed onto
   the road), rebuild, overhead station at s = 222: the audit reported **1,121 foliage pixels and
   331 rock pixels on the carriageway (1,452 obstruction pixels, 3.47 % of 41,785 road pixels)**,
   exit code 1, and the screenshot `shots/corridor-negative-control-bad-corridor.png` shows trees
   and a rock standing in the lane. The tree count equals the pre-rock run (the rock adds its own
   blue pixels), so the pass is independent of lighting and catches rocks as well as foliage.
2. `tests/corridor.test.ts` and the corridor margin test in `tests/render.test.ts` fail with the
   same temporary change (3 failures), and pass again (52/52) after restoring the config.

The config and the production build were restored and rebuilt afterwards (same bundle hash
`index-CncG4X0R.js`); the passing 29-station audit above is from that restored final build.

### 2.5 CI integration

`.github/workflows/deploy.yml` runs `npm run test:corridor` after the browser smoke test and before
the Pages upload. Any foliage, bark or rock pixel, an empty mask or any console error fails the job,
so the deployment is blocked. The corridor screenshots and `shots/corridor-report.json` are uploaded in the
`nivorun-e2e-screenshots` artifact. Final-state CI run: see §6.

## 3. Visual upgrade in 3.1 — what changed

### Vehicles, glass and cockpit

- **Physical PBR glass** (`GLASS_PBR` in `src/vehicles/CarMaterials.ts`): `MeshPhysicalMaterial` with
  opacity 0.28, roughness 0.035, clearcoat 1.0, clearcoat roughness 0.03, envMapIntensity 1.35,
  IOR 1.52, reflectivity 0.62, specular intensity 1.0 — environment reflection, Fresnel and low
  roughness instead of a flat blue overlay. The live mirror render targets (192 × 96 side, 320 × 80
  centre) still feed the glass.
- **Mirror housings** modelled in `CarModel.ts`: rounded cap, black lower shell, amber LED strip and
  separate mirror glass, replacing the boxy block.
- **Cockpit backlighting**: climate knobs, centre stack, armrest window switch and four
  steering-wheel spoke buttons glow warm amber (`backlight` material, emissive `0xff9448`), dimmed
  and brightened with the headlight/ignition state.
- **Paint finishes**: metallic, gloss, **pearl** and matte for all three cars. Pearl adds a cool
  base tint plus physical thin-film iridescence (0.42, IOR 1.9, thickness 220–560 nm, envMapIntensity
  1.5); metallic is clearly more metallic than gloss; matte has low clearcoat and high roughness. A
  procedural scratch roughness map (5 levels, `SCRATCH_BASE = 0.86`) adds fine wear under clearcoat.
  `FINISH_LABELS.pearl = 'Pearl'` is available in the garage for every car.
- **Headlights**: `HeadlightState.ts` centralises the beam table (low/high/off plus fog lamps that
  widen and shorten the beam, lens emissive, tail idle / brake / reverse levels). The additive beam
  cones use a rebuilt shader: radial `smoothstep` edge fade, falloff along the beam and noise terms
  for rays and snow flakes, all scaled by the beam table's `conePower` and the atmosphere/fog
  factor, so the cone no longer has a hard straight edge on the snow.
- **Wheels, suspension, brake/reverse lamps and the tachometer** remain driven by the physics as in
  3.0 (smoke checks still cover the L cycle, fog lamps, wipers and live mirrors).

### Sky, light and surfaces

- **Aurora** (`Sky.ts`): two soft curtains with warped fbm edges, vertical ray structure and height
  masks that fade to zero at both ends (no cut-off edge), dimmer and greener→teal→violet.
- **Moon**: disc plus halo opposite the night sun, added to the night sky.
- **Mountains**: darker blue-black rock colour with a rim-light glow at the silhouette
  (`smoothstep(0.78, 1)`) in both Kaldvik and the drift arena.
- **Asphalt**: procedural sealed seams, branched cracks and pale aggregate flecks added to the
  asphalt texture (`addAsphaltCracks`).
- **Tyre tracks**: per-surface colours and strengths strengthened (packed snow 0.8, loose 0.9, deep
  1.0, ice 0.6, gravel 0.65, dry asphalt 0.44, wet asphalt 0.34), snow track alpha raised.
- **Snow spray**: emission 46 → 64 particles, max pools 5 → 7, higher alpha and faster growth;
  emitted only from real wheel contact patches (existing physics-coupled system).
- **Shadows**: soft PCF filtering (`THREE.PCFShadowMap`, the r188 replacement for the removed
  `PCFSoftShadowMap`).
- **Adaptive quality**: second stage — when average FPS stays below 34 at the minimum render scale,
  effect density (snowfall and spray particles) drops to 60 % with a toast
  `ADAPTIVE QUALITY · REDUCED SNOW AND SPRAY`. The render scale climbs back in +0.05 steps after
  three 1.1 s intervals above 57 FPS; the particles return above 52 FPS once the scale is back at
  100 %, and a graphics change also restores them.
- **Diagnostics**: `debugState()` / Telemetry now expose draw calls, triangles and the adaptive
  effects flag.

### Environment and vegetation

- Three procedural pine species with different heights, bough factors, tier counts and snow loads;
  near and far LOD geometry per species; 30 snow-capped dead bushes per chunk with twig fans and
  snow caps; rocks generated by the corridor-aware generator (large near rocks keep colliders).

## 4. View-by-view observations (final 3.1 build)

| # | View | What the final 3.1 capture shows |
| --- | --- | --- |
| 01 | Main menu | Default Kaldvik After Dark: three pine species on the snow banks around the parked Vargen R-7, soft aurora curtains, snowfall, amber side markers; panels readable. |
| 02 | Garage | Car preview on the overcast backdrop with the new pines; garage cards, finish selector (Metallic / Gloss / Pearl / Matte) and spec table fit 1080p without scrolling. |
| 03 | Exterior front three-quarter (Polar Clear) | Vargen R-7 in Fjord Blue metallic: clearcoat and environment reflections on the wings and bonnet, sculpted mirror housings with amber LED strip, headlights and fog lamps, three pine species behind the snow banks. Road corridor clear. |
| 04 | Exterior rear three-quarter | Rear wing, tail lamps, diffuser, twin exhausts, plates. Sun glint on the roof is still strong and clipped to white (unchanged limitation). Pines and gate clean. |
| 05 | Full car, side | Continuous body side with door seams, handles, side skirt and mud flaps; mirror housing; varied pines in the background, none inside the corridor. |
| 06 | Wheel close-up | Winter tyre with sidewall lettering and gold caliper; new mirror housing (painted cap, dark lower shell, amber strip); smooth paint reflections; pines set back behind the bank. |
| 07 | Cockpit (overcast) | Even interior light, no sun glare; amber backlit steering-wheel buttons; live centre and side mirrors; three pine species visible outside through the glass; carriageway ahead clear. |
| 08 | Cockpit at night (After Dark) | Physical glass reflects the sky environment (stars and aurora in the side glass), soft aurora across the windscreen, stars, snowfall, amber wheel buttons and lit cluster. Cabin dark but readable. |
| 09 | Dashboard illumination | Tilted view of the analogue cluster (gear 3, needles, warning lamps), amber wheel buttons and mirror LED; soft aurora band; the low-poly interior frame is visible at the window edge. |
| 10 | Headlights on snowy road (chase) | Soft light pool on the snow ahead of the car, bright tail lamps, snow banks, poles and guardrail, three pine species outside the corridor, aurora above the ridge. |
| 11 | Dense forest at night (orbit) | Additive beam cone reads as a soft volume with faded edges; three pine variants with different heights and snow loads; gate, bank and forest edge clean. Aurora curtains have soft sheared edges and vertical rays. |
| 12 | Heavy snowfall (Whiteout) | Dense snowfall, hazy mountains, packed snow with light tracks, pine variants, guardrail right. Corridor clear. |
| 13 | Dense fog | Strong depth fade: pines and mountains dissolve into fog, surface and corridor read clearly. |
| 14 | Polar night (cockpit) | Aurora curtains across windscreen and side glass, moon not in frame, stars, amber backlights, cluster; snow overlay; pines silhouette beyond the bank. |
| 15 | Snow tyre tracks | Twin darker tracks curve away behind the car on packed snow, visible at the rear; light spray dust near the rear wheel; trees and guardrail outside the carriageway. |
| 16 | Tyre spray during a drift | Drift arena, 45 km/h, gear 3, slip angle 17°, drift score HUD. Spray puffs around the rear wheels are larger and denser than in 3.0 (compare `shots/v3.0-before/16-tire-spray-drift.png`), still subtle at the overcast exposure. |
| 17 | Ice surface close-up (bumper) | Wind-polished blue-grey ice with specular sheen, snow banks, marker poles, pines set well back on both sides. |
| 18 | Snow road close-up (bumper) | Packed snow with glossy sheen, Kaldvik Pass gate, guardrail and snow bank; corridor clear to the horizon. |
| 19 | Side mirror view | New mirror housing close-up (painted cap, amber strip) and live mirror glass showing the road, guardrail, snow banks and pines behind; trees out of the corridor. |
| 20 | Garage: all three vehicles | Fjelldal 240 RS (red), Nordkapp S (white), Vargen R-7 (blue) in the garage with the full UI; all three have the sculpted mirror housings and amber strips. See the limitation below for the Fjelldal rear panel. |
| M1–M3 | Mobile (390 × 844): menu, garage, night cockpit | No horizontal scroll; machine list, spec table and caption fit; touch bar visible. Cockpit shows headliner, windscreen, cluster, wheel with amber buttons and HUD. The mobile night cockpit has the same pale-sky blend as 3.0 (the weather preview is not snapped in the mobile block), with the new three-species forest behind the banks. |

**One pre-existing defect noted, not changed this cycle:** in view 20 the red Fjelldal 240 RS shows
a raised rear panel above the boot / behind the roof that leaves the rear shelf visible. The 3.0
capture (`shots/v3.0-before/20-vehicle-fjelldal-240.png`) is identical in that area, and the body
geometry (`src/vehicles/CarBodyKit.ts`, Fjelldal section of `CarStyleExterior.ts`) is unchanged from
3.0, so this is not a 3.1 regression. It is listed in §8.

## 5. Defects found during 3.1 QA and fixed

1. **`THREE.MeshPhysicalMaterial: iridescenceThicknessRange has been replaced`** warning on every
   car build → switched to `iridescenceThicknessMinimum` / `iridescenceThicknessMaximum`.
2. **`THREE.WebGLShadowMap: PCFSoftShadowMap has been removed`** warning (Three r188) → use
   `PCFShadowMap`, which carries the soft PCF filter in r188.
3. **`BufferGeometry.toNonIndexed(): already non-indexed`** warnings from the new bush geometry
   (icosahedron snow caps) → only convert indexed geometry; warning count back to 0.
4. **Corridor config was not fully authoritative**: the tree generator had a hard-coded 4.2 m
   lateral floor (rocks 2.6 m), so narrowing `shoulderBuffer` below ~4 m had no effect. The lateral
   offset now starts at the per-instance corridor clearance; verified by the negative control.
5. **Corridor audit false positives**: off-road trees that overlap the road ribbon on screen at
   bends and crests were counted at first, and a later "visible road only" mask hid trees standing
   *on* the road. Fixed with two views: driver stations compare the chroma-key road mask with the
   game frame from the same camera/LOD/buffer in one synchronous pass (only strict magenta pixels
   whose four neighbours are magenta too), and the overhead sweep intersects a vegetation-only
   pass with the geometric ribbon polygon. Overhead gantries no longer appear as "brown".
6. **Stale tree LOD in the audit key pass** (previous station's near/far set) → the audit calls
   `roadWorld.update(camera)` after placing its camera.
7. **Blocky mirror housings** (reported in 3.0) → rebuilt as sculpted housings with a separate
   mirror glass and amber strip; glass and greenhouse reflections improved by the physical glass
   recipe and scratch map. The Fjelldal coupe's raised rear panel (pre-existing, see §4 and §8)
   was not changed this cycle.

## 6. Quality checks on the final build

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | pass, 0 errors |
| ESLint | `npm run lint` | pass, 0 errors / 0 warnings |
| Unit tests | `npm test` | **52 / 52 pass** in 7 files (corridor 6, render 7, cockpit 5, physics 8, physics-extra 15, path 3, road 8) |
