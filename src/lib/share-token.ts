/**
 * VAEL share token — low-level binary format.
 *
 * This module is deliberately catalog-free so it can ship in client bundles
 * (ShareLookButton) without dragging the garment knowledge base along. The
 * catalog-validated decoder lives in `share-codec.ts`.
 *
 * PRIVACY: the payload carries ONLY look composition + context. No user id,
 * no visual/body/face profile, no style vector, no preferences.
 *
 * Layout (version 1), all integers big-endian:
 *
 *   byte 0      version                     (= 1)
 *   byte 1      bits 0-1 tier               (0 SAFE, 1 BEST_MATCH, 2 STRETCH)
 *               bits 2-4 temperature level  (0 cold .. 4 hot)
 *               bits 5-6 condition          (0 dry, 1 rain, 2 unspecified)
 *               bit  7   reserved           (must be 0)
 *   byte 2      bits 0-2 formality          (0 = occasion default, 1..5)
 *               bits 3-6 garment count      (1..MAX_GARMENTS)
 *               bit  7   reserved           (must be 0)
 *   bytes 3-6   FNV-1a 32 hash of occasion slug
 *   4 × n       FNV-1a 32 hash of each garment id (catalog order independent)
 *   last byte   checksum: low byte of FNV-1a 32 over all preceding bytes
 *
 * A six-garment look is 32 bytes → 43 base64url characters.
 */

import type {
  CompleteLook,
  FormalityLevel,
  RecommendationTier,
  TemperatureLevel,
  WeatherConditionType,
} from '@/core/domain';

export const SHARE_TOKEN_VERSION = 1;
export const MAX_GARMENTS = 12;

const HEADER_BYTES = 7; // version + 2 packed bytes + occasion hash
const CHECKSUM_BYTES = 1;

export const TIERS: readonly RecommendationTier[] = ['SAFE', 'BEST_MATCH', 'STRETCH'];
export const TEMPERATURE_LEVELS: readonly TemperatureLevel[] = ['cold', 'cool', 'mild', 'warm', 'hot'];
export const CONDITIONS: readonly WeatherConditionType[] = ['dry', 'rain', 'unspecified'];

/** What a share link is allowed to carry. Nothing else. */
export interface SharePayload {
  tier: RecommendationTier;
  garmentIds: string[];
  occasionSlug: string;
  temperatureLevel: TemperatureLevel;
  condition: WeatherConditionType;
  /** Target formality the look was generated for; omitted = occasion default. */
  formality?: FormalityLevel;
}

/** Context fields a share link carries (mirrors page.tsx selection state). */
export interface ShareContext {
  occasionSlug: string;
  temperatureLevel: TemperatureLevel;
  condition: WeatherConditionType;
  /** Explicit formality override, if any; omitted = occasion default. */
  formality?: FormalityLevel;
}

/** Build the share payload from an engine look + the page's context. */
export function payloadFromLook(look: CompleteLook, context: ShareContext): SharePayload {
  return {
    tier: look.tier,
    garmentIds: look.outfit.item.items.map((i) => i.garment.id),
    occasionSlug: context.occasionSlug,
    temperatureLevel: context.temperatureLevel,
    condition: context.condition,
    formality: context.formality,
  };
}

/** Relative share path for a look, e.g. `/look/AQ...`. */
export function sharePathForLook(look: CompleteLook, context: ShareContext): string {
  return `/look/${encodeShareToken(payloadFromLook(look, context))}`;
}

/** Parsed token before catalog lookup: ids are still hashes. */
export interface RawSharePayload {
  version: number;
  tier: RecommendationTier;
  temperatureLevel: TemperatureLevel;
  condition: WeatherConditionType;
  formality?: FormalityLevel;
  occasionHash: number;
  garmentHashes: number[];
}

