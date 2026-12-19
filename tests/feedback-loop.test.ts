import { describe, it, expect } from 'vitest';
import { VaelStylingEngine } from '../src/core/intelligence/engine';
import {
  applyLookFeedback,
  createEmptyFeedbackProfile,
  deriveLookAttributes,
  describeFeedbackNotice,
  sanitizeFeedbackProfile,
  summarizeFeedback,
  hasLearnedSignal,
  FEEDBACK_LIMITS,
} from '../src/core/intelligence/feedback-reducer';
import { evaluateLearnedFeedback, LEARNED_FEEDBACK_BOUNDS } from '../src/core/intelligence/learned-feedback';
import { knowledgeBase } from '../src/core/knowledge';
import { BASE_PREFERENCES, BASE_STYLE_VECTOR } from './evaluation/corpus-types';
import { CompleteLook, Context, FeedbackProfile, Outfit, PreferenceProfile, TopThreeLooks, User } from '../src/core/domain';

const VOLUME_FITS = ['oversized', 'boxy'];

function makeUser(feedbackProfile: FeedbackProfile = createEmptyFeedbackProfile(), prefs: Partial<PreferenceProfile> = {}): User {
  const preferences: PreferenceProfile = {
    ...BASE_PREFERENCES,
    preferredStyleSlugs: ['minimal'],
    preferredFits: ['oversized', 'relaxed'],
    fitProportions: { ...BASE_PREFERENCES.fitProportions, topVolume: 4, bottomVolume: 4, preferredFits: ['oversized', 'relaxed'] },
    ...prefs,
  };
  return {
    id: 'usr_feedback_loop',
    name: 'Feedback Loop',
    handle: 'feedback_loop',
    createdAt: '2026-01-01',
    styleProfile: {
      id: 'sp_feedback_loop',
      userId: 'usr_feedback_loop',
      dominantAestheticSlugs: preferences.preferredStyleSlugs,
      styleVector: { ...BASE_STYLE_VECTOR, volume: 4 },
      preferences,
      feedbackProfile,
      updatedAt: '2026-01-01',
    },
  };
}

function dinnerContext(): Context {
  const occasion = knowledgeBase.getOccasionBySlug('dinner')!;
  return {
    occasion,
    weather: 'mild',
    temperatureLevel: 'mild',
    condition: 'dry',
    targetFormality: occasion.defaultFormality,
    isWeatherConfirmed: true,
  } as Context;
}

const run = (user: User): TopThreeLooks => VaelStylingEngine.generateTopThreeLooks({ user, context: dinnerContext() });
const hasVolume = (l: CompleteLook) =>
  l.outfit.item.items.some((i) => i.garment.category !== 'accessory' && VOLUME_FITS.includes(i.garment.fit));
const volumeLookCount = (r: TopThreeLooks) => r.looks.filter(hasVolume).length;
const ids = (r: TopThreeLooks) => r.looks.map((l) => l.outfit.item.id);

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

const baseline = run(makeUser());
const oversizedLook = baseline.looks.find(hasVolume)!;
const NOW = '2026-12-19T00:00:00.000Z';

describe('feedback-reducer: attribute derivation', () => {
  it('derives style, formality, fits, colors and silhouettes from a look', () => {
    expect(oversizedLook).toBeDefined();
    const a = deriveLookAttributes(oversizedLook);
    expect(a.outfitId).toBe(oversizedLook.outfit.item.id);
    expect(a.styleSlug).toBe(oversizedLook.outfit.item.primaryStyleSlug);
    expect(a.formality).toBe(oversizedLook.outfit.item.formality);
    expect(a.hasVolumeFit).toBe(true);
    expect(a.hasLooseFit).toBe(true);
    expect(a.colors.length).toBeGreaterThan(0);
    expect(a.colors.every((c) => c === c.toLowerCase())).toBe(true);
    // accepts a bare Outfit too
    expect(deriveLookAttributes(oversizedLook.outfit.item).outfitId).toBe(a.outfitId);
  });
});

