/**
 * Presentational labels shared by the public look page and its OG image.
 * Mirrors LookCard's tier vocabulary without touching LookCard itself.
 */
import type {
  FormalityLevel,
  GarmentCategory,
  RecommendationTier,
  TemperatureLevel,
  WeatherConditionType,
} from '@/core/domain';

export const TIER_META: Record<RecommendationTier, { index: string; label: string; subtitle: string }> = {
  SAFE: { index: '01', label: 'SAFE', subtitle: 'Baseline Reliability' },
  BEST_MATCH: { index: '02', label: 'BEST MATCH', subtitle: 'Highest Affinity & Context Calibration' },
  STRETCH: { index: '03', label: 'STRETCH', subtitle: 'Curated Exploration' },
};

/** Tailwind badge classes, based on LookCard's tier badges (plus dark-mode inversion). */
export const TIER_BADGE_CLASS: Record<RecommendationTier, string> = {
  SAFE: 'bg-neutral-100 text-neutral-800 border-neutral-300',
  BEST_MATCH: 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white',
  STRETCH: 'bg-neutral-800 text-white border-neutral-800',
};

export const TEMPERATURE_LABEL: Record<TemperatureLevel, string> = {
  cold: 'Cold · <6°C',
  cool: 'Cool · 6–15°C',
  mild: 'Mild · 16–22°C',
  warm: 'Warm · 23–27°C',
  hot: 'Hot · >27°C',
};

export const CONDITION_LABEL: Record<WeatherConditionType, string> = {
  dry: 'Dry',
  rain: 'Rain',
  unspecified: 'Conditions open',
};

export const FORMALITY_LABEL: Record<FormalityLevel, string> = {
  1: 'Casual',
  2: 'Relaxed',
  3: 'Smart Casual',
  4: 'Formal',
  5: 'Black Tie',
};

export const CATEGORY_ORDER: GarmentCategory[] = ['outerwear', 'top', 'one-piece', 'bottom', 'footwear', 'accessory'];

export const CATEGORY_LABEL: Record<GarmentCategory, string> = {
  outerwear: 'OUTERWEAR',
  top: 'TOP',
  'one-piece': 'ONE-PIECE',
  bottom: 'BOTTOM',
  footwear: 'FOOTWEAR',
  accessory: 'ACCENT',
};

export function sortByCategory<T extends { category: GarmentCategory }>(items: T[]): T[] {
  return [...items].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));
}

export function humanize(value: string): string {
  return value.replace(/[-_]/g, ' ');
}
