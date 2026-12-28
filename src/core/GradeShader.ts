import * as THREE from 'three';

/** Final display-space grade: radial speed blur, contrast, saturation, split tone, vignette and film grain. */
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
    varying vec2 vUv;
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    void main() {
      vec2 uv = vUv;
      vec3 col;
      if (uMotion > 0.002) {
        vec2 dir = uv - 0.5;
        float len = length(dir);
        float blur = uMotion * smoothstep(0.1, 0.62, len) * 0.055;
        vec2 stepv = dir * blur;
        col = texture2D(tDiffuse, uv).rgb * 0.34;
        col += texture2D(tDiffuse, uv - stepv * 0.35).rgb * 0.18;
        col += texture2D(tDiffuse, uv - stepv * 0.7).rgb * 0.18;
        col += texture2D(tDiffuse, uv - stepv).rgb * 0.15;
        col += texture2D(tDiffuse, uv - stepv * 1.35).rgb * 0.09;
        col += texture2D(tDiffuse, uv - stepv * 1.7).rgb * 0.06;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }
      // Display-space colour grade: contrast, saturation, cool shadows / warm highlights.
      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col *= uTint;
      // Subtle split tone: lift cool into shadows, warm into highlights.
      col += vec3(-0.012, 0.0, 0.022) * (1.0 - smoothstep(0.0, 0.45, luma));
      col += vec3(0.02, 0.008, -0.012) * smoothstep(0.55, 1.0, luma);
      // Vignette
      vec2 q = uv - 0.5;
      float vig = smoothstep(0.82, 0.25, length(q * vec2(1.05, 1.15)));
      col *= mix(1.0, vig, uVignette);
      // Film grain
      float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 71.0) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
