import type { SubtitleCustomization } from '@/src/shared/types';

// Central server-side post-ready video retention policy (temporary 5-minute lifetime)
export const DEFAULT_POST_READY_RETENTION_SECONDS = 300;

export function getPostReadyRetentionSeconds(): number {
  if (typeof process !== 'undefined' && process.env?.POST_READY_RETENTION_SECONDS) {
    const parsed = Number(process.env.POST_READY_RETENTION_SECONDS);
    if (Number.isFinite(parsed) && parsed >= 30 && parsed <= 3600) {
      return Math.round(parsed);
    }
  }
  return DEFAULT_POST_READY_RETENTION_SECONDS;
}

// Token conversion: Rs. 249 = 10 tokens; 1 token = 5 Shorts; 1 Short = 0.2 tokens
export const INR_PER_TEN_TOKENS = 249;
export const TOKENS_PER_BUNDLE = 10;
export const MILLITOKENS_PER_TOKEN = 1000;
export const MILLITOKENS_PER_SHORT = 200; // 0.2 tokens exact integer representation
export const MIN_PURCHASE_INR = 99;
export const MAX_PURCHASE_INR = 10000;

export const DEFAULT_MAX_VIDEO_DURATION_SEC = 1800; // 30 minutes global default
export const ALLOWED_VIDEO_DURATION_LIMITS = [1800, 3600, 7200, 10800] as const;
export type AllowedVideoDurationLimitSec = (typeof ALLOWED_VIDEO_DURATION_LIMITS)[number];

export const VIDEO_DURATION_LIMIT_OPTIONS: ReadonlyArray<{
  seconds: AllowedVideoDurationLimitSec;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { seconds: 1800, label: '30 minutes', shortLabel: '30m (Default)', description: 'Standard platform cap' },
  { seconds: 3600, label: '60 minutes', shortLabel: '60m (1 hour)', description: 'Extended podcast / interview cap' },
  { seconds: 7200, label: '2 hours', shortLabel: '2 hours', description: 'Long-form stream & episode cap' },
  { seconds: 10800, label: '3 hours', shortLabel: '3 hours', description: 'Maximum extended creator cap' },
];

export function sanitizeVideoDurationLimitSec(raw: unknown): AllowedVideoDurationLimitSec {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isFinite(num)) {
    for (const allowed of ALLOWED_VIDEO_DURATION_LIMITS) {
      if (Math.round(num) === allowed) return allowed;
    }
  }
  return DEFAULT_MAX_VIDEO_DURATION_SEC;
}

export function formatDurationLimitLabel(seconds: number | null | undefined): string {
  const clean = sanitizeVideoDurationLimitSec(seconds ?? DEFAULT_MAX_VIDEO_DURATION_SEC);
  const matched = VIDEO_DURATION_LIMIT_OPTIONS.find((opt) => opt.seconds === clean);
  return matched ? matched.label : '30 minutes';
}

// Referral configuration: payout remains disabled until conflicting policy is resolved
export const REFERRAL_MAX_TOKENS = 10;
export const REFERRAL_SIGNUP_TOKENS = 5;
export const REFERRAL_FIRST_TOPUP_TOKENS = 5;

export function isReferralRewardsEnabled(): boolean {
  if (typeof process !== 'undefined' && process.env?.REFERRAL_REWARDS_ENABLED) {
    return process.env.REFERRAL_REWARDS_ENABLED.trim().toLowerCase() === 'true';
  }
  return false;
}

export function shortsToTokens(shortsCount: number): number {
  const clamped = Math.max(1, Math.min(5, Math.round(shortsCount)));
  return (clamped * MILLITOKENS_PER_SHORT) / MILLITOKENS_PER_TOKEN;
}

export function shortsToMillitokens(shortsCount: number): number {
  const clamped = Math.max(1, Math.min(5, Math.round(shortsCount)));
  return clamped * MILLITOKENS_PER_SHORT;
}

export function inrToMillitokens(amountInr: number): number {
  if (!Number.isFinite(amountInr) || amountInr <= 0) return 0;
  return Math.round((amountInr * TOKENS_PER_BUNDLE * MILLITOKENS_PER_TOKEN) / INR_PER_TEN_TOKENS);
}

