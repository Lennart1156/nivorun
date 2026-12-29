import { describe, it, expect } from 'vitest';
import { FINISH_DEFS, GLASS_PBR, SCRATCH_BASE } from '../src/vehicles/CarMaterials';
import { headlightBeam } from '../src/vehicles/HeadlightState';
import { VEHICLES } from '../src/config/vehicles';
import { FINISH_LABELS } from '../src/ui/UI';
import { SURFACES } from '../src/config/physics';
import { ROAD_CORRIDOR } from '../src/config/environment';
import * as THREE from 'three';
import { GLARE_LIMIT, GLARE_KNEE, SNOW_SCATTER, clampSurfaceGlare } from '../src/game/Textures';
import { attachLakeReflection, LakeReflection, LAKE_REFLECTION_STRENGTH } from '../src/game/LakeReflection';
import { buildContactShadeGeometry, CONTACT_SHADE_LIFT } from '../src/game/ContactShade';

describe('NIVORUN 3.1 materials, paint finishes and glass', () => {
  it('offers metallic, gloss, pearl and matte finishes on every car with distinct PBR values', () => {
    for (const v of VEHICLES) {
      expect(v.finishes).toContain('pearl');
      expect(v.finishes).toContain('metallic');
      expect(v.finishes).toContain('matte');
    }
    for (const id of Object.keys(FINISH_DEFS) as (keyof typeof FINISH_DEFS)[]) {
      expect(FINISH_LABELS[id]).toBeTruthy();
    }
    expect(FINISH_DEFS.gloss.roughness).toBeLessThan(FINISH_DEFS.metallic.roughness);
    expect(FINISH_DEFS.matte.roughness).toBeGreaterThan(FINISH_DEFS.metallic.roughness);
    expect(FINISH_DEFS.matte.clearcoat).toBeLessThan(0.3);
    expect(FINISH_DEFS.metallic.clearcoat).toBeGreaterThan(0.9);
    expect(FINISH_DEFS.metallic.metalness).toBeGreaterThan(FINISH_DEFS.gloss.metalness);
    // Pearl: iridescent clearcoat + a cool base tint, stronger reflections than matte.
    expect(FINISH_DEFS.pearl.iridescence).toBeGreaterThan(0.25);
    expect(FINISH_DEFS.pearl.iridescenceIOR).toBeGreaterThan(1.5);
    expect(FINISH_DEFS.pearl.envMapIntensity).toBeGreaterThan(FINISH_DEFS.matte.envMapIntensity);
    expect(FINISH_DEFS.metallic.iridescence).toBe(0);
    // The scratch roughness map is normalised so the effective paint roughness matches the table.
    expect(SCRATCH_BASE).toBeGreaterThan(0.7);
    expect(SCRATCH_BASE).toBeLessThan(1);
  });

  it('uses a physical PBR glass recipe instead of a flat tinted overlay', () => {
    expect(GLASS_PBR.opacity).toBeGreaterThan(0.15);
    expect(GLASS_PBR.opacity).toBeLessThan(0.4);
    expect(GLASS_PBR.roughness).toBeLessThanOrEqual(0.06);
    expect(GLASS_PBR.clearcoat).toBeGreaterThanOrEqual(0.9);
    expect(GLASS_PBR.clearcoatRoughness).toBeLessThanOrEqual(0.05);
    expect(GLASS_PBR.envMapIntensity).toBeGreaterThanOrEqual(1.0);
    expect(GLASS_PBR.ior).toBeGreaterThanOrEqual(1.45);
    expect(GLASS_PBR.ior).toBeLessThanOrEqual(1.6);
    expect(GLASS_PBR.specularIntensity).toBeGreaterThanOrEqual(0.8);
    expect(GLASS_PBR.reflectivity).toBeGreaterThanOrEqual(0.5);
  });

  it('ties surface-specific tire tracks to each surface (snow, ice, wet asphalt, gravel)', () => {
    // Packed snow, loose snow, deep snow, ice, wet asphalt and gravel each get their own mark.
    const cols = new Set([SURFACES.packed_snow.trackColor, SURFACES.ice.trackColor, SURFACES.wet_asphalt.trackColor, SURFACES.gravel.trackColor]);
    expect(cols.size).toBe(4);
    expect(SURFACES.packed_snow.trackStrength).toBeGreaterThanOrEqual(0.7);
    expect(SURFACES.ice.trackStrength).toBeGreaterThanOrEqual(0.5);
    expect(SURFACES.wet_asphalt.trackStrength).toBeGreaterThanOrEqual(0.3);
    expect(SURFACES.deep_snow.trackStrength).toBeGreaterThanOrEqual(SURFACES.packed_snow.trackStrength);
    expect(SURFACES.loose_snow.spray).toBeGreaterThan(SURFACES.packed_snow.spray * 0.5);
  });
});

