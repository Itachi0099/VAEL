import { describe, it, expect } from 'vitest';
import {
  decodeLook,
  decodeSharePayload,
  encodeLook,
  encodeShareToken,
  parseShareToken,
  MAX_GARMENTS,
  SHARE_TOKEN_VERSION,
  type SharePayload,
} from '../src/lib/share-codec';
import { fnv1a32, TIERS, TEMPERATURE_LEVELS, CONDITIONS } from '../src/lib/share-token';
import { GARMENTS } from '../src/core/knowledge/garments.data';
import { OCCASIONS } from '../src/core/knowledge/occasions.data';
import { recommendationService } from '../src/core/services';
import { defaultStore } from '../src/core/persistence';
import { knowledgeBase } from '../src/core/knowledge';
import type { Context } from '../src/core/domain';

const base: SharePayload = {
  tier: 'BEST_MATCH',
  garmentIds: ['gar_box_tee_white', 'gar_box_tee_black'],
  occasionSlug: 'dinner',
  temperatureLevel: 'mild',
  condition: 'dry',
  formality: 4,
};

function sixGarmentPayload(): SharePayload {
  const pick = (cat: string, n = 1) => GARMENTS.filter((g) => g.category === cat).slice(0, n).map((g) => g.id);
  return {
    ...base,
    garmentIds: [...pick('top'), ...pick('bottom'), ...pick('outerwear'), ...pick('footwear'), ...pick('accessory', 2)],
  };
}

