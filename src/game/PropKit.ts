import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

export const colorize = (geom: THREE.BufferGeometry, color: THREE.ColorRepresentation, opts: { top?: number; bottom?: number; vary?: number; seed?: number } = {}): THREE.BufferGeometry => {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  _c.set(color);
  const vary = opts.vary ?? 0;
  const seed = opts.seed ?? 1;
  for (let i = 0; i < pos.count; i++) {
    let r = _c.r, gg = _c.g, b = _c.b;
    if (opts.top !== undefined && opts.bottom !== undefined) {
      const t = Math.max(0, Math.min(1, pos.getY(i)));
      const k = opts.bottom + (_c.r * 0 + (opts.top - opts.bottom)) * t;
      r *= k; gg *= k; b *= k;
    }
    if (vary > 0) {
      const h = Math.abs(Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1;
      const k = 1 + (h - 0.5) * vary;
      r *= k; gg *= k; b *= k;
    }
    colors[i * 3] = r; colors[i * 3 + 1] = gg; colors[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
};

export const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  _m.compose(_v.set(x, y, z), _q.setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(_m);
  return g;
};

export const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('geometry merge failed');
  return g;
};

export const cloneMat = (tex: THREE.Texture, rx: number, ry: number): THREE.Texture => {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
};

/** Create the canvas texture for a gantry banner. */
export const makeBannerTexture = (title: string, sub: string, accent: string, tertiary = ''): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0c1015';
  ctx.fillRect(0, 0, 1024, 80);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(276, 0); ctx.lineTo(250, 80); ctx.lineTo(0, 80); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0c1015';
  ctx.font = 'italic 900 38px "Arial Black", Impact, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('NIVORUN', 26, 42);
  ctx.fillStyle = '#f4f8fb';
  ctx.font = 'italic 900 44px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 610, 42);
  ctx.fillStyle = accent;
  ctx.font = '700 17px Arial, sans-serif';
  ctx.textAlign = 'left';
  if (tertiary) ctx.fillText(sub, 292, 62);
  ctx.fillStyle = '#9fb2c3';
  ctx.textAlign = 'right';
  ctx.fillText(tertiary || sub, 998, 64);
  // Edge strips
  ctx.fillStyle = accent;
  ctx.fillRect(0, 76, 1024, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

export type SignKind = 'stage' | 'chevron_left' | 'chevron_right' | 'speed' | 'bridge' | 'service' | 'caution';

export const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
};

/** Original rally / road sign textures drawn on canvas. */
export const makeSignTexture = (kind: SignKind, text: string, sub = ''): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  const orange = '#f05a1c';
  if (kind === 'chevron_left' || kind === 'chevron_right') {
    ctx.fillStyle = '#0e1216';
    roundRect(ctx, 8, 76, 496, 360, 26); ctx.fill();
    ctx.strokeStyle = orange; ctx.lineWidth = 10;
    roundRect(ctx, 24, 92, 464, 328, 18); ctx.stroke();
    ctx.fillStyle = '#ffd21e';
    const dir = kind === 'chevron_left' ? -1 : 1;
    for (let i = 0; i < 3; i++) {
      const cx = 256 + (i - 1) * 138;
      ctx.beginPath();
      ctx.moveTo(cx - dir * 44, 148);
      ctx.lineTo(cx + dir * 40, 256);
      ctx.lineTo(cx - dir * 44, 364);
      ctx.lineTo(cx - dir * 76, 364);
      ctx.lineTo(cx + dir * 8, 256);
      ctx.lineTo(cx - dir * 76, 148);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'speed') {
    ctx.fillStyle = '#f4f6f8'; ctx.beginPath(); ctx.arc(256, 256, 232, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c8202c'; ctx.lineWidth = 42; ctx.beginPath(); ctx.arc(256, 256, 208, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#101418'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 190px "Arial Black", Impact, sans-serif';
    ctx.fillText(text, 256, 268);
  } else if (kind === 'caution') {
    ctx.fillStyle = '#ffd21e';
    ctx.beginPath(); ctx.moveTo(256, 36); ctx.lineTo(494, 452); ctx.lineTo(18, 452); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#15181c'; ctx.lineWidth = 26; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = '#15181c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 160px "Arial Black", Impact, sans-serif';
    ctx.fillText('!', 256, 300);
    ctx.font = '800 44px Arial, sans-serif';
    ctx.fillText(text.slice(0, 14), 256, 404);
  } else {
    // Panel signs: stage, bridge, service
    const bg = kind === 'bridge' ? '#e8eef4' : '#0e1318';
    const fg = kind === 'bridge' ? '#0e1318' : '#f4f8fb';
    ctx.fillStyle = bg; roundRect(ctx, 8, 118, 496, 276, 16); ctx.fill();
    ctx.strokeStyle = kind === 'bridge' ? '#2b3a48' : '#dfe7ee'; ctx.lineWidth = 7;
    roundRect(ctx, 16, 126, 480, 260, 11); ctx.stroke();
    ctx.fillStyle = orange; ctx.fillRect(16, 126, 480, 16);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    const lines = text.split('\n');
    ctx.font = 'italic 900 74px "Arial Black", Impact, sans-serif';
    lines.forEach((ln, i) => ctx.fillText(ln, 256, 232 + i * 76 - (lines.length - 1) * 24));
    if (sub) {
      ctx.fillStyle = orange;
      ctx.font = '700 30px Arial, sans-serif';
      ctx.fillText(sub, 256, 356);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};
