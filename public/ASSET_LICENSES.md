# NIVORUN — Asset & License Register

NIVORUN ships **one third-party art source**: the CC0 HDRI sky `public/hdri/passendorf_snow_2k.hdr`
from Poly Haven and its derived 1024 × 512 copy `public/hdri/passendorf_snow_1k.hdr` (used on
low/medium texture quality; see `CREDITS.md` in the repository root). Every other visual and audio
asset is generated at runtime by the game's own source code, and all in-game names are fictional.
The third-party runtime and toolchain is listed at the bottom.

## 1. Original game assets (created for this project, CC0-1.0 / MIT)

The following are original works authored in this repository and released under the same MIT
license as the source (public-domain-equivalent CC0-1.0 for the asset content itself). You may
reuse them freely; no attribution is required.

| Asset group | Where it lives | How it is made |
| --- | --- | --- |
| Vehicle models — Vargen R-7, Fjelldal 240 RS, Nordkapp S (lofted body shells with wheel-arch cut-outs, glass greenhouse, bumpers, grilles, lights, exhausts, sculpted mirror housings, soft headlight cone meshes, backlit cockpit switches and steering-wheel buttons, wings, interior, roll cage, plates) | `src/vehicles/CarModel.ts`, `src/vehicles/CarStyleExterior.ts`, `src/vehicles/CarBodyKit.ts`, `src/vehicles/CarVisualParts.ts`, `src/vehicles/HeadlightState.ts` | Procedural `THREE.BufferGeometry` / primitives built in code |
| Car paints, finishes (metallic, gloss, pearl, matte), wheel styles and colours, wheel assemblies (tyre lathe profile, rim spokes, centre caps, lug nuts, brake discs, calipers) | `src/config/vehicles.ts`, `src/vehicles/CarMaterials.ts`, `src/vehicles/CarBodyKit.ts` | Data + PBR material and geometry generation; flake / scratch / grain normal and roughness maps and winter tread bump drawn on canvas; physical glass and iridescent pearl clearcoat via Three.js `MeshPhysicalMaterial` parameters |
| Rally dirt and snow decal atlas — slush spray fans behind the front and rear wheels and a low salt / grime / snow band along the sills on the lower body panels | `src/vehicles/CarDirt.ts` | Canvas 2D procedural splatter painted at first use (512 × 512 RGBA, 2 × 2 cells, three used); merged ribbon geometry that follows the body shell; original work, no photo or third-party texture |
| Kaldvik Pass road, terrain, snowbanks, bridge, guardrails | `src/game/RoadPath.ts`, `src/game/RoadWorld.ts`, `src/game/RoadChunks.ts`, `src/game/Ground.ts` | Procedural spline + chunked mesh generation |
| Pines (three procedural variants: classic, slim, bushy; layered, snow-laden, per-instance tint variation, near/far LODs), low dead bushes with snow caps, rocks, snow poles, road signs, marker gantries, cabins, floodlights, start/finish arches — all placed outside the road corridor (`src/config/environment.ts`, `src/game/Vegetation.ts`) | `src/game/Props.ts`, `src/game/PropsWorld.ts`, `src/game/RoadWorld.ts`, `src/game/Vegetation.ts` | Procedural geometry + `InstancedMesh`; no external tree, bush or rock models or textures |
| Surface textures (dry/wet asphalt with sealed cracks and aggregate flecks, packed/loose/deep snow, ice, gravel, rock, wood, fabric, decals, plates, banners, skid marks) | `src/game/Textures.ts` | Canvas 2D generated, packed into data textures at load |
| Sky, sun, moon disc and halo, soft aurora curtains, stars, dark mountain silhouettes with rim light, fog | `src/game/Sky.ts`, `src/game/PropsWorld.ts`, `src/config/weather.ts` | Procedural shaders and meshes; no HDRIs or sky photos |
| Particle effects — snow spray, exhaust, tire smoke, sparks, speed streaks | `src/game/Effects.ts` | Procedural particle systems |
| Frozen lake drift arena (ice pad, banks, huts, bonfires, floodlight towers) | `src/game/DriftArena.ts` | Procedural geometry |
| Engine, turbo, blow-off, exhaust pops, tyre/ice/snow skid, wind, impacts, UI clicks, ambience layer | `src/audio/AudioEngine.ts` | 100 % Web Audio API synthesis (oscillators, noise buffers, filters, convolution-free reverb via delay network). No samples. |
| UI, HUD, menus, icons, Nivorun logo, favicon | `src/ui/UI.ts`, `src/style.css`, `public/favicon.svg` | Hand-written HTML/CSS/SVG |
| Fonts | `src/style.css` | System font stack only (Bahnschrift / DIN Alternate / Segoe UI / system-ui). No webfont files are downloaded or bundled. |

### Fictional names

- **NIVORUN**, **Kaldvik Pass**, **Kaldvik Lake**, the seven driving regions (Kaldvik Pass,
  Touge Highlands, Alpine Autobahn, Ironport Docks, Blackpine Forest, Northsea Coast, Neon City)
  and the automotive brands **Vargen**, **Fjelldal**, **Nordkapp**, **Nordlys** are fictional
  names invented for this game.
- No real vehicle manufacturer, model, logo, trademark, sponsor or livery is reproduced.
  All four vehicles are original stylised designs: a modern AWD rally sedan, a retro RWD
  coupe, a compact FWD turbo hatch and an AWD twin-turbo grand tourer.
- All 7.0 region scenery (buildings, neon signs, cranes, warehouses, containers, tunnels,
  bridges, coastal water, trees) is generated procedurally in code from primitives and canvas
  textures. No external 3D models, textures, audio samples or fonts are used. Only the
  CC0 Passendorf Snow HDRI listed above is an external art asset.
- Driver names shown on the leaderboard/credits are fictional.

## 2. Third-party runtime dependencies (installed via npm, not vendored as assets)

| Package | Version | License | Use |
| --- | --- | --- | --- |
| [three](https://threejs.org/) | 0.188.x | MIT | WebGL2 renderer, scene graph, post-processing |
| [@dimforge/rapier3d-compat](https://rapier.rs/) | 0.21.x | Apache-2.0 | Rigid-body dynamics, colliders, ray casts for suspension and wheels |
| [vite](https://vite.dev/) | 7.3.x | MIT | Dev server and production bundler (build tool) |
| [typescript](https://www.typescriptlang.org/) | 6.0.x | Apache-2.0 | Type checking (build tool) |
| [vitest](https://vitest.dev/) | 4.1.x | MIT | Unit test runner (dev only) |
| [playwright](https://playwright.dev/) | 1.66.x | Apache-2.0 | Browser smoke test driver (dev only, not bundled) |
| [eslint](https://eslint.org/) 9.39.x, typescript-eslint 8.78.x | 9 / 8 | MIT | Linting (dev only) |

Dependency licenses are also available in each package's `node_modules/<pkg>/LICENSE` file
after `npm install`. Three.js and Rapier are bundled into the production JavaScript at build
time; their license notices are reproduced here and remain with their respective authors.

## 3. What is NOT used

- No ripped or decompiled code, models, textures or audio from other games.
- No real car manufacturer CAD/mesh data, logos, badges or brand names.
- No externally hosted images, fonts, trackers, analytics or CDNs at runtime. The built game
  runs entirely from static files and makes no network requests after loading.

## 4. License of this repository

The game source and original assets are released under the **MIT License** — see
[`LICENSE`](../LICENSE). Third-party packages remain under their own licenses listed above.
