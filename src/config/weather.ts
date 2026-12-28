// Weather presets for Kaldvik Pass. Each preset drives the sky, fog, snow particles,
// road wetness and grip, so the six conditions feel and drive differently.

export type WeatherId = 'clear' | 'overcast' | 'snowfall' | 'heavy_snow' | 'fog' | 'night';

export interface WeatherPreset {
  id: WeatherId;
  name: string;
  description: string;
  /** Sky gradient top / horizon / below-horizon. */
  zenith: number;
  horizon: number;
  ground: number;
  sunColor: number;
  sunIntensity: number;
  /** Sun / moon elevation in degrees. */
  elevation: number;
  /** Sun azimuth in degrees. */
  azimuth: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambient: number;
  fogColor: number;
  fogDensity: number;
  /** 0..1 cloud cover in the sky shader. */
  cloudCover: number;
  /** Fallen-snow rate (scales the particle count and accumulation). */
  snowRate: number;
  windSpeed: number;
  fogOpacity: number;
  fogParticleSize: number;
  /** Tone-mapping exposure. */
  exposure: number;
  envIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  /** Wind sway for trees. */
  wind: number;
  /** Multiplier on every tire's surface grip. */
  grip: number;
  /** Aurora activity in the sky shader, 0..1. */
  aurora: number;
}

export const WEATHER: Record<WeatherId, WeatherPreset> = {
  clear: {
    id: 'clear', name: 'Polar Clear', description: 'Cold, crisp winter sun over Kaldvik Pass. Best visibility and grip.',
    zenith: 0x1d5fa6, horizon: 0xb9d4ec, ground: 0xc6d2de,
    sunColor: 0xfff0dc, sunIntensity: 3.3, elevation: 17, azimuth: 42,
    hemiSky: 0x9cc2ea, hemiGround: 0xb8c2cc, hemiIntensity: 0.6,
    ambient: 0.2, fogColor: 0xc2d6ea, fogDensity: 0.00045,
    cloudCover: 0.14, snowRate: 0.0, windSpeed: 0.3, fogOpacity: 0.0, fogParticleSize: 0.0,
    exposure: 0.9, envIntensity: 0.95, bloomStrength: 0.26, bloomThreshold: 2.35,
    wind: 0.28, grip: 1.0, aurora: 0,
  },
  overcast: {
    id: 'overcast', name: 'Overcast', description: 'Flat, soft daylight. Lower contrast and slightly less grip.',
    zenith: 0x5c6f85, horizon: 0xb3c1d0, ground: 0xb9c4cf,
    sunColor: 0xdfe8f2, sunIntensity: 1.25, elevation: 34, azimuth: 130,
    hemiSky: 0xaebfd1, hemiGround: 0xaeb8c2, hemiIntensity: 0.85,
    ambient: 0.34, fogColor: 0xa9b8c8, fogDensity: 0.0016,
    cloudCover: 0.78, snowRate: 0.05, windSpeed: 0.55, fogOpacity: 0.1, fogParticleSize: 1.4,
    exposure: 0.98, envIntensity: 0.7, bloomStrength: 0.16, bloomThreshold: 2.6,
    wind: 0.5, grip: 0.96, aurora: 0,
  },
  snowfall: {
    id: 'snowfall', name: 'Snowfall', description: 'Steady snow and shortening visibility. Grip drops on the road.',
    zenith: 0x4f6075, horizon: 0x9caec1, ground: 0xa3b0bd,
    sunColor: 0xc8d4e2, sunIntensity: 0.85, elevation: 28, azimuth: 110,
    hemiSky: 0x9eb1c6, hemiGround: 0xa5b2bf, hemiIntensity: 0.92,
    ambient: 0.38, fogColor: 0x97a8ba, fogDensity: 0.0038,
    cloudCover: 0.9, snowRate: 0.7, windSpeed: 1.25, fogOpacity: 0.22, fogParticleSize: 1.7,
    exposure: 1.02, envIntensity: 0.62, bloomStrength: 0.14, bloomThreshold: 2.7,
    wind: 0.85, grip: 0.88, aurora: 0,
  },
  heavy_snow: {
    id: 'heavy_snow', name: 'Heavy Snowfall', description: 'Dense blizzard. Short visibility, deep spray and the least grip.',
    zenith: 0x3f4d60, horizon: 0x8495a8, ground: 0x8d9aa8,
    sunColor: 0xb4c2d2, sunIntensity: 0.55, elevation: 30, azimuth: 95,
    hemiSky: 0x8ea1b6, hemiGround: 0x95a2af, hemiIntensity: 0.9,
    ambient: 0.36, fogColor: 0x8495a7, fogDensity: 0.0085,
    cloudCover: 0.97, snowRate: 1.0, windSpeed: 2.1, fogOpacity: 0.42, fogParticleSize: 2.0,
    exposure: 1.05, envIntensity: 0.55, bloomStrength: 0.12, bloomThreshold: 2.8,
    wind: 1.35, grip: 0.78, aurora: 0,
  },
  fog: {
    id: 'fog', name: 'Dense Fog', description: 'Thick valley fog. Headlights matter, landmarks vanish quickly.',
    zenith: 0x7d8c9b, horizon: 0xb7c2cb, ground: 0xb5bec6,
    sunColor: 0xd6dde4, sunIntensity: 0.7, elevation: 24, azimuth: 70,
    hemiSky: 0xa9b6c2, hemiGround: 0xaab3ba, hemiIntensity: 0.8,
    ambient: 0.32, fogColor: 0xaab6c1, fogDensity: 0.022,
    cloudCover: 0.55, snowRate: 0.0, windSpeed: 0.4, fogOpacity: 0.72, fogParticleSize: 2.3,
    exposure: 1.0, envIntensity: 0.6, bloomStrength: 0.14, bloomThreshold: 2.7,
    wind: 0.3, grip: 0.9, aurora: 0,
  },
  night: {
    id: 'night', name: 'Polar Night', description: 'Moonlit polar night with stars and aurora. Lights and grip both matter.',
    zenith: 0x050a18, horizon: 0x14233f, ground: 0x0a1220,
    sunColor: 0x9db8ea, sunIntensity: 0.42, elevation: 32, azimuth: 118,
    hemiSky: 0x2c4670, hemiGround: 0x0c1422, hemiIntensity: 0.46,
    ambient: 0.16, fogColor: 0x0c1628, fogDensity: 0.0024,
    cloudCover: 0.22, snowRate: 0.28, windSpeed: 0.9, fogOpacity: 0.6, fogParticleSize: 1.5,
    exposure: 1.18, envIntensity: 0.62, bloomStrength: 0.5, bloomThreshold: 2.35,
    wind: 0.3, grip: 0.92, aurora: 1.0,
  },
};

export const WEATHER_ORDER: WeatherId[] = ['clear', 'overcast', 'snowfall', 'heavy_snow', 'fog', 'night'];
