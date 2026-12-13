import { getCachedTranslation, setCachedTranslation, getCachedTranslationSync } from './i18n/cache';
import { getTargetLanguage } from './i18n/settings';
import type { LanguageCode } from './i18n/constants';
import {
  getOfflineTranslation,
  setOfflineTranslation,
  getWordCandidateLemmas,
} from '@/lib/dictionary/offline-dict';
import {
  getCachedSentence,
  setCachedSentence,
} from '@/lib/translation/sentence-cache';

export type TranslationSource =
  | 'offline_dict'
  | 'google_chrome'
  | 'google_gtx'
  | 'google_at'
  | 'lingva'
  | 'mymemory'
  | 'libretranslate';

export interface TranslationResult {
  source: string;
  translated: string;
  provider: TranslationSource;
}

const MAX_QUERY_LENGTH = 1000;
const FAST_TIMEOUT_MS = 1500;

const VERIFIED_LOAN_WORDS = new Set([
  'pilot',
  'alibi',
  'hotel',
  'radio',
  'taxi',
  'metro',
  'bank',
  'park',
  'virus',
  'tennis',
  'plan',
  'doctor',
  'doktor',
  'restaurant',
  'restoran',
  'sport',
  'internet',
  'film',
  'kino',
  'cafe',
  'kafe',
  'museum',
  'muzey',
  'theater',
  'teatr',
  'bus',
  'avtobus',
  'golf',
  'qolf',
  'boxing',
  'boks',
  'football',
  'futbol',
  'basketball',
  'basketbol',
  'volleyball',
  'voleybol',
  'stadium',
  'stadion',
  'olympics',
  'olimpiada',
  'energy',
  'enerji',
  'information',
  'informasiya',
  'technology',
  'texnologiya',
]);

function isValidTranslation(text: string, translated: string): boolean {
  if (!translated) return false;
  const cleanSource = text.trim().toLowerCase();
  const cleanTarget = translated.trim().toLowerCase();
  if (looksLikeError(translated)) return false;

  // Genuine translation into a different word
  if (cleanSource !== cleanTarget) return true;

  // If identical, only accept if verified loan word! Prepositions like "in" must NOT be accepted if identical!
  return VERIFIED_LOAN_WORDS.has(cleanSource);
}

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';

const LINGVA_INSTANCES = [
  'https://lingva.ml',
  'https://lingva.lunar.icu',
];

const LIBRETRANSLATE_INSTANCES = [
  'https://translate.terraprint.co',
  'https://libretranslate.de',
];

// Cloudflare AI Worker Gateway (Free Tier: 10,000 Neural Translations/day)
const CLOUDFLARE_AI_GATEWAY = 'https://api.cloudflare.com/client/v4/accounts';

interface MyMemoryResponse {
  responseData?: { translatedText?: string };
  responseStatus?: number;
}

interface LibreTranslateResponse {
  translatedText?: string;
  error?: string;
}

interface LingvaResponse {
  translation?: string;
  error?: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race<T | null>([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function looksLikeError(text: string): boolean {
  if (!text) return true;
  const upper = text.toUpperCase();
  return (
    upper.startsWith('MYMEMORY') ||
    upper.startsWith('WARNING') ||
    upper.startsWith('PLEASE') ||
    upper.includes('QUERY LENGTH LIMIT EXCEEDED') ||
    upper.includes('TOO MANY REQUESTS') ||
    upper.includes('SORRY...')
  );
}

// 1. Google Chrome Dictionary Client (Limitsiz, yüksək sürət)
async function tryGoogleChromeDict(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  try {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(
      sourceLang,
    )}&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent(text)}`;

    const response = await withTimeout(
      fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
        },
      }),
      FAST_TIMEOUT_MS,
    );

    if (!response || !response.ok) return null;
    const data = await response.json();

    let translated = '';
    if (Array.isArray(data)) {
      if (typeof data[0] === 'string') {
        translated = data[0].trim();
      } else if (Array.isArray(data[0]) && typeof data[0][0] === 'string') {
        translated = data[0][0].trim();
      }
    }

    if (translated && !looksLikeError(translated)) {
      return { source: text, translated, provider: 'google_chrome' };
    }
  } catch {}
  return null;
}

// 2. Google Translate Mobile Client Engine (Limitsiz, yüksək dayanıqlılıq və sürət)
async function tryGoogleAtSingle(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  try {
    const url = `https://translate.google.com/translate_a/single?client=at&sl=${encodeURIComponent(
      sourceLang,
    )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;

    const response = await withTimeout(
      fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
        },
      }),
      FAST_TIMEOUT_MS,
    );

    if (!response || !response.ok) return null;
    const data = await response.json();

    if (Array.isArray(data) && Array.isArray(data[0])) {
      const translated = data[0]
        .map((item: any) => (item && item[0] ? item[0] : ''))
        .join('')
        .trim();

      if (translated && !looksLikeError(translated)) {
        return { source: text, translated, provider: 'google_gtx' };
      }
    }
  } catch {}
  return null;
}

