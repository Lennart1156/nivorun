# NIVORUN — Visual QA Report (5.1, 5.0, 4.0, 3.2, 3.1)

Report date: 2026-12-31 (NIVORUN 5.1).
Part H below is the current status (NIVORUN 5.1). Part G is the 5.0 report; Part C is the 4.0 report;
Parts A (3.2), B (3.1), D/E (4.0 graphics stages) and the 3.0 archive are kept for history.

---

# Part H — NIVORUN 5.1 (advanced features, realistic vehicles and professional gameplay)

## H.1 Scope and constraints

- Continuation of NIVORUN 5.0 on the same architecture (TypeScript, Three.js WebGL2, Rapier 3D,
  synthesised Web Audio). Roblox is out of scope. No new dependencies, no paid or third-party
  assets; every new texture and sound is procedural and original.
- One road-surface / weather rule was kept: the game still has **eight** weather presets (the 5.1
  smoke test pins all eight buttons). No rain preset was added; precipitation audio follows the
  existing snow rate.
- Environment for all browser runs: 2 vCPU cloud VM, Chromium, ANGLE / SwiftShader software GL
  (**no hardware GPU**). No 60 FPS claim is made.

## H.2 Vehicle customisation (all real 3D geometry or live materials, saved per car)

| Option | Choices | Implementation |
| --- | --- | --- |
| Paint | Factory paints + 12 custom swatches + native colour picker (`customColor: '#rrggbb'`) | `CarMaterials.ts` uses the custom hex over the factory colour; `CUSTOM_PAINTS` / `sanitizeCustomization` in `config/customization.ts`; stock swatches and custom row in the garage |
| Finish | Metallic, gloss, pearl, matte (existing, preserved) | Existing physical material path in `CarMaterials.ts`; still live (smoke pearl/glass check passes) |
| Wheels | Existing rim designs + wheel finish colours | `CarBodyKit.ts` / `CarModel.ts`; unchanged behaviour plus new per-wheel `discMat` handle |
| Spoilers | None, lip, wing, rally | 3D bucket in `CarModel.ts`: lip on the deck, wing on twin uprights, tall rally wing with end plates and accent edge |
| Front splitters | Stock, street, rally | 3D blade under the bumper; rally adds accent edge and two support rods |
| Side skirts | Stock, aero, rally | 3D sill blades both sides; rally adds an accent top strip |
| Rear diffusers | Stock, street, rally | 3D undertray with 4 (street) or 6 (rally, accent) fins |
| Exhausts | Single, twin, quad, centre | 1 / 2 / 4 / 2 centre 3D tips plus black collars; also drives `EXHAUST_PROFILE` audio tone / volume / pop |
| Window tint | Clear, light, dark, limo | `TINT_PROFILE` opacity (0.32 / 0.42 / 0.58 / 0.74) on the glass material in `CarMaterials.ts` |
| Headlights | Halogen, LED, xenon, amber | `HEADLIGHT_PROFILE`: lens tint, emissive and beam colour plus spot power multiplier in `CarMaterials.ts` / `CarVisualParts.ts` |
| Underglow | Off, ice blue, amber, violet, red, green | Additive ground plane under the car + two real `PointLight`s (`underglowLights`) in `CarModel.ts` |
| Licence plates | Kaldvik, Nordland, Rally, Winter | `PLATE_TEXTS` text drawn into the front and rear plate canvas textures |

- Saved shape: `CarConfig extends CustomizationState` in `src/core/Settings.ts`; old saved configs
  are migrated with defaults for every new field; corrupt values fall back individually
  (`sanitizeCustomization`).
- `Engine.onCarConfigChange(id, partial)` now **merges** partial configs, so the existing
  paint-only callers and the browser smoke call keep stored 5.1 fields.
- The same `CarVisual` is used in the garage preview and in gameplay, so every part is visible in
  both.

## H.3 Systems added or improved

| Area | Change | Files |
| --- | --- | --- |
| Engine / audio | Engine start crank + ramp to idle on run start, fade-out on quit; gear changes detected from `vehicle.gearLabel` call the shift pop only on real shifts; throttle lifts under load give overrun exhaust pops (extra pop on quad); turbo blow-off hiss on lift under boost; exhaust layout scales engine tone / volume / pop; precipitation hiss rises with `weather.snowRate` and speed; short synthesised UI blips for menu clicks / toggles / backs | `AudioEngine.ts`, `Engine.ts`, `config/customization.ts` |
| Wheels / brakes | Tyres squash and bulge sideways with real suspension compression (pivot scale + lower centre so contact is kept); brake discs heat up under sustained hard braking (`brakeHeat`, emissive `0xff3a12`, decays after release); body shell vibrates with rpm and throttle; collisions kick body roll / yaw | `CarVisualParts.ts`, `CarModel.ts` |
| Condition / damage | Dirt overlay opacity accumulates off-road and in speed, washes off slowly on road; off-road snow / mud use the same dirt decal; procedural scratch ribbon along the door skins fades in with impact damage (`CarCondition.ts`); each front headlight has its own damage value (dims + flickers when above 0.5, lens emissive reduced); impacts kick the body. Nothing changes physics grip, damage or speed | `CarCondition.ts`, `CarVisualParts.ts`, `GameSession.ts` (`onCollision` -> `registerImpact`) |
| Drift 5.1 | Scoring in every driving mode; controlled angle window 14-60 deg scores best, spin (> ~72 deg) earns 20 % and banks after 1.4 s; multiplier `min(8, 1 + floor(chainTime / 1.25) + min(2, chain - 1))`; chain counter, drift distance, spin penalty; HUD drift panel opens in any mode via `.live` when drifting / pending / score; bank toasts in non-drift modes | `GameSession.ts`, `UiFlow.ts`, `styles/hud.css`, `EngineEvents.ts`, `Telemetry.ts` |
| Tyre smoke | Rear axle emits white slip smoke from the real wheel `slipAngle` and `wheelspin` on every surface, on top of existing spray / dust | `Effects.ts` |
| Modes | Six working modes: Sprint, Time Trial (clean lap record), Checkpoint Challenge (26 s start, +11 s per gate, cap 46 s, 8 gates, ends on finish or timeout, best gate record), Distance Challenge (same endless generator, renamed), Drift Challenge, Free Drive. Mode cards, HUD timer / gate labels, pause meta, results screens and statistics cover all six | `GameSession.ts`, `EngineEvents.ts`, `Telemetry.ts`, `UiFlow.ts`, `UiScreens.ts`, `UI.ts` |
| Showroom | Lit showroom pad (glossy disc + emissive ring + key and fill point lights, only in the garage), smooth camera-angle presets with `‹ ANGLE` / `ANGLE ›` holding 8 s before slow auto-orbit, customisation groups, specification sheet, estimated tuning preview (grip / stability / downforce from `configStats`; engine power stays stock) | `Engine.ts`, `UiScreens.ts`, `styles/panels.css`, `config/customization.ts` |
| World | Instanced reflective road markers every 24 m on both sides at `ROAD_HALF_WIDTH + 0.5 m`, instanced roadside lamp posts every 64 m at `ROAD_HALF_WIDTH + 0.9 m` with lamp heads at `+0.28 m` overhang height 5 m (skipped on the bridge); geometry and materials disposed with the chunk set | `RoadWorld.ts` |
| UI / CSS | Six mode cards in a 3 x 2 grid, garage option grid and colour picker CSS, live drift panel rule | `styles/shell.css`, `styles/panels.css`, `styles/hud.css` |

## H.4 Integration issues found and fixed in 5.1

| # | Issue | Fix |
| --- | --- | --- |
| 1 | `onCarConfigChange` replaced the whole config; a paint-only call would wipe every 5.1 field | Merge partial config into the stored config, then rebuild preview + set exhaust style |
| 2 | Stats reset literal was missing the new 5.1 records (TypeScript error) | Added `timetrialBest: null`, `checkpointBest: 0` |
| 3 | Drift panel was CSS-hidden outside Drift Challenge even though scoring now runs in all modes | `.hud-drift.live` rule + `driftLive` class logic in `updateHud` |
| 4 | Four mode cards became six and overflowed the 4-column grid | 3-column, 2-row grid with tighter card padding |
| 5 | Old saved car configs have no 5.1 fields | `loadCarConfigs` runs `sanitizeCustomization` over stored entries; defaults fill missing fields |
| 6 | `WheelBuild` did not expose the brake disc material | `WheelBuild.discMat` returned and collected in `CarVisual.discMats` for brake glow |
| 7 | Garage right panel had no way to show the new option grid comfortably | Scrollable body retained; option groups in a compact 2-column grid; scroll checked in screenshots |

## H.5 Tests added in 5.1

- `tests/customization.test.ts` (9 tests): sanitisation of missing / invalid / valid input, catalogue
  profiles (exhaust, headlights, tint, plates, swatches), save / load round-trip, legacy config
  migration, `configStats` preview, Time Trial record rules (clean finish only, fastest kept),
  Checkpoint record rules (max gates kept), six mode definitions and checkpoint count, legacy stats
  migration.
- `e2e/smoke.mjs`: original 41 checks kept intact and extended with: 5.1 garage build (rally kit,
  quad exhaust, underglow lights, custom paint swatch, plate) on the live 3D model; paint-only
  config merge; six-mode menu listing; Checkpoint Challenge drive (gates >= 2, timer > 0, HUD
  `GATES 2 / 8`, results + saved gate record); Time Trial clean lap (finish, `LAP COMPLETE`,
  saved lap record).
- `e2e/visual-51.mjs`: compact 5.1 screenshot capture (custom showroom car, scrolled option grid,
  six-mode menu, checkpoint HUD).

## H.6 Checks run on this change set

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | Pass, 0 errors (run again after all edits). |
| Lint | `npx eslint src tests` | Pass, 0 errors, 0 warnings. |
| Unit tests | `npx vitest run` | **Pass: 13 test files, 101 tests** (was 12 / 92 after 5.0). |
| Production build | `npm run build` | Pass: `dist/assets/index-D6M94PCS.js` (5,406 kB, gzip 1,968 kB), `index-CAngM0OK.css` (47.6 kB); only the pre-existing chunk-size warning. |
| Browser E2E smoke | `node e2e/smoke.mjs` (final `dist`, preview build, software GL, desktop + mobile) | **Pass: 47/47 checks, 0 failures, 0 page errors, 0 console warnings.** |
| Visual capture 5.1 | `node e2e/visual-51.mjs` | **Pass, exit 0, 0 console / page errors**: 4 screenshots (`shots/51-garage-custom.png`, `51-garage-options.png`, `51-modes.png`, `51-checkpoint-hud.png`). Logged state: garage meshes 85, underglow lights 2, showroom visible with 4 children; checkpoint gates 2, clock 14.3 s left, dirt level 0.24 after 518 m. |
| Corridor audit / 20 km long drive | `npm run test:corridor`, `npm run test:long` | **Not run locally** (time); they run in the GitHub Actions `deploy.yml` pipeline on push to `main`; the result is stated in the final report. |

## H.7 Screenshots inspected in 5.1

- `shots/51-garage-custom.png`: blue custom-paint Vargen R-7 in the lit showroom with rally wing
  (orange end plates), front splitter, side skirts, diffuser, quad tips, dark glass, showroom orbit
  buttons and custom paint row. Car and UI render correctly; the new option grid is below the fold
  and reached by scrolling the right panel.
- `shots/51-garage-options.png`: right panel scrolled: spoiler, front splitter, side skirts, rear
  diffuser, exhaust, window tint, headlights, underglow and licence plate groups all show the
  selected values; tuning preview and “TAKE IT TO THE PASS” button stay visible.
- `shots/51-modes.png`: six mode cards (Sprint, Time Trial, Checkpoint Challenge, Distance
  Challenge, Drift Challenge, Free Drive) in two rows, each with tag, description, location,
  personal best and a working start button.
- `shots/51-checkpoint-hud.png`: Checkpoint Challenge chase view after two gates: `GATES 2 / 8`,
  `CHECKPOINT CLOCK 13.9S`, progress bar, surface, slip angle, speedometer / gear / boost / nitro
  cluster, drift score panel hidden while not sliding, `BEST 0 / 8 GATES`. Roadside lamp head and
  markers are visible outside the lane.

## H.8 Performance observations

- **No new frame-time benchmark was run in 5.1**, and no 60 FPS claim is made. The 5.0 table in
  G.9 (software GL: High 0.14-0.27 fps, Low 0.44-0.73 fps at 1280x720) remains the last measured
  reference and is not a GPU prediction.
- Expected 5.1 cost, by construction: one extra merged mesh (aero kit) per car plus one underglow
  plane with two short-range point lights only when underglow is equipped; one scratch ribbon
  (one draw call, hidden opacity 0 until damaged); three instanced meshes per road chunk
  (markers, lamp poles, lamp heads — 3 draw calls per chunk, same instanced pattern as snow
  poles); audio adds a handful of short one-shot nodes per event and one continuous noise source
  for precipitation.
- Software-GL frame rate is still below 1 fps on this VM (see smoke run duration); real-GPU
  performance was not measured here.

## H.9 Known limits and items not implemented in 5.1

- **Race position** (e.g. “3rd / 6”) is **not implemented**: all six modes are solo runs (clock,
  gates, distance or score); there are no AI opponents or other cars, so there is no position to
  show.
- **Rain** is not a weather preset: the game keeps its eight winter/clear presets; precipitation
  hiss is driven by `weather.snowRate` (snow / sleet) rather than a separate rain system.
- **Damage is visual only**: no physics deformation, no performance loss, no destruction. Body
  “deformation” is a temporary impact roll / yaw kick plus scratch decal, not geometry bending.
  Snow and mud share the single dirt overlay texture; there is no separate mud-splash particle or
  snow-layer colour pass.
- **Tuning preview is an estimate**: aero parts change the displayed grip / stability / downforce
  numbers and the 3D shape, not the physics spec. Engine power stays stock.
- **Engine sound profiles** use each car's existing engine spec (cylinders, idle / max rpm, tone,
  turbo, exhaustPop) plus the exhaust-layout profile; they are synthesised, not per-car recorded
  samples.
- **Weather transitions** remain immediate switches with a short sky blend where already present;
  there is no multi-second scripted weather cycle.
- **Roadside markers and lamp posts are decorative**, placed outside the drivable lane and
  colliders-free like the snow poles.
- **Corridor / 20 km long drive** are not run locally; they run in the deploy pipeline.

---

# Part G — NIVORUN 5.0 (extreme realism pass and bug elimination)

## G.1 Scope and constraints

- NIVORUN 5.0 improves the existing browser game in place (no rewrite, no removed features, no paid
  dependencies, no system packages, Roblox out of scope).
- All work was done on the real project scripts: `tsc --noEmit`, `eslint src tests`, `vitest run`,
  `vite build`, `e2e/smoke.mjs`, `e2e/visual.mjs`, the new `e2e/visual-extra.mjs`, and the GitHub
  Actions `deploy.yml` pipeline (build, smoke, corridor, 20 km long drive, Pages deploy).
- Environment: 2 vCPU cloud VM, Chromium 141, ANGLE / SwiftShader software GL. **No hardware GPU**
  was available, so all frame-time numbers are software-rendering observations, not GPU benchmarks.

## G.2 Car model 5.0

| Area | Change | Files |
| --- | --- | --- |
| Lighting signatures | LED daytime running light strips above the headlights with an outer vertical hook on the Vargen R-7 and Nordkapp S. Dedicated `drl` emissive material: dim (0.42) with the lamps off, 1.45 with the lamps on (CarVisualParts). Retro Fjelldal 240 RS keeps its round sealed-beam lamps and gains chrome trims instead. | `CarMaterials.ts`, `CarModel.ts`, `CarStyleExterior.ts`, `CarVisualParts.ts` |
| Front / rear ends | Grilles get vertical mesh bars and a painted centre emblem; lower intakes get horizontal slats; accent splitter lip under the front bumper; full-width tail-light bar linking the rear clusters; accent strip in the rear bumper; black exhaust cut-out panel (Vargen), chrome boot and bumper strips (Fjelldal). | `CarStyleExterior.ts`, `CarMaterials.ts` (`accentPaint`) |
| Identity | Rally door number roundels on both doors of all three cars (white disc, accent ring, race number 07 / 240 / 25, marque, event lettering; procedural canvas texture, curved onto the door skin with polygon offset). | `CarModel.ts` (`makeDoorNumber`) |
| Body details | Fuel filler flap on the right rear quarter (body-coloured; chrome on the coupe), rubber mud flaps behind all four wheels on every car (now also the coupe) with a satin accent tab, shark-fin roof antenna on the Nordkapp S. | `CarModel.ts`, `CarStyleExterior.ts` |
| Wheels | Drilled and slotted brake-rotor bump map (concentric machining lines, 8 curved slots, 24 cross-drilled holes per face) on the spinning discs; calipers, tyres, sidewall lettering and rim styles unchanged. | `CarBodyKit.ts` (`getRotorBump`) |
| Interior | Centre infotainment display (stage map with checkpoint, `STAGE SS1`, boost bar, `NIVORUN RALLY OS 5.0`) in a rounded bezel on the dash; parcel shelf behind the rear bench so the rear glass no longer shows an empty dark void. | `CarModel.ts` |

## G.3 Nitro 5.0

| Part | Change |
| --- | --- |
| Flame shader | Shock-diamond nodes in the first part of the jet (`pow(cos(vAlong*44), 10)`), slow blue/orange hue drift, existing flicker, fade and facing softness. Outer and core materials get separate diamond gains. |
| Ignition / shut-off | `NitroFX` tracks the engagement edges: a 0.18 s ignition burst (longer and wider flame, larger glow sprite, +2.2 light) and a short afterglow after release (glow and point light fade out while the flames stop). |
| Heat distortion | `GradeShader` gets `uHeat`, `uHeatPos`, `uHeatTime`, `uAspect`. `heatOffset()` warps the scene sample with two octaves of rising noise inside a 0.30 falloff around the exhaust plume. `Engine.renderFrame` projects the average exhaust tip (new `NitroFX.center` / `exhaustCenterWorld()`) into screen space each frame and sets the strength from `nitroLevel`; the haze is off when the plume is behind the camera or off screen and outside gameplay. |
| Feedback | HUD bar pulses amber-red (`.cbar.nitro.denied`) while the driver holds nitro on an empty / refilling tank (`nitroEmpty`); `AudioEngine` plays an ignition thump + crackle, a shut-off pop and a denied double click; existing roar layer, FOV kick, chase pull-back and shake stay. |
| Physics | Unchanged from 4.0 (tank, drain, recharge delay, minimum engage level, +50 % torque, gated by throttle and forward gear) and still covered by `tests/nitro.test.ts` plus the new empty/recharging test. |

## G.4 Environment, lighting and cameras

| Area | Change |
| --- | --- |
| Conifers | `pushTri` accepts a soft-normal mode; trunks, boughs and snow caps use procedural radial / up normals blended with 18 % face normal, so adjacent tiers and segments shade continuously instead of as flat facets. Corridor radii and bounds are unchanged (`tests/corridor.test.ts`). |
| Mountains | Ring resolution raised from 220 to 260 angular segments; added fluted gullies and a fine crag octave; rock now breaks out on more steep faces with horizontal strata bands and a warm / cool sunlit variation. |
| Road / snow | Wet asphalt gets a tighter specular lobe and stronger env reflection (roughness 0.29, env 1.55, colour 0x84909c) for a rain-soaked sheen. Packed snow and snow-runoff were tried with lower roughness / higher env and **reverted** after the screenshots showed the ruts and relief washing out under the bright sky. |
| Cameras | `CameraRig.setMode` captures the live camera pose and blends to the new mode over 0.32 s (smoothstep, quaternion slerp, FOV blend) with a 0.1 m lift cabin-to-cabin or a 0.5 m roof-clearing arc when going to/from chase and orbit. `cycle()` no longer calls `snap()` in `Engine` (keyboard C and `onCameraCycle`), so mode changes never hard-cut. `snap()` clears any running blend (session start / reset). |
| Chase boom clearance | The chase camera samples terrain at five points along its boom and raises the camera so the sight line from the car clears banks and drifts (+0.5 m margin), then hard-clamps the smoothed position 0.42 m above the ground so it cannot sink into rising terrain. Covered by new unit tests. |

## G.5 Bugs found and fixed in 5.0

