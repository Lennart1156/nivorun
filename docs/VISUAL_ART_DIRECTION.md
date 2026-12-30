# NIVORUN 3.1 — Visual Art Direction

> **3.1 additions:** the standards below are extended by the road-corridor rule (no tree or rock
> within `roadHalfWidth + shoulderBuffer + objectRadius`, and no bush within
> `roadHalfWidth + bushShoulderBuffer + objectRadius`, of the whole centreline — see
> `src/config/environment.ts` and `docs/VISUAL_QA_REPORT.md` §9), three procedural pine variants
> with roadside bushes, pearl iridescent paint alongside metallic/gloss/matte, physical PBR
> windscreen glass, backlit cockpit switches, soft volumetric headlight cones, a moon disc with
> halo, soft-edged aurora curtains, dark rim-lit mountain silhouettes, cracked asphalt and
> stronger surface-specific tyre tracks and snow spray.

This document defines the visual target for **NIVORUN 3.0 (Kaldvik After Dark)** and the principles
that drive every rendering decision in the game. It is written for developers and artists who touch
the renderer, the procedural car builder, the weather presets or the UI.

## 1. Reference and inspection limits

- The visual reference is the atmosphere of **RAVE34** (<https://rave34.net/de>): a low-key winter
  night, warm analogue instrumentation and a driver-seat camera inside a cold blue-black forest.
- **Limitation, stated plainly:** RAVE34 is a WebGL game that could not be rendered in the CI
  software-GL environment used for this project (SwiftShader only, no GPU, no interactive audio).
  The reference was therefore studied through publicly served page text, engine hints and CSS
  (layout, palette tokens, camera/focal hints, HUD wording, "after dark" wording), **not** through
  rendered pixels. No screenshot, model, texture, logo, track, sound or code from RAVE34 was used or
  copied. Everything in NIVORUN is independently built with Three.js, Rapier and procedural assets.
- The goal is not to imitate a screenshot, but to reproduce the *reasons* the reference feels
  immersive: restrained light, believable optics, tactile instrumentation, deep silhouettes and a
  quiet HUD.

## 2. Visual target

> A real car, on a real mountain road, at night, in falling snow — seen from the driver's seat.

The player should be able to recognise the following in the first ten seconds of a run:

1. The road ahead, lit by two warm, controlled headlight beams with snow flakes flashing through them.
2. A dense wall of snow-laden pines fading into near-black silhouettes and blue haze.
3. A dark, believable dashboard with an amber analogue instrument cluster and a steering wheel that
   turns with the actual wheels.
4. A restrained HUD that leaves the scene in charge.

## 3. Lighting philosophy

| Principle | Implementation |
| --- | --- |
| Cold night, warm lamps | Ambient, hemisphere, moonlight and fog are cold blues (`#24395f`, `#0a1424`); headlights, fog lamps and the instrument cluster are warm ivory/amber (`#fff0d2`, `#ff9a52`). |
| Local light, not global light | The two headlight spots are narrow (low beam 0.50 rad, high beam 0.40 rad) with decay 1.5 and a distance limit (85 m / 140 m). They do not lift the whole forest uniformly. |
| Scattering belongs to the air | Additive light cones are attached to the lamps and scale with an atmosphere factor derived from snowfall and fog density. In clear air the cones disappear. Snow flakes inside the beams are brightened and tinted warm in the snow shader. |
| Analogue glow, not neon | The dashboard canvas is drawn in amber on near-black with soft needle glows. Emissive materials stay low except for lamps (head, tail, reverse, markers). |
| Bloom is for light sources | UnrealBloom threshold 2.35, strength ≈ 0.17–0.45. Only HDR emitters (lamp lenses, lit flakes, sun/sky highlights) cross the threshold. |
| Preserve shadow detail | ACES Filmic tone mapping with per-weather exposure, contrast 1.045 and a slight cool shadow lift. Snow never clips to pure white; forests never crush to pure black. |

## 4. Main colour palette

| Role | Hex | Notes |
| --- | --- | --- |
| Deep navy sky | `#03060f` → `#0b1830` | `after_dark` zenith/horizon |
| Cold blue haze | `#0a1424` | fog colour, after dark |
| Cold ambient / hemi | `#24395f` / `#070d18` | keeps shadow side readable |
| Moon / sun tint | `#9db8ea` | low-intensity blue-white key |
| Snow natural white | scene colour | lit by moon and lamps, not a flat UI white |
| Forest silhouettes | `#060c17` → near black-green | trees darken with distance through fog |
| Headlight ivory | `#fff0d2` (low) / `#fff6e6` (high) | warm white, controlled bloom |
| Fog lamp amber | `#ffd9a6` | wider, shorter throw |
| Instrument amber | `#ff9a52`, needle `#ff804a` | analogue cluster |
| Cluster warning | `#ff3a24` red, `#5fe08a` green, `#5aa8ff` blue | lamps only |
| HUD frost white | `#eef1f4` | text and chips |
| HUD coral accent | `#ff897b` / `var(--orange)` | stage accent, primary buttons |

Saturation stays near 1.08; no synthetic magenta/teal washes.

## 5. Camera philosophy

- **Cockpit first.** Every driving session starts in the cockpit camera. The other four views
  (`chase`, `hood`, `bumper`, `orbit`) remain on the `C` key in the original order after `cockpit`.
- **Lens, not a floating eye.** The cockpit field of view is derived from a 35 mm full-frame
  equivalent focal length (default **21 mm ≈ 59.5° vertical**). The post-process adds a subtle barrel
  distortion (default 0.12), a controlled vignette (default 0.5, stronger in the cockpit), optional
  chromatic aberration (off by default) and radial speed blur driven by real speed.
- **Seat adjustments.** Height, forward/back, lateral position, view tilt, focal length, distortion,
  vignette, chromatic aberration and live mirrors are exposed in *Settings → Camera*.
- **Natural motion only.** Head bob comes from suspension frequency and acceleration; a small
  lateral head sway follows yaw rate × speed. Speed is expressed through FOV widening, motion blur
  and road texture, never through arbitrary shake.
- **Mirrors.** Three live mirrors (left, right, interior) render from low-resolution cameras placed
  at the mirror glass, refreshed every 3rd–6th frame depending on the graphics preset, on a
  dedicated layer so the glass never renders itself. Mirrors can be disabled for performance
  (the glass then shows plain dark tinted glass).
- **Windshield.** Glass uses a translucent PBR material, a tinted surface and a frost overlay in the
  grade shader (crystalline build-up along the screen edges in snowfall). Two wipers parked on the
  cowl sweep the windscreen and are driven by the simulation's wiper state.

## 6. Material standards

- **Car paint**: metallic/gloss/matte PBR + clearcoat-like response, procedural flake, garage
  swatches. Paint must react to headlights and environment reflections.
- **Glass**: `MeshPhysicalMaterial`-style transmission tint, low opacity outside, high specular.
  Never a flat blue plane.
- **Rubber, plastic, chrome, aluminium, interior trim** are distinct materials with different
  roughness/metalness, so trim never reads as metal.
- **Snow and ice** (`src/game/Textures.ts`): procedural detail with roughness variation, normal
  detail and colour variation; packed snow, loose snow, deep snow, ice, gravel, dry and wet asphalt
  each have their own roughness/reflectivity profile. Ice is smoother and more reflective, but not a
  mirror.
- **Tyres**: tread pattern, sidewall, brake discs, calipers and hub detail are part of the wheel
  builder.

## 7. Environmental detail standards

- **Road**: ribbon mesh with banking, elevation, shoulders, snowbanks, guardrails, snow poles,
  reflectors, warning signs, rocks, bridges and hairpins from the Kaldvik Pass generator. The road is
  sunk into terrain ribbons so it reads as part of the landscape.
- **Forest**: procedural conifers with trunks, multiple tiers of drooping snow-laden branches,
  height/rotation variation and multiple archetypes, drawn with instancing per chunk. Trees near
  the road edge frame headlight beams; distant trees fade to silhouettes in fog rather than popping.
- **Atmosphere**: distance/exponential fog driven by weather, height tinting, aurora and stars in
  night presets, wind-driven snowfall, spray and dust from real wheel contact points.
- **Surface interaction**: tyre tracks follow real contact patches, steering, slip and surface type.

## 8. Vehicle visual standards

- Three original fictional cars (Vargen R7, Nordkapp S, Fjelldal 240) built procedurally from
  body-key lofts, cabin glass, trim, lights, wheels and an interior. No real-world manufacturer
  design is reproduced.
- The cockpit includes: dashboard with binnacle, two analogue dials, centre stack, vents, climate
  knobs, glovebox seam, steering wheel with spoke and centre marker, column shroud, gear lever,
  seats with headrests, door cards with armrests, pulls and speakers, pedals, A-pillar and roof
  header trim, sun visors, rear-view mirror, side mirrors, windscreen and wipers.
- The instrument cluster (512 × 188 canvas, redrawn at ≤ 12.5 Hz) shows speedometer, tachometer
  with redline, gear, digital speed, boost/throttle micro bars and warning lamps for handbrake,
  headlights, high beam, turn indicators and engine/limiter.

## 9. Performance constraints

- WebGL2 baseline, no engine rewrite. One post chain: Render → Bloom → Output → Grade → SMAA.
- Instanced trees/props, chunk streaming, pooled particles (snowfall 300–5500 points by effects
  density, 900-slot spray ring), pooled tire tracks (150 quads, 34 s fade).
- Mirrors: three tiny render targets (192×96 × 2, 320×80), refreshed every 3rd–6th frame (High/Ultra),
  4th (Medium) or 6th (Low), disabled by setting or outside a driving session.
- Only the sun casts shadows (three cascaded shadow maps, one directional light per cascade;
  map size and reach follow the quality preset: 512 → 70 m, 1024 → 110 m, 2048 → 150 m, 4096 → 200 m),
  plus a soft contact shadow decal under the active car.
- Height fog + warm sun haze are injected into every lit material; `scene.fog` stays as the base.
- Adaptive resolution lowers render scale in steps and reports it in a toast; it never lowers the
  chosen preset silently.
- The CI environment uses **software GL (SwiftShader)**. Its frame times are *not* GPU performance;
  real 1080p/60 targets must be measured on hardware with a GPU.

## 10. Lighting and sky targets (NIVORUN 4.0, stages 0–2)

- Default weather **Winter Day** (`winter_day`): low mountain sun at 17.9° elevation / 126.1° azimuth
  (taken from the CC0 HDRI "Passendorf Snow", Poly Haven), HDRI sky above the horizon, PMREM
  environment for image-based lighting, ACES filmic tone mapping, exposure 0.92.
- Long, soft, cool-blue shadows from pines, gantry, poles and the car; warm sunlit snow and green
  pines; hazy valley floor (height fog, falloff 0.016 /m), clear ridges; warm haze toward the sun.
- Contact shadow decal under the car in every camera.
- Other presets keep their procedural skies and colours; they use the same cascaded shadows and
  height fog. Grip of `winter_day` equals Polar Clear (physics unchanged).

## 11. Material and landscape targets (NIVORUN 4.0, stages 3–5)

- **Snow**: bright neutral albedo (226–246 of 255, slight cool tint), gentle low-frequency relief and
  a matte roughness map with sparse ice-crystal sparkle. Sunlit snow stays white with cool blue
  shadows; no large dark or blue patches. Terrain vertex colours stay near white (0.88 / 0.905 /
  0.95) and keep a small blue bias (`b > 0.9 · r`).
- **Road**: packed snow is a white snow surface with two compacted grey-blue wheel ruts and a matte
  finish (no glossy mirror ruts); loose and deep snow are brighter than the packed snow. Each
  surface still has its own roughness/reflectivity profile, and the glare/snow-scatter roll-off is
  unchanged.
- **Mountains**: smooth-shaded distant ranges (12 rings, 240–3540 m), summit ridge around 900–1400 m
  at about 290 m height, serrated ridgelines; colours from the surface slope: snowfields on
  gentle and high faces, blue-grey rock only on steep faces, a dark conifer belt below ~85 m and a
  deep blue far rim silhouette.
- **Pines**: deeper green boughs (less blue) with brighter snow load; the modelled bough reach and
  corridor bounds are unchanged.
- **Car paint**: the clearcoat sun glint is rolled off below the bloom threshold
  (`PAINT_HIGHLIGHT_LIMIT = 2.2`) so a low sun behind the bonnet gives a crisp highlight, not a
  large white bloom patch.
- **Dirt and snow decals**: lower-body slush spray behind the front and rear wheels on both sides
  and a low grime / salt / snow band along the sills. One merged decal mesh per car (three ribbons
  per side, 18 × 7 grid, 8 mm outside the body shell, 512 × 512 RGBA atlas painted with Canvas 2D,
  three cells: rear spray, front spray, sill film), alpha-blended with depth write off, rendered
  after the opaque body and before the glass, registered with CSM and height fog. Every patch stays
  at least `wheelRadius + 0.10 m` clear of each axle and inside the body length, so no decal floats
  over a wheel or in the air.

## 12. Effects, mood and performance targets (NIVORUN 4.0, stages 6–7)

- **Diamond dust**: Winter Day carries sparse drifting ice crystals (`snowRate` 0.12, slow, low
  opacity). They read as sunlit warm-white specks against the dark pines, not as a snowfall.
  Windscreen frost only builds up in real snowfall (`snowRate` > 0.25).
- **Spray and powder**: particles are tinted from the preset sun intensity. In bright sun, snow
  spray is a warm sun-lit white and gravel dust a light warm brown; at night and in overcast the
  original cool night colours stay. Particle pool (900) and the quality/adaptive scaling are
  unchanged.
- **Mood**: per-weather grade overrides (Winter Day saturation 1.11 / contrast 1.065, defaults
  1.08 / 1.045), a slightly stronger sun bloom (0.22) and sun-side haze (0.40). Snow and paint
  stay below the bloom threshold, so only the sun, sky highlights and lit particles bloom.
- **HDRI quality follows the texture quality preset**: low/medium load the derived 1k copy
  (`passendorf_snow_1k.hdr`, 1.39 MB), high/ultra load the 2k original (5.51 MB); the other
  resolution is fetched on demand when the setting changes. KTX2 and Meshopt are not used: the game
  has no glTF meshes and no image-file textures to compress; all geometry and textures are
  generated in code.
