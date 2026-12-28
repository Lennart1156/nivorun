# NIVORUN — Winter Rally Simulator

A realistic 3D winter rally game that runs entirely in the browser. Built with TypeScript,
Three.js (WebGL2), Rapier 3D physics and synthesized Web Audio. Drive three original machines
over the frozen **Kaldvik Pass** across six weather conditions and seven surface types.

**Play now:** https://lennart1156.github.io/nivorun/

![NIVORUN](public/favicon.svg)

## Features

### Game modes
| Mode | Description |
| --- | --- |
| **Kaldvik Sprint** | One timed 1.80 km stage up the pass: packed snow, loose snow, ice, wet and dry asphalt, a frozen gravel bridge and six split checkpoints before the flying finish. |
| **Endless Rally** | A procedurally streamed road that never ends. Points bank automatically over distance; chase your longest run. |
| **Drift Challenge** | 90 seconds on the frozen lake pad. Hold slides to build a combo multiplier and bank it before the link timer expires. Floodlights, bonfires, ice banks. |
| **Free Drive** | The full pass with no clock. Change weather on the fly from the pause menu. |

### The pass — Kaldvik Pass, Nordland
- Winding mountain road generated from a hand-tuned spline with elevation, banking, hairpins, a
  bridge deck and a dedicated drift arena on the frozen lake.
- Scenery: snow-laden pines, rocks, snow poles, guardrails, warning and chevron signs, start and
  finish gantries, split marker arches, timber cabins, floodlight towers, distant mountain ranges,
  aurora and star field at night, falling snow.
- **Seven surfaces**, each with its own friction, rolling resistance, Pacejka-style tyre curve,
  spray/dust, particle and skid-audio character: dry asphalt, wet asphalt, packed snow, loose
  snow, deep snow, ice, gravel.
- **Six weather systems** that change light, fog, snowfall, exposure and global grip live:
  Polar Clear, Overcast, Snowfall, Whiteout, Freezing Fog and **Polar Night** (stars, aurora ribbons
  and headlights cutting through the dark).

### Vehicles (all original, fictional designs)
| Car | Layout | Engine | Power / Torque | Weight | Gearbox |
| --- | --- | --- | --- | --- | --- |
| **Vargen R-7** (2026) | AWD rally sedan, 42:58 torque split | 2.5 L turbo inline-5 | 365 hp / 470 Nm | 1385 kg | 6-speed, auto or manual |
| **Fjelldal 240 RS** (1984) | RWD retro coupe | 2.8 L naturally aspirated inline-6 | 248 hp / 340 Nm | 1235 kg | 5-speed, auto or manual |
| **Nordkapp S** (2025) | FWD hot hatch, 62 % front bias | 2.0 L turbo inline-4 | 302 hp / 425 Nm | 1310 kg | 6-speed, auto or manual |

Every car has its own procedural 3D model: smooth lofted body shell with real wheel-arch cut-outs
and flared arches, clearcoat flake paint, tinted reflective glass, housings, grilles, splitter,
lamps, mirrors, plates, exhausts and wing; detailed wheels with tyres, tread bump, sidewall
lettering, five rim styles, centre caps, lug nuts, brake discs and calipers; and a full interior
with dashboard, live instrument display, steering wheel, seats, roll cage and rear-view mirror.
All three cars remain original fictional designs.

### Garage
- Live 3D inspection of each car with orbiting camera, studio lighting and stats (power, grip,
  drift, stability).
- Paint colour, finish (gloss / metallic / matte), wheel style and wheel colour for every car.
  Selections are saved locally and appear in-game immediately.

### Driving model
- **Chassis:** Rapier 3D rigid body with a low centre of gravity, four-wheel ray-cast suspension
  (springs, digressive dampers softer in compression and firmer in rebound, anti-roll bars, bump
  stops, longitudinal/lateral load transfer).