export function inrToTokens(amountInr: number): number {
  return inrToMillitokens(amountInr) / MILLITOKENS_PER_TOKEN;
}

export function formatTokenCount(millitokens: number): string {
  const tokens = Math.max(0, millitokens) / MILLITOKENS_PER_TOKEN;
  const rounded2 = Math.round(tokens * 100) / 100;
  if (Math.abs(rounded2 - Math.round(rounded2)) < 1e-6) {
    return String(Math.round(rounded2));
  }
  if (Math.abs(rounded2 * 10 - Math.round(rounded2 * 10)) < 1e-6) {
    return rounded2.toFixed(1);
  }
  return rounded2.toFixed(2);
}

export interface FontOption {
  id: string;
  assName: string; // Exact font family installed inside Dockerfile.worker & local Linux
  label: string;
  tagline: string;
  previewCssFamily: string;
  sampleWeight: number;
  page: 1 | 2;
}

export const VERIFIED_SUBTITLE_FONTS: FontOption[] = [
  // Page 1 — Core Studio Fonts (Viral & Modern Display)
  {
    id: 'Bebas Neue',
    assName: 'Bebas Neue',
    label: 'Viral Impact',
    tagline: 'Tall uppercase hook headline',
    previewCssFamily: 'var(--font-bebas-neue), "Bebas Neue", sans-serif',
    sampleWeight: 400,
    page: 1,
  },
  {
    id: 'Anton',
    assName: 'Anton',
    label: 'Punchline Heavy',
    tagline: 'Ultra-bold blocky viral captions',
    previewCssFamily: 'var(--font-anton), "Anton", sans-serif',
    sampleWeight: 400,
    page: 1,
  },
  {
    id: 'Poppins',
    assName: 'Poppins',
    label: 'Modern Pop',
    tagline: 'Clean rounded studio creator style',
    previewCssFamily: 'var(--font-poppins), "Poppins", sans-serif',
    sampleWeight: 700,
    page: 1,
  },
  {
    id: 'Barlow Condensed',
    assName: 'Barlow Condensed',
    label: 'Sport Tight',
    tagline: 'High-density crisp vertical flow',
    previewCssFamily: 'var(--font-barlow-condensed), "Barlow Condensed", sans-serif',
    sampleWeight: 800,
    page: 1,
  },
  {
    id: 'Archivo Black',
    assName: 'Archivo Black',
    label: 'Street Block',
    tagline: 'Heavy wide-stance commentary bold',
    previewCssFamily: 'var(--font-archivo-black), "Archivo Black", sans-serif',
    sampleWeight: 400,
    page: 1,
  },
  {
    id: 'Bangers',
    assName: 'Bangers',
    label: 'Comic Energy',
    tagline: 'Expressive gaming & reaction style',
    previewCssFamily: 'var(--font-bangers), "Bangers", cursive',
    sampleWeight: 400,
    page: 1,
  },
  // Page 2 — Classic & Editorial Studio Fonts
  {
    id: 'DejaVu Sans',
    assName: 'DejaVu Sans',
    label: 'ClipThat Sans Bold',
    tagline: 'Clean geometric high-impact captions',
    previewCssFamily: 'var(--font-display), "DejaVu Sans", sans-serif',
    sampleWeight: 700,
    page: 2,
  },
  {
    id: 'Liberation Sans',
    assName: 'Liberation Sans',
    label: 'Studio Grotesk',
    tagline: 'Crushed modern creator clarity',
    previewCssFamily: '"Liberation Sans", Arial, sans-serif',
    sampleWeight: 700,
    page: 2,
  },
  {
    id: 'Liberation Sans Narrow',
    assName: 'Liberation Sans Narrow',
    label: 'Kinetic Condensed',
    tagline: 'Tall tight vertical hook pacing',
    previewCssFamily: '"Liberation Sans Narrow", "Arial Narrow", sans-serif',
    sampleWeight: 700,
    page: 2,
  },
  {
    id: 'Liberation Serif',
    assName: 'Liberation Serif',
    label: 'Editorial Serif',
    tagline: 'Documentary & storytelling tone',
    previewCssFamily: '"Liberation Serif", Georgia, serif',
    sampleWeight: 700,
    page: 2,
  },
  {
    id: 'DejaVu Serif',
    assName: 'DejaVu Serif',
    label: 'Classic Press',
    tagline: 'Crisp high-contrast commentary serif',
    previewCssFamily: '"DejaVu Serif", Georgia, serif',
    sampleWeight: 700,
    page: 2,
  },
  {
    id: 'JetBrains Mono',
    assName: 'JetBrains Mono',
    label: 'Creator Mono',
    tagline: 'Sharp developer & podcast transcript style',
    previewCssFamily: 'var(--font-mono), "JetBrains Mono", monospace',
    sampleWeight: 700,
    page: 2,
  },
];

