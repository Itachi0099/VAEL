import { generateText, Output, createDownload, type LanguageModel } from 'ai';
import { z } from 'zod';
import type {
  FaceShape,
  JawCharacteristic,
  HairTexture,
  HairDensity,
  HairLength,
  HairVolume,
  BeardLength,
  BeardDensity,
  BodySilhouette,
  FitType,
  GarmentCategory,
} from '../domain/types';
import type { FaceProfile, FaceProportions, HairProfile, BodyProfile } from '../domain/visual';
import type {
  VisualAnalyzer,
  VisualAnalysisInput,
  VisualAnalysisResult,
  VisionFieldKey,
  DetectedOutfitObservation,
} from './visual-analyzer.interface';
import { sanitizeVisionText } from './vision-guardrails';

/** Default model, routed through the Vercel AI Gateway via a plain model string. */
export const DEFAULT_CLAUDE_VISION_MODEL = 'anthropic/claude-sonnet-5-5';

/** Largest decoded image the analyzer will forward (matches the route limit). */
export const MAX_VISION_IMAGE_BYTES = 4 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Enum tuples. Each one is compile-time checked to be EXACTLY the domain union
// (no missing members, no extras) so the schema can never drift from types.ts
// or visual.ts.
// ---------------------------------------------------------------------------

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
function assertExact<T extends true>(_: T): void {}

export const FACE_SHAPES = ['oval', 'square', 'round', 'rectangle', 'heart', 'diamond', 'triangle'] as const;
export const JAW_CHARACTERISTICS = ['sharp', 'soft', 'angular', 'prominent', 'narrow', 'receding'] as const;
export const HAIR_TEXTURES = ['straight', 'wavy', 'curly', 'coily'] as const;
export const HAIR_DENSITIES = ['low', 'medium', 'high'] as const;
export const HAIR_LENGTHS = ['buzz', 'short', 'medium', 'shoulder', 'long'] as const;
export const HAIR_VOLUMES = ['flat', 'moderate', 'voluminous'] as const;
export const BEARD_LENGTHS = ['clean-shaven', 'stubble', 'short', 'medium', 'full'] as const;
export const BEARD_DENSITIES = ['patchy', 'medium', 'thick', 'none'] as const;
export const BODY_SILHOUETTES = ['inverted-triangle', 'rectangle', 'trapezoid', 'oval', 'triangle'] as const;
export const FIT_TYPES = ['skinny', 'slim', 'regular', 'relaxed', 'oversized', 'boxy', 'tailored'] as const;
export const GARMENT_CATEGORIES = ['top', 'bottom', 'outerwear', 'footwear', 'accessory', 'one-piece'] as const;

export const FOREHEAD_RATIOS = ['compact', 'balanced', 'elongated'] as const;
export const CHEEKBONE_PROMINENCE = ['subtle', 'moderate', 'high'] as const;
export const FACIAL_THIRDS = ['balanced', 'longer-lower', 'longer-upper'] as const;
export const BEARD_GROWTH_PATTERNS = ['full', 'goatee-dominant', 'jawline-only', 'patchy'] as const;
export const HAIRLINES = ['straight', 'rounded', 'widows-peak', 'receding', 'mature'] as const;
export const HAIR_COLOR_TONES = ['dark', 'medium', 'light', 'silver', 'custom'] as const;
export const SHOULDER_HIP_RATIOS = ['broad-shoulders', 'balanced', 'wider-hips'] as const;
export const TORSO_LEG_RATIOS = ['balanced', 'longer-torso', 'longer-legs'] as const;
export const HEIGHT_IMPRESSIONS = ['compact', 'average', 'tall'] as const;

assertExact<Exact<(typeof FACE_SHAPES)[number], FaceShape>>(true);
assertExact<Exact<(typeof JAW_CHARACTERISTICS)[number], JawCharacteristic>>(true);
assertExact<Exact<(typeof HAIR_TEXTURES)[number], HairTexture>>(true);
assertExact<Exact<(typeof HAIR_DENSITIES)[number], HairDensity>>(true);
assertExact<Exact<(typeof HAIR_LENGTHS)[number], HairLength>>(true);
assertExact<Exact<(typeof HAIR_VOLUMES)[number], HairVolume>>(true);
assertExact<Exact<(typeof BEARD_LENGTHS)[number], BeardLength>>(true);
assertExact<Exact<(typeof BEARD_DENSITIES)[number], BeardDensity>>(true);
assertExact<Exact<(typeof BODY_SILHOUETTES)[number], BodySilhouette>>(true);
assertExact<Exact<(typeof FIT_TYPES)[number], FitType>>(true);
assertExact<Exact<(typeof GARMENT_CATEGORIES)[number], GarmentCategory>>(true);
assertExact<Exact<(typeof FOREHEAD_RATIOS)[number], NonNullable<FaceProportions['foreheadRatio']>>>(true);
assertExact<Exact<(typeof CHEEKBONE_PROMINENCE)[number], NonNullable<FaceProportions['cheekboneProminence']>>>(true);
assertExact<Exact<(typeof FACIAL_THIRDS)[number], NonNullable<FaceProportions['facialThirdsBalance']>>>(true);
assertExact<
  Exact<(typeof BEARD_GROWTH_PATTERNS)[number], NonNullable<NonNullable<FaceProfile['beardCharacteristics']>['growthPattern']>>
