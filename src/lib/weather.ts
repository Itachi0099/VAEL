import type { TemperatureLevel, WeatherConditionType } from '@/core/domain';

/**
 * Local-weather helpers for the styling context controls.
 *
 * Data source: Open-Meteo (https://open-meteo.com/en/docs) — free, keyless.
 * Only the coordinates (rounded to 2 decimals, ~1.1 km) are sent.
 */

/**
 * Upper bounds (inclusive, °C) of the temperature bands shown in ContextControls:
 *   cold < 6 · cool 6–15 · mild 16–22 · warm 23–27 · hot > 27
 *
 * The UI labels are integers, so fractional readings between labels are assigned
 * to the warmer band (e.g. 15.1 → mild, 27.1 → hot), which matches the ">27°C"
 * wording of the hot band. No shared constant for these UI bands exists in
 * src/core/domain, so this is the single source of truth for the weather mapping.
 *
 * Note: ClimateFabricRules (src/core/knowledge/climate.ts) derives a level from
 * raw Celsius with different thresholds (8/14/20/28). That path is only used when
 * temperatureLevel is absent; we always pass the level explicitly.
 */
export const TEMPERATURE_BAND_UPPER_BOUNDS_C = {
  cold: 6, // exclusive: c < 6
  cool: 15,
  mild: 22,
  warm: 27,
} as const;

export function celsiusToTemperatureLevel(c: number): TemperatureLevel {
  if (!Number.isFinite(c)) {
    throw new RangeError(`Invalid temperature: ${c}`);
  }
  const b = TEMPERATURE_BAND_UPPER_BOUNDS_C;
  if (c < b.cold) return 'cold';
  if (c <= b.cool) return 'cool';
  if (c <= b.mild) return 'mild';
  if (c <= b.warm) return 'warm';
  return 'hot';
}

/** Short human labels for WMO weather interpretation codes (Open-Meteo subset). */
const WMO_DESCRIPTIONS: Record<number, string> = {
  0: 'clear',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'rime fog',
  51: 'light drizzle',
  53: 'drizzle',
  55: 'heavy drizzle',
  56: 'freezing drizzle',
  57: 'freezing drizzle',
  61: 'light rain',
  63: 'rain',
  65: 'heavy rain',
  66: 'freezing rain',
  67: 'freezing rain',
  71: 'light snow',
  73: 'snow',
  75: 'heavy snow',
  77: 'snow grains',
  80: 'light showers',
  81: 'showers',
  82: 'heavy showers',
  85: 'snow showers',
  86: 'heavy snow showers',
  95: 'thunderstorm',
  96: 'thunderstorm, hail',
  99: 'thunderstorm, hail',
};

export function describeWeatherCode(wmoCode: number): string {
  return WMO_DESCRIPTIONS[wmoCode] ?? 'unknown conditions';
}

/** WMO codes that indicate falling precipitation (drizzle, rain, snow, showers, thunderstorms). */
function isPrecipitationCode(code: number): boolean {
  return (
    (code >= 51 && code <= 67) || // drizzle, freezing drizzle, rain, freezing rain
    (code >= 71 && code <= 77) || // snow fall, snow grains
    (code >= 80 && code <= 86) || // rain / snow showers
    (code >= 95 && code <= 99) // thunderstorm (with/without hail)
  );
}

/**
 * Maps a WMO code + measured precipitation to the engine's binary condition.
 * The engine only distinguishes dry vs. wet; snow and thunderstorms count as
 * 'rain' because they call for the same water-resistant outer layers/footwear.
 * Measured precipitation > 0 mm also counts as wet even if the code is cloudy.
 */
export function weatherCodeToCondition(
  wmoCode: number,
  precipitationMm: number = 0
): Exclude<WeatherConditionType, 'unspecified'> {
  if (isPrecipitationCode(wmoCode)) return 'rain';
  if (Number.isFinite(precipitationMm) && precipitationMm > 0) return 'rain';
  return 'dry';
}

export interface LocalWeather {
  /** Air temperature at 2 m, °C. */
  celsius: number;
  /** Apparent ("feels like") temperature, °C — drives the band. */
  feelsLikeC: number;
  level: TemperatureLevel;
  condition: Exclude<WeatherConditionType, 'unspecified'>;
  /** e.g. "14°C, light rain" */
  summary: string;
}

export class WeatherFetchError extends Error {
  constructor(
    message: string,
    public readonly kind: 'http' | 'timeout' | 'network' | 'invalid'
  ) {
    super(message);
    this.name = 'WeatherFetchError';
  }
}

export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
export const DEFAULT_WEATHER_TIMEOUT_MS = 8000;

/** Rounds to 2 decimals (~1.1 km) so precise location never leaves the device. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildOpenMeteoUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: roundCoordinate(lat).toFixed(2),
    longitude: roundCoordinate(lon).toFixed(2),
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code',
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

interface OpenMeteoCurrent {
  temperature_2m?: unknown;
  apparent_temperature?: unknown;
  precipitation?: unknown;
  weather_code?: unknown;
}

export async function fetchLocalWeather(
  lat: number,
  lon: number,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs: number = DEFAULT_WEATHER_TIMEOUT_MS
): Promise<LocalWeather> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new WeatherFetchError('Invalid coordinates', 'invalid');
  }

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new WeatherFetchError('Weather request timed out', 'timeout'));
    }, timeoutMs);
  });

  let body: { current?: OpenMeteoCurrent };
  try {
    // Race against the timer as well as aborting, so a fetch impl that ignores
    // the signal still cannot hang the UI.
    const res = await Promise.race([
      fetchImpl(buildOpenMeteoUrl(lat, lon), { signal: controller.signal }),
      timeout,
    ]);
    if (!res.ok) {
      throw new WeatherFetchError(`Weather service responded ${res.status}`, 'http');
    }
    body = await Promise.race([res.json() as Promise<{ current?: OpenMeteoCurrent }>, timeout]);
  } catch (err) {
    if (err instanceof WeatherFetchError) throw err;
    if (timedOut) throw new WeatherFetchError('Weather request timed out', 'timeout');
    throw new WeatherFetchError('Could not reach the weather service', 'network');
  } finally {
    clearTimeout(timer);
  }

  const cur = body?.current;
  const celsius = Number(cur?.temperature_2m);
  const apparent = Number(cur?.apparent_temperature);
  const code = Number(cur?.weather_code);
  const precipitation = Number(cur?.precipitation ?? 0);
  if (!cur || !Number.isFinite(celsius) || !Number.isFinite(code)) {
    throw new WeatherFetchError('Unexpected weather response', 'invalid');
  }

  // The band drives textile physics (insulation, breathability), which respond to
  // what the body actually experiences: wind chill makes 8°C feel like 4°C and
  // humidity makes 26°C feel like 29°C. Apparent temperature captures that, so we
  // band on it and fall back to air temperature only if it is missing.
  const feelsLikeC = Number.isFinite(apparent) ? apparent : celsius;

  return {
    celsius,
    feelsLikeC,
    level: celsiusToTemperatureLevel(feelsLikeC),
    condition: weatherCodeToCondition(code, precipitation),
    summary: `${Math.round(celsius)}°C, ${describeWeatherCode(code)}`,
  };
}
