# Changelog

All notable changes to NIVORUN are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Version numbers follow [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.
The version in `package.json`, `src/version.ts`, this file and the git tag `vX.Y.Z` must always match.

## [7.0.0] — 2027-01-01

Release 7.0 is the next-generation content and realism expansion. Six new driving regions,
a real garage tuning setup system, a fourth car, two new weather systems, twelve career
events, career v2 history and unlocks, and backup format v2. The original Kaldvik Pass modes
keep their 6.1 handling and look.

### New driving regions and streamed world
- **Six new regions** with their own authored road geometry, width, elevation, terrain
  palette, vegetation, structures and weather — built on the same streaming, ground-query and
  AI pipeline as Kaldvik Pass:
  - **Touge Highlands** (Honshu): narrow 8.0 m mountain pass, tight hairpins, a lit 120 m
    tunnel, golden-hour autumn forest.
  - **Alpine Autobahn** (Central Europe): wide 11.4 m highway, fast sweepers, overhead signs
    and a crest bridge, overcast.
  - **Ironport Docks** (North Sea): flat dockyard with authored 90° corners, container stacks,
    warehouses, gantry cranes and quay apron.
  - **Blackpine Forest** (Nordland): endless forest backroads with mixed gravel and tarmac,
    dense broadleaf and pine woods (4.5 km career endurance event).
  - **Northsea Coast** (Vestland): cliff road above the ocean, coastal drop, inlet bridge,
    ocean plane, driving rain.
  - **Neon City** (Metropolis): night-time wet avenues, flat city blocks with lit towers,
    neon signs and right-angle junctions.
- Region-aware terrain height (bank, relief, shoulder flattening, coastal drop, bridges),
  drivable half-widths (4.0–5.7 m vs Kaldvik 4.6 m), corner-specific guardrails, region tree
  builders (pine, broadleaf, mixed, palm), lamp spacing, snow poles only in snow regions,
  start/finish/split gantries and distance signs, and region off-road surfaces.
- `RoadWorld` and `RoadPath` build region stages (`buildRegionPath`) and endless region
  roads (`buildEndlessPath(seed, regionId)`) with deterministic surface mixes. Regional
  buildings, cranes, warehouses, neon signs, ocean water plane and tunnel galleries are
  procedural, disposed with their chunks and work in long-distance streaming.
- AI drivers use the real road half-width per region instead of a fixed lateral limit, so
  they keep clear of barriers on narrow touge roads and use the full lanes on the autobahn.

### Real vehicle setup tuning
- New **RACE SETUP** panel in the garage (six groups, saved per car in `nivorun.setups.v1`):
  **suspension** (soft / stock / stiff), **brake balance** (15 % rear to 15 % front in 7.5 %
  steps around the 62:38 stock split), **steering** (relaxed / stock / quick), **differential**
  (open / limited slip / locked), **tyres** (winter / all-season / sport), **final drive**
  (short / stock / tall).
- Every option feeds the real `VehiclePhysics` simulation: spring and damper rates, roll
  stiffness, brake torque split, steering rate and lock, LSD torque transfer and wheel-speed
  coupling, surface grip modifiers (winter +8 % on snow/ice and −4 % on dry asphalt,
  sport the reverse), and gear ratio multiplier. Stock settings are the exact 6.1 physics.
  AI cars always keep the stock setup, so there is no hidden advantage.
- Unit tests (`tests/tuning.test.ts`) measure the physics effect of every group: braking
  distance, steering yaw, body roll, wheel-speed split and acceleration/top-speed change.

### New vehicle: Nordlys GT-6
- Fourth original car in `src/config/vehicles.ts`: 2027 NORDLYS GT-6 twin-turbo
  straight-six AWD grand tourer (469 hp / 648 Nm, 1440 kg, 7-speed, 54 % front weight),
  unlockable at driver level 5. It reuses the rally-sedan body architecture with its own
  dimensions, paint palette, six-speed-plus-overdrive gearbox, turbo engine audio and
  physics values; door number 88 and Vargen-style plates.
- Locked cars are marked in the garage; selecting one shows an unlock message. A save that
  contains a locked active car falls back to the first available car on load.
- Real handling defects fixed: individual-wheel engine/brake torque split, LSD coupling,
  short/tall final-drive direction corrected so "short" gives stronger acceleration and a
  lower top speed.

### Weather and surface expansion
- Two new weather systems: **Coastal Storm** (rain: 0.78 grip, rain particles, wet sheen,
  wipers active, storm audio, spray) and **Golden Hour** (low warm sun, 1.0 grip, long
  shadows, warm haze). Ten weather presets in total.
- Coast and city roads use wet asphalt, so rain and night races show wet reflections; Kaldvik
  snow, ice and surfaces are unchanged.
- Weather grip already integrates with the real tyre model (`WEATHER_GRIP`), and wipers run
  when snow or rain is active. Surface label in the HUD follows the real surface under the car.

### Career v2, history, unlocks and backups
- Career save format **v2** (`nivorun.career.v1`, version field 2) adds a compact
  **history** list (last 40 runs: event, vehicle, position, time, score, XP, date) while
  keeping all 6.1 fields. v1 saves migrate automatically with a `migratedFrom` marker and
  keep every record.
- **Twelve events** in `EVENT_ORDER`: the six 6.1 events plus **Touge Highlands Sprint**,
  **Autobahn Time Attack** (ghost time trial), **Ironport Docks Sprint**,
  **Blackpine Endurance** (4.5 km endless race), **Northsea Storm Race** (rain) and
  **Neon City Night Race** (worst visibility, top-3 podium). Unlock levels 2–5, 260–560 XP.
- **Vehicle unlock progression** by driver level (GT-6 at level 5); the career/statistics
  screen lists unlocks and real recent run history.
- Backup format **v2** includes chosen setups, accepts v1 and legacy 6.0 career documents,
  reports history-run and setup counts, validates everything before writing and restores
  setups. Future formats, damaged setups and bad fields are rejected with clear messages.

### UI, HUD and presentation
- Events screen shows all twelve events with region, weather and unlock state.
- HUD header, pause menu and results screen now show the real region, event name, mode and
  location for every region (no more "Kaldvik" header in other regions); results kicker and
  location follow the event's region.
- Garage setup panel with live summary, numeric brake-balance stepper and per-car saved state.
- New 7.0 panel styles for event metadata, setup options, history list, unlock list and
  locked car cards; layouts checked at desktop and mobile widths.
- Stats screen lists real recent runs with vehicle, position, time/score and XP.

### QA, documentation and CI
- New unit tests: `tests/tuning.test.ts` (11), `tests/career70.test.ts` (6),
  `tests/regions.test.ts` (9); updated `tests/competition.test.ts` and
  `tests/backup.test.ts`.
- New browser E2E **`e2e/world70.mjs`** (`npm run test:world`): 16 checks covering locked
  GT-6 and events on a fresh save, v1→v2 migration, 12 events UI, 4 cars and 6 setup groups,
  setup changes affecting the preview and persisting, and all six new-region events driven
  in the real simulator with AI, weather grip, wipers, autopilot and streaming, plus a full
  port autopilot race to the result screen with XP, career history, stats and unlock list.
- Existing browser suites updated for twelve events, ten weathers and version 7.0.0, and
  `test:world` added to CI, Deploy and Release workflows.
- Visual QA screenshots for every new region, garage setup, events and stats
  (`shots/70-*.png`); see `docs/VISUAL_QA_REPORT.md` Part J.

## [6.1.0] — 2027-01-01

Release 6.1 is an AI, save-data and UI quality release. It uses the same physics as 6.0: no hidden AI
grip, power or speed values, and no slowed player car.

### AI race balance
- New AI driver core with one shared pipeline for every personality: a curvature-based corner
  planner with a 150 m horizon (4 m steps, gentle bends ignored), a target speed from the real
  vehicle physics (lateral grip, surface friction, weather grip, drivetrain), racing-line offset,
  and pure-pursuit steering with yaw damping.
- Corner speed now follows `8.6 × surface grip × weather grip × personality corner use`, capped by
  the personality top speed and the real engine. Planning and braking react to the road ahead, so
  cars brake before a corner instead of in it.
- New avoidance logic shared by all drivers: side-by-side rule (a car alongside keeps its lane),
  edge-room hold and yield, boxed-in detection with a safe speed cap, safe following gap that
  scales with speed and reaction time, lane-blocked check, and no overtaking in a bend.
- Personalities retuned: Balanced, Aggressive, Technical and Beginner now differ in corner use,
  braking, steering smoothness and damping, look-ahead, lane bias, nitro use and mistake rate.
- Difficulty retuned: Easy / Medium / Hard change pace, planning, corner commitment, mistake rate,
  avoidance margin and reaction time only — never vehicle physics. Difficulty buttons now label
  the pace and mistake multiplier so the values are visible.
- Weather-aware grid roster: road events use the mixed roster; snow and night events use the snow
  roster (no rear-driven car in low-grip events, all four personalities still present).
- AI recovery: flip, road-edge and stuck detection with a bounded reset; mistakes never push a car
  further than the lateral limit.
- Nitro for AI is gated on fuel, speed, target speed and an upcoming straight; the AI throttle is
  cut when drifting or sliding so a slide is caught before it becomes a spin.
- New AI telemetry recorder (`src/game/AITelemetry.ts`): average and maximum speed, average target
  speed, speed error, throttle/brake shares, unnecessary-brake time, corner entry and exit speeds,
  lateral deviation, off-road and stuck time, collisions, recoveries, nitro use, mistakes, road
  progress and finish time. Sampled from the real physics of every AI car in `GameSession`.

### Career, records and saves
- New JSON career backup: **EXPORT BACKUP** downloads `nivorun-backup-YYYYMMDD-HHMMSS.json` with
  career, settings and records; **IMPORT BACKUP** validates the whole file before it writes
  anything, then restores career, settings and records and refreshes the screen.
- Validation rejects broken JSON, oversized files (over 512 KB), unknown files, newer backup
  formats, damaged career fields, negative XP and bad settings/stats, with a clear message. If
  storage fails while writing, the previous save is restored.
- Legacy 6.0 career documents (without the backup wrapper) and old 5.x statistics still import and
  migrate. Event keys `__proto__`, `constructor` and `prototype` are ignored.
- Settings, car configurations and statistics are sanitised on load, so a damaged entry falls back
  to a safe default instead of breaking the menu.
- **RESET STATISTICS** on the Career screen clears the driver record.
- The game version (`src/version.ts`) is shown on the main menu and in Credits; backups record
  `gameVersion`.

### UI and responsive layout
- Main menu: all six entries, the car card and the control hints now fit a 1280 × 720 window; on
  shorter windows the menu scrolls instead of cutting off entries. Mobile menu no longer lets the
  RALLY button overlap the description text.
- Mobile race HUD (390 × 844): race timer fits on one line, the "CP 0/6" progress label no longer
  wraps, and the slip-angle panel is narrower so it stays clear of the speed gauge.
- Garage: customisation chips and showroom camera buttons are larger tap targets (34 px on touch
  screens).
- Events screen: the AI Difficulty field on each event card shows the difficulty that is selected
  now (the value that will be used in the race), not a fixed recommendation.

### Tools and workflow
- `npm run test:ai`: browser AI benchmark (`e2e/aibench.mjs`) with scenarios for Long Distance,
  restart, difficulty ordering, Short Sprint, Technical Mountain, Polar Night and all three
  vehicles; writes `shots/ai61-report.json`.
- `npm run test:career`: career overview, export download, reset, import, invalid-file rejection,
  legacy import and legacy statistics migration (`e2e/career61.mjs`).
- `e2e/visual61.mjs`: 6.1 screenshots and responsive layout checks at 390, 768, 1280 and 1920 px.
- New unit tests: `tests/ai61.test.ts` and `tests/backup.test.ts`.
- New GitHub Actions CI workflow for pull requests, release workflow for `v*.*.*` tags with
  `nivorun-web-v<version>.zip`, `.sha256` and `BUILD_INFO.txt`, Dependabot for npm and GitHub
  Actions, issue templates and a pull request template.

### Known limits
- AI drivers still drive with the same inputs as a player (throttle, brake, steer, lane). On Hard
  the four personalities can still touch in the first corners of a 25–35 s snow event; long races
  spread out normally.
- Headless verification runs on software rendering (SwiftShader), so frame-rate numbers are not
  GPU benchmark results.

## [6.0.0] — 2027-01-01

Release 6.0 adds competitive racing against real AI cars, a ghost car and a career layer on top of
the same rally simulation.

### Added
- **AI opponents (real cars, real physics):** full `VehiclePhysics` bodies with `CarVisual` models
  in the player's Rapier world. They follow the real road (including the endless road in Long
  Distance), read curvature, brake for corners, accelerate on straights, overtake with side
  clearance, avoid cars and recover after mistakes or collisions. Decisions refresh at 10 Hz;
  steering, brake and throttle outputs are smoothed every physics step.
