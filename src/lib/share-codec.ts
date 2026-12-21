/**
 * VAEL share codec — catalog-validated encode/decode of shared looks.
 *
 * Tokens hold only: version, tier, garment ids (as stable hashes), occasion
 * slug (hash), temperature level, condition and formality. See
 * `share-token.ts` for the byte layout. Decoding rehydrates garments and the
 * occasion from the knowledge registry and returns null on anything unknown.
 *
 * Server-side only in practice (imports the full garment catalog). Client code
 * should import `encodeShareToken` from `share-token.ts` directly.
 */

import type {
  CompleteLook,
  FormalityLevel,
  Garment,
  Occasion,
  RecommendationTier,
  TemperatureLevel,
  WeatherConditionType,
} from '@/core/domain';
import { knowledgeBase } from '@/core/knowledge';
import {
  encodeShareToken,
  fnv1a32,
  parseShareToken,
  payloadFromLook,
  type ShareContext,
  type SharePayload,
} from './share-token';

export {
  encodeShareToken,
  parseShareToken,
  payloadFromLook,
  sharePathForLook,
  SHARE_TOKEN_VERSION,
  MAX_GARMENTS,
} from './share-token';
export type { SharePayload, RawSharePayload, ShareContext } from './share-token';

export interface DecodedSharedLook {
  version: number;
  tier: RecommendationTier;
  garments: Garment[];
  occasion: Occasion;
  temperatureLevel: TemperatureLevel;
  condition: WeatherConditionType;
  /** Explicit formality if the token carried one, else the occasion default. */
  formality: FormalityLevel;
  formalityIsDefault: boolean;
}

/** Legacy occasion aliases the UI may still hold (see FashionKnowledgeBase). */
const OCCASION_ALIASES = ['interview', 'casual-day', 'wedding', 'college'];

let garmentIndex: Map<number, Garment> | null = null;
let occasionIndex: Map<number, Occasion> | null = null;

function getGarmentIndex(): Map<number, Garment> {
  if (!garmentIndex) {
    const idx = new Map<number, Garment>();
    for (const g of knowledgeBase.getAllGarments()) {
      const h = fnv1a32(g.id);
      const clash = idx.get(h);
      if (clash && clash.id !== g.id) {
        // Guarded by tests; fail loudly rather than mis-resolve a garment.
        throw new Error(`share-codec: garment id hash collision ${clash.id} / ${g.id}`);
      }
      idx.set(h, g);
    }
    garmentIndex = idx;
  }
  return garmentIndex;
}

function getOccasionIndex(): Map<number, Occasion> {
  if (!occasionIndex) {
    const idx = new Map<number, Occasion>();
    for (const o of knowledgeBase.getAllOccasions()) idx.set(fnv1a32(o.slug), o);
    for (const alias of OCCASION_ALIASES) {
      const o = knowledgeBase.getOccasionBySlug(alias);
      const h = fnv1a32(alias);
      if (o && !idx.has(h)) idx.set(h, o);
    }
    occasionIndex = idx;
  }
  return occasionIndex;
}

export function encodeLook(look: CompleteLook, context: ShareContext): string {
  return encodeShareToken(payloadFromLook(look, context));
}

/**
 * Decode and rehydrate a token. Returns null for malformed, tampered,
 * wrong-version, or catalog-unknown tokens.
 */
export function decodeLook(token: unknown): DecodedSharedLook | null {
  const raw = parseShareToken(token);
  if (!raw) return null;

  const occasion = getOccasionIndex().get(raw.occasionHash);
  if (!occasion) return null;

  const gIdx = getGarmentIndex();
  const garments: Garment[] = [];
  for (const h of raw.garmentHashes) {
    const g = gIdx.get(h);
    if (!g) return null;
    garments.push(g);
  }

  return {
    version: raw.version,
    tier: raw.tier,
    garments,
    occasion,
    temperatureLevel: raw.temperatureLevel,
    condition: raw.condition,
    formality: raw.formality ?? occasion.defaultFormality,
    formalityIsDefault: raw.formality === undefined,
  };
}

/** Decode back to a plain payload (ids instead of objects). */
export function decodeSharePayload(token: unknown): SharePayload | null {
  const d = decodeLook(token);
  if (!d) return null;
  return {
    tier: d.tier,
    garmentIds: d.garments.map((g) => g.id),
    occasionSlug: d.occasion.slug,
    temperatureLevel: d.temperatureLevel,
    condition: d.condition,
    formality: d.formalityIsDefault ? undefined : d.formality,
  };
}