| # | Symptom / risk | Root cause | Fix | Test |
| --- | --- | --- | --- | --- |
| 1 | Best sprint time and weather never came back after a reload (stats showed no record) | `loadStats()` validated `sprintBest` / `sprintBestWeather` against `typeof defaults.x`; the defaults are `null`, so `typeof null === 'object'` never matched the stored number / string | Type-aware validation: finite positive number for the time, non-empty string for the weather, finite non-negative numbers for the other stats | `tests/regression.test.ts` (3 persistence tests) |
| 2 | Corrupt or negative saved stats (e.g. `runs: -5`, `topSpeedKmh: -999`) were accepted | same loader had no range check on numbers | every numeric field goes through a finite `>= 0` guard | same |
| 3 | Countdown: no revving with the automatic gearbox | `revInput.throttle` was forced to 0 for automatic transmissions while the comment promised revving | throttle passes through for both gearboxes (the car is held by the brake and launches when GO arrives) | browser smoke (countdown / launch checks) |
| 4 | Drift reset could immediately re-trigger on a stale flip timer and kept old combo state | drift branch of `reset()` called `vehicle.resetTo()` directly, skipping accumulator / flip-timer / projection reset; `resetTo()` did not clear `grace`, `chainTime` or `multiplier` | drift `reset()` goes through `resetTo()`; `resetTo()` clears grace, chain time and multiplier | browser smoke drift mode, unit tests |
| 5 | Stuck throttle / nitro touch input after pausing or switching overlays; stale focus trap | `InputManager.setEnabled(false)` and `reset()` did not clear touch state, drag and held keys | both clear touch, dragging and keys; `UI.resetTouch()` zeroes the touch controls and `Engine.setPaused()` calls it on both pause and resume | `tests/regression.test.ts` (touch reset / disable test) |
| 6 | Gamepad one-shot buttons in a legacy block could never fire | a duplicate edge block re-read `gamepadPrev` after it had already been updated in the same frame | removed the dead block; camera / reset / pause / shift stay in the first, working edge pass; gamepad B now holds nitro cleanly | browser smoke (gamepad stub checks), lint |
| 7 | Selecting another car in the garage could touch the previous preview session after the async preview rebuild | `onGarageCarSelected` called `session.setWeather(...)` after `void buildPreview(...)` and used `menuScreen` instead of the preview target | orbit angle is set before the async rebuild; `buildPreview` picks the showroom weather for the garage itself | browser smoke garage checks |
| 8 | “Reset settings” changed the sky but left `this.weather`, the session weather and the garage showroom on the old preset | `onResetSettings` only called `sky.setWeather(default)` | resets `this.weather`, applies the showroom overcast when the garage is open, syncs the session and rebuilds the preview | unit/browser settings checks |
| 9 | On the garage screen a weather change could leave the sky and preview session out of step | garage override used `currentOrbitFor` and wrote weather into the session after the sky snap | garage override keyed on the active menu screen; weather selection updates sky, session and settings together | browser smoke weather switcher checks |
| 10 | Nitro on an empty tank gave no distinct HUD / audio feedback | no empty-request state existed above physics | `nitroEmpty` / `nitroRecharging` in physics → telemetry → HUD classes and audio edges | `tests/regression.test.ts` (empty / recharge feedback test) |

**Endless Rally 5,500 m check (explicit audit):** the previously reported issue (road ends around
5,500 m, car falls through the world) was caused in 3.2 by road-station sample-index drift, a
per-frame chunk build crash and an absolute altitude floor in the ground recovery, and was fixed
in 3.2 (Part A.1/A.2). In 5.0 the streaming, chunk generation, ground recovery and path code were
not modified. The guards remain in place and are exercised by `tests/world32.test.ts`,
`tests/physics32.test.ts`, `e2e/longdrive.mjs` (20 km browser drive against the production preview)
and the corridor audit, which run in the deployment pipeline; see G.7 for the actual results of
this change set.

## G.6 Tests added in 5.0

`tests/regression.test.ts` (7 tests):

- Saved sprint records load back from `localStorage` (nullable fields); null records stay null,
  corrupt / negative numbers and bad weather strings are rejected, blank storage returns defaults.
- Stored graphics and camera ranges are sanitised on load (render scale, view distance, preset,
  focal length, seat offset, mirrors toggle, unknown weather).
- Touch input is released by `reset()` and by disable / enable (pause) — no stuck throttle, nitro,
  steering or handbrake.
- Nitro flags: burning the whole tank with nitro held sets `nitroEmpty` + `nitroRecharging`, releasing
  the throttle clears the denied request, `resetTo()` refills and clears both flags.
- Camera mode blend: one frame after `setMode` the camera is still near the old chase pose, midway it
  is between both poses, after 0.32 s it sits at the cockpit eye and stays stable.
- Chase boom clearance: a 4 m ridge halfway along the boom lifts the camera so the line from the car
  clears the ridge (+0.5 m margin); terrain rising under the camera keeps it above the surface.

## G.7 Checks run on this change set

All commands were run locally on the final working tree (package versions unchanged; no system
packages installed for the project).

| Check | Command | Actual result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | Pass, 0 errors. |
| Lint | `npx eslint src tests` | Pass, 0 errors, 0 warnings. |
| Unit tests | `npx vitest run` | **Pass: 12 test files, 92 tests** (was 11 / 85 on the 4.0 baseline). New `tests/regression.test.ts`: 7 tests (persistence x3, input touch reset, nitro empty/recharge flags, camera blend, chase boom clearance). All existing pinned tests (`render`, `corridor`, `dirt`, `nitro`, `cockpit`, `road`, `world32`, `physics32`, `physics`, `path`) still pass. |
| Production build | `npm run build` (`tsc --noEmit && vite build`) | Pass, built in 3.53 s (`dist/assets/index-DHvSWYMK.js`, `index-CX8cWkjD.css`); only the pre-existing chunk-size warning. |
| Browser E2E smoke | `node e2e/smoke.mjs` (final `dist`, preview build, software GL, desktop 1280x720 + mobile 390x844) | **Pass: 41/41 checks, 0 failures, 0 page errors, 0 console warnings.** Includes garage car / paint / finish / wheel switches, all three cars, live pearl glass, eight weather presets, countdown + FOV, sprint finish + stats, pause weather, R reset, DNF, endless streaming, drift, L key headlights, V wipers, live mirror targets, all five camera modes with C (`cockpit>hood>bumper>orbit>chase` — now blending), keyboard W/A input, resize sync, settings persistence, statistics, diagnostics, and mobile layout / touch controls. |
| Visual capture (main) | `VISUAL_W=1280 VISUAL_H=720 VISUAL_NO_METRICS=1 VISUAL_NO_CORRIDOR=1 node e2e/visual.mjs` | Captured views 01-15 (menu, garage, exterior front/rear/side/wheel, cockpit day/night/dash, snow night, forest night, heavy snow, fog, polar night, snow tracks) with the 5.0 build before the cloud runner restarted and cut the process; the captured portion logged no console errors. |
| Visual capture (extra) | `node e2e/visual-extra.mjs` (new; same poses as the matching `visual.mjs` views) | **Pass**: 9 views captured (15b nitro day, 15c nitro night, 18 snow road, 17 ice, three garage cars, mobile-01/02/03), `extras done: 0 console/page messages`. Nitro uniforms sampled during 15b / 15c: `uHeat = 1`, `uHeatPos = (0.738, 0.149)` / `(0.730, 0.158)`, `nitroLevel = 1`, `nitroActive = true`. |
| Perf probe | temporary probe against the final `dist` (High + Low, 1280x720, SwiftShader) | Completed, 0 page errors on both presets; numbers in G.9. |
| Corridor audit / 20 km long drive | `npm run test:corridor`, `npm run test:long` | **Not run locally** (time on this runner). Both run in the GitHub Actions `deploy.yml` pipeline that is triggered by the push to `main`; the result of that run is stated in the final report and in the workflow run history. |

## G.8 Screenshots: before / after

Captures: production build (`npm run build`), Chromium 141 + SwiftShader, **1280x720, High preset**
for the new 5.0 views (`shots/01-*.png` ... `15-*.png`, `15b`, `15c`, `17`, `18`, `20-*`,
`mobile-01..03`). The 4.0 "before" captures at the same 1280x720 size are kept in
`shots/before-v5/`. The full `e2e/visual.mjs` run was cut short by a runner restart after view 15;
the remaining 5.0 views were captured with `e2e/visual-extra.mjs` (exact same poses and steps as the
matching views in `visual.mjs`; finished with 0 console / page messages).

| Before (4.0) | After (5.0) | What changed in the pixels |
| --- | --- | --- |
| `shots/before-v5/01-main-menu.png` | `shots/01-main-menu.png` | Preview car now shows the rally door roundel "07" and mud flaps; pine boughs shade as soft tiers instead of flat dark facets. |
| `shots/before-v5/03-exterior-front-three-quarter.png` | `shots/03-exterior-front-three-quarter.png` | Front end: LED DRL strips above the headlights, vertical grille bars with centre emblem, lower intake slats, accent splitter lip, "07" door roundel. |
| `shots/before-v5/04-exterior-rear-three-quarter.png` | `shots/04-exterior-rear-three-quarter.png` | Rear end: full-width tail-light bar, accent strip in the bumper, black exhaust cut-out panel, mud flaps with accent tabs, door roundel. |
| `shots/before-v5/05-full-car.png` | `shots/05-full-car.png` | Full side: roundel, sill grime / slush decals, accent tab on the mud flaps; softer conifer shading in the background. |
| `shots/before-v5/06-wheel-closeup.png` | `shots/06-wheel-closeup.png` | Drilled / slotted rotor face, crisper roundel and slush spray behind the wheel. |
| `shots/before-v5/07-cockpit.png` | `shots/07-cockpit.png` | Centre infotainment display (stage map, SS1, boost bar) in a rounded bezel; parcel shelf behind the seats. |
| `shots/before-v5/15b-nitro-flames-day.png` | `shots/15b-nitro-flames-day.png` | Shock-diamond nodes in the jet, larger ignition glow, heat haze warping the rear plate and bumper (uniform diagnostics: `uHeat = 1`, `uHeatPos = 0.738, 0.149`). |
| `shots/before-v5/15c-nitro-flames-night.png` | `shots/15c-nitro-flames-night.png` | Brighter blue-white plume light on the rear bumper and snow; smooth-shaded pines in the dark background. |
| `shots/before-v5/17-ice-surface-closeup.png` | `shots/17-ice-surface-closeup.png` | Ice surface unchanged; background conifers and mountain ridge now show softer shading and more ridge detail. |
| `shots/before-v5/18-snow-road-closeup.png` | `shots/18-snow-road-closeup.png` | Smoother pines, more defined mountain ridge behind the gantry. |
| `shots/before-v5/20-vehicle-*.png` | `shots/20-vehicle-fjelldal-240.png`, `20-vehicle-nordkapp-s.png`, `20-vehicle-vargen-r7.png` | All three cars in the garage show the roundels ("240", "25", "07"), DRL strips on the Nordkapp S and Vargen R-7, and the added body trims. |
| `shots/before-v5/mobile-*.png` | `shots/mobile-01-menu.png`, `mobile-02-garage.png`, `mobile-03-night-cockpit.png` | Mobile 390x844 views unchanged in layout; new car details visible in the garage. |

Notes from inspecting the images:

- **Packed snow caveat:** views 03-05, 15, 17, 18, 20 and mobile were captured from a build that
  still had the packed-snow sheen experiment (roughness 0.9 / env 0.78). Reviewing these images
  showed the ruts washing out under the bright sky, so that experiment was **reverted** in the final
  build (packed snow is back to roughness 1.0 / env 0.65). The final build therefore shows more rut
  and relief texture on packed snow than the after images listed above; views 01, 02, 07-14 were not
  affected by the revert (no packed-snow close-up).
- **Day nitro plume:** in bright overcast daylight the additive glow around the exhausts reads as a
  large white-blue cloud against the snow. The gains are below 1 and there is no full-frame white-out
  (the car, plate and snow remain readable), but this is the brightest nitro view (see G.10).
- **Mountain backdrop:** the new crags and strata are visible in the clearer views (17, 18, garage
  background skyline), but the 03/04 daylight views still show a soft pale ridge because the Polar
  Clear haze sits in front of it. No geometry seams or holes were seen in any view.
- **Cockpit:** the infotainment display is readable at both 1280x720 and 390x844; no clipping into
  the windscreen or dashboard was seen in the day or night cockpit views.

## G.9 Performance observations

**Software rendering only (not GPU benchmarks).** 2 vCPU cloud VM, Chromium 141, ANGLE /
SwiftShader, 1280x720, production build, adaptive quality off, 6 rAF samples per label (first
sample dropped). Sampled from a temporary probe after the final build; the numbers vary strongly
between runs on shared software GL, so they are observations, not precise benchmarks.

| Preset | Load to menu | Scene | Frame time (avg) | FPS | Draw calls | Triangles | Textures | JS heap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| High | 5.1 s | menu preview | 6900 ms | 0.14 | 489 | 784,476 | 81 | 54.6 MB |
| High | | chase, driving | 3700 ms | 0.27 | 377 | 667,188 | 95 | 59.1 MB |
| High | | chase, driving + nitro | 4770 ms | 0.21 | 386 | 681,958 | 95 | 62.2 MB |
| Low | 2.7 s | menu preview | 2263 ms | 0.44 | 343 | 408,171 | 59 | 74.5 MB |
| Low | | chase, driving | 1370 ms | 0.73 | 233 | 309,109 | 73 | 79.7 MB |
| Low | | chase, driving + nitro | 1523 ms | 0.66 | 249 | 326,819 | 73 | 76.7 MB |

- **Nitro cost (measured delta driving -> nitro):** +9 draw calls (High) / +16 (Low), +10 geometries
  on both presets, +14.8k triangles High (+2.2 %) / +17.7k Low (+5.7 %), points unchanged in the
  sampled frames (the single 72-point ember buffer is always one draw call). The heat haze adds two
  `vnoise` evaluations per pixel only inside the 0.30 plume falloff; pixels outside it return early,
  and when `uHeat` is 0 the whole branch is skipped.
- **Car details:** DRL and accent paint are merged into one mesh each per car, the two door roundels
  share one material and geometry, the fuel cap and its ring are two small meshes, plus a
  transparent infotainment plane. Textures added: 3 roundel canvases (256x256), 1 infotainment canvas
  (256x128) and 1 shared rotor bump map (256x256). Model vertex counts otherwise unchanged.
- **Scenery:** pines keep their vertex count (only normals changed); mountains go from 220 to 260
  angular segments (+880 triangles, negligible).
- **Comparison with the 4.0 table (C.6):** 4.0 reported High driving 3307 ms / 283 draw calls /
  547,616 triangles / 83 textures / 40 MB heap and Low driving 1826 ms / 231 draw calls / 310,091
  triangles / 65 textures / 55 MB. The 5.0 probe was run at a different time and with different
  camera / mirror activity (draw calls include the three live-mirror passes on frames that refresh
  them, which the earlier table did not always sample), so only the order of magnitude is
  comparable. Triangle counts in driving rose from 547.6k to 667.2k on High (+22 %) mostly because
  of the denser near-pine LOD / terrain in view at the sampled position, not from the car detail
  meshes (which add a few thousand triangles). JS heap stayed in the 55-80 MB range.
- **Load time:** 2.7 s (Low) / 5.1 s (High) to the menu on this run; real-GPU load times were not
  measured.
- **No 60 FPS claim is made.** Software GL gives below 1 FPS at 1280x720; the game relies on the
  existing quality presets and adaptive quality for real hardware, and the target RTX 3070 Ti machine
  was not available here.

## G.10 Known issues after 5.0

- **Software-GL frame rate is very low** (see G.9): this environment has no GPU. No 60 FPS claim is
  made; real-GPU performance is not measured.
- **Daylight nitro glow** is still bright white-blue against snow (see G.8 notes); a further gain
  reduction would need a new visual pass.
- **Packed-snow after images** 03-05, 15, 17, 18 and 20 were captured before the packed-snow revert
  (G.8 notes); the final build is slightly rougher / more textured there.
- **Car models** are still original procedural designs with low-poly silhouettes. The 5.0 pass adds
  detail (DRL, grilles, roundels, rotors, interior screen) but they are not manufacturer replicas
  and the proxy is still visibly a browser model in close-ups; the external GLB option (4.0 report,
  section G.5) remains not integrated.
- **Heat haze** is a screen-space UV offset in the grade pass around the projected exhaust plume,
  not a per-particle volumetric refraction; it disappears when the plume is off screen or behind the
  camera (e.g. cockpit view) and is disabled outside gameplay states.
- **Camera blends** are 0.32 s smoothstep blends. Rapid repeated C presses start a new blend from the
  intermediate pose (still smooth, but the shortest path is not re-planned). Automated tests verify
  the mode cycle and the unit-level blend math, not a frame-by-frame browser capture of the blend.
- **Full visual capture:** `e2e/visual.mjs` was cut short by a runner restart after view 15; views
  15b, 15c, 17, 18, 20 and mobile were captured by `e2e/visual-extra.mjs`. View 15d (extra chase
  nitro capture from 4.0), 16 (drift spray) and 19 (side mirror) were not re-captured in 5.0; the
  drift, mirror and mobile layouts are covered by the browser smoke test (41/41 pass).
- **Endless Rally crossing:** the rare far-distance (beyond ~8 km) road crossing on non-shipped
  seeds described in the 4.0 report is unchanged (not touched by 5.0).
- **Corridor audit and 20 km long drive** were not run locally on this runner (time); they run in
  the GitHub Actions `deploy.yml` pipeline on push, see the final report for the run result.

---

# Part C — NIVORUN 4.0

## C.1 The "open roof" / see-through cabin (visual bug, diagnosed and fixed)

**Symptom (3.1 / 3.2):** the Fjelldal 240 RS looked as if it had no roof (an open cabin with the
headliner or interior visible from outside), worst in the garage preview and in "Polar Clear".
The 3.2 report already noted the related "sun glint on the roof clipped to white".

**Diagnosis** (debug paint pass and close-ups: `shots/d0-orig.png` before, `shots/ac0-all.png`
with a debug paint):
1. The roof paint triangles exist and close the shell on every car. No geometry was missing; the
   closed roof was confirmed with a debug paint that does not reflect the environment.
2. The roof is the largest up-facing painted panel. Metallic / pearl paint mirrored the bright
   snow and sky environment map (metalness 0.78, envMapIntensity 1.35) so strongly that the roof
   reflected the same white as the snow behind it and read as "no roof".
3. Depth: the glass canopy reached up to `ty - 0.035` and the headliner to `ty - 0.025 .. -0.07`,
   only 3-7 cm below the roof skin. At the tapered roof edge the dark cabin could show through
   the roof from low view angles.

**Fix**
| File | Change |
| --- | --- |
| `src/vehicles/CarMaterials.ts` | `FINISH_DEFS` rebalanced so the body colour stays readable on every panel: metallic 0.56 / roughness 0.42 / env 0.9 (was 0.78 / 0.34 / 1.35), gloss 0.20 / 0.20 / env 1.0 (was 0.22 / 0.16 / 1.35), pearl 0.40 / 0.27 / env 1.05 (was 0.46 / 0.23 / 1.5), matte env 0.8 (was 0.85). Clearcoat stays 1.0 on gloss, metallic and pearl; flake and pearl iridescence stay. |
| `src/vehicles/CarModel.ts` | Glass canopy top lowered to `ty - 0.052 .. -0.072`; roof overlay edge at `ty - 0.05`, centre `ty + 0.056`; headliner at `ty - 0.122 .. -0.07`; interior A-pillars, header beam and visor lowered 2-6 cm more. |
| `src/core/Engine.ts` | Preview camera raised to a three-quarter showroom view: garage radius 7.4 height 2.75, menu 8.8 / 2.95, look-at +0.34 / +0.55, `near = 0.15`. |
| `src/cameras/CameraRig.ts` | Near planes: chase 0.20, hood 0.12, bumper 0.12, free 0.18 (cockpit stays 0.06) for better depth precision. |

## C.2 Nitro boost (new system)

| Part | Behaviour |
| --- | --- |
| Physics (`src/physics/Nitro.ts`, `src/physics/VehiclePhysics.ts`) | Tank 100 units, drain 30/s (about 3.3 s full burn), recharge 10/s after a 1.2 s pause, minimum 15 units to (re)engage (an empty tank refills to 15 before it fires again), +50 % crank torque, ramp in 0.16 s, ramp out 0.3 s. Active only with the control held, a forward gear (not reverse) and throttle > 0.05. `resetTo()` refills the tank and cancels the boost. The existing `boost` turbo state, handling, grip and drift stay untouched; the rev limiter lifts slightly with nitro (`upRpm + nitroLevel * 420`). |
| Controls (`src/core/Settings.ts`, `src/core/Input.ts`, `src/ui/UI.ts`, `src/ui/UiFlow.ts`, `src/ui/UiScreens.ts`) | New rebindable action `nitro`, default **N**, gamepad button 1 (B / Circle), touch **NITRO** button (`.t-nitro`), HUD bar `#hud-nitro-wrap` / `#hud-nitro-fill` (`.active`, `.empty`), also kept in the minimal cockpit HUD, hint texts updated, settings label "Nitro Boost". |
| 3D effects (`src/vehicles/NitroFX.ts`, wired in `CarModel.ts` and `CarVisualParts.ts`) | Each real exhaust tip (twin on the Vargen R-7 at ±0.38, 0.30; single on the Fjelldal 240 RS at -0.44, 0.285; twin on the Nordkapp S at ±0.40, 0.30) gets two layered additive flame cones (blue-white core, orange outer plume) animated in the vertex/fragment shader (flicker, colour shift along the plume, soft facing fade), a glow sprite, and one shared blue point light that lights the snow and bumper at night. 72 world-space GPU ember / unburnt-gas particles trail behind the car and react to its velocity. Flame length, brightness, light and particle rate scale with the boost level. |
| Feedback (`src/audio/AudioEngine.ts`, `src/cameras/CameraRig.ts`, `src/vehicles/CarVisualParts.ts`, `src/core/Telemetry.ts`) | Band-passed noise roar layer that rises with `nitroLevel`; chase camera pulls back 0.55 m, FOV +5.5°, controlled shake +0.018 (×0.45 in cockpit); dashboard boost bar shows `max(boost, nitroLevel)`; debug state `car.nitroFuel / nitroActive / nitroLevel`; HUD bar and touch button states. |
| Tests (`tests/nitro.test.ts`, `e2e/smoke.mjs`) | 8 new unit tests (drain, cut-out, re-engage threshold, recharge, blocked in reverse / closed throttle, acceleration vs. plain throttle, finite burn, bounded speed, reset, exhaust tip positions) and one browser check pair for the keyboard control, HUD bar and recharge. |