// Per-provider smart circuit breaker (0% Supabase load — 100% free distributed client-side engines)
const PROVIDER_COOLDOWN_MS = 3 * 60 * 1000;
const providerCooldownUntil: Record<string, number> = {};

function isProviderHealthy(key: string): boolean {
  return Date.now() >= (providerCooldownUntil[key] || 0);
}

function markProviderCooldown(key: string): void {
  providerCooldownUntil[key] = Date.now() + PROVIDER_COOLDOWN_MS;
}

const LINGVA_MIRRORS = [
  'https://lingva.ml',
  'https://lingva.lunar.icu',
  'https://translate.plausibility.cloud',
];

// 2b. Google GTX Free Client (Distributed per user IP, very high uptime)
async function tryGoogleGtx(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  if (!isProviderHealthy('google_gtx')) return null;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sourceLang,
    )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;

    const response = await withTimeout(fetch(url), FAST_TIMEOUT_MS);
    if (!response) return null;
    if (response.status === 429 || response.status === 403) {
      markProviderCooldown('google_gtx');
      return null;
    }
    if (!response.ok) return null;
    const data = await response.json();
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const translated = data[0]
        .map((item: any) => (item && item[0] ? item[0] : ''))
        .join('')
        .trim();
      if (translated && !looksLikeError(translated)) {
        return { source: text, translated, provider: 'google_gtx' };
      }
    }
  } catch {}
  return null;
}

// 3. Lingva Open-Source Free Mirror Cluster (No API key, rotating public instances)
async function tryLingvaCluster(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  for (const base of LINGVA_MIRRORS) {
    if (!isProviderHealthy(base)) continue;
    try {
      const url = `${base}/api/v1/${encodeURIComponent(sourceLang)}/${encodeURIComponent(
        targetLang,
      )}/${encodeURIComponent(text)}`;
      const response = await withTimeout(fetch(url), FAST_TIMEOUT_MS);
      if (!response) {
        markProviderCooldown(base);
        continue;
      }
      if (response.status === 429 || response.status === 403 || response.status >= 500) {
        markProviderCooldown(base);
        continue;
      }
      if (!response.ok) continue;
      const data = (await response.json()) as LingvaResponse;
      const translated = data?.translation?.trim();
      if (translated && !looksLikeError(translated)) {
        return { source: text, translated, provider: 'lingva' };
      }
    } catch {
      markProviderCooldown(base);
    }
  }
  return null;
}

// 4. MyMemory Free Public Client (5,000 chars/day FREE per user IP — no shared bottleneck)
async function tryMyMemory(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  if (!isProviderHealthy('mymemory')) return null;
  try {
    const params = new URLSearchParams({
      q: text,
      langpair: `${sourceLang}|${targetLang}`,
    });

    const response = await withTimeout(
      fetch(`${MYMEMORY_ENDPOINT}?${params.toString()}`),
      1500,
    );

    if (!response) return null;
    if (response.status === 429 || response.status === 403) {
      markProviderCooldown('mymemory');
      return null;
    }
    if (!response.ok) return null;
    const data = (await response.json()) as MyMemoryResponse;
    const translated = data.responseData?.translatedText?.trim();

    if (!translated || data.responseStatus === 403 || data.responseStatus === 429 || looksLikeError(translated)) {
      if (data.responseStatus === 429 || data.responseStatus === 403) {
        markProviderCooldown('mymemory');
      }
      return null;
    }

    return { source: text, translated, provider: 'mymemory' };
  } catch {
    return null;
  }
}

// 5. LibreTranslate / Argos Open-Source Free Mirror (Last-resort fallback)
async function tryLibreTranslate(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  if (!isProviderHealthy('libretranslate')) return null;
  try {
    const response = await withTimeout(
      fetch('https://translate.argosopentech.com/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: text, source: sourceLang, target: targetLang, format: 'text' }),
      }),
      2000,
    );
    if (!response || !response.ok) {
      markProviderCooldown('libretranslate');
      return null;
    }
    const data = (await response.json()) as LibreTranslateResponse;
    const translated = data?.translatedText?.trim();
    if (translated && !looksLikeError(translated)) {
      return { source: text, translated, provider: 'libretranslate' };
    }
  } catch {
    markProviderCooldown('libretranslate');
  }
  return null;
}

