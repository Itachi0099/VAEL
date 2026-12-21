import { describe, it, expect, vi } from 'vitest';
import {
  celsiusToTemperatureLevel,
  weatherCodeToCondition,
  fetchLocalWeather,
  buildOpenMeteoUrl,
  WeatherFetchError,
} from '@/lib/weather';

describe('celsiusToTemperatureLevel', () => {
  it.each([
    [-10, 'cold'],
    [5.9, 'cold'],
    [6, 'cool'],
    [15, 'cool'],
    [15.1, 'mild'],
    [16, 'mild'],
    [22, 'mild'],
    [22.5, 'warm'],
    [23, 'warm'],
    [27, 'warm'],
    [27.1, 'hot'],
    [40, 'hot'],
  ] as const)('%s°C → %s', (c, level) => {
    expect(celsiusToTemperatureLevel(c)).toBe(level);
  });

  it('rejects non-finite input', () => {
    expect(() => celsiusToTemperatureLevel(NaN)).toThrow(RangeError);
  });
});

describe('weatherCodeToCondition', () => {
  it.each([
    ['clear sky', 0, 'dry'],
    ['partly cloudy', 2, 'dry'],
    ['overcast', 3, 'dry'],
    ['fog', 45, 'dry'],
    ['light drizzle', 51, 'rain'],
    ['freezing drizzle', 57, 'rain'],
    ['slight rain', 61, 'rain'],
    ['heavy rain', 65, 'rain'],
    ['snow', 73, 'rain'],
    ['snow grains', 77, 'rain'],
    ['rain showers', 80, 'rain'],
    ['snow showers', 86, 'rain'],
    ['thunderstorm', 95, 'rain'],
    ['thunderstorm with hail', 99, 'rain'],
  ] as const)('%s (%i) → %s', (_label, code, expected) => {
    expect(weatherCodeToCondition(code, 0)).toBe(expected);
  });

  it('treats measured precipitation as wet even with a dry code', () => {
    expect(weatherCodeToCondition(3, 0.2)).toBe('rain');
    expect(weatherCodeToCondition(0)).toBe('dry');
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('fetchLocalWeather', () => {
  const okBody = {
    current: {
      time: '2026-12-19T14:15',
      interval: 900,
      temperature_2m: 14.4,
      apparent_temperature: 12.1,
      precipitation: 0.3,
      weather_code: 61,
    },
  };

  it('returns typed weather, banding on apparent temperature', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(okBody));
    const result = await fetchLocalWeather(51.5, -0.12, fetchMock as unknown as typeof fetch);
    expect(result).toEqual({
      celsius: 14.4,
      feelsLikeC: 12.1,
      level: 'cool',
      condition: 'rain',
      summary: '14°C, light rain',
    });
  });

  it('uses apparent temperature even when it crosses a band boundary', async () => {
    const body = { current: { ...okBody.current, temperature_2m: 26, apparent_temperature: 29, weather_code: 0, precipitation: 0 } };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(body));
    const result = await fetchLocalWeather(0, 0, fetchMock as unknown as typeof fetch);
    expect(result.level).toBe('hot');
    expect(result.condition).toBe('dry');
    expect(result.summary).toBe('26°C, clear');
  });

  it('rounds coordinates to 2 decimals and requests the current fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(okBody));
    await fetchLocalWeather(51.507351, -0.127758, fetchMock as unknown as typeof fetch);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('51.51');
    expect(url.searchParams.get('longitude')).toBe('-0.13');
    expect(url.searchParams.get('current')).toBe('temperature_2m,apparent_temperature,precipitation,weather_code');
    expect(fetchMock.mock.calls[0][0]).not.toContain('507351');
    expect(buildOpenMeteoUrl(1.005, 2)).toContain('longitude=2.00');
  });

  it('throws an http error on non-200', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: true, reason: 'bad' }, 400));
    await expect(fetchLocalWeather(1, 2, fetchMock as unknown as typeof fetch)).rejects.toMatchObject({
      name: 'WeatherFetchError',
      kind: 'http',
    });
  });

  it('times out when the request hangs, and aborts it', async () => {
    let signal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    const err = await fetchLocalWeather(1, 2, fetchMock as unknown as typeof fetch, 20).catch((e) => e);
    expect(err).toBeInstanceOf(WeatherFetchError);
    expect(err.kind).toBe('timeout');
    expect(signal?.aborted).toBe(true);
  });

  it('maps network failures and malformed payloads', async () => {
    const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(fetchLocalWeather(1, 2, offline as unknown as typeof fetch)).rejects.toMatchObject({ kind: 'network' });

    const malformed = vi.fn().mockResolvedValue(jsonResponse({ current: {} }));
    await expect(fetchLocalWeather(1, 2, malformed as unknown as typeof fetch)).rejects.toMatchObject({ kind: 'invalid' });
  });
});
