/**
 * LEARNED_FEEDBACK soft scoring.
 *
 * Turns a FeedbackProfile (built by feedback-reducer.ts) into a small, bounded score adjustment
 * for one candidate outfit. Authority rules (evidence.ts):
 *  - Hard vetoes run before this and are never relaxed, so a "love" can never resurrect a
 *    garment/colour/style the user explicitly ruled out.
 *  - Learned positives never lift a style the user listed in dislikedStyleSlugs, nor a fit in
 *    dislikedFits (USER_CONFIRMED / USER_ENTERED outrank LEARNED_FEEDBACK).
 *  - Learned negatives against something the user explicitly prefers are softened (floor -0.5).
 *  - Total impact is clamped to [-0.12, +0.06]; positives are deliberately weaker than negatives.
 * Returns zero (and no factor) when the profile carries no signal, keeping the engine
 * byte-for-byte identical for users who never gave feedback.
 */
import { Outfit } from '../domain/fashion';
import { FeedbackProfile, PreferenceProfile } from '../domain/user';
import { deriveLookAttributes, hasLearnedSignal } from './feedback-reducer';

export const LEARNED_FEEDBACK_BOUNDS = { min: -0.12, max: 0.06 } as const;

export interface LearnedFeedbackEvaluation {
  active: boolean;
  scoreDelta: number;
  reasons: string[];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function repeatDampening(count: number | undefined): number {
  const n = count || 0;
  if (n < 3) return 0;
  return -(0.03 + 0.01 * Math.min(n - 3, 3)); // -0.03 at 3 passes, up to -0.06
}

export function evaluateLearnedFeedback(
  outfit: Outfit,
  feedback: FeedbackProfile | undefined,
  preferences?: Partial<PreferenceProfile>,
  targetFormality?: number
): LearnedFeedbackEvaluation {
  if (!feedback || !hasLearnedSignal(feedback)) {
    return { active: false, scoreDelta: 0, reasons: [] };
  }

  const attrs = deriveLookAttributes(outfit);
  const reasons: string[] = [];
  const dislikedStyles = preferences?.dislikedStyleSlugs || [];
  const preferredStyles = preferences?.preferredStyleSlugs || [];
  const dislikedFits = preferences?.dislikedFits || [];
  const preferredFits = preferences?.preferredFits || [];

  // 1. Style family
  let styleAff = feedback.learnedStyleAffinities?.[attrs.styleSlug] || 0;
  if (dislikedStyles.includes(attrs.styleSlug)) styleAff = Math.min(styleAff, 0);
  if (preferredStyles.includes(attrs.styleSlug)) styleAff = Math.max(styleAff, -0.5);
  const styleDelta = styleAff * 0.05;

  // 2. Fit
  const garments = outfit.items.map((i) => i.garment);
  const clothing = garments.filter((g) => g.category !== 'accessory' && g.category !== 'footwear');
  let fitSum = 0;
  for (const g of clothing) {
    let a = feedback.learnedFitAffinities?.[g.fit] || 0;
    if (dislikedFits.includes(g.fit)) a = Math.min(a, 0);
    if (preferredFits.includes(g.fit)) a = Math.max(a, -0.5);
    fitSum += a;
  }
  const fitDelta = clamp(fitSum * 0.03, -0.06, 0.04);

  // 3. Repeat-pass dampening (EVALUATION cases 5–7: oversized >= 3 dampens oversized fits)
  let repeatDelta = 0;
  const counts = feedback.repeatPassCount || {};
  if (attrs.hasVolumeFit) {
    const d = repeatDampening(counts.oversized);
    if (d < 0) reasons.push('Fewer oversized fits — learned from your recent passes.');
    repeatDelta += d;
  }
  if (attrs.hasCloseFit) repeatDelta += repeatDampening(counts.tailored);
  if (attrs.hasBrightColors) repeatDelta += repeatDampening(counts.brightColors);

  // 4. Colour
  let colorSum = 0;
  for (const c of attrs.colors) colorSum += feedback.learnedColorAffinities?.[c] || 0;
  const colorDelta = clamp(colorSum * 0.02, -0.05, 0.03);

  // 5. Silhouette
  let silSum = 0;
  for (const s of attrs.silhouettes) silSum += feedback.learnedSilhouetteAffinities?.[s] || 0;
  const silDelta = clamp(silSum * 0.01, -0.02, 0.02);

  // 6. Formality lean, relative to the occasion target (never overrides dress-code vetoes)
  const shift = feedback.learnedFormalityShift || 0;
  const target = typeof targetFormality === 'number' ? targetFormality : 3;
  const formalityDelta = clamp(shift * 0.02 * (attrs.formality - target), -0.04, 0.04);

  const raw = styleDelta + fitDelta + repeatDelta + colorDelta + silDelta + formalityDelta;
  const scoreDelta = Math.round(clamp(raw, LEARNED_FEEDBACK_BOUNDS.min, LEARNED_FEEDBACK_BOUNDS.max) * 1000) / 1000;

  if (scoreDelta >= 0.02) {
    reasons.unshift('Leans into looks you marked “More like this”.');
  }

  return { active: true, scoreDelta, reasons };
}