async function tryTranslatePipeline(
  text: string,
  sourceLang: string,
  targetLang: string,
): Promise<TranslationResult | null> {
  const isWord = !text.includes(' ');

  // 1. Parallel fast race across top 2 free Google endpoints (sub-200ms, distributed user IP, 0 backend cost)
  const [chromeRes, gtxRes] = await Promise.all([
    isProviderHealthy('google_chrome') ? tryGoogleChromeDict(text, sourceLang, targetLang) : Promise.resolve(null),
    tryGoogleGtx(text, sourceLang, targetLang),
  ]);

  if (chromeRes && isValidTranslation(text, chromeRes.translated)) {
    return chromeRes;
  }
  if (gtxRes && isValidTranslation(text, gtxRes.translated)) {
    return gtxRes;
  }

  // 2. Secondary Google Mobile endpoint
  if (isProviderHealthy('google_at')) {
    const atRes = await tryGoogleAtSingle(text, sourceLang, targetLang);
    if (atRes && isValidTranslation(text, atRes.translated)) {
      return atRes;
    }
  }

  // 3. Lemma lookup in local offline dictionary & fast free endpoint
  if (isWord && text.length > 2) {
    const lemmas = getWordCandidateLemmas(text);
    for (const lemma of lemmas) {
      if (lemma.toLowerCase() === text.toLowerCase()) continue;
      const offlineLemma = getOfflineTranslation(lemma, targetLang as LanguageCode);
      if (offlineLemma && isValidTranslation(text, offlineLemma)) {
        return { source: text, translated: offlineLemma, provider: 'offline_dict' };
      }
      const lemmaRes = await tryGoogleGtx(lemma, sourceLang, targetLang);
      if (lemmaRes && isValidTranslation(text, lemmaRes.translated)) {
        return { source: text, translated: lemmaRes.translated, provider: 'google_gtx' };
      }
    }
  }

  // 4. Free open-source Lingva mirror cluster
  const lingvaRes = await tryLingvaCluster(text, sourceLang, targetLang);
  if (lingvaRes && isValidTranslation(text, lingvaRes.translated)) {
    return lingvaRes;
  }

  // 5. Free per-IP MyMemory API
  const myMemory = await tryMyMemory(text, sourceLang, targetLang);
  if (myMemory && isValidTranslation(text, myMemory.translated)) {
    return myMemory;
  }

  // 6. Free open-source LibreTranslate fallback
  const libreRes = await tryLibreTranslate(text, sourceLang, targetLang);
  if (libreRes && isValidTranslation(text, libreRes.translated)) {
    return libreRes;
  }

  return null;
}

export async function translateWord(
  text: string,
  targetLangParam?: LanguageCode | string,
  sourceLang = 'en',
): Promise<TranslationResult | null> {
  const cleaned = text.trim().slice(0, MAX_QUERY_LENGTH);
  if (!cleaned) return null;

  const targetLang = ((targetLangParam || (await getTargetLanguage())) as LanguageCode) || 'az';

  // 1. Check Offline Base Dictionary (0ms, 100% Offline, Zero Network)
  if (!cleaned.includes(' ')) {
    const offlineMatch = getOfflineTranslation(cleaned, targetLang);
    if (offlineMatch) {
      return {
        source: cleaned,
        translated: offlineMatch,
        provider: 'offline_dict',
      };
    }
  }

  // 2. Check Sentence/Word Runtime Cache
  if (cleaned.includes(' ')) {
    const cachedSentence = await getCachedSentence(cleaned, targetLang);
    if (cachedSentence) {
      return {
        source: cleaned,
        translated: cachedSentence,
        provider: 'offline_dict',
      };
    }
  } else {
    const cachedWord = await getCachedTranslation<TranslationResult>(cleaned, targetLang);
    if (cachedWord && cachedWord.translated) {
      return cachedWord;
    }
  }

  // 3. Online Multilevel Pipeline
  const result = await tryTranslatePipeline(cleaned, sourceLang, targetLang);
  if (result && result.translated) {
    if (cleaned.includes(' ')) {
      await setCachedSentence(cleaned, targetLang, result.translated);
    } else {
      await setCachedTranslation(cleaned, targetLang, result);
      setOfflineTranslation(cleaned, targetLang, result.translated);
    }
    return result;
  }
  return null;
}

export async function translateToLanguage(
  text: string,
  targetLang: LanguageCode | string,
  sourceLang = 'en',
): Promise<TranslationResult | null> {
  return translateWord(text, targetLang as LanguageCode, sourceLang);
}