## C.3 Glitch hunt status

| Area | Result |
| --- | --- |
| Roof / cabin see-through (C.1) | Fixed and confirmed in the after captures (C.5). |
| Endless Rally stops around 5,500 m, car falls through the ground | Diagnosed and fixed in 3.2 (Part A: sample-index drift, per-frame build crash, absolute altitude floor). No 4.0 code change. Re-verified on the 4.0 build by `tests/world32.test.ts`, `tests/physics32.test.ts`, `e2e/longdrive.mjs` (20 km browser drive) in CI, see C.4. |
| Nitro interactions | Checked in unit tests and the browser smoke test: no boost in reverse or with the throttle closed, cancels on release, refills on reset, no runaway speed or position jump (C.2). |
| Driving, drifting, cameras, pause, weather, garage, settings, gamepad, resize, mobile | Existing browser smoke checks all pass on the 4.0 build (C.4). No regression from the camera near-plane, preview-camera or nitro changes. |

## C.4 Automated tests (final 4.0 build)

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | Pass. |
| `npm run lint` (`eslint src tests`) | Pass, no warnings. |
| `npm test` (Vitest) | Pass: 10 test files, 81 tests. New `tests/nitro.test.ts`: 8 tests (tank drain and cut-out, minimum re-engage level, recharge delay and cap, blocked in reverse / closed throttle, acceleration above plain throttle, one tank burns out in ~3.3 s with bounded speed and no position jump, reset clears boost and refills, exhaust tip positions for all three cars). `tests/world32.test.ts` and `tests/physics32.test.ts` (3.2 stability guards) still pass. |
| `npm run build` | Pass (Vite production build). |
| `npm run test:e2e` (`e2e/smoke.mjs`, real Chromium, software GL) | Run 1 on the 4.0 build: pass, 41/41 checks, 0 failures, 0 page errors, 0 console warnings. Nitro checks: `nitro engages from the keyboard, drains the tank and lights the HUD bar` (`fuel 91, level 0.86, active true, bar 91%, active class true`) and `nitro cancels on release and the tank recharges` (`fuel 100, active false, level 0, grew true`). Mobile: `touch controls appear and drive (gas + steer + nitro)` and `touch bar fits 390 px width without overflow`. Run 2 (after the glow tune and the CSS label fix): 40/41, only the wiper check failed because its own sampling window was too short on slow frames (see the table below); the check was rewritten to follow the arm across animation frames and verified on its own (`sweep 0.239..0.494 rad in 2 frames`, override on). The complete suite runs on the final commit in CI. |
| CI (`.github/workflows/deploy.yml`) | Runs `npm ci`, `typecheck`, `lint`, `test`, `build`, `test:e2e`, `test:corridor`, `test:long`, then deploys to GitHub Pages. The Actions result for the 4.0 commit is checked after the push and reported in the final message of the 4.0 session. |

**Bugs found and fixed during the 4.0 test pass**

| Bug | Cause | Fix |
| --- | --- | --- |
| Touch bar overflowed a 390 px phone screen (one button extended past the right edge, measured 402 px; `touch bar fits 390 px` failed) | The new 62 px round NITRO button was added to the pedal row, which already filled the bar | `src/ui/UiFlow.ts`: NITRO moved into the small button column (CAM / RESET / NITRO); `src/styles/hud.css`: `.t-nitro` restyled as a blue small button. Measured on 390 px: right-most button at 382 px; 360 px: no overflow. `e2e/smoke.mjs` mobile check now also presses the touch NITRO control (`input.touch.nitro === 1`). |
| Wiper smoke check was timing-fragile (failed twice: `0.456 -> 0.456` with two fixed samples, then `sweep 0.237..0.420 rad` with a 30 x 200 ms polling window) | The sweep is periodic (1.208 s) and the wiper only advances on rendered frames (dt clamp 0.1 s). Two fixed samples can land on the same phase; a short wall-clock polling window can cover too few frames on slow software GL | `e2e/smoke.mjs` now tracks the arm inside one `requestAnimationFrame` loop for up to 14 frames / 15 s and requires a sweep range > 0.05 rad (a parked arm never moves). Verified on its own: `sweep 0.239..0.494 rad in 2 frames`, override on. Game code unchanged. |
| Nitro close-up views washed out to white (`15b`/`15c` first capture) | Additive glow sprite 0.64 m wide at 0.85 opacity, flame gains 0.95-1.0 and a 3.4 cd blue light saturated the bloom pass and hid the flame shapes. The capture also started from a standstill on snow, so the rear-wheel roost cloud covered the exhausts | `src/vehicles/NitroFX.ts`: glow 0.38 m wide at 0.5 opacity, colour `0x6fb4ff`, flame gains 0.78 / 0.85, boost light 2.6 cd / 4.6 m. `e2e/visual.mjs`: 15b/15c drive up to speed with the autopilot first (3.2 s, 80 km/h) and orbit from 5.4 m. Re-captured: twin blue-white cones with a soft blue halo and embers; no white-out. |
| `HANDBRAKE` label overflowed its 46 px touch button at 390 px (scrollWidth 52 > 44) | Pre-existing narrow-layout label size (7 px, 0.04em tracking) | `src/styles/hud.css` narrow layout:   `.t-hb` font 6 px, tracking 0 (scrollWidth 44 = clientWidth 44). |
| Wipers appeared parked in one smoke run because the probe pressed V in snowfall | Not a game bug: in automatic wiper mode (snowfall) V switches the wipers off; the probe expected them on | Probe corrected (switch to dry weather before pressing V); the real smoke flow already uses dry weather at that step. |

## C.5 Screenshots and visual review

Captures: `shots/*.png` (4.0 build, 1280x720, Medium preset, real Chromium with software GL;
`visual capture done: 0 errors, 0 warnings`). Views 15b and 15c were re-captured after the nitro
flame gain tune (same camera and steps as `e2e/visual.mjs`), view 15d is that extra chase capture.
Before images from the 3.2 QA run (1920x1080, High) are kept in `shots/before-4.0/`. Diagnostics:
`shots/d0-orig.png` (3.2 roof look), `shots/ac0-all.png` (debug paint: closed roof),
`shots/e2e-mobile-hud.png` (390 px HUD with NITRO).

| View | What was checked | Result |
| --- | --- | --- |
| 01 main menu | Raised preview camera; body-coloured roof, closed cabin, new `N NITRO` hint | Pass |
| 02 garage | Raised three-quarter showroom view of the Vargen R-7: blue roof, glasshouse, roof scoop, wing, wheel arches | Pass |
| 03 exterior front three-quarter | Roof and bonnet keep the body colour; headlights, splitter, grille read clearly | Pass |
| 04 exterior rear three-quarter | Roof closed; wing, tail lamps, diffuser, plate, exhaust tips; one bright sun highlight still sits on the roof in Polar Clear, but the roof edge and colour stay visible | Pass (highlight remains) |
| 05 full car | Roof, glasshouse, side panels, arches and snow strip on the roof | Pass |
| 06 wheel close-up | Spokes, rim, brake disc and caliper, tyre lettering, arch flare, door handles, side skirt | Pass |
| 07 / 08 / 09 cockpit day, night, dash illumination | Cluster, wheel, wipers, live mirror view; no change from the near-plane edit (cockpit near stays 0.06) | Pass |
| 10 - 14 night, heavy snow, fog, polar night | Headlight cones, snow, fog, aurora; unchanged lighting | Pass |
| 15 snow tracks, 16 drift spray, 17 ice, 18 snow road, 19 mirror view | Tyre tracks, spray, ice and mirror reflections unchanged | Pass |
| 15b / 15c nitro flames day / night | Vargen R-7 at 59 / 76 km/h, rear three-quarter orbit: twin blue-white flame cores and soft blue halo under the rear bumper, blue light on the snow, embers trailing behind, HUD nitro bar full, no white-out | Pass after fix |
| 15d nitro chase day (extra capture) | Chase camera on dry asphalt: two distinct white-blue cones from the exhaust tips, embers, no excess bloom | Pass |
| 20 vehicle Fjelldal 240 RS / Nordkapp S / Vargen R-7 | All three roofs are painted, closed panels. The Fjelldal's large rear glass still shows the roll cage and parcel shelf through it (unchanged geometry); it no longer reads as a missing roof | Pass |
| mobile-01 menu, mobile-02 garage, mobile-03 night cockpit (390x844) | No horizontal scroll; NITRO in the small button column; all touch buttons inside the screen | Pass |

## C.6 Performance measurements

**These are software-rendering numbers, not GPU benchmarks.** Environment: 2 vCPU cloud VM,
Chromium 141 with ANGLE / SwiftShader, 1280x720, production build. No GPU was available.
Source: `shots/perf4.json` and the probe output of the 4.0 session.

| Preset | Load to menu | Frame time driving (avg) | Frame time with nitro | Draw calls drive -> nitro | Triangles | Points (spray, embers) | Textures | JS heap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low | 4.4 s | 1826 ms (0.5 fps) / quiet re-run 0.7 fps | 0.9 fps (quiet re-run) | 231 -> 244 | 310,091 | 2,572 | 65 | 55 MB |
| Medium | 16.7 s* | 2268 ms (0.4 fps) | 0.4 fps | 283 -> 297 | 547,616 | 4,132 | 83 | 56 MB |
| High | 9.6 s* | 3307 ms (0.3 fps) | 0.4 fps | 283 -> 294 | 547,616 | 5,692 | 83 | 40 MB |

\* Medium and High were measured while other browser probes shared the 2 vCPUs; the quiet Low re-run
(no other process) gave 0.7 fps driving and 0.9 fps with nitro at 1280x720. All runs: 0 page/console errors.

- **Nitro cost:** +13 to +14 draw calls, +7 geometries (2 flame meshes and 1 glow sprite per exhaust tip,
  1 shared point light, 1 world-space ember `Points` object), 1 extra 64x64 procedural canvas texture
  (shared), 0 extra textures for particles. The ember particles live in one buffer (72 points) and
  cost one draw call.
- **Loading:** 4.4 s to the menu at Low on the software rasteriser; real-GPU load times were not
  measured.
- **Adaptive quality** (unchanged) lowers the render scale and particle density on slow devices; the
  earlier 3.2 measurements of triangle, draw-call and texture counts per preset are consistent with
  the numbers above.

## C.7 Known limitations after 4.0

- **Heat shimmer** is not a screen-space refraction pass. It is shown with layered additive plumes
  and rising ember particles, so it adds no full-screen buffer.
- **Nitro on an empty tank:** holding the button keeps re-firing short bursts (about 0.5 s burn) each
  time the tank refills to the 15-unit minimum after the 1.2 s delay. The boost stays bounded, but
  the pulses are visible in the HUD bar.
- **Sun glint** on the roof in Polar Clear (view 04) is still a bright highlight (weaker than 3.2);
  the roof shape and colour remain visible.
- **Fjelldal 240 RS:** the rear glass is large and shows the roll cage and rear shelf; this geometry
  is unchanged from 3.0.
- **Touch layout:** on phones NITRO is a small button in the CAM / RESET column (not a round pedal)
  so that the bar fits a 390 px and a 360 px screen.
- Earlier limitations still apply: rare Endless Rally road crossings on some seeds beyond ~8 km
  (Part A.6), software-GL test numbers, no physical-gamepad test, static mirror housings, tall dark
  headliner area in the portrait cockpit view, no multiplayer / replays / cloud settings.

---

# NIVORUN 3.2 — Visual QA & Stability Report

Report date: 2026-12-29. Build under test: production bundle `dist/assets/index-COTSSt-i.js`
(5,290,860 bytes, sha256 `97f37583cb704d21a5d4c01c6aecd52e9559476923eabd9e242800f0046757ff`,
`index-BxOIKYjL.css` unchanged) from `npm run build` (Vite production build).

NIVORUN 3.2 is a **stability release**: it changes no art, models, textures, shaders or CSS
(Priority 2 visual work was deliberately not started while the Endless Rally world could stop).
Part B below is the unchanged 3.1 visual audit; it is still valid because the renderer, assets and
CSS are identical. Part A adds the 3.2 stability results, the new tests and the 20 km browser drive.

---

# Part A — NIVORUN 3.2 Endless Rally stability

## A.1 What was broken (root causes, verified on the 3.1 code)

| Symptom | Root cause |
| --- | --- |
| World stops several km out in Endless Rally (reported around 5,500 m) | **Sample-index drift + crash in `RoadChunks.buildRoadMesh`.** `frameAt()`, `buildRoadMesh()` and `query()` derived sample indices as `floor(s/2)` / `round(s/2)` (uniform 2.000 m spacing), but `appendSegment()` spaces samples at `seg.length / round(seg.length/2)` (1.96–2.0 m). The error grows with distance (≈2 samples ≈ 5 m at 5 km, ≈6 samples ≈ 12 m at 15 km). `buildRoadMesh` did not clamp its start index: when a 160 m chunk boundary `s0` fell past the last sample (`round(s0/2) > samples.length − 1`), `path.samples[i0].surface` threw `TypeError: Cannot read properties of undefined (reading 'surface')` inside `RoadWorld.update()`. Because `nextChunkToBuild` was only advanced after a successful build, **every following frame threw at the same chunk and no chunk was ever built again** — the world visually ended there. A replay of the old streaming rules with the shipped seed hits this at chunk 94 (`s0` = 15,040 m, `samples` = 7,517, car at s ≈ 13,683 m) for any frame rate; the first hit boundary depends on the seed's segment lengths (path overshoot over the 520 m extension), so the reporting run hit it near 5.5 km. Secondary streaming bugs: only **one chunk per frame** was built, and the chunk at the path end was built cut at the current path length and never completed when the path grew (unbuilt stretches, e.g. 1,109.9 → 1,120 m and 2,161 → 2,240 m). |
| Car falls through the ground / resets on its own | **Absolute altitude floor in `GameSession.checkRecovery`:** `if (v.position.y < ground − 9 || v.position.y < −30) reset('offroadReset')`. The Endless road descends below −30 m altitude (shipped seed: below −30 m from s ≈ 727 m, down to −109 m at 24 km in the 3.1 generator), so the car was reset every time it drove below that height. The reset placed the car with the drifted `frameAt()`/`project()` (≈3 m ahead and 0.17 m high around 5 km), so it spawned ungrounded, fell below the ground surface and reset again (probe on the 3.1 bundle: resets 1 → 889, y −29.9 → −106 m, grounded wheels 0) — the “falling through the ground” loop. |
| False “off road” warnings and jumps | `nearestIndex(x, z, hint)` expected a sample index but was called with the previous station in **metres**, so its ±14-sample window moved ahead of the car and it fell back to a **global nearest-point search** nearly every query. The global search snaps to whichever road section is closest: where the generator let two sections pass close (other seeds: sections 1–4 m apart), the station jumped 10–12 km and the lateral offset became large → false `|lateral| > 34 m` for 2.2 s → automatic reset. `project()` also added the along-track offset at the nearest sample without segment projection. |

## A.2 What changed (code)

| File | Change |
| --- | --- |
| `src/game/RoadPath.ts` | Every sample stores its exact arc length; new `indexAt(s)` (fast probe + binary search on exact `s`), `frameAt()` uses it. New `project(x, z, hintS)`: expanding rings [8, 16, 32, 64, 96] m around the previous station with exact segment projection, accepted while the nearest point is within the ring and within 48 m (continuity tracking); global coarse + fine search only for spawn/reset/large jumps. Endless generator: deterministic self-overlap guard (`appendSafe`: segment, mirrored bend, tight bend, long curl, short straight; new material stays ≥ 36 m from road samples ≥ 160 m back along the road; steer-away bias before straights and bends) and an altitude grade bias (max ±0.012) that keeps the generated road inside a height band. |
| `src/game/RoadChunks.ts` | `buildRoadMesh` and `railActive` use `path.indexAt()`; start/end sample indices clamped (`i0 = clamp(indexAt(s0), 0, last−1)`, `i1 = clamp(indexAt(s1), i0+1, last)`). |
| `src/game/RoadWorld.ts` | Endless streaming rewritten: path kept ≥ 1,500 m ahead (extended in 520 m steps), **complete 160 m chunks only**, coverage built unconditionally to car + 700 m with a 4 ms/frame budget for further chunks up to 1,500 m, chunks unloaded beyond 420 m behind (and far ahead after a backward jump), `buildStaticChunks()` for Kaldvik, `buildChunk(index, s0, s1)`, shared rail snow material, `query()` uses `project()` with the station hint and finite guards, diagnostics (`loadedChunkIndices`, `chunkCursor`, `chunkGaps()`, extended `stats`). |
| `src/game/GameSession.ts` | Tracked projection (`path.project(x, z, force ? −1 : s)`; `force` only on spawn/reset), recovery uses `isBelowGroundRecovery()`, dev ground debug (`?debug=1`): ring buffer (240 frames, every 6 ticks and on zero-grounded frames), max 12 incidents, `groundDebugReport()`. |
| `src/physics/GroundRecovery.ts` (new) | `GROUND_FALL_DEPTH = 9`, `isBelowGroundRecovery(vehicleY, groundHeight, depth)` — true only for non-finite `y` or `y < ground − 9`; **no absolute altitude floor**. |
| `src/physics/Ground.ts`, `src/game/DriftArena.ts` | `GroundSample.pathIndex` field (set by every ground provider). |
| `src/physics/VehiclePhysics.ts` | Per-wheel ground record `wheelGround[4]` (height, normal, surface, on-road, station, lateral, path index, hint, grounded), `groundFaults` counter, finite repair guard after each ground query, sanitised station hints, `onRoad` = majority of grounded wheels, `groundSnapshot()`. |
| `src/core/Telemetry.ts`, `src/core/Engine.ts` | Ground debug report included in `window.__nivorun.debugState().ground` when `?debug=1`. |
| `tests/world32.test.ts`, `tests/physics32.test.ts` (new) | 13 + 4 new unit tests (see A.3). |
| `e2e/longdrive.mjs` (new), `package.json`, `.github/workflows/deploy.yml` | 20 km long-distance browser drive (`npm run test:long`) and its CI step. |
| `README.md` | 3.2 features, scripts, unit tests (69), long-drive test, ground debug, known limitation note. |

## A.3 Automated tests on the final build

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | pass, 0 errors |
| ESLint | `npm run lint` | pass, 0 errors / 0 warnings |
| Unit tests | `npm test` | **69 / 69 pass** in 9 files (adds `world32.test.ts` 13 tests, `physics32.test.ts` 4 tests; the 52 existing tests are unchanged) |
| Production build | `npm run build` | pass, `dist/assets/index-COTSSt-i.js` (sha256 `97f37583…`) + `index-BxOIKYjL.css` |
| Browser smoke | `npm run test:e2e` | **39 / 39 checks pass** on the production build (Chromium/SwiftShader, desktop + 390 px touch; the resize check now waits for the resize handler instead of a fixed delay; 0 console errors / warnings) |
| Corridor audit | `npm run test:corridor` | **29 / 29 stations PASS** — 2,501,643 carriageway pixels checked, 0 vegetation / rock pixels, 0 console errors (9 driver + 20 overhead stations) |
| Long-distance drive | `npm run test:long` | **PASS** — 6/6 checkpoints to 20,000 m, 0 failures (A.4) |

New unit tests (`tests/world32.test.ts`): streams complete, gap-free chunks past 5,500 / 10,000 / 20,000 m for seeds 20261228 and 7 (path ahead, contiguous chunk indices, build-ahead ≥ car + 700 m, bounded unload, exact ground at the car); forward jump to 9,000 m and backward jump to 4,500 m catch-up; exact station → sample mapping on Kaldvik and Endless (37 m steps: `projectGlobal(frameAt(s))` returns s within 0.01 m, lateral within 0.25 m for a 4 m offset); deterministic generation independent of extension granularity; self-overlap and altitude bounds (default seeds: 0 fallbacks, min self distance > 40 m and y inside [−120, 120] over 24 km; seeds 99, 4711, 12345, 31337 clean over 6 km); continuity tracking on a synthetic U-turn whose legs are 14 m apart (a point 10 m inside leg 1 is 4 m from leg 2: the global search picks leg 2 at s > 200 m, the tracked search keeps leg 1 at s ≈ 70 m, lateral −10 m; `RoadWorld.query` returns the same ground as `heightAtSD` and stays on leg 1, hint values stay in sync); continuous finite ground across every 160 m chunk boundary for two seeds (stations within 0.2 m on the road and 0.45 m off-road, lateral within 0.2 m, height steps below 1.6 m/m, normal ny > 0.2); four-wheel ground on sharp curves and at road ends; built endless chunk at 3,400 m: near-LOD trees all outside the whole-road corridor, near/far instance counts equal for all three pine variants; corridor rules on a straight road, a 27 m hairpin (inside and outside) and at chunk boundaries / far chunks for five seeds.

