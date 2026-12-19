import type { VisualAnalyzer } from '@/core/vision/visual-analyzer.interface';
import { VisionUnusableImageError } from '@/core/vision/claude-visual-analyzer';
import { MAX_BODY_CHARS, VisionInputError, validateVisionRequestBody } from './validation';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status, headers: NO_STORE });
}

/**
 * Builds the POST handler. The analyzer is resolved per request so env changes
 * (and test injection) take effect. Nothing is persisted server-side: the client
 * owns the profile and applies the returned analysis at VISION authority.
 */
export function createAnalyzeHandler(getAnalyzer: () => VisualAnalyzer) {
  return async function POST(request: Request): Promise<Response> {
    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (declaredLength > MAX_BODY_CHARS) {
      return errorResponse(413, 'image_too_large', 'Image must be 4 MB or smaller.');
    }

    let raw: string;
    try {
      raw = await request.text();
    } catch {
      return errorResponse(400, 'invalid_body', 'Could not read request body.');
    }
    if (raw.length > MAX_BODY_CHARS) {
      return errorResponse(413, 'image_too_large', 'Image must be 4 MB or smaller.');
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.');
    }

    let input;
    try {
      input = validateVisionRequestBody(body);
    } catch (err) {
      if (err instanceof VisionInputError) return errorResponse(err.status, err.code, err.message);
      throw err;
    }

    const analyzer = getAnalyzer();
    try {
      const analysis = await analyzer.analyze({
        base64: input.base64,
        imageUrl: input.imageUrl,
        mimeType: input.mimeType,
        contextHint: input.contextHint,
      });
      return Response.json(
        { analysis, provider: analysis.metadata.provider, isMock: analysis.metadata.isMock },
        { headers: NO_STORE }
      );
    } catch (err) {
      if (err instanceof VisionUnusableImageError) {
        return errorResponse(
          422,
          'unusable_image',
          'We could not see a single person clearly. Try a well-lit photo showing your face and hair.'
        );
      }
      // Log the failure class only; never the image or model payload.
      const name = err instanceof Error ? err.name : typeof err;
      console.error(`[vision/analyze] ${analyzer.providerName} failed: ${name}`);
      return errorResponse(
        502,
        'analysis_failed',
        'Photo analysis is unavailable right now. You can enter your details manually.'
      );
    }
  };
}
