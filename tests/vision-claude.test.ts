import { describe, it, expect, vi, afterEach } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import {
  ClaudeVisualAnalyzer,
  MockVisualAnalyzer,
  VisionObservationSchema,
  VISION_INSTRUCTIONS,
  createVisualAnalyzer,
  hasGatewayCredentials,
  findBannedLanguage,
  sanitizeVisionText,
  visionResultToProfilePatch,
  applyVisionPatchToUser,
  FACE_SHAPES,
  HAIR_TEXTURES,
  BODY_SILHOUETTES,
  type VisionObservation,
  type VisualAnalysisResult,
  type VisualAnalyzer,
} from '../src/core/vision';
import { POST } from '../src/app/api/vision/analyze/route';
import { createAnalyzeHandler } from '../src/app/api/vision/analyze/handler';
import { MAX_IMAGE_BYTES } from '../src/app/api/vision/analyze/validation';
import { defaultStore } from '../src/core/persistence';
import { AUTHORITY_RANK } from '../src/core/domain/evidence';
import type { User } from '../src/core/domain';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0, 0, 0, 0, 0, 0]);
const JPEG_DATA_URL = `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`;
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function observation(overrides: Partial<VisionObservation> = {}): VisionObservation {
  return {
    imageUsable: true,
    face: {
      shape: 'oval',
      shapeConfidence: 0.82,
      jaw: 'soft',
      jawConfidence: 0.7,
      foreheadRatio: 'balanced',
      cheekboneProminence: null,
      facialThirdsBalance: null,
      beardLength: 'stubble',
      beardDensity: 'medium',
      beardGrowthPattern: 'full',
      beardConfidence: 0.9,
    },
    hair: {
      texture: 'curly',
      textureConfidence: 1.4, // out of range on purpose -> clamped
      density: 'high',
      densityConfidence: 0.8,
      length: 'medium',
      lengthConfidence: 0.75,
      volume: 'voluminous',
      volumeConfidence: -0.2, // out of range on purpose -> clamped
      hairline: 'rounded',
      hairlineConfidence: 0.6,
      colorTone: 'dark',
      currentStyleDescription: 'Defined curls with a tapered side',
    },
    body: {
      visible: false,
      silhouette: null,
      silhouetteConfidence: 0.1,
      shoulderToHipRatio: null,
      torsoToLegRatio: null,
      heightImpression: null,
    },
    outfit: {
      items: [
        { category: 'top', fit: 'relaxed', colorName: 'navy', materialTexture: 'cotton twill', confidence: 0.88 },
      ],
      dominantColors: ['navy'],
      observedSilhouette: 'relaxed drape',
    },
    overallConfidence: 0.81,
    ...overrides,
  };
}

