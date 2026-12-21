import { FaceProfile, HairProfile, BodyProfile } from '../domain/visual';
import { GarmentCategory, FitType } from '../domain/types';

export interface VisualAnalysisInput {
  imageBuffer?: Uint8Array | Buffer;
  base64?: string;
  imageUrl?: string;
  mimeType?: string;
  contextHint?: 'face_focus' | 'full_body' | 'hair_focus' | 'outfit_flatlay';
}

export interface DetectedGarmentObservation {
  estimatedCategory: GarmentCategory;
  estimatedFit: FitType;
  colorName: string;
  detectedMaterialTexture?: string;
  confidence: number;
}

export interface DetectedOutfitObservation {
  items: DetectedGarmentObservation[];
  dominantColors: string[];
  observedSilhouette: string;
}

/**
 * Keys for per-field confidence reported by analyzers that support it.
 * Dotted paths into VisualAnalysisResult.
 */
export type VisionFieldKey =
  | 'face.shape'
  | 'face.jaw'
  | 'face.beard'
  | 'hair.texture'
  | 'hair.density'
  | 'hair.length'
  | 'hair.volume'
  | 'hair.hairline'
  | 'body.silhouette';

export interface VisualAnalysisResult {
  face: FaceProfile;
  hair: HairProfile;
  body: BodyProfile;
  detectedOutfit?: DetectedOutfitObservation;
  confidenceScore: number;
  /** Optional per-field confidence (0.0 - 1.0). Absent for analyzers that cannot report it. */
  fieldConfidence?: Partial<Record<VisionFieldKey, number>>;
  /** Fields the analyzer could not observe (e.g. body not in frame) and filled with a neutral baseline. */
  unobservedFields?: VisionFieldKey[];
  metadata: {
    provider: string; // e.g. 'mock-vision-adapter', 'gemini-1.5-pro', 'gpt-4o'
    modelId?: string;
    isMock: boolean;
    processingTimeMs: number;
    processedAt: string;
  };
}

export interface VisualAnalyzer {
  readonly providerName: string;
  analyze(input: VisualAnalysisInput): Promise<VisualAnalysisResult>;
}
