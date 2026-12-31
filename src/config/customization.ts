import type { VehicleSpec } from './vehicles';
import { clamp } from '../core/math';

/** NIVORUN 5.1 — vehicle customisation catalogue (data only, no runtime imports). */
export type SpoilerStyle = 'none' | 'lip' | 'wing' | 'rally';
export type SplitterStyle = 'stock' | 'street' | 'rally';
export type SkirtStyle = 'stock' | 'aero' | 'rally';
export type DiffuserStyle = 'stock' | 'street' | 'rally';
export type ExhaustStyle = 'single' | 'twin' | 'quad' | 'center';
export type TintStyle = 'clear' | 'light' | 'dark' | 'limo';
export type HeadlightStyle = 'stock' | 'led' | 'xenon' | 'amber';
export type UnderglowStyle = 'off' | 'ice' | 'amber' | 'violet' | 'red' | 'green';
export type PlateStyle = 'kaldvik' | 'nordland' | 'rally' | 'winter';

export interface CustomizationState {
  /** Custom paint override ('#rrggbb') or null to use the selected factory paint. */
  customColor: string | null;
  spoiler: SpoilerStyle;
  splitter: SplitterStyle;
  skirts: SkirtStyle;
  diffuser: DiffuserStyle;
  exhaust: ExhaustStyle;
  tint: TintStyle;
  headlights: HeadlightStyle;
  underglow: UnderglowStyle;
  plate: PlateStyle;
}

export const DEFAULT_CUSTOMIZATION: CustomizationState = {
  customColor: null, spoiler: 'none', splitter: 'stock', skirts: 'stock', diffuser: 'stock',
  exhaust: 'single', tint: 'clear', headlights: 'stock', underglow: 'off', plate: 'kaldvik',
};

export interface CustomOption<T extends string = string> { id: T; name: string }

export const SPOILER_OPTIONS: CustomOption<SpoilerStyle>[] = [
  { id: 'none', name: 'None' }, { id: 'lip', name: 'Lip' }, { id: 'wing', name: 'Wing' }, { id: 'rally', name: 'Rally' },
];
export const SPLITTER_OPTIONS: CustomOption<SplitterStyle>[] = [
  { id: 'stock', name: 'Stock' }, { id: 'street', name: 'Street' }, { id: 'rally', name: 'Rally' },
];
export const SKIRT_OPTIONS: CustomOption<SkirtStyle>[] = [
  { id: 'stock', name: 'Stock' }, { id: 'aero', name: 'Aero' }, { id: 'rally', name: 'Rally' },
];
export const DIFFUSER_OPTIONS: CustomOption<DiffuserStyle>[] = [
  { id: 'stock', name: 'Stock' }, { id: 'street', name: 'Street' }, { id: 'rally', name: 'Rally' },
];
export const EXHAUST_OPTIONS: CustomOption<ExhaustStyle>[] = [
  { id: 'single', name: 'Single' }, { id: 'twin', name: 'Twin' }, { id: 'quad', name: 'Quad' }, { id: 'center', name: 'Centre' },
];
export const TINT_OPTIONS: CustomOption<TintStyle>[] = [
  { id: 'clear', name: 'Clear' }, { id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }, { id: 'limo', name: 'Limo' },
];
export const HEADLIGHT_OPTIONS: CustomOption<HeadlightStyle>[] = [
  { id: 'stock', name: 'Halogen' }, { id: 'led', name: 'LED' }, { id: 'xenon', name: 'Xenon' }, { id: 'amber', name: 'Amber' },
];
export const UNDERGLOW_OPTIONS: CustomOption<UnderglowStyle>[] = [
  { id: 'off', name: 'Off' }, { id: 'ice', name: 'Ice Blue' }, { id: 'amber', name: 'Amber' },
  { id: 'violet', name: 'Violet' }, { id: 'red', name: 'Red' }, { id: 'green', name: 'Green' },
];
export const PLATE_OPTIONS: CustomOption<PlateStyle>[] = [
  { id: 'kaldvik', name: 'Kaldvik' }, { id: 'nordland', name: 'Nordland' }, { id: 'rally', name: 'Rally' }, { id: 'winter', name: 'Winter' },
];

/** Extra ready-made custom paint swatches (hex strings). */
export const CUSTOM_PAINTS: { id: string; name: string; hex: string }[] = [
  { id: 'c-nardo', name: 'Nardo Grey', hex: '#8d9298' },
  { id: 'c-sunset', name: 'Sunset Copper', hex: '#b85a2a' },
  { id: 'c-mint', name: 'Glacier Mint', hex: '#69b6a4' },
  { id: 'c-plum', name: 'Nordic Plum', hex: '#5b2c5e' },
  { id: 'c-sand', name: 'Desert Sand', hex: '#c8b18a' },
  { id: 'c-crimson', name: 'Deep Crimson', hex: '#7d1423' },
  { id: 'c-cobalt', name: 'Electric Cobalt', hex: '#1b69c9' },
  { id: 'c-teal', name: 'Fjord Teal', hex: '#0f6f75' },
  { id: 'c-ivory', name: 'Ivory', hex: '#efe7d2' },
  { id: 'c-ink', name: 'Ink Black', hex: '#0d1015' },
  { id: 'c-lime', name: 'Acid Lime', hex: '#a6c219' },
  { id: 'c-rose', name: 'Rally Rose', hex: '#c73a63' },
];

