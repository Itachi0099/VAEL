/**
 * Vision -> Profile bridge.
 *
 * Pure, dependency-free (no AI SDK import) so it is safe to use in client
 * components. Everything produced here carries VISION evidence authority, which
 * ranks below USER_CONFIRMED / USER_ENTERED / LEARNED_FEEDBACK (see
 * src/core/domain/evidence.ts). Vision NEVER overwrites user-entered values.
 */
import type { EvidenceSignal } from '../domain/evidence';
import { resolveEvidenceSignal } from '../domain/evidence';
import type { VisualProfile, FaceProfile, HairProfile, BodyProfile } from '../domain/visual';
import type { User } from '../domain/user';
import type { VisualAnalysisResult, VisionFieldKey } from './visual-analyzer.interface';

export const VISION_EVIDENCE_SOURCE = 'camera_analysis';

export interface VisionProfilePatch {
  /** Always 'VISION'. Present so consumers can assert authority without importing evidence.ts. */
  authority: 'VISION';
  provider: string;
  isMock: boolean;
  observedAt: string;
  confidenceScore: number;
  /** Visual profile fields as observed; `id`/`userId` are assigned when applied to a user. */
  visualProfile: Omit<VisualProfile, 'id' | 'userId'> & { source: 'visual_analysis' };
  /** Evidence signals for the fields StyleProfile tracks authority on. */
  evidenceSignals: {
    faceShape: EvidenceSignal<string>;
    hairTexture: EvidenceSignal<string>;
  };
  fieldConfidence: Partial<Record<VisionFieldKey, number>>;
  /** Fields that were not visible; consumers should not apply them. */
  unobservedFields: VisionFieldKey[];
}

export function visionResultToProfilePatch(result: VisualAnalysisResult): VisionProfilePatch {
  const observedAt = result.metadata.processedAt || new Date().toISOString();
  const fc = result.fieldConfidence ?? {};
  const signal = (value: string, key: VisionFieldKey): EvidenceSignal<string> => ({
    value,
    authority: 'VISION',
    confidence: fc[key] ?? result.confidenceScore,
    source: VISION_EVIDENCE_SOURCE,
    updatedAt: observedAt,
    notes: `Observed by ${result.metadata.provider}${result.metadata.isMock ? ' (simulated)' : ''}`,
  });

  return {
    authority: 'VISION',
    provider: result.metadata.provider,
    isMock: result.metadata.isMock,
    observedAt,
    confidenceScore: result.confidenceScore,
    visualProfile: {
      face: result.face,
      hair: result.hair,
      body: result.body,
      source: 'visual_analysis',
      confidenceScore: result.confidenceScore,
      lastObservedAt: observedAt,
    },
    evidenceSignals: {
      faceShape: signal(result.face.shape, 'face.shape'),
      hairTexture: signal(result.hair.texture, 'hair.texture'),
    },
    fieldConfidence: { ...fc },
    unobservedFields: [...(result.unobservedFields ?? [])],
  };
}

/** Fills only keys that are undefined on `base`. */
function fillMissing<T extends object>(base: T, incoming: Partial<T>): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(incoming)) {
    if (out[k] === undefined && v !== undefined) out[k] = v;
  }
  return out as T;
}

/**
 * Applies a vision patch to a user while respecting evidence authority:
 * - evidenceSignals are merged with resolveEvidenceSignal (VISION never beats USER_*).
 * - If the existing visual profile came from vision (or there is none), it is replaced.
 * - If it was user-entered ('user_input' / 'hybrid'), user values are kept and
 *   vision only fills fields that are currently empty. The source is left as-is,
 *   since every core value is still the user's.
 * - Unobserved fields (e.g. body not in frame) are never written over existing data.
 */
export function applyVisionPatchToUser(user: User, patch: VisionProfilePatch, now = new Date().toISOString()): User {
  const existing = user.visualProfile;
  const bodyUnobserved = patch.unobservedFields.includes('body.silhouette');
  const v = patch.visualProfile;

  let visualProfile: VisualProfile;
  if (!existing || existing.source === 'visual_analysis') {
    visualProfile = {
      ...v,
      id: existing?.id ?? `vis_${Date.parse(now) || Date.now()}`,
      userId: user.id,
      body: bodyUnobserved && existing ? existing.body : v.body,
    };
  } else {
    const face: FaceProfile = fillMissing(existing.face, {
      proportions: v.face.proportions,
      beardCharacteristics: existing.face.hasFacialHair ? v.face.beardCharacteristics : undefined,
    });
    const hair: HairProfile = fillMissing(existing.hair, {
      currentStyleDescription: v.hair.currentStyleDescription,
      hairline: v.hair.hairline,
      colorTone: v.hair.colorTone,
    });
    const body: BodyProfile = bodyUnobserved
      ? existing.body
      : fillMissing(existing.body, {
          shoulderToHipRatio: v.body.shoulderToHipRatio,
          torsoToLegRatio: v.body.torsoToLegRatio,
          heightImpression: v.body.heightImpression,
        });
    visualProfile = { ...existing, face, hair, body };
  }

  const currentSignals = user.styleProfile.evidenceSignals ?? {};
  const faceShape = resolveEvidenceSignal(currentSignals.faceShape, patch.evidenceSignals.faceShape);
  const hairTexture = resolveEvidenceSignal(currentSignals.hairTexture, patch.evidenceSignals.hairTexture);

  // A higher-authority signal that survived resolution also wins inside the visual profile.
  if (faceShape.authority !== 'VISION' && visualProfile.face.shape !== faceShape.value) {
    visualProfile = { ...visualProfile, face: { ...visualProfile.face, shape: faceShape.value as FaceProfile['shape'] } };
  }
  if (hairTexture.authority !== 'VISION' && visualProfile.hair.texture !== hairTexture.value) {
    visualProfile = {
      ...visualProfile,
      hair: { ...visualProfile.hair, texture: hairTexture.value as HairProfile['texture'] },
    };
  }

  return {
    ...user,
    visualProfile,
    styleProfile: {
      ...user.styleProfile,
      evidenceSignals: { ...currentSignals, faceShape, hairTexture },
      updatedAt: now,
    },
  };
}