- **Personalities and difficulty:** Balanced, Aggressive, Technical and Beginner; Easy / Medium /
  Hard change planning, corner-speed use, mistake rate, reaction time and avoidance margin only —
  never engine power, grip or any vehicle physics value. Selectable on the Events screen and in
  Settings → Game.
- **Race system:** staggered 6-car grid (player starts P4), 3.2 s countdown with start lights,
  race timer, split checkpoints (Sprint: 6, Long Distance: every 500 m), live position from road
  progress, finish line, full classification with gaps, results screen with objective and rewards,
  and restart.
- **Racing HUD:** position and total cars, checkpoint count, distance remaining, timer, event
  record, progress bar, start-light panel, ghost delta chip and the speed/gear/nitro cluster; it
  adapts to 390 px mobile and the minimal cockpit HUD.
- **Events and career:** six events — Kaldvik Short Sprint, Kaldvik Time Trial, Frozen Lake Drift
  Competition, Nordland Long Distance, Technical Mountain Race, Polar Night Race — with
  objectives, records, XP, rewards and driver levels 1–5. Career save `nivorun.career.v1` keeps
  XP, level, stats and per-event results; solo records stay separate from race results.
- **Time-trial ghost:** records position, rotation, speed and road station at 20 Hz from real
  physics, saves the best clean lap in `nivorun.ghosts.v1`, replays with deterministic timestamp
  interpolation, renders as a translucent ice-blue `CarVisual` with no physics body, shows a
  GHOST ±s chip and can be switched off/on live.
- **Tests and docs:** unit tests for the 6.0 systems, the `e2e/race60.mjs` browser suite and the
  Part H section of `docs/VISUAL_QA_REPORT.md`.

[6.1.0]: https://github.com/Lennart1156/nivorun/compare/v6.0.0...v6.1.0
[6.0.0]: https://github.com/Lennart1156/nivorun/releases/tag/v6.0.0
