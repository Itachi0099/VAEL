import type { VisionProfilePatch } from '@/core/vision/vision-profile-patch';
import type { VisionFieldKey } from '@/core/vision/visual-analyzer.interface';
import type { ProfileFormData } from './ProfileModal';

/** Fields below this confidence are left for the user to fill in. */
export const MIN_PREFILL_CONFIDENCE = 0.5;

const BEARD_TO_FACIAL_HAIR: Record<string, ProfileFormData['facialHair']> = {
  'clean-shaven': 'clean-shaven',
  stubble: 'stubble',
  short: 'short-beard',
  medium: 'medium-beard',
  full: 'full-beard',
};

export interface VisionPrefill {
  data: Partial<ProfileFormData>;
  /** Human-readable labels of the fields that were pre-filled. */
  filled: string[];
}

/**
 * Maps a photo analysis onto the profile form as a pre-fill.
 *
 * The photo never writes to the profile directly: it only proposes form values,
 * which the user reviews and saves (so they enter at USER_ENTERED authority).
 * Unobserved or low-confidence fields are skipped.
 */
export function visionPatchToFormPrefill(
  patch: VisionProfilePatch,
  minConfidence = MIN_PREFILL_CONFIDENCE,
): VisionPrefill {
  const unobserved = new Set<VisionFieldKey>(patch.unobservedFields);
  const confident = (key: VisionFieldKey) => {
    if (unobserved.has(key)) return false;
    const c = patch.fieldConfidence[key] ?? patch.confidenceScore;
    return c >= minConfidence;
  };

  const { face, hair, body } = patch.visualProfile;
  const data: Partial<ProfileFormData> = {};
  const filled: string[] = [];

  if (confident('face.shape') && face.shape) {
    data.faceShape = face.shape;
    filled.push('face shape');
  }
  if (confident('hair.texture') && hair.texture) {
    data.hairTexture = hair.texture;
    filled.push('hair texture');
  }
  if (confident('hair.length') && hair.length) {
    data.hairLength = hair.length;
    filled.push('hair length');
  }
  if (confident('hair.density') && hair.density) {
    data.hairDensity = hair.density;
    filled.push('hair density');
  }
  if (confident('face.beard')) {
    const len = face.hasFacialHair ? face.beardCharacteristics?.currentLength : 'clean-shaven';
    const mapped = len ? BEARD_TO_FACIAL_HAIR[len] : undefined;
    if (mapped) {
      data.facialHair = mapped;
      filled.push('facial hair');
    }
  }
  if (confident('body.silhouette')) {
    if (body.shoulderToHipRatio) {
      data.shoulderHipBalance = body.shoulderToHipRatio;
      filled.push('shoulder–hip balance');
    }
    if (body.torsoToLegRatio) {
      data.torsoLegPreference = body.torsoToLegRatio;
      filled.push('torso–leg balance');
    }
    if (body.heightImpression) {
      data.heightRange = body.heightImpression;
      filled.push('height impression');
    }
  }

  return { data, filled };
}
