import { INR_PER_TEN_TOKENS } from '@/src/shared/clipthat-config';

export interface CurrencyContext {
  countryCode: string;
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  rateInrToLocal: number;
  decimals: number;
  isFallbackInr: boolean;
  detectionSource: 'header' | 'ip_api' | 'accept_language' | 'default';
  rateSource: 'live_er_api' | 'live_frankfurter' | 'inr_identity' | 'fallback_inr';
  rateUpdatedAt: string;
  bundlePriceInr: number;
  bundlePriceLocal: number;
}

interface CountryCurrencyMeta {
  currencyCode: string;
  locale: string;
  decimals?: number;
}

const COUNTRY_CURRENCY_MAP: Record<string, CountryCurrencyMeta> = {
  IN: { currencyCode: 'INR', locale: 'en-IN', decimals: 0 },
  US: { currencyCode: 'USD', locale: 'en-US', decimals: 2 },
  GB: { currencyCode: 'GBP', locale: 'en-GB', decimals: 2 },
  UK: { currencyCode: 'GBP', locale: 'en-GB', decimals: 2 },
  CA: { currencyCode: 'CAD', locale: 'en-CA', decimals: 2 },
  AU: { currencyCode: 'AUD', locale: 'en-AU', decimals: 2 },
  NZ: { currencyCode: 'NZD', locale: 'en-NZ', decimals: 2 },
  AE: { currencyCode: 'AED', locale: 'en-AE', decimals: 2 },
  SA: { currencyCode: 'SAR', locale: 'en-SA', decimals: 2 },
  QA: { currencyCode: 'QAR', locale: 'en-QA', decimals: 2 },
  KW: { currencyCode: 'KWD', locale: 'en-KW', decimals: 3 },
  SG: { currencyCode: 'SGD', locale: 'en-SG', decimals: 2 },
  MY: { currencyCode: 'MYR', locale: 'en-MY', decimals: 2 },
  ID: { currencyCode: 'IDR', locale: 'id-ID', decimals: 0 },
  PH: { currencyCode: 'PHP', locale: 'en-PH', decimals: 2 },
  TH: { currencyCode: 'THB', locale: 'th-TH', decimals: 2 },
  VN: { currencyCode: 'VND', locale: 'vi-VN', decimals: 0 },
  JP: { currencyCode: 'JPY', locale: 'ja-JP', decimals: 0 },
  KR: { currencyCode: 'KRW', locale: 'ko-KR', decimals: 0 },
  CN: { currencyCode: 'CNY', locale: 'zh-CN', decimals: 2 },
  HK: { currencyCode: 'HKD', locale: 'en-HK', decimals: 2 },
  TW: { currencyCode: 'TWD', locale: 'zh-TW', decimals: 0 },
  CH: { currencyCode: 'CHF', locale: 'de-CH', decimals: 2 },
  SE: { currencyCode: 'SEK', locale: 'sv-SE', decimals: 2 },
  NO: { currencyCode: 'NOK', locale: 'nb-NO', decimals: 2 },
  DK: { currencyCode: 'DKK', locale: 'da-DK', decimals: 2 },
  PL: { currencyCode: 'PLN', locale: 'pl-PL', decimals: 2 },
  TR: { currencyCode: 'TRY', locale: 'tr-TR', decimals: 2 },
  BR: { currencyCode: 'BRL', locale: 'pt-BR', decimals: 2 },
  MX: { currencyCode: 'MXN', locale: 'es-MX', decimals: 2 },
  ZA: { currencyCode: 'ZAR', locale: 'en-ZA', decimals: 2 },
  NG: { currencyCode: 'NGN', locale: 'en-NG', decimals: 0 },
  KE: { currencyCode: 'KES', locale: 'en-KE', decimals: 0 },
  EG: { currencyCode: 'EGP', locale: 'en-EG', decimals: 2 },
  PK: { currencyCode: 'PKR', locale: 'en-PK', decimals: 0 },
  BD: { currencyCode: 'BDT', locale: 'en-BD', decimals: 0 },
  LK: { currencyCode: 'LKR', locale: 'en-LK', decimals: 0 },
  NP: { currencyCode: 'NPR', locale: 'ne-NP', decimals: 0 },
  // Eurozone countries
  DE: { currencyCode: 'EUR', locale: 'de-DE', decimals: 2 },
  FR: { currencyCode: 'EUR', locale: 'fr-FR', decimals: 2 },
  ES: { currencyCode: 'EUR', locale: 'es-ES', decimals: 2 },
  IT: { currencyCode: 'EUR', locale: 'it-IT', decimals: 2 },
  NL: { currencyCode: 'EUR', locale: 'nl-NL', decimals: 2 },
  BE: { currencyCode: 'EUR', locale: 'nl-BE', decimals: 2 },
  AT: { currencyCode: 'EUR', locale: 'de-AT', decimals: 2 },
  IE: { currencyCode: 'EUR', locale: 'en-IE', decimals: 2 },
  PT: { currencyCode: 'EUR', locale: 'pt-PT', decimals: 2 },
  FI: { currencyCode: 'EUR', locale: 'fi-FI', decimals: 2 },
  GR: { currencyCode: 'EUR', locale: 'el-GR', decimals: 2 },
  SK: { currencyCode: 'EUR', locale: 'sk-SK', decimals: 2 },
  SI: { currencyCode: 'EUR', locale: 'sl-SI', decimals: 2 },
  EE: { currencyCode: 'EUR', locale: 'et-EE', decimals: 2 },
  LV: { currencyCode: 'EUR', locale: 'lv-LV', decimals: 2 },
  LT: { currencyCode: 'EUR', locale: 'lt-LT', decimals: 2 },
  LU: { currencyCode: 'EUR', locale: 'fr-LU', decimals: 2 },
  CY: { currencyCode: 'EUR', locale: 'en-CY', decimals: 2 },
  MT: { currencyCode: 'EUR', locale: 'en-MT', decimals: 2 },
  HR: { currencyCode: 'EUR', locale: 'hr-HR', decimals: 2 },
};

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