export function sanitizeCaptionSelectionPage(raw: unknown): 1 | 2 {
  const num = typeof raw === 'number' ? raw : Number(raw);
  return num === 2 ? 2 : 1;
}

export function getSubtitleFontsForPage(page: 1 | 2): FontOption[] {
  return VERIFIED_SUBTITLE_FONTS.filter((f) => f.page === page);
}

export interface SubtitleColorPreset {
  name: string;
  hex: string;
}

export const SUBTITLE_COLOR_PRESETS: SubtitleColorPreset[] = [
  { name: 'Pure White', hex: '#FFFFFF' },
  { name: 'Clip Yellow', hex: '#FFD400' },
  { name: 'Crimson Red', hex: '#FF2D2D' },
  { name: 'Signal Blue', hex: '#3B82F6' },
  { name: 'Mint Lime', hex: '#4ADE80' },
  { name: 'Sunset Orange', hex: '#FF7A18' },
  { name: 'Soft Lavender', hex: '#C084FC' },
  { name: 'Warm Sand', hex: '#F4E6A1' },
];

export const SUBTITLE_OUTLINE_PRESETS: SubtitleColorPreset[] = [
  { name: 'Deep Black', hex: '#000000' },
  { name: 'Charcoal', hex: '#18181B' },
  { name: 'Navy Ink', hex: '#0F172A' },
  { name: 'Crushed White', hex: '#FFFFFF' },
];

export const DEFAULT_SUBTITLE_SETTINGS: SubtitleCustomization = {
  fontFamily: 'Bebas Neue',
  textColor: '#FFFFFF',
  outlineColor: '#000000',
  position: 'bottom',
  size: 'standard',
  bgBox: false,
  subjectTracking: true,
};

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

export function sanitizeSubtitleSettings(
  raw: Partial<SubtitleCustomization> | null | undefined
): SubtitleCustomization {
  const input = raw || {};
  const allowedFonts = new Set(VERIFIED_SUBTITLE_FONTS.map((f) => f.id));
  const fontFamily =
    typeof input.fontFamily === 'string' && allowedFonts.has(input.fontFamily.trim())
      ? input.fontFamily.trim()
      : DEFAULT_SUBTITLE_SETTINGS.fontFamily;

  const textColor = sanitizeHexColor(input.textColor, DEFAULT_SUBTITLE_SETTINGS.textColor);
  const outlineColor = sanitizeHexColor(input.outlineColor, DEFAULT_SUBTITLE_SETTINGS.outlineColor);

  const position: SubtitleCustomization['position'] =
    input.position === 'top' || input.position === 'middle' || input.position === 'bottom'
      ? input.position
      : DEFAULT_SUBTITLE_SETTINGS.position;

  const size: SubtitleCustomization['size'] =
    input.size === 'compact' || input.size === 'standard' || input.size === 'large'
      ? input.size
      : DEFAULT_SUBTITLE_SETTINGS.size;

  const bgBox = Boolean(input.bgBox);
  // Subject tracking is a core permanent feature on ClipThat
  const subjectTracking = true;

  return {
    fontFamily,
    textColor,
    outlineColor,
    position,
    size,
    bgBox,
    subjectTracking,
  };
}

