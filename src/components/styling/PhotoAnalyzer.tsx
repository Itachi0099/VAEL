'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Camera, Check, Loader2, RotateCcw, ScanFace, ShieldCheck, Upload } from 'lucide-react';
import type { VisualAnalysisInput, VisualAnalysisResult, VisionFieldKey } from '@/core/vision/visual-analyzer.interface';
import { visionResultToProfilePatch, type VisionProfilePatch } from '@/core/vision/vision-profile-patch';

export interface PhotoAnalyzerProps {
  /** Called with a VISION-authority patch when the user clicks "Apply to profile". */
  onApply: (patch: VisionProfilePatch) => void;
  /** Optional close / dismiss handler; renders a Cancel button when provided. */
  onCancel?: () => void;
  /** Framing hint forwarded to the analyzer. */
  contextHint?: VisualAnalysisInput['contextHint'];
  /** Override the API endpoint (default `/api/vision/analyze`). */
  endpoint?: string;
  className?: string;
}

const MAX_DIMENSION = 1024;
const JPEG_QUALITY = 0.85;
/** Raw file limit before downscaling; the downscaled upload is far below the 4 MB server limit. */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

type Status = 'idle' | 'preparing' | 'ready' | 'analyzing' | 'done' | 'error';

interface AnalyzeResponse {
  analysis: VisualAnalysisResult;
  provider: string;
  isMock: boolean;
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // fall through to <img> decoding (e.g. older Safari)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Downscales to max 1024px on the long edge and re-encodes as JPEG (also strips EXIF metadata). */
async function downscaleToJpeg(file: File): Promise<string> {
  const source = await loadImage(file);
  const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!w || !h) throw new Error('Could not read image dimensions.');
  const scale = Math.min(1, MAX_DIMENSION / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.fillStyle = '#ffffff'; // flatten transparency for JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if ('close' in source) source.close();
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

const label = (v: string | undefined) =>
  v ? v.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '—';

interface Row {
  key: VisionFieldKey | null;
  name: string;
  value: string;
}

function buildRows(a: VisualAnalysisResult): Row[] {
  const rows: Row[] = [
    { key: 'face.shape', name: 'Face shape', value: label(a.face.shape) },
    { key: 'face.jaw', name: 'Jawline', value: label(a.face.jaw) },
    {
      key: 'face.beard',
      name: 'Facial hair',
      value: a.face.hasFacialHair ? label(a.face.beardCharacteristics?.currentLength) : 'Clean shaven',
    },
    { key: 'hair.texture', name: 'Hair texture', value: label(a.hair.texture) },
    { key: 'hair.density', name: 'Hair density', value: label(a.hair.density) },
    { key: 'hair.length', name: 'Hair length', value: label(a.hair.length) },
    { key: 'hair.volume', name: 'Hair volume', value: label(a.hair.volume) },
  ];
  if (a.hair.hairline) rows.push({ key: 'hair.hairline', name: 'Hairline', value: label(a.hair.hairline) });
  if (!a.unobservedFields?.includes('body.silhouette')) {
    rows.push({ key: 'body.silhouette', name: 'Silhouette', value: label(a.body.silhouette) });
  }
  return rows;
}

export function PhotoAnalyzer({
  onApply,
  onCancel,
  contextHint,
  endpoint = '/api/vision/analyze',
  className = '',
}: PhotoAnalyzerProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [applied, setApplied] = useState(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setStatus('idle');
    setError(null);
    setDataUrl(null);
    setResult(null);
    setApplied(false);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const handleFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    setApplied(false);
    if (!file.type.startsWith('image/')) {
      setStatus('error');
      setError('Please choose an image file (JPEG, PNG, WebP or HEIC).');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setStatus('error');
      setError('That file is too large. Please choose a photo under 25 MB.');
      return;
    }
    setStatus('preparing');
    try {
      setDataUrl(await downscaleToJpeg(file));
      setStatus('ready');
    } catch {
      setStatus('error');
      setError('This photo could not be read. Try a JPEG or PNG.');
    }
  }, []);

  const analyze = useCallback(async () => {
    if (!dataUrl) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('analyzing');
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, ...(contextHint ? { contextHint } : {}) }),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.analysis) {
        throw new Error(json?.error?.message ?? 'Photo analysis is unavailable right now.');
      }
      setResult(json as AnalyzeResponse);
      setStatus('done');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setStatus('error');
      setError((err as Error)?.message || 'Photo analysis is unavailable right now.');
    }
  }, [dataUrl, endpoint, contextHint]);

  const apply = useCallback(() => {
    if (!result) return;
    onApply(visionResultToProfilePatch(result.analysis));
    setApplied(true);
  }, [result, onApply]);

  const busy = status === 'preparing' || status === 'analyzing';
  const rows = result ? buildRows(result.analysis) : [];

  return (
    <section
      className={`border border-neutral-200 dark:border-neutral-700 p-4 bg-neutral-50/50 dark:bg-neutral-800/40 font-editorial-mono text-xs text-neutral-900 dark:text-neutral-100 ${className}`}
      aria-labelledby={`${inputId}-title`}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <span
            id={`${inputId}-title`}
            className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-200 tracking-wider uppercase flex items-center gap-1.5"
          >
            <ScanFace className="w-3.5 h-3.5" aria-hidden /> Analyze from photo
          </span>
          <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-sans block mt-0.5">
            A clear, well-lit photo of your face and hair works best.
          </span>
        </div>
        {(dataUrl || result) && !busy && (
          <button
            type="button"
            onClick={reset}
            className="p-1 text-neutral-400 hover:text-black dark:hover:text-white transition flex items-center gap-1 uppercase tracking-wider text-[10px]"
          >
            <RotateCcw className="w-3 h-3" aria-hidden /> Start over
          </button>
        )}
      </div>

      {/* Drop zone / preview */}
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!busy) void handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`relative flex flex-col items-center justify-center gap-2 border border-dashed min-h-[160px] cursor-pointer transition overflow-hidden ${
          isDragging
            ? 'border-black dark:border-white bg-neutral-100 dark:bg-neutral-800'
            : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-black dark:hover:border-white'
        } ${busy ? 'pointer-events-none opacity-80' : ''}`}
      >
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- local data URL preview
          <img src={dataUrl} alt="Selected photo preview" className="max-h-64 w-auto object-contain" />
        ) : (
          <>
            <Upload className="w-5 h-5 text-neutral-500" aria-hidden />
            <span className="uppercase tracking-wider text-[11px] text-neutral-700 dark:text-neutral-300">
              Drop a photo or click to choose
            </span>
            <span className="text-[10px] text-neutral-400 font-sans">JPEG, PNG, WebP or HEIC</span>
          </>
        )}
        {status === 'preparing' && (
          <span className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-black/60 text-[11px] uppercase tracking-wider">
            <Loader2 className="w-4 h-4 animate-spin mr-1.5" aria-hidden /> Preparing…
          </span>
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={busy}
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />
      </label>

      <p className="mt-2 text-[10px] text-neutral-500 dark:text-neutral-400 font-sans flex items-center gap-1.5">
        <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden />
        Photo is sent for analysis and not stored. It is resized on your device first.
      </p>

      <div aria-live="polite" className="mt-3 space-y-3">
        {error && (
          <p role="alert" className="border border-neutral-900 dark:border-neutral-300 px-3 py-2 text-[11px] font-sans">
            {error}
          </p>
        )}

        {status !== 'done' && (
          <div className="flex items-center justify-end gap-3">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-black dark:hover:border-white transition uppercase tracking-wider text-[11px]"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={analyze}
              disabled={!dataUrl || busy}
              className="px-6 py-2 bg-neutral-900 hover:bg-black dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 text-white transition uppercase tracking-wider text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {status === 'analyzing' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Analyzing…
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" aria-hidden /> Analyze
                </>
              )}
            </button>
          </div>
        )}

        {result && (
          <div className="border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#161619]">
            <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
              <span className="text-[10px] uppercase tracking-widest text-neutral-600 dark:text-neutral-400 font-semibold block">
                Detected attributes
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-sans italic block mt-0.5">
                From photo — you can correct any of these. Anything you entered yourself takes priority.
              </span>
              {result.isMock && (
                <span className="mt-1.5 inline-block px-2 py-0.5 text-[10px] uppercase tracking-wider border border-dashed border-neutral-400 text-neutral-500">
                  Simulated result — no vision model configured
                </span>
              )}
            </div>

            <ul className="px-4 py-2 text-[11px]">
              {rows.map((row) => {
                const conf = row.key ? result.analysis.fieldConfidence?.[row.key] : undefined;
                const pct = Math.round((conf ?? result.analysis.confidenceScore) * 100);
                return (
                  <li
                    key={row.name}
                    className="flex items-center justify-between gap-3 py-1.5 border-b border-neutral-100 dark:border-neutral-800 last:border-b-0"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[10px] shrink-0">{row.name}</span>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">{row.value}</span>
                      <span
                        className="w-12 h-1 bg-neutral-200 dark:bg-neutral-700 relative"
                        role="meter"
                        aria-label={`${row.name} confidence`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                      >
                        <span
                          className="absolute inset-y-0 left-0 bg-neutral-900 dark:bg-neutral-100"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="w-8 text-right text-[10px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {pct}%
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>

            {result.analysis.hair.currentStyleDescription && (
              <p className="px-4 pb-2 text-[10px] text-neutral-500 dark:text-neutral-400 font-sans italic">
                Current cut: {result.analysis.hair.currentStyleDescription}
              </p>
            )}
            {result.analysis.unobservedFields?.includes('body.silhouette') && (
              <p className="px-4 pb-2 text-[10px] text-neutral-500 dark:text-neutral-400 font-sans">
                Silhouette was not visible in this photo and will not be changed.
              </p>
            )}

            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-neutral-200 dark:border-neutral-800">
              <span className="text-[10px] text-neutral-400 font-sans">
                Overall confidence {Math.round(result.analysis.confidenceScore * 100)}%
              </span>
              <button
                type="button"
                onClick={apply}
                disabled={applied}
                className="px-6 py-2 bg-neutral-900 hover:bg-black dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 text-white transition uppercase tracking-wider text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" aria-hidden /> {applied ? 'Applied' : 'Apply to profile'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default PhotoAnalyzer;