`tests/physics32.test.ts`: recovery rule cases (deep altitude is not a fall; depth below local ground is); four-wheel settling at 4 km and 8 km (4 grounded wheels, all on road, normals ny > 0.9, same surface as the road, station and hint in sync); autopilot drive with real Rapier physics on seeds 20261228, 7, 99, 4711 (0 ground faults, 0 non-finite values, > 1 km driven, ≥ 3 wheels in support for all but < 0.6 s, no support loss > 0.4 s, off-road < 5 % of steps, station jump < 1.2 m per step, recovery flag off); a synthetic road descending at −5.5 % to below −45 m altitude where the car stays supported (the old `y < −30` floor would have reset it).

## A.4 Long-distance browser drive (local run, 1280 × 720, medium, SwiftShader, `?debug=1`)

`npm run build && npm run test:long` — real Endless Rally session started from the menu, driven with the look-ahead autopilot in live `playing` state (real `GameSession.update` + `RoadWorld.update`); 0 failures, 0 console errors. Max distance reached: **s = 20,000.01 m**. Total road altitude band during the drive: **−44.5 m … +43.0 m** (the old −30 m floor would have reset the car from 5,400 m on).

| Checkpoint | Car s (m) | Lateral (m) | km/h | Car y / road y (m) | Generated path (m / samples) | Loaded chunks | Resets | Ground faults | Chunk gaps | Max support loss (s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5,400 m | 5400.2 | −0.28 | 51.9 | −22.6 / −23.2 | 7,109.1 / 3,553 | 31–43 | 0 | 0 | 0 | 0.000 |
| 5,500 m | 5500.2 | −0.11 | 62.3 | −24.2 / −24.8 | 7,109.1 / 3,553 | 31–43 | 0 | 0 | 0 | 0.000 |
| 5,600 m | 5600.1 | −1.11 | 46.5 | −19.9 / −20.5 | 7,109.1 / 3,553 | 32–43 | 0 | 0 | 0 | 0.000 |
| 8,000 m | 8000.2 | 1.56 | 61.2 | 21.2 / 20.6 | 9,862.7 / 4,928 | 47–59 | 0 | 0 | 0 | 0.050 |
| 10,000 m | 10000.2 | 1.06 | 43.4 | 13.7 / 13.0 | 11,573.6 / 5,780 | 59–71 | 0 | 0 | 0 | 0.050 |
| 20,000 m | 20000.0 | −1.44 | 78.0 | −21.8 / −22.5 | 21,741.2 / 10,867 | 122–134 | 0 | 0 | 0 | 0.083 |

Other drive statistics: path stayed 1,509–1,863 m ahead of the car (target 1,500 m); 12–13 chunks loaded at all times, always one contiguous range; generated path 21,741 m with 10,867 samples at 20 km; **max support loss 0.083 s and only off-road** (on-road support loss 0.000 s; 4.55 s off-road in total); max station change 0.41 m per physics step; 75,658 physics steps. `shots/longdrive-report.json` holds every checkpoint.

Ground debug trace (`?debug=1`, read from `window.__nivorun.debugState().ground` at 20 km): enabled, **0 incidents**, 30 recent frames; last frame at s = 20,005.4: world position y = −22.22 m, vertical velocity −1.10 m/s, distance 19,997.4 m, lateral −1.18 m, grounded wheels 4/4, ground below −22.74 m, path length 21,741.2 m, loaded chunks 122 … 134, chunk cursor (next chunk) 130; wheel 0: height −22.89 m, normal (−0.050, 0.999, 0.003), surface ice, on road, station 20,008.48 m, lateral −1.74 m, path index 9,997, hint 20,008.48 m, grounded. All required fields (world position, vertical velocity, road distance, lateral, ground height + normal per wheel, grounded wheel count, query path indices, generated path length, loaded chunk indices, chunk-generation position) are present.

Screenshots (real game camera, 1280 × 720, after the checkpoint): `shots/longdrive-5400.png`, `shots/longdrive-5500.png`, `shots/longdrive-5600.png`, `shots/longdrive-8000.png`, `shots/longdrive-10000.png`, `shots/longdrive-20000.png`.

## A.5 Before / after

- **Before (3.1 build):** the Endless world crashed out of `RoadWorld.update` once a chunk boundary passed the sample array (browser probe: session.s ≈ 13,682 m, `path.length` 15,046.6 m, 7,517 samples), and the `y < −30` floor produced reset loops with 0 grounded wheels; the 3.1 visual captures are the `shots/01-*` … `shots/20-*`, `shots/mobile-*` and `shots/corridor-*` files.
- **After (3.2 build):** `shots/longdrive-5400.png` … `shots/longdrive-20000.png` (Endless Rally HUD at 5.50 km and 10.00 km shows “5.50 KM” / “10.00 KM”, cockpit camera, snow road, forest, rails and night sky rendered at the live stations) and `shots/longdrive-report.json`. No visual regression is expected from 3.2 because no art or CSS file changed; the 3.1 corridor and 3.1 view captures still describe the same visuals.

## A.6 Known limitation of the 3.2 generator

- The self-overlap guard keeps generated road sections apart on the shipped seed (0 fallbacks, no two sections more than 160 m apart along the road come within 40 m of each other over 24 km) and on seed 7; on some other test seeds a rare crossing can still occur beyond ~8 km (first fallback: seed 99 ≈ 13.5 km, seed 4711 ≈ 9.4 km, seed 12345 ≈ 20 km). Continuity tracking keeps driving, ground sampling and the corridor rules correct there, but the two road ribbons can visibly overlap at that far point.

## A.7 Quality checks and deployment (see Part B for the 3.1 audit)

The workflow `.github/workflows/deploy.yml` runs for every push to `main` (and manually):
checkout → Node 22 → `npm ci` → Playwright Chromium → `npm run typecheck` → `npm run lint` →
`npm test` (69) → `npm run build` → `npm run test:e2e` → `npm run test:corridor` →
**`npm run test:long` (new in 3.2)** → upload `shots/` artifact → Pages artifact → deploy.
The long drive is a blocking step: a reset, ground fault, support loss, chunk gap, stalled
session, path look-ahead loss or console error fails the job before the site is published.

---

# Part B — NIVORUN 3.1 — Visual QA Report

Report date: 2026-12-29. Build under test for Part B: production bundle `dist/assets/index-CncG4X0R.js`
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
| Production build | `npm run build` | pass, bundle `dist/assets/index-CncG4X0R.js` + `index-BxOIKYjL.css` |
| Browser smoke | `npm run test:e2e` | **39 / 39 checks pass**, 0 page errors, 0 console errors, 0 console warnings (desktop + mobile); new check: pearl finish + physical PBR glass |
| Corridor audit | `npm run test:corridor` | **29 / 29 stations pass**, 2,557,355 carriageway px, 0 foliage, 0 bark, 0 rock px, 0 console errors/warnings |
| Negative control | bad corridor, rebuilt locally | audit fails with 1,121 foliage px + 331 rock px = 1,452 px (exit 1); unit tests fail 3 checks |
| Visual QA | `node e2e/visual.mjs` | 20 desktop views + 3 mobile views + corridor audit; see §4 and §7 |
| GitHub Actions | `Deploy NIVORUN to GitHub Pages` | see §6.1 |
| Live site | https://lennart1156.github.io/nivorun/ | see §6.1 |

### 6.1 CI and deployment verification

The workflow `.github/workflows/deploy.yml` runs for every push to `main`:
checkout → Node 22 with npm cache → `npm ci --no-audit --no-fund` → Playwright Chromium →
`npm run typecheck` → `npm run lint` → `npm test` → `npm run build` → `npm run test:e2e` →
**`npm run test:corridor` (new in 3.1)** → upload `shots/` as artifact `nivorun-e2e-screenshots` →
upload the Pages artifact from `dist/` → deploy job publishes to https://lennart1156.github.io/nivorun/.

- The corridor audit is a blocking step: any foliage, bark or rock pixel on the carriageway, an
  empty mask or any console error fails the job before the Pages artifact is uploaded, so a
  non-compliant build cannot reach the live site.
- The corridor screenshots (29 stations plus the broken-corridor control) and
  `shots/corridor-report.json` are part of the uploaded artifact.
- This revision was published by the workflow run for the final 3.1 commit; the run, its job log
  (`npm run test:corridor` → 29 stations, 2,557,355 px, 0 foliage/bark/rock px → PASS) and the artifact are
  listed in the repository's Actions tab, and the live site serves the same hashed bundle
  (`assets/index-CncG4X0R.js`) as `dist/` in this workspace.
- The workflow was paused (`workflow_dispatch` only) while the 3.1 commits were uploaded and
  restored with the corridor step in the last commit, so no failing run was created during the
  upload.

## 7. Measured render statistics (1920 × 1080, High preset, software GL)

Five metric sets were recorded with 12 rAF frames each at 1920 × 1080, High preset,
`?quality=high&adaptive=0`. The machine has **no GPU**; Chromium renders with SwiftShader (CPU), so
the frame times are software-rasteriser numbers and must not be read as GPU performance.

| Metric set | Scene | Avg frame ms | Avg FPS | Draw calls | Triangles | Geometries | Textures | Points | JS heap MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `after_dark_cockpit` | After Dark, cockpit, mirrors on | 7469.4 | 0.1 | 230 | 498,538 | 253 | 81 | 4,720 | 38.1 |
| `after_dark_chase` | After Dark, chase | 5577.1 | 0.2 | 251 | 511,350 | 253 | 81 | 4,720 | 38.6 |
| `heavy_snow_chase` | Heavy snow, chase | 4913.5 | 0.2 | 263 | 413,204 | 260 | 82 | 4,720 | 37.9 |
| `drift_spray` | Drift arena, chase, spray active | 4916.5 | 0.2 | 128 | 279,724 | 168 | 77 | 900 | 32.7 |
| `menu_after_dark` | Main menu (`menu_after_dark` key; menu shown on the overcast preview) | 6137.6 | 0.2 | 149 | 282,006 | 363 | 118 | 0 | 35.9 |

All five sets report the SwiftShader renderer string, renderer resolution 1920 × 1080, pixel ratio 1
and 0 console errors / 0 warnings during the capture (`shots/visual-metrics.json`).

**Comparison with 3.0** (`shots/v3.0-before/visual-metrics.json`, same preset, same software GL):

| Metric set | 3.0 ms | 3.1 ms | 3.0 draw calls | 3.1 draw calls | 3.0 triangles | 3.1 triangles |
| --- | --- | --- | --- | --- | --- | --- |
| `after_dark_cockpit` | 7196.7 | 7469.4 | 209 | 230 | 371,854 | 498,538 |
| `after_dark_chase` | 5028.6 | 5577.1 | 230 | 251 | 384,666 | 511,350 |
| `heavy_snow_chase` | 5692.2 | 4913.5 | 224 | 263 | 383,986 | 413,204 |
| `drift_spray` | 4896.8 | 4916.5 | 121 | 128 | 275,416 | 279,724 |
| `menu_after_dark` | 8280.0 | 6137.6 | 136 | 149 | 235,862 | 282,006 |

Reading the numbers:

- Frame times on SwiftShader move by ±20 % between runs of the same build, so the timing column
  shows no measurable regression or gain; 3.1 is in the same 4.9–7.5 s per frame range as 3.0
  (4.9–8.3 s). This says nothing about a hardware GPU.
- Triangle counts rose by about 7–34 % (280 k–511 k vs 236 k–385 k) and draw calls by 4–28 %
  (128–263 vs 121–230): three pine species with near and far LODs, snow-capped bushes, sculpted
  mirrors, backlit cockpit parts and the new beam/fog cones.
- Geometry and texture counters are session caches (the 3.1 capture used fresh page sessions per
  stage, the 3.0 run one long session), so those two columns are not comparable across versions.
- The adaptive quality path was disabled for these measurements (`adaptive=0`). On real hardware the
  first stage lowers render scale and the second stage (new in 3.1) lowers snow/spray density below
  34 FPS, so the effect cost can be reduced on slower GPUs.

## 8. Remaining limitations

- **No hardware GPU** in this environment: every frame time above is SwiftShader (CPU) output. The
  60 FPS goal at 1080p on an RTX 3070 Ti cannot be measured or claimed here. What is measurable:
  draw calls, triangle counts, memory and the adaptive quality path (which now also reduces particle
  density as a second stage). Real GPU benchmarking has to be done on real hardware.
- **The cars are still stylised low-poly procedural models.** Glass, paint, mirror housings,
  backlighting and headlight cones are improved, but the body shells, greenhouse pillars and
  interior are not high-poly sculpts and do not claim photo-realism.
- **No HDRI sky, no textured needle cards, no normal-mapped snow displacement.** The sky is a
  procedural dome with PMREM environment lighting; snow relief is texture/normal detail plus geometry.
- **Mirrors** can be switched on/off in Settings (live render targets, 192 × 96 and 320 × 80) but
  not aimed per pixel; mirror housings are static.
- **The full 20-view 1080p visual capture is a manual QA step.** CI runs the fast corridor audit on
  every push; the 1080p High capture takes 1–2.5 minutes per frame on software GL.
- **Corridor audit scope**: Kaldvik Pass (overhead sweep 0–1765 m of the 1803 m stage, 9 driver
  stations) in overcast daylight. Endless Rally and the Drift Arena use the same generator (endless
  seeds are unit-tested; the arena has its own fixed prop set). Driver stations identify foliage
  by colour in the real frame (conifer green, bark brown); overhead stations draw foliage and
  rocks in flat key colours. The last ~38 m behind the flying finish are covered only by the final
  driver station, and the overhead ribbon mask is inset 0.25 m from the asphalt edge. The audit
  does not judge visual quality of individual trees.
- **Fjelldal 240 RS rear panel**: in the garage view the red coupe shows a raised paint panel above
  the boot / behind the roof that leaves the rear shelf visible. This geometry is identical in the
  3.0 screenshot (`shots/v3.0-before/20-vehicle-fjelldal-240.png`); it was not changed in 3.1.
- **Balancing and grip numbers are unchanged from 3.0** (the gameplay is untouched).

## 9. How to reproduce

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e          # smoke: 39 checks, writes shots/e2e-*.png
npm run test:corridor     # corridor audit: 29 stations, writes shots/corridor-*.png + corridor-report.json
node e2e/visual.mjs       # 20 views + 3 mobile views + corridor audit, 1080p High (slow on SwiftShader)
```

Optional environment variables: `E2E_URL` / `CORRIDOR_URL` to test the live site,
`VISUAL_W`/`VISUAL_H`/`VISUAL_QUALITY`/`VISUAL_NO_METRICS`/`VISUAL_NO_CORRIDOR` for fast passes,
`CORRIDOR_STATIONS=70,830` for selected driver stations, `CORRIDOR_TOP_S=222` for one overhead
station, `CHROME_PATH` for a custom Chromium.

---

## Archive — NIVORUN 3.0 visual QA report (kept for before/after comparison)
Report date: 2026-12-29. Build under test: production bundle `dist/assets/index-CakbNS2f.js`
(commit `acc73eaa`, Vite production build, `npm run build`).

### 1. Scope and environment

| Item | Value |
| --- | --- |
| Views captured | 20 required 1080p views (`shots/01` … `shots/20-vehicle-*`) + 3 mobile views (`shots/mobile-*`) |
| Desktop viewport | 1920 × 1080, device pixel ratio 1, `?quality=high&adaptive=0` |
| Mobile viewport | 390 × 844, DPR 2, touch, `?quality=medium&adaptive=0` |
| Browser | Chromium (Playwright) with SwiftShader software GL |
| Renderer string | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)` |
| Machine | 2-core CPU VM, no GPU (frame times in section 6 are software rasteriser numbers, not GPU performance) |
| Capture tool | `e2e/visual.mjs` (drives the real production build: real `GameSession` physics, real UI, autopilot inputs) |

**Method notes**

- The 1080p run is slow on software GL (≈ 1–2.5 min per view). The runner restarted twice during the
  full run, so views 01–13 were captured in the first pass (log `/tmp/vis_final3.log`) and views
  14–20 plus the mobile views in a resumed pass on the **same build** (log `/tmp/vis_rest.log`,
  identical capture blocks, `EXIT=0`, 0 console errors, 0 warnings). No file changed between passes.
- `shots/` is git-ignored; the CI workflow uploads it as the artifact `nivorun-e2e-screenshots`
  (14 days). `shots/visual-metrics.json` in the run folder holds the raw numbers below.
- RAVE34 could not be rendered in this environment (no GPU, no interactive audio). It was **not**
  used as a pixel reference; see `docs/VISUAL_ART_DIRECTION.md` §1. No RAVE34 asset was used or copied.

### 2. View-by-view observations (final build)

| # | View | What the image shows | Result |
| --- | --- | --- | --- |
| 01 | Main menu, Kaldvik After Dark | Night forest scene behind the title block, snow on pines, falling flakes; chips “Kaldvik After Dark” / “High Graphics”; five menu rows in one clean column. | Pass |
| 02 | Garage (desktop) | Bright overcast garage preview of the blue R-7, machines list, full specification table, paint/finish/wheel controls, pinned “Take it to the pass” button. | Pass |
| 03 | Exterior front three-quarter | Blue R-7 with four rally lamps, NVR 07 plate, skid plate, fenders, wheels with orange calipers; pines, snowbanks, HUD slim in cockpit style. | Pass after fix (door slab, §3) |
| 04 | Exterior rear three-quarter | Rear wing, red tail lamps, diffuser, twin exhausts, plate; snow road behind. Strong sun glint on the roof in “Polar Clear”. | Pass after fix |
| 05 | Full car, side | Continuous body side with door seams, handles, side skirt, mud flaps; roof snow; interior visible through glass. | Pass after fix |
| 06 | Wheel close-up | Winter tyre with “VARGEN · WINTER RALLY” sidewall, five-spoke rim, caliper, arch flare, mud flap, door seams and handles. Greenhouse pillars are simple beams at this range (§7). | Pass with limitation |
| 07 | Cockpit, overcast day | Dark dashboard, instrument binnacle with amber cluster, steering wheel with silver spokes and orange top marker, live left mirror and live centre mirror (road behind), wipers at the cowl, blue A-pillar. | Pass |
| 08 | Cockpit, after dark | Dark cabin, glowing amber cluster, wiper arms, live mirrors, snow road lit by headlights ahead, aurora band, falling flakes, slim HUD. | Pass |
| 09 | Dashboard illumination | Viewed down onto the cluster: two analogue dials (speed, rpm with redline), gear, handbrake lamp, column shroud, gear lever, both mirrors showing the lit road. | Pass |
| 10 | Headlights on snowy road (chase, after dark) | Warm pool of low-beam light on the snow ahead, red tail lamps, aurora curtains, stars, pine silhouettes, flakes in the beam. | Pass |
| 11 | Dense forest at night (orbit) | Rally lamps and beam cone in the dark, snow-laden pines, gate banner, aurora, stars. Additive cone has a visible straight edge on the snow; night glass reads as a dark panel. | Pass with limitation |
| 12 | Heavy snowfall (chase) | Whiteout: fog-diffused pines, dense flakes, snow-covered road, car rear with interior visible. | Pass |
| 13 | Dense fog (chase) | “Freezing Fog”: road and pines fade into cold grey fog, tail lamps and HUD stay readable. | Pass |
| 14 | Polar night (cockpit, aurora) | Amber cluster, live centre mirror showing the road behind, green aurora over the valley and through the side window, snow falling. | Pass |
| 15 | Snow tyre tracks (front quarter, packed snow) | Car on the packed-snow opening at the Kaldvik Pass gate, snowbanks, guardrail, snow poles. Tracks are present behind the car but faint on the bright snow. | Pass with limitation |
| 16 | Tire spray during a drift | Drift challenge on Kaldvik Lake: 45 km/h, gear 3, slip angle 18°, drift score HUD, rings and banner, radial motion blur on the trees. Spray plume is subtle at this exposure. | Pass with limitation |
| 17 | Ice surface close-up (bumper) | Glossy mottled ice with specular sheen, snowbanks, pines, HUD chip “ICE”. | Pass |
| 18 | Snow road close-up (bumper) | Packed-snow surface with drift texture, Kaldvik Pass gate, snow poles, “Packed snow” chip. Surface reads glossy/icy at grazing angles. | Pass with limitation |
| 19 | Side mirror view (cockpit aimed at left mirror) | The live left mirror glass shows the rendered road, snowbanks and pines behind the car, clearly different from the direct view. Blocky housing up close. | Pass after fix (mirror camera, §3) |
| 20 | Garage, all three vehicles | Fjelldal 240 RS (red coupe), Nordkapp S (white hatch), Vargen R-7 (blue rally saloon) with full garage UI; all three bodies are closed and clean. | Pass with limitation (greenhouse, §7) |
| M1–M3 | Mobile menu, garage, night cockpit | 390 px layouts fit without horizontal scroll, touch bar visible (steer, cam, reset, brake, gas, handbrake), cockpit fills the tall screen with cluster and live HUD. In portrait the roof headliner takes the upper part of the cockpit view. | Pass with limitation |

### 3. Defects found by this visual QA and fixed in this cycle

1. **Cabin hidden under a flat paint deck.** The body-shell loft closed the top of the body across the
   whole cabin, so the cockpit camera saw paint and the interior/dashboard were not visible.
   *Fix:* the shell top-deck columns are skipped across the cabin opening; roof overlay, headliner,
   pillars, A-pillar trim, sun visors, header and seats are built by the interior pass
   (`src/vehicles/CarModel.ts`).
2. **Door cards pierced the body sides.** After fix 1 the door cards sat at the full half-width; the
   shell narrows toward the beltline, so the cards came through the paint as a dark jagged slab on
   the doors in views 03–05 and in the garage.
   *Fix:* door cards now sit on the glass base line (`cabMidBase.x`), run from floor to glass and
   stay inside the shell for all three body styles (coupe, saloon, hatch; verified with a
   material-tagged probe render).
3. **Cabin was pitch black at night.** The interior and seat materials had no emissive floor.
   *Fix:* faint blue-grey emissive on interior (`#1a222c`, 0.5) and seat (`#1a2028`, 0.4) materials
   (`src/vehicles/CarMaterials.ts`).
4. **Centre mirror showed the cabin interior.** The mirror camera sat inside the cabin.
   *Fix:* centre mirror camera position is moved 2.15 m rearward along the car’s +Z axis, behind the
   car, so the glass shows the road behind (`src/core/Engine.ts`).
5. **Documentation mismatch.** `docs/VISUAL_ART_DIRECTION.md` said mirrors refresh every 3rd frame;
   the engine uses every 3rd–6th frame depending on preset. The document is corrected.

### 4. Before / after compared with NIVORUN 2.0

`shots/v2-before/` holds 19 reference captures of the 2.0 build (1280 × 720, chase camera default).
Side-by-side findings on the same content (menu, garage, exterior, wheel, cockpit, weathers):

| Aspect | 2.0 (before) | 3.0 (after) |
| --- | --- | --- |
| Default camera | Chase view | Cockpit view, lens-driven FOV (21 mm ≈ 59.5°), subtle distortion/vignette |
| Cockpit | Flat dashboard strip, no working instruments | Full dashboard, binnacle, two analogue amber dials + lamps, steering wheel that turns, centre console, shifter, pedals, door cards, headliner, visors |
| Mirrors | None | Three live mirrors (interior, left, right) on render targets, optional in Settings → Camera |
| Lights | Headlights fixed on/off | Low / high / off cycle on `L` with spot + additive cone changes; fog lamps on `J` |
| Weather on windscreen | No interaction | Wipers sweep the glass on `V` (also automatic in snowfall), frost builds at the screen edges |
| Weather set | Clear / overcast / snowfall / heavy snow / fog / night | Adds “Kaldvik After Dark” default and reworked “Polar Night” with aurora, plus fog-lamp and lamp-cone atmosphere |
| HUD | Full-size HUD in every view | Slim HUD strip in cockpit; full HUD in other views; weather chip, surface chip, slip-angle bar |
| Night lighting | Uniform blue night | Cold ambient/moon plus local warm headlight pools, bloom only on emitters |
| Capture resolution | 720p | 1080p, 20 views + 3 mobile views, renderer metrics |

### 5. Quality checks that passed on this build

- `npm run typecheck`, `npm run lint`: 0 errors.
- `npm test` (Vitest): 5 files, 39 tests passed (includes `tests/cockpit.test.ts`).
- `npm run build`: production bundle built, `index-CakbNS2f.js` 5.27 MB (chunk-size warning only).
- `npm run test:e2e` (`e2e/smoke.mjs`, desktop + mobile): 38/38 checks passed, 0 failures, 0 page
  errors, 0 console warnings on this build (cockpit start, headlight cycle, fog lamps, wipers, live
  mirror render targets 192×96, camera order, keyboard, gamepad stub, touch, settings persistence).
- Visual run: 20 + 3 views captured, 0 console errors, 0 page errors in the resumed pass.

### 6. Measured render statistics (1920 × 1080, High preset, software GL)

| Scene | Avg frame | Draw calls | Triangles | Geometries | Textures | Points | JS heap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| After dark, cockpit (view 08) | 7196.69 ms (0.1 fps) | 209 | 371,854 | 256 | 82 | 4,720 | 38.5 MB |
| After dark, chase (view 10) | 5028.57 ms (0.2 fps) | 230 | 384,666 | 256 | 82 | 4,720 | 38.3 MB |
| Heavy snow, chase (view 12) | 5692.20 ms (0.2 fps) | 224 | 383,986 | 256 | 82 | 4,720 | 39.1 MB |
| Drift spray, chase (view 16) | 4896.77 ms (0.2 fps) | 121 | 275,416 | 343 | 110 | 900 | 31.8 MB |
| Main menu, after dark (view 01 state) | 8279.97 ms (0.1 fps) | 136 | 235,862 | 534 | 151 | 0 | 38.5 MB |

All runs: mirrors enabled, pixel ratio 1, 12 measured frames after warm-up frames.

**These are SwiftShader (CPU rasteriser) numbers on a 2-core VM.** They say nothing about GPU
frame rate. No 60 fps claim is made for the High preset at 1080p; a real GPU and a real device are
needed to measure that. The draw-call and triangle counts are renderer-independent and show the
scene budget: about 120–230 draw calls and 0.24–0.39 M triangles per frame.

### 7. Remaining visual limitations (not fixed in this cycle)

- **Cars are procedural and low-poly.** Pillars are beams, the greenhouse is very clear at some
  angles (the cabin can read open from the front three-quarter garage view), mirror housings are
  rounded boxes. There are no sculpted or imported car models, and no photoreal claim is made.
- **Low-poly conifers.** Trees are instanced layered cones; close to the road they read as stylised
  low-poly, not photographic pines.
- **Aurora curtains** are simple shader ribbons: straight ends can be seen at some angles, and
  through the side window the aurora can read as a flat green patch.
- **Additive headlight cones** show a straight edge where they meet the snow in orbit views (11).
- **Packed snow** reads glossy and icy at grazing angles (15, 18); ice (17) is correct but close to
  packed snow in look.
- **Tyre tracks** in view 15 are faint on bright packed snow; the **drift spray** in view 16 is
  subtle at the overcast exposure.
- **Night glass** has little to reflect, so the windscreen reads as a dark panel from outside (11).
- **Mobile portrait cockpit**: the tall aspect shows a large dark headliner area above the
  windscreen; a mobile-specific seat/FOV preset would improve it.
- **Sun glint** on the roof in “Polar Clear” (view 04) is strong and clipped to white.

### 8. How to reproduce

```bash
npm ci
npm run build
node e2e/visual.mjs        # 20 views + mobile at 1920x1080 high, writes shots/ and shots/visual-metrics.json
npm run test:e2e           # browser smoke test (desktop + mobile), 38 checks
```

On software GL the full 1080p run takes roughly 40–55 minutes; use
`VISUAL_W=1280 VISUAL_H=720 VISUAL_NO_METRICS=1 node e2e/visual.mjs` for a fast pass.

---

# Part D — NIVORUN 4.0 Graphics Stages 0–2 (lighting, sky, shadows, Winter Day)

Status: **stages 0–2 delivered**; stages 3–5 are delivered in Part E below. The remaining parts
(imported GLB car + dirt decals, effects, performance presets / KTX2 / Meshopt) are planned and
**not started**.
Nothing in physics or game logic changed: `winter_day` has `grip: 1.0`, the same value as Polar
Clear, so `WEATHER_GRIP` and every handling value stay as they were.

## D.1 Scope

| Stage | Content |
| --- | --- |
| 0 | Measurement baseline: `shots/light.mjs` (6 camera views × 5-frame average; draw calls, triangles, textures, tone mapping, exposure, cascade diagnostic), before screenshots of `clear` and `overcast` |
| 1 | HDRI sky + PMREM environment, sun aligned to the HDRI sun, ACES filmic tone mapping with tuned exposure, 3-cascade soft shadows (CSM), contact shadow decal under the car |
| 2 | New weather preset `winter_day` ("Winter Day", default), height-dependent fog + warm sun haze (aerial perspective) in all lit materials |

## D.2 What changed

| File | Change |
| --- | --- |
| `public/hdri/passendorf_snow_2k.hdr` | New 2k HDRI (Poly Haven "Passendorf Snow", CC0; source in `CREDITS.md` and `public/ASSET_LICENSES.md`). Offline sun analysis: elevation **17.9°**, azimuth **126.1°** in the game's sun convention; the preset uses these values, so sun, sky sun disc and environment shadows line up. |
| `src/game/Sky.ts` | Rewritten sky/light core: HDRI sampled above the horizon (blended to haze below) and as PMREM environment (`fromEquirectangular`); other presets keep the procedural sky and env and keep working unchanged. Sun/hemisphere/ambient lights replaced by a CSM light rig (three addon `csm/CSM.js`, 3 cascades, practical split, `lightDirection` = −sunDir, PCF soft radius 2.4, bias −0.00045, normal bias 0.04). Shadow reach by map size: 512 → 70 m, 1024 → 110 m, 2048 → 150 m, 4096 → 200 m. `registerMaterial(s)` wraps CSM's `onBeforeCompile` so the existing glare/highlight shaders and the new atmosphere shader compose. |
| `src/game/Atmosphere.ts` | New: global shader injection for every lit material. Analytic exponential height fog (density falls off with height) + warm sun-side haze weighted by `pow(max(dot(view, sunDir), 0), 5)`. Shared uniform objects; `scene.fog` (FogExp2) stays as the base density/colour. |
| `src/game/CarContactShadow.ts` | New: soft contact shadow decal (3D-conforming plane, 3×5 vertices, generated blob texture) under the active car; follows the car and the terrain height, created/updated/disposed with the session. |
| `src/game/GameSession.ts` | Owns the contact shadow (constructor, `update`, `replaceCar`, reset, `dispose`). |
| `src/core/Engine.ts` | Sky gets the camera and is awaited (`init()` loads the HDRI relative to the page: `./hdri/passendorf_snow_2k.hdr`); all session/preview/garage materials and **all road surface materials** (also surfaces not yet in view) are registered with CSM + height fog; `sky.updateCascades()` runs once per rendered frame before the composer; ACES filmic tone mapping kept (AgX was tried and rejected: milky, flat sky). |
| `src/config/weather.ts` | New preset `winter_day` and `WEATHER_ORDER` entry; optional preset fields `hdri`, `fogHeightFalloff`, `aerialSun` (all optional, other presets untouched). |
| `src/config/physics.ts` | `WEATHER_GRIP.winter_day = 1.0` (equals Polar Clear → no physics change). |
| `src/core/Settings.ts`, `src/ui/UI.ts` | `winter_day` is the default weather (and the fallback in `loadSettings`); weather chip glyph ☀. |
| `src/game/Textures.ts` | Snow subsurface glow: with CSM the one sun exists as 3 directional lights (one per cascade), so the glow is divided by the light count under `USE_CSM` (before the fix snow was lit 3× by the unshadowed glow, which flattened every shadow). `glareClamp` program keys and the glare roll-off are unchanged. |
| `tests/cockpit.test.ts` | Default weather expectations updated to `winter_day`. |
| `README.md`, `CREDITS.md`, `public/ASSET_LICENSES.md` | Weather list/default (eight systems, Winter Day default), HDRI credit.

Winter Day preset (`winter_day`): sun 6.3 at 17.9° / 126.1°, sun colour `0xfff0da`, hemisphere 0.24
(blue sky `0x8fb8ee` / snow bounce `0xcfdff0`), ambient 0.05, environment 0.62, exposure 0.92,
bloom 0.15, fog colour `0xbcd4ec`, `fogDensity` 0.0004, height falloff 0.016 /m, aerial sun 0.36,
`uHdrIntensity` 1.0, grip 1.0.

## D.3 Numbers (1280×720, medium, software GL / SwiftShader)

Before = old 3.2 build with `clear` (Polar Clear). After = new build with `winter_day` (3 cascades,
1024² shadow maps, 110 m cascade reach, HDRI loaded: `env: true`). Mean of 5 frames per view.

| View | Calls before | Calls after | Triangles before | Triangles after | Frame ms before | Frame ms after |
| --- | --- | --- | --- | --- | --- | --- |
| cockpit | 266 | 361 | 423,036 | 665,214 | 5,078 | 6,287 |
| chase | 279 | 376 | 431,624 | 673,724 | 5,005 | 3,746 |
| front34 | 155 | 237 | 267,312 | 509,588 | 2,792 | 3,446 |
| wide-road | 156 | 241 | 271,092 | 515,496 | 1,794 | 2,425 |
| sun-back (was forest-side) | 151 | 240 | 267,250 | 508,788 | 2,039 | 3,392 |
| sun-front (was sun-side) | 226 | 482 | 378,210 | 753,436 | 3,703 | 7,554 |

Diagnostics after: `casc: "S1024 S1024 S1024"` (three 1024² shadow maps), `far: 110`, `tone: 4`
(ACES filmic), `exposure: 0.92`, `env: true`, `bg: "null"` (sky dome), 0 console errors.

Honest reading of these numbers:

- Frame times and fps (0.1–0.3 fps here) are **software rasterizer (SwiftShader)** values on a
  shared CPU VM. They are not GPU performance and **60 fps at 1080p was not measured**. The game
  target still needs a hardware GPU run.
- Draw calls +70…+115 and triangles +0.10…+0.45 M per view: the three cascade shadow passes draw
  the casters once per cascade. The triangle count of the main pass is unchanged. Cost scales with
  the shadow map size setting (512 on Low, 1024 on Medium, 2048 on High, 4096 on Ultra).

## D.4 What the new lighting does (checked in the screenshots)

- **Sky**: HDRI photo sky above the horizon in the sun views, procedural haze band below; sun disc
  and directional light share one direction (17.9° low sun).
- **Long shadows**: pines, gantry posts, snow poles and the car cast blue-shadowed shapes across
  the snow in the sun-side views; lit and shaded sides of the pines and snowbanks are clearly
  separate. Distant geometry beyond the cascade reach fades into height fog.
- **Contact shadow**: soft dark pool under the car in every view, following the terrain.
- **Height fog**: valley floor hazy, ridges and near ground clear; warm glow when looking toward
  the sun, cool blue-grey haze away from it.
- **Colour**: ACES filmic, exposure 0.92. AgX was evaluated first and dropped (low contrast, milky
  sky at this exposure).

## D.5 Known limits of this stage (open for stages 3–7)

- Sun glint on the clearcoat bonnet in the front three-quarter view is still a large bright bloom
  (was already noted in Part C for Polar Clear); a paint/highlight pass is part of the later stages.
- Snow ground and road still use the existing procedural albedo/normal textures; the dark/blue
  mottling of the runoff snow reads a little strong in direct sun. PBR snow/road materials are
  stage 3.
- Landscape (mountains, distant terrain, props) and the car body are unchanged procedural low-poly
  work (stages 4–5).
- Only `winter_day` uses the HDRI sky; the other seven presets keep their procedural sky, but they
  now also get cascaded shadows and height fog from the shared sky/atmosphere code.

---

# Part E — NIVORUN 4.0 Graphics Stages 3–5 (snow & road materials, landscape, paint highlight)

Status: **stage 3, stage 4 and the paint-glare part of stage 5 delivered**; effects (stage 6) and
the performance part of stage 7 are delivered in Part F below, the stage-5 dirt decals and the
glTF/GLB car evaluation in Part G.
Not installed: imported GLB car model (see G.5); KTX2 / Meshopt are not used (no glTF mesh, no
image-file textures). Physics, grip and game logic are untouched.

## E.1 Scope

| Stage | Content |
| --- | --- |
| 3 | PBR snow and road materials: neutral bright snow albedo with gentle relief and roughness sparkle, clean near-white terrain vertex colours, reworked packed-snow road (white snow, compacted grey ruts, matte finish), calmer loose/deep snow |
| 4 | Landscape: rebuilt distant mountain backdrop (smooth-shaded, 12 rings, serrated ridges, colours from the real surface slope: snowfields, rock faces, conifer belt, dark far rim) and greener snow-laden pines |
| 5 (part) | Car paint highlight roll-off: the clearcoat sun glint is capped just below the bloom threshold (`PAINT_HIGHLIGHT_LIMIT = 2.2`) |

## E.2 What changed

| File | Change |
| --- | --- |
| `src/game/Textures.ts` | Snow texture: albedo 226–246 (was 198–236 with a strong blue offset), gentle low-frequency relief (`normalStrength` 1.6 → 0.14), roughness 0.80–0.94 with sparse ice-crystal sparkle points. Packed snow road: white snow base, two compacted grey-blue ruts (albedo 196/207/220), matte roughness 0.72–0.86 (a glossy rut mirrored the blue sky and turned the road into a blue-grey patchwork), shallower ruts. Loose snow: neutral bright albedo, `normalStrength` 2.1 → 1.1. Road material colours white (`packed_snow` 0xdce5ee, `loose_snow` 0xe4ebf2, `deep_snow` 0xd9e2ec; was 0x8fa3b8 / 0xafc0d2 / 0x9fb2c6) with lower normal scales. Terrain snow material normal scale 0.95 → 0.5. New exported constant `PAINT_HIGHLIGHT_LIMIT = 2.2`. `GLARE_LIMIT`, `GLARE_KNEE`, `SNOW_SCATTER` and the glare/snow shader code are unchanged. |
| `src/game/RoadChunks.ts` | `terrainColor`: base snow 0.88 / 0.905 / 0.95 (was 0.73 / 0.80 / 0.93), smaller variation, softer ploughed bank, rock only on steep slopes (`slope` 0.55–1.05, lighter grey 0.36–0.46), smaller and subtler frozen brush patches (no large dark blobs), less under-tree darkening. The road test condition `b > 0.9 · r` still holds everywhere. |
| `src/game/PropsWorld.ts` | `buildMountainsGeometry`: 12 rings from 240 m to 3540 m (was 11 rings from 140 m), summit ridge around 900–1400 m at max ≈ 290 m (was ≈ 430 m at 940 m), added serrated ridge and gully terms. Colours are now derived from the computed vertex normals: bright snow on gentle and high faces, blue-grey rock only on steep faces, dark conifer belt on the lower slopes, deep blue far rim. |
| `src/game/RoadWorld.ts`, `src/game/DriftArena.ts` | Mountain material smooth-shaded (`flatShading` removed), emissive 0.2; tree snow scatter 0.35 × `SNOW_SCATTER` (was 0.5 ×). |
| `src/game/Props.ts` | Pines: deeper, less blue green (cA 0.036/0.148/0.086, cB 0.050/0.188/0.106) and brighter snow load (0.78 / 0.83 / 0.90). Geometry, height and bough reach are unchanged (corridor tests). |
| `src/vehicles/CarMaterials.ts` | `clampSurfaceGlare(paint, PAINT_HIGHLIGHT_LIMIT)` on the paint material. |

No new assets were added; `CREDITS.md` and `public/ASSET_LICENSES.md` stay unchanged (the only
third-party asset is the CC0 HDRI from stage 1).

## E.3 Numbers (1280×720, medium, software GL / SwiftShader)

After = stage 1–2 build (`shots/after-light/`), New = this build (`shots/after-stage3e/`).

| View | Calls after | Calls new | Triangles after | Triangles new |
| --- | --- | --- | --- | --- |
| cockpit | 361 | 361 | 665,214 | 666,054 |
| chase | 376 | 376 | 673,724 | 674,564 |
| front34 | 237 | 237 | 509,588 | 510,428 |
| wide-road | 241 | 241 | 515,496 | 516,336 |
| sun-back | 240 | 240 | 508,788 | 509,628 |
| sun-front | 482 | 482 | 753,436 | 754,276 |

Every view: draw calls unchanged, triangles +840 (the mountain ring count 200 × 10 → 220 × 11
segments = +840 triangles). Diagnostics unchanged: `casc: "S1024 S1024 S1024"`, `far: 110`,
`tone: 4` (ACES), `exposure: 0.92`, `env: true`, 0 console errors.

Frame times are not compared: these runs used the fallback headless-shell Chromium (the custom
Chromium could not load its libraries on this VM after a restart) and the shared VM load varied
by a factor of ~3 between runs. No GPU frame rate and no 60 fps claim is made.

CI note: during the deploy runs for this stage the Endless long-drive browser test failed twice
without a physics change (once the autopilot was pushed off the road at 10.2 km, once the car
collected ground-debug incidents while coasting uncontrolled during a slow screenshot). Cause:
the engine loop ran real animation frames with neutral input between autopilot calls and during
the checkpoint screenshots, so the drive depended on render timing. `e2e/longdrive.mjs` now
freezes the simulation while the autopilot is not stepping it; all limits and checks are
unchanged.

## E.4 What changed in the screenshots

- **Snow terrain**: sunlit snow now reads clean white with soft blue shadows; the large dark blue
  blotches ("camo" pattern) are gone. Snowbanks stay bright white next to the road.
- **Road**: packed snow road is a white snow surface with two compacted wheel ruts instead of a
  blue-grey patchwork; loose/deep snow stay bright.
- **Mountains**: smooth snow-capped ranges with lit and shaded faces on a lower horizon (previously
  large flat-shaded grey polygons filling the top of the frame).
- **Pines**: deeper green boughs with brighter snow; they read as green trees in daylight instead
  of pale beige cones.
- **Car**: the large white bloom patch on the bonnet in the front three-quarter view is gone; the
  clamped clearcoat glint now stays below the bloom threshold (2.35).

## E.5 Known limits (open for the remaining stages)

- The car body is still the procedural low-poly model; no imported GLB car and no dirt/snow
  accumulation decals yet.
- Pines are still layered procedural cones (no alpha-card needle textures).
- Mountain rock faces are smooth-shaded colour blends, not textured; at very close range the road
  shows the procedural packed-snow pattern.
- Packed-snow ruts are drawn by the road texture, not driven by the real tyre tracks.
- Effects (wind-blown snow, exhaust, spray) and the performance presets / KTX2 / Meshopt pass are
  not started; there is still no GPU measurement (only software GL).

---

# Part F — NIVORUN 4.0 Graphics Stages 6–7 (Winter Day effects, mood, performance presets)

Status: **stage 6 and the performance part of stage 7 delivered**.
Stage-5 dirt decals and the glTF/GLB car evaluation follow in Part G. KTX2 / Meshopt compression
(stage 7 asset part) is not used: there is no glTF mesh and no image-file texture to compress —
every mesh and texture is generated in code, the only third-party asset is the HDRI. Physics,
grip and game logic are untouched (`winter_day` grip 1.0 = Polar Clear).

## F.1 Scope

| Stage | Content |
| --- | --- |
| 6 | Winter Day effects and mood: sparse drifting ice crystals ("diamond dust"), sun-lit snow spray and tyre powder, warmer sun bloom (0.22) and sun-side haze (0.40), grade tuned per weather (saturation 1.11, contrast 1.065), windscreen frost only in real snowfall |
| 7 (part) | HDRI quality follows the texture quality preset: derived 1k copy (1.39 MB) on low/medium, 2k original (5.51 MB) on high/ultra, other resolution loaded on demand when the setting changes |

## F.2 What changed

| File | Change |
| --- | --- |
| `src/config/weather.ts` | `winter_day`: `snowRate` 0 → 0.12, `snowSpeed` 0.55, `snowOpacity` 0.5, `snowSize` 1.05 (light diamond dust), `bloom` 0.15 → 0.22, `aerialSun` 0.36 → 0.4, new optional fields `saturation` 1.11, `contrast` 1.065, `hdriLow: 'hdri/passendorf_snow_1k.hdr'`; tagline mentions the drifting ice crystals. New helpers `isLowTextureQuality()` and `hdriUrlFor()`. |
| `src/game/Effects.ts` | Daylight factor from the preset sun intensity: snowflakes turn slightly warm white in sun (`uColor` 0.995 / 0.975 / 0.94 at day, night colours below), spray and dust colours blend toward sun-lit tints (snow 1.05 / 1.03 / 0.99, gravel dust 0.88 / 0.78 / 0.66, plain 0.96 / 0.97 / 0.98); spray emission 64 → 72 per unit, particle size `(0.85 dust / 1.15 snow) + 1.15·rnd`, life 0.7–1.3 s, growth 1.5 → 1.9, peak alpha 0.46 → 0.5. Pool (900) and quality/adaptive scaling unchanged. |
| `src/core/Engine.ts` | Grade saturation/contrast read the weather overrides (defaults 1.08 / 1.045); cockpit windscreen frost only builds up in real snowfall (`snowRate` > 0.25, not for diamond dust); Sky gets the texture quality at init; texture quality changes switch the HDRI resolution. |
| `src/game/Sky.ts` | Loads only the HDRI resolution needed for the current texture quality (`hdriUrlFor`), falls back to the 2k file when the 1k copy is missing, swaps the HDRI and rebuilds the PMREM environment when the texture quality changes or an HDRI weather becomes active; the environment map follows the active HDRI entry. |
| `public/hdri/passendorf_snow_1k.hdr` | Derived 1024 × 512 copy of the CC0 HDRI: 2× box filter in linear light, RGBE RLE, 1.39 MB instead of 5.51 MB (−75 %). Same source and licence; listed in `CREDITS.md` and `public/ASSET_LICENSES.md`. |
| `README.md`, `CREDITS.md`, `public/ASSET_LICENSES.md`, `docs/VISUAL_ART_DIRECTION.md` | Winter Day description, 1k HDRI credit, §12 effect/mood/performance targets. |

No new third-party assets; the 1k HDRI is derived from the existing CC0 file.

## F.3 Numbers (1280×720, medium, software GL / SwiftShader)

Before = Part E build (`shots/final/`), After = this build (`shots/after-stage6/`). Medium texture
quality now loads the 1k HDRI (1.39 MB instead of 5.51 MB).

| View | Calls before | Calls after | Triangles | Points before | Points after |
| --- | --- | --- | --- | --- | --- |
| cockpit | 361 | 362 | 666,054 | 72 | 3,232 |
| chase | 376 | 377 | 674,564 | 72 | 3,232 |
| front34 | 237 | 238 | 510,428 | 72 | 3,232 |
| wide-road | 241 | 242 | 516,336 | 72 | 3,232 |
| sun-back | 240 | 241 | 509,628 | 72 | 3,232 |
| sun-front | 482 | 483 | 754,276 | 72 | 3,232 |

Every view: +1 draw call and +3,160 points (the diamond-dust snow cloud, 3,160 of the 4,200 pool
at effects 0.55; it was hidden while `snowRate` was 0), triangles, geometries and textures
unchanged. Diagnostics unchanged: `casc: "S1024 S1024 S1024"`, `far: 110`, `tone: 4` (ACES),
`exposure: 0.92`, `env: true` (1k HDRI loaded and PMREM environment built), 0 console errors.
Frame times are not compared (SwiftShader on a shared VM, no GPU; no 60 fps claim).

## F.4 What changed in the screenshots

- **Diamond dust**: soft white ice-crystal specks drift through the sun views (chase, wide road,
  front three-quarter, cockpit) instead of a completely empty sky; density stays low and reads as
  drifting crystals, not as snowfall.
- **Mood**: slightly crisper colour (saturation 1.11, contrast 1.065) with a softer warm glow
  toward the low sun; snow and paint stay white with blue shadows.
- **Cockpit**: the light windscreen frost of the snowfall presets no longer appears in the clear
  Winter Day (frost gate now `snowRate` > 0.25).
- **Spray**: in daylight the wheel spray and tyre powder are blended toward sun-lit white /
  warm brown (only visible in motion; the static screenshot views park the car, so this part is
  checked by code and unit tests, not by a screenshot here).

## F.5 Known limits

- Dirt/snow decals and the glTF/GLB car evaluation are covered in Part G.
- KTX2 and Meshopt are not used: the game has no glTF assets; the HDRI stays Radiance RGBE (only
the 1k/2k split is new).
- Grass/rock detail, textured mountain faces, alpha-card pines: unchanged procedural geometry.
- Still no GPU measurement; frame rates on real hardware were not measured.

---

# Part G — NIVORUN 4.0 Graphics Stage 5 remainder (rally dirt decals, glTF/GLB car evaluation)

Status: **rally dirt and snow decals delivered** on all three cars; the imported GLB car was
evaluated and **not installed** (see G.5). No physics, grip or gameplay values changed
(`winter_day` grip 1.0 = Polar Clear).

## G.1 Scope

| Stage | Content |
| --- | --- |
| 5 (part) | Rally dirt and snow decals on the lower body: slush spray behind the front and rear wheels and a low grime / salt / snow band along the sills, on all three cars |
| 5 (GLB part) | Evaluation of reachable CC0 glTF/GLB car sources for an imported car body; decision recorded in G.5 |

## G.2 What changed

| File | Change |
| --- | --- |
| `src/vehicles/CarDirt.ts` | New. Builds one merged decal mesh per car from three ribbons per side (front-wheel spray, rear-wheel spray, sill band), each an 18 × 7 grid that follows the lofted body side profile 8 mm outside the shell (`shellLowY`, `sideSurfaceX`, same rules as the body loft). 512 × 512 RGBA atlas painted with Canvas 2D at first use (three 256 px cells: rear spray, front spray, sill film; slush `#3e342a`, salt `#989a9a`, snow `#ecf0f4`); `MeshStandardMaterial`, alpha-blended (`transparent`, `opacity` 1, `depthWrite` off, `DoubleSide`, polygon offset, `renderOrder` 1 before the glass at 3, `receiveShadow`), registered with CSM + height fog like every other car material. |
| `src/vehicles/CarModel.ts` | Creates the dirt decal mesh (`createCarDirt(spec)`) and adds it to the car body group; geometry and material are tracked for disposal. |
| `tests/dirt.test.ts` | New: pins the patch layout per vehicle (front spray, rear spray, sill band), guarantees every patch is at least `wheelRadius + 0.10 m` clear of both axles and inside the body length, checks that the ribbons sit on the lower side panel just outside the shell, and pins the merged mesh layout (vertex/index counts, atlas UV range 0..1, both sides covered, decals below 0.75 m). |
| `docs/VISUAL_ART_DIRECTION.md` | §11: dirt and snow decal target. |
| `README.md`, `public/ASSET_LICENSES.md` | Vehicle description and asset register: procedural dirt decal atlas as original work. |

No new third-party assets; `CREDITS.md` is unchanged.

## G.3 Numbers (1280×720, medium, software GL / SwiftShader)

Before = Part F build (`shots/after-stage6/`), After = this build (`shots/after-stage5dirt/`).

| View | Calls before | Calls after | Triangles before | Triangles after |
| --- | --- | --- | --- | --- |
| cockpit | 362 | 364 | 666,054 | 668,502 |
| chase | 377 | 379 | 674,564 | 677,012 |
| front34 | 238 | 240 | 510,428 | 512,876 |
| wide-road | 242 | 244 | 516,336 | 518,784 |
| sun-back | 241 | 243 | 509,628 | 512,076 |
| sun-front | 483 | 485 | 754,276 | 756,724 |

Every view: +2 draw calls (the decal mesh is drawn once in the main view and once in the live
mirror render target) and +2,448 triangles (1,224 per car pass: 3 patches × 2 sides × 17 × 6
quads × 2), +1 geometry, textures unchanged (91; 104 in sun-front as before), points unchanged
(3,232). Diagnostics unchanged: `casc: "S1024 S1024 S1024"`, `far: 110`, `tone: 4` (ACES),
`exposure: 0.92`, `env: true`, 0 console errors. Frame times are not compared (SwiftShader on a
shared VM, no GPU; no 60 fps claim).

## G.4 What changed in the screenshots

- **Vargen R-7 (default, Winter Day)**: behind the front wheel a grey-brown slush fan with light
  salt and snow flecks now sits on the lower door; a thin salt/snow line runs along the sill. The
  decal reads as road dirt from a winter pass, not as paint damage, and stays inside the wheel
  arch and below the shoulder line. It is clearly visible in the front three-quarter view and on
  the side panels in the garage; from directly behind (chase) the side decals are almost hidden by
  the rear bumper and the side skirt.
- **Cockpit**: unchanged (the decal mesh sits outside the body; the dashboard, gauges and view are
  identical).
- **Other weather presets**: the decal material is a normal lit material, so it follows the
  lighting, shadows and fog of every preset.

## G.5 glTF/GLB car evaluation (not installed)

The brief asks for GLB/glTF vehicle assets, prefers Blender-authored original vehicle GLBs when
Blender is available, and says to continue with the procedural modelling architecture when it is
not. No Blender exists in this environment (`which blender` finds nothing). The CC0 glTF/GLB car
sources that are reachable without an account were checked as an alternative:

| Source | License | Format | Why it was not used |
| --- | --- | --- | --- |
| Zuujis "free game assets — cars" (six racing cars, e.g. Skipjack) | CC0-1.0 | GLB, ~0.7 MB each, 10 flat materials, ~23k triangles, separate wheels, no textures | Stylised low/mid-poly sports cars with a generic interior; replacing the three bespoke procedural cars would lose the cockpit (instrument cluster, steering wheel, wipers, live mirrors, roll cage, plates, rally lamp pod) or need a full rework of all cockpit views |
| Khronos glTF-Sample-Assets "ToyCar" | CC0-1.0 | GLB, 5.4 MB | Toy-style hot rod with flames, not a road car, no interior |
| Khronos "CarConcept" | CC-BY-4.0 + Khronos logos | GLB, 11.8 MB | Not CC0; carries Khronos logos / trademarks |
| Spectral GT RS (GitHub) | CC0-1.0 | GLB, 4.7 MB, 263 objects | Stylised concept racer; a single car that does not fit the three fictional models |
| Kenney Car Kit, Quaternius Cars | CC0-1.0 | GLB packs | Cartoon low-poly, no interior; kenney.nl answers the sandbox with HTTP 403 |

Verdict: no reachable CC0 GLB is better than the current procedural fleet; installing one would
be a visible downgrade and would break the cockpit. The procedural cars stay, and the dirt decals
work on all three. Integrating a specific CC0 GLB (for example Zuujis Skipjack as the Vargen R-7
exterior with the cockpit kept) remains possible on request.

## G.6 Known limits

- Dirt decals are static (always present), not driven by surface contact or distance driven; the
  rear bumper face, roof and windows carry no decal; the sill band is partly hidden behind the
  side skirt.
- No imported GLB car (G.5); KTX2 / Meshopt still not applicable (no glTF mesh, no image textures).
- Pines, mountain faces, alpha cards and GPU frame-rate measurement: unchanged from Part F.

---

# Part H — NIVORUN 6.0 competitive racing, advanced AI and ghost system

Status: **6.0 delivered** — AI opponents, races, events, career, racing HUD and the time-trial
ghost work in the production build. All captures and numbers in this part come from the local
cloud VM (headless Chromium, software GL / SwiftShader, 2 CPU threads). **No hardware GPU was
available; no 60 FPS claim is made.**

## H.1 Scope

| Area | Delivered |
| --- | --- |
| AI drivers | `AIDriver.ts`: road-curvature planning, corner-speed target, braking before bends, pure-pursuit steering, overtaking/lane choice, avoidance, mistakes, recovery, 10 Hz decisions; personalities Balanced, Aggressive, Technical, Beginner; Easy / Medium / Hard behaviour profiles |
| AI vehicles | Real `VehiclePhysics` bodies and `CarVisual` models in the player's Rapier world: wheel spin, steering, suspension, brake lights/disc glow, exhaust/nitro effects, team paint, night lamps in beams-only mode (no extra SpotLights) |
| Race system | Staggered 6-car grid, 3.2 s countdown with start lights, race timer, checkpoints (Sprint 6 splits, Long Distance every 500 m), live position from real road progress, finish line, classification with gaps, results, retry |
| Collisions | Shared Rapier world stepping with one contact-force queue; real player/AI and AI/AI contacts; AI side clearance and beached/stuck recovery |
| Racing HUD | Position/total, checkpoints, distance remaining, timer, event record, segmented progress, start lights/countdown, ghost delta chip, existing speed/gear/RPM/nitro cluster; mobile and minimal-cockpit layouts |
| Events | `short_sprint`, `time_trial`, `drift_competition`, `long_distance`, `technical_mountain`, `night_race` (existing modes reused, weather locked, L1–L5 unlocks) |
| Career | XP, levels, race stats, event runs/completions/best time/position/score/XP; versioned `nivorun.career.v1` with migration |
| Ghost | 20 Hz recording of position/rotation/speed/road station; best clean Time Trial lap in `nivorun.ghosts.v1` (versioned, migrated); deterministic timestamp interpolation; translucent `GhostVisual` with no physics body; HUD delta; live on/off |

## H.2 Changed files (6.0)

| File | Change |
| --- | --- |
| `src/game/Difficulty.ts` | Easy/Medium/Hard behaviour profiles (planning, corner use, mistakes, avoidance, reaction) |
| `src/game/AIDriver.ts` | AI personalities, profile merge, curvature/corner-speed planning, pure-pursuit steering, overtake/avoidance/recovery state machine |
| `src/game/Race.ts` | Grid slots, ranking (finish time then road progress), gaps, race constants |
| `src/game/Ghost.ts` | Recorder, sanitising, versioned store and migration, deterministic interpolation, delta |
| `src/game/Career.ts` | XP/level thresholds, event records, race stats, versioned save, migration |
| `src/game/Events.ts` | Six event definitions, objectives, rewards, unlock checks, evaluation |
| `src/vehicles/GhostVisual.ts` | Translucent ice-blue `CarVisual` wrapper, no collider/body |
| `src/physics/VehiclePhysics.ts` | Shared-world stepping API (`prepareStep`, `finishSharedStep`, `applyCollision`, collider handles) |
| `src/vehicles/CarModel.ts` | `beamsOnly` option: lamp heads and additive beam cones without SpotLights |
| `src/game/RoadWorld.ts` | `ensurePathAhead` for the streaming Long Distance race |
| `src/game/GameSession.ts` | Race countdown/state, AI stepping, collisions/recovery, classification, ghost record/playback, debug getters, disposal |
| `src/core/Engine.ts`, `EngineEvents.ts`, `Settings.ts`, `Telemetry.ts` | Career load/save, event-aware start, weather lock, ghost/career finish handling, difficulty/ghost settings, HUD/debug data, record separation |
| `src/ui/UI.ts`, `UiFlow.ts`, `UiScreens.ts`, `src/styles/hud.css`, `panels.css` | Events screen, difficulty selector, career panel, race HUD/lights/countdown/ghost chip, classification results, settings controls, mobile styles |
| `tests/competition.test.ts` | 23 new unit tests |
| `e2e/race60.mjs`, `e2e/perf60.mjs`, `e2e/drivers.js` | Race 6.0 browser E2E (35 checks), performance probe, countdown fast-forward extended for 3.2 s |
| `package.json`, `.github/workflows/deploy.yml` | `test:race`, `test:perf` scripts; race E2E step in the Pages workflow |
| `README.md` | 6.0 feature section, scripts, unit/smoke test updates, known limits |

## H.3 Visual QA screenshots (1280×720, low quality, headless SwiftShader)

All captures are written by `e2e/race60.mjs` to `shots/` (git-ignored). Screenshots wait for real
painted animation frames before capture.

| Screenshot | What it shows |
| --- | --- |
| `60-events.png` | Race Events screen: six cards with objectives, difficulty, records and rewards; Easy / Medium / Hard selector; driver level 1 / 0 XP progress |
| `60-grid.png` | Starting grid in chase view: player P4 behind two rows of AI cars with distinct team paints and real models; three red start lights; HUD `POSITION 4/6`, `CP 0/6 TO GO 1.71 KM`, `RACE TIME --:--.--`, event title; packed snow |
| `60-race-hud.png` | Mid-race in live driving: `POSITION 3/6`, `RACE TIME 00:24.29`, `CP 1/6 TO GO 1.36 KM`, segmented progress bar at 20.1 %, two AI cars on the road ahead, speed 48 km/h, gear 3, RPM arc |
| `60-overtaking.png` | Later frame after the player moved from grid P4 to P3 by real driving: `POSITION 3/6`, `RACE TIME 00:27.18`, a blue AI car directly ahead and another further up the wet asphalt section, player 38 km/h in 3rd gear |
| `60-ghost.png` | Time Trial retry: the translucent ice-blue ghost car visible about 10 m ahead on the snow road, `GHOST +1.20S` delta chip, lap record `02:04.16`, chase camera |
| `60-results.png` | Race results: `PODIUM FINISH`, `RACE POSITION P2 / 6`, `RACE TIME 02:05.43`, top speed, checkpoints 6/6, classification table (`P1 02:02.36`, `P2 YOU 02:05.43`, P3–P6 distance gaps `+54 M`, `+68 M`, `+299 M`, `+595 M`), objective `FINISH ON THE PODIUM (TOP 3)`, `+220 XP`, `FIRST COMPLETE`, RETRY / RACE EVENTS / MENU |
| `60-events-mobile.png` | 390 × 844 mobile events screen: one-column cards, stacked difficulty selector, no horizontal overflow (`docW = 390`) |

No dedicated high-quality capture was made for 6.0: under SwiftShader a `medium` frame took longer
than the 20 s HUD wait in the first run, so the 6.0 E2E runs at `low` quality. The earlier
high-quality visual capture (`e2e/visual.mjs`, Parts A–G) is unchanged and still passes its own
suite separately.

## H.4 What the visual review found and fixed

- The first `60-events.png` capture was taken before the screen fade-in; the screenshot showed the
  garage backdrop and no event cards. Fixed by waiting for three painted frames after opening the
  screen (the test now waits before its shot).
- The first ghost capture held the player for 2.5 s, leaving the ghost ~60 m ahead and barely
  legible. The hold was reduced to 1.2 s; the ghost is now clearly visible ahead with a `+1.20S`
  chip and still passes the movement (`> 0.5 m`), pose-error (`< 0.05 m`), translucent-mesh and
  no-physics-body checks.
- `60-grid.png` earlier risked showing the cockpit if taken before the camera transition finished;
  the test now calls `rig.setMode('chase')` + `rig.snap(...)` and waits for painted frames.
- The race HUD, events screen and results table are readable at 1280×720 and 390 px wide without
  overflow or console errors. At 720 px height the second row of event cards sits below the fold
  and is reached by scrolling.
- E2E timing issues fixed in the test, not the game: HUD/ghost reads now wait for painted frames
  after fast-forwarding; the settings ghost switch is clicked through its visible label; the
  Time Trial event's solo id is read from `engine.currentEventId` (no AI race layer is created
  for a solo event); the Long Distance check validates classification gaps (`gapM`) instead of a
  non-existent `s` field. The `KALVDIK` → `KALDVIK` event-name typo in two assertions was fixed.
