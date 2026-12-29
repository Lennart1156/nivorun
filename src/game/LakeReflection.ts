import * as THREE from 'three';
import { GLARE_KNEE, GLARE_LIMIT } from './Textures';

/** Strength of the frozen-lake planar reflection (0..1). */
export const LAKE_REFLECTION_STRENGTH = 0.9;

/** Default render-target size (pixels per side). Half-float linear HDR keeps lamp reflections. */
export const LAKE_REFLECTION_RESOLUTION = 512;

export interface LakeReflectionOptions {
  /** World height of the flat ice sheet. */
  planeY: number;
  /** Radius of the ice sheet in metres (the reflection fades out at the rim). */
  radius: number;
  resolution?: number;
}

const _normal = new THREE.Vector3(0, 1, 0);
const _planePoint = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _view = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _target = new THREE.Vector3();
const _up = new THREE.Vector3();
const _rot = new THREE.Matrix4();
const _clipPlane = new THREE.Vector4();
const _q = new THREE.Vector4();

/**
 * Real-time planar reflection for a flat frozen lake at y = planeY. The scene is rendered from a
 * camera mirrored about the ice plane into a linear HDR render target; the lake material samples
 * that target projectively (see attachLakeReflection). Only the main camera (layer 1 enabled, as
 * set up by Engine) triggers the pass, so the car mirrors never render it.
 */
export class LakeReflection {
  readonly textureMatrix = new THREE.Matrix4();
  readonly renderTarget: THREE.WebGLRenderTarget;
  readonly uniforms: {
    uLakeMap: { value: THREE.Texture };
    uLakeMatrix: { value: THREE.Matrix4 };
    uLakeStrength: { value: number };
    uLakeRadius: { value: number };
  };
  private readonly planeY: number;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly plane = new THREE.Plane();

  constructor(opts: LakeReflectionOptions) {
    this.planeY = opts.planeY;
    const size = Math.round(Math.min(1024, Math.max(128, opts.resolution ?? LAKE_REFLECTION_RESOLUTION)));
    this.renderTarget = new THREE.WebGLRenderTarget(size, size, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false,
      type: THREE.HalfFloatType,
    });
    this.renderTarget.texture.generateMipmaps = false;
    this.uniforms = {
      uLakeMap: { value: this.renderTarget.texture },
      uLakeMatrix: { value: this.textureMatrix },
      uLakeStrength: { value: LAKE_REFLECTION_STRENGTH },
      uLakeRadius: { value: opts.radius },
    };
  }

  /** Render the mirrored scene. `mirrorMesh` is the lake surface itself and is hidden for the pass. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, mirrorMesh: THREE.Object3D): void {
    const mirror = this.mirrorCamera;
    camera.updateMatrixWorld();
    const position = _planePoint.set(0, this.planeY, 0);
    _camPos.setFromMatrixPosition(camera.matrixWorld);
    // Mirror the eye position across the lake plane.
    _view.copy(position).sub(_camPos).reflect(_normal).negate().add(position);
    // Mirror the look-at point.
    _rot.extractRotation(camera.matrixWorld);
    _lookAt.set(0, 0, -1).applyMatrix4(_rot).add(_camPos);
    _target.copy(position).sub(_lookAt).reflect(_normal).negate().add(position);
    // Mirror the up vector.
    _up.set(0, 1, 0).applyMatrix4(_rot).reflect(_normal);
    mirror.position.copy(_view);
    mirror.up.copy(_up);
    mirror.lookAt(_target);
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevXr = renderer.xr.enabled;
    const wasVisible = mirrorMesh.visible;
    mirrorMesh.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.xr.enabled = false;

    // Projective texture matrix from the unclipped mirror projection.
    const tm = this.textureMatrix;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(mirror.projectionMatrix);
    tm.multiply(mirror.matrixWorldInverse);

    // Oblique near plane: clip everything below the lake so the underside of the world never shows up.
    // (Same technique as three/examples/jsm/objects/Reflector.js.)
    this.plane.setFromNormalAndCoplanarPoint(_normal, position).applyMatrix4(mirror.matrixWorldInverse);
    _clipPlane.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const pm = mirror.projectionMatrix;
    _q.x = (Math.sign(_clipPlane.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clipPlane.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clipPlane.multiplyScalar(2.0 / _clipPlane.dot(_q));
    pm.elements[2] = _clipPlane.x;
    pm.elements[6] = _clipPlane.y;
    pm.elements[10] = _clipPlane.z + 1.0 - 0.003;
    pm.elements[14] = _clipPlane.w;
    mirror.projectionMatrixInverse.copy(pm).invert();

    renderer.setRenderTarget(this.renderTarget);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, mirror);
    renderer.setRenderTarget(prevTarget);
    if (renderer.autoClear === false) {
      const viewport = camera.viewport;
      if (viewport !== undefined) renderer.state.viewport(viewport);
    }
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    mirrorMesh.visible = wasVisible;
  }

  dispose(): void {
    this.renderTarget.dispose();
  }
}

const LAKE_FRAG_PARS = /* glsl */ `
uniform sampler2D uLakeMap;
uniform float uLakeStrength;
uniform float uLakeRadius;
varying vec4 vLakeRefl;
varying vec3 vLakeWorld;
float lakeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float lakeNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lakeHash(i), lakeHash(i + vec2(1.0, 0.0)), f.x),
             mix(lakeHash(i + vec2(0.0, 1.0)), lakeHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const LAKE_FRAG_BODY = /* glsl */ `