>(true);
assertExact<Exact<(typeof HAIRLINES)[number], NonNullable<HairProfile['hairline']>>>(true);
assertExact<Exact<(typeof HAIR_COLOR_TONES)[number], NonNullable<HairProfile['colorTone']>>>(true);
assertExact<Exact<(typeof SHOULDER_HIP_RATIOS)[number], NonNullable<BodyProfile['shoulderToHipRatio']>>>(true);
assertExact<Exact<(typeof TORSO_LEG_RATIOS)[number], NonNullable<BodyProfile['torsoToLegRatio']>>>(true);
assertExact<Exact<(typeof HEIGHT_IMPRESSIONS)[number], NonNullable<BodyProfile['heightImpression']>>>(true);

// ---------------------------------------------------------------------------
// Structured output schema. Optional domain fields are `.nullable()` (not
// `.optional()`) so every key is always present for provider structured-output
// modes; nulls are mapped to `undefined` afterwards. Confidence range is
// enforced by clamping in the mapper rather than schema constraints, which not
// every structured-output backend supports.
// ---------------------------------------------------------------------------

const confidence = z.number().describe('Confidence for this observation, 0.0 (guess) to 1.0 (clearly visible).');

export const VisionObservationSchema = z.object({
  imageUsable: z
    .boolean()
    .describe('false when no single person\'s head and hair are clearly visible (e.g. no person, several people, heavy blur).'),
  face: z.object({
    shape: z.enum(FACE_SHAPES),
    shapeConfidence: confidence,
    jaw: z.enum(JAW_CHARACTERISTICS),
    jawConfidence: confidence,
    foreheadRatio: z.enum(FOREHEAD_RATIOS).nullable(),
    cheekboneProminence: z.enum(CHEEKBONE_PROMINENCE).nullable(),
    facialThirdsBalance: z.enum(FACIAL_THIRDS).nullable(),
    beardLength: z.enum(BEARD_LENGTHS),
    beardDensity: z.enum(BEARD_DENSITIES),
    beardGrowthPattern: z.enum(BEARD_GROWTH_PATTERNS).nullable(),
    beardConfidence: confidence,
  }),
  hair: z.object({
    texture: z.enum(HAIR_TEXTURES),
    textureConfidence: confidence,
    density: z.enum(HAIR_DENSITIES),
    densityConfidence: confidence,
    length: z.enum(HAIR_LENGTHS),
    lengthConfidence: confidence,
    volume: z.enum(HAIR_VOLUMES),
    volumeConfidence: confidence,
    hairline: z.enum(HAIRLINES).nullable(),
    hairlineConfidence: confidence,
    colorTone: z.enum(HAIR_COLOR_TONES).nullable(),
    currentStyleDescription: z
      .string()
      .nullable()
      .describe('Short neutral description of the current cut, e.g. "Short taper with textured top". Max 12 words.'),
  }),
  body: z.object({
    visible: z.boolean().describe('true only if shoulders through hips are visible.'),
    silhouette: z.enum(BODY_SILHOUETTES).nullable(),
    silhouetteConfidence: confidence,
    shoulderToHipRatio: z.enum(SHOULDER_HIP_RATIOS).nullable(),
    torsoToLegRatio: z.enum(TORSO_LEG_RATIOS).nullable(),
    heightImpression: z.enum(HEIGHT_IMPRESSIONS).nullable(),
  }),
  outfit: z
    .object({
      items: z.array(
        z.object({
          category: z.enum(GARMENT_CATEGORIES),
          fit: z.enum(FIT_TYPES),
          colorName: z.string(),
          materialTexture: z.string().nullable(),
          confidence,
        })
      ),
      dominantColors: z.array(z.string()),
      observedSilhouette: z.string().describe('Neutral garment silhouette phrase, e.g. "relaxed drape".'),
    })
    .nullable(),
  overallConfidence: confidence,
});

export type VisionObservation = z.infer<typeof VisionObservationSchema>;

