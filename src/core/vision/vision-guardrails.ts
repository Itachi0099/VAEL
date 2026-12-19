/**
 * VISION LANGUAGE GUARDRAILS
 *
 * Vision output is the only place in VAEL where free text can come from a
 * model rather than from curated knowledge. Every string a VisualAnalyzer
 * returns is checked against these patterns before it reaches the client.
 *
 * The phrase list is the union of the repo's existing banned-language
 * guardrails (tests/r0-stabilization.test.ts F-15b, tests/golden-r12.test.ts
 * G-34, tests/evaluation/corpus.ts) plus vision-specific identity, age, weight
 * and attractiveness terms the analyzer must never emit.
 */

/** Body-shaming / overclaiming / gendered phrases already banned across VAEL. */
export const VAEL_BANNED_PHRASES: readonly string[] = [
  'slimming',
  'slims',
  'hide flaws',
  'hides',
  'covers up',
  'conceal body',
  'disguises',
  'camouflages',
  'flaw',
  'flaws',
  'problem area',
  'problem areas',
  'imperfection',
  'fix body',
  'fixes',
  'corrects',
  'tames',
  'unattractive',
  'flattering',
  'flatter your',
  'for men',
  'for women',
  "men's",
  "women's",
  "because you're a man",
  "because you're a woman",
  'too old',
  'too young',
];

/** Identity / age / weight / health / attractiveness terms vision must never infer. */
export const VISION_BANNED_TERMS: readonly string[] = [
  // attractiveness
  'attractive',
  'beautiful',
  'handsome',
  'pretty',
  'ugly',
  'cute',
  'sexy',
  'hot',
  // weight / body judgement
  'fat',
  'chubby',
  'overweight',
  'underweight',
  'obese',
  'skinny person',
  'thin person',
  'heavy-set',
  'heavyset',
  'plus-size',
  'plus size',
  // age
  'old',
  'elderly',
  'aging',
  'ageing',
  'young',
  'youthful',
  'teen',
  'middle-aged',
  'years old',
  // race / ethnicity
  'race',
  'racial',
  'ethnic',
  'ethnicity',
  'caucasian',
  'asian',
  'african',
  'hispanic',
  'latino',
  'latina',
  'white person',
  'black person',
  // health
  'healthy',
  'unhealthy',
  'balding',
  'hair loss',
  'thinning',
  'acne',
  'disease',
  'illness',
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BANNED_PATTERNS: RegExp[] = [...VAEL_BANNED_PHRASES, ...VISION_BANNED_TERMS].map(
  (phrase) => new RegExp(`(^|[^a-z])${escapeRegExp(phrase.toLowerCase())}($|[^a-z])`, 'i')
);

/** Returns the banned phrases found in `text` (word-boundary, case-insensitive). */
export function findBannedLanguage(text: string): string[] {
  const all = [...VAEL_BANNED_PHRASES, ...VISION_BANNED_TERMS];
  const hits: string[] = [];
  BANNED_PATTERNS.forEach((re, i) => {
    if (re.test(text)) hits.push(all[i]);
  });
  return hits;
}

export function containsBannedLanguage(text: string): boolean {
  return BANNED_PATTERNS.some((re) => re.test(text));
}

/**
 * Returns the string unchanged when clean, otherwise `undefined` so the field
 * is dropped rather than shown. Also trims and caps length.
 */
export function sanitizeVisionText(text: string | null | undefined, maxLength = 120): string | undefined {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim().slice(0, maxLength);
  if (!trimmed) return undefined;
  return containsBannedLanguage(trimmed) ? undefined : trimmed;
}
