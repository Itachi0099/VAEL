import { ID, FormalityLevel, Season, WeatherCondition, TimelessTrendTag, TemperatureLevel, WeatherConditionType } from './types';

export interface Occasion {
  id: ID;
  slug: string;
  name: string;
  category: 'professional' | 'social' | 'evening' | 'academic' | 'casual' | 'ceremony' | 'cultural';
  defaultFormality: FormalityLevel;
  allowableFormalityRange: [FormalityLevel, FormalityLevel];
  guidelines: string[];
  restrictedGarmentCategories?: string[]; // e.g. 'gym-shorts' or 'graphic-tees'
  keyStyleAffinities: string[]; // style slugs favored
  isCulturalOrTraditional?: boolean;
  subParameters?: string[]; // e.g. ['corporate', 'creative', 'startup'] or ['day', 'evening']

  // Knowledge versioning
  timelessOrTrend: TimelessTrendTag;
  reviewDate: string;
  createdAt: string;
  updatedAt: string;
}

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export interface Context {
  occasion: Occasion;
  weather?: WeatherCondition; // Retained for backwards compatibility
  temperatureLevel?: TemperatureLevel; // Cold, Cool, Mild, Warm, Hot
  condition?: WeatherConditionType; // Dry, Rain
  temperatureCelsius?: number;
  humidity?: 'low' | 'moderate' | 'high';
  isWeatherConfirmed?: boolean; // if false, system marks climate uncertainty
  season?: Season;
  timeOfDay?: TimeOfDay;
  targetFormality?: FormalityLevel;
  isFormalityOverridden?: boolean; // Set true if user explicitly overrode the occasion's allowed band
  subParameter?: string; // e.g. 'corporate', 'creative', 'startup', 'day', 'evening'
  locationContext?: string; // e.g. 'outdoor terrace', 'creative agency office'
  budgetTier?: 'accessible' | 'elevated' | 'investment';
}

/**
 * Temperature bands shown in the UI and used by the engine (°C, upper bounds inclusive
 * except cold, which is exclusive): cold < 6 · cool 6–15 · mild 16–22 · warm 23–27 · hot > 27.
 * Fractional readings between labels go to the warmer band (15.1 → mild, 27.1 → hot).
 * Single source of truth: UI, weather auto-fill and ClimateFabricRules all use this.
 */
export const TEMPERATURE_BAND_UPPER_BOUNDS_C = {
  cold: 6,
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
