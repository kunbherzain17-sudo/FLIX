export interface AudioLanguageMetadata {
  code: string;
  name: string;
  nativeName: string;
}

export interface AudioLanguageMention {
  language: AudioLanguageMetadata;
  index: number;
}

const ISO_639_1_CODES = `
aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy
da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu
hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb
lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om
or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw
ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh
`.trim().split(/\s+/);

const ISO_639_3_TO_1: Record<string, string> = {
  ara: 'ar', ben: 'bn', bul: 'bg', cat: 'ca', ces: 'cs', chi: 'zh', zho: 'zh',
  dan: 'da', deu: 'de', ger: 'de', ell: 'el', gre: 'el', eng: 'en', spa: 'es',
  fas: 'fa', per: 'fa', fin: 'fi', fra: 'fr', fre: 'fr', heb: 'he', hin: 'hi',
  hrv: 'hr', hun: 'hu', ind: 'id', ita: 'it', jpn: 'ja', kor: 'ko', kan: 'kn',
  mal: 'ml', mar: 'mr', msa: 'ms', may: 'ms', nld: 'nl', dut: 'nl', nor: 'no',
  pan: 'pa', pol: 'pl', por: 'pt', ron: 'ro', rum: 'ro', rus: 'ru', slk: 'sk',
  slo: 'sk', srp: 'sr', swe: 'sv', tam: 'ta', tel: 'te', tha: 'th', tur: 'tr',
  ukr: 'uk', urd: 'ur', vie: 'vi', cym: 'cy', wel: 'cy', fil: 'fil', yue: 'yue',
  cmn: 'cmn', nan: 'nan'
};

const LANGUAGE_ALIASES: Record<string, string> = {
  afrikaans: 'af',
  amharic: 'am',
  arabic: 'ar',
  bahasa: 'id',
  bangla: 'bn',
  bengali: 'bn',
  cantonese: 'yue',
  chinese: 'zh',
  dari: 'fa',
  deutsch: 'de',
  dutch: 'nl',
  english: 'en',
  farsi: 'fa',
  filipino: 'fil',
  finnish: 'fi',
  français: 'fr',
  francais: 'fr',
  german: 'de',
  greek: 'el',
  hebrew: 'he',
  hindi: 'hi',
  italiano: 'it',
  japanese: 'ja',
  korean: 'ko',
  mandarin: 'cmn',
  norsk: 'no',
  persian: 'fa',
  português: 'pt',
  portuguese: 'pt',
  punjabi: 'pa',
  russian: 'ru',
  español: 'es',
  spanish: 'es',
  swahili: 'sw',
  tagalog: 'tl',
  tamil: 'ta',
  telugu: 'te',
  thai: 'th',
  türkçe: 'tr',
  turkish: 'tr',
  ukrainian: 'uk',
  urdu: 'ur',
  vietnamese: 'vi'
};

const displayNames = new Intl.DisplayNames(['en'], { type: 'language' });
let languageEntries: Array<{ metadata: AudioLanguageMetadata; aliases: string[] }> | undefined;

function normalizeLanguageText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function createMetadata(code: string, fallbackName?: string): AudioLanguageMetadata {
  const normalizedCode = ISO_639_3_TO_1[code.toLowerCase()] || code.toLowerCase();
  const name = displayNames.of(normalizedCode) || fallbackName || normalizedCode.toUpperCase();
  let nativeName = name;
  try {
    nativeName = new Intl.DisplayNames([normalizedCode], { type: 'language' }).of(normalizedCode) || name;
  } catch {
    nativeName = name;
  }
  return { code: normalizedCode, name, nativeName };
}

function getLanguageEntries(): Array<{ metadata: AudioLanguageMetadata; aliases: string[] }> {
  if (languageEntries) return languageEntries;

  const codes = new Set([...ISO_639_1_CODES, 'cmn', 'fil', 'nan', 'yue']);
  const entries = Array.from(codes, (code) => {
    const metadata = createMetadata(code);
    let nativeName = '';
    try {
      nativeName = new Intl.DisplayNames([metadata.code], { type: 'language' }).of(metadata.code) || '';
    } catch {
      nativeName = '';
    }
    return {
      metadata,
      aliases: [metadata.name, metadata.nativeName, nativeName || '']
    };
  });

  for (const [alias, code] of Object.entries(LANGUAGE_ALIASES)) {
    const metadata = createMetadata(code, alias);
    const entry = entries.find((candidate) => candidate.metadata.code === metadata.code);
    if (entry) entry.aliases.push(alias);
    else entries.push({ metadata, aliases: [alias, metadata.name, metadata.nativeName] });
  }

  languageEntries = entries
    .map((entry) => ({
      ...entry,
      aliases: Array.from(new Set(entry.aliases.map(normalizeLanguageText).filter(Boolean)))
    }))
    .sort((left, right) => Math.max(...right.aliases.map((alias) => alias.length)) - Math.max(...left.aliases.map((alias) => alias.length)));
  return languageEntries;
}

function isUnspecifiedLanguage(value: string): boolean {
  return /^(und|qaa|mul|orig|original|original audio|default|main|audio(?:\s*\d+)?)$/i.test(value.trim());
}

export function resolveAudioLanguage(
  value: string,
  fallback?: Pick<AudioLanguageMetadata, 'code' | 'name' | 'nativeName'>
): AudioLanguageMetadata {
  const raw = value.trim();
  if (!raw || isUnspecifiedLanguage(raw)) {
    if (fallback) {
      return {
        code: fallback.code,
        name: fallback.name,
        nativeName: fallback.nativeName || fallback.name
      };
    }
    return { code: 'und', name: 'Original Audio', nativeName: 'Original Audio' };
  }

  const normalized = normalizeLanguageText(raw);
  const codeMatch = /^([a-z]{2,3})(?:[-_][a-z0-9]+)*$/i.exec(raw);
  if (codeMatch) {
    const code = ISO_639_3_TO_1[codeMatch[1].toLowerCase()] || codeMatch[1].toLowerCase();
    const known = getLanguageEntries().find((entry) => entry.metadata.code === code);
    if (known) return known.metadata;
    const displayName = displayNames.of(code);
    if (!displayName || displayName.toLowerCase() === code.toLowerCase()) {
      return { code: 'und', name: raw, nativeName: raw };
    }
    return createMetadata(code, raw);
  }

  for (const entry of getLanguageEntries()) {
    if (entry.aliases.some((alias) => ` ${normalized} `.includes(` ${alias} `))) {
      return entry.metadata;
    }
  }

  return { code: 'und', name: raw, nativeName: raw };
}

export function findAudioLanguageMentions(value: string): AudioLanguageMention[] {
  const normalized = normalizeLanguageText(value);
  if (!normalized) return [];

  const padded = ` ${normalized} `;
  const mentions = new Map<string, AudioLanguageMention>();
  for (const entry of getLanguageEntries()) {
    for (const alias of entry.aliases) {
      const index = padded.indexOf(` ${alias} `);
      if (index >= 0 && !mentions.has(entry.metadata.code)) {
        mentions.set(entry.metadata.code, { language: entry.metadata, index: Math.max(0, index - 1) });
        break;
      }
    }
  }
  return Array.from(mentions.values()).sort((left, right) => left.index - right.index);
}

export function normalizeAudioLanguageText(value: string): string {
  return normalizeLanguageText(value);
}
