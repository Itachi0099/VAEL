'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import type { CompleteLook } from '@/core/domain';
// Catalog-free module: keeps the garment knowledge base out of the client bundle.
import { sharePathForLook, type ShareContext } from '@/lib/share-token';

export interface ShareLookButtonProps {
  /** One look from TopThreeLooks (e.g. `topThreeLooks.looks[i]`). */
  look: CompleteLook;
  /** The context the look was generated for. Carries no profile data. */
  context: ShareContext;
  className?: string;
}

type Status = { kind: 'idle' } | { kind: 'ok'; message: string } | { kind: 'error'; message: string; url: string };

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path (e.g. insecure context, denied permission)
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ShareLookButton({ look, context, className = '' }: ShareLookButtonProps) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const flash = (next: Status) => {
    setStatus(next);
    if (timer.current) clearTimeout(timer.current);
    if (next.kind === 'ok') timer.current = setTimeout(() => setStatus({ kind: 'idle' }), 2500);
  };

  const handleShare = async () => {
    let url: string;
    try {
      url = new URL(sharePathForLook(look, context), window.location.origin).toString();
    } catch {
      flash({ kind: 'error', message: 'This look can’t be shared', url: '' });
      return;
    }

    const title = `VAEL — ${look.tier.replace('_', ' ')} look`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: look.outfit.item.title, url });
        flash({ kind: 'ok', message: 'Link shared' });
        return;
      } catch (err) {
        // User dismissed the share sheet: stay quiet.
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Otherwise fall back to the clipboard.
      }
    }

    if (await copyText(url)) {
      flash({ kind: 'ok', message: 'Link copied' });
    } else {
      flash({ kind: 'error', message: 'Couldn’t copy — copy the link below', url });
    }
  };

  const done = status.kind === 'ok';

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleShare}
        className={`font-editorial-mono text-[10px] uppercase tracking-wider px-3 py-1.5 border border-neutral-900 dark:border-neutral-300 bg-white dark:bg-[#161619] text-neutral-900 dark:text-neutral-100 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-neutral-500 ${className}`}
        aria-label={`Share ${look.tier.replace('_', ' ').toLowerCase()} look`}
      >
        {done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Share2 className="w-3.5 h-3.5" aria-hidden="true" />}
        <span>{done ? status.message : 'Share look'}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {status.kind === 'idle' ? '' : status.message}
      </span>
      {status.kind === 'error' && status.url && (
        <input
          readOnly
          value={status.url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Share link"
          className="font-editorial-mono text-[10px] w-64 max-w-full px-2 py-1 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300"
        />
      )}
    </div>
  );
}

export default ShareLookButton;
