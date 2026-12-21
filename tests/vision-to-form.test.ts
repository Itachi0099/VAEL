import { describe, it, expect } from 'vitest';
import { visionPatchToFormPrefill } from '@/components/styling/vision-to-form';
import type { VisionProfilePatch } from '@/core/vision/vision-profile-patch';

function makePatch(overrides: Partial<VisionProfilePatch> = {}): VisionProfilePatch {
  return {
    authority: 'VISION',
    provider: 'test',
    isMock: true,
    observedAt: '2026-12-19T00:00:00.000Z',
    confidenceScore: 0.9,
    visualProfile: {
      source: 'visual_analysis',
      confidenceScore: 0.9,
      lastObservedAt: '2026-12-19T00:00:00.000Z',
      face: {
        shape: 'square',
        jaw: 'angular',
        proportions: { foreheadRatio: 'balanced', cheekboneProminence: 'moderate', facialThirdsBalance: 'balanced' },
        hasFacialHair: true,
        beardCharacteristics: { currentLength: 'short', observedDensity: 'medium', growthPattern: 'full' },
      },
      hair: { texture: 'coily', density: 'high', length: 'medium', volume: 'voluminous' },
      body: {
        silhouette: 'trapezoid',
        shoulderToHipRatio: 'broad-shoulders',
        torsoToLegRatio: 'longer-legs',
        heightImpression: 'tall',
      },
    } as VisionProfilePatch['visualProfile'],
    evidenceSignals: {} as VisionProfilePatch['evidenceSignals'],
    fieldConfidence: {},
    unobservedFields: [],
    ...overrides,
  };
}

describe('visionPatchToFormPrefill', () => {
  it('maps every confident field onto the profile form', () => {
    const { data, filled } = visionPatchToFormPrefill(makePatch());
    expect(data).toEqual({
      faceShape: 'square',
      hairTexture: 'coily',
      hairLength: 'medium',
      hairDensity: 'high',
      facialHair: 'short-beard',
      shoulderHipBalance: 'broad-shoulders',
      torsoLegPreference: 'longer-legs',
      heightRange: 'tall',
    });
    expect(filled).toHaveLength(8);
  });

  it('skips unobserved fields (body not in frame)', () => {
    const { data } = visionPatchToFormPrefill(makePatch({ unobservedFields: ['body.silhouette'] }));
    expect(data.shoulderHipBalance).toBeUndefined();
    expect(data.torsoLegPreference).toBeUndefined();
    expect(data.heightRange).toBeUndefined();
    expect(data.hairTexture).toBe('coily');
  });

  it('skips low-confidence fields and falls back to overall confidence', () => {
    const { data } = visionPatchToFormPrefill(
      makePatch({ fieldConfidence: { 'face.shape': 0.3, 'hair.texture': 0.8 }, confidenceScore: 0.4 }),
    );
    expect(data.faceShape).toBeUndefined(); // explicit low confidence
    expect(data.hairTexture).toBe('coily'); // explicit high confidence
    expect(data.hairLength).toBeUndefined(); // falls back to overall 0.4
  });

  it('maps no facial hair to clean-shaven', () => {
    const patch = makePatch();
    patch.visualProfile.face.hasFacialHair = false;
    expect(visionPatchToFormPrefill(patch).data.facialHair).toBe('clean-shaven');
  });
});
