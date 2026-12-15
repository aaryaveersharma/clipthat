'use client';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

interface ToastState {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

interface DownloadToastContextValue {
  showDownloadToast: (message?: string) => void;
  showErrorToast: (message: string) => void;
}

const DownloadToastContext = createContext<DownloadToastContextValue>({
  showDownloadToast: () => {},
  showErrorToast: () => {},
});

export function DownloadToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);
  const idRef = useRef(0);

  const dismiss = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const triggerToast = useCallback((kind: 'success' | 'error', message: string, durationMs: number) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    const nextId = ++idRef.current;
    setToast({ id: nextId, kind, message });
    timerRef.current = window.setTimeout(() => {
      setToast((current) => (current?.id === nextId ? null : current));
      timerRef.current = null;
    }, durationMs);
  }, []);

  const showDownloadToast = useCallback(
    (message = 'Your video is downloading') => {
      triggerToast('success', message, 2200);
    },
    [triggerToast]
  );

  const showErrorToast = useCallback(
    (message: string) => {
      triggerToast('error', message, 3500);
    },
    [triggerToast]
  );

  return (
    <DownloadToastContext.Provider value={{ showDownloadToast, showErrorToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[100] pointer-events-none px-4 w-full max-w-sm flex justify-center"
        >
          <div
            className={`pointer-events-auto inline-flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold shadow-[0_14px_36px_rgba(10,16,28,0.28)] border backdrop-blur-md transition-all duration-200 ${
              toast.kind === 'success'
                ? 'bg-[#101318]/95 text-white border-emerald-400/35'
                : 'bg-[#1E1012]/95 text-red-100 border-red-400/40'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss notification"
              className="ml-1 text-white/55 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </DownloadToastContext.Provider>
  );
}

export function useDownloadToast(): DownloadToastContextValue {
  return useContext(DownloadToastContext);
}

const activeDownloads = new Set<string>();

export async function triggerClipThatDownload(params: {
  url: string;
  filename: string;
  showDownloadToast: (message?: string) => void;
  showErrorToast?: (message: string) => void;
}): Promise<boolean> {
  const { url, filename, showDownloadToast, showErrorToast } = params;
  const dedupeKey = `${url}::${filename}`;
  if (!url || activeDownloads.has(dedupeKey)) {
    return false;
  }

  activeDownloads.add(dedupeKey);
  try {
    const checkUrl = url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
    const headRes = await fetch(checkUrl, {
      method: 'HEAD',
      cache: 'no-store',
    });

    if (!headRes.ok) {
      let errMsg = 'Unable to download this file right now. Please try again.';
      try {
        const getProbe = await fetch(checkUrl, { method: 'GET', cache: 'no-store' });
        const body = (await getProbe.json().catch(() => null)) as { detail?: string; error?: string } | null;
        if (body?.detail || body?.error) {
          errMsg = body.detail || body.error || errMsg;
        }
      } catch {
        // Use fallback message
      }
      showErrorToast?.(errMsg);
      return false;
    }

    showDownloadToast('Your video is downloading');

    const anchor = document.createElement('a');
    anchor.href = checkUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      anchor.remove();
    }, 1000);

    return true;
  } catch {
    showErrorToast?.('Network error starting download. Please try again.');
    return false;
  } finally {
    window.setTimeout(() => {
      activeDownloads.delete(dedupeKey);
    }, 1200);
  }
}
