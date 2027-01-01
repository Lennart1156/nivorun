# NIVORUN — Winter Rally Simulator

A realistic 3D rally and driving game that runs entirely in the browser. Built with TypeScript,
Three.js (WebGL2), Rapier 3D physics and synthesized Web Audio. Drive four original machines
across **seven driving regions** — from frozen **Kaldvik Pass** to Japanese mountain touge,
Alpine autobahn, industrial docks, forest, coast and neon city — in ten weather systems,
twelve career events, with real garage setup tuning.

**Play now:** https://lennart1156.github.io/nivorun/ · **Version 7.0.0** · [Changelog](CHANGELOG.md) · [Releases](https://github.com/Lennart1156/nivorun/releases)

[![CI](https://github.com/Lennart1156/nivorun/actions/workflows/ci.yml/badge.svg)](https://github.com/Lennart1156/nivorun/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/Lennart1156/nivorun/actions/workflows/deploy.yml/badge.svg)](https://github.com/Lennart1156/nivorun/actions/workflows/deploy.yml)
[![Latest release](https://img.shields.io/github/v/release/Lennart1156/nivorun?label=release)](https://github.com/Lennart1156/nivorun/releases/latest)

![NIVORUN](public/favicon.svg)

## Features

### Game modes
| Mode | Description |
| --- | --- |
| **Kaldvik Sprint** | One timed 1.80 km stage up the pass: packed snow, loose snow, ice, wet and dry asphalt, a frozen gravel bridge and six split checkpoints before the flying finish. |
| **Time Trial** | One clean lap of Kaldvik Pass against the clock. Only a flying finish counts; the fastest lap is saved as the lap record. |
| **Checkpoint Challenge** | Start with a 26 s clock; every gate adds 11 s (cap 46 s). Clear as many of the 8 gates as possible before time runs out or reach the finish. Best gate count is saved. |
| **Distance Challenge** | A procedurally streamed road with no distance limit (verified past 20 km). Complete 160 m chunks stream with a 1.5 km generated path ahead; chase your longest run. |
| **Drift Challenge** | 90 seconds on the frozen lake pad. Controlled slides build a chain and a combo multiplier up to ×8; spin out and the slide banks at a reduced rate. Floodlights, bonfires, ice banks. |
| **Free Drive** | The full pass with no clock. Change weather on the fly from the pause menu. Drift scoring is live here too. |

### The pass — Kaldvik Pass, Nordland
- Winding mountain road generated from a hand-tuned spline with elevation, banking, hairpins, a
  bridge deck and a dedicated drift arena on the frozen lake.
- Scenery: snow-laden pines, rocks, snow poles, guardrails, warning and chevron signs, start and
  finish gantries, split marker arches, timber cabins, floodlight towers, distant mountain ranges,
  aurora and star field at night, falling snow.
- **Seven surfaces**, each with its own friction, rolling resistance, Pacejka-style tyre curve,
  spray/dust, particle and skid-audio character: dry asphalt, wet asphalt, packed snow, loose
  snow, deep snow, ice, gravel.
- **Ten weather systems** that change light, fog, rain/snowfall, exposure and global grip live:
  **Winter Day** (the default on Kaldvik: low mountain sun, HDRI sky, drifting ice crystals,
  sun-lit spray, cascaded soft shadows, height fog),
  **Kaldvik After Dark**, Polar Clear, Overcast, Snowfall, Whiteout, Freezing Fog,
  **Polar Night** (stars, aurora ribbons and headlights cutting through the dark),
  **Coastal Storm** (rain, wet roads, wipers and 0.78 grip) and **Golden Hour** (low warm sun).

### NIVORUN 7.0 — seven regions, real setup tuning, career v2
- **Six new regions** on the same streaming, ground and AI pipeline: **Touge Highlands**
  (narrow Japanese mountain pass with hairpins and a lit 120 m tunnel), **Alpine Autobahn**
  (wide highway with sweepers, signs and a crest bridge), **Ironport Docks** (flat industrial
  port with 90° corners, containers, warehouses and cranes), **Blackpine Forest** (endless
  forest backroads), **Northsea Coast** (cliff road with ocean views, a bridge and storm rain)
  and **Neon City** (wet night avenues with lit towers, neon signs and right-angle junctions).
  Each has its own road width (4.0–5.7 m), terrain, vegetation, barrier style, signs, scenery
  and weather. See `src/config/regions.ts`, `src/game/RegionProps.ts` and `RoadWorld.ts`.
- **Real garage tuning setups** saved per car: suspension stiffness, brake balance, steering
  response, differential (open / limited slip / locked), tyre compound (winter / all-season /
  sport) and final drive (short / stock / tall). Every option changes the real
  `VehiclePhysics` simulation (spring/damper rates, brake torque split, steering rate and
  lock, LSD coupling, surface grip, gear ratio). Stock settings reproduce 6.1 physics exactly;
  AI cars always run stock. `tests/tuning.test.ts` measures every effect.
- **Nordlys GT-6** — fourth original car: 2027 twin-turbo straight-six AWD grand tourer
  (469 hp / 648 Nm, 1440 kg, 7-speed), unlocked at driver level 5. Locked cars show a lock
  state in the garage; old saves with a locked active car fall back safely.
- **Career v2:** last-40 run history (event, vehicle, position, time/score, XP, date),
  vehicle unlock progression, twelve events (six new: touge sprint, autobahn ghost time
  attack, port sprint, 4.5 km forest endurance, coastal storm race, neon city night race),
  v1 saves migrate automatically. Backup format v2 also carries setups and still reads v1 and
  legacy career files.
- **Weather:** Coastal Storm (rain) and Golden Hour are added with real rain particles, wet
  road sheen, wipers, storm ambience and grip (0.78 rain, 1.0 golden hour); coast and city
  roads use wet asphalt.
- **Tests and CI:** `npm run test:world` (16 browser checks across all new regions and
  systems), `tests/regions.test.ts`, `tests/career70.test.ts`, `tests/tuning.test.ts`;
  `test:world` runs in CI, Deploy and Release. Full results: [CHANGELOG.md](CHANGELOG.md)
  and `docs/VISUAL_QA_REPORT.md` Part J.

### Vehicles (all original, fictional designs)
| Car | Layout | Engine | Power / Torque | Weight | Gearbox |
| --- | --- | --- | --- | --- | --- |
| **Vargen R-7** (2026) | AWD rally sedan, 42:58 torque split | 2.5 L turbo inline-5 | 365 hp / 470 Nm | 1385 kg | 6-speed, auto or manual |
| **Fjelldal 240 RS** (1984) | RWD retro coupe | 2.8 L naturally aspirated inline-6 | 248 hp / 340 Nm | 1235 kg | 5-speed, auto or manual |
| **Nordkapp S** (2025) | FWD hot hatch, 62 % front bias | 2.0 L turbo inline-4 | 302 hp / 425 Nm | 1310 kg | 6-speed, auto or manual |
| **Nordlys GT-6** (2027) | AWD grand tourer, 64:36 default torque split | Twin-turbo straight-six | 469 hp / 648 Nm | 1440 kg | 7-speed, auto or manual (level 5 unlock) |

Every car has its own procedural 3D model: smooth lofted body shell with real wheel-arch cut-outs
and flared arches, clearcoat flake paint, tinted reflective glass, housings, grilles, splitter,
lamps, mirrors, plates, exhausts and wing; detailed wheels with tyres, tread bump, sidewall
lettering, five rim styles, centre caps, lug nuts, brake discs and calipers; and a full interior
with dashboard, live instrument display, steering wheel, seats, roll cage and rear-view mirror.
Rally dirt and snow decals (slush spray behind the wheels, a salt/grime band along the sills) are
painted procedurally into a 512 × 512 atlas and laid over the lower body panels as one merged,
semi-transparent mesh per car (`src/vehicles/CarDirt.ts`).
All four cars remain original fictional designs.

### Nitro boost (NIVORUN 4.0, effects upgraded in 5.0)
- **Gameplay:** hold the nitro control (default **N**, gamepad **B / Circle**, touch **NITRO**) with
  the throttle open in a forward gear. A full tank gives about 3.3 s of +50 % crank torque; the
  tank then refills at 10 units/s after a 1.2 s pause, and an empty tank must recharge to the
  minimum before it can fire again. Nitro is cancelled in reverse, with the throttle closed and on
  reset, and it adds no grip or downforce, so drifting and handling stay the same.
- **3D effects:** every exhaust tip carries layered additive flames (blue-white core, orange outer
  plume) with supersonic shock-diamond nodes and a slow blue/orange hue drift, a sharp ignition
  burst and a short shut-off afterglow on the glow sprites and boost light, a blue light that
  lights the snow and bumper at night, and world-space ember / unburnt-gas particles that trail
  behind the car and react to its velocity. Flames start at the real exhaust tip positions of each
  car (twin tips on the Vargen R-7 and Nordkapp S, single tip on the Fjelldal 240 RS).
- **Heat haze:** while boosting, the exhaust plume centre is projected to screen space and the
  grade pass refracts the scene behind it with rising noise-driven UV distortion (`uHeat`,
  `uHeatPos`, `uHeatTime`, `uAspect` in `src/core/GradeShader.ts`). It is skipped when the plume is
  off screen or behind the camera (e.g. in the cockpit view).
- **Feel & feedback:** HUD nitro bar in the cluster (also shown in the minimal cockpit HUD), boost
  micro-bar on the dashboard cluster, ignition thump / crackle, shut-off pop and a denied double
  click in the synthesized audio, a small camera FOV kick, slight chase pull-back and controlled
  shake, and the exhaust light. When nitro is requested on an empty or still-refilling tank the
  HUD bar pulses amber-red (`.cbar.nitro.denied`).

### NIVORUN 5.1 — advanced features, customisation and gameplay
- **Deep customisation (saved per car):** factory paints, 12 extra custom swatches plus a native
  colour picker, metallic / gloss / pearl / matte finishes, five wheel designs and wheel colours,
  three spoilers (lip, wing, rally), front splitters, side skirts, rear diffusers, four exhaust
  layouts (single, twin, quad, centre), four window tints, four headlight profiles (halogen, LED,
  xenon, amber), six underglow colours and four licence plates. Every part is real 3D geometry or
  a live material change, shown in the garage and while driving (`src/config/customization.ts`,
  `CarModel.ts`, `CarMaterials.ts`). `onCarConfigChange` merges partial updates, so old callers
  keep stored options.
- **Engine, exhaust and audio:** exhaust layouts change engine tone, volume and pop intensity;
  gear changes are detected from the real gearbox and trigger the shift pop; throttle lifts under
  load give overrun exhaust pops and turbo blow-off hiss; a starter crank ramps into idle on run
  start and the engine fades out on quit; snowfall adds a speed-dependent precipitation hiss;
  menu clicks use short synthesised UI blips.
- **Wheels, brakes and condition:** tyre squash and side bulge follow real suspension compression,
  brake discs glow under sustained hard braking, engine vibration shakes the body shell, impacts
  kick the body and add a scratch decal, dirt builds up off-road and washes off on packed snow,
  headlight damage dims and flickers the affected lamp. All effects are visual only — physics is
  never reduced by damage.
- **Drift 5.1:** angle-window scoring (controlled 14–60° slides score best), chain counter, drift
  distance, spin penalty and multiplier up to ×8. The HUD drift panel opens in every mode while
  sliding or when a score exists, with chain, slide distance and pending points.
- **Showroom and modes:** the garage gains a lit showroom pad with ring light, key/fill lights
  and smooth camera-angle presets (`‹ ANGLE` / `ANGLE ›`), plus a tuning preview for grip,
  stability and downforce (estimated; engine power stays stock). Six working modes: Sprint,
  Time Trial, Checkpoint Challenge, Distance Challenge, Drift Challenge and Free Drive.
- **World:** instanced reflective road markers and roadside lamp posts are added to every road
  chunk, always outside the drivable lane (`ROAD_HALF_WIDTH + 0.5 m` and further).

### NIVORUN 6.0 — competitive racing, advanced AI and ghost system
- **AI opponents (real cars, real physics):** every AI car is a full `VehiclePhysics` body with a
  `CarVisual` model in the same Rapier world as the player. They follow the actual generated road
  (the endless road in Long Distance), read curvature ahead, brake for tight corners, accelerate
  on straights, overtake with side clearance, avoid the cars around them and recover after a
  mistake or a collision. Decisions (steering target, target speed, lane, overtake, avoidance,
  nitro, recovery) refresh at 10 Hz; steering/brake output is smoothed every physics step.
- **Personalities and difficulty:** Balanced (consistent, moderate aggression), Aggressive
  (later braking, overtakes, calculated risks), Technical (smooth, precise, strong in poor grip)
  and Beginner (slower, wider lines, more mistakes). Easy / Medium / Hard change planning
  horizon, corner-speed use, mistake rate, reaction time and avoidance margin — never engine
  power, grip or any vehicle physics value. Difficulty is selected on the Events screen or in
  Settings → Game and saved with the settings.
- **AI vehicles reuse `CarVisual`:** wheel spin, steering angle, suspension travel, brake lights
  and brake-disc glow, exhaust flames and nitro effects, per-driver team paint, and night
  headlights through a beams-only mode (emissive lamps plus additive beam cones, no extra
  SpotLights per opponent). No separate AI rendering system.
- **Race system:** staggered 6-car starting grid (player starts P4 on the grid), 3.2 s countdown
  with start lights, race timer, split checkpoints (Sprint: 6; Long Distance: every 500 m),
  live position calculated from actual road progress, finished state and finish time, finish
  line, full classification with gaps (laps/massive time gaps shown as distance for cars still
  on the road), results screen with objective and rewards, and race restart (`RETRY`).
- **Running together:** contact between the player and AI (and AI/AI) is real Rapier collision;
  shared-world contact-force events feed impact feedback with a per-car cooldown, AI drivers
  keep side clearance, brake/steer around cars ahead and get personality/difficulty-dependent
  recovery when a car is beached or stuck.
- **Racing HUD:** position and total cars, checkpoint count, distance remaining, race timer,
  event record / personal best, progress bar, start-light panel and countdown, a ghost delta
  chip, plus the existing speed, gear, RPM and nitro cluster. Adapts down to 390 px mobile and
  the minimal cockpit HUD.
- **Events and career (6.1):** six events reuse existing modes — **Kaldvik Short Sprint** (sprint,
  Winter Day, 5 AI, podium), **Kaldvik Time Trial** (clean-lap time trial with ghost), **Frozen
  Lake Drift Competition** (drift, 15 000 pts), **Long Distance Rally** (endless, 3.0 km, 5 AI),
  **Technical Mountain Race** (sprint in Snowfall, 5 AI, podium 2), **Night Race** (sprint in
  Kaldvik After Dark, 5 AI, podium 3). Each has objectives, personal records, XP rewards and a
  driver-level unlock (L1–L5). Career save `nivorun.career.v1`: XP, level, stats, per-event
  runs/completions/best time/position/score/XP, with validation and migration; solo records are
  kept separate from race results. The six events are kept in 7.0 alongside six new World Tour
  events (twelve events in total; see the 7.0 section above).
- **Time-trial ghost:** records position, rotation, speed and road station at 20 Hz from real
  physics; saves the best **clean** lap in `nivorun.ghosts.v1` (versioned, migrated); replays
  with deterministic timestamp interpolation (linear position/speed, quaternion slerp); the
  `GhostVisual` is a translucent ice-blue `CarVisual` with no physics body and no collider; a
  GHOST ±s chip compares against the personal record; ghosts can be switched off/on live in
  Settings → Game or Pause.

### NIVORUN 6.1 — AI race balance, save backups, responsive polish
- **AI drivers rebuilt on real vehicle physics:** a 150 m curvature planner (4 m steps, gentle
  bends ignored), target speed from lateral grip × surface friction × weather grip × personality
  corner use, capped by the personality top speed and the real engine; racing-line offset and
  pure-pursuit steering with yaw damping. Cars brake before a corner, not in it.
- **Shared avoidance:** side-by-side rule (a car alongside keeps its lane), edge-room hold and
  yield, boxed-in speed cap, safe following gap that scales with speed and reaction time, and no
  overtaking in a bend. All drivers use the same pipeline.
- **Weather-aware grid:** road events use the mixed roster (all vehicles, all four
  personalities); snow and night events use the snow roster (no rear-driven car in low grip, all
  four personalities kept).
- **Difficulty stays behaviour-only:** Easy / Medium / Hard change pace, planning, corner
  commitment, mistake rate, avoidance margin and reaction time — never grip, power or speed of
  the player's or AI cars. The Events screen shows the selected difficulty on every event card.
- **AI telemetry recorder (`src/game/AITelemetry.ts`):** every AI step samples real physics:
  average and maximum speed, average target speed, speed error, throttle/brake shares,
  unnecessary-brake time, corner entry/exit speeds, lateral deviation, off-road and stuck time,
  collisions, recoveries, nitro use, mistakes, road progress and finish time.
- **Career and saves:** **EXPORT BACKUP** downloads `nivorun-backup-YYYYMMDD-HHMMSS.json` (career,
  settings, records). **IMPORT BACKUP** checks the whole file first (valid JSON, NIVORUN backup or
  legacy career document, supported format version, valid career fields, settings and stats,
  at most 512 KB) and then restores it; on a storage error the previous save is rolled back. A
  damaged, empty, oversized, unknown or newer-format file shows a clear message and leaves the
  current save unchanged. **RESET STATISTICS** clears the career record.
- **Safer stored data:** settings, car configurations, statistics and career records are
  sanitised on load; `__proto__`, `constructor` and `prototype` event keys are ignored.
- **Responsive polish:** the main menu fits 1280 × 720 and scrolls on shorter windows instead of
  cutting off entries; the mobile menu no longer overlaps the RALLY button with the description;
  the 390 × 844 race HUD keeps the timer, progress labels and slip-angle panel clear of each
  other; garage chips and camera buttons are larger touch targets (34 px on touch screens).
- **New tools and tests:** `npm run test:ai` (browser AI benchmark and telemetry report),
  `npm run test:career` (career backup browser test), `e2e/visual61.mjs` (4-size screenshots and
  layout checks), unit tests `tests/ai61.test.ts` and `tests/backup.test.ts`, pull-request CI,
  tag-driven releases, Dependabot, issue templates and a pull request template. Full list and
  numbers: [CHANGELOG.md](CHANGELOG.md) and `docs/VISUAL_QA_REPORT.md` Part I.

### NIVORUN 5.0 realism pass
- **Cars:** LED daytime running light strips (Vargen R-7, Nordkapp S), denser grilles with vertical
  bars and centre emblems, lower intake slats, accent splitter lips, tail-light bars and rear
  bumper accents, rally door number roundels on all cars, fuel filler flaps, a shark-fin
  antenna, rubber mud flaps with accent tabs, drilled and slotted brake rotors, a rear parcel
  shelf and a centre infotainment display.
- **Cameras:** switching modes (C) blends from the live camera pose over 0.32 s with a small lift
  (cabin to cabin) or a roof-clearing arc (to/from chase and orbit) instead of hard-cutting. The
  chase camera samples the terrain along the whole boom and is lifted over banks, then hard-clamped
  above the ground so it cannot sink into rising terrain.
- **Environment:** smooth-shaded conifer boughs, snow caps and trunks (procedural outward / up
  normals blended with the face normal), a finer 260-segment mountain ring with extra crags,
  flutes and banded rock strata, a wetter wet-asphalt sheen (roughness 0.29, env 1.55) and a faint
  ice glaze on packed snow.
- **Bugs:** see the 5.0 section of `docs/VISUAL_QA_REPORT.md` for the defects found and fixed
  (persistence, input / pause cleanup, weather / garage reset state, drift reset, gamepad edges,
  nitro feedback states).

### Garage
- Live 3D inspection of each car with orbiting camera, studio lighting and stats (power, grip,
  drift, stability).
- Paint colour, finish (gloss / metallic / pearl / matte), wheel style and wheel colour for every car.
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
  wind, ambience, effects volumes and mute. *Controls:* keyboard rebinding for thirteen actions (incl. headlights, fog lights, wipers),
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
| Headlights (low / high / off) | L | — | — |
| Fog lights | J | — | — |
| Wipers (override) | V | — | — |
| Nitro boost (hold) | N | B / Circle (button 1) | NITRO |

Keys can be rebound in Settings → Controls. URL parameters `?quality=low|medium|high|ultra` and
`?adaptive=0` override the saved preset for low-power devices or QA.

### Graphics & performance
- WebGL2 renderer with PMREM environment lighting, PCF soft shadows, ACES filmic tone mapping,
  bloom post-processing, instanced pines/rocks/poles, distance LODs, chunked streaming road
  segments, feather particles and tyre tracks.
- **3.1 road corridor:** every tree, rock and bush is generated outside a configurable safety
  corridor around the whole road centreline (`src/config/environment.ts`, `src/game/Vegetation.ts`).
  Three procedurally generated pine variants (classic, slim, bushy) and snow-capped roadside
  bushes reuse per-chunk instancing; near/far LODs follow the same exclusion rule.
- **3.1 visual upgrade:** physical PBR windscreen glass with live mirror render targets and
  backlit cockpit switches, metallic / gloss / pearl (iridescent) / matte paint with a procedural
  scratch roughness map, sculpted mirror housings, soft volumetric headlight cones, darker
  mountain silhouettes with rim light, a moon disc with halo, soft-edged aurora curtains,
  cracked asphalt, stronger surface-specific tyre tracks and snow spray.
- **4.0 vehicle realism and nitro:** the paint reflection strength was rebalanced (metallic 0.56 /
  roughness 0.42, gloss 0.20 / 0.20, pearl 0.40 / 0.27, reduced envMapIntensity) so up-facing panels
  such as the roof keep their body colour against the bright snow instead of mirroring it white;
  the glass canopy now sits below the painted roof skin and the headliner 10-12 cm below it, so the
  roof always renders in front of the cabin. The garage / main-menu preview camera orbits from a
  raised three-quarter angle. Camera near planes were widened where the view allows (chase 0.20,
  hood / bumper 0.12, orbit 0.18, preview 0.15; cockpit stays 0.06) for better depth precision.
  Exhaust flames, boost light, ember particles, nitro physics, HUD bar, audio roar and camera
  feedback were added (see Nitro boost above).
- **3.2 endless world stability:** road stations map to exact path samples (no index drift at any
  distance), chunks are generated in the background with a minimum 700 m build-ahead, ground
  projection tracks the road section under the car even where two sections pass close, ground
  recovery is measured against the local ground surface (no absolute altitude floor), and a
  self-overlap guard plus an altitude bias keep the generated road apart and inside a height band.
  Dev ground debug (`?debug=1`) records world position, vertical velocity, road distance,
  lateral offset, per-wheel ground height and normal, grounded wheel count, query path indices,
  generated path length, loaded chunk indices and the chunk cursor; read it with
  `window.__nivorun.debugState().ground`.
- **Adaptive quality** lowers the render scale in steps when the average frame rate falls below
  40 FPS, and on very slow devices (below 34 FPS at the minimum scale) also reduces snow and
  spray particle density; it raises the scale again above 57 FPS, restores the particles above
  52 FPS once the scale is back at 100 %, and can be disabled.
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
- **Tests:** Vitest (unit) + a Playwright-driven browser smoke test (`e2e/smoke.mjs`), a road-corridor pixel audit (`e2e/corridor.mjs`) and a 20 km long-distance browser drive (`e2e/longdrive.mjs`).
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
| `npm run test:race` | Race, ghost and career browser E2E (35 checks): events, AI grid/race, overtake, results/career, restart, ghost record/replay/toggle, reload, Long Distance, mobile |
| `npm run test:ai` | NIVORUN 6.1 AI benchmark and telemetry (`node e2e/aibench.mjs [long\|restart\|difficulty\|sprint\|mountain\|night\|vehicles]`) → `shots/ai61-report.json` |
| `npm run test:career` | NIVORUN 6.1 career screen, backup export/import, invalid-file rejection and legacy migration (`e2e/career61.mjs`) |
| `node e2e/visual61.mjs ui\|race` | NIVORUN 6.1 screenshots and responsive layout checks at 390, 768, 1280 and 1920 px → `shots/visual61-report.json` |
| `npm run test:perf` | Informational performance probe (6-car race vs solo step cost, headless frame interval) → `shots/perf60-report.json` |
| `npm run test:corridor` | Road-corridor visual pixel audit along Kaldvik Pass (driver + overhead views, needs a production build) |
| `npm run test:long` | Long-distance Endless Rally browser drive to 20 km with screenshots and support/chunk checks (~5-8 min on software GL) |

### Unit tests (`tests/` — 176 tests in 16 files)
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
  variety/smoothness; completeness of all eight weather presets (incl. Winter Day, Kaldvik After Dark and Polar
  Night); surface
  parameter sanity.
- `corridor.test.ts` (6 tests) — road-corridor rules: geometry bounds vs corridor constants,
  every generated tree, rock and bush in all Kaldvik chunks stays outside `roadHalfWidth +
  shoulderBuffer + objectRadius`, rejection at tight curves/crests, endless-road seeds, and a
  wider configurable corridor.
- `render.test.ts` (7 tests) — metallic/gloss/pearl/matte finish table (pearl iridescence, matte
  roughness), physical PBR glass recipe, surface-specific tyre-track colours, headlight/fog-lamp
  beam table, and corridor configuration margins.
- `cockpit.test.ts` (5 tests) — cockpit geometry and dashboard canvas contracts.
- `world32.test.ts` (13 tests) — 3.2 endless streaming: complete gap-free chunks to 21 km for two
  seeds (guaranteed build-ahead, bounded unload, exact ground at the car), forward jump and
  backward jump catch-up, exact station → sample mapping on Kaldvik and Endless, deterministic
  generation, self-overlap and altitude bounds (default seeds to 24 km, more seeds to 6 km),
  continuity tracking on a synthetic road whose legs pass 14 m apart (global search picks the
  other leg, tracked search stays), continuous finite ground across every chunk boundary for two
  seeds, four-wheel ground on sharp curves and at road ends, tree clearance in built endless
  chunks (near/far LOD counts equal), corridor rules on a straight road, a 27 m hairpin and
  chunk boundaries for five seeds.
- `physics32.test.ts` (4 tests) — 3.2 ground support: relative recovery rule (deep altitude is
  not a fall, depth below local ground is), four-wheel settling at 4 km and 8 km, autopilot drive
  with real Rapier physics on four endless seeds (zero ground faults, no non-finite values, no
  support loss, no station jumps), and a road descending below -45 m where the car stays
  supported (the old absolute `y < -30` floor would have reset it).

- `nitro.test.ts` (8 tests) — nitro state machine (drain, cut-out, recharge delay, minimum
  re-arm, throttle/gear permission) and nitro in real `VehiclePhysics` simulations (extra
  acceleration, finite tank, no reverse/coast boost, reset clears it), plus exhaust-tip anchors.
- `dirt.test.ts` (4 tests) — rally dirt/snow decal atlas layout, patch clearance from the wheel
  arches, body-hugging placement and merged two-sided ribbon mesh per car.
- `regression.test.ts` (7 tests) — persistence regressions (nullable sprint records, corrupt
  values, graphics/camera sanitising), touch-input releases, nitro HUD/audio flags, and camera
  mode blends with chase-boom ground clearance.
- `customization.test.ts` (9 tests) — 5.1 customisation catalogue sanitising, 3D option lines,
  localStorage round-trips, legacy configs, tuning preview values, clean Time Trial records and
  Checkpoint Challenge records, six working modes, legacy stats migration.
- `competition.test.ts` (23 tests) — 6.0: four AI personalities and Easy/Medium/Hard profiles
  (behaviour fields only, no physics fields), corner-speed planning and braking before bends,
  pure-pursuit steering, overtaking/safe following/lane choice, countdown hold and finish
  behaviour; staggered grid and live position ranking; ghost 20 Hz recording, dirty-run
  rejection, deterministic interpolation, delta vs the ghost, save sanitising/migration and
  best-only persistence; six events with objectives/rewards/unlocks, completion evaluation,
  XP/level thresholds, career result application, solo event records and legacy career/stat
  migration; settings difficulty/ghost validation and persistence.
- `ai61.test.ts` (22 tests) — 6.1 AI core: corner speed ordering by personality, surface, weather
  and difficulty; curvature planner (gentle bends ignored, tight corners and ice lower the
  target); racing-line offset; pure-pursuit steering; avoidance (side-by-side lane hold, edge
  room, boxed-in cap, safe following gap, no overtake in a bend); snow/mixed roster selection and
  determinism; Easy < Medium < Hard; all four personalities drive; telemetry aggregation and
  reset; `AIDriver.reset()`.
- `backup.test.ts` (30 tests) — 6.1 backup: export format and filename, round-trip,
  `summarizeBackup`; 16 damaged inputs rejected (empty, invalid JSON, wrong app, future format,
  missing career, negative XP, bad events, bad settings/stats, oversized); legacy 6.0 and v0
  career migration; settings/stats sanitising; prototype-pollution keys ignored; no code
  execution; import success; invalid import keeps the save; storage failure rolls back;
  career-only import; missing storage handled.

### Browser smoke test (`e2e/smoke.mjs` — 47 checks)
Drives the **production build** in headless Chromium and checks 47 behaviours end-to-end: live
menu preview, WebGL2 initialisation and relative asset URLs, garage switching all three cars and
customising paint / finish / wheel style / wheel colour, pearl finish and physical PBR glass,
the weather buttons (incl. Kaldvik After Dark and Polar Night), full sprint with splits and
results, pause menu with live weather switch, R reset, DNF
end-run, endless road streaming, drift scoring and timer results, free drive with running timer,
headlight low / high / off cycle, fog lights, wipers, live mirror render targets,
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
Runs the production build at `high` quality, captures the 20 inspection views (menu, garage,
exterior front/rear three-quarter, full car, wheel, cockpit day/night, dashboard illumination,
headlights, forest night, heavy snow, dense fog, polar night aurora, tyre tracks, drift spray,
ice and snow close-ups, side mirror, all three garage cars) plus the mobile views, and writes
frame-time / draw-call / triangle / memory measurements to `shots/visual-metrics.json`. It also
runs the road-corridor audit (`e2e/corridor.mjs`).

```bash
npm run build && node e2e/visual.mjs        # VISUAL_QUALITY=high|ultra
npm run build && npm run test:corridor      # corridor pixel audit only (29 stations, ~4-6 min on software GL)
```

#### Road-corridor audit (`e2e/corridor.mjs`)
Checks the **production build** along Kaldvik Pass in overcast daylight with the car and HUD
hidden: 9 driver-perspective stations (2.6 m above the road at the opening straight, bends,
crest, bridge approach, final hairpin approach and final straight) and 20 overhead stations
(nadir camera 90 m above the road, one station every 88 m from s = 46 m to s = 1718 m, each
auditing the projected carriageway ribbon ±47 m along the road).
For driver views one synchronous browser step renders a chroma-key pass (road meshes magenta,
everything else depth-testing normally) and the real game frame through the engine's
post-processing pipeline from the same camera and LOD set, then compares both buffers pixel for
pixel. A pixel fails when the road surface is visible there and the game frame is conifer green
or bark brown. Overhead views do not look at colours of the beauty frame: a vegetation-and-rock-only pass
renders every tree (near and far LOD) and bush instance in flat green and every rock instance in
flat blue on black, and any foliage or rock pixel inside the scan-filled carriageway ribbon fails.
A tree or rock standing, leaning or overhanging above the road is therefore caught even though it
would hide the asphalt behind it, and gantries, poles and signs cannot be misread as an
obstruction.
Screenshots are saved as `shots/corridor-*.png`, numbers in `shots/corridor-report.json`; any
vegetation or rock pixel, empty mask or console error exits with code 1. `shots/corridor-negative-control-bad-corridor.png`
shows the deliberate control run with the corridor pushed onto the road, where the audit fails
(1,121 foliage pixels and 331 rock pixels at the s = 222 m overhead station).

### Long-distance browser test (`e2e/longdrive.mjs` — 20 km)
Starts **Endless Rally** in the production build through the real menu action, drives with the
look-ahead autopilot in live `playing` state (real `GameSession.update` + `RoadWorld.update`
calls) and takes screenshots at **5,400 m, 5,500 m, 5,600 m, 8,000 m, 10,000 m and 20,000 m**
(`shots/longdrive-<checkpoint>.png`). The run fails when the session stops or finishes, the car
is reset, ground queries return non-finite values (`groundFaults`), a wheel loses support (zero
grounded wheels for more than 0.3 s on the road / 0.7 s anywhere), the loaded chunks have a gap,
the generated path falls less than 1.1 km ahead, the station jumps more than 1.5 m per step, a
console/page error occurs, or the `?debug=1` ground debug trace records an incident. The report
`shots/longdrive-report.json` stores every checkpoint, the minimum road altitude reached and a
summary of the ground debug trace.

```bash
npm run build && npm run test:long        # full 20 km run
LONGDRIVE_MAX=11000 LONGDRIVE_QUALITY=low npm run test:long   # shorter local run
```

## Project structure
```
src/
  main.ts                 entry point, boots Engine
  core/                   Engine (game loop, renderer, state machine), Settings, Input, math
  config/                 physics.ts (surfaces, tyres, assists), vehicles.ts (4 cars), weather.ts (10 presets), regions.ts (7 regions), tuning.ts (setups)
  physics/                rapier.ts, Ground.ts, VehiclePhysics.ts, TireMath.ts, VehicleTypes.ts
  config/environment.ts   Road-corridor rule + vegetation placement constants (3.1)
  game/                   RoadPath, Vegetation (3.1), Textures, Props, RoadWorld, RegionProps, Sky, Effects, DriftArena, GameSession, Events, Career, Backup
  vehicles/               CarModel, CarBodyKit, CarMaterials, CarStyleExterior, CarVisualParts, HeadlightState (3.1)
  cameras/CameraRig.ts    chase / cockpit / hood / bumper / orbit cameras
  audio/AudioEngine.ts    synthesized engine, tyres, wind, impacts, music
  ui/UI.ts + style.css    HUD, menus, garage, settings, stats, credits, results, touch
tests/                    Vitest unit tests (incl. corridor.test.ts, world32.test.ts, physics32.test.ts, render.test.ts, cockpit.test.ts)
  version.ts              single source of the release version (7.0.0)
  game/Backup.ts          6.1 career backup create/parse/import (validation + rollback)
e2e/smoke.mjs             Playwright browser smoke test
e2e/race60.mjs            6.0 competitive race, ghost and career browser test
e2e/aibench.mjs           6.1 AI benchmark and telemetry scenarios
e2e/career61.mjs          6.1 career screen and backup browser test
e2e/visual61.mjs          6.1 screenshots and responsive layout checks
e2e/perf60.mjs            Performance probe (simulation step cost, headless frames)
e2e/world70.mjs           7.0 regions, setups, career v2 and weather browser test
e2e/corridor.mjs          Road-corridor visual pixel audit (3.1)
e2e/longdrive.mjs         20 km Endless Rally long-distance browser drive (3.2)
e2e/visual.mjs            Visual QA capture (20 views + mobile + corridor audit)
public/                   favicon.svg, ASSET_LICENSES.md
CHANGELOG.md              release notes (6.0.0, 6.1.0, 7.0.0)
.github/workflows/        ci.yml (pull requests and main), release.yml (v*.*.* tags), deploy.yml (GitHub Pages)
.github/                  dependabot.yml, ISSUE_TEMPLATE/, pull_request_template.md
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
browser end-to-end suite (`npm run test:e2e`), the road-corridor visual audit (`npm run
test:corridor`), the long-distance Endless Rally drive (`npm run test:long`) and the 7.0 World Tour test (`npm run test:world`) against the
production preview, uploads the test screenshots and reports
as an artifact, and only then publishes `dist/` with `actions/deploy-pages`. The Vite
`base` is `./`, so the build works under the `/nivorun/` project subpath.

**Pull-request CI (`.github/workflows/ci.yml`)** runs the same checks (typecheck, lint, unit tests, build, smoke, race, corridor, long drive, world)
on every pull request, every push to `main` and on manual dispatch.
It never deploys and needs no secrets.

**Releases (`.github/workflows/release.yml`)** run on version tags `v*.*.*`. The workflow checks
that the tag matches `package.json`, `src/version.ts` and the `CHANGELOG.md` section, refuses to
continue if a release for that tag already exists, runs all checks, builds the production site,
and publishes a GitHub Release with three assets: `nivorun-web-v<version>.zip` (contents of
`dist/`), `nivorun-web-v<version>.sha256` (checksum of the zip) and `BUILD_INFO.txt` (version,
tag, commit, build date, build type, test status). Release notes come from the matching
`CHANGELOG.md` section.

```bash
# release checklist (maintainers)
# 1. set the same version in package.json, package-lock.json, src/version.ts and CHANGELOG.md
# 2. merge to main and wait for the Deploy workflow
# 3. push the tag: git tag v7.0.0 && git push origin v7.0.0
# 4. the Release workflow builds, tests and publishes the release with its three assets
```

Dependabot checks npm packages and GitHub Actions weekly and opens grouped pull requests for
minor and patch updates.

## Known limitations
- WebGL2 only (no WebGPU path).
- Automated browser tests run on software rendering (SwiftShader) in CI-class environments; real
  GPU frame rates depend on hardware and are controlled by the quality presets / adaptive quality.
- Gamepad support follows the standard "Xbox-style" mapping and is verified with a stub object,
  not physical hardware, in the automated test.
- Endless Rally's self-overlap guard keeps the generated road sections apart on the shipped seed
  (no two sections more than 160 m apart along the road come within 40 m of each other over
  24 km); on some other test seeds a rare road crossing can still occur beyond ~8 km. Continuity
  tracking keeps driving, ground sampling and the corridor rules correct there, but the two road
  ribbons can visibly overlap at that far point.
- The target hardware for the 60 FPS goal is a desktop with an NVIDIA RTX 3070 Ti 8 GB and 16 GB
  RAM at 1920x1080. That GPU was not available in the build environment; the frame-time numbers
  in the project report come from a software rasteriser (SwiftShader) and are not GPU benchmarks.
- CI runs the 29-station corridor audit on every push; the full 20-view 1080p visual capture is a
  manual QA step (software GL needs about 1-2.5 minutes per 1080p frame, too slow for CI).
- Corridor audit coverage: the 20 overhead stations (46–1718 m, ±47 m window) sweep 0–1765 m of
  the 1803 m stage from above; the last ~38 m behind the flying finish is covered only by the
  final driver-perspective station. The overhead mask is inset 0.25 m from the asphalt edge
  (±4.35 m), so snow poles, rails and the bank crest are not audited; the corridor rule itself
  keeps every tree, rock and bush centre at least `4.6 + 2.2 + radius` m from the centreline.
- The "open roof" look of the 3.1/3.2 builds (listed as a raised rear panel / see-through cabin
  on the Fjelldal 240 RS) was diagnosed in 4.0: the roof geometry was complete, but the metallic
  paint mirrored the bright snow so strongly that the roof read as missing, and the glass canopy
  and headliner sat only 3-7 cm below the roof skin. 4.0 lowers the paint reflection strength,
  moves the canopy and headliner below the roof skin and raises the preview camera; see the 4.0
  part of `docs/VISUAL_QA_REPORT.md` for the captures.
- Nitro heat haze is a 2D screen-space UV refraction in the grade pass around the projected exhaust
  plume (not a per-particle volumetric simulation), and it is skipped when the plume is off screen.
- The car models remain original fictional procedural designs optimised for browser frame time;
  an external GLB model was evaluated and is not integrated (see the 4.0 report, section G.5).
- Camera mode blends (0.32 s) and the chase boom lift are covered by unit tests; automated browser
  checks verify the mode cycle and screenshot views, not a frame-by-frame capture of the blend.
- Mirror housings are static; mirrors can be switched on/off in Settings, not aimed per pixel.
- Synchronous npm 11 `npm install` without a lockfile failed in CI with `edgesOut`. The fix is a
  committed `package-lock.json` generated on Node 22 plus `npm ci`; no npm version upgrade is
  needed in the workflow.
- Multiplayer and cloud saves are not part of the game; ghosts and career data live in browser
  `localStorage`.
- Ghosts are recorded only for clean Time Trial laps (solo Time Trial mode or the Time Trial
  event). Sprint, Drift, Endless and AI races do not record ghosts.
- AI pace is changed only through behaviour, not per-car handicaps. Snow and night events use
  the snow roster, which has no rear-driven car, so the Technical driver uses the AWD Vargen R-7
  there; in mixed road events the Technical driver still drives the RWD Fjelldal 240 RS. A
  heavily disrupted AI car can finish far behind; the classification shows its real distance gap.
- AI drivers use the same inputs as a player. On Hard the pack can stay close and touch in the
  first corners of a 25–35 s snow event; long races spread out normally.
- Career backups are local files: the restore works in the same browser profile (or any browser
  where the file is imported). A backup is limited to 512 KB; there is no cloud sync.
- In headless SwiftShader tests the 6-car race frame interval is noisy (rendering-bound, not a
  GPU result). Simulation cost per fixed step is the stable measure (see Part I of the visual QA
  report).
- The 6.0 browser E2E (`npm run test:race`) runs at `low` quality on software GL because a
  `medium` frame took longer than the HUD update timeout in this environment; the 60 FPS target
  remains unverified without a hardware GPU.
- The four cars are fictional and tuned for fun and feel, not exact replicas of any real vehicle.
- The 7.0 region visuals are procedural, stylised low-poly scenery (no external models or
textures). Wet-road reflections are shader-based, not a planar screen-space reflection pass.
- The new regions share the physics and streaming engine, but only Kaldvik Pass has the original
hand-built drift arena; Drift Challenge still takes place on Kaldvik lake ice.
- Endless forest races use the endless generator (no authored stage). Their road mixes tarmac
and gravel; they have no start/finish scenery cluster beyond the standard gantries.
- Rain and golden-hour presets run on the same lightweight shader/particle effects as snow;
rain has no separate road-wetness accumulation over time (surface and weather grip apply
immediately).
- Setup tuning applies to the player car only; AI cars always use the factory stock setup.
- Career history keeps the last 40 runs locally; there is no per-run telemetry archive.