- **Tyres:** Pacejka-style magic-formula combined-slip model per wheel with slip-angle relaxation,
  surface-dependent friction, tire load sensitivity (grip falls slightly as load rises), wheel
  contact / airtime handling, AWD/RWD/FWD drivetrain with a virtual limited-slip differential on
  the driven axle(s).
- **Engine & transmission:** torque curves with turbo boost, spool and lag, engine braking,
  rev limiter, auto gearbox with shift logic or manual shifting.
- **Assists:** traction control (TCS) with slide blending, handbrake that locks the rear wheels
  for handbrake turns, progressive steering lock, off-road deep-snow drag and guardrail
  collision response.
- **Reset (R):** places the car back on the road centreline, facing forward, with zero speed.
- All handling parameters live in `src/config/` (`physics.ts`, `vehicles.ts`, `weather.ts`) and
  are separate from the simulation code in `src/physics/`.

### Cameras
Five cameras, cycled with **C** (or the HUD chip / gamepad Y): Chase, Cockpit, Hood, Bumper and
Orbit (garage / menu showcase). Each has speed-sensitive FOV, pull-back, shake and collision-aware
framing.

### Audio (Web Audio API, 100 % synthesized)
Engine note following RPM and throttle load with per-car tone and cylinder count, turbo whistle
and blow-off, exhaust pops on overrun, tyre skid / snow crunch by surface, wind, impacts, UI
clicks and a low synthesized ambience layer. Audio unlocks on the first user gesture; volume sliders
for master, engine, tyres, wind, ambience and effects.

### UI / UX
- Racing-style HUD: speedometer, gear, RPM bar with shift lights, surface chip, weather chip,
  camera chip, stage timer, split ticks, live drift score & multiplier, distance, best record,
  off-road warning, touch controls.
- Screens: main menu with live 3D Kaldvik Pass backdrop, mode select, garage, settings,
  statistics, credits, pause overlay, results overlay.
- **Settings:** five tabs. *Graphics:* Low / Medium / High / Ultra / Custom presets, shadows and
  shadow resolution, anti-aliasing, bloom, motion blur, colour grading, adaptive quality,
  show-FPS diagnostics, render scale, resolution cap, effects density, view distance, texture
  quality. *Camera:* distance, height, field of view, shake. *Audio:* master, engine, tyres,
  wind, ambience, effects volumes and mute. *Controls:* keyboard rebinding for ten actions,
  gearbox (auto / manual), steering sensitivity, stick deadzone, touch controls
  (auto / on / off), gamepad vibration. *Game:* default weather and driver name. All saved to
  `localStorage`.
- **Statistics:** sprint best time & splits, endless best distance, drift best score, runs,
  distance driven, resets, with a reset button. Saved to `localStorage`.
- **Credits** screen listing technology and asset provenance.

### Controls
| Action | Keyboard (default) | Gamepad | Touch |
| --- | --- | --- | --- |
| Throttle | W or ↑ | RT | GAS |
| Brake / reverse | S or ↓ | LT | BRAKE |
| Steer | A / D or ← / → | Left stick | LEFT / RIGHT |
| Handbrake | Space | A (button 0) | HANDBRAKE |
| Shift up / down (manual) | Shift / Ctrl (or E / Q) | RB / LB | auto only |
| Camera cycle | C | Y | CAM |
| Reset to road | R | X | RESET |
| Pause | Esc | Start | pause button |

Keys can be rebound in Settings → Controls. URL parameters `?quality=low|medium|high|ultra` and
`?adaptive=0` override the saved preset for low-power devices or QA.

### Graphics & performance
- WebGL2 renderer with PMREM environment lighting, PCF soft shadows, ACES filmic tone mapping,
  bloom post-processing, instanced pines/rocks/poles, distance LODs, chunked streaming road
  segments, feather particles and tyre tracks.
- **Adaptive quality** drops render scale, shadows and particle density automatically when frame
  time rises; can be disabled.
- **Diagnostics overlay** (`F3`): FPS, frame time, draw calls, triangles, geometries, textures,
  active quality, render scale and streamed chunk count.
