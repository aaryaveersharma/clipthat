import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  formatDurationLimitLabel,
} from '@/src/shared/clipthat-config';

export const MAX_DIRECT_UPLOAD_DURATION_SEC = DEFAULT_MAX_VIDEO_DURATION_SEC; // 30 minutes default
export const MAX_DIRECT_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

const ALLOWED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.webm',
  '.mkv',
  '.m4v',
  '.avi',
  '.mpeg',
  '.mpg',
  '.3gp',
  '.ogv',
]);

const REJECTED_NON_VIDEO_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.heic',
  '.heif',
  '.avif',
  '.ico',
  '.pdf',
  '.txt',
  '.mp3',
  '.wav',
  '.aac',
  '.m4a',
  '.ogg',
  '.flac',
]);

export interface ValidatedClientVideo {
  file: File;
  durationSec: number;
  width: number;
  height: number;
}

function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return '';
  return name.slice(dot).toLowerCase();
}

export function formatVideoDuration(seconds: number): string {
  const clean = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clean / 60);
  const secs = clean % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isLikelyVideoFile(
  file: File,
  maxDurationSec = MAX_DIRECT_UPLOAD_DURATION_SEC
): { ok: true } | { ok: false; error: string } {
  const mime = (file.type || '').trim().toLowerCase();
  const ext = getFileExt(file.name || '');

  if (mime.startsWith('image/') || REJECTED_NON_VIDEO_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Images and non-video files are not allowed. Please select a video file (${formatDurationLimitLabel(maxDurationSec)} or shorter).`,
    };
  }

  if (mime && !mime.startsWith('video/')) {
    return {
      ok: false,
      error: 'Unsupported file type. Please choose a valid video file.',
    };
  }

  if (!mime && (!ext || !ALLOWED_VIDEO_EXTENSIONS.has(ext))) {
    return {
      ok: false,
      error: 'Unsupported file type. Please select a video file (.mp4, .mov, .webm, .mkv, .m4v, .avi).',
    };
  }

  if (file.size <= 0) {
    return { ok: false, error: 'Selected video file is empty.' };
  }

  if (file.size > MAX_DIRECT_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'Video exceeds the 2 GB maximum file size limit.',
    };
  }

  return { ok: true };
}

export async function validateSelectedVideoFile(
  file: File,
  maxDurationSec = MAX_DIRECT_UPLOAD_DURATION_SEC
): Promise<ValidatedClientVideo> {
  const basic = isLikelyVideoFile(file, maxDurationSec);
  if (!basic.ok) {
    throw new Error(basic.error);
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('Video inspection is only available in the browser.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const meta = await new Promise<{ durationSec: number; width: number; height: number }>(
      (resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;

        const timeout = window.setTimeout(() => {
          cleanup();
          reject(new Error('Timed out reading video metadata. Please choose a valid video file.'));
        }, 12000);

        const cleanup = () => {
          window.clearTimeout(timeout);
          video.onloadedmetadata = null;
          video.onerror = null;
          video.removeAttribute('src');
          video.load();
        };

        video.onloadedmetadata = () => {
          const durationSec = Number(video.duration);
          const width = Number(video.videoWidth || 0);
          const height = Number(video.videoHeight || 0);
          cleanup();

          if (!Number.isFinite(durationSec) || durationSec <= 0) {
            reject(new Error('Could not determine video duration. Please choose another video file.'));
            return;
          }
          if (width <= 0 || height <= 0) {
            reject(new Error('Selected file has no video track. Please select a valid video file.'));
            return;
          }
          resolve({ durationSec, width, height });
        };

        video.onerror = () => {
          cleanup();
          reject(new Error('Unsupported or corrupted video file. Please choose a playable video.'));
        };

        video.src = objectUrl;
      }
    );

    if (meta.durationSec > maxDurationSec) {
      throw new Error(
        `Video duration (${formatVideoDuration(meta.durationSec)}) exceeds your ${formatDurationLimitLabel(maxDurationSec)} maximum limit.`
      );
    }

    return {
      file,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
