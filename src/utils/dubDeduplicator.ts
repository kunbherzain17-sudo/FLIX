export interface DubTrackCandidate {
  id: string;
  lang: string;
  languageName: string;
  nativeName?: string;
  label: string;
  sourceType: 'hls-audio' | 'hls-dub' | 'mp4-dub' | 'provider-stream';
  streamUrl?: string;
  audioTrackIndex?: number;
  mirrorIndex?: number;
  isOriginal?: boolean;
  provider?: string;
}

const LANG_CANONICAL_MAP: Record<string, { code: string; name: string; nativeName?: string }> = {
  en: { code: 'en', name: 'English', nativeName: 'English' },
  eng: { code: 'en', name: 'English', nativeName: 'English' },
  english: { code: 'en', name: 'English', nativeName: 'English' },
  'en-us': { code: 'en', name: 'English', nativeName: 'English' },
  'en-gb': { code: 'en', name: 'English', nativeName: 'English' },
  es: { code: 'es', name: 'Spanish', nativeName: 'Español' },
  spa: { code: 'es', name: 'Spanish', nativeName: 'Español' },
  spanish: { code: 'es', name: 'Spanish', nativeName: 'Español' },
  espanol: { code: 'es', name: 'Spanish', nativeName: 'Español' },
  latino: { code: 'es', name: 'Spanish', nativeName: 'Español' },
  pt: { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  por: { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  portuguese: { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  portugues: { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  de: { code: 'de', name: 'German', nativeName: 'Deutsch' },
  deu: { code: 'de', name: 'German', nativeName: 'Deutsch' },
  ger: { code: 'de', name: 'German', nativeName: 'Deutsch' },
  german: { code: 'de', name: 'German', nativeName: 'Deutsch' },
  deutsch: { code: 'de', name: 'German', nativeName: 'Deutsch' },
  fr: { code: 'fr', name: 'French', nativeName: 'Français' },
  fra: { code: 'fr', name: 'French', nativeName: 'Français' },
  fre: { code: 'fr', name: 'French', nativeName: 'Français' },
  french: { code: 'fr', name: 'French', nativeName: 'Français' },
  francais: { code: 'fr', name: 'French', nativeName: 'Français' },
  it: { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  ita: { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  italian: { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  italiano: { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  zh: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  zho: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  chi: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  cmn: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  yue: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  chinese: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  mandarin: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  cantonese: { code: 'zh', name: 'Chinese', nativeName: '中文' },
  ja: { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  jpn: { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  japanese: { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  ru: { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  rus: { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  russian: { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  ko: { code: 'ko', name: 'Korean', nativeName: '한국어' },
  kor: { code: 'ko', name: 'Korean', nativeName: '한국어' },
  korean: { code: 'ko', name: 'Korean', nativeName: '한국어' },
  id: { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  ind: { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  indonesian: { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  bahasa: { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  ar: { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  ara: { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  arabic: { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  th: { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  tha: { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  thai: { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  tr: { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  tur: { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  turkish: { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  turkce: { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  hi: { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  hin: { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  hindi: { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  vi: { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  vie: { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  vietnamese: { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  bn: { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  ben: { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  bengali: { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  bangla: { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  ku: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  kur: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  ckb: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  kmr: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  kurdish: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  sorani: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  kurmanji: { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  kn: { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  kan: { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  kannada: { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  ml: { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  mal: { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  malayalam: { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  te: { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  tel: { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  telugu: { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  ta: { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  tam: { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  tamil: { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  pa: { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  pan: { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  punjabi: { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  ur: { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  urd: { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  urdu: { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  mr: { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  mar: { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  marathi: { code: 'mr', name: 'Marathi', nativeName: 'मराठी' }
};

export const SUPPORTED_DUB_LANGUAGES: ReadonlyArray<{
  code: string;
  name: string;
  nativeName: string;
}> = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'zh', name: 'Chinese', nativeName: '中文' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو' }
];

export function canonicalizeDubLanguage(rawLang?: string, rawName?: string): {
  code: string;
  name: string;
  nativeName?: string;
} {
  const candidates = [rawLang, rawName]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const key of candidates) {
    if (LANG_CANONICAL_MAP[key]) {
      return LANG_CANONICAL_MAP[key];
    }
    const base = key.split(/[-_\s·(]/)[0];
    if (base && LANG_CANONICAL_MAP[base]) {
      return LANG_CANONICAL_MAP[base];
    }
  }

  const fallbackCode = (rawLang || rawName || 'und').trim().toLowerCase().slice(0, 8) || 'und';
  const fallbackName = String(rawName || rawLang || 'Audio').trim() || 'Audio';
  return { code: fallbackCode, name: fallbackName };
}

function getSourceScore(track: DubTrackCandidate): number {
  let score = 0;
  if (track.streamUrl) score += 100;
  if (track.sourceType === 'hls-audio') score += 50;
  else if (track.sourceType === 'provider-stream') score += 40;
  else if (track.sourceType === 'hls-dub') score += 30;
  else if (track.sourceType === 'mp4-dub') score += 20;
  if (track.isOriginal) score += 15;
  if (track.audioTrackIndex !== undefined && track.audioTrackIndex >= 0) score += 10;
  if (track.id.startsWith('orig:')) score += 5;
  return score;
}

export function deduplicateDubTracks<T extends DubTrackCandidate>(tracks: T[]): T[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  const byCanonicalLang = new Map<string, T>();

  for (const rawTrack of tracks) {
    if (!rawTrack) continue;
    const canon = canonicalizeDubLanguage(rawTrack.lang, rawTrack.languageName);
    const normalized: T = {
      ...rawTrack,
      lang: canon.code,
      languageName: canon.name,
      nativeName: rawTrack.nativeName || canon.nativeName
    };

    const key = canon.code === 'und'
      ? `und:${(rawTrack.languageName || rawTrack.label || rawTrack.id).toLowerCase().trim()}`
      : canon.code;

    const existing = byCanonicalLang.get(key);
    if (!existing) {
      byCanonicalLang.set(key, normalized);
      continue;
    }

    const existingScore = getSourceScore(existing);
    const nextScore = getSourceScore(normalized);

    const best = nextScore > existingScore ? normalized : existing;
    const merged: T = {
      ...best,
      isOriginal: Boolean(existing.isOriginal || normalized.isOriginal),
      nativeName: best.nativeName || existing.nativeName || normalized.nativeName,
      streamUrl: best.streamUrl || existing.streamUrl || normalized.streamUrl
    };
    byCanonicalLang.set(key, merged);
  }

  // Sort Original track first, then alphabetical by display name
  return Array.from(byCanonicalLang.values()).sort((a, b) => {
    if (Boolean(a.isOriginal) !== Boolean(b.isOriginal)) {
      return a.isOriginal ? -1 : 1;
    }
    return a.languageName.localeCompare(b.languageName);
  });
}