- 100 % procedural assets — no external models, textures, sounds or fonts to download.

> **Browser note:** NIVORUN uses WebGL2. There is no WebGPU renderer; WebGL2 was chosen for
> wide browser support. A WebGL2-capable browser (current Chrome, Edge, Firefox, Safari) is
> required. Dedicated GPU recommended; integrated GPUs may need the Medium or Low preset.

## Tech stack
- **Language:** TypeScript 6 (strict), ES modules, Vite 7.
- **Rendering:** Three.js 0.188 (WebGL2).
- **Physics:** Rapier 3D (`@dimforge/rapier3d-compat` 0.21, WASM), fixed 60 Hz simulation
  (`PHYSICS.fixedDt = 1/60`) with an accumulator, decoupled from render frame rate.
- **Audio:** Web Audio API synthesis.
- **Tests:** Vitest (unit) + a Playwright-driven browser smoke test (`e2e/smoke.mjs`).
- **Lint:** ESLint 9 + typescript-eslint.
- **Deployment:** GitHub Actions → GitHub Pages (`.github/workflows/deploy.yml`).

## Getting started

```bash
# Node.js 22 recommended (CI uses Node 22 and installs with `npm ci` from the committed lockfile)
npm ci
npm run dev        # http://localhost:3004
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on port 3004 |
| `npm run build` | Typecheck (`tsc --noEmit`) + production build into `dist/` |
| `npm run preview` | Serve the production build on port 4173 |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | ESLint over `src` and `tests` |
| `npm test` | Vitest unit tests (physics + road path) |
| `npm run test:e2e` | Browser smoke test (needs Playwright + Chromium; starts its own preview server) |

### Unit tests (`tests/` — 34 tests in 4 files)
- `physics.test.ts` (8 tests) — real Rapier + `VehiclePhysics` simulations: settling on the
  suspension at rest; acceleration, gear shifts and braking to a stop; left/right steering yaw
  response; rotation under handbrake + steering; surface grip ordering (asphalt > packed snow >
  ice); all three vehicles accelerating without instability (AWD, RWD, FWD); manual gearbox
  shifts; numerical stability on bumpy and tilted ground.
- `physics-extra.test.ts` (15 tests) — tire helpers (magic formula, load sensitivity, slip-angle
  relaxation); braking all three cars from speed; reverse; handbrake locking and rotation; auto
  gearbox upshift RPM drops; suspension bump compression and rebound; flight and landing wheel
  contact; measured 72–0 km/h braking distance on six surfaces (deep-snow plough drag behaves
  differently from loose snow); AWD / RWD / FWD torque split and wheelspin; icy drift and recovery;
  `resetTo`; wall collision with no tunnelling; 60 s chaotic run with determinism check.
- `path.test.ts` (3 tests) — Kaldvik Pass geometry without self-intersection, endless road
  extension, and point projection / frame interpolation.
- `road.test.ts` (8 tests) — Kaldvik surface coverage and bridge feature; smooth heading, grade
  and curvature; orthonormal frames; road projection; terrain vertex colours; endless road
  variety/smoothness; completeness of all six weather presets including Polar Night; surface
  parameter sanity.

### Browser smoke test (`e2e/smoke.mjs` — 32 checks)
Drives the **production build** in headless Chromium and checks 32 behaviours end-to-end: live
menu preview, WebGL2 initialisation and relative asset URLs, garage switching all three cars and
customising paint / finish / wheel style / wheel colour, all six weather buttons incl. Polar
Night, full sprint with splits and results, pause menu with live weather switch, R reset, DNF
end-run, endless road streaming, drift scoring and timer results, free drive with running timer,
all five camera modes, keyboard input, browser resizing, gamepad (stubbed
`navigator.getGamepads`), audio unlock, settings & key rebinding persistence, statistics reset,
diagnostics hook on `window.__nivorun`, mobile 390 px layout + touch controls, and zero console
errors, console warnings, page errors, failed requests or HTTP errors.

```bash
npm run build && npm run test:e2e
# Optional: E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/smoke.mjs
#           CHROME_PATH=/path/to/chrome node e2e/smoke.mjs
```
The smoke test finds Playwright's Chromium automatically (or `CHROME_PATH`). It sets its own
preview server on port 4173 and writes screenshots of each stage to `shots/` (git-ignored).

### Visual QA capture (`e2e/visual.mjs`)
Runs the production build at `high` quality, captures the twelve inspection views (menu, garage,
full exterior, front / rear three-quarter, wheels, cockpit, Kaldvik clear, snowfall, night,
drift spray, road close-up) plus heavy snow, fog, overcast and all three garage cars, and writes
frame-time / draw-call / triangle / memory measurements to `shots/visual-metrics.json`.

```bash
npm run build && node e2e/visual.mjs        # VISUAL_QUALITY=high|ultra
```

## Project structure
```
src/
  main.ts                 entry point, boots Engine
  core/                   Engine (game loop, renderer, state machine), Settings, Input, math
  config/                 physics.ts (surfaces, tyres, assists), vehicles.ts (3 cars), weather.ts
  physics/                rapier.ts, Ground.ts, VehiclePhysics.ts, TireMath.ts, VehicleTypes.ts
  game/                   RoadPath, Textures, Props, RoadWorld, Sky, Effects, DriftArena, GameSession
  vehicles/               CarModel, CarBodyKit, CarMaterials, CarStyleExterior, CarVisualParts
  cameras/CameraRig.ts    chase / cockpit / hood / bumper / orbit cameras
  audio/AudioEngine.ts    synthesized engine, tyres, wind, impacts, music
  ui/UI.ts + style.css    HUD, menus, garage, settings, stats, credits, results, touch