function mockModel(payload: unknown) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 20, text: 20, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/vision/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function baseUser(): User {
  return {
    id: 'usr_test',
    name: 'Test',
    handle: 'test',
    createdAt: '2026-01-01T00:00:00.000Z',
    styleProfile: {
      id: 'sty_test',
      userId: 'usr_test',
      dominantAestheticSlugs: [],
      styleVector: {} as User['styleProfile']['styleVector'],
      preferences: {} as User['styleProfile']['preferences'],
      feedbackProfile: {} as User['styleProfile']['feedbackProfile'],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Schema mapping
// ---------------------------------------------------------------------------

describe('ClaudeVisualAnalyzer — schema mapping', () => {
  it('maps a valid model observation onto the domain VisualAnalysisResult', async () => {
    const model = mockModel(observation());
    const analyzer = new ClaudeVisualAnalyzer({ model });
    const result = await analyzer.analyze({ base64: JPEG_DATA_URL, contextHint: 'face_focus' });

    expect(result.face).toEqual({
      shape: 'oval',
      jaw: 'soft',
      proportions: { foreheadRatio: 'balanced', cheekboneProminence: undefined, facialThirdsBalance: undefined },
      hasFacialHair: true,
      beardCharacteristics: { currentLength: 'stubble', observedDensity: 'medium', growthPattern: 'full' },
    });
    expect(result.hair).toMatchObject({
      texture: 'curly',
      density: 'high',
      length: 'medium',
      volume: 'voluminous',
      hairline: 'rounded',
      colorTone: 'dark',
      currentStyleDescription: 'Defined curls with a tapered side',
    });
    // Body not visible -> neutral baseline, flagged as unobserved, confidence 0
    expect(result.body.silhouette).toBe('rectangle');
    expect(result.unobservedFields).toEqual(['body.silhouette']);
    expect(result.fieldConfidence?.['body.silhouette']).toBe(0);
    // Confidence clamped to [0, 1]
    expect(result.fieldConfidence?.['hair.texture']).toBe(1);
    expect(result.fieldConfidence?.['hair.volume']).toBe(0);
    expect(result.fieldConfidence?.['face.shape']).toBe(0.82);
    expect(result.confidenceScore).toBe(0.81);
    expect(result.detectedOutfit?.items[0]).toMatchObject({ estimatedCategory: 'top', estimatedFit: 'relaxed', colorName: 'navy' });
    expect(result.metadata).toMatchObject({ provider: 'claude-vision', isMock: false, modelId: 'mock-model-id' });
  });

  it('sends the image as a file part with instructions, and the default model is the gateway string', async () => {
    const model = mockModel(observation());
    await new ClaudeVisualAnalyzer({ model }).analyze({ base64: JPEG_DATA_URL });

    const call = model.doGenerateCalls[0];
    const system = call.prompt.find((m) => m.role === 'system');
    expect(system && String(system.content)).toContain('Never infer');
    const user = call.prompt.find((m) => m.role === 'user');
    const filePart = (user?.content as Array<{ type: string; mediaType?: string }>).find((p) => p.type === 'file');
    expect(filePart?.mediaType).toBe('image/jpeg');
    expect(call.responseFormat?.type).toBe('json');

    expect(new ClaudeVisualAnalyzer().modelId).toBe('anthropic/claude-sonnet-5-5');
  });

  it('clean-shaven maps to hasFacialHair=false with no beard characteristics; visible body is kept', async () => {
    const obs = observation();
    obs.face.beardLength = 'clean-shaven';
    obs.face.beardDensity = 'none';
    obs.body = {
      visible: true,
      silhouette: 'inverted-triangle',
      silhouetteConfidence: 0.66,
      shoulderToHipRatio: 'broad-shoulders',
      torsoToLegRatio: 'balanced',
      heightImpression: null,
    };
    const result = await new ClaudeVisualAnalyzer({ model: mockModel(obs) }).analyze({ base64: JPEG_DATA_URL });
    expect(result.face.hasFacialHair).toBe(false);
    expect(result.face.beardCharacteristics).toBeUndefined();
    expect(result.body).toEqual({
      silhouette: 'inverted-triangle',
      shoulderToHipRatio: 'broad-shoulders',
      torsoToLegRatio: 'balanced',
      heightImpression: undefined,
    });
    expect(result.unobservedFields).toBeUndefined();
  });

  it('rejects values outside the domain enums', async () => {
    const bad = observation();
    (bad.face as Record<string, unknown>).shape = 'oblong';
    expect(VisionObservationSchema.safeParse(bad).success).toBe(false);
    await expect(new ClaudeVisualAnalyzer({ model: mockModel(bad) }).analyze({ base64: JPEG_DATA_URL })).rejects.toThrow();
  });

  it('schema enums are exactly the domain unions', () => {
    // Compile-time exactness is asserted in claude-visual-analyzer.ts; this guards the runtime values.
    expect([...FACE_SHAPES].sort()).toEqual(['diamond', 'heart', 'oval', 'rectangle', 'round', 'square', 'triangle']);
    expect([...HAIR_TEXTURES]).toEqual(['straight', 'wavy', 'curly', 'coily']);
    expect([...BODY_SILHOUETTES].sort()).toEqual(['inverted-triangle', 'oval', 'rectangle', 'trapezoid', 'triangle']);
  });

  it('throws an unusable-image error when no person is visible', async () => {
    const model = mockModel(observation({ imageUsable: false }));
    await expect(new ClaudeVisualAnalyzer({ model }).analyze({ base64: JPEG_DATA_URL })).rejects.toMatchObject({
      code: 'unusable_image',
    });
  });
});

// ---------------------------------------------------------------------------
// Banned language
// ---------------------------------------------------------------------------

describe('Vision banned-language guardrails', () => {
  it('detects repo banned phrases and vision identity terms on word boundaries', () => {
    expect(findBannedLanguage('A slimming cut')).toContain('slimming');
    expect(findBannedLanguage('looks young')).toContain('young');
    expect(findBannedLanguage('Bold heavyweight cotton')).toEqual([]);
    expect(sanitizeVisionText('  Short textured crop ')).toBe('Short textured crop');
    expect(sanitizeVisionText('Flattering for men')).toBeUndefined();
  });

  it('drops any model text containing banned language and leaves no banned strings in the result', async () => {
    const obs = observation();
    obs.hair.currentStyleDescription = 'Slimming crop that hides a receding area on an older man';
    obs.outfit = {
      items: [
        { category: 'top', fit: 'slim', colorName: 'black', materialTexture: 'flattering silk', confidence: 0.8 },
        { category: 'bottom', fit: 'regular', colorName: 'attractive beige', materialTexture: null, confidence: 0.7 },
      ],
      dominantColors: ['black', 'ugly green'],
      observedSilhouette: 'covers up the midsection',
    };
    const result = await new ClaudeVisualAnalyzer({ model: mockModel(obs) }).analyze({ base64: JPEG_DATA_URL });

    expect(result.hair.currentStyleDescription).toBeUndefined();
    expect(result.detectedOutfit?.items).toHaveLength(1);
    expect(result.detectedOutfit?.items[0].detectedMaterialTexture).toBeUndefined();
    expect(result.detectedOutfit?.dominantColors).toEqual(['black']);
    expect(result.detectedOutfit?.observedSilhouette).toBe('unspecified');

    const { metadata: _m, ...content } = result;
    for (const s of collectStrings(content)) {
      expect(findBannedLanguage(s), `banned language in "${s}"`).toEqual([]);
    }
  });

  it('mock analyzer output is also free of banned language', async () => {
    const result = await new MockVisualAnalyzer().analyze({});
    for (const s of collectStrings(result)) expect(findBannedLanguage(s)).toEqual([]);
  });

  it('prompt forbids identity, age, weight, health and attractiveness inference', () => {
    for (const t of ['race', 'age', 'weight', 'health', 'attractiveness']) {
      expect(VISION_INSTRUCTIONS.toLowerCase()).toContain(t);
    }
  });
});

// ---------------------------------------------------------------------------
// Factory / fallback
// ---------------------------------------------------------------------------

describe('createVisualAnalyzer — provider selection', () => {
  it('falls back to the mock when no gateway credentials are set', () => {
    const analyzer = createVisualAnalyzer({ env: {} });
    expect(analyzer).toBeInstanceOf(MockVisualAnalyzer);
    expect(analyzer.kind).toBe('mock');
    expect(analyzer.providerName).toMatch(/mock/);
    expect(hasGatewayCredentials({ AI_GATEWAY_API_KEY: '   ' })).toBe(false);
  });

  it('uses Claude when AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN is set', () => {
    const a = createVisualAnalyzer({ env: { AI_GATEWAY_API_KEY: 'test-key' } });
    expect(a).toBeInstanceOf(ClaudeVisualAnalyzer);
    expect(a.kind).toBe('claude');
    expect(a.providerName).toMatch(/claude/i);
    expect(createVisualAnalyzer({ env: { VERCEL_OIDC_TOKEN: 'oidc' } })).toBeInstanceOf(ClaudeVisualAnalyzer);
  });

  it('reads process.env by default', () => {
    vi.stubEnv('AI_GATEWAY_API_KEY', '');
    vi.stubEnv('VERCEL_OIDC_TOKEN', '');
    expect(createVisualAnalyzer().kind).toBe('mock');
    vi.stubEnv('AI_GATEWAY_API_KEY', 'k');
    expect(createVisualAnalyzer().kind).toBe('claude');
  });
});

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------

describe('POST /api/vision/analyze', () => {
  const noKeys = () => {
    vi.stubEnv('AI_GATEWAY_API_KEY', '');
    vi.stubEnv('VERCEL_OIDC_TOKEN', '');
  };

  it('returns { analysis, provider, isMock } from the mock without writing to defaultStore', async () => {
    noKeys();
    const spy = vi.spyOn(defaultStore, 'updateVisualProfile');
    const res = await POST(jsonRequest({ image: JPEG_DATA_URL }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = await res.json();
    expect(Object.keys(json).sort()).toEqual(['analysis', 'isMock', 'provider']);
    expect(json.isMock).toBe(true);
    expect(json.provider).toBe('mock-vision-adapter');
    expect(json.analysis.face.shape).toBeDefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it('accepts the legacy `base64` field', async () => {
    noKeys();
    expect((await POST(jsonRequest({ base64: JPEG_DATA_URL }))).status).toBe(200);
  });

  it.each([
    ['invalid JSON', '{not json', 400, 'invalid_json'],
    ['non-object body', '[]', 400, 'invalid_body'],
    ['missing image', {}, 400, 'missing_image'],
    ['non-string image', { image: 42 }, 400, 'invalid_image'],
    ['both image and url', { image: JPEG_DATA_URL, imageUrl: 'https://x.example.com/a.jpg' }, 400, 'image_url_unsupported'],
    ['public https URL (SSRF guard)', { imageUrl: 'https://images.example.com/me.jpg' }, 400, 'image_url_unsupported'],
    ['raw base64 without data URL', { image: JPEG_BYTES.toString('base64') }, 400, 'invalid_image'],
    ['non-image MIME', { image: `data:application/pdf;base64,${JPEG_BYTES.toString('base64')}` }, 415, 'unsupported_media_type'],
    ['unsupported image MIME', { image: `data:image/svg+xml;base64,${JPEG_BYTES.toString('base64')}` }, 415, 'unsupported_media_type'],
    ['bytes that are not an image', { image: `data:image/jpeg;base64,${Buffer.from('%PDF-1.7 hello world').toString('base64')}` }, 415, 'unsupported_media_type'],
    ['invalid base64', { image: 'data:image/jpeg;base64,@@@###' }, 400, 'invalid_image'],
    ['http URL', { imageUrl: 'http://images.example.com/a.jpg' }, 400, 'image_url_unsupported'],
    ['localhost URL', { imageUrl: 'https://localhost/a.jpg' }, 400, 'image_url_unsupported'],
    ['private IP URL', { imageUrl: 'https://169.254.169.254/latest' }, 400, 'image_url_unsupported'],
    ['IPv6 literal URL', { imageUrl: 'https://[::1]/a.jpg' }, 400, 'image_url_unsupported'],
    ['garbage URL', { imageUrl: 'not a url' }, 400, 'image_url_unsupported'],
    ['bad contextHint', { image: JPEG_DATA_URL, contextHint: 'x-ray' }, 400, 'invalid_context_hint'],
  ])('rejects %s', async (_name, body, status, code) => {
    noKeys();
    const res = await POST(jsonRequest(body));
    expect(res.status).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  });

  it('rejects images over 4 MB with 413', async () => {
    noKeys();
    const big = Buffer.alloc(MAX_IMAGE_BYTES + 3);
    JPEG_BYTES.copy(big);
    const res = await POST(jsonRequest({ image: `data:image/jpeg;base64,${big.toString('base64')}` }));
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('image_too_large');
  });

  it('trusts sniffed bytes over the declared image MIME type', async () => {
    const seen: string[] = [];
    const spyAnalyzer: VisualAnalyzer = {
      providerName: 'spy',
      analyze: async (input) => {
        seen.push(input.mimeType ?? '');
        return new MockVisualAnalyzer().analyze(input);
      },
    };
    const handler = createAnalyzeHandler(() => spyAnalyzer);
    const res = await handler(jsonRequest({ image: `data:image/jpeg;base64,${PNG_BYTES.toString('base64')}` }));
    expect(res.status).toBe(200);
    expect(seen).toEqual(['image/png']);
  });

  it('returns 502 with a safe message when the model fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = new ClaudeVisualAnalyzer({
      model: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error('upstream exploded: secret-internal-detail');
        },
      }),
      maxRetries: 0,
    });
    const res = await createAnalyzeHandler(() => failing)(jsonRequest({ image: JPEG_DATA_URL }));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe('analysis_failed');
    expect(JSON.stringify(json)).not.toContain('secret-internal-detail');
  });

  it('returns 502 when the model output does not match the schema', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const analyzer = new ClaudeVisualAnalyzer({ model: mockModel('{"face": "nope"}'), maxRetries: 0 });
    const res = await createAnalyzeHandler(() => analyzer)(jsonRequest({ image: JPEG_DATA_URL }));
    expect(res.status).toBe(502);
  });

  it('returns 422 when no person is visible', async () => {
    const analyzer = new ClaudeVisualAnalyzer({ model: mockModel(observation({ imageUsable: false })) });
    const res = await createAnalyzeHandler(() => analyzer)(jsonRequest({ image: JPEG_DATA_URL }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('unusable_image');
  });
});

// ---------------------------------------------------------------------------
// Evidence authority
// ---------------------------------------------------------------------------

describe('visionResultToProfilePatch / applyVisionPatchToUser', () => {
  async function claudeResult(): Promise<VisualAnalysisResult> {
    return new ClaudeVisualAnalyzer({ model: mockModel(observation()) }).analyze({ base64: JPEG_DATA_URL });
  }

  it('produces VISION-authority signals ranked below user-entered evidence', async () => {
    const patch = visionResultToProfilePatch(await claudeResult());
    expect(patch.authority).toBe('VISION');
    expect(patch.evidenceSignals.hairTexture).toMatchObject({ value: 'curly', authority: 'VISION', confidence: 1, source: 'camera_analysis' });
    expect(patch.evidenceSignals.faceShape).toMatchObject({ value: 'oval', authority: 'VISION', confidence: 0.82 });
    expect(AUTHORITY_RANK.VISION).toBeLessThan(AUTHORITY_RANK.USER_ENTERED);
    expect(patch.visualProfile.source).toBe('visual_analysis');
    expect(patch.isMock).toBe(false);
  });

  it('fills an empty profile entirely from vision', async () => {
    const user = applyVisionPatchToUser(baseUser(), visionResultToProfilePatch(await claudeResult()));
    expect(user.visualProfile?.source).toBe('visual_analysis');
    expect(user.visualProfile?.userId).toBe('usr_test');
    expect(user.visualProfile?.hair.texture).toBe('curly');
    expect(user.styleProfile.evidenceSignals?.hairTexture?.authority).toBe('VISION');
  });

  it('never overrides user-entered values; only fills gaps and skips unobserved body', async () => {
    const user = baseUser();
    user.visualProfile = {
      id: 'vis_manual',
      userId: 'usr_test',
      face: { shape: 'square', jaw: 'angular', hasFacialHair: false },
      hair: { texture: 'straight', density: 'medium', length: 'short', volume: 'moderate' },
      body: { silhouette: 'trapezoid' },
      source: 'user_input',
      confidenceScore: 1,
      lastObservedAt: '2026-01-01T00:00:00.000Z',
    };
    user.styleProfile.evidenceSignals = {
      hairTexture: { value: 'straight', authority: 'USER_ENTERED', confidence: 1, source: 'manual_input', updatedAt: '2026-01-01T00:00:00.000Z' },
    };
    const merged = applyVisionPatchToUser(user, visionResultToProfilePatch(await claudeResult()));

    expect(merged.visualProfile?.source).toBe('user_input');
    expect(merged.visualProfile?.face.shape).toBe('square');
    expect(merged.visualProfile?.hair.texture).toBe('straight');
    expect(merged.visualProfile?.hair.density).toBe('medium');
    expect(merged.visualProfile?.face.beardCharacteristics).toBeUndefined();
    expect(merged.visualProfile?.hair.hairline).toBe('rounded'); // gap filled
    expect(merged.visualProfile?.body).toEqual({ silhouette: 'trapezoid' }); // body unobserved -> untouched
    expect(merged.styleProfile.evidenceSignals?.hairTexture?.authority).toBe('USER_ENTERED');
    expect(merged.styleProfile.evidenceSignals?.faceShape?.authority).toBe('VISION');
  });

  it('a user-entered signal wins even over a previous vision-sourced visual profile', async () => {
    const user = applyVisionPatchToUser(baseUser(), visionResultToProfilePatch(await claudeResult()));
    user.styleProfile.evidenceSignals = {
      ...user.styleProfile.evidenceSignals,
      hairTexture: { value: 'wavy', authority: 'USER_CONFIRMED', confidence: 1, source: 'manual_edit', updatedAt: '2026-01-02T00:00:00.000Z' },
    };
    const again = applyVisionPatchToUser(user, visionResultToProfilePatch(await claudeResult()));
    expect(again.visualProfile?.hair.texture).toBe('wavy');
    expect(again.styleProfile.evidenceSignals?.hairTexture?.authority).toBe('USER_CONFIRMED');
  });
});
