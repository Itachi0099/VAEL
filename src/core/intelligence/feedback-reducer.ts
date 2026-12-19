/**
 * VAEL TASTE-LEARNING REDUCER
 *
 * Pure, deterministic reducer that folds a single look-level reaction ("More like this" /
 * "Not for me") into a user's FeedbackProfile. Signals produced here carry LEARNED_FEEDBACK
 * authority: they nudge soft scoring but never override USER_CONFIRMED / USER_ENTERED
 * preferences or hard vetoes (see learned-feedback.ts for how the engine consumes them).
 *
 * Guardrails so one click never dominates:
 *  - every update first decays existing affinities (older signals fade),
 *  - steps saturate as an affinity approaches ±1 (diminishing returns),
 *  - per-event deltas are capped, affinity maps and history are size-bounded,
 *  - repeat-pass counters are capped and are walked back by a "love".
 */
import { Outfit } from '../domain/fashion';
import { CompleteLook } from '../domain/recommendation';
import { Feedback } from '../domain/feedback';
import { FeedbackProfile } from '../domain/user';
import { FitType, FormalityLevel } from '../domain/types';

export type LookFeedbackAction = 'love' | 'pass';

export type LookFeedbackReason =
  | 'too-formal'
  | 'too-casual'
  | 'not-my-colors'
  | 'fit-too-loose'
  | 'fit-too-tight'
  | 'not-my-style';

export const LOOK_FEEDBACK_REASONS: { id: LookFeedbackReason; label: string }[] = [
  { id: 'too-formal', label: 'Too formal' },
  { id: 'too-casual', label: 'Too casual' },
  { id: 'not-my-colors', label: 'Not my colors' },
  { id: 'fit-too-loose', label: 'Fit too loose' },
  { id: 'fit-too-tight', label: 'Fit too tight' },
  { id: 'not-my-style', label: 'Not my style' },
];

const VALID_REASONS = new Set<string>(LOOK_FEEDBACK_REASONS.map((r) => r.id));

export function isLookFeedbackReason(value: unknown): value is LookFeedbackReason {
  return typeof value === 'string' && VALID_REASONS.has(value);
}

// --- Tunables -------------------------------------------------------------------------------

export const FEEDBACK_LIMITS = {
  /** Multiplier applied to every stored affinity before a new event is folded in. */
  decay: 0.96,
  /** Largest absolute change a single event may apply to one affinity. */
  maxStep: 0.35,
  /** Affinities smaller than this are pruned. */
  pruneBelow: 0.02,
  /** Max keys kept per affinity map (largest |value| kept). */
  maxKeysPerMap: 40,
  /** Max feedback events retained in history. */
  maxHistory: 50,
  /** Repeat-pass counters never exceed this. */
  maxRepeatCount: 12,
} as const;

const LOOSE_FITS: FitType[] = ['oversized', 'boxy', 'relaxed'];
const VOLUME_FITS: FitType[] = ['oversized', 'boxy'];
const CLOSE_FITS: FitType[] = ['skinny', 'slim', 'tailored'];

// --- Attribute derivation -------------------------------------------------------------------

export interface LookAttributes {
  outfitId: string;
  styleSlug: string;
  formality: FormalityLevel;
  /** Distinct fits across clothing pieces (tops, bottoms, outerwear, one-pieces). */
  fits: FitType[];
  hasVolumeFit: boolean; // oversized / boxy
  hasLooseFit: boolean; // oversized / boxy / relaxed
  hasCloseFit: boolean; // skinny / slim / tailored
  /** Distinct lowercase color names across clothing and footwear. */
  colors: string[];
  hasBrightColors: boolean;
  silhouettes: string[];
}

function resolveOutfit(look: CompleteLook | Outfit): Outfit {
  return 'outfit' in look && (look as CompleteLook).outfit?.item ? (look as CompleteLook).outfit.item : (look as Outfit);
}

const uniq = <T,>(xs: T[]): T[] => Array.from(new Set(xs));