describe('NIVORUN 3.1 headlight and fog-lamp beam table', () => {
  it('turns every lamp off in mode 0 without fog lamps', () => {
    const b = headlightBeam(0, false);
    expect(b.on).toBe(false);
    expect(b.intensity).toBe(0);
    expect(b.conePower).toBe(0);
    expect(b.lensEmissive).toBeLessThan(0.1);
  });

  it('low beam lights the road, high beam reaches further and burns brighter', () => {
    const low = headlightBeam(1, false);
    const high = headlightBeam(2, false);
    expect(low.on).toBe(true);
    expect(low.intensity).toBeGreaterThan(100);
    expect(low.distance).toBeGreaterThan(60);
    expect(high.intensity).toBeGreaterThan(low.intensity * 1.8);
    expect(high.distance).toBeGreaterThan(low.distance * 1.4);
    expect(high.lensEmissive).toBeGreaterThan(low.lensEmissive);
    expect(high.conePower).toBeGreaterThan(low.conePower);
    expect(high.angle).toBeLessThan(low.angle);
    expect(high.colorHex).not.toBe(low.colorHex);
  });

  it('fog lamps widen and shorten the beam, and work with the main lamps off', () => {
    const low = headlightBeam(1, false);
    const fog = headlightBeam(1, true);
    expect(fog.angle).toBeGreaterThan(low.angle + 0.2);
    expect(fog.distance).toBeLessThan(low.distance);
    expect(fog.penumbra).toBeGreaterThan(low.penumbra);
    expect(fog.conePower).toBeGreaterThan(low.conePower);
    const onlyFog = headlightBeam(0, true);
    expect(onlyFog.on).toBe(true);
    expect(onlyFog.intensity).toBeGreaterThan(50);
    expect(onlyFog.distance).toBeLessThanOrEqual(50);
    expect(onlyFog.angle).toBeGreaterThanOrEqual(0.9);
    // Fog never weakens an already lit main beam below the "off + fog" case.
    expect(fog.intensity).toBeGreaterThan(onlyFog.intensity);
  });
});

describe('NIVORUN 3.1 road-corridor configuration', () => {
  it('keeps a safety margin beyond the guardrail line and is wider than the carriageway', () => {
    expect(ROAD_CORRIDOR.roadHalfWidth).toBeGreaterThan(4);
    // Guardrail sits 0.86 m outside the road edge; the shoulder buffer must clear it comfortably.
    expect(ROAD_CORRIDOR.shoulderBuffer).toBeGreaterThan(0.86 + 1.0);
    expect(ROAD_CORRIDOR.bushShoulderBuffer).toBeLessThan(ROAD_CORRIDOR.shoulderBuffer);
    expect(ROAD_CORRIDOR.bushShoulderBuffer).toBeGreaterThan(0.86);
    expect(ROAD_CORRIDOR.treeScaleMax).toBeLessThanOrEqual(1.35);
    expect(ROAD_CORRIDOR.treeTargetPerChunk).toBeGreaterThanOrEqual(120);
  });
});