export const VISION_INSTRUCTIONS = `You are the visual observation module of VAEL, a personal styling system.
You look at one photo and report OBJECTIVE, STYLING-RELEVANT GEOMETRY ONLY, using the fixed vocabulary in the output schema.

Report only:
- Face outline geometry (shape, jaw contour, forehead / cheekbone / facial-thirds proportions).
- Facial hair as currently worn (length, coverage, growth pattern).
- Hair as currently worn (texture, density, length, volume, hairline outline, broad color tone, a short neutral cut description).
- Garment-level silhouette proportions when the torso is visible (shoulder-to-hip line, torso-to-leg line, overall silhouette).
- Visible garments (category, fit, plain color name, material texture).

Never infer, estimate or mention: race, ethnicity, skin color, age or age group, gender, body weight or size, health or medical conditions, hair loss, attractiveness, or any personal quality. Never compare the person to an ideal.
Use plain, non-judgmental, descriptive language. Do not use words such as flattering, slimming, flaw, problem area, hide, conceal, fix, correct, tame, attractive, young or old. Do not write gendered phrasing such as "for men" or "for women".
Hairline values describe outline shape only, never cause.

If something is not visible, pick the closest neutral value, set its confidence at or below 0.3, and for body set visible=false and silhouette=null.
If no single person's head and hair are clearly visible, set imageUsable=false.
Confidence values are between 0 and 1. overallConfidence reflects image quality and how much of the person is visible.`;

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

const clamp01 = (n: number | null | undefined): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 100) / 100)) : 0;

const orUndef = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

/** Neutral baseline used when the body is not in frame (marked as unobserved). */
const NEUTRAL_BODY_SILHOUETTE: BodySilhouette = 'rectangle';

export class VisionUnusableImageError extends Error {
  readonly code = 'unusable_image';
  constructor() {
    super('No single person with clearly visible head and hair was found in the photo.');
    this.name = 'VisionUnusableImageError';
  }
}

export interface MapObservationMeta {
  provider: string;
  modelId?: string;
  processingTimeMs: number;
  processedAt?: string;
}

/**
 * Converts a schema-validated model observation into the domain
 * VisualAnalysisResult. Pure; exported for tests.
 */