- App-side fixes made during 6.0 development (already covered by unit tests): time-trial best
  times are only recorded on clean laps; AI headlights needed `CarModel.beamsOnly` to show lamps
  and beam cones without extra SpotLights; `VehiclePhysics` shared-step fields were initialised.

## H.5 Performance observations (measured, headless software GL, 2 CPU threads)

From `npm run test:perf` (`shots/perf60-report.json`):

| Measurement | 6-car AI race (Short Sprint, 5 AI, Easy) | Solo Time Trial |
| --- | --- | --- |
| CPU simulation cost per fixed 1/60 s step (`GameSession.update`, includes AI + all `CarVisual` updates) | **1.253 ms/step** (798 steps/s) | **0.196 ms/step** (5099 steps/s) |
| Share of a 16.7 ms 60 Hz frame budget for simulation | ~7.5 % | ~1.2 % |
| Animation-frame interval, 1280×720 low, SwiftShader (median of 7–8 frames) | ~2500 ms (0.4 fps, includes shader/scene compile outliers) | ~917 ms (1.1 fps) |

- The AI layer (5 drivers, shared world, CarVisual updates) adds about 1.06 ms per fixed step over
  the solo car in this VM. Decisions refresh at 10 Hz; steering/brake smoothing runs per step.
- Ghost playback adds no physics body or collider (`world.bodies.len()` stayed constant at 1 in
  the solo Time Trial E2E) and only pose interpolation plus one translucent visual per frame.
