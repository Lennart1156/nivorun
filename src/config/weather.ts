export type WeatherId = 'clear' | 'overcast' | 'snowfall' | 'heavy_snow' | 'fog';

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
  exposure: number;
  envIntensity: number;
  bloom: number;
  windStrength: number;
  grip: number;
  /** Aurora / colour ribbon visibility for clear nights. */
  aurora: number;
}

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  clear: {
    id: 'clear', name: 'Polar Clear', tagline: 'Low sun, long blue shadows and sharp air.',
    zenith: 0x1d4f8f, horizon: 0xbfd9ee, ground: 0x9fb4c9, sunColor: 0xfff0d8,
    sunIntensity: 2.9, sunElevationDeg: 15, sunAzimuthDeg: 38,
    hemiSky: 0xbfdcff, hemiGround: 0x7d8fa8, hemiIntensity: 0.82, ambientIntensity: 0.28,
    fogColor: 0xc8dcee, fogDensity: 0.0011, cloudCover: 0.18, cloudSoftness: 0.65,
    snowRate: 0, snowSpeed: 1, snowOpacity: 0, snowSize: 1.4,
    exposure: 0.94, envIntensity: 1.05, bloom: 0.3, windStrength: 0.25, grip: 1.0, aurora: 0.0,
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
};

export const WEATHER_ORDER: WeatherId[] = ['clear', 'overcast', 'snowfall', 'heavy_snow', 'fog'];