/** FNV-1a 32-bit over UTF-16 code units (ids/slugs are ASCII). */
export function fnv1a32(input: string | Uint8Array): number {
  let h = 0x811c9dc5;
  if (typeof input === 'string') {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  } else {
    for (let i = 0; i < input.length; i++) {
      h ^= input[i];
      h = Math.imul(h, 0x01000193);
    }
  }
  return h >>> 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length % 4 === 1) return null;
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (token.length % 4)) % 4);
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    return null;
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function writeU32(buf: Uint8Array, offset: number, value: number) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function readU32(buf: Uint8Array, offset: number): number {
  return ((buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
}

/**
 * Encode a share payload into a compact URL-safe token.
 * Throws on payloads that could never decode (empty/oversized look, bad enums).
 */
export function encodeShareToken(payload: SharePayload): string {
  const tier = TIERS.indexOf(payload.tier);
  const temp = TEMPERATURE_LEVELS.indexOf(payload.temperatureLevel);
  const cond = CONDITIONS.indexOf(payload.condition);
  const formality = payload.formality ?? 0;
  const ids = payload.garmentIds;

  if (tier < 0) throw new Error(`share-token: unknown tier ${payload.tier}`);
  if (temp < 0) throw new Error(`share-token: unknown temperature ${payload.temperatureLevel}`);
  if (cond < 0) throw new Error(`share-token: unknown condition ${payload.condition}`);
  if (!Number.isInteger(formality) || formality < 0 || formality > 5) {
    throw new Error(`share-token: invalid formality ${payload.formality}`);
  }
  if (ids.length < 1 || ids.length > MAX_GARMENTS) {
    throw new Error(`share-token: garment count must be 1..${MAX_GARMENTS}`);
  }
  if (new Set(ids).size !== ids.length) throw new Error('share-token: duplicate garment ids');
  if (!payload.occasionSlug) throw new Error('share-token: missing occasion');

  const buf = new Uint8Array(HEADER_BYTES + ids.length * 4 + CHECKSUM_BYTES);
  buf[0] = SHARE_TOKEN_VERSION;
  buf[1] = tier | (temp << 2) | (cond << 5);
  buf[2] = formality | (ids.length << 3);
  writeU32(buf, 3, fnv1a32(payload.occasionSlug));
  ids.forEach((id, i) => writeU32(buf, HEADER_BYTES + i * 4, fnv1a32(id)));
  const body = buf.subarray(0, buf.length - CHECKSUM_BYTES);
  buf[buf.length - 1] = fnv1a32(body) & 0xff;

  return toBase64Url(buf);
}

/**
 * Structural parse with strict validation. Returns null for anything that is
 * not a byte-for-byte canonical v1 token. Does NOT check the catalog.
 */
export function parseShareToken(token: unknown): RawSharePayload | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > 128) return null;
  const buf = fromBase64Url(token);
  if (!buf || buf.length < HEADER_BYTES + 4 + CHECKSUM_BYTES) return null;
  // Reject non-canonical base64 (stray trailing bits would otherwise alias).
  if (toBase64Url(buf) !== token) return null;

  if (buf[0] !== SHARE_TOKEN_VERSION) return null;

  const b1 = buf[1];
  const b2 = buf[2];
  if (b1 & 0x80 || b2 & 0x80) return null;

  const tierIdx = b1 & 0x03;
  const tempIdx = (b1 >> 2) & 0x07;
  const condIdx = (b1 >> 5) & 0x03;
  const formality = b2 & 0x07;
  const count = (b2 >> 3) & 0x0f;

  if (tierIdx >= TIERS.length || tempIdx >= TEMPERATURE_LEVELS.length || condIdx >= CONDITIONS.length) return null;
  if (formality > 5) return null;
  if (count < 1 || count > MAX_GARMENTS) return null;
  if (buf.length !== HEADER_BYTES + count * 4 + CHECKSUM_BYTES) return null;

  const body = buf.subarray(0, buf.length - CHECKSUM_BYTES);
  if ((fnv1a32(body) & 0xff) !== buf[buf.length - 1]) return null;

  const garmentHashes: number[] = [];
  for (let i = 0; i < count; i++) garmentHashes.push(readU32(buf, HEADER_BYTES + i * 4));
  if (new Set(garmentHashes).size !== garmentHashes.length) return null;

  return {
    version: buf[0],
    tier: TIERS[tierIdx],
    temperatureLevel: TEMPERATURE_LEVELS[tempIdx],
    condition: CONDITIONS[condIdx],
    formality: formality === 0 ? undefined : (formality as FormalityLevel),
    occasionHash: readU32(buf, 3),
    garmentHashes,
  };
}
