import * as THREE from 'three';

/**
 * Height-dependent fog and aerial perspective (NIVORUN 4.1).
 *
 * Every lit material (MeshStandardMaterial / MeshPhysicalMaterial) gets a small shader addition:
 *
 *  - The fog density follows an exponential height profile rho(y) = rho0 * exp(-b * (y - y0)).
 *    The optical depth along the view ray is integrated analytically, so valleys fill with haze
 *    while ridges and mountain tops stay clear (air perspective).
 *  - The fog colour is mixed toward a warm sun haze when the view looks toward the sun.
 *
 * `scene.fog` (FogExp2) still provides the base density and colour, so the existing weather
 * presets and the weather transition code keep working. The extra parameters live in shared
 * uniform objects so one update in Sky.apply() reaches every material.
 */

export interface AtmosphereUniforms {
  heightFalloff: { value: number };
  baseHeight: { value: number };
  sunDir: { value: THREE.Vector3 };
  sunHaze: { value: THREE.Color };
  sunAmount: { value: number };
}

export const ATMO: AtmosphereUniforms = {
  heightFalloff: { value: 0.02 },
  baseHeight: { value: 0 },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunHaze: { value: new THREE.Color(0.85, 0.8, 0.7) },
  sunAmount: { value: 0 },
};

const FRAG_PARS = /* glsl */ `
varying vec3 vAtmWorldPos;
uniform float uAtmHeightFalloff;
uniform float uAtmBaseHeight;
uniform vec3 uAtmSunDir;
uniform vec3 uAtmSunHaze;
uniform float uAtmSunAmount;
`;

const VERT_WORLD = /* glsl */ `
  {
    vec4 atmLocal = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      atmLocal = instanceMatrix * atmLocal;
    #endif
    vAtmWorldPos = ( modelMatrix * atmLocal ).xyz;
  }
`;

const FRAG_FOG = /* glsl */ `
#ifdef USE_FOG
  {
    vec3 atmRay = vAtmWorldPos - cameraPosition;
    float atmDist = length( atmRay );
    float atmB = max( uAtmHeightFalloff, 0.0001 );
    float atmDy = atmRay.y;
    float atmArg = atmB * atmDy;
    // Analytic height integral: 1 - exp(-b*dy) / (b*dy), with the limit 1 for flat rays.
    float atmK = abs( atmArg ) > 0.0005 ? ( 1.0 - exp( -atmArg ) ) / atmArg : 1.0;
    float atmCam = exp( -atmB * max( cameraPosition.y - uAtmBaseHeight, 0.0 ) );
    float atmOd = fogDensity * fogDensity * atmDist * atmDist * atmK * atmCam;
    float fogFactor = 1.0 - exp( -atmOd );
    vec3 atmDir = atmRay / max( atmDist, 0.001 );
    float atmSun = pow( max( dot( atmDir, uAtmSunDir ), 0.0 ), 5.0 ) * uAtmSunAmount;
    vec3 atmCol = mix( fogColor, uAtmSunHaze, clamp( atmSun, 0.0, 1.0 ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, atmCol, clamp( fogFactor, 0.0, 1.0 ) );
  }
#endif
`;

interface CompileShader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
}

/** Adds the height fog / aerial perspective code to a lit material's program (idempotent). */
export const applyAtmosphereShader = (shader: CompileShader): void => {
  if (!shader.uniforms.uAtmHeightFalloff) {
    shader.uniforms.uAtmHeightFalloff = ATMO.heightFalloff;
    shader.uniforms.uAtmBaseHeight = ATMO.baseHeight;
    shader.uniforms.uAtmSunDir = ATMO.sunDir;
    shader.uniforms.uAtmSunHaze = ATMO.sunHaze;
    shader.uniforms.uAtmSunAmount = ATMO.sunAmount;
  }
  if (shader.vertexShader.includes('vAtmWorldPos')) return;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vAtmWorldPos;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_WORLD);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
    .replace('#include <fog_fragment>', FRAG_FOG);
};
