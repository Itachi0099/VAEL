'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLocalWeather, LocalWeather, WeatherFetchError } from '@/lib/weather';

export type LocalWeatherStatus = 'idle' | 'locating' | 'loading' | 'success' | 'denied' | 'error';

export interface LocalWeatherState {
  status: LocalWeatherStatus;
  weather: LocalWeather | null;
  /** Friendly, user-facing message for 'denied' / 'error'. */
  errorMessage: string | null;
}

const CACHE_KEY = 'vael:local-weather:v1';
export const LOCAL_WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

interface CachedWeather {
  savedAt: number;
  weather: LocalWeather;
}

function readCache(): LocalWeather | null {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedWeather;
    if (!parsed?.weather || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > LOCAL_WEATHER_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(CACHE_KEY);
      return null;
    }
    return parsed.weather;
  } catch {
    return null;
  }
}

function writeCache(weather: LocalWeather): void {
  try {
    const entry: CachedWeather = { savedAt: Date.now(), weather };
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Storage unavailable (private mode, quota) — caching is best-effort.
  }
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      // Coarse location is all we need (coordinates are rounded to ~1 km anyway).
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: LOCAL_WEATHER_CACHE_TTL_MS,
    });
  });
}

/**
 * Opt-in local weather. Geolocation is requested ONLY when `request()` is called
 * (i.e. from an explicit user click) — never on mount.
 */
export function useLocalWeather(onResult?: (weather: LocalWeather) => void) {
  const [state, setState] = useState<LocalWeatherState>({
    status: 'idle',
    weather: null,
    errorMessage: null,
  });
  const mounted = useRef(true);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const succeed = useCallback((weather: LocalWeather) => {
    if (!mounted.current) return;
    setState({ status: 'success', weather, errorMessage: null });
    onResultRef.current?.(weather);
  }, []);

  const fail = useCallback((status: 'denied' | 'error', errorMessage: string) => {
    if (!mounted.current) return;
    setState({ status, weather: null, errorMessage });
  }, []);

  const request = useCallback(async () => {
    const cached = readCache();
    if (cached) {
      succeed(cached);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      fail('error', 'Location isn’t available in this browser. Choose a temperature manually.');
      return;
    }
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) {
      fail('error', 'You appear to be offline. Choose a temperature manually.');
      return;
    }

    setState((s) => ({ ...s, status: 'locating', errorMessage: null }));
    let position: GeolocationPosition;
    try {
      position = await getPosition();
    } catch (err) {
      const geoErr = err as GeolocationPositionError;
      if (geoErr?.code === 1 /* PERMISSION_DENIED */) {
        fail('denied', 'Location permission was denied. You can still choose manually.');
      } else if (geoErr?.code === 3 /* TIMEOUT */) {
        fail('error', 'Finding your location took too long. Try again or choose manually.');
      } else {
        fail('error', 'Couldn’t determine your location. Choose a temperature manually.');
      }
      return;
    }

    if (!mounted.current) return;
    setState((s) => ({ ...s, status: 'loading' }));
    try {
      const weather = await fetchLocalWeather(position.coords.latitude, position.coords.longitude);
      writeCache(weather);
      succeed(weather);
    } catch (err) {
      const offline = typeof navigator.onLine === 'boolean' && !navigator.onLine;
      if (offline || (err instanceof WeatherFetchError && err.kind === 'network')) {
        fail('error', 'Couldn’t reach the weather service — are you offline? Choose manually.');
      } else if (err instanceof WeatherFetchError && err.kind === 'timeout') {
        fail('error', 'The weather service is slow to respond. Try again or choose manually.');
      } else {
        fail('error', 'Weather is unavailable right now. Choose a temperature manually.');
      }
    }
  }, [fail, succeed]);

  /** Return to idle (e.g. when the user takes manual control). Keeps the cache. */
  const reset = useCallback(() => {
    setState({ status: 'idle', weather: null, errorMessage: null });
  }, []);

  return { ...state, request, reset };
}
