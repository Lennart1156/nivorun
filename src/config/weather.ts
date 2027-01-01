export type WeatherId = 'after_dark' | 'winter_day' | 'clear' | 'overcast' | 'snowfall' | 'heavy_snow' | 'fog' | 'night' | 'rain' | 'golden_hour';

export interface WeatherPreset {
  id: WeatherId;
  name: string;
  tagline: string;
  /** Sky shader colours are linear-ish sRGB values, sun intensity drives HDR highlights. */
  zenith: number;
  horizon: number;
  ground: number;
  sunColor: number;
  sunIntensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambientIntensity: number;
  fogColor: number;
  fogDensity: number;
  cloudCover: number;
  cloudSoftness: number;
  snowRate: number;
  snowSpeed: number;
  snowOpacity: number;
  snowSize: number;
  /** NIVORUN 7.0: rain intensity 0..1 (rain particles, wet sheen and rain hiss). Optional, default 0. */
  rainRate?: number;
  exposure: number;
  envIntensity: number;
  bloom: number;
  windStrength: number;
  grip: number;
  /** Aurora / colour ribbon visibility for clear nights. */
  aurora: number;
  /** Relative path of an equirectangular HDRI sky (public/), CC0 (Poly Haven). Optional. */
  hdri?: string;
  /** Height falloff of the fog density in 1/m (0 = uniform fog). Optional, default 0.02. */
  fogHeightFalloff?: number;
  /** Strength of the warm sun-side haze (aerial perspective), 0..1.5. Optional. */
  aerialSun?: number;
  /** Lower-resolution copy of the HDRI for low/medium texture quality (optional, falls back to hdri). */
  hdriLow?: string;
  /** Display-space grade overrides for this weather (optional, defaults 1.08 / 1.045). */
  saturation?: number;
  contrast?: number;
}

/** True for the texture qualities that use the reduced HDRI size. */
export function isLowTextureQuality(textureQuality: string): boolean {
  return textureQuality === 'low' || textureQuality === 'medium';
}

