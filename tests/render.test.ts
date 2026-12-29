import { describe, it, expect } from 'vitest';
import { FINISH_DEFS, GLASS_PBR, SCRATCH_BASE } from '../src/vehicles/CarMaterials';
import { headlightBeam } from '../src/vehicles/HeadlightState';
import { VEHICLES } from '../src/config/vehicles';
import { FINISH_LABELS } from '../src/ui/UI';
import { SURFACES } from '../src/config/physics';
import { ROAD_CORRIDOR } from '../src/config/environment';
import * as THREE from 'three';
import { GLARE_LIMIT, clampSurfaceGlare } from '../src/game/Textures';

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
  it('rolls off snow, rail and prop highlights below the bloom pass threshold', () => {
    // The composer bloom pass keeps luminance above 2.35 (src/core/Engine.ts renderFrame); the
    // glare limit must stay under it so a close headlight pool cannot bloom into a white glare.
    expect(GLARE_LIMIT).toBeGreaterThan(1.2);
    expect(GLARE_LIMIT).toBeLessThan(2.3);
    const mat = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(mat);
    expect(typeof mat.onBeforeCompile).toBe('function');
    const key = mat.customProgramCacheKey();
    expect(key).toContain('glareClamp');
    // A different limit gets its own program cache key.
    const stricter = new THREE.MeshStandardMaterial();
    clampSurfaceGlare(stricter, 1.4);
    expect(stricter.customProgramCacheKey()).not.toBe(key);
    // Run the shader hook on a minimal stand-in and check the soft-knee roll-off.
    const shader = { fragmentShader: 'void main() {\n#include <opaque_fragment>\n}' };
    (mat.onBeforeCompile as unknown as (s: { fragmentShader: string }, r: unknown) => void)(shader, null);
    expect(shader.fragmentShader).toContain('glareMax');
    expect(shader.fragmentShader).toContain(`span = ${GLARE_LIMIT.toFixed(2)} - 0.80`);
    expect(shader.fragmentShader.indexOf('glareMax')).toBeLessThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
  });
});