/** Flip one bit in the decoded bytes and re-encode, keeping base64url valid. */
function flipBit(token: string, byteIndex: number, bit: number): string {
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  bytes[byteIndex] ^= 1 << bit;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('share codec — round trips', () => {
  it('round-trips a basic payload', () => {
    const token = encodeShareToken(base);
    expect(decodeSharePayload(token)).toEqual(base);
  });

  it('round-trips every tier × temperature × condition × formality', () => {
    for (const tier of TIERS)
      for (const temperatureLevel of TEMPERATURE_LEVELS)
        for (const condition of CONDITIONS)
          for (const formality of [undefined, 1, 2, 3, 4, 5] as const) {
            const p: SharePayload = { ...base, tier, temperatureLevel, condition, formality };
            expect(decodeSharePayload(encodeShareToken(p))).toEqual(p);
          }
  });

  it('round-trips every occasion in the registry', () => {
    for (const o of OCCASIONS) {
      const d = decodeLook(encodeShareToken({ ...base, occasionSlug: o.slug }));
      expect(d?.occasion.slug).toBe(o.slug);
    }
  });

  it('resolves legacy occasion aliases to canonical occasions', () => {
    expect(decodeLook(encodeShareToken({ ...base, occasionSlug: 'wedding' }))?.occasion.slug).toBe('wedding-guest');
    expect(decodeLook(encodeShareToken({ ...base, occasionSlug: 'college' }))?.occasion.slug).toBe('university-college');
  });

  it('falls back to occasion default formality when none is encoded', () => {
    const d = decodeLook(encodeShareToken({ ...base, formality: undefined }));
    const dinner = OCCASIONS.find((o) => o.slug === 'dinner')!;
    expect(d?.formality).toBe(dinner.defaultFormality);
    expect(d?.formalityIsDefault).toBe(true);
  });

  it('preserves garment order', () => {
    const p = sixGarmentPayload();
    const reversed = { ...p, garmentIds: [...p.garmentIds].reverse() };
    expect(decodeSharePayload(encodeShareToken(reversed))?.garmentIds).toEqual(reversed.garmentIds);
  });
});

describe('share codec — catalog coverage', () => {
  it('every garment id in the catalog hashes uniquely', () => {
    const hashes = new Map<number, string>();
    for (const g of GARMENTS) {
      const h = fnv1a32(g.id);
      expect(hashes.has(h) && hashes.get(h) !== g.id, `collision ${hashes.get(h)} / ${g.id}`).toBe(false);
      hashes.set(h, g.id);
    }
    expect(GARMENTS.length).toBeGreaterThan(150);
  });

  it('every garment id in the catalog round-trips', () => {
    for (const g of GARMENTS) {
      const d = decodeLook(encodeShareToken({ ...base, garmentIds: [g.id] }));
      expect(d?.garments.map((x) => x.id)).toEqual([g.id]);
    }
  });

  it('round-trips the full catalog in max-size batches', () => {
    for (let i = 0; i < GARMENTS.length; i += MAX_GARMENTS) {
      const ids = GARMENTS.slice(i, i + MAX_GARMENTS).map((g) => g.id);
      expect(decodeSharePayload(encodeShareToken({ ...base, garmentIds: ids }))?.garmentIds).toEqual(ids);
    }
  });
});

describe('share codec — size', () => {
  it('a six-garment look encodes to ≤ 44 URL-safe characters', () => {
    const token = encodeShareToken(sixGarmentPayload());
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeLessThanOrEqual(44);
  });

  it('even a max-size look stays well under 100 characters', () => {
    const ids = GARMENTS.slice(0, MAX_GARMENTS).map((g) => g.id);
    expect(encodeShareToken({ ...base, garmentIds: ids }).length).toBeLessThan(100);
  });
});

describe('share codec — strict validation', () => {
  const token = encodeShareToken(sixGarmentPayload());

  it.each([
    ['empty', ''],
    ['non-string', 42 as unknown as string],
    ['illegal chars', token.slice(0, -1) + '!'],
    ['padding chars', token + '='],
    ['truncated', token.slice(0, -2)],
    ['extended', token + 'AA'],
    ['oversized', 'A'.repeat(200)],
    ['garbage', 'hello-world'],
  ])('rejects %s', (_label, bad) => {
    expect(decodeLook(bad)).toBeNull();
  });

  it('rejects any single-bit flip anywhere in the token', () => {
    const len = Math.floor((token.length * 3) / 4);
    for (let byte = 0; byte < len; byte++) {
      for (let bit = 0; bit < 8; bit++) {
        expect(decodeLook(flipBit(token, byte, bit)), `byte ${byte} bit ${bit}`).toBeNull();
      }
    }
  });

  it('rejects an unknown version even with a valid checksum', () => {
    // Forge a v2 token by rewriting byte 0 and recomputing the checksum.
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
    bytes[0] = SHARE_TOKEN_VERSION + 1;
    bytes[bytes.length - 1] = fnv1a32(bytes.subarray(0, bytes.length - 1)) & 0xff;
    const forged = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(parseShareToken(forged)).toBeNull();
  });

  it('rejects well-formed tokens with unknown garment ids or occasions', () => {
    expect(decodeLook(encodeShareToken({ ...base, garmentIds: ['gar_does_not_exist'] }))).toBeNull();
    expect(decodeLook(encodeShareToken({ ...base, occasionSlug: 'moon-landing' }))).toBeNull();
    // Structurally valid, so the low-level parser accepts them:
    expect(parseShareToken(encodeShareToken({ ...base, garmentIds: ['gar_does_not_exist'] }))).not.toBeNull();
  });

  it('encoder refuses payloads that could never decode', () => {
    expect(() => encodeShareToken({ ...base, garmentIds: [] })).toThrow();
    expect(() => encodeShareToken({ ...base, garmentIds: ['a', 'a'] })).toThrow();
    expect(() => encodeShareToken({ ...base, garmentIds: GARMENTS.slice(0, MAX_GARMENTS + 1).map((g) => g.id) })).toThrow();
    expect(() => encodeShareToken({ ...base, tier: 'NOPE' as never })).toThrow();
    expect(() => encodeShareToken({ ...base, formality: 9 as never })).toThrow();
  });
});

describe('share codec — real engine looks + privacy', () => {
  it('round-trips looks produced by the recommendation engine and carries no profile data', async () => {
    const user = (await defaultStore.getUser('usr_vael_curator'))!;
    expect(user).toBeTruthy();
    const occasion = knowledgeBase.getOccasionBySlug('office')!;
    const context: Context = {
      occasion,
      weather: 'cool',
      temperatureLevel: 'cool',
      condition: 'rain',
      temperatureCelsius: 12,
      targetFormality: occasion.defaultFormality,
      isWeatherConfirmed: true,
    };
    const top = recommendationService.generateTopThreeLooks({ user, context });
    expect(top.looks.length).toBeGreaterThan(0);

    for (const look of top.looks) {
      const token = encodeLook(look, { occasionSlug: 'office', temperatureLevel: 'cool', condition: 'rain' });
      const d = decodeLook(token)!;
      expect(d).not.toBeNull();
      expect(d.tier).toBe(look.tier);
      expect(d.garments.map((g) => g.id)).toEqual(look.outfit.item.items.map((i) => i.garment.id));

      // Privacy: the decoded payload must contain only the whitelisted keys,
      // and the raw bytes are far too small to hold a profile.
      const payload = decodeSharePayload(token)!;
      expect(Object.keys(payload).sort()).toEqual(
        ['condition', 'formality', 'garmentIds', 'occasionSlug', 'temperatureLevel', 'tier'].sort(),
      );
      const json = JSON.stringify(payload);
      for (const secret of [user.id, user.name, user.handle]) expect(json).not.toContain(secret);
      expect(token.length).toBeLessThan(100);
    }
  });
});