interface CachedRates {
  rates: Record<string, number>;
  source: 'live_er_api' | 'live_frankfurter';
  updatedAt: string;
  expiresAt: number;
}

interface CachedIpGeo {
  countryCode: string;
  expiresAt: number;
}

const g = globalThis as unknown as {
  __clipthatFxCache?: CachedRates;
  __clipthatIpGeoCache?: Map<string, CachedIpGeo>;
};

function getIpCache(): Map<string, CachedIpGeo> {
  if (!g.__clipthatIpGeoCache) {
    g.__clipthatIpGeoCache = new Map();
  }
  return g.__clipthatIpGeoCache;
}

function isValidIsoCountry(code: string | null | undefined): code is string {
  if (!code) return false;
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return false;
  if (['XX', 'T1', 'A1', 'A2', 'O1'].includes(upper)) return false;
  return true;
}

function isPrivateOrLocalIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.')) return true;
  if (clean.startsWith('10.') || clean.startsWith('192.168.') || clean.startsWith('169.254.')) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(clean)) return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrLocalIp(clean.slice(7));
  }
  return false;
}

function extractClientIp(headers: Headers): string | null {
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('true-client-ip'),
    headers.get('x-real-ip'),
    headers.get('x-forwarded-for')?.split(',')[0]?.trim(),
  ];
  for (const raw of candidates) {
    if (raw && !isPrivateOrLocalIp(raw)) {
      return raw.replace(/^::ffff:/i, '').trim();
    }
  }
  return null;
}

function parseCountryFromAcceptLanguage(headerVal: string | null): string | null {
  if (!headerVal) return null;
  const parts = headerVal.split(',');
  for (const part of parts) {
    const tag = part.split(';')[0]?.trim();
    if (!tag) continue;
    const match = tag.match(/^[a-z]{2,3}[-_]([A-Za-z]{2})\b/);
    if (match && isValidIsoCountry(match[1])) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function detectCountryByIp(ip: string): Promise<string | null> {
  const cache = getIpCache();
  const cached = cache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.countryCode;
  }

  // Primary lightweight public geo endpoint (non-AWS, non-Azure)
  const primary = (await fetchJsonWithTimeout(
    `https://api.country.is/${encodeURIComponent(ip)}`,
    1800
  )) as { country?: string } | null;

  if (primary && isValidIsoCountry(primary.country)) {
    const code = primary.country.toUpperCase();
    cache.set(ip, { countryCode: code, expiresAt: Date.now() + SIX_HOURS_MS });
    return code;
  }

  // Secondary fallback public geo endpoint (non-AWS, non-Azure)
  const secondary = (await fetchJsonWithTimeout(
    `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code`,
    1800
  )) as { success?: boolean; country_code?: string } | null;

  if (secondary && secondary.success !== false && isValidIsoCountry(secondary.country_code)) {
    const code = secondary.country_code.toUpperCase();
    cache.set(ip, { countryCode: code, expiresAt: Date.now() + SIX_HOURS_MS });
    return code;
  }

  return null;
}

async function getInrExchangeRates(): Promise<CachedRates | null> {
  const now = Date.now();
  if (g.__clipthatFxCache && g.__clipthatFxCache.expiresAt > now) {
    return g.__clipthatFxCache;
  }

  // Primary: Open Exchange Rates (free no-key INR base endpoint, supports ~160 currencies)
  const erData = (await fetchJsonWithTimeout(
    'https://open.er-api.com/v6/latest/INR',
    2500
  )) as { result?: string; rates?: Record<string, number> } | null;

  if (erData && erData.result === 'success' && erData.rates && typeof erData.rates.USD === 'number') {
    const entry: CachedRates = {
      rates: { ...erData.rates, INR: 1 },
      source: 'live_er_api',
      updatedAt: new Date().toISOString(),
      expiresAt: now + SIX_HOURS_MS,
    };
    g.__clipthatFxCache = entry;
    return entry;
  }

  // Secondary: Frankfurter (ECB rates)
  const frankData = (await fetchJsonWithTimeout(
    'https://api.frankfurter.app/latest?from=INR',
    2500
  )) as { rates?: Record<string, number> } | null;

  if (frankData && frankData.rates && typeof frankData.rates.USD === 'number') {
    const entry: CachedRates = {
      rates: { ...frankData.rates, INR: 1 },
      source: 'live_frankfurter',
      updatedAt: new Date().toISOString(),
      expiresAt: now + SIX_HOURS_MS,
    };
    g.__clipthatFxCache = entry;
    return entry;
  }

  // Return stale cache if upstream temporarily throttles
  if (g.__clipthatFxCache) {
    return g.__clipthatFxCache;
  }

  return null;
}

export function resolveCurrencySymbol(currencyCode: string, locale: string): string {
  if (currencyCode === 'INR') return '₹';
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(1);
    const sym = parts.find((p) => p.type === 'currency')?.value;
    if (sym) return sym;
  } catch {
    // fallback below
  }
  return currencyCode;
}