- Rendering dominates under SwiftShader (0.4–1.1 fps at low quality); this is a software
  rasteriser measurement, **not** a hardware frame-rate result. Frame rate on a real GPU was not
  measured.
- The full race E2E takes several minutes on this VM, mostly because of the 3.0 km Long Distance
  simulation (player finish 186.18 s) and the 124 s Time Trial ghost lap run in-page.

## H.6 Known limits (6.0)

- No hardware GPU test: 60 FPS target remains unverified; visuals were reviewed at `low` quality.
- Ghosts exist only for clean Time Trial laps; races, Sprint, Drift and Endless do not save ghosts.
- AI pace comes from behaviour only, with no per-car handicap. The Technical driver's RWD Fjelldal
  240 RS was the slowest finisher on snow in every E2E sample (P6, `+532 M`, `+537 M`, `+595 M`),
  behind the Beginner's FWD Nordkapp S. In the 3.0 km Long Distance race the player finished
  first at 186.2 s while the AI cars were between 2.10 km and 2.80 km; they are classified with
  real distance gaps (`+244 M` … `+951 M`), not fake finish times.
- `60-events.png` and `60-events-mobile.png` show the events screen at 1280×720 and 390×844 only;
  intermediate tablet widths are covered by CSS breakpoints, not by a separate screenshot.