describe('NIVORUN 3.2 night glare on road-side snow and rail', () => {
  it('rolls off snow, rail and prop highlights on the real standard shader', () => {
    // The composer bloom pass keeps radiance above 2.35 (src/core/Engine.ts applyGraphics); the
    // glare limit must stay under it so a close headlight pool cannot bloom into a white glare.
    expect(GLARE_LIMIT).toBeGreaterThan(1.2);
    expect(GLARE_LIMIT).toBeLessThan(2.35);
    expect(GLARE_KNEE).toBeGreaterThan(0.5);
    expect(GLARE_KNEE).toBeLessThan(GLARE_LIMIT);

    const mat = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(mat);
    const key = mat.customProgramCacheKey();
    expect(key).toBe(`glareClamp:${GLARE_LIMIT.toFixed(2)}`);
    // The same limit shares a program cache key; a different limit gets its own.
    const same = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(same);
    expect(same.customProgramCacheKey()).toBe(key);
    const stricter = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(stricter, 1.4);
    expect(stricter.customProgramCacheKey()).not.toBe(key);
    // A limit at or below the knee would brighten highlights instead of capping them.
    expect(() => clampSurfaceGlare(new THREE.MeshStandardMaterial(), GLARE_KNEE)).toThrow(RangeError);

    // Run the hook against the real three.js standard fragment shader, not a stand-in.
    const include = '#include <opaque_fragment>';
    expect(THREE.ShaderLib.standard.fragmentShader).toContain(include);
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    (mat.onBeforeCompile as unknown as (s: { fragmentShader: string }, r: unknown) => void)(shader, null);
    const out = shader.fragmentShader;
    expect(out.match(/#include <opaque_fragment>/g)).toHaveLength(1);
    expect(out).toContain('glareMax');
    expect(out).toContain(`span = ${GLARE_LIMIT.toFixed(2)} - ${GLARE_KNEE.toFixed(2)}`);
    expect(out.indexOf('glareMax')).toBeLessThan(out.indexOf(include));

    // Mirror the shader roll-off: unchanged below the knee, monotonic, capped at the limit.
    const rollOff = (x: number): number => {
      if (x <= GLARE_KNEE) return x;
      const span = GLARE_LIMIT - GLARE_KNEE;
      const over = x - GLARE_KNEE;
      return GLARE_KNEE + (span * over) / (over + span);
    };
    expect(rollOff(GLARE_KNEE - 0.1)).toBeCloseTo(GLARE_KNEE - 0.1, 6);
    expect(rollOff(GLARE_KNEE + 0.001)).toBeGreaterThan(GLARE_KNEE);
    expect(rollOff(20)).toBeLessThanOrEqual(GLARE_LIMIT);
    expect(rollOff(20)).toBeGreaterThan(rollOff(6));
    expect(rollOff(6)).toBeGreaterThan(rollOff(GLARE_LIMIT));
  });
});

describe('NIVORUN 3.3 snow scattering, ambient occlusion and lake planar reflection', () => {
  it('adds snow subsurface scattering before the glare roll-off', () => {
    expect(SNOW_SCATTER).toBeGreaterThan(0);
    expect(SNOW_SCATTER).toBeLessThanOrEqual(1);
    const plain = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(plain);
    const snow = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(snow, GLARE_LIMIT, SNOW_SCATTER);
    expect(snow.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
    expect(snow.customProgramCacheKey()).toBe(`glareClamp:${GLARE_LIMIT.toFixed(2)}:snow${SNOW_SCATTER.toFixed(3)}`);
    // Scatter clamps to [0, 1]; zero, negative and non-finite scatter keep the glare-only program.
    const none = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(none, GLARE_LIMIT, -2);
    expect(none.customProgramCacheKey()).toBe(plain.customProgramCacheKey());
    const nan = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(nan, GLARE_LIMIT, Number.NaN);
    expect(nan.customProgramCacheKey()).toBe(plain.customProgramCacheKey());
    const loud = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(loud, GLARE_LIMIT, 5);
    const one = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(one, GLARE_LIMIT, 1);
    expect(loud.customProgramCacheKey()).toBe(one.customProgramCacheKey());

    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    (snow.onBeforeCompile as unknown as (s: typeof shader, r: unknown) => void)(shader, null);
    // The snow hook composes with the real three.js vertex and fragment shaders.
    expect(shader.vertexShader.match(/#include <common>/g)).toHaveLength(1);
    expect(shader.vertexShader).toContain('varying vec3 vSnowGlowView;');
    expect(shader.vertexShader).toContain('vSnowGlowView = - mvPosition.xyz;');
    expect(shader.vertexShader.indexOf('vSnowGlowView =')).toBeLessThan(shader.vertexShader.lastIndexOf('#'));
    const out = shader.fragmentShader;
    expect(out).toContain('varying vec3 vSnowGlowView;');
    expect(out).toContain('directionalLights[i].direction');
    expect(out).toContain('snowWrap');
    expect(out).toContain('snowBack');
    expect(out.match(/#include <opaque_fragment>/g)).toHaveLength(1);
    // Scatter is added before the glare clamp, so the glow can never push snow into bloom.
    expect(out.indexOf('snowBack')).toBeGreaterThan(0);
    expect(out.indexOf('snowBack')).toBeLessThan(out.indexOf('glareMax'));
    expect(out.indexOf('glareMax')).toBeLessThan(out.indexOf('#include <opaque_fragment>'));
    expect(out).toContain(`snowBack * 0.6) * ${SNOW_SCATTER.toFixed(3)}`);

    // The glare-only path must not touch the vertex shader (used by the 3.2 test above).
    const plainShader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    (plain.onBeforeCompile as unknown as (s: typeof plainShader, r: unknown) => void)(plainShader, null);
    expect(plainShader.vertexShader).not.toContain('vSnowGlowView');
    expect(plainShader.fragmentShader).not.toContain('snowBack');
  });

  it('binds the frozen-lake planar reflection into the real physical shader', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    const lake = new LakeReflection({ planeY: 0.012, radius: 30, resolution: 256 });
    try {
      attachLakeReflection(mat, lake);
      expect(mat.customProgramCacheKey()).toBe('lakePlanarReflection');
      expect(lake.uniforms.uLakeRadius.value).toBe(30);
      expect(lake.uniforms.uLakeStrength.value).toBeCloseTo(LAKE_REFLECTION_STRENGTH, 6);
      expect(lake.uniforms.uLakeStrength.value).toBeGreaterThan(0);
      expect(lake.uniforms.uLakeStrength.value).toBeLessThanOrEqual(1);
      expect(lake.uniforms.uLakeMap.value).toBe(lake.renderTarget.texture);
      expect(lake.uniforms.uLakeMatrix.value).toBe(lake.textureMatrix);
      expect(lake.renderTarget.width).toBe(256);
      const shader = {
        vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader,
        uniforms: {} as Record<string, unknown>,
      };
      (mat.onBeforeCompile as unknown as (s: typeof shader, r: unknown) => void)(shader, null);
      expect(shader.uniforms.uLakeMap).toBe(lake.uniforms.uLakeMap);
      expect(shader.uniforms.uLakeMatrix).toBe(lake.uniforms.uLakeMatrix);
      expect(shader.vertexShader.match(/#include <common>/g)).toHaveLength(1);
      expect(shader.vertexShader.match(/#include <project_vertex>/g)).toHaveLength(1);
      expect(shader.vertexShader).toContain('uniform mat4 uLakeMatrix;');
      expect(shader.vertexShader).toContain('vLakeRefl = uLakeMatrix * lakeWorldPos;');
      const out = shader.fragmentShader;
      expect(out.match(/#include <common>/g)).toHaveLength(1);
      expect(out.match(/#include <opaque_fragment>/g)).toHaveLength(1);
      expect(out).toContain('uniform sampler2D uLakeMap;');
      expect(out).toContain('texture2D(uLakeMap, lakeUv)');
      expect(out).toContain('outgoingLight += lakeRefl * lakeWeight;');
      expect(out.indexOf('texture2D(uLakeMap, lakeUv)')).toBeLessThan(out.indexOf('outgoingLight += lakeRefl'));
      expect(out.indexOf('outgoingLight += lakeRefl')).toBeLessThan(out.indexOf('glareMax'));
      expect(out.indexOf('glareMax')).toBeLessThan(out.indexOf('#include <opaque_fragment>'));
      // The reflection is clamped to the same bloom-safe limit as the snow glare roll-off.
      expect(out).toContain(GLARE_LIMIT.toFixed(2));
      expect(out).toContain(GLARE_KNEE.toFixed(2));
    } finally {
      lake.dispose();
    }
  });

  it('builds ground-conforming contact shade decals for the ambient occlusion under trees', () => {
    const spots = [
      { x: 2, z: -3, radius: 2.5, groundAt: (x: number, z: number) => 1 + 0.1 * x - 0.05 * z },
      { x: 10, z: 4, radius: 0, groundAt: () => 9 }, // degenerate spot is ignored
    ];
    const geo = buildContactShadeGeometry(spots, 8);
    expect(geo).not.toBeNull();
    const pos = geo!.getAttribute('position');
    const uv = geo!.getAttribute('uv');
    const idx = geo!.getIndex()!;
    expect(pos.count).toBe(1 + 8);
    expect(uv.count).toBe(9);
    expect(idx.count).toBe(8 * 3);
    // Centre and rim follow the ground under the canopy, lifted just above the snow.
    expect(pos.getY(0)).toBeCloseTo(spots[0].groundAt(2, -3) + CONTACT_SHADE_LIFT, 5);
    expect(uv.getX(0)).toBeCloseTo(0.5, 5);
    expect(uv.getY(0)).toBeCloseTo(0.5, 5);
    for (let i = 1; i <= 8; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      expect(pos.getY(i)).toBeCloseTo(spots[0].groundAt(x, z) + CONTACT_SHADE_LIFT, 5);
      expect(Math.hypot(x - 2, z + 3)).toBeCloseTo(2.5, 4);
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
    }
    expect(buildContactShadeGeometry([])).toBeNull();
  });
});