describe('feedback-reducer: applyLookFeedback', () => {
  it('is pure: never mutates the input profile or look', () => {
    const profile = deepFreeze(createEmptyFeedbackProfile());
    const look = deepFreeze(JSON.parse(JSON.stringify(oversizedLook)) as CompleteLook);
    const next = applyLookFeedback(profile, look, 'pass', 'fit-too-loose', { now: NOW });
    expect(next).not.toBe(profile);
    expect(profile.history).toHaveLength(0);
    expect(next.history).toHaveLength(1);
  });

  it('is deterministic for identical inputs', () => {
    const a = applyLookFeedback(undefined, oversizedLook, 'love', undefined, { now: NOW });
    const b = applyLookFeedback(undefined, oversizedLook, 'love', undefined, { now: NOW });
    expect(a).toEqual(b);
  });

  it('love raises style, fit and color affinity and records a LOVE event', () => {
    const attrs = deriveLookAttributes(oversizedLook);
    const next = applyLookFeedback(createEmptyFeedbackProfile(), oversizedLook, 'love', undefined, { now: NOW });
    expect(next.learnedStyleAffinities[attrs.styleSlug]).toBeGreaterThan(0);
    for (const f of attrs.fits) expect(next.learnedFitAffinities[f]).toBeGreaterThan(0);
    for (const c of attrs.colors) expect(next.learnedColorAffinities[c]).toBeGreaterThan(0);
    expect(next.history[0]).toMatchObject({ feedbackType: 'LOVE', targetType: 'outfit', targetId: attrs.outfitId, createdAt: NOW });
  });

  it('one click never dominates: a single event moves an affinity by at most maxStep', () => {
    const next = applyLookFeedback(createEmptyFeedbackProfile(), oversizedLook, 'pass', 'not-my-style', { now: NOW });
    for (const map of [next.learnedStyleAffinities, next.learnedFitAffinities, next.learnedColorAffinities]) {
      for (const v of Object.values(map)) expect(Math.abs(v)).toBeLessThanOrEqual(FEEDBACK_LIMITS.maxStep);
    }
  });

  it('saturates: repeated loves approach but never exceed 1, with diminishing steps', () => {
    const slug = deriveLookAttributes(oversizedLook).styleSlug;
    let p = createEmptyFeedbackProfile();
    const values: number[] = [];
    for (let i = 0; i < 60; i++) {
      p = applyLookFeedback(p, oversizedLook, 'love', undefined, { now: NOW });
      values.push(p.learnedStyleAffinities[slug]);
    }
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(values[1] - values[0]).toBeLessThan(values[0]);
    expect(p.history.length).toBe(FEEDBACK_LIMITS.maxHistory);
  });

  it('a scoped reason blames only the named attribute', () => {
    const attrs = deriveLookAttributes(oversizedLook);
    const loose = applyLookFeedback(undefined, oversizedLook, 'pass', 'fit-too-loose', { now: NOW });
    expect(loose.learnedFitAffinities.oversized ?? loose.learnedFitAffinities.boxy).toBeLessThan(0);
    expect(loose.learnedStyleAffinities[attrs.styleSlug]).toBeUndefined();
    expect(loose.learnedColorAffinities).toEqual({});
    expect(loose.repeatPassCount.oversized).toBe(1);
    expect(loose.history[0].specificDislikeReason).toBe('unflattering_silhouette');

    const colors = applyLookFeedback(undefined, oversizedLook, 'pass', 'not-my-colors', { now: NOW });
    expect(Object.keys(colors.learnedFitAffinities)).toHaveLength(0);
    for (const c of attrs.colors) expect(colors.learnedColorAffinities[c]).toBeLessThan(0);

    const formal = applyLookFeedback(undefined, oversizedLook, 'pass', 'too-formal', { now: NOW });
    expect(formal.learnedFormalityShift).toBeLessThan(0);
    expect(formal.repeatPassCount.tooFormal).toBe(1);
    const casual = applyLookFeedback(undefined, oversizedLook, 'pass', 'too-casual', { now: NOW });
    expect(casual.learnedFormalityShift).toBeGreaterThan(0);
  });

  it('an unexplained pass spreads a mild penalty and counts toward repeat passes', () => {
    const attrs = deriveLookAttributes(oversizedLook);
    const next = applyLookFeedback(undefined, oversizedLook, 'pass', undefined, { now: NOW });
    expect(next.learnedStyleAffinities[attrs.styleSlug]).toBeLessThan(0);
    expect(next.repeatPassCount.oversized).toBe(1);
    expect(next.history[0].feedbackType).toBe('NOT_FOR_ME');
    expect(next.history[0].specificDislikeReason).toBeUndefined();
  });

  it('caps repeat counts and lets a love walk an oversized streak back', () => {
    let p = createEmptyFeedbackProfile();
    for (let i = 0; i < 30; i++) p = applyLookFeedback(p, oversizedLook, 'pass', 'fit-too-loose', { now: NOW });
    expect(p.repeatPassCount.oversized).toBe(FEEDBACK_LIMITS.maxRepeatCount);
    const loved = applyLookFeedback(p, oversizedLook, 'love', undefined, { now: NOW });
    expect(loved.repeatPassCount.oversized).toBe(FEEDBACK_LIMITS.maxRepeatCount - 1);
  });

  it('decays older signals as new, unrelated feedback arrives', () => {
    const slug = deriveLookAttributes(oversizedLook).styleSlug;
    const other = baseline.looks.find((l) => l.outfit.item.primaryStyleSlug !== slug) || baseline.looks[baseline.looks.length - 1];
    let p = applyLookFeedback(undefined, oversizedLook, 'love', undefined, { now: NOW });
    const first = p.learnedStyleAffinities[slug];
    p = applyLookFeedback(p, other, 'pass', 'too-casual', { now: NOW });
    expect(p.learnedStyleAffinities[slug]).toBeLessThan(first);
    expect(p.learnedStyleAffinities[slug]).toBeGreaterThan(0);
  });
});

