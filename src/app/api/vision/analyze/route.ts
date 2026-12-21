import { createVisualAnalyzer } from '@/core/vision';
import { createAnalyzeHandler } from './handler';

// Node runtime: the AI SDK and Buffer-based validation need it (edge is deprecated anyway).
export const runtime = 'nodejs';
// Vision calls can take a while; leave headroom over the analyzer's 45s timeout.
export const maxDuration = 60;

/**
 * POST /api/vision/analyze
 * Body: { image: "data:image/jpeg;base64,..." } | { imageUrl: "https://..." }, optional contextHint.
 * 200: { analysis: VisualAnalysisResult, provider: string, isMock: boolean }
 * 400/413/415: invalid input, 422: no person visible, 502: model failure.
 * Does not store the photo or write to any server-side profile store.
 */
export const POST = createAnalyzeHandler(() => createVisualAnalyzer());