float lakeDist = length(vLakeWorld.xz);
float lakeMask = 1.0 - smoothstep(uLakeRadius - 2.5, uLakeRadius, lakeDist);
if (lakeMask > 0.001 && vLakeRefl.w > 0.0) {
  vec2 lakeUv = vLakeRefl.xy / vLakeRefl.w;
  float lakeGrain = lakeNoise(vLakeWorld.xz * 0.42);
  float lakeGrain2 = lakeNoise(vLakeWorld.xz * 1.45 + 5.3);
  // Wind-polished ice: slight waviness and snow-dust smears break up the mirror image.
  lakeUv += (vec2(lakeGrain, lakeGrain2) - 0.5) * 0.009;
  if (lakeUv.x > 0.002 && lakeUv.x < 0.998 && lakeUv.y > 0.002 && lakeUv.y < 0.998) {
    vec3 lakeRefl = texture2D(uLakeMap, lakeUv).rgb;
    vec3 lakeView = normalize(cameraPosition - vLakeWorld);
    float lakeFresnel = 0.06 + 0.94 * pow(1.0 - clamp(lakeView.y, 0.0, 1.0), 4.0);
    float lakeWeight = lakeMask * uLakeStrength * lakeFresnel * (0.62 + 0.38 * lakeGrain2);
    // Keep the reflected image below the bloom threshold so the mirror does not bloom like a lamp.
    float lakePeak = max(lakeRefl.r, max(lakeRefl.g, lakeRefl.b));
    if (lakePeak > 1.45) lakeRefl *= 1.45 / lakePeak;
    outgoingLight += lakeRefl * lakeWeight;
  }
}
float glareMax = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
if (glareMax > ${GLARE_KNEE.toFixed(2)}) {
  float span = ${GLARE_LIMIT.toFixed(2)} - ${GLARE_KNEE.toFixed(2)};
  float over = glareMax - ${GLARE_KNEE.toFixed(2)};
  outgoingLight *= (${GLARE_KNEE.toFixed(2)} + span * over / (over + span)) / glareMax;
}
`;

/**
 * Adds the planar lake reflection and the same bloom-safe glare roll-off to a physical ice material.
 * The material must be the flat lake surface centred on the world origin at y = planeY.
 */
export const attachLakeReflection = (mat: THREE.MeshPhysicalMaterial, reflection: LakeReflection): void => {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, reflection.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uLakeMatrix;\nvarying vec4 vLakeRefl;\nvarying vec3 vLakeWorld;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvec4 lakeWorldPos = modelMatrix * vec4(transformed, 1.0);\nvLakeWorld = lakeWorldPos.xyz;\nvLakeRefl = uLakeMatrix * lakeWorldPos;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LAKE_FRAG_PARS}`)
      .replace('#include <opaque_fragment>', `${LAKE_FRAG_BODY}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'lakePlanarReflection';
  mat.needsUpdate = true;
};
