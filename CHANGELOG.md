# Changelog

All notable changes to NIVORUN are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Version numbers follow [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.
The version in `package.json`, `src/version.ts`, this file and the git tag `vX.Y.Z` must always match.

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