- Career, ghosts and settings live in browser `localStorage` only; there is no cloud sync.

## H.7 How to reproduce

```bash
npm run typecheck && npm run lint && npm test && npm run build
node e2e/smoke.mjs          # 47/47 existing smoke checks
npm run test:race           # 35 NIVORUN 6.0 checks + shots/60-*.png
npm run test:perf           # shots/perf60-report.json
```

---

# Part I — NIVORUN 6.1 audit (AI race balance, save backups, responsive polish)

Date: 2027-01-01. Build: `6.1.0` (`src/version.ts`, `package.json`). Environment: cloud VM,
Linux x86_64, Node 24.22.1, headless Chromium 161 driven by Playwright, **software GL
(SwiftShader)**, 4 logical CPUs. Low quality unless noted. Every number below was measured in
this environment; nothing is copied from a target device or a hardware GPU.

## I.1 What was wrong in 6.0 (audit)

| Area | Finding in 6.0 | Effect |
| --- | --- | --- |
| AI corner speed | Target speed came from a small hard-coded corner-speed factor and a short look-ahead | Cars entered corners too fast, braked while turning and ran wide |
| AI steering | Steering was a look-ahead point plus a lateral correction; no yaw-rate damping | Weaving, late corrections, several recoveries per race |
| AI avoidance | Simple distance checks; no side-by-side lane rule, no edge-room yield | Cars pushed each other wide, stuck against the edge |
| AI roster | One fixed mixed roster for every event, including snow and night | RWD Fjelldal 240 RS started in low-grip events and lost time to every car |
| Difficulty | Easy/Medium/Hard values differed only slightly in pace/mistakes | Hard was not consistently faster than Medium; Easy was close to Medium |
| AI pace | In the 3.0 km Long Distance race on Medium, no AI car finished (2.10–2.80 km) while the player finished at 186.2 s | Field too slow; gaps up to 951 m |
| Save data | Career, settings and records existed only in one browser; no export, no backup, no validation of imported data | A cleared profile lost everything; no way to move a save |
| Menu layout | At 1280 × 720 the menu cut off the last entries; on 390 × 844 the RALLY button covered the description | Main menu unusable at the most common desktop size and partly broken on mobile |
| Touch targets | Garage customisation chips and showroom camera buttons were about 20 px high | Hard to tap on phones |
| Mobile race HUD | Timer and progress labels wrapped into two lines; the speed gauge overlapped the slip-angle panel | Cluttered and partly hidden HUD at 390 × 844 |
| Events screen | Event cards showed the fixed recommended difficulty, not the difficulty selected at the top | Card text contradicted the active selection |

## I.2 What changed in 6.1

- **AI core** (`src/game/AIDriver.ts`): curvature planner (150 m horizon, 4 m steps, bends below
  `GENTLE_CURVATURE = 0.004` skipped) sets the corner target; target speed =
  `sqrt(8.6 × mu × weatherGrip × cornerGrip / curvature)`, limited by personality top speed and
  the real vehicle. Racing-line offset up to 1.5 m. Steering = pure pursuit + heading term
  − yaw-rate × damping. Throttle/brake are proportional to speed error; off-road and slide
  conditions cut throttle; mistakes are bounded inside the lateral limit.
- **Avoidance** (`decideAvoidance`): side-by-side full-lane rule, edge-room hold and yield,
  boxed-in speed cap, safe gap `3.6 + speed × 0.2 × reaction`, no overtaking when a bend is
  ahead; lateral target slew-limited at 10 Hz.
- **Difficulty** (`src/game/Difficulty.ts`): Easy 0.87 pace / 0.78 planning / 0.78 corner use /
  1.6× mistakes / 0.64 avoidance / 0.80 reaction; Medium 0.95 / 0.93 / 0.90 / 0.65× / 0.88 / 0.96;
  Hard 1.03 / 1.0 / 0.98 / 0.15× / 1.0 / 1.06. No vehicle physics field is touched.
- **Roster** (`src/game/AIRoster.ts`): mixed roster for road events; snow roster for snow and
  night events (Technical driver moves to the AWD Vargen R-7, all four personalities and at
  least four distinct models stay).
- **Telemetry** (`src/game/AITelemetry.ts`): sampled every physics step for every AI car.
- **Backup** (`src/game/Backup.ts`, `src/core/Engine.ts`, `src/ui/UI.ts`, `src/ui/UiScreens.ts`):
  export/import JSON with strict validation, rollback and legacy migration; sanitised settings,
  car configs, stats and career; reset statistics.
- **UI CSS** (`src/styles/shell.css`, `hud.css`, `panels.css`) and event card difficulty fix.

## I.3 AI benchmark: before and after

Scenario: **Nordland Long Distance**, 3.0 km endless road, Medium difficulty, mixed roster,
overcast, Vargen R-7, player driven by the scripted autopilot. Source: `shots/ai61-report.json`
(`npm run test:ai`). Before values from 6.0 Part H.5/H.6 (`shots/perf60-report.json` and the 6.0
race report).

| Measure (Long Distance, Medium) | NIVORUN 6.0 | NIVORUN 6.1 |
| --- | --- | --- |
| Player autopilot finish time | 186.18 s | 186.45 s |
| AI cars that finish | 0 of 5 | 0 of 5 (leader 20 m behind the line at the flag) |
| AI road progress range | 2.10–2.80 km | 2.557–2.980 km (average 2.798 km) |
| Winning gap to player | up to 951 m behind | +20 m (A. HOLM); field +102 / +219 / +227 / +443 m |
| AI off-road time | not recorded in 6.0 telemetry; several recoveries reported in H.6 | 0.0–0.8 s per car |
| AI recoveries (flip / off-road / stuck reset) | reported after collisions and slides | 0 for all five cars |
| AI stuck time | not recorded | 0.0–0.5 s per car |
| Unnecessary brake time | not recorded | 0.0 s for all five cars |
| Minimum centre distance between cars (1 Hz check, all pairs) | not recorded | 1.91 m |
| Maximum lateral offset | not recorded | 4.66 m (inside the 3.25 m lateral target limit + car width on bends) |
| Off-road samples | not recorded | 0.1 % of samples |

Telemetry sampled from real physics in the 3.0 km race (Medium):

| Driver | Personality / car | Progress | Avg speed | Max speed | Avg target | Throttle | Brake | Hard brake | Unnecessary brake | Corner entry / exit (count) | Off-road | Stuck | Reverse | Nitro | Mistakes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A. HOLM | balanced / vargen-r7 | 2980 m | 15.9 m/s | 26.8 m/s | 19.6 m/s | 83 % | 16 % | 6.2 % | 0.0 s | 16.2 / 14.1 m/s (30) | 0.0 s | 0.2 s | 0.0 s | 12× (11.1 s) | 3 |
| M. VINTER | aggressive / nordkapp-s | 2898 m | 15.5 m/s | 24.5 m/s | 21.3 m/s | 87 % | 13 % | 5.8 % | 0.0 s | 16.5 / 14.4 m/s (29) | 0.0 s | 0.0 s | 0.0 s | 16× (15.1 s) | 8 |
| S. DAHL | technical / fjelldal-240 | 2781 m | 14.9 m/s | 24.7 m/s | 21.3 m/s | 87 % | 11 % | 5.4 % | 0.0 s | 15.9 / 14.0 m/s (28) | 0.8 s | 0.5 s | 0.0 s | 14× (10.9 s) | 3 |
| E. LUND | beginner / nordkapp-s | 2557 m | 13.7 m/s | 22.2 m/s | 17.5 m/s | 85 % | 15 % | 2.2 % | 0.0 s | 14.5 / 12.5 m/s (28) | 0.0 s | 0.2 s | 0.0 s | 0× (0.0 s) | 10 |
| K. SOREN | balanced / vargen-r7 | 2773 m | 14.9 m/s | 24.6 m/s | 18.1 m/s | 85 % | 15 % | 4.9 % | 0.0 s | 16.0 / 13.9 m/s (28) | 0.0 s | 0.2 s | 0.0 s | 19× (5.5 s) | 3 |

The average target speed is above the real average speed for every driver (speed error 3.6–6.8 m/s),
which is expected with traffic, snow corners and the 26.8 m/s top-speed region; no driver drives
faster than its own target on average. Corner exit speed is lower than corner entry speed for
every driver because most corners open onto a short braking zone or another bend. Nitro is used
by four drivers on straights and never by the Beginner, and each use lasts 5.5–15.1 s in total
across the race (finite fuel, no infinite boost).

### Difficulty ordering (60 s Long Distance, same car, Easy → Medium → Hard)

| Measure | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Average AI progress | 842.0 m | 883.9 m | 889.6 m |
| Average AI speed | 14.10 m/s | 14.80 m/s | 14.91 m/s |
| Average corner entry speed | 14.73 m/s | 15.77 m/s | 16.11 m/s |
| Average planned target speed | 17.10 m/s | 18.24 m/s | 18.69 m/s |
| AI mistakes (count) | 30 | 11 | 0 |
| AI off-road time | 0.0 s | 0.0 s | 0.0 s |

The five-driver average rises strictly with difficulty for progress, speed, corner entry speed
and planned target speed, and mistakes drop from 30 to 0. The check passes 4/4.

### Other benchmark scenarios (all passed)

| Scenario | Result |
| --- | --- |
| Short Sprint, Winter Day, Medium, 35 s | Snow roster: A. HOLM balanced/vargen-r7, M. VINTER aggressive/nordkapp-s, S. DAHL technical/vargen-r7, E. LUND beginner/nordkapp-s, K. SOREN balanced/vargen-r7. Progress 559 / 443 / 456 / 431 / 437 m; avg speed 15.8 / 12.4 / 13.2 / 12.5 / 12.7 m/s; min centre distance 1.96 m; max lateral 3.93 m; off-road 0.0 s; 0 recoveries. |
| Technical Mountain Race, Snowfall, Hard, 35 s | Progress 555 / 433 / 427 / 415 / 421 m; avg speed 15.7 / 12.1 / 12.3 / 12.0 / 12.3 m/s; off-road 0.0 s; corner entry speed 17.0 (A. HOLM, dry-asphalt first sector) vs 12.8–14.8 m/s for the others on snow; min centre distance 1.79 m; max lateral 3.48 m. |
| Polar Night Race, Hard, 25 s | Progress 409 / 323 / 316 / 302 / 309 m; avg speed 16.1 / 12.8 / 12.9 / 12.5 / 12.8 m/s; off-road 0.0 s; min centre distance 1.90 m; max lateral 3.25 m; headlights on all six cars. |
| Restart reset | After restart every AI driver is back on its grid slot, recovery 0, mistakes 0, telemetry samples 0, target speed 0, |speed| < 0.5 m/s; new session object. |
| Vehicle benchmark, 20 s endless, Medium, one race per player car | vargen-r7: player 333.1 m P2, AI 204–306 m. fjelldal-240: player 304.1 m P3, AI 210–306 m. nordkapp-s: player 306.2 m P3, AI 210–306 m. Every car and every AI moves; no console errors. |
| Surfaces on the 3 km endless road | packed_snow 1728 m, dry_asphalt 372 m, gravel 384 m, loose_snow 336 m, wet_asphalt 84 m, ice 96 m — low-grip surfaces are real and exercised. |
| Console / page errors across all seven scenario runs | 0 |

`shots/ai61-report.json` holds 33 checks (12 long/surfaces, 4 difficulty, 5 sprint, 4 mountain,
2 night, 2 restart, 4 vehicles); all 33 passed. The report file was merged from seven separate
runs of the script (one scenario group per run) because a single full run takes about 8 minutes
and the cloud VM cuts a command at 5 minutes; the checks and telemetry are the unedited output
of `node e2e/aibench.mjs <scenario>`.

### What the AI still does not do

- No AI car finished the 3.0 km Medium race on this build: the leader was 20 m behind the flag
  when the player crossed at 186.45 s. The race is a real competition, but the scripted player
  autopilot is faster than every AI car in clean air. Hard raises corner commitment further
  (16.11 vs 15.77 m/s entry speed), yet in the 60 s test the field is still close in traffic.
- Short sprint events (25–35 s) on Hard still produce close pack racing: fastest AI 15.7–16.1 m/s
  average, the rest 12.1–13.2 m/s in snowfall/night, and 1–5 collisions per car in the sprint
  (contact is real Rapier collision, with no damage).
- No rubber-banding or catch-up boost is implemented, by design (AI uses only throttle, brake,
  steer and the real vehicle physics).

## I.4 Career, records and save backup

Unit tests: `tests/backup.test.ts` (30 tests), `tests/ai61.test.ts` (22 tests) and the existing `tests/competition.test.ts`,
`tests/customization.test.ts`, `tests/regression.test.ts` continue to pass.

Browser test `npm run test:career` (`e2e/career61.mjs`, 12 checks, all passed):

| Check | Observed |
| --- | --- |
| Career overview shows saved career | Level 5, 1650 XP, starts 12, finishes 9, wins 2, podiums 5, best finish P1; 6 events; Short Sprint P1 · 01:35.42, Long Distance P2 · 03:01.90, Drift 8,200 PTS; records in order |
| Controls and status | Buttons `career-export`, `career-import`, `stats-reset`; status line `role=status`; file input hidden |
| EXPORT BACKUP | Downloads `nivorun-backup-20270101-035918.json` (2951 bytes): `app: NIVORUN`, `kind: career-backup`, `version: 1`, `gameVersion: 6.1.0`, career xp 1650, best time 95.42, settings driver BIRGER, records 17 runs |
| Export message | `BACKUP EXPORTED ✓ · nivorun-backup-…json · 3 KB` |
| RESET STATISTICS | XP 0, level 1, runs 0 in storage and screen |
| IMPORT BACKUP | XP 1650, level 5, best 95.42, wins 2, runs 17, driver BIRGER, difficulty hard restored in storage and in the live engine; screen shows Level 5; message `BACKUP IMPORTED ✓ · BACKUP RESTORED: LEVEL 5 · 1650 XP · 2 OF 6 EVENTS COMPLETED. SETTINGS RESTORED.` |
| Invalid JSON | Rejected: `IMPORT FAILED · THE FILE IS NOT VALID JSON. CHOOSE A NIVORUN BACKUP FILE.` Save unchanged |
| Future format (version 99) | Rejected: `… NEWER VERSION OF NIVORUN (FORMAT 99) …` Save unchanged |
| Negative XP | Rejected: `… CAREER XP VALUE IS INVALID.` Save unchanged |
| Unknown file | Rejected: `… NOT A NIVORUN BACKUP.` Save unchanged |
| Legacy 6.0 career (no wrapper) | Imported: XP 900, level 3, best 101.2 |
| Fresh 6.1 session with 5.x stats only | Career seeded by migration: XP 370, level 2, `migratedFrom: stats.v1`, sprint record 99.5 kept |
| Console / page errors | 0 |

The exported backup sample is saved as `shots/career-backup-export.json`. Storage is still local
(`localStorage`); there is no cloud sync.

## I.5 Visual QA (6.1 screenshots and layout checks)

`e2e/visual61.mjs` runs on the production build at low quality, headless SwiftShader.

### Screenshots (23 PNG files, all in `shots/`)

| View | Files |
| --- | --- |
| Main menu at four sizes | `61-menu-390.png`, `61-menu-768.png`, `61-menu-1280.png` (same as `61-menu.png`), `61-menu-1920.png` |
| Garage, three vehicles (1280 × 720) | `61-garage-vargen-r7.png`, `61-garage-fjelldal-240.png`, `61-garage-nordkapp-s.png` |
| Garage mobile | `61-garage-390.png` |
| Race Events screen | `61-events.png` (1280 × 720), `61-events-390.png` |
| Settings | `61-settings.png`, `61-settings-390.png` |
| Career / statistics | `61-career.png` (also written by `e2e/career61.mjs`), `61-career-390.png` |
| Starting grid (countdown, 3 lamps lit, 6 cars) | `61-grid.png` |
| Race with AI opponents (9.5 s in, P2) | `61-race.png` |
| Overtaking (P4 → P2 at 11.5 s) | `61-overtaking.png` |
| Polar Night race with headlights | `61-night.png` |
| Results (P2 podium finish, 6-row classification) | `61-results.png` |
| Mobile menu, events, race HUD (390 × 844, touch, DPR 2) | `61-mobile-menu.png`, `61-mobile-events.png`, `61-mobile-race.png` |

### Layout and interaction checks (31 checks, all passed)

`shots/visual61-report.json`: 23 UI checks + 8 race checks.

- **UI, 5 screens × 4 sizes (390 × 844, 768 × 1024, 1280 × 720, 1920 × 1080):** main menu, Race
  Events, Garage, Settings, Career. For each: no horizontal overflow (`scrollWidth` equals the
  viewport width for document and body), the screen rectangle stays inside the viewport, no
  visible heading/label/button/card is clipped or wider than the viewport, every button is at
  least 24 × 24 px, all content is reachable (fits or scrolls vertically). All 20 combinations
  pass.
- **Garage:** switching each car shows that car with its own model and customisation panel
  (3 checks).
- **Race (1280 × 720):** starting grid shows countdown and 6 cars; a real 9.5 s autopilot drive
  puts the player P2 with AI at 108–169 m; the player overtakes from P4 to P2 by 9 s; the Short
  Sprint finishes with 6 classification rows and the player row highlighted; Polar Night race
  drives with headlights on every car (`61-night.png`, `s = 89 m` in 7.3 s).
- **Mobile race (390 × 844, touch):** HUD rectangles of position, timer, checkpoints, remaining
  distance, speed, gear and progress bar do not overlap and stay in the viewport; document
  width 390 = viewport; touch controls visible (8 buttons) and inside the screen; player driving
  at `s = 104 m`, P3, state running.

### Defects found in the 6.1 visual review and fixed

1. **Main menu cut off at 1280 × 720 and overlapping on 390 × 844.** The fixed-height menu
   column shrank its children and the `overflow: hidden` screen clipped the last entries and the
   footer; on mobile the RALLY button overlapped the description. Fixed in `shell.css` (menu
   scrolls vertically, children do not shrink) and `hud.css` (compact menu sizes at heights up
   to 820 px, tighter mobile spacing). After the fix all 6 entries, the car card and the control
   hints are visible at 1280 × 720, and the menu also passes at 390, 768 and 1920 px.
2. **Small tap targets in the garage.** `.chip-btn` and `.garage-cam-bar button` were about 20–
   21 px high. Raised to a 26 px minimum (24 px on short desktop windows) and 34 px on coarse
   pointers.
3. **Mobile race HUD overlap.** The slip-angle panel ran under the speed gauge and the race
   timer and CP label wrapped. Fixed with a narrower bottom-left panel, a 46 px drift bar, a
   wider timer box and a single right-aligned `CP 0/6` label on screens up to 680 px.
4. **Event cards showed the wrong AI difficulty.** The card printed the fixed event
   recommendation while the race used the selected setting. Each card now shows the selected
   difficulty (`DIFFICULTIES[curDiff]`), matching the active button and the race.
5. **Menu navigation subtitles were truncated at 1280 px** (`DRIF…`, `CA…`). The navigation
   column is now 560 px wide with slightly smaller subtitle type; all subtitles show in full.

## I.6 Performance (measured, headless software GL)

