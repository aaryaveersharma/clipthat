import path from 'node:path';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  formatDurationLimitLabel,
} from '@/src/shared/clipthat-config';

export const ALLOWED_VIDEO_EXTENSIONS = new Set([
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

export const REJECTED_NON_VIDEO_EXTENSIONS = new Set([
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

export const MAX_UPLOAD_DURATION_SEC = DEFAULT_MAX_VIDEO_DURATION_SEC; // 30 minutes default
export const MAX_UPLOAD_SIZE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export interface UploadMetadataValidationResult {
  ok: true;
  ext: string;
}

export interface UploadMetadataValidationError {
  ok: false;
  status: number;
  detail: string;
}

/**
 * Validates file extension, MIME type, size, and optional client-reported duration
 * prior to buffering or spawning compute workers.
 */
export function validateUploadMetadata(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  clientDurationSec?: number | null;
  maxDurationSec?: number;
}): UploadMetadataValidationResult | UploadMetadataValidationError {
  const ext = path.extname(params.fileName || '').toLowerCase();
  const mime = (params.mimeType || '').trim().toLowerCase();

  if (mime.startsWith('image/') || REJECTED_NON_VIDEO_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 400,
      detail: 'Unsupported file type. Images and non-video files cannot be uploaded.',
    };
  }

  if (mime && !mime.startsWith('video/')) {
    return {
      ok: false,
      status: 400,
      detail: 'Unsupported file MIME type. Only video files are accepted.',
    };
  }

  if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !mime.startsWith('video/')) {
    return {
      ok: false,
      status: 400,
      detail: 'Unsupported video format. Please upload an .mp4, .mov, .webm, .mkv, .m4v, or .avi file.',
    };
  }

  if (params.sizeBytes <= 0) {
    return { ok: false, status: 400, detail: 'Uploaded file is empty.' };
  }

  if (params.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
    return { ok: false, status: 413, detail: 'Upload exceeds 2 GB maximum size limit.' };
  }

  const effectiveMaxDuration =
    typeof params.maxDurationSec === 'number' && params.maxDurationSec > 0
      ? params.maxDurationSec
      : MAX_UPLOAD_DURATION_SEC;

  if (
    typeof params.clientDurationSec === 'number' &&
    Number.isFinite(params.clientDurationSec) &&
    params.clientDurationSec > effectiveMaxDuration
  ) {
    return {
      ok: false,
      status: 400,
      detail: `Please upload a video ${formatDurationLimitLabel(effectiveMaxDuration)} or shorter.`,
    };
  }

  return { ok: true, ext: ext && ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4' };
}

/**
 * Checks leading container magic bytes to reject disguised non-video files (e.g. PNG/JPEG/PDF renamed to .mp4)
 * even in environments where ffprobe is unavailable.
 */
export function hasVideoContainerSignature(headerBytes: Buffer): boolean {
  if (headerBytes.length < 12) return false;

  // Reject obvious image / document signatures explicitly
  const isPng =
    headerBytes[0] === 0x89 &&
    headerBytes[1] === 0x50 &&
    headerBytes[2] === 0x4e &&
    headerBytes[3] === 0x47;
  const isJpeg = headerBytes[0] === 0xff && headerBytes[1] === 0xd8 && headerBytes[2] === 0xff;
  const isGif = headerBytes.subarray(0, 4).toString('ascii') === 'GIF8';
  const isPdf = headerBytes.subarray(0, 5).toString('ascii') === '%PDF-';
  const isWebp =
    headerBytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    headerBytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (isPng || isJpeg || isGif || isPdf || isWebp) return false;

  // ISO BMFF: MP4, MOV, M4V, 3GP ('ftyp' or 'moov' / 'mdat' / 'wide' / 'free' at offset 4)
  const box4 = headerBytes.subarray(4, 8).toString('ascii');
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(box4)) return true;

  // EBML: WebM / MKV
  if (
    headerBytes[0] === 0x1a &&
    headerBytes[1] === 0x45 &&
    headerBytes[2] === 0xdf &&
    headerBytes[3] === 0xa3
  ) {
    return true;
  }

  // AVI ('RIFF....AVI ')
  if (
    headerBytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    headerBytes.subarray(8, 12).toString('ascii') === 'AVI '
  ) {
    return true;
  }

  // Ogg / OGV ('OggS')
  if (headerBytes.subarray(0, 4).toString('ascii') === 'OggS') return true;

  // MPEG PS / TS
  if (
    headerBytes[0] === 0x00 &&
    headerBytes[1] === 0x00 &&
    headerBytes[2] === 0x01 &&
    (headerBytes[3] === 0xba || headerBytes[3] === 0xb3)
  ) {
    return true;
  }
  if (headerBytes[0] === 0x47 && headerBytes.length >= 189 && headerBytes[188] === 0x47) {
    return true;
  }

  return false;
}