export function convertInrToLocal(amountInr: number, rateInrToLocal: number, decimals = 2): number {
  const factor = 10 ** Math.max(0, Math.min(3, decimals));
  return Math.round(amountInr * rateInrToLocal * factor) / factor;
}

export function convertLocalToInr(amountLocal: number, rateInrToLocal: number): number {
  if (!Number.isFinite(amountLocal) || amountLocal <= 0 || !Number.isFinite(rateInrToLocal) || rateInrToLocal <= 0) {
    return 0;
  }
  return Math.round(amountLocal / rateInrToLocal);
}

export function formatCurrencyAmount(
  amount: number,
  currencyCode: string,
  locale = 'en-US',
  decimals?: number
): string {
  const cleanDecimals = typeof decimals === 'number' ? decimals : currencyCode === 'INR' ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: cleanDecimals,
      maximumFractionDigits: cleanDecimals,
    }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toFixed(cleanDecimals)}`;
  }
}

export async function resolveCurrencyContext(headers: Headers): Promise<CurrencyContext> {
  let countryCode: string | null = null;
  let detectionSource: CurrencyContext['detectionSource'] = 'default';

  const headerCountryCandidates = [
    headers.get('cf-ipcountry'),
    headers.get('x-vercel-ip-country'),
    headers.get('x-country-code'),
    headers.get('x-geo-country'),
    headers.get('x-appengine-country'),
  ];
  for (const cand of headerCountryCandidates) {
    if (isValidIsoCountry(cand)) {
      countryCode = cand.toUpperCase();
      detectionSource = 'header';
      break;
    }
  }

  if (!countryCode) {
    const clientIp = extractClientIp(headers);
    if (clientIp) {
      const ipCountry = await detectCountryByIp(clientIp);
      if (ipCountry) {
        countryCode = ipCountry;
        detectionSource = 'ip_api';
      }
    }
  }

  if (!countryCode) {
    const langCountry = parseCountryFromAcceptLanguage(headers.get('accept-language'));
    if (langCountry) {
      countryCode = langCountry;
      detectionSource = 'accept_language';
    }
  }

  if (!countryCode) {
    countryCode = 'IN';
    detectionSource = 'default';
  }

  const meta = COUNTRY_CURRENCY_MAP[countryCode] ?? {
    currencyCode: 'USD',
    locale: 'en-US',
    decimals: 2,
  };

  if (meta.currencyCode === 'INR') {
    return {
      countryCode: 'IN',
      currencyCode: 'INR',
      currencySymbol: '₹',
      locale: 'en-IN',
      rateInrToLocal: 1,
      decimals: 0,
      isFallbackInr: false,
      detectionSource,
      rateSource: 'inr_identity',
      rateUpdatedAt: new Date().toISOString(),
      bundlePriceInr: INR_PER_TEN_TOKENS,
      bundlePriceLocal: INR_PER_TEN_TOKENS,
    };
  }

  const fx = await getInrExchangeRates();
  const rate = fx?.rates?.[meta.currencyCode];
  if (!fx || typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    // Graceful fallback to INR if currency conversion service is temporarily unreachable
    return {
      countryCode,
      currencyCode: 'INR',
      currencySymbol: '₹',
      locale: 'en-IN',
      rateInrToLocal: 1,
      decimals: 0,
      isFallbackInr: true,
      detectionSource,
      rateSource: 'fallback_inr',
      rateUpdatedAt: new Date().toISOString(),
      bundlePriceInr: INR_PER_TEN_TOKENS,
      bundlePriceLocal: INR_PER_TEN_TOKENS,
    };
  }

  const decimals = meta.decimals ?? 2;
  const bundlePriceLocal = convertInrToLocal(INR_PER_TEN_TOKENS, rate, decimals);

  return {
    countryCode,
    currencyCode: meta.currencyCode,
    currencySymbol: resolveCurrencySymbol(meta.currencyCode, meta.locale),
    locale: meta.locale,
    rateInrToLocal: rate,
    decimals,
    isFallbackInr: false,
    detectionSource,
    rateSource: fx.source,
    rateUpdatedAt: fx.updatedAt,
    bundlePriceInr: INR_PER_TEN_TOKENS,
    bundlePriceLocal,
  };
}