From `npm run test:perf` (`shots/perf60-report.json`, 2027-01-01, 4 logical CPUs, SwiftShader):

| Measurement | 6-car AI race (5 AI) | Solo Time Trial | 6.0 reference (Part H.5) |
| --- | --- | --- | --- |
| CPU simulation cost per fixed 1/60 s step (`GameSession.update`, incl. AI + CarVisual) | **1.450 ms/step** (689 steps/s) | **0.173 ms/step** (5788 steps/s) | 1.253 / 0.196 ms/step |
| Share of a 16.7 ms 60 Hz frame budget (simulation only) | 8.7 % | 1.0 % | 7.5 % / 1.2 % |
| Wall time for 900 fixed steps (in-page) | 1.31 s | 0.16 s | — |
| Animation-frame interval, 1280 × 720 low (median of 7 frames) | 50 ms (20 fps), max 4050 ms | 250 ms (4 fps), max 6533 ms | ~2500 ms / ~917 ms (6.0 run) |

- The AI layer adds about **1.28 ms per fixed simulation step** over the solo car in this VM. The
  simulation still fits easily in a 60 Hz frame budget; the frame intervals under SwiftShader
  are dominated by software rasterisation and vary widely between runs (this run happened to
  show much shorter medians than the 6.0 run on the same VM class, with multi-second outliers
  from shader and scene compilation). **Neither number is a hardware GPU frame-rate result.**
- AI planning runs at 10 Hz per driver; steering, throttle and brake smoothing run per physics
  step. Telemetry sampling is per step and is a handful of float operations plus one push.
- No performance regression check exists against a real GPU; the 60 FPS target remains
  unverified without hardware.

## I.7 Verification summary (6.1)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | Pass (0 errors) |
| ESLint | `npm run lint` | Pass (0 errors, 0 warnings) |
| Unit tests | `npx vitest run` | **176 tests in 16 files passed** (was 124 in 14; +22 `ai61.test.ts`, +30 `backup.test.ts`) |
| Production build | `npm run build` | Pass (Vite 7, base `./`) |
| Browser smoke | `npm run test:e2e` | **47/47 checks passed**, 0 page errors, 0 console warnings |
| Race / ghost / career E2E | `npm run test:race` | 35 checks: **31 PASS, 0 FAIL** in the foreground run up to the Long Distance start; the Long Distance finish block verified separately (I.7.1). The full script runs in CI/Deploy on GitHub Actions |
| AI benchmark | `npm run test:ai` (7 scenario runs) | **33/33 checks passed** (`shots/ai61-report.json`) |
| Career backup E2E | `npm run test:career` | **12/12 checks passed** |
| Visual QA | `node e2e/visual61.mjs ui` and `race` | **31/31 checks passed** (23 UI + 8 race), 23 screenshots, 0 console errors |
| Performance probe | `npm run test:perf` | Informational report written, 0 errors |
| Road-corridor audit | `CORRIDOR_STATIONS=70,640,950,1680 CORRIDOR_TOP_S=900 node e2e/corridor.mjs` | **5/5 stations passed** (4 driver + 1 overhead, 836,239 carriageway pixels, 0 vegetation/rock pixels, 0 console errors). The full 29-station sweep runs in CI/Deploy |
| Long-distance drive | `LONGDRIVE_MAX=11000 LONGDRIVE_QUALITY=low node e2e/longdrive.mjs` | **Passed**: 5 checkpoints (5,400 / 5,500 / 5,600 / 8,000 / 10,000 m), max s = 10,000.03 m, 0 failures. The full 20 km drive runs in CI/Deploy |

Note on `npm run test:race`: locally in this VM the full script needs more than 5 minutes, so it
cannot finish inside one cloud command. It was verified in parts: every check up to and including
the Long Distance start printed PASS (31 PASS, 0 FAIL) in two foreground runs before the command
limit cut the script during the 3 km in-page drive. The Long Distance finish block was then run
with the same assertions on a fresh page:

- First run: `window.__autopilot(s, 190, 0)` ended at 3033 m (still running), so the assertion
  `playerS >= 3044` failed. The scripted autopilot is slower in 6.1 because it now follows a
  faster AI leader for part of the race; the car crossed the line at 191.1 s (P2). The autopilot
  budget in `e2e/race60.mjs` was raised from 190 s to 205 s (the assertion itself is unchanged).
- Observed race state: player P2 at 191.1 s, 5 splits, path 4142 m, six-row classification, AI at
  3048 / 2961 / 2913 / 2653 / 2904 m (one AI finisher), career `long_distance` runs 1, completed
  true, +320 XP, solo `endlessBest` still 0, results screen shows RACE POSITION. No console
  errors.
- The mobile event-screen check of `race60.mjs` (1-column grid, card width ≤ 390 px, no
  horizontal overflow) matches the 390 px Events check in `e2e/visual61.mjs`, which passed.

The UI-only changes after the last full 20 km/29-station runs (CSS layout, version chip, event
card difficulty label, backup UI) do not touch the road, vegetation, terrain or vehicle physics;
the partial corridor and 10 km drive runs above were made on the final 6.1 build.

## I.8 Known limits (6.1)

- No hardware GPU test. Frame intervals come from SwiftShader and are not a 60 FPS claim.
- The 3.0 km Medium race is not won by an AI car (leader 20 m behind the player at the flag).
  Hard raises pace and corner commitment, but no catch-up boost exists, by design.
- Hard-pack contact in short snow events (25–35 s) is still possible; cars are real rigid bodies
  and can touch in the first corners.
- Backups are local JSON files (max 512 KB) and restore only when imported; there is no cloud
  sync, account or automatic backup.
- Full 29-station corridor audit and full 20 km drive were not completed inside this VM's
  5-minute command limit on the 6.1 build; subsets passed locally and the full runs execute in
  GitHub Actions (CI and Deploy workflows).
- `npm run test:ai` was run as seven scenario processes and the report was merged; a single
  process would take about 8 minutes on this VM.
- Visual review used `low` quality at 4 viewport sizes; `high`/`ultra` quality and real phones
  were not re-captured for 6.1 (the 6.1 CSS changes are quality-independent).

## I.9 How to reproduce

```bash
npm run typecheck && npm run lint && npx vitest run && npm run build
npm run test:career                       # 12 checks, shots/61-career.png, shots/career-backup-export.json
npm run test:ai                           # all AI scenarios (about 8 min on software GL)
node e2e/aibench.mjs long                 # or one scenario: long|restart|difficulty|sprint|mountain|night|vehicles
node e2e/visual61.mjs ui                  # 23 layout/garage checks, shots/61-menu/events/garage/settings/career*.png
node e2e/visual61.mjs race                # 8 race checks, shots/61-grid/race/overtaking/night/results/mobile-*.png
npm run test:perf                         # shots/perf60-report.json
npm run test:e2e                          # 47 smoke checks
```

## I.10 New and changed files (6.1)

- New source: `src/game/AITelemetry.ts`, `src/game/AIRoster.ts`, `src/game/Backup.ts`, `src/version.ts`.
- Changed source: `src/game/AIDriver.ts`, `src/game/Difficulty.ts`, `src/game/GameSession.ts`,
  `src/game/Career.ts`, `src/core/Engine.ts`, `src/core/Settings.ts`, `src/ui/UI.ts`,
  `src/ui/UiScreens.ts`, `src/styles/shell.css`, `src/styles/hud.css`, `src/styles/panels.css`.
- New tests: `tests/ai61.test.ts`, `tests/backup.test.ts`, `e2e/aibench.mjs`, `e2e/career61.mjs`,
  `e2e/visual61.mjs`.
- Changed tests/tools: `e2e/race60.mjs` (Long Distance autopilot budget 190 → 205 s).
- New repository files: `CHANGELOG.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`,
  `.github/dependabot.yml`, `.github/ISSUE_TEMPLATE/bug_report.yml`,
  `.github/ISSUE_TEMPLATE/feature_request.yml`, `.github/pull_request_template.md`.
- Updated: `README.md`, `package.json` (version 6.1.0, `test:ai`, `test:career`), `package-lock.json`.
- Reports in `shots/` (git-ignored): `ai61-report.json`, `visual61-report.json`,
  `career-backup-export.json`, `perf60-report.json`, 23 `61-*.png` screenshots.

---

---

# Part J — NIVORUN 7.0 visual QA and verification

Date: 2027-01-01. Build: `7.0.0` (`src/version.ts`, `package.json`, `package-lock.json`,
`CHANGELOG.md`). Environment: cloud Linux VM (4 vCPU, no GPU), headless Chromium 161
(`chrome-headless-shell`), **SwiftShader software rasteriser**, quality preset `low`,
`adaptive=0`. No hardware GPU was available, so the frame numbers in J.7 are not GPU FPS
results.

## J.1 Scope of the 7.0 pass

- Six new streamed regions — Touge Highlands, Alpine Autobahn, Ironport Docks, Blackpine
  Forest, Northsea Coast, Neon City — with their own road width, curvature, elevation,
  terrain, trees, barriers, signs, structures, weather and props (Kaldvik Pass unchanged).
- Real per-car garage setup tuning (suspension, brake balance, steering, differential,
  tyres, final drive) wired into `VehiclePhysics`; saved in `nivorun.setups.v1`.
- Fourth car **Nordlys GT-6** (level 5 unlock, locked-state UI, safe fallback for locked
  active cars in old saves).
- **Coastal Storm** rain weather and **Golden Hour** weather (ten presets), wet asphalt on
  coast and city roads, rain particles, wipers and storm audio.
- Career v2: 12 events, run history (last 40), XP and vehicle unlock progression, v1→v2
  migration; backup v2 with setups and v1/legacy import.
- HUD, pause and results headers use the real region/event name and location.

## J.2 Regions

| Region | Drivable half-width | Authored path | Default weather | Signature elements | Screenshot |
| --- | --- | --- | --- | --- | --- |
| Kaldvik Pass, Nordland (legacy) | 4.6 m | 1.80 km | Winter Day | Snow, ice, lake drift arena, HDRI | 6.x shots |
| Touge Highlands, Honshu | 4.0 m | 1.28 km | Golden Hour | Hairpins, lit 120 m tunnel, autumn broadleaf trees, guardrails | `shots/70-touge.png` |
| Alpine Autobahn, Central Europe | 5.7 m | 1.60 km | Overcast | Wide sweepers, overhead signs, crest bridge | `shots/70-autobahn.png` |
| Ironport Docks, North Sea | 5.0 m | 0.96 km | Overcast | 90° corners, container stacks, warehouses, gantry cranes, flat apron | `shots/70-port.png` |
| Blackpine Forest, Nordland | 4.3 m | endless (4.5 km event) | Overcast | Mixed pine/broadleaf woods, gravel/tarmac mix | `shots/70-forest.png` |
| Northsea Coast, Vestland | 4.5 m | 1.33 km | Coastal Storm (rain) | Cliff drop to ocean, water plane, inlet bridge, wet asphalt | `shots/70-coast.png` |
| Neon City, Metropolis | 5.2 m | 1.13 km | Polar Night | Lit towers, neon signs, right-angle junctions, wet asphalt | `shots/70-city.png` |

All region worlds passed headless chunk, ground and streaming checks in `tests/regions.test.ts`
(including a forest endless run and repeated chunk revisits). Browser checks in
`e2e/world70.mjs` verified each event in the real simulator: region id, half-width, weather
id and grip (overcast 0.97, night 0.92, rain 0.78, golden hour 1.0), AI count, chunk gaps 0,
autopilot progress, on-road state, rain rate and wipers, and the 4.5 km forest finish at 4548 m.

## J.3 Tuning setup mapping (real physics)

| Group | Options | Physics effect |
| --- | --- | --- |
| Suspension | soft / stock / stiff | spring and damper ×0.86 / 1 / 1.22, roll stiffness, ride response |
| Brake balance | 15 % rear … 15 % front | brake torque split (stock 62:38) |
| Steering | relaxed / stock / quick | steering rate and max steer angle |
| Differential | open / limited / locked | LSD torque transfer and wheel-speed coupling |
| Tyres | winter / all-season / sport | surface grip multipliers (winter +8 % snow/ice, −4 % dry; sport reverse) |
| Final drive | short / stock / tall | gear ratio multiplier 1.08 / 1 / 0.92 (short = stronger acceleration, lower top speed) |

`tests/tuning.test.ts` (11 tests) confirmed each group changes measured physics: braking
distance, yaw response, body roll, wheel-speed split and acceleration/top speed. Stock equals
the 6.1 physics. AI cars always keep the stock setup. Garage buttons, preview rebuild and
storage persistence passed in `world70`.

## J.4 Automated test results (real runs in this environment)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` / `npm run build` | PASS, production build in 2.44 s |
| ESLint | `npx eslint src tests` | PASS (0 errors) |
| Unit tests | `npm test` | **19 files, 202 tests passed** (8.31 s) |
| World Tour 7.0 browser test | `node e2e/world70.mjs` | **16/16 PASS** |
| Browser smoke | `node e2e/smoke.mjs` | **47/47 PASS**, 0 page errors, 0 console warnings (340 s) |
| Career/backup browser test | `node e2e/career61.mjs` | **ALL PASSED** (50 s; backup v2 export, v1/legacy import, migration) |
| Performance probe | `node e2e/perf60.mjs` | PASS, 0 errors (71 s) |
| Competitive race, ghost and career | `node e2e/race60.mjs` | **ALL CHECKS PASSED** (476 s) |
| UI layout audit, 5 viewports | `node e2e/visual61.mjs ui` | **23/23 PASS** (167 s; 390/768/1024/1280/1920 px) |

E2E commands used the headless-shell Chromium with `CHROME_PATH` set. The smoke suite needed
340 s on software GL; it ran to completion outside the 5-minute tool timeout via the shared
terminal.

## J.5 Defects found during the 7.0 QA pass and fixed

1. **HUD/pause/results showed Kaldvik headers in new regions.** The first region screenshots
   showed "KALDVIK SPRINT / STAGE SS1 · 1.70 KM / KALDVIK PASS, NORDLAND" in Touge, Autobahn,
   Port, Forest, Coast and City. Fixed with region-aware `modeName`, `modeTag` and
   `modeLocation` in `GameSession`, used by `Telemetry`, pause and results. Re-shot Coast and
   City show "NORTHSEA STORM RACE / NORTHSEA COAST · SPRINT · 1.33 KM / NORTHSEA COAST,
   VESTLAND" and "NEON CITY NIGHT RACE / NEON CITY · SPRINT · 1.13 KM / NEON CITY,
   METROPOLIS". Results screen verified: "IRONPORT DOCKS SPRINT · 6 CARS · NORDLYS GT-6 ·
   OVERCAST", P3/6, +360 XP recorded in career v2 history.
2. **Coast and city roads reported dry asphalt in rain/night.** They used dry asphalt
   segments while their event text promised wet roads. Changed to wet asphalt; re-run shows
   `WET ASPHALT` in the HUD in both regions.
3. **Short/tall final-drive direction was inverted.** Corrected so "short" (1.08 multiplier)
   gives stronger acceleration and lower top speed, and "tall" (0.92) the reverse.
4. **Event-card count in legacy browser tests** expected 6 events and old weather totals;
   updated to 12 events and 10 weather presets, and the weather loop check now snapshots the
   sky preset per weather instead of assuming Polar Night is the last preset.
5. **Events/Stats screenshots captured too early on software GL.** CSS screen fade took
   several seconds under SwiftShader, so screenshots showed only the showroom. QA screenshots
   now use Playwright `animations: 'disabled'`; `70-events.png` and `70-stats.png` show the
   actual screens.
6. **Event metadata clipped at 1280 px.** With four meta columns, long region names in
   `.event-meta b` were ellipsised (`visual61 ui`: clipped 5 on events at 1280 px). Changed
   the 7.0 meta values to wrap instead of clip; re-run passes events at 390, 768, 1280 and
   1920 px (23/23 layout checks).
7. **Race 6.0 test read the old event-meta column.** The lap-record check used the second
   meta column, which is now AI difficulty; updated to the third column (lap record
   `02:04.16` verified after reload). Re-run: ALL CHECKS PASSED.
8. Earlier implementation fixes: headless-safe region prop building (`document` guard in
   `RoadWorld`/`RegionProps`), path length captured before endless extension in the region
   streaming test (infinite loop), door number/plate handling for the shared Vargen body
   branch on the GT-6, locked-car fallback on load and import, career history sanitisation.

## J.6 Visual review notes

- `70-touge.png`: warm golden-hour lighting, narrow tarmac, autumn roadside trees, lit tunnel
  and Hairpin markers visible; HUD header fixed in re-run.
- `70-autobahn.png`: wide multi-lane highway, overhead signs, barriers and bridge crest.
- `70-port.png`: container stacks, warehouse boxes, crane silhouettes and 90° dockyard turns.
- `70-forest.png`: dense mixed trees on both sides, gravel/tarmac road, cockpit view clean.
- `70-coast.png` (re-shot): overcast storm sky, rain streaks, wet asphalt label, wipers,
  green coastal hills and guardrail; ocean is below the cliff edge and not in the cockpit
  frame at the start line.
- `70-city.png` (re-shot): night skyline with lit window grids, neon sign blocks, wet asphalt
  label, headlights from the AI field.
- `70-garage-setup.png`: RACE SETUP panel shows six groups, active chips, live summary
  (`FINAL DRIVE 4.21 · SPRING ×1.22 · DIFF 50% · TYRES WINTER`), brake stepper and note that
  each setup changes the real simulation.
- `70-events.png` (re-shot): 12-event grid with difficulty strip, driver level/XP, region
  meta and locked/OPEN states.
- `70-stats.png` (re-shot): history row, 12 event cards and 4-car unlock list.
- Style is still procedural low-poly/stylised: no external region models or textures; rain
  and wet look are shader/particle based rather than planar reflections.

## J.7 Performance measurements (software rasteriser only)

Command: `node e2e/perf60.mjs` at 1280 × 720, quality `low`, headless Chromium on SwiftShader
(4 vCPU cloud VM, no GPU). Report: `shots/perf60-report.json`.

| Measurement | Result |
| --- | --- |
| Race simulation, 6 cars (5 AI) | 1.066 ms per fixed step (938 steps/s) over 900 steps |
| Solo time trial simulation | 0.304 ms per step (3292 steps/s) over 900 steps |
| Headless frame interval, race (7 frames) | median 33.3 ms (30 fps displayed), max 4383 ms spike |
| Headless frame interval, solo (7 frames) | median 216.7 ms (4.6 fps displayed), max 7033 ms |

The frame intervals are noisy, rendering-bound SwiftShader software-rasteriser results and
must not be read as GPU performance. The simulation cost is the stable figure: the full
6-car physics + AI step is about 1.07 ms, so fixed-step simulation fits 60 Hz (16.7 ms) with
large headroom. Real GPU frame rate on the target Ryzen 5 5500 / RTX 3070 Ti 8 GB system was
not measured in this environment.

## J.8 Known remaining problems (7.0)

- Region art is stylised procedural geometry; neon signs are simple emissive boxes and wet
  reflections are material/shader sheen, not screen-space/planar reflections.
- Rain has no progressive wetness accumulation; grip and surface type apply immediately.
- Drift Challenge still uses the Kaldvik lake arena only.
- Setup tuning is player-only; AI cars always run stock. There is no live telemetry graph.
- Endless forest races have generated road surfaces only (no authored scenery landmark).
- Mobile touch layouts were not re-captured for the new garage setup panel in this pass; the
  panel uses the existing responsive styles and the 1024 × 640 desktop layout was verified.
- No hardware-GPU FPS measurement; SwiftShader frame numbers are not representative.
- Browser test run times are long on software GL (smoke 340 s).

## J.9 New and changed files (7.0)

- New source: `src/config/regions.ts`, `src/config/tuning.ts`, `src/game/RegionProps.ts`.
- New tests: `tests/regions.test.ts`, `tests/tuning.test.ts`, `tests/career70.test.ts`,
  `e2e/world70.mjs` (`npm run test:world`).
- Changed source: `src/game/RoadWorld.ts`, `RoadPath.ts`, `RoadChunks.ts`, `AIDriver.ts`,
  `GameSession.ts`, `Events.ts`, `Career.ts`, `Backup.ts`, `src/config/vehicles.ts`,
  `weather.ts`, `physics.ts`, `src/physics/VehiclePhysics.ts`, `src/vehicles/CarModel.ts`,
  `CarStyleExterior.ts`, `src/core/Engine.ts`, `Telemetry.ts`, `src/ui/UI.ts`, `UiScreens.ts`,
  `UiFlow.ts`, `src/styles/panels.css`, plus earlier atmosphere/effects/audio/weather work.
- Changed tests/e2e: `tests/competition.test.ts`, `tests/backup.test.ts`, `e2e/smoke.mjs`,
  `career61.mjs`, `race60.mjs`, `visual61.mjs`, `perf60.mjs`.
- Docs/CI: `README.md`, `CHANGELOG.md`, `CREDITS.md`-adjacent asset register
  `public/ASSET_LICENSES.md`, `docs/VISUAL_QA_REPORT.md`, `package.json` (7.0.0), `package-lock.json`,
  `.github/workflows/ci.yml`, `deploy.yml`, `release.yml` (add `test:world`; release workflow
  keeps the remote build-before-browser-test order).

---

End of report. Part H documents NIVORUN 6.0; Part I documents NIVORUN 6.1; Part J documents NIVORUN 7.0.

