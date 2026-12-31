import * as THREE from 'three';

/**
 * Final display-space optics + grade:
 * radial lens distortion, optional chromatic aberration, speed blur, contrast, saturation,
 * split tone, vignette, cockpit windscreen frost and film grain.
 */
export const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uMotion: { value: 0 },
    uVignette: { value: 0.34 },
    uSaturation: { value: 1.08 },
    uContrast: { value: 1.045 },
    uGrain: { value: 0.022 },
    uTint: { value: new THREE.Vector3(1.0, 0.995, 0.985) },
    uDistort: { value: 0 },
    uChroma: { value: 0 },
    uFrost: { value: 0 },
    // Nitro heat-haze (NIVORUN 5.0): strength, screen-space exhaust position (uv), clock, aspect.
    uHeat: { value: 0 },
    uHeatPos: { value: new THREE.Vector2(0.5, 0.3) },
    uHeatTime: { value: 0 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uMotion;
    uniform float uVignette;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uGrain;
    uniform vec3 uTint;
    uniform float uDistort;
    uniform float uChroma;
    uniform float uFrost;
    uniform float uHeat;
    uniform vec2 uHeatPos;
    uniform float uHeatTime;
    uniform float uAspect;
    varying vec2 vUv;
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    // Hot exhaust plume refraction: rising, noisy UV offset inside a soft falloff around the tips.
    vec2 heatOffset(vec2 uv) {
      if (uHeat <= 0.001) return vec2(0.0);
      vec2 hd = (uv - uHeatPos) * vec2(uAspect, 1.0);
      float fall = smoothstep(0.30, 0.015, length(hd));
      fall *= fall;
      if (fall <= 0.0005) return vec2(0.0);
      float rise = -uHeatTime * 7.5;
      float n1 = vnoise(hd * 38.0 + vec2(0.0, rise));
      float n2 = vnoise(hd * 23.0 + vec2(5.2, rise * 0.8) + n1 * 1.7);
      return vec2(n1 - 0.5, (n2 - 0.5) * 1.45) * (fall * uHeat) * 0.05;
    }
    // Sample the scene through the lens: radial distortion, optional chromatic fringing.
    vec3 lens(vec2 uv, float r2) {
      vec2 d = uv - 0.5;
      vec2 duv = 0.5 + d * (1.0 + uDistort * r2) + heatOffset(uv);
      vec3 c = texture2D(tDiffuse, duv).rgb;
      if (uChroma > 0.00001) {
        vec2 off = d * r2 * uChroma * 4.0;
        c.r = texture2D(tDiffuse, duv + off).r;
        c.b = texture2D(tDiffuse, duv - off).b;
      }
      return c;
    }
    void main() {
      vec2 uv = vUv;
      vec2 q = uv - 0.5;
      float r2 = dot(q, q);
      vec3 col;
      if (uMotion > 0.002) {
        vec2 dir = q;
        float len = length(dir);
        float blur = uMotion * smoothstep(0.1, 0.62, len) * 0.055;
        vec2 stepv = dir * blur;
        col = lens(uv, r2) * 0.34;
        col += lens(uv - stepv * 0.35, r2) * 0.18;
        col += lens(uv - stepv * 0.7, r2) * 0.18;
        col += lens(uv - stepv, r2) * 0.15;
        col += lens(uv - stepv * 1.35, r2) * 0.09;
        col += lens(uv - stepv * 1.7, r2) * 0.06;
      } else {
        col = lens(uv, r2);
      }
      // Display-space colour grade: contrast, saturation, cool shadows / warm highlights.
      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col *= uTint;
      // Subtle split tone: lift cool into shadows, warm into highlights.
      col += vec3(-0.012, 0.0, 0.022) * (1.0 - smoothstep(0.0, 0.45, luma));
      col += vec3(0.02, 0.008, -0.012) * smoothstep(0.55, 1.0, luma);
      // Cockpit windscreen frost: crystalline build-up along the glass edges.
      if (uFrost > 0.01) {
        // Frost builds up in the upper corners of the windscreen only (not across the dashboard).
        float edge = smoothstep(0.22, 0.5, length(q * vec2(1.0, 1.2)));
        float corner = edge * smoothstep(0.38, 0.8, uv.y);
        float g1 = vnoise(uv * vec2(42.0, 24.0));
        float g2 = vnoise(uv * vec2(110.0, 62.0) + 7.3);
        float grain = g1 * 0.62 + g2 * 0.38;
        float frost = corner * smoothstep(0.4, 0.86, grain) * uFrost;
        col = mix(col, vec3(0.7, 0.79, 0.92) * (0.6 + 0.4 * grain), clamp(frost * 0.5, 0.0, 0.4));
      }
      // Vignette
      float vig = smoothstep(0.82, 0.25, length(q * vec2(1.05, 1.15)));
      col *= mix(1.0, vig, uVignette);
      // Film grain
      float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 71.0) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