export const GENERATION_STAGE_ORDER = [
  {
    id: 'initializing',
    title: 'Initializing Generation',
    description: 'Validating tokens and allocating secure worker runtime.',
  },
  {
    id: 'downloading_video',
    title: 'Fetching Video',
    description: 'Retrieving source stream and validating duration bounds.',
  },
  {
    id: 'extracting_audio',
    title: 'Extracting Audio',
    description: 'Capturing clean mono audio stream for speech analysis.',
  },
  {
    id: 'selecting_hooks',
    title: 'Identifying Best Moments',
    description: 'Analyzing pacing and narrative hooks across the timeline.',
  },
  {
    id: 'transcribing',
    title: 'Generating Subtitles',
    description: 'Syncing word-accurate timestamps across chosen Shorts.',
  },
  {
    id: 'rendering_shorts',
    title: 'Creating Shorts & Subject Tracking',
    description: 'Framing primary subject into 9:16 and rendering styled subtitles.',
  },
  {
    id: 'preparing_downloads',
    title: 'Preparing Downloads',
    description: 'Finalizing individual vertical MP4 clips.',
  },
  {
    id: 'ready',
    title: 'Video Generation Complete',
    description: 'All vertical Shorts are permanently saved and ready to download.',
  },
] as const;

export function mapPipelineStageToStepIndex(stage: string): number {
  switch (stage) {
    case 'ecs_provisioning':
    case 'booting_worker':
    case 'initializing':
    case 'awaiting_upload':
      return 0;
    case 'checking_duration':
    case 'downloading_video':
    case 'uploading_to_worker':
    case 'uploaded':
      return 1;
    case 'extracting_audio':
      return 2;
    case 'selecting_hooks':
    case 'analyzing_video':
      return 3;
    case 'transcribing':
    case 'generating_subtitles':
      return 4;
    case 'rendering_shorts':
    case 'applying_caption_styles':
      return 5;
    case 'preparing_downloads':
      return 6;
    case 'ready':
    case 'wiped':
      return 7;
    default:
      return 0;
  }
}

export function slugifyVideoTitle(title?: string | null, maxLen = 28): string {
  if (!title) return '';
  const cleaned = title
    .replace(/^Upload:\s*/i, '')
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/g, '');
  if (!cleaned || cleaned === 'youtube_video' || cleaned === 'untitled_video') {
    return '';
  }
  return cleaned;
}

export function extractClipIndex(fileName?: string | null, fallback = 1): number {
  if (typeof fileName === 'string' && fileName.trim()) {
    const shortMatch = fileName.match(/short[_-]?(\d+)/i) || fileName.match(/(\d+)/);
    if (shortMatch) {
      const parsed = Number(shortMatch[1]);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 99) {
        return Math.round(parsed);
      }
    }
  }
  return fallback;
}

export function buildUniqueShortFilename(params: {
  generationId: string;
  clipIndex?: number | string;
  originalFileName?: string;
  sourceTitle?: string | null;
  uniqueTag?: string;
}): string {
  const cleanGenId =
    (params.generationId || 'clip').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'clip';
  const parsedIdx = Number(params.clipIndex);
  const idx =
    Number.isFinite(parsedIdx) && parsedIdx >= 1
      ? Math.round(parsedIdx)
      : extractClipIndex(params.originalFileName, 1);
  const paddedIdx = String(idx).padStart(2, '0');
  return `clipthat-${cleanGenId}-short-${paddedIdx}.mp4`;
}

export function buildUniqueZipFilename(params: {
  generationId: string;
  sourceTitle?: string | null;
  uniqueTag?: string;
}): string {
  const cleanGenId =
    (params.generationId || 'clip').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'clip';
  return `clipthat-${cleanGenId}-shorts.zip`;
}

export function isAcceptedYoutubeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) {
    return false;
  }
  let vid = '';
  if (host === 'youtu.be') {
    vid = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (parsed.pathname.startsWith('/shorts/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else if (parsed.pathname.startsWith('/embed/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else if (parsed.pathname.startsWith('/live/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else {
    vid = parsed.searchParams.get('v') || '';
  }
  return /^[A-Za-z0-9_-]{11}$/.test(vid);
}


