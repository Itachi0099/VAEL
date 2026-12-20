import { describe, it, expect } from 'vitest';
import { VaelStylingEngine } from '../src/core/intelligence/engine';
import { knowledgeBase } from '../src/core/knowledge';
import type { User, Context } from '../src/core/domain';

// Copied from golden-r12.test.ts so this regression test stays self-contained.
function createTestUser(overrides: Partial<User> = {}): User {
  return {
    id: 'usr_test_golden',
    name: 'Golden Test User',
    handle: 'golden_test',
    createdAt: new Date().toISOString(),
    styleProfile: {
      id: 'sty_test_golden',
      userId: 'usr_test_golden',
      dominantAestheticSlugs: ['minimal'],
      styleVector: knowledgeBase.getStyleBySlug('minimal')!.styleVector,
      preferences: {
        preferredStyleSlugs: ['minimal'],
        dislikedStyleSlugs: [],
        preferredColors: ['black', 'white', 'charcoal'],
        dislikedColors: [],
        preferredFits: ['relaxed', 'regular'],
        dislikedFits: [],
        preferredSilhouettes: [],
        dislikedSilhouettes: [],
        fitProportions: {
          preferredFits: ['relaxed', 'regular'],
          dislikedFits: [],
          topVolume: 3,
          bottomVolume: 3,
          preferredSilhouettes: [],
          dislikedSilhouettes: [],
          layeringPreference: 'moderate',
          garmentLengthPreferences: { top: 'regular', bottom: 'regular' },
        },
        modestyLevel: 'unrestricted',
        userConfirmedUndertone: 'neutral',
        genderCodingDirection: 'androgynous',
        styleExpression: 'androgynous',
        preferredFormalityRange: [2, 4],
        maxMaintenanceTolerance: 'moderate',
        accessoryAffinities: [],
      },
      feedbackProfile: {
        history: [],
        learnedStyleAffinities: {},
        learnedColorAffinities: {},
        learnedSilhouetteAffinities: {},
        learnedFitAffinities: {},
        repeatPassCount: {},
      },
      updatedAt: new Date().toISOString(),
    },
    ...overrides,
  };
}

describe('Accessory slots (regression: two bags in one look)', () => {
  it('never puts two accessories of the same subcategory in one look', () => {
    const occasions = knowledgeBase.getAllOccasions();
    const styles = ['minimal', 'avant-garde', 'streetwear', 'classic'].filter((s) => knowledgeBase.getStyleBySlug(s));
    let looksChecked = 0;
    for (const occasion of occasions) {
      for (const slug of styles) {
        const base = createTestUser();
        const user: User = {
          ...base,
          styleProfile: {
            ...base.styleProfile,
            dominantAestheticSlugs: [slug],
            styleVector: knowledgeBase.getStyleBySlug(slug)!.styleVector,
            preferences: { ...base.styleProfile.preferences, preferredStyleSlugs: [slug] },
          },
        };
        const context = { occasion, targetFormality: occasion.defaultFormality, temperatureLevel: 'mild', isWeatherConfirmed: true } as unknown as Context;
        const result = VaelStylingEngine.generateTopThreeLooks({ user, context });
        for (const look of result.looks) {
          const types = look.outfit.item.items
            .filter((i) => i.garment.category === 'accessory')
            .map((i) => i.garment.subcategory);
          expect(new Set(types).size, `${occasion.slug}/${slug}/${look.tier}: ${types.join(', ')}`).toBe(types.length);
          looksChecked++;
        }
      }
    }
    expect(looksChecked).toBeGreaterThan(30);
  });
});