tests/                    Vitest unit tests
e2e/smoke.mjs             Playwright browser smoke test
public/                   favicon.svg, ASSET_LICENSES.md
.github/workflows/        deploy.yml (GitHub Pages)
```

## Assets & licenses
All models, textures, effects, UI and audio are original and generated procedurally by this
codebase. No third-party art, audio, fonts, real car designs or logos are used. Full register:
[`public/ASSET_LICENSES.md`](public/ASSET_LICENSES.md). The project is released under the MIT
License (see [`LICENSE`](LICENSE)).

## Deployment (GitHub Pages)
Pushing to `main` (or running the workflow manually) triggers **Deploy NIVORUN to GitHub Pages**.
The workflow checks out the repository, sets up Node.js 22 with npm caching, installs the exact
dependency tree with `npm ci` from the committed `package-lock.json`, installs the Playwright
Chromium browser, runs `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and the
browser end-to-end suite (`npm run test:e2e`) against the production preview, uploads the test
screenshots as an artifact, and only then publishes `dist/` with `actions/deploy-pages`. The Vite
`base` is `./`, so the build works under the `/nivorun/` project subpath.

## Known limitations
- WebGL2 only (no WebGPU path).
- Automated browser tests run on software rendering (SwiftShader) in CI-class environments; real
  GPU frame rates depend on hardware and are controlled by the quality presets / adaptive quality.
- Gamepad support follows the standard "Xbox-style" mapping and is verified with a stub object,
  not physical hardware, in the automated test.
- The target hardware for the 60 FPS goal is a desktop with an NVIDIA RTX 3070 Ti 8 GB and 16 GB
  RAM at 1920x1080. That GPU was not available in the build environment; the frame-time numbers
  in the project report come from a software rasteriser (SwiftShader) and are not GPU benchmarks.
- Synchronous npm 11 `npm install` without a lockfile failed in CI with `edgesOut`. The fix is a
  committed `package-lock.json` generated on Node 22 plus `npm ci`; no npm version upgrade is
  needed in the workflow.
- Multiplayer, ghost replays and saving control presets in the cloud are not part of the game.
- The three cars are fictional and tuned for fun and feel, not exact replicas of any real vehicle.