export function deriveLookAttributes(look: CompleteLook | Outfit): LookAttributes {
  const outfit = resolveOutfit(look);
  const garments = (outfit.items || []).map((i) => i.garment).filter(Boolean);
  const clothing = garments.filter((g) => g.category !== 'accessory' && g.category !== 'footwear');
  const colored = garments.filter((g) => g.category !== 'accessory');

  const fits = uniq(clothing.map((g) => g.fit).filter(Boolean)).sort() as FitType[];
  const colors = uniq(colored.map((g) => (g.color?.name || '').toLowerCase().trim()).filter(Boolean)).sort();
  const silhouettes = uniq(clothing.map((g) => (g.silhouette || '').toLowerCase().trim()).filter(Boolean)).sort();

  return {
    outfitId: outfit.id,
    styleSlug: outfit.primaryStyleSlug,
    formality: outfit.formality,
    fits,
    hasVolumeFit: fits.some((f) => VOLUME_FITS.includes(f)),
    hasLooseFit: fits.some((f) => LOOSE_FITS.includes(f)),
    hasCloseFit: fits.some((f) => CLOSE_FITS.includes(f)),
    colors,
    hasBrightColors: colored.some((g) => g.color?.tone === 'vibrant'),
    silhouettes,
  };
}

// --- Profile helpers ------------------------------------------------------------------------

export function createEmptyFeedbackProfile(): FeedbackProfile {
  return {
    history: [],
    learnedStyleAffinities: {},
    learnedColorAffinities: {},
    learnedSilhouetteAffinities: {},
    learnedFitAffinities: {},
    repeatPassCount: {},
    learnedFormalityShift: 0,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Saturating step: same-direction moves shrink as |current| -> 1; reversals apply in full. */
function saturatingStep(current: number, delta: number): number {
  const d = clamp(delta, -FEEDBACK_LIMITS.maxStep, FEEDBACK_LIMITS.maxStep);
  const sameDirection = Math.sign(d) === Math.sign(current) && current !== 0;
  const effective = sameDirection ? d * (1 - Math.abs(current)) : d;
  return round3(clamp(current + effective, -1, 1));
}

function decayMap(map: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(map || {})) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const next = round3(v * FEEDBACK_LIMITS.decay);
    if (Math.abs(next) >= FEEDBACK_LIMITS.pruneBelow) out[k] = next;
  }
  return out;
}

function bumpAll(map: Record<string, number>, keys: string[], delta: number): void {
  if (delta === 0) return;
  for (const k of keys) {
    map[k] = saturatingStep(map[k] || 0, delta);
  }
}

function finalizeMap(map: Record<string, number>): Record<string, number> {
  const entries = Object.entries(map)
    .filter(([, v]) => Math.abs(v) >= FEEDBACK_LIMITS.pruneBelow)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, FEEDBACK_LIMITS.maxKeysPerMap);
  // Stable key order for deterministic serialization
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  return Object.fromEntries(entries);
}

function adjustCount(counts: FeedbackProfile['repeatPassCount'], key: string, by: number): void {
  const next = clamp((counts[key] || 0) + by, 0, FEEDBACK_LIMITS.maxRepeatCount);
  if (next === 0) {
    delete counts[key];
  } else {
    counts[key] = next;
  }
}

const REASON_TO_DOMAIN: Record<LookFeedbackReason, NonNullable<Feedback['specificDislikeReason']>> = {
  'too-formal': 'too_formal',
  'too-casual': 'too_casual',
  'not-my-colors': 'color_clash',
  'fit-too-loose': 'unflattering_silhouette',
  'fit-too-tight': 'unflattering_silhouette',
  'not-my-style': 'not_my_aesthetic',
};

export interface ApplyFeedbackOptions {
  /** ISO timestamp for the history entry (injectable for deterministic tests). */
  now?: string;
  userId?: string;
}

/**
 * Folds one look reaction into a FeedbackProfile. Never mutates its inputs.
 */