describe('feedback-reducer: sanitization & copy', () => {
  it('sanitizes untrusted input: drops unsafe keys, clamps values, rejects junk', () => {
    const raw = JSON.parse(
      '{"learnedStyleAffinities":{"__proto__":1,"minimal":9,"bad key!":0.3,"street":"x"},"repeatPassCount":{"oversized":99.4,"tailored":-3},"learnedFormalityShift":-7,"history":[{"id":"a","targetId":"o","feedbackType":"HACK"},{"id":"b","targetId":"o","feedbackType":"LOVE"}]}'
    );
    const s = sanitizeFeedbackProfile(raw);
    expect(s.learnedStyleAffinities).toEqual({ minimal: 1 });
    expect(s.repeatPassCount).toEqual({ oversized: FEEDBACK_LIMITS.maxRepeatCount });
    expect(s.learnedFormalityShift).toBe(-1);
    expect(s.history.map((h) => h.id)).toEqual(['b']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(sanitizeFeedbackProfile('nope')).toEqual(createEmptyFeedbackProfile());
    expect(hasLearnedSignal(createEmptyFeedbackProfile())).toBe(false);
  });

  it('produces a one-line notice and a learned summary', () => {
    expect(describeFeedbackNotice(oversizedLook, 'pass', 'fit-too-loose')).toBe('Noted — fewer oversized fits.');
    expect(describeFeedbackNotice(oversizedLook, 'love')).toMatch(/^Noted — more looks like /);
    expect(summarizeFeedback(undefined).headline).toBe('');
    let p = createEmptyFeedbackProfile();
    for (let i = 0; i < 3; i++) p = applyLookFeedback(p, oversizedLook, 'pass', 'fit-too-loose', { now: NOW });
    const summary = summarizeFeedback(p);
    expect(summary.passes).toBe(3);
    expect(summary.learned).toContain('fewer oversized fits');
    expect(summary.headline).toContain('fewer oversized fits');
  });
});

describe('learned-feedback scoring', () => {
  it('is inactive (zero delta) for an empty profile', () => {
    const r = evaluateLearnedFeedback(oversizedLook.outfit.item, createEmptyFeedbackProfile(), BASE_PREFERENCES, 4);
    expect(r).toEqual({ active: false, scoreDelta: 0, reasons: [] });
  });

  it('stays within bounds even for extreme profiles', () => {
    const extreme = sanitizeFeedbackProfile({
      learnedStyleAffinities: { [oversizedLook.outfit.item.primaryStyleSlug]: -1 },
      learnedFitAffinities: { oversized: -1, boxy: -1, relaxed: -1, regular: -1 },
      learnedColorAffinities: Object.fromEntries(deriveLookAttributes(oversizedLook).colors.map((c) => [c, -1])),
      repeatPassCount: { oversized: 12, tailored: 12, brightColors: 12 },
      learnedFormalityShift: -1,
    });
    const r = evaluateLearnedFeedback(oversizedLook.outfit.item, extreme, {}, 1);
    expect(r.scoreDelta).toBeGreaterThanOrEqual(LEARNED_FEEDBACK_BOUNDS.min);
    expect(r.scoreDelta).toBeLessThan(0);
  });

  it('never lifts a style the user explicitly dislikes, however often it was loved', () => {
    let p = createEmptyFeedbackProfile();
    for (let i = 0; i < 10; i++) p = applyLookFeedback(p, oversizedLook, 'love', undefined, { now: NOW });
    const slug = oversizedLook.outfit.item.primaryStyleSlug;
    const outfit: Outfit = oversizedLook.outfit.item;
    const free = evaluateLearnedFeedback(outfit, p, { preferredStyleSlugs: [] }, outfit.formality);
    const stated = evaluateLearnedFeedback(outfit, p, { dislikedStyleSlugs: [slug], dislikedFits: ['oversized', 'boxy'] }, outfit.formality);
    expect(free.scoreDelta).toBeGreaterThan(0);
    expect(stated.scoreDelta).toBeLessThan(free.scoreDelta);
  });
});

describe('feedback loop end-to-end through the real engine', () => {
  it('no feedback keeps the engine output identical (scores and picks)', () => {
    const withEmpty = run(makeUser(createEmptyFeedbackProfile()));
    expect(ids(withEmpty)).toEqual(ids(baseline));
    expect(withEmpty.looks.map((l) => l.overallHarmonyScore)).toEqual(baseline.looks.map((l) => l.overallHarmonyScore));
    expect(withEmpty.looks.flatMap((l) => l.outfit.factors).some((f) => f.category === 'learned_feedback')).toBe(false);
  });

  it('3 "fit too loose" passes on oversized looks change the generated top 3 and drop oversized fits', () => {
    expect(volumeLookCount(baseline)).toBeGreaterThan(0);
    let profile = createEmptyFeedbackProfile();
    let current = baseline;
    for (let i = 0; i < 3; i++) {
      const target = current.looks.find(hasVolume) || oversizedLook;
      profile = applyLookFeedback(profile, target, 'pass', 'fit-too-loose', { now: NOW });
      current = run(makeUser(profile));
    }
    expect(profile.repeatPassCount.oversized).toBe(3);
    expect(ids(current)).not.toEqual(ids(baseline));
    expect(volumeLookCount(current)).toBeLessThan(volumeLookCount(baseline));
    expect(volumeLookCount(current)).toBe(0);
    expect(current.looks).toHaveLength(baseline.looks.length);
    // explainable: learned factor present on returned looks
    expect(current.looks[0].outfit.factors.some((f) => f.category === 'learned_feedback')).toBe(true);
  });

  it('3 unexplained passes on oversized looks also reach the repeat-pass threshold and shift the top 3', () => {
    let profile = createEmptyFeedbackProfile();
    let current = baseline;
    for (let i = 0; i < 3; i++) {
      const target = current.looks.find(hasVolume) || oversizedLook;
      profile = applyLookFeedback(profile, target, 'pass', undefined, { now: NOW });
      current = run(makeUser(profile));
    }
    expect(profile.repeatPassCount.oversized).toBe(3);
    expect(ids(current)).not.toEqual(ids(baseline));
    expect(volumeLookCount(current)).toBeLessThan(volumeLookCount(baseline));
  });

  it('love raises affinity and the loved look\u2019s score, without overriding a USER_CONFIRMED dislike', () => {
    const loved = baseline.looks[baseline.looks.length - 1];
    let profile = createEmptyFeedbackProfile();
    for (let i = 0; i < 3; i++) profile = applyLookFeedback(profile, loved, 'love', undefined, { now: NOW });
    expect(profile.learnedStyleAffinities[loved.outfit.item.primaryStyleSlug]).toBeGreaterThan(0.5);

    const after = run(makeUser(profile));
    const ranked = VaelStylingEngine.getRankedCandidateLooks({ user: makeUser(profile), context: dinnerContext() });
    const rankedBase = VaelStylingEngine.getRankedCandidateLooks({ user: makeUser(), context: dinnerContext() });
    const scoreOf = (list: typeof ranked) => list.find((c) => c.outfit.id === loved.outfit.item.id)?.totalScore ?? 0;
    expect(scoreOf(ranked)).toBeGreaterThan(scoreOf(rankedBase));
    expect(after.looks.length).toBeGreaterThan(0);

    // User explicitly confirms they dislike oversized/boxy fits: loving oversized looks repeatedly
    // must not bring them back (hard veto outranks LEARNED_FEEDBACK).
    let lovesOversized = createEmptyFeedbackProfile();
    for (let i = 0; i < 10; i++) lovesOversized = applyLookFeedback(lovesOversized, oversizedLook, 'love', undefined, { now: NOW });
    const confirmed = run(
      makeUser(lovesOversized, {
        dislikedFits: ['oversized', 'boxy'],
        preferredFits: ['regular', 'tailored'],
        fitProportions: { ...BASE_PREFERENCES.fitProportions, dislikedFits: ['oversized', 'boxy'] },
      })
    );
    expect(volumeLookCount(confirmed)).toBe(0);
  });
});
