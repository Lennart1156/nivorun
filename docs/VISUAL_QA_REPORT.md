# NIVORUN 3.0 — Visual QA Report

Report date: 2026-12-29. Build under test: production bundle `dist/assets/index-CakbNS2f.js`
(commit `acc73eaa`, Vite production build, `npm run build`).

## 1. Scope and environment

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

## 2. View-by-view observations (final build)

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

## 3. Defects found by this visual QA and fixed in this cycle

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

## 4. Before / after compared with NIVORUN 2.0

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

## 5. Quality checks that passed on this build

- `npm run typecheck`, `npm run lint`: 0 errors.
- `npm test` (Vitest): 5 files, 39 tests passed (includes `tests/cockpit.test.ts`).
- `npm run build`: production bundle built, `index-CakbNS2f.js` 5.27 MB (chunk-size warning only).
- `npm run test:e2e` (`e2e/smoke.mjs`, desktop + mobile): 38/38 checks passed, 0 failures, 0 page
  errors, 0 console warnings on this build (cockpit start, headlight cycle, fog lamps, wipers, live
  mirror render targets 192×96, camera order, keyboard, gamepad stub, touch, settings persistence).
- Visual run: 20 + 3 views captured, 0 console errors, 0 page errors in the resumed pass.

## 6. Measured render statistics (1920 × 1080, High preset, software GL)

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

## 7. Remaining visual limitations (not fixed in this cycle)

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

## 8. How to reproduce

```bash
npm ci
npm run build
node e2e/visual.mjs        # 20 views + mobile at 1920x1080 high, writes shots/ and shots/visual-metrics.json
npm run test:e2e           # browser smoke test (desktop + mobile), 38 checks
```

On software GL the full 1080p run takes roughly 40–55 minutes; use
`VISUAL_W=1280 VISUAL_H=720 VISUAL_NO_METRICS=1 node e2e/visual.mjs` for a fast pass.