export function applyLookFeedback(
  feedbackProfile: FeedbackProfile | undefined | null,
  look: CompleteLook | Outfit,
  action: LookFeedbackAction,
  reason?: LookFeedbackReason,
  options: ApplyFeedbackOptions = {}
): FeedbackProfile {
  const base = sanitizeFeedbackProfile(feedbackProfile);
  const attrs = deriveLookAttributes(look);
  const scopedReason = action === 'pass' && isLookFeedbackReason(reason) ? reason : undefined;

  const style = decayMap(base.learnedStyleAffinities);
  const color = decayMap(base.learnedColorAffinities);
  const silhouette = decayMap(base.learnedSilhouetteAffinities);
  const fit = decayMap(base.learnedFitAffinities);
  const counts: FeedbackProfile['repeatPassCount'] = { ...base.repeatPassCount };
  let formalityShift = round3((base.learnedFormalityShift || 0) * FEEDBACK_LIMITS.decay);

  const styleKeys = attrs.styleSlug ? [attrs.styleSlug] : [];

  if (action === 'love') {
    bumpAll(style, styleKeys, 0.3);
    bumpAll(fit, attrs.fits, 0.15);
    bumpAll(color, attrs.colors, 0.1);
    bumpAll(silhouette, attrs.silhouettes, 0.1);
    // A love walks back matching repeat-pass streaks (taste can change).
    if (attrs.hasVolumeFit) adjustCount(counts, 'oversized', -1);
    if (attrs.hasCloseFit) adjustCount(counts, 'tailored', -1);
    if (attrs.hasBrightColors) adjustCount(counts, 'brightColors', -1);
  } else if (!scopedReason) {
    // Unexplained pass: spread a mild penalty over everything in the look.
    bumpAll(style, styleKeys, -0.15);
    bumpAll(fit, attrs.fits, -0.08);
    bumpAll(color, attrs.colors, -0.05);
    bumpAll(silhouette, attrs.silhouettes, -0.05);
    if (attrs.hasVolumeFit) adjustCount(counts, 'oversized', 1);
    if (attrs.hasCloseFit) adjustCount(counts, 'tailored', 1);
    if (attrs.hasBrightColors) adjustCount(counts, 'brightColors', 1);
  } else {
    // Explained pass: blame only the named attribute.
    switch (scopedReason) {
      case 'fit-too-loose': {
        const loose = attrs.fits.filter((f) => LOOSE_FITS.includes(f));
        bumpAll(fit, loose.length > 0 ? loose : attrs.fits, -0.3);
        adjustCount(counts, 'oversized', 1);
        break;
      }
      case 'fit-too-tight': {
        const close = attrs.fits.filter((f) => CLOSE_FITS.includes(f));
        bumpAll(fit, close.length > 0 ? close : attrs.fits, -0.3);
        adjustCount(counts, 'tailored', 1);
        break;
      }
      case 'not-my-colors':
        bumpAll(color, attrs.colors, -0.25);
        if (attrs.hasBrightColors) adjustCount(counts, 'brightColors', 1);
        break;
      case 'not-my-style':
        bumpAll(style, styleKeys, -0.4);
        break;
      case 'too-formal':
        formalityShift = saturatingStep(formalityShift, -0.25);
        adjustCount(counts, 'tooFormal', 1);
        break;
      case 'too-casual':
        formalityShift = saturatingStep(formalityShift, 0.25);
        adjustCount(counts, 'tooCasual', 1);
        break;
    }
  }

  const entry: Feedback = {
    id: `fb_${attrs.outfitId}_${base.history.length + 1}`,
    userId: options.userId || 'usr_local',
    targetType: 'outfit',
    targetId: attrs.outfitId,
    feedbackType: action === 'love' ? 'LOVE' : 'NOT_FOR_ME',
    specificDislikeReason: scopedReason ? REASON_TO_DOMAIN[scopedReason] : undefined,
    createdAt: options.now || new Date().toISOString(),
  };
  if (!entry.specificDislikeReason) delete entry.specificDislikeReason;

  return {
    history: [...base.history, entry].slice(-FEEDBACK_LIMITS.maxHistory),
    learnedStyleAffinities: finalizeMap(style),
    learnedColorAffinities: finalizeMap(color),
    learnedSilhouetteAffinities: finalizeMap(silhouette),
    learnedFitAffinities: finalizeMap(fit),
    repeatPassCount: counts,
    learnedFormalityShift: Math.abs(formalityShift) >= FEEDBACK_LIMITS.pruneBelow ? formalityShift : 0,
  };
}

