import type { VisualAnalysisInput } from '@/core/vision/visual-analyzer.interface';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Base64 inflates by 4/3; allow some headroom for the data-URL prefix and JSON envelope. */
export const MAX_BODY_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64 * 1024;
export const MAX_URL_LENGTH = 2048;

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

const CONTEXT_HINTS = ['face_focus', 'full_body', 'hair_focus', 'outfit_flatlay'] as const;

export class VisionInputError extends Error {
  constructor(
    readonly status: 400 | 413 | 415,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'VisionInputError';
  }
}

export type ValidatedVisionInput = Pick<VisualAnalysisInput, 'base64' | 'imageUrl' | 'mimeType' | 'contextHint'> & {
  kind: 'data' | 'url';
  byteLength?: number;
};

function base64DecodedLength(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

function sniffImageMime(b64: string): AllowedImageMime | null {
  const head = Buffer.from(b64.slice(0, 24), 'base64');
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head.length >= 4 && head.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  return null;
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  // Reject every IP literal (v4 or v6): user-supplied image URLs must use a public hostname.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) return true;
  if (!h.includes('.')) return true;
  return false;
}

function validateDataUrl(value: string): ValidatedVisionInput {
  const match = /^data:([^;,]+);base64,/i.exec(value);
  if (!match) {
    throw new VisionInputError(400, 'invalid_image', 'Image must be a base64 data URL (data:image/...;base64,...).');
  }
  const mimeType = match[1].toLowerCase();
  if (!mimeType.startsWith('image/')) {
    throw new VisionInputError(415, 'unsupported_media_type', 'Only image files can be analyzed.');
  }
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw new VisionInputError(415, 'unsupported_media_type', 'Supported formats are JPEG, PNG, WebP and GIF.');
  }
  const payload = value.slice(match[0].length).replace(/\s+/g, '');
  if (!payload || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    throw new VisionInputError(400, 'invalid_image', 'Image data is not valid base64.');
  }
  const byteLength = base64DecodedLength(payload);
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new VisionInputError(413, 'image_too_large', 'Image must be 4 MB or smaller.');
  }
  const sniffed = sniffImageMime(payload);
  if (!sniffed) {
    throw new VisionInputError(415, 'unsupported_media_type', 'File contents are not a supported image.');
  }
  // Trust the bytes over the declared type (e.g. a .png renamed to .jpg).
  return { kind: 'data', base64: `data:${sniffed};base64,${payload}`, mimeType: sniffed, byteLength };
}

function validateImageUrl(value: string): ValidatedVisionInput {
  if (value.length > MAX_URL_LENGTH) {
    throw new VisionInputError(400, 'invalid_image_url', 'Image URL is too long.');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new VisionInputError(400, 'invalid_image_url', 'Image URL is not a valid URL.');
  }
  if (url.protocol !== 'https:') {
    throw new VisionInputError(400, 'invalid_image_url', 'Image URL must use https.');
  }
  if (url.username || url.password || isBlockedHost(url.hostname)) {
    throw new VisionInputError(400, 'invalid_image_url', 'Image URL must point to a public host.');
  }
  return { kind: 'url', imageUrl: url.toString() };
}

/**
 * Validates the parsed JSON body of POST /api/vision/analyze.
 * Accepts `{ image | base64: dataUrl }` plus optional `contextHint`.
 *
 * Remote `imageUrl` is deliberately refused: the AI SDK may download URLs server-side
 * without checking where the hostname resolves (SSRF risk). The UI only sends data URLs.
 */
export function validateVisionRequestBody(body: unknown): ValidatedVisionInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new VisionInputError(400, 'invalid_body', 'Request body must be a JSON object.');
  }
  const b = body as Record<string, unknown>;
  const dataUrl = b.image ?? b.base64;
  const imageUrl = b.imageUrl;

  if (b.contextHint !== undefined && !(CONTEXT_HINTS as readonly unknown[]).includes(b.contextHint)) {
    throw new VisionInputError(400, 'invalid_context_hint', `contextHint must be one of: ${CONTEXT_HINTS.join(', ')}.`);
  }
  const contextHint = b.contextHint as ValidatedVisionInput['contextHint'];

  if (imageUrl !== undefined) {
    throw new VisionInputError(400, 'image_url_unsupported', 'Remote image URLs are not accepted. Upload the image as a data URL in `image`.');
  }
  if (typeof dataUrl === 'string') return { ...validateDataUrl(dataUrl), contextHint };
  if (dataUrl !== undefined) {
    throw new VisionInputError(400, 'invalid_image', 'Image must be a string.');
  }
  throw new VisionInputError(400, 'missing_image', 'No image provided. Send `image` as a data URL.');
}