export function mapObservationToResult(obs: VisionObservation, meta: MapObservationMeta): VisualAnalysisResult {
  if (!obs.imageUsable) throw new VisionUnusableImageError();

  const { face: f, hair: h, body: b } = obs;
  const hasFacialHair = f.beardLength !== 'clean-shaven';

  const proportions: FaceProportions = {
    foreheadRatio: orUndef(f.foreheadRatio),
    cheekboneProminence: orUndef(f.cheekboneProminence),
    facialThirdsBalance: orUndef(f.facialThirdsBalance),
  };
  const hasProportions = Object.values(proportions).some((v) => v !== undefined);

  const face: FaceProfile = {
    shape: f.shape,
    jaw: f.jaw,
    ...(hasProportions ? { proportions } : {}),
    hasFacialHair,
    ...(hasFacialHair
      ? {
          beardCharacteristics: {
            currentLength: f.beardLength,
            observedDensity: f.beardDensity,
            growthPattern: orUndef(f.beardGrowthPattern),
          },
        }
      : {}),
  };

  const hair: HairProfile = {
    texture: h.texture,
    density: h.density,
    length: h.length,
    volume: h.volume,
    currentStyleDescription: sanitizeVisionText(h.currentStyleDescription),
    hairline: orUndef(h.hairline),
    colorTone: orUndef(h.colorTone),
  };

  const bodyObserved = b.visible && b.silhouette !== null;
  const body: BodyProfile = {
    silhouette: bodyObserved ? (b.silhouette as BodySilhouette) : NEUTRAL_BODY_SILHOUETTE,
    shoulderToHipRatio: bodyObserved ? orUndef(b.shoulderToHipRatio) : undefined,
    torsoToLegRatio: bodyObserved ? orUndef(b.torsoToLegRatio) : undefined,
    heightImpression: bodyObserved ? orUndef(b.heightImpression) : undefined,
  };

  let detectedOutfit: DetectedOutfitObservation | undefined;
  if (obs.outfit && obs.outfit.items.length > 0) {
    const items = obs.outfit.items
      .slice(0, 8)
      .map((it) => {
        const colorName = sanitizeVisionText(it.colorName, 40);
        if (!colorName) return null;
        return {
          estimatedCategory: it.category,
          estimatedFit: it.fit,
          colorName,
          detectedMaterialTexture: sanitizeVisionText(it.materialTexture, 40),
          confidence: clamp01(it.confidence),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (items.length > 0) {
      detectedOutfit = {
        items,
        dominantColors: obs.outfit.dominantColors
          .slice(0, 5)
          .map((c) => sanitizeVisionText(c, 40))
          .filter((c): c is string => !!c),
        observedSilhouette: sanitizeVisionText(obs.outfit.observedSilhouette, 60) ?? 'unspecified',
      };
    }
  }

  const fieldConfidence: Partial<Record<VisionFieldKey, number>> = {
    'face.shape': clamp01(f.shapeConfidence),
    'face.jaw': clamp01(f.jawConfidence),
    'face.beard': clamp01(f.beardConfidence),
    'hair.texture': clamp01(h.textureConfidence),
    'hair.density': clamp01(h.densityConfidence),
    'hair.length': clamp01(h.lengthConfidence),
    'hair.volume': clamp01(h.volumeConfidence),
    'body.silhouette': bodyObserved ? clamp01(b.silhouetteConfidence) : 0,
  };
  if (hair.hairline) fieldConfidence['hair.hairline'] = clamp01(h.hairlineConfidence);

  const unobservedFields: VisionFieldKey[] = bodyObserved ? [] : ['body.silhouette'];

  return {
    face,
    hair,
    body,
    ...(detectedOutfit ? { detectedOutfit } : {}),
    confidenceScore: clamp01(obs.overallConfidence),
    fieldConfidence,
    ...(unobservedFields.length ? { unobservedFields } : {}),
    metadata: {
      provider: meta.provider,
      modelId: meta.modelId,
      isMock: false,
      processingTimeMs: meta.processingTimeMs,
      processedAt: meta.processedAt ?? new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Analyzer
// ---------------------------------------------------------------------------

export interface ClaudeVisualAnalyzerOptions {
  /** Model instance or gateway model string. Inject a mock model in tests. */
  model?: LanguageModel;
  /** Hard timeout for the whole model call. Default 45s. */
  timeoutMs?: number;
  /** Retries on transient provider errors. Default 1. */
  maxRetries?: number;
}

const CONTEXT_HINT_TEXT: Record<NonNullable<VisualAnalysisInput['contextHint']>, string> = {
  face_focus: 'The photo is framed on the face; body is likely not visible.',
  full_body: 'The photo is intended to show the full body.',
  hair_focus: 'The photo is framed on the hair.',
  outfit_flatlay: 'The photo may show garments; report garments and set imageUsable=false if no person is shown.',
};

export class ClaudeVisualAnalyzer implements VisualAnalyzer {
  readonly providerName = 'claude-vision (Vercel AI Gateway)';
  private readonly model: LanguageModel;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: ClaudeVisualAnalyzerOptions = {}) {
    this.model = options.model ?? DEFAULT_CLAUDE_VISION_MODEL;
    this.timeoutMs = options.timeoutMs ?? 45_000;
    this.maxRetries = options.maxRetries ?? 1;
  }

  get modelId(): string {
    return typeof this.model === 'string' ? this.model : this.model.modelId;
  }

  async analyze(input: VisualAnalysisInput): Promise<VisualAnalysisResult> {
    const image = toImagePart(input);
    const started = Date.now();

    const hint = input.contextHint ? ` ${CONTEXT_HINT_TEXT[input.contextHint]}` : '';

    const { output } = await generateText({
      model: this.model,
      instructions: VISION_INSTRUCTIONS,
      output: Output.object({
        schema: VisionObservationSchema,
        name: 'vael_visual_observation',
        description: 'Objective styling-relevant observations from one photo.',
      }),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `Describe the styling-relevant geometry in this photo.${hint}` },
            image,
          ],
        },
      ],
      maxRetries: this.maxRetries,
      timeout: this.timeoutMs,
      // URLs are passed straight to the provider when it supports them; otherwise
      // the SDK's guarded downloader fetches them, capped at the route's size limit.
      experimental_download: createDownload({ maxBytes: MAX_VISION_IMAGE_BYTES }),
    });

    return mapObservationToResult(output, {
      provider: 'claude-vision',
      modelId: this.modelId,
      processingTimeMs: Date.now() - started,
    });
  }
}

type ImagePart = { type: 'file'; mediaType: string; data: string | Uint8Array | URL };

function toImagePart(input: VisualAnalysisInput): ImagePart {
  if (input.imageBuffer) {
    return { type: 'file', mediaType: input.mimeType ?? 'image', data: input.imageBuffer };
  }
  if (input.base64) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(input.base64);
    if (match) return { type: 'file', mediaType: match[1].toLowerCase(), data: match[2] };
    return { type: 'file', mediaType: input.mimeType ?? 'image', data: input.base64 };
  }
  if (input.imageUrl) {
    return { type: 'file', mediaType: input.mimeType ?? 'image', data: new URL(input.imageUrl) };
  }
  throw new Error('No image provided to ClaudeVisualAnalyzer.');
}