// --- Sanitization (untrusted client input) --------------------------------------------------

const SAFE_KEY = /^[a-z0-9][a-z0-9 _\-/&']{0,47}$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function sanitizeNumberMap(raw: unknown, lo: number, hi: number, integer = false): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k) || !SAFE_KEY.test(k)) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const c = clamp(integer ? Math.round(v) : v, lo, hi);
    if (c !== 0) out[k] = integer ? c : round3(c);
  }
  return integer ? out : finalizeMap(out);
}

function sanitizeHistory(raw: unknown): Feedback[] {
  if (!Array.isArray(raw)) return [];
  const out: Feedback[] = [];
  for (const item of raw.slice(-FEEDBACK_LIMITS.maxHistory)) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    if (typeof f.id !== 'string' || typeof f.targetId !== 'string' || typeof f.feedbackType !== 'string') continue;
    if (!['LIKE', 'DISLIKE', 'LOVE', 'NOT_FOR_ME'].includes(f.feedbackType)) continue;
    out.push({
      id: f.id.slice(0, 120),
      userId: typeof f.userId === 'string' ? f.userId.slice(0, 80) : 'usr_local',
      targetType: (typeof f.targetType === 'string' ? f.targetType : 'outfit') as Feedback['targetType'],
      targetId: f.targetId.slice(0, 120),
      feedbackType: f.feedbackType as Feedback['feedbackType'],
      ...(typeof f.specificDislikeReason === 'string'
        ? { specificDislikeReason: f.specificDislikeReason as Feedback['specificDislikeReason'] }
        : {}),
      createdAt: typeof f.createdAt === 'string' ? f.createdAt.slice(0, 40) : '',
    });
  }
  return out;
}

/**
 * Normalizes an untrusted FeedbackProfile (e.g. from localStorage / request body):
 * drops unknown or unsafe keys, clamps values, bounds sizes. Always returns a valid profile.
 */
export function sanitizeFeedbackProfile(raw: unknown): FeedbackProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createEmptyFeedbackProfile();
  const r = raw as Record<string, unknown>;
  const shift = typeof r.learnedFormalityShift === 'number' && Number.isFinite(r.learnedFormalityShift)
    ? round3(clamp(r.learnedFormalityShift, -1, 1))
    : 0;
  return {
    history: sanitizeHistory(r.history),
    learnedStyleAffinities: sanitizeNumberMap(r.learnedStyleAffinities, -1, 1),
    learnedColorAffinities: sanitizeNumberMap(r.learnedColorAffinities, -1, 1),
    learnedSilhouetteAffinities: sanitizeNumberMap(r.learnedSilhouetteAffinities, -1, 1),
    learnedFitAffinities: sanitizeNumberMap(r.learnedFitAffinities, -1, 1),
    repeatPassCount: sanitizeNumberMap(r.repeatPassCount, 0, FEEDBACK_LIMITS.maxRepeatCount, true),
    learnedFormalityShift: shift,
  };
}

/** True when the profile carries any learned signal the engine should act on. */
export function hasLearnedSignal(profile: FeedbackProfile | undefined | null): boolean {
  if (!profile) return false;
  const anyIn = (m?: Record<string, number | undefined>) =>
    !!m && Object.values(m).some((v) => typeof v === 'number' && v !== 0);
  return (
    anyIn(profile.learnedStyleAffinities) ||
    anyIn(profile.learnedColorAffinities) ||
    anyIn(profile.learnedSilhouetteAffinities) ||
    anyIn(profile.learnedFitAffinities) ||
    anyIn(profile.repeatPassCount) ||
    (typeof profile.learnedFormalityShift === 'number' && profile.learnedFormalityShift !== 0)
  );
}

