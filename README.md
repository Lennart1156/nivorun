# NIVORUN — Winter Rally Simulator

A realistic 3D winter rally game that runs entirely in the browser. Built with TypeScript,
Three.js (WebGL2), Rapier 3D physics and synthesized Web Audio. Drive three original machines
over the frozen **Kaldvik Pass** across five weather conditions and seven surface types.

**Play now:** https://lennart1156.github.io/nivorun/

![NIVORUN](public/favicon.svg)

## Features

### Game modes
| Mode | Description |
| --- | --- |
| **Kaldvik Sprint** | One timed 1.70 km stage up the pass: packed snow, loose snow, ice, wet and dry asphalt, a frozen gravel bridge and six split checkpoints before the flying finish. |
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
- **Five weather systems** that change light, fog, snowfall, exposure and global grip live:
  Clear, Overcast, Snowfall, Heavy Snow, Dense Fog.

### Vehicles (all original, fictional designs)
| Car | Layout | Engine | Power / Torque | Weight | Gearbox |
| --- | --- | --- | --- | --- | --- |
| **Vargen R-7** (2026) | AWD rally sedan, 42:58 torque split | 2.5 L turbo inline-5 | 365 hp / 470 Nm | 1385 kg | 6-speed, auto or manual |
| **Fjelldal 240 RS** (1984) | RWD retro coupe | 2.8 L naturally aspirated inline-6 | 248 hp / 340 Nm | 1235 kg | 5-speed, auto or manual |
| **Nordkapp S** (2025) | FWD hot hatch, 62 % front bias | 2.0 L turbo inline-4 | 302 hp / 425 Nm | 1310 kg | 6-speed, auto or manual |

Every car has its own procedural 3D model: body shell, glass, lights, wheels with selectable
styles and colours, painted on the real time 3D model, interior, roll cage, wing and plates.

### Garage
- Live 3D inspection of each car with orbiting camera, studio lighting and stats (power, grip,
  drift, stability).
- Paint colour, finish (gloss / metallic / matte), wheel style and wheel colour for every car.
  Selections are saved locally and appear in-game immediately.

### Driving model
- **Chassis:** Rapier 3D rigid body with a low centre of gravity, four-wheel ray-cast suspension
  (springs, dampers, anti-roll bars, bump stops, longitudinal/lateral load transfer).
- **Tyres:** Pacejka-style magic-formula combined-slip model per wheel, surface-dependent
  friction, wheel load sensitivity, self-aligning feel, AWD/RWD/FWD drivetrain with a virtual
  limited-slip differential on the driven axle(s).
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
- **Physics:** Rapier 3D (`@dimforge/rapier3d-compat` 0.21, WASM), fixed 120 Hz simulation with
  accumulator, decoupled from render frame rate.
- **Audio:** Web Audio API synthesis.
- **Tests:** Vitest (unit) + a Playwright-driven browser smoke test (`e2e/smoke.mjs`).
- **Lint:** ESLint 9 + typescript-eslint.
- **Deployment:** GitHub Actions → GitHub Pages (`.github/workflows/deploy.yml`).

## Getting started

```bash
# Node.js 20+ (CI uses 22)
npm install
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

### Unit tests (`tests/`)
- `physics.test.ts` (8 tests) — real Rapier + `VehiclePhysics` simulations: settling on the
  suspension at rest; acceleration, gear shifts and braking to a stop; left/right steering yaw
  response; rotation under handbrake + steering; surface grip ordering (asphalt > packed snow >
  ice); all three vehicles accelerating without instability (AWD, RWD, FWD); manual gearbox
  shifts; numerical stability on bumpy and tilted ground.
- `path.test.ts` (3 tests) — Kaldvik Pass geometry without self-intersection, endless road
  extension, and point projection / frame interpolation.

### Browser smoke test (`e2e/smoke.mjs`)
Drives the **production build** in headless Chromium and checks 24 behaviours end-to-end: live
menu preview, garage car switching and paint, full sprint with splits and results, pause menu
with live weather switch, R reset, DNF end-run, endless road streaming, drift scoring and timer
results, free drive, camera cycling, keyboard input, gamepad (stubbed `navigator.getGamepads`),
audio unlock, settings & key rebinding persistence, statistics reset, diagnostics hook on
`window.__nivorun`, mobile 390 px layout + touch controls, and zero console/page errors.

```bash
npm run build && npm run test:e2e
# Optional: E2E_URL=https://lennart1156.github.io/nivorun/ node e2e/smoke.mjs
#           CHROME_PATH=/path/to/chrome node e2e/smoke.mjs
```
The smoke test finds Playwright's Chromium automatically (or `CHROME_PATH`). It sets its own
preview server on port 4173 and writes screenshots of each stage to `shots/` (git-ignored).

## Project structure
```
src/
  main.ts                 entry point, boots Engine
  core/                   Engine (game loop, renderer, state machine), Settings, Input, math
  config/                 physics.ts (surfaces, tyres, assists), vehicles.ts (3 cars), weather.ts
  physics/                rapier.ts (WASM init), Ground.ts (collider terrain), VehiclePhysics.ts
  game/                   RoadPath, Textures, Props, RoadWorld, Sky, Effects, DriftArena, GameSession
  vehicles/               CarModel, CarBodyKit, CarStyleExterior, CarVisualParts (procedural car meshes)
  cameras/CameraRig.ts    chase / cockpit / hood / bumper / orbit cameras
  audio/AudioEngine.ts    synthesized engine, tyres, wind, impacts, music
  ui/                     UI, UiScreens, UiFlow: HUD, menus, garage, settings, stats, credits, results
  styles/                 shell.css, panels.css, hud.css (imported by style.css)
  style.css               stylesheet entry point
 tests/                   Vitest unit tests
 e2e/smoke.mjs            Playwright browser smoke test
 public/                  favicon.svg, ASSET_LICENSES.md
 .github/workflows/       deploy.yml (GitHub Pages)
```

## Assets & licenses
All models, textures, effects, UI and audio are original and generated procedurally by this
codebase. No third-party art, audio, fonts, real car designs or logos are used. Full register:
[`public/ASSET_LICENSES.md`](public/ASSET_LICENSES.md). The project is released under the MIT
License (see [`LICENSE`](LICENSE)).

## Deployment (GitHub Pages)
Pushing to `main` (or running the workflow manually) triggers **Deploy NIVORUN to GitHub Pages**:
installs dependencies with `npm install`, runs typecheck, unit tests and production build, then
publishes `dist/` with `actions/deploy-pages`. No lockfile is committed, so CI resolves the
ranges declared in `package.json`. The Vite `base` is `./`, so the build works under the
`/nivorun/` project subpath.

## Known limitations
- WebGL2 only (no WebGPU path).
- Automated browser tests run on software rendering (SwiftShader) in CI-class environments; real
  GPU frame rates depend on hardware and are controlled by the quality presets / adaptive quality.
- Gamepad support follows the standard "Xbox-style" mapping and is verified with a stub object,
  not physical hardware, in the automated test.
- Multiplayer, ghost replays and saving control presets in the cloud are not part of the game.
- The three cars are fictional and tuned for fun and feel, not exact replicas of any real vehicle.