export const UNDERGLOW_HEX: Record<UnderglowStyle, number> = {
  off: 0x000000, ice: 0x4fa8ff, amber: 0xff9418, violet: 0xa855f7, red: 0xff2b3a, green: 0x39e06b,
};

export const HEADLIGHT_PROFILE: Record<HeadlightStyle, { name: string; lens: number; beam: number; power: number }> = {
  stock: { name: 'Halogen', lens: 0xe8f1ff, beam: 0xd6e6ff, power: 1.0 },
  led: { name: 'LED', lens: 0xf2f7ff, beam: 0xdcebff, power: 1.12 },
  xenon: { name: 'Xenon', lens: 0xcfe0ff, beam: 0xb8d4ff, power: 1.22 },
  amber: { name: 'Amber', lens: 0xffd27a, beam: 0xffb347, power: 0.92 },
};

export const TINT_PROFILE: Record<TintStyle, { name: string; opacity: number }> = {
  clear: { name: 'Clear', opacity: 0.32 }, light: { name: 'Light', opacity: 0.42 },
  dark: { name: 'Dark', opacity: 0.58 }, limo: { name: 'Limo', opacity: 0.74 },
};

export const PLATE_TEXTS: Record<PlateStyle, string> = {
  kaldvik: 'KD 5124', nordland: 'ND 8840', rally: 'NVR 50', winter: 'ICE 240',
};

/** Exhaust design changes the engine voice a little: brighter/more open tips = more upper tone. */
export const EXHAUST_PROFILE: Record<ExhaustStyle, { tone: number; volume: number; pop: number }> = {
  single: { tone: 0.94, volume: 0.92, pop: 0.75 },
  twin: { tone: 1.0, volume: 1.0, pop: 1.0 },
  quad: { tone: 1.08, volume: 1.1, pop: 1.25 },
  center: { tone: 1.03, volume: 1.04, pop: 1.1 },
};

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const isValidHexColor = (s: unknown): s is string => typeof s === 'string' && HEX_COLOR_RE.test(s);

const pick = <T extends string>(v: unknown, opts: CustomOption<T>[], fallback: T): T =>
  (typeof v === 'string' && opts.some((o) => o.id === v) ? (v as T) : fallback);

/** Validate stored / partial input against the catalogue. Missing fields fall back to defaults. */
export const sanitizeCustomization = (raw: unknown): CustomizationState => {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    customColor: isValidHexColor(r.customColor) ? r.customColor.toLowerCase() : null,
    spoiler: pick(r.spoiler, SPOILER_OPTIONS, DEFAULT_CUSTOMIZATION.spoiler),
    splitter: pick(r.splitter, SPLITTER_OPTIONS, DEFAULT_CUSTOMIZATION.splitter),
    skirts: pick(r.skirts, SKIRT_OPTIONS, DEFAULT_CUSTOMIZATION.skirts),
    diffuser: pick(r.diffuser, DIFFUSER_OPTIONS, DEFAULT_CUSTOMIZATION.diffuser),
    exhaust: pick(r.exhaust, EXHAUST_OPTIONS, DEFAULT_CUSTOMIZATION.exhaust),
    tint: pick(r.tint, TINT_OPTIONS, DEFAULT_CUSTOMIZATION.tint),
    headlights: pick(r.headlights, HEADLIGHT_OPTIONS, DEFAULT_CUSTOMIZATION.headlights),
    underglow: pick(r.underglow, UNDERGLOW_OPTIONS, DEFAULT_CUSTOMIZATION.underglow),
    plate: pick(r.plate, PLATE_OPTIONS, DEFAULT_CUSTOMIZATION.plate),
  };
};

export interface ConfigStats { power: number; grip: number; drift: number; stability: number; downforcePct: number }

/** Garage upgrade preview: aero parts nudge the displayed grip/stability and downforce estimates. */
export const configStats = (spec: VehicleSpec, cfg: CustomizationState): ConfigStats => {
  let grip = spec.stats.grip;
  let stability = spec.stats.stability;
  let downforcePct = 0;
  if (cfg.splitter !== 'stock') { grip += cfg.splitter === 'rally' ? 0.025 : 0.012; downforcePct += cfg.splitter === 'rally' ? 4 : 2; }
  if (cfg.skirts !== 'stock') { stability += cfg.skirts === 'rally' ? 0.02 : 0.01; downforcePct += cfg.skirts === 'rally' ? 2 : 1; }
  if (cfg.diffuser !== 'stock') { grip += cfg.diffuser === 'rally' ? 0.02 : 0.01; stability += cfg.diffuser === 'rally' ? 0.02 : 0.01; downforcePct += cfg.diffuser === 'rally' ? 3 : 1.5; }
  if (cfg.spoiler === 'lip') { stability += 0.01; downforcePct += 3; }
  else if (cfg.spoiler === 'wing') { stability += 0.03; downforcePct += 8; }
  else if (cfg.spoiler === 'rally') { stability += 0.045; grip += 0.01; downforcePct += 14; }
  return {
    power: clamp(spec.stats.power, 0, 1), grip: clamp(grip, 0, 1), drift: clamp(spec.stats.drift, 0, 1),
    stability: clamp(stability, 0, 1), downforcePct,
  };
};