// --- Human-readable copy --------------------------------------------------------------------

const humanize = (slug: string) => slug.replace(/[-_]/g, ' ');

/** One-line acknowledgement shown right after a reaction, e.g. "Noted — fewer oversized fits." */
export function describeFeedbackNotice(
  look: CompleteLook | Outfit,
  action: LookFeedbackAction,
  reason?: LookFeedbackReason
): string {
  const attrs = deriveLookAttributes(look);
  if (action === 'love') {
    return `Noted — more looks like ${attrs.styleSlug ? humanize(attrs.styleSlug) : 'this'}.`;
  }
  switch (reason) {
    case 'fit-too-loose':
      return attrs.hasVolumeFit ? 'Noted — fewer oversized fits.' : 'Noted — fewer loose fits.';
    case 'fit-too-tight':
      return 'Noted — fewer close-cut fits.';
    case 'not-my-colors':
      return attrs.colors.length > 0
        ? `Noted — less ${attrs.colors.slice(0, 2).join(' and ')}.`
        : 'Noted — different colors next time.';
    case 'not-my-style':
      return `Noted — less ${humanize(attrs.styleSlug)}.`;
    case 'too-formal':
      return 'Noted — dialing formality down.';
    case 'too-casual':
      return 'Noted — dialing formality up.';
    default:
      return 'Noted — showing you something different.';
  }
}

export interface FeedbackSummary {
  totalSignals: number;
  loves: number;
  passes: number;
  /** Short phrases, strongest first, e.g. ["fewer oversized fits", "more minimal"]. */
  learned: string[];
  /** Single line for the UI; empty string when nothing learned yet. */
  headline: string;
}

export function summarizeFeedback(profile: FeedbackProfile | undefined | null): FeedbackSummary {
  const p = sanitizeFeedbackProfile(profile);
  const loves = p.history.filter((h) => h.feedbackType === 'LOVE' || h.feedbackType === 'LIKE').length;
  const passes = p.history.length - loves;

  const phrases: { text: string; weight: number }[] = [];
  const oversized = p.repeatPassCount.oversized || 0;
  if (oversized >= 2) phrases.push({ text: 'fewer oversized fits', weight: oversized / 3 });
  const tailored = p.repeatPassCount.tailored || 0;
  if (tailored >= 2) phrases.push({ text: 'fewer close-cut fits', weight: tailored / 3 });
  const bright = p.repeatPassCount.brightColors || 0;
  if (bright >= 2) phrases.push({ text: 'fewer bright colors', weight: bright / 3 });

  const shift = p.learnedFormalityShift || 0;
  if (shift <= -0.2) phrases.push({ text: 'more relaxed formality', weight: Math.abs(shift) });
  if (shift >= 0.2) phrases.push({ text: 'more polished formality', weight: shift });

  for (const [slug, v] of Object.entries(p.learnedStyleAffinities)) {
    if (v >= 0.25) phrases.push({ text: `more ${humanize(slug)}`, weight: v });
    if (v <= -0.25) phrases.push({ text: `less ${humanize(slug)}`, weight: Math.abs(v) });
  }
  for (const [fit, v] of Object.entries(p.learnedFitAffinities)) {
    if (v <= -0.3 && !(fit === 'oversized' && oversized >= 2)) phrases.push({ text: `fewer ${fit} fits`, weight: Math.abs(v) * 0.9 });
  }
  for (const [c, v] of Object.entries(p.learnedColorAffinities)) {
    if (v <= -0.3) phrases.push({ text: `less ${c}`, weight: Math.abs(v) * 0.8 });
  }

  phrases.sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));
  const learned = uniq(phrases.map((x) => x.text)).slice(0, 3);
  const totalSignals = p.history.length;

  let headline = '';
  if (learned.length > 0) {
    headline = learned.join(' · ');
  } else if (totalSignals > 0) {
    headline = `${totalSignals} reaction${totalSignals === 1 ? '' : 's'} noted — still learning.`;
  }

  return { totalSignals, loves, passes, learned, headline };
}