/** HDRI path for a weather preset at the given texture quality (lower-resolution copy when available). */
export function hdriUrlFor(preset: WeatherPreset, textureQuality: string): string | null {
  if (!preset.hdri) return null;
  return isLowTextureQuality(textureQuality) ? preset.hdriLow ?? preset.hdri : preset.hdri;
}

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  after_dark: {
    id: 'after_dark', name: 'Kaldvik After Dark', tagline: 'Deep blue night, snowfall through the headlights, black pines.',
    zenith: 0x03060f, horizon: 0x0b1830, ground: 0x060c17, sunColor: 0x9db8ea,
    sunIntensity: 0.36, sunElevationDeg: 34, sunAzimuthDeg: 122,
    hemiSky: 0x24395f, hemiGround: 0x070d18, hemiIntensity: 0.52, ambientIntensity: 0.2,
    fogColor: 0x0a1424, fogDensity: 0.0042, cloudCover: 0.34, cloudSoftness: 0.5,
    snowRate: 0.62, snowSpeed: 1.05, snowOpacity: 0.74, snowSize: 1.55,
    exposure: 1.34, envIntensity: 0.48, bloom: 0.6, windStrength: 0.5, grip: 0.9, aurora: 0.42,
  },
  winter_day: {
    // Cold winter day in the mountains: low sun (17.9 deg) taken from the HDRI sun position,
    // deep blue sky, long blue shadows, light valley haze and sparse drifting ice crystals
    // (diamond dust). Grip equals Polar Clear (physics unchanged).
    id: 'winter_day', name: 'Winter Day', tagline: 'Low sun, drifting ice crystals, long blue shadows over the pass.',
    zenith: 0x1e4f96, horizon: 0xb9d3ee, ground: 0xdfe8f2, sunColor: 0xfff0da,
    sunIntensity: 6.3, sunElevationDeg: 17.9, sunAzimuthDeg: 126.1,
    hemiSky: 0x8fb8ee, hemiGround: 0xcfdff0, hemiIntensity: 0.24, ambientIntensity: 0.05,
    fogColor: 0xbcd4ec, fogDensity: 0.0004, cloudCover: 0.1, cloudSoftness: 0.6,
    snowRate: 0.12, snowSpeed: 0.55, snowOpacity: 0.5, snowSize: 1.05,
    exposure: 0.92, envIntensity: 0.62, bloom: 0.22, windStrength: 0.25, grip: 1.0, aurora: 0.0,
    hdri: 'hdri/passendorf_snow_2k.hdr', hdriLow: 'hdri/passendorf_snow_1k.hdr', fogHeightFalloff: 0.016, aerialSun: 0.4,
    saturation: 1.11, contrast: 1.065,
  },
  clear: {
    id: 'clear', name: 'Polar Clear', tagline: 'Low sun, long blue shadows and sharp air.',
    zenith: 0x1d4f8f, horizon: 0xbfd9ee, ground: 0x9fb4c9, sunColor: 0xfff0d8,
    sunIntensity: 3.3, sunElevationDeg: 17, sunAzimuthDeg: 42,
    hemiSky: 0xb6d4ff, hemiGround: 0x6f86a3, hemiIntensity: 0.6, ambientIntensity: 0.2,
    fogColor: 0xbdd6ee, fogDensity: 0.00045, cloudCover: 0.14, cloudSoftness: 0.7,
    snowRate: 0, snowSpeed: 1, snowOpacity: 0, snowSize: 1.4,
    exposure: 0.9, envIntensity: 1.05, bloom: 0.26, windStrength: 0.25, grip: 1.0, aurora: 0.0,
  },
  overcast: {
    id: 'overcast', name: 'Overcast', tagline: 'Flat white light with a steel-grey ceiling.',
    zenith: 0x6d8195, horizon: 0xc9d3dc, ground: 0x98a6b4, sunColor: 0xe8eef5,
    sunIntensity: 1.75, sunElevationDeg: 24, sunAzimuthDeg: 60,
    hemiSky: 0xd4dfe9, hemiGround: 0x8595a6, hemiIntensity: 1.0, ambientIntensity: 0.32,
    fogColor: 0xbfc9d3, fogDensity: 0.0022, cloudCover: 0.82, cloudSoftness: 0.5,
    snowRate: 0.0, snowSpeed: 1.1, snowOpacity: 0, snowSize: 1.5,
    exposure: 0.95, envIntensity: 0.92, bloom: 0.24, windStrength: 0.45, grip: 0.97, aurora: 0.0,
  },
  snowfall: {
    id: 'snowfall', name: 'Snowfall', tagline: 'Steady snow, soft light and muted distance.',
    zenith: 0x65788a, horizon: 0xbcc8d3, ground: 0x9caab7, sunColor: 0xdfe8f2,
    sunIntensity: 1.35, sunElevationDeg: 19, sunAzimuthDeg: 50,
    hemiSky: 0xcdd9e5, hemiGround: 0x8a99a9, hemiIntensity: 1.2, ambientIntensity: 0.45,
    fogColor: 0xb8c4cf, fogDensity: 0.0042, cloudCover: 0.92, cloudSoftness: 0.45,
    snowRate: 0.55, snowSpeed: 1.5, snowOpacity: 0.8, snowSize: 1.7,
    exposure: 0.96, envIntensity: 0.84, bloom: 0.26, windStrength: 0.7, grip: 0.9, aurora: 0.0,
  },
  heavy_snow: {
    id: 'heavy_snow', name: 'Whiteout', tagline: 'Dense squalls. Short sight lines. Maximum commitment.',
    zenith: 0x5c6d7d, horizon: 0xb3bfca, ground: 0x98a5b2, sunColor: 0xd6e0ea,
    sunIntensity: 1.0, sunElevationDeg: 16, sunAzimuthDeg: 45,
    hemiSky: 0xc3cfdb, hemiGround: 0x8493a3, hemiIntensity: 1.1, ambientIntensity: 0.42,
    fogColor: 0xafbac5, fogDensity: 0.0085, cloudCover: 1.0, cloudSoftness: 0.35,
    snowRate: 1.0, snowSpeed: 2.3, snowOpacity: 1.0, snowSize: 2.0,
    exposure: 0.96, envIntensity: 0.76, bloom: 0.24, windStrength: 1.0, grip: 0.82, aurora: 0.0,
  },
  fog: {
    id: 'fog', name: 'Freezing Fog', tagline: 'A cold mist swallows the valley.',
    zenith: 0x7d8c99, horizon: 0xc4ccd3, ground: 0xa7b0b8, sunColor: 0xe6ecf2,
    sunIntensity: 1.25, sunElevationDeg: 22, sunAzimuthDeg: 65,
    hemiSky: 0xd0d9e1, hemiGround: 0x8d9aa7, hemiIntensity: 1.15, ambientIntensity: 0.46,
    fogColor: 0xc1c9d0, fogDensity: 0.016, cloudCover: 0.95, cloudSoftness: 0.3,
    snowRate: 0.08, snowSpeed: 0.8, snowOpacity: 0.35, snowSize: 1.3,
    exposure: 0.96, envIntensity: 0.82, bloom: 0.22, windStrength: 0.2, grip: 0.93, aurora: 0.0,
  },
  night: {
    id: 'night', name: 'Polar Night', tagline: 'Aurora overhead, headlights on the snow, stars above the pass.',
    zenith: 0x050a18, horizon: 0x14233f, ground: 0x0a1220, sunColor: 0x9db8ea,
    sunIntensity: 0.42, sunElevationDeg: 32, sunAzimuthDeg: 118,
    hemiSky: 0x2c4670, hemiGround: 0x0c1422, hemiIntensity: 0.46, ambientIntensity: 0.16,
    fogColor: 0x0c1628, fogDensity: 0.0024, cloudCover: 0.22, cloudSoftness: 0.55,
    snowRate: 0.28, snowSpeed: 0.9, snowOpacity: 0.6, snowSize: 1.5,
    exposure: 1.18, envIntensity: 0.62, bloom: 0.5, windStrength: 0.3, grip: 0.92, aurora: 1.0,
  },
  rain: {
    // NIVORUN 7.0: coastal storm. Driving rain, low dark cloud and wet asphalt; grip drops to 78 %.
    id: 'rain', name: 'Coastal Storm', tagline: 'Driving rain, wet asphalt and a dark North Sea sky. Grip 78 %.',
    zenith: 0x2b3a48, horizon: 0x697b88, ground: 0x39464f, sunColor: 0xb9c7d4,
    sunIntensity: 0.85, sunElevationDeg: 28, sunAzimuthDeg: 70,
    hemiSky: 0x9fb0be, hemiGround: 0x4c5a64, hemiIntensity: 1.05, ambientIntensity: 0.42,
    fogColor: 0x6c7d89, fogDensity: 0.0075, cloudCover: 1.0, cloudSoftness: 0.3,
    snowRate: 0, snowSpeed: 2.4, snowOpacity: 0.92, snowSize: 1.5, rainRate: 1.0,
    exposure: 1.05, envIntensity: 0.8, bloom: 0.3, windStrength: 0.9, grip: 0.78, aurora: 0.0,
    saturation: 0.96, contrast: 1.05,
  },
  golden_hour: {
    // NIVORUN 7.0: low amber sun with long shadows and warm aerial haze (dry grip).
    id: 'golden_hour', name: 'Golden Hour', tagline: 'Low amber sun, long shadows and warm mountain air.',
    zenith: 0x2f4f86, horizon: 0xf2b27a, ground: 0x8a6a58, sunColor: 0xffc37a,
    sunIntensity: 4.6, sunElevationDeg: 7.5, sunAzimuthDeg: 118,
    hemiSky: 0xffd0a0, hemiGround: 0x5b4a48, hemiIntensity: 0.55, ambientIntensity: 0.15,
    fogColor: 0xe6b48e, fogDensity: 0.0016, cloudCover: 0.32, cloudSoftness: 0.62,
    snowRate: 0, snowSpeed: 1, snowOpacity: 0, snowSize: 1.4,
    exposure: 0.98, envIntensity: 0.9, bloom: 0.32, windStrength: 0.3, grip: 1.0, aurora: 0.0,
    saturation: 1.12, contrast: 1.05,
  },
};

export const WEATHER_ORDER: WeatherId[] = [
  'after_dark', 'winter_day', 'clear', 'overcast', 'snowfall', 'heavy_snow', 'fog', 'night', 'rain', 'golden_hour',
];
