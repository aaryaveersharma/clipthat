'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, CheckCircle2, X } from 'lucide-react';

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


export function triggerClipThatDownload(params: {
  url: string;
  filename: string;
  showDownloadToast: (message?: string) => void;
  showErrorToast?: (message: string) => void;
}): boolean {
  const { url, filename, showDownloadToast, showErrorToast } = params;
  if (!url) {
    showErrorToast?.('Download link is not available yet.');
    return false;
  }

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      anchor.remove();
    }, 1500);

    showDownloadToast('Your video is downloading');
    return true;
  } catch {
    showErrorToast?.('Unable to start download. Please try again.');
    return false;
  }
}

interface AnimatedDownloadButtonProps {
  url: string;
  fallbackProxyUrl?: string;
  filename: string;
  label?: string;
  confirmedLabel?: string;
  icon: React.ReactNode;
  className?: string;
  confirmedClassName?: string;
  iconOnly?: boolean;
  title?: string;
  ariaLabel?: string;
}

export function AnimatedDownloadButton({
  url,
  fallbackProxyUrl,
  filename,
  label,
  confirmedLabel = 'Downloading',
  icon,
  className = '',
  confirmedClassName,
  iconOnly = false,
  title,
  ariaLabel,
}: AnimatedDownloadButtonProps) {
  const { showDownloadToast, showErrorToast } = useDownloadToast();
  const [status, setStatus] = useState<'idle' | 'confirmed'>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Prefer direct Azure SAS download URL (with attachment Content-Disposition) or same-origin download proxy
  const targetUrl = url || fallbackProxyUrl || '';

  const scheduleConfirmReset = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setStatus('idle');
      timerRef.current = null;
    }, 2000);
  };

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.stopPropagation();

    if (!targetUrl) {
      e.preventDefault();
      showErrorToast('Download link is not available yet.');
      return;
    }

    // Instant visual feedback: transition to green checkmark animation & toast
    setStatus('confirmed');
    showDownloadToast('Your video is downloading');
    scheduleConfirmReset();

    // Native link click executes naturally without iframe or HEAD bottlenecks
  };

  const isConfirmed = status === 'confirmed';
  const defaultConfirmedStyle = iconOnly
    ? '!bg-emerald-500/20 !border !border-emerald-400/70 !text-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.28)]'
    : '!bg-emerald-600 !text-white !border-emerald-500 shadow-[0_8px_22px_rgba(16,185,129,0.3)]';

  return (
    <motion.a
      href={targetUrl || '#'}
      download={filename}
      onClick={handleClick}
      whileTap={{ scale: 0.96 }}
      title={title || label}
      aria-label={ariaLabel || title || label}
      data-download-status={status}
      data-download-filename={filename}
      className={`${className} relative overflow-hidden transition-all duration-200 cursor-pointer no-underline ${
        isConfirmed ? confirmedClassName || defaultConfirmedStyle : ''
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {isConfirmed ? (
          <motion.span
            key="confirmed"
            initial={{ opacity: 0, scale: 0.65 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{ type: 'spring', stiffness: 460, damping: 24 }}
            className="inline-flex items-center justify-center gap-1.5"
          >
            <span
              className={`inline-flex items-center justify-center rounded-full ${
                iconOnly
                  ? 'text-emerald-400'
                  : 'w-4 h-4 bg-white text-emerald-600 shadow-xs'
              }`}
            >
              <Check className={iconOnly ? 'w-4 h-4 stroke-[2.75]' : 'w-3 h-3 stroke-[3]'} />
            </span>
            {!iconOnly && <span>{confirmedLabel}</span>}
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center justify-center gap-1.5"
          >
            {icon}
            {!iconOnly && label && <span>{label}</span>}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.a>
  );
}

