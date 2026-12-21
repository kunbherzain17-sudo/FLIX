import express from 'express';
import compression from 'compression';
import { createDecipheriv, createHash, randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { getDistinctHlsVariants } from './src/utils/mediaPlaybackIntegrity';
import {
  buildSegmentReadAheadMap,
  isPoisonedDummySegment,
  resolveHlsUpstreamTimeoutMs,
  resolveM3u8CacheTtlMs,
  SegmentPrefetchLink
} from './src/utils/hlsPrefetch';
import {
  isPreviewOrShortClipUrl,
  sumM3u8DurationSeconds,
  isVodDurationValid,
  filterAndSortMasterVariants,
  resolveTrackLangSafely,
  inferSourceTagFromUrl,
  rankVidQueenCandidates,
  buildQualitySourceOptions,
  inferHeightFromStreamUrl,
  UpstreamHostHealthTracker,
  QualitySourceMap,
  VidQueenCandidate
} from './src/utils/vidqueenEngine';
import { MOCK_MEDIA_CATALOG } from './src/data/mockCatalog';
import { SOUTH_ASIA_CATALOG } from './src/data/southAsiaCatalog';
import { KDRAMA_CATALOG } from './src/data/kdramaCatalog';
import { deduplicateDubTracks } from './src/utils/dubDeduplicator';
import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SEO_CATEGORY_PATHS,
  SitemapCatalogEntry
} from './src/utils/seoHelpers';

process.env.DISABLE_HMR = 'true';

process.on('uncaughtException', (err) => {
  console.error('[Stardusty Server Uncaught Exception]:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Stardusty Server Unhandled Rejection]:', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TMDB_API_KEYS: readonly string[] = [
  ...(process.env.VITE_TMDB_API_KEY ? [process.env.VITE_TMDB_API_KEY] : []),
  '8265bd1679663a7ea12ac168da84d2e8',
  'e9e9d8da18ae29fc430845952232787c'
];

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UPSTREAM_PLAYER_ORIGIN = 'https://stellarconductornexus.com';
const VIDSPARK_ORIGIN = 'https://cdn.vidspark.to';
const VIDROCK_ORIGIN = 'https://vidrock.net';
const MOVIESAPI_ORIGIN = 'https://moviesapi.to';
let activePlayerOrigin = UPSTREAM_PLAYER_ORIGIN;
let cachedVidSparkKey = 'f3b72e73c80c9a996574379798703796a1936efa3516a7105cb0e43048b46b5a';
let vidSparkKeyFetchedAt = 0;
let cachedMoviesApiKey = '3a67e8866ae1d2bb9e81fe7f73315a56eb3bdf5e3e755c7554c8be6910aa6b13';
let moviesApiKeyFetchedAt = 0;
let cachedVidRockKey =
  process.env.VIDROCK_DECRYPT_KEY ||
  '7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f';
let vidRockKeyFetchedAt = 0;

// Preload hls.min.js from local node_modules so /api/embed never depends on external cdn.jsdelivr.net
let hlsMinJsBuffer: Buffer | null = null;
try {
  const hlsPath = path.join(__dirname, 'node_modules', 'hls.js', 'dist', 'hls.min.js');
  if (fs.existsSync(hlsPath)) {
    hlsMinJsBuffer = fs.readFileSync(hlsPath);
  }
} catch {
  hlsMinJsBuffer = null;
}

// Cache compiled WebAssembly ChaCha20 modules by 5-minute window key
const wasmModuleCache = new Map<string, WebAssembly.Module>();

// Cache per-host /generate.php tokens (valid for 4 hours, refresh every 15 mins)
const hostTokenCache = new Map<string, { token: string; timestamp: number }>();

export interface ResolvedSubtitleTrack {
  label: string;
  lang: string;
  url: string;
}

export interface ResolvedDubTrack {
  id: string;
  lang: string;
  languageName: string;
  nativeName?: string;
  label: string;
  sourceType: 'hls-audio' | 'provider-stream' | 'hls-dub' | 'mp4-dub';
  streamUrl?: string;
  audioTrackIndex?: number;
  mirrorIndex?: number;
  isOriginal?: boolean;
  provider?: string;
}

interface DubLanguageDef {
  code: string;
  name: string;
  nativeName: string;
  dmKeywords: string[];
  dmLangCodes: string[];
  archiveKeywords: string[];
  titleMarkers: RegExp;
}

const DUB_LANGUAGE_CATALOG: DubLanguageDef[] = [
  {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    dmKeywords: ['Hindi dubbed', 'in Hindi', 'Hindi'],
    dmLangCodes: ['hi', 'in'],
    archiveKeywords: ['hindi dubbed', 'hindi'],
    titleMarkers: /\b(hindi|hin|हिन्दी|हिंदी|bollywood)\b/i
  },
  {
    code: 'ur',
    name: 'Urdu',
    nativeName: 'اردو',
    dmKeywords: ['Urdu dubbed', 'in Urdu', 'Urdu'],
    dmLangCodes: ['ur', 'pk'],
    archiveKeywords: ['urdu dubbed', 'urdu'],
    titleMarkers: /\b(urdu|urd|اردو)\b/i
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    dmKeywords: ['English dubbed', 'English dub', 'English'],
    dmLangCodes: ['en'],
    archiveKeywords: ['english dubbed', 'english'],
    titleMarkers: /\b(english|eng dub|english dub)\b/i
  },
  {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    dmKeywords: ['VF', 'French dubbed', 'Français'],
    dmLangCodes: ['fr'],
    archiveKeywords: ['french', 'français', 'vf'],
    titleMarkers: /\b(french|français|francais|vf|vostfr|version française)\b/i
  },
  {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    dmKeywords: ['Español Latino', 'Castellano', 'Spanish'],
    dmLangCodes: ['es'],
    archiveKeywords: ['spanish', 'español', 'latino'],
    titleMarkers: /\b(spanish|español|espanol|latino|castellano|esp)\b/i
  },
  {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    dmKeywords: ['Deutsch', 'German'],
    dmLangCodes: ['de'],
    archiveKeywords: ['german', 'deutsch'],
    titleMarkers: /\b(german|deutsch|ger)\b/i
  },
  {
    code: 'pt',
    name: 'Portuguese',
    nativeName: 'Português',
    dmKeywords: ['Dublado', 'Português'],
    dmLangCodes: ['pt'],
    archiveKeywords: ['portuguese', 'dublado', 'português'],
    titleMarkers: /\b(portuguese|português|portugues|dublado|pt-br)\b/i
  },
  {
    code: 'it',
    name: 'Italian',
    nativeName: 'Italiano',
    dmKeywords: ['Italiano', 'Italian'],
    dmLangCodes: ['it'],
    archiveKeywords: ['italian', 'italiano'],
    titleMarkers: /\b(italian|italiano|ita)\b/i
  },
  {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    dmKeywords: ['Arabic', 'مدبلج'],
    dmLangCodes: ['ar'],
    archiveKeywords: ['arabic', 'مدبلج'],
    titleMarkers: /\b(arabic|ara|مدبلج|مترجم)\b/i
  },
  {
    code: 'tr',
    name: 'Turkish',
    nativeName: 'Türkçe',
    dmKeywords: ['Türkçe Dublaj', 'Turkish'],
    dmLangCodes: ['tr'],
    archiveKeywords: ['turkish', 'türkçe', 'dublaj'],
    titleMarkers: /\b(turkish|türkçe|turkce|dublaj)\b/i
  },
  {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    dmKeywords: ['Japanese', 'Raw'],
    dmLangCodes: ['ja'],
    archiveKeywords: ['japanese'],
    titleMarkers: /\b(japanese|jpn)\b/i
  },
  {
    code: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    dmKeywords: ['Korean'],
    dmLangCodes: ['ko'],
    archiveKeywords: ['korean'],
    titleMarkers: /\b(korean|kor)\b/i
  },
  {
    code: 'ta',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    dmKeywords: ['Tamil dubbed', 'Tamil'],
    dmLangCodes: ['ta'],
    archiveKeywords: ['tamil dubbed', 'tamil'],
    titleMarkers: /\b(tamil|tam)\b/i
  },
  {
    code: 'te',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    dmKeywords: ['Telugu dubbed', 'Telugu'],
    dmLangCodes: ['te'],
    archiveKeywords: ['telugu dubbed', 'telugu'],
    titleMarkers: /\b(telugu|tel)\b/i
  },
  {
    code: 'bn',
    name: 'Bengali',
    nativeName: 'বাংলা',
    dmKeywords: ['Bangla dubbed', 'Bengali'],
    dmLangCodes: ['bn'],
    archiveKeywords: ['bengali', 'bangla'],
    titleMarkers: /\b(bengali|bangla)\b/i
  },
  {
    code: 'pa',
    name: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    dmKeywords: ['Punjabi dubbed', 'Punjabi'],
    dmLangCodes: ['pa'],
    archiveKeywords: ['punjabi'],
    titleMarkers: /\b(punjabi)\b/i
  },
  {
    code: 'id',
    name: 'Indonesian',
    nativeName: 'Bahasa Indonesia',
    dmKeywords: ['Bahasa Indonesia', 'Indonesian'],
    dmLangCodes: ['id'],
    archiveKeywords: ['indonesian'],
    titleMarkers: /\b(indonesian|bahasa|indo)\b/i
  },
  {
    code: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    dmKeywords: ['Russian', 'На русском'],
    dmLangCodes: ['ru'],
    archiveKeywords: ['russian'],
    titleMarkers: /\b(russian|rus|озвучка)\b/i
  },
  {
    code: 'kn',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    dmKeywords: ['Kannada dubbed', 'Kannada'],
    dmLangCodes: ['kn'],
    archiveKeywords: ['kannada'],
    titleMarkers: /\b(kannada|kan)\b/i
  },
  {
    code: 'ml',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    dmKeywords: ['Malayalam dubbed', 'Malayalam'],
    dmLangCodes: ['ml'],
    archiveKeywords: ['malayalam'],
    titleMarkers: /\b(malayalam|mal)\b/i
  },
  {
    code: 'mr',
    name: 'Marathi',
    nativeName: 'मराठी',
    dmKeywords: ['Marathi dubbed', 'Marathi'],
    dmLangCodes: ['mr'],
    archiveKeywords: ['marathi'],
    titleMarkers: /\b(marathi|mar)\b/i
  },
  {
    code: 'zh',
    name: 'Chinese',
    nativeName: '中文',
    dmKeywords: ['Mandarin dubbed', 'Chinese dubbed', 'Chinese'],
    dmLangCodes: ['zh'],
    archiveKeywords: ['chinese', 'mandarin', 'cantonese'],
    titleMarkers: /\b(chinese|mandarin|cantonese|zho|cmn|chi)\b/i
  },
  {
    code: 'th',
    name: 'Thai',
    nativeName: 'ไทย',
    dmKeywords: ['Thai dubbed', 'พากย์ไทย', 'Thai'],
    dmLangCodes: ['th'],
    archiveKeywords: ['thai dubbed', 'thai'],
    titleMarkers: /\b(thai|tha|พากย์ไทย)\b/i
  },
  {
    code: 'vi',
    name: 'Vietnamese',
    nativeName: 'Tiếng Việt',
    dmKeywords: ['Thuyết minh', 'Lồng tiếng', 'Vietnamese'],
    dmLangCodes: ['vi'],
    archiveKeywords: ['vietnamese', 'thuyết minh', 'lồng tiếng'],
    titleMarkers: /\b(vietnamese|vie|thuyet minh|long tieng)\b/i
  },
  {
    code: 'ku',
    name: 'Kurdish',
    nativeName: 'Kurdî',
    dmKeywords: ['Kurdish dubbed', 'Kurdish', 'دۆبلاژکراو'],
    dmLangCodes: ['ku'],
    archiveKeywords: ['kurdish', 'sorani', 'kurmanji'],
    titleMarkers: /\b(kurdish|kurd|sorani|kurmanji|ckb|kmr|دۆبلاژکراو)\b/i
  },
  {
    code: 'gu',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    dmKeywords: ['Gujarati dubbed', 'Gujarati'],
    dmLangCodes: ['gu'],
    archiveKeywords: ['gujarati'],
    titleMarkers: /\b(gujarati|guj|ગુજરાતી)\b/i
  },
  {
    code: 'ms',
    name: 'Malay',
    nativeName: 'Bahasa Melayu',
    dmKeywords: ['Malay dubbed', 'Bahasa Melayu'],
    dmLangCodes: ['ms'],
    archiveKeywords: ['malay', 'melayu'],
    titleMarkers: /\b(malay|melayu|msa)\b/i
  },
  {
    code: 'tl',
    name: 'Filipino',
    nativeName: 'Wikang Tagalog',
    dmKeywords: ['Tagalog dubbed', 'Filipino dubbed', 'Tagalog'],
    dmLangCodes: ['tl'],
    archiveKeywords: ['tagalog', 'filipino'],
    titleMarkers: /\b(tagalog|filipino|tgl|fil)\b/i
  },
  {
    code: 'fa',
    name: 'Persian',
    nativeName: 'فارسی',
    dmKeywords: ['Persian dubbed', 'Farsi dubbed', 'دوبله فارسی'],
    dmLangCodes: ['fa'],
    archiveKeywords: ['persian', 'farsi'],
    titleMarkers: /\b(persian|farsi|fas|دوبله|فارسی)\b/i
  },
  {
    code: 'ps',
    name: 'Pashto',
    nativeName: 'پښتو',
    dmKeywords: ['Pashto dubbed', 'Pashto'],
    dmLangCodes: ['ps'],
    archiveKeywords: ['pashto'],
    titleMarkers: /\b(pashto|pus|پښتو)\b/i
  },
  {
    code: 'pl',
    name: 'Polish',
    nativeName: 'Polski',
    dmKeywords: ['Polish dubbed', 'Polski dubbing', 'Lektor PL'],
    dmLangCodes: ['pl'],
    archiveKeywords: ['polish', 'polski', 'lektor'],
    titleMarkers: /\b(polish|polski|lektor|pol)\b/i
  },
  {
    code: 'nl',
    name: 'Dutch',
    nativeName: 'Nederlands',
    dmKeywords: ['Nederlands gesproken', 'Dutch dubbed'],
    dmLangCodes: ['nl'],
    archiveKeywords: ['dutch', 'nederlands'],
    titleMarkers: /\b(dutch|nederlands|vlaams|nld)\b/i
  },
  {
    code: 'sv',
    name: 'Swedish',
    nativeName: 'Svenska',
    dmKeywords: ['Svenskt tal', 'Swedish dubbed'],
    dmLangCodes: ['sv'],
    archiveKeywords: ['swedish', 'svenska'],
    titleMarkers: /\b(swedish|svenska|swe)\b/i
  },
  {
    code: 'no',
    name: 'Norwegian',
    nativeName: 'Norsk',
    dmKeywords: ['Norsk tale', 'Norwegian dubbed'],
    dmLangCodes: ['no'],
    archiveKeywords: ['norwegian', 'norsk'],
    titleMarkers: /\b(norwegian|norsk|nor)\b/i
  },
  {
    code: 'da',
    name: 'Danish',
    nativeName: 'Dansk',
    dmKeywords: ['Dansk tale', 'Danish dubbed'],
    dmLangCodes: ['da'],
    archiveKeywords: ['danish', 'dansk'],
    titleMarkers: /\b(danish|dansk|dan)\b/i
  },
  {
    code: 'fi',
    name: 'Finnish',
    nativeName: 'Suomi',
    dmKeywords: ['Suomeksi puhuttu', 'Finnish dubbed'],
    dmLangCodes: ['fi'],
    archiveKeywords: ['finnish', 'suomi'],
    titleMarkers: /\b(finnish|suomi|fin)\b/i
  },
  {
    code: 'el',
    name: 'Greek',
    nativeName: 'Ελληνικά',
    dmKeywords: ['Greek dubbed', 'Μεταγλωττισμένο'],
    dmLangCodes: ['el'],
    archiveKeywords: ['greek'],
    titleMarkers: /\b(greek|ell|ελληνικά)\b/i
  },
  {
    code: 'cs',
    name: 'Czech',
    nativeName: 'Čeština',
    dmKeywords: ['CZ dabing', 'Czech dubbed'],
    dmLangCodes: ['cs'],
    archiveKeywords: ['czech', 'dabing'],
    titleMarkers: /\b(czech|cestina|dabing|ces)\b/i
  },
  {
    code: 'hu',
    name: 'Hungarian',
    nativeName: 'Magyar',
    dmKeywords: ['Magyar szinkron', 'Hungarian dubbed'],
    dmLangCodes: ['hu'],
    archiveKeywords: ['hungarian', 'szinkron'],
    titleMarkers: /\b(hungarian|magyar|szinkron|hun)\b/i
  },
  {
    code: 'ro',
    name: 'Romanian',
    nativeName: 'Română',
    dmKeywords: ['Dublat in romana', 'Romanian dubbed'],
    dmLangCodes: ['ro'],
    archiveKeywords: ['romanian', 'romana'],
    titleMarkers: /\b(romanian|romana|dublat|ron)\b/i
  },
  {
    code: 'uk',
    name: 'Ukrainian',
    nativeName: 'Українська',
    dmKeywords: ['Ukrainian dubbed', 'Українською'],
    dmLangCodes: ['uk'],
    archiveKeywords: ['ukrainian'],
    titleMarkers: /\b(ukrainian|ukr|українська)\b/i
  },
  {
    code: 'he',
    name: 'Hebrew',
    nativeName: 'עברית',
    dmKeywords: ['Hebrew dubbed', 'מדובב לעברית'],
    dmLangCodes: ['he'],
    archiveKeywords: ['hebrew'],
    titleMarkers: /\b(hebrew|heb|עברית)\b/i
  },
  {
    code: 'sw',
    name: 'Swahili',
    nativeName: 'Kiswahili',
    dmKeywords: ['Swahili dubbed', 'Kiswahili'],
    dmLangCodes: ['sw'],
    archiveKeywords: ['swahili', 'kiswahili'],
    titleMarkers: /\b(swahili|kiswahili|swa)\b/i
  },
  {
    code: 'my',
    name: 'Burmese',
    nativeName: 'မြန်မာဘာသာ',
    dmKeywords: ['Burmese dubbed', 'Myanmar dubbed'],
    dmLangCodes: ['my'],
    archiveKeywords: ['burmese', 'myanmar'],
    titleMarkers: /\b(burmese|myanmar|mya)\b/i
  },
  {
    code: 'km',
    name: 'Khmer',
    nativeName: 'ភាសាខ្មែរ',
    dmKeywords: ['Khmer dubbed', 'Khmer'],
    dmLangCodes: ['km'],
    archiveKeywords: ['khmer', 'cambodian'],
    titleMarkers: /\b(khmer|cambodian|khm)\b/i
  },
  {
    code: 'ne',
    name: 'Nepali',
    nativeName: 'नेपाली',
    dmKeywords: ['Nepali dubbed', 'Nepali'],
    dmLangCodes: ['ne'],
    archiveKeywords: ['nepali'],
    titleMarkers: /\b(nepali|nep|नेपाली)\b/i
  },
  {
    code: 'si',
    name: 'Sinhala',
    nativeName: 'සිංහල',
    dmKeywords: ['Sinhala dubbed', 'Sinhala'],
    dmLangCodes: ['si'],
    archiveKeywords: ['sinhala'],
    titleMarkers: /\b(sinhala|sin|සිංහල)\b/i
  }
];

function findDubLangMeta(
  codeOrLabel: string,
  fallbackOriginal?: { code: string; name: string; nativeName?: string }
): { code: string; name: string; nativeName: string } {
  const clean = (codeOrLabel || '')
    .replace(/[()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!clean || /^(und|qaa|mul|orig|original|default|main|audio(?:\s*\d+)?)$/i.test(clean)) {
    if (fallbackOriginal?.code) {
      return {
        code: fallbackOriginal.code,
        name: fallbackOriginal.name,
        nativeName: fallbackOriginal.nativeName || fallbackOriginal.name
      };
    }
    return { code: 'orig', name: 'Original Audio', nativeName: 'Original' };
  }
  const iso3Map: Record<string, string> = {
    eng: 'en', hin: 'hi', urd: 'ur', fre: 'fr', fra: 'fr', spa: 'es', deu: 'de', ger: 'de',
    por: 'pt', ita: 'it', ara: 'ar', tur: 'tr', jpn: 'ja', kor: 'ko', tam: 'ta', tel: 'te',
    ben: 'bn', pan: 'pa', ind: 'id', rus: 'ru', chi: 'zh', zho: 'zh', cmn: 'zh', yue: 'zh',
    kan: 'kn', mal: 'ml', mar: 'mr', tha: 'th', vie: 'vi', kur: 'ku', ckb: 'ku', kmr: 'ku',
    guj: 'gu', msa: 'ms', may: 'ms', tgl: 'tl', fil: 'tl', fas: 'fa', per: 'fa', prs: 'fa',
    pus: 'ps', pol: 'pl', nld: 'nl', dut: 'nl', swe: 'sv', nor: 'no', nob: 'no', nno: 'no',
    dan: 'da', fin: 'fi', ell: 'el', gre: 'el', ces: 'cs', cze: 'cs', hun: 'hu', ron: 'ro',
    rum: 'ro', ukr: 'uk', heb: 'he', iw: 'he', swa: 'sw', mya: 'my', bur: 'my', khm: 'km',
    nep: 'ne', sin: 'si',
    english: 'en', hindi: 'hi', urdu: 'ur', french: 'fr', français: 'fr', francais: 'fr',
    spanish: 'es', español: 'es', espanol: 'es', latino: 'es', castellano: 'es',
    german: 'de', deutsch: 'de', portuguese: 'pt', português: 'pt', dublado: 'pt',
    italian: 'it', italiano: 'it', arabic: 'ar', turkish: 'tr', türkçe: 'tr',
    japanese: 'ja', korean: 'ko', tamil: 'ta', telugu: 'te', bengali: 'bn', bangla: 'bn',
    punjabi: 'pa', indonesian: 'id', bahasa: 'id', russian: 'ru', kannada: 'kn',
    malayalam: 'ml', marathi: 'mr', chinese: 'zh', mandarin: 'zh', cantonese: 'zh',
    thai: 'th', vietnamese: 'vi', kurdish: 'ku', sorani: 'ku', kurmanji: 'ku',
    gujarati: 'gu', malay: 'ms', melayu: 'ms', tagalog: 'tl', filipino: 'tl',
    persian: 'fa', farsi: 'fa', pashto: 'ps', polish: 'pl', polski: 'pl',
    dutch: 'nl', nederlands: 'nl', swedish: 'sv', svenska: 'sv',
    norwegian: 'no', norsk: 'no', danish: 'da', dansk: 'da',
    finnish: 'fi', suomi: 'fi', greek: 'el', czech: 'cs', cestina: 'cs',
    hungarian: 'hu', magyar: 'hu', romanian: 'ro', romana: 'ro',
    ukrainian: 'uk', hebrew: 'he', swahili: 'sw', burmese: 'my',
    khmer: 'km', nepali: 'ne', sinhala: 'si'
  };
  const mappedCode = iso3Map[clean] || normalizeSubtitleLangCode(clean);
  const found = DUB_LANGUAGE_CATALOG.find(
    (d) => d.code === mappedCode || d.name.toLowerCase() === clean || clean.includes(d.name.toLowerCase())
  );
  if (found) {
    return { code: found.code, name: found.name, nativeName: found.nativeName };
  }
  if (clean === 'zh') return { code: 'zh', name: 'Chinese', nativeName: '中文' };
  const alphaCode = clean.replace(/[^a-z]/g, '').slice(0, 2);
  const pretty = clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Original';
  return { code: alphaCode || 'orig', name: pretty, nativeName: pretty };
}

// Cache raw extracted HLS stream URLs per title/episode for 2 hours
const rawVidSrcCache = new Map<
  string,
  { streams: string[]; tracks: ResolvedSubtitleTrack[]; backdrop?: string; timestamp: number }
>();

// Pace requests to vsembed.ru so burst clicks never trigger HTTP 429 rate-limits
let vsembedQueueChain: Promise<unknown> = Promise.resolve();
let lastVsembedRequestAt = 0;

function enqueueVsembedFetch(url: string, options: RequestInit, timeoutMs = 5500): Promise<Response> {
  const run = async (): Promise<Response> => {
    const now = Date.now();
    const waitMs = Math.max(0, 260 - (now - lastVsembedRequestAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastVsembedRequestAt = Date.now();
    return fetchWithTimeout(url, options, timeoutMs);
  };
  const next = vsembedQueueChain.then(run, run);
  vsembedQueueChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// Cache resolved stream payloads for 15 minutes for instant replay & episode switching
interface ResolvedStreamPayload {
  streams: string[];
  proxiedStreams: string[];
  subtitles: ResolvedSubtitleTrack[];
  dubTracks?: ResolvedDubTrack[];
  originalLanguage?: { code: string; name: string; nativeName?: string };
  verifiedCandidates?: VidQueenCandidate[];
  qualitySources?: QualitySourceMap;
  youtubeId: string;
  title: string;
  backdrop?: string;
  tmdbId?: string;
  imdbId?: string;
  unavailableReason?: string;
  timestamp: number;
}
const streamResolveCache = new Map<string, ResolvedStreamPayload>();
function setStreamResolveCache(key: string, payload: ResolvedStreamPayload) {
  if (streamResolveCache.size >= 400) {
    const oldestKey = streamResolveCache.keys().next().value;
    if (oldestKey) streamResolveCache.delete(oldestKey);
  }
  streamResolveCache.set(key, payload);
}
const inflightStreamResolves = new Map<string, Promise<ResolvedStreamPayload>>();
const youtubeSearchCache = new Map<string, string>();
const canonicalIdCache = new Map<
  string,
  { tmdbId: string; imdbId: string; resolvedType: 'movie' | 'tv' }
>();
const subtitleCatalogCache = new Map<string, { tracks: ResolvedSubtitleTrack[]; timestamp: number }>();
const tmdbLanguageCache = new Map<
  string,
  {
    originalLanguage: { code: string; name: string; nativeName?: string };
    localizedTitles: Record<string, string>;
    alternateTitles: string[];
    releaseYear?: string;
    timestamp: number;
  }
>();
const dubCatalogCache = new Map<
  string,
  {
    originalLanguage?: { code: string; name: string; nativeName?: string };
    dubTracks: ResolvedDubTrack[];
    timestamp: number;
  }
>();
const inflightDubResolves = new Map<
  string,
  Promise<{ originalLanguage?: { code: string; name: string; nativeName?: string }; dubTracks: ResolvedDubTrack[] }>
>();

// Fast in-memory caches for rewritten HLS manifests, recent segments, and HD thumbnails
const m3u8PlaylistCache = new Map<string, { content: string; timestamp: number; ttlMs: number }>();
const segmentBufferCache = new Map<string, { buffer: Buffer; contentType: string; timestamp: number }>();
const upstreamHostHealth = new UpstreamHostHealthTracker(4, 45_000);
const imageBufferCache = new Map<string, { buffer: Buffer; contentType: string; timestamp: number }>();
const registeredIptvHosts = new Set<string>();
const MAX_CACHED_SEGMENTS = 360;
const MAX_CACHED_SEGMENT_BYTES = 256 * 1024 * 1024;
let cachedSegmentTotalBytes = 0;
const MAX_READ_AHEAD_INDEX_ENTRIES = 1800;
const segmentReadAheadIndex = new Map<string, SegmentPrefetchLink[]>();
const MAX_CONCURRENT_PREFETCH = 6;
let activePrefetchCount = 0;
type HlsResolvedPayload =
  | { kind: 'm3u8'; content: string; ttlMs: number; isLive: boolean }
  | { kind: 'segment'; buffer: Buffer; contentType: string };
const inflightHlsRequests = new Map<string, Promise<HlsResolvedPayload | { kind: 'error'; status: number; message: string }>>();
const MAX_CACHED_IMAGES = 1200;
const MAX_CACHED_IMAGE_BYTES = 192 * 1024 * 1024;
let cachedImageTotalBytes = 0;
const imageMissCache = new Map<string, number>();
const inflightImageRequests = new Map<string, Promise<{ buf: Buffer; ct: string } | null>>();
const knownAudioPidsByOriginPath = new Map<string, number[]>();

function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || host.endsWith('.localhost')) return false;
    if (/^127\.|^10\.|^169\.254\.|^0\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host === '::1' || /^(fe80|fc00|fd00):/i.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function registerIptvHost(rawUrl: string): void {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname) registeredIptvHosts.add(hostname);
  } catch {
    // ignore malformed URL
  }
}

function cacheM3u8Playlist(cacheKey: string, content: string, ttlMs?: number): void {
  const resolvedTtl = ttlMs ?? resolveM3u8CacheTtlMs(content);
  if (m3u8PlaylistCache.has(cacheKey)) {
    m3u8PlaylistCache.delete(cacheKey);
  }
  while (m3u8PlaylistCache.size >= 400) {
    const oldest = m3u8PlaylistCache.keys().next().value;
    if (!oldest) break;
    m3u8PlaylistCache.delete(oldest);
  }
  m3u8PlaylistCache.set(cacheKey, { content, timestamp: Date.now(), ttlMs: resolvedTtl });

  if (content.includes('#EXT-X-ENDLIST') && !content.includes('#EXT-X-STREAM-INF')) {
    const links = buildSegmentReadAheadMap(content, 2);
    for (const [segKey, nextLinks] of links) {
      if (segmentReadAheadIndex.has(segKey)) {
        segmentReadAheadIndex.delete(segKey);
      }
      while (segmentReadAheadIndex.size >= MAX_READ_AHEAD_INDEX_ENTRIES) {
        const oldestSeg = segmentReadAheadIndex.keys().next().value;
        if (!oldestSeg) break;
        segmentReadAheadIndex.delete(oldestSeg);
      }
      segmentReadAheadIndex.set(segKey, nextLinks);
    }
  }
}

const FALLBACK_CINEMA_IMAGE_URL = 'https://image.tmdb.org/t/p/w780/nb3xI8XI3w4pMVZ38VijbsyBqP4.jpg';
const CATALOG_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;

interface CatalogEpisode {
  season_number?: number;
  episode_number?: number;
  name?: string;
  air_date?: string;
}

interface CatalogUpdateItem {
  id: number;
  media_type: 'movie' | 'tv';
  catalog_status: 'coming-soon' | 'new-episode';
  catalog_date?: string;
  catalog_note?: string;
  [key: string]: unknown;
}

interface CatalogUpdatesSnapshot {
  syncedAt: number;
  comingSoon: CatalogUpdateItem[];
  newEpisodes: CatalogUpdateItem[];
}

let catalogUpdatesSnapshot: CatalogUpdatesSnapshot | null = null;
let catalogUpdatesRefresh: Promise<CatalogUpdatesSnapshot> | null = null;
const trailerLookupCache = new Map<string, { key: string; expiresAt: number }>();
const titleLogoCache = new Map<string, { path: string | null; expiresAt: number }>();

function detectHlsSegmentMimeType(buf: Buffer, url: string, upstreamContentType = ''): string {
  const ct = upstreamContentType.toLowerCase();
  if (buf.byteLength >= 8) {
    const boxType = buf.subarray(4, 8).toString('ascii');
    if (boxType === 'ftyp' || boxType === 'styp' || boxType === 'moof' || boxType === 'moov' || boxType === 'sidx') {
      return 'video/mp4';
    }
    if (buf[0] === 0x47) {
      return 'video/mp2t';
    }
    if (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xf0) === 0xf0)) {
      return 'audio/aac';
    }
  }
  const cleanUrl = url.split('?')[0].toLowerCase();
  if (/\.m4s$|\.mp4$|\.cmfv$|\.cmfa$|\.m4a$/.test(cleanUrl) || ct.includes('video/mp4')) return 'video/mp4';
  if (/\.aac$|\.adts$/.test(cleanUrl) || ct.includes('audio/aac')) return 'audio/aac';
  if (/\.vtt$/.test(cleanUrl) || ct.includes('text/vtt')) return 'text/vtt; charset=utf-8';
  return 'video/mp2t';
}

function cacheSegmentBuffer(url: string, buffer: Buffer, contentType = 'video/mp2t') {
  if (buffer.byteLength <= 0 || buffer.byteLength > 8 * 1024 * 1024) return;
  const existing = segmentBufferCache.get(url);
  if (existing) {
    cachedSegmentTotalBytes = Math.max(0, cachedSegmentTotalBytes - existing.buffer.byteLength);
    segmentBufferCache.delete(url);
  }
  while (
    segmentBufferCache.size > 0 &&
    (segmentBufferCache.size >= MAX_CACHED_SEGMENTS ||
      cachedSegmentTotalBytes + buffer.byteLength > MAX_CACHED_SEGMENT_BYTES)
  ) {
    const oldestKey = segmentBufferCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = segmentBufferCache.get(oldestKey);
    if (evicted) {
      cachedSegmentTotalBytes = Math.max(0, cachedSegmentTotalBytes - evicted.buffer.byteLength);
    }
    segmentBufferCache.delete(oldestKey);
  }
  cachedSegmentTotalBytes += buffer.byteLength;
  segmentBufferCache.set(url, { buffer, contentType, timestamp: Date.now() });
}

function getSegmentFromCacheLru(cacheKey: string) {
  const entry = segmentBufferCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.timestamp >= 20 * 60 * 1000) {
    cachedSegmentTotalBytes = Math.max(0, cachedSegmentTotalBytes - entry.buffer.byteLength);
    segmentBufferCache.delete(cacheKey);
    return null;
  }
  // True LRU bump so active movie chunks stay warm in RAM
  segmentBufferCache.delete(cacheKey);
  segmentBufferCache.set(cacheKey, entry);
  return entry;
}

function cacheImageBuffer(url: string, buffer: Buffer, contentType: string) {
  if (buffer.byteLength < 200 || buffer.byteLength > 3 * 1024 * 1024) return;
  const existing = imageBufferCache.get(url);
  if (existing) {
    cachedImageTotalBytes = Math.max(0, cachedImageTotalBytes - existing.buffer.byteLength);
    imageBufferCache.delete(url);
  }
  while (
    imageBufferCache.size > 0 &&
    (imageBufferCache.size >= MAX_CACHED_IMAGES ||
      cachedImageTotalBytes + buffer.byteLength > MAX_CACHED_IMAGE_BYTES)
  ) {
    const oldestKey = imageBufferCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = imageBufferCache.get(oldestKey);
    if (evicted) {
      cachedImageTotalBytes = Math.max(0, cachedImageTotalBytes - evicted.buffer.byteLength);
    }
    imageBufferCache.delete(oldestKey);
  }
  cachedImageTotalBytes += buffer.byteLength;
  imageBufferCache.set(url, { buffer, contentType, timestamp: Date.now() });
}

const tsAudioPidCache = new Map<
  string,
  { pids: Array<{ pid: number; lang: string }>; timestamp: number }
>();

function mpeg2Crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 24;
    for (let b = 0; b < 8; b++) {
      if (crc & 0x80000000) {
        crc = ((crc << 1) ^ 0x04c11db7) >>> 0;
      } else {
        crc = (crc << 1) >>> 0;
      }
    }
  }
  return crc >>> 0;
}

function isAudioStreamType(streamType: number): boolean {
  return (
    streamType === 0x03 ||
    streamType === 0x04 ||
    streamType === 0x0f ||
    streamType === 0x11 ||
    streamType === 0x81 ||
    streamType === 0x82 ||
    streamType === 0x87
  );
}

function findTsSyncOffset(tsBuf: Buffer): number {
  const maxCheck = Math.min(tsBuf.byteLength - 188, 4096);
  for (let i = 0; i <= maxCheck; i++) {
    if (
      tsBuf[i] === 0x47 &&
      (i + 188 >= tsBuf.byteLength || tsBuf[i + 188] === 0x47) &&
      (i + 376 >= tsBuf.byteLength || tsBuf[i + 376] === 0x47)
    ) {
      return i;
    }
  }
  return 0;
}

interface ParsedPatPmt {
  pmtPid: number;
  programNumber: number;
  pcrPid: number;
  programInfo: Buffer;
  esEntries: Array<{
    streamType: number;
    pid: number;
    esInfo: Buffer;
    lang: string;
    isAudio: boolean;
  }>;
  pmtHeaderBytes: Buffer;
}

function parsePatAndPmt(tsBuf: Buffer): ParsedPatPmt | null {
  const start = findTsSyncOffset(tsBuf);
  let pmtPid = -1;
  let programNumber = 1;

  for (let off = start; off + 188 <= tsBuf.byteLength; off += 188) {
    if (tsBuf[off] !== 0x47) continue;
    const pusi = (tsBuf[off + 1] & 0x40) !== 0;
    const pid = ((tsBuf[off + 1] & 0x1f) << 8) | tsBuf[off + 2];
    const afc = (tsBuf[off + 3] >> 4) & 0x03;
    if ((afc & 0x01) === 0) continue;

    let pos = off + 4;
    if (afc === 0x03) {
      const afLen = tsBuf[pos];
      pos += 1 + afLen;
    }
    if (pos >= off + 188) continue;

    if (pid === 0 && pusi && pmtPid < 0) {
      const pointer = tsBuf[pos];
      const secStart = pos + 1 + pointer;
      if (secStart + 12 >= off + 188) continue;
      if (tsBuf[secStart] !== 0x00) continue;
      const secLen = ((tsBuf[secStart + 1] & 0x0f) << 8) | tsBuf[secStart + 2];
      const secEnd = Math.min(off + 188, secStart + 3 + secLen - 4);
      for (let p = secStart + 8; p + 4 <= secEnd; p += 4) {
        const progNum = (tsBuf[p] << 8) | tsBuf[p + 1];
        const candidatePid = ((tsBuf[p + 2] & 0x1f) << 8) | tsBuf[p + 3];
        if (progNum !== 0) {
          programNumber = progNum;
          pmtPid = candidatePid;
          break;
        }
      }
    } else if (pmtPid >= 0 && pid === pmtPid && pusi) {
      const pointer = tsBuf[pos];
      const secStart = pos + 1 + pointer;
      if (secStart + 12 >= off + 188) continue;
      if (tsBuf[secStart] !== 0x02) continue;
      const secLen = ((tsBuf[secStart + 1] & 0x0f) << 8) | tsBuf[secStart + 2];
      const secEnd = Math.min(off + 188, secStart + 3 + secLen - 4);
      const pcrPid = ((tsBuf[secStart + 8] & 0x1f) << 8) | tsBuf[secStart + 9];
      const progInfoLen = ((tsBuf[secStart + 10] & 0x0f) << 8) | tsBuf[secStart + 11];
      const progInfoStart = secStart + 12;
      const progInfoEnd = Math.min(secEnd, progInfoStart + progInfoLen);
      const programInfo = Buffer.from(tsBuf.subarray(progInfoStart, progInfoEnd));
      const pmtHeaderBytes = Buffer.from(tsBuf.subarray(secStart + 3, secStart + 8));

      const esEntries: ParsedPatPmt['esEntries'] = [];
      let p = progInfoEnd;
      while (p + 5 <= secEnd) {
        const streamType = tsBuf[p];
        const esPid = ((tsBuf[p + 1] & 0x1f) << 8) | tsBuf[p + 2];
        const esInfoLen = ((tsBuf[p + 3] & 0x0f) << 8) | tsBuf[p + 4];
        const descStart = p + 5;
        const descEnd = Math.min(secEnd, descStart + esInfoLen);
        const esInfo = Buffer.from(tsBuf.subarray(descStart, descEnd));

        let lang = '';
        let dp = descStart;
        while (dp + 2 <= descEnd) {
          const dTag = tsBuf[dp];
          const dLen = tsBuf[dp + 1];
          if (dp + 2 + dLen > descEnd) break;
          if (dTag === 0x0a && dLen >= 3) {
            lang = tsBuf
              .subarray(dp + 2, dp + 5)
              .toString('ascii')
              .replace(/[^a-zA-Z]/g, '')
              .toLowerCase();
            break;
          }
          dp += 2 + dLen;
        }

        esEntries.push({
          streamType,
          pid: esPid,
          esInfo,
          lang,
          isAudio: isAudioStreamType(streamType)
        });
        p = descEnd;
      }

      if (esEntries.length > 0) {
        return { pmtPid, programNumber, pcrPid, programInfo, esEntries, pmtHeaderBytes };
      }
    }
  }
  return null;
}

function filterTsAudioPid(tsBuf: Buffer, targetApid: number, knownAudioPids?: number[]): Buffer {
  if (!(targetApid > 0) || tsBuf.byteLength < 188) return tsBuf;
  const parsed = parsePatAndPmt(tsBuf);
  if (!parsed) {
    if (!knownAudioPids || knownAudioPids.length <= 1 || !knownAudioPids.includes(targetApid)) {
      return tsBuf;
    }
    const dropFallback = new Set(knownAudioPids.filter((pid) => pid !== targetApid));
    const start = findTsSyncOffset(tsBuf);
    const outChunks: Buffer[] = [];
    if (start > 0) outChunks.push(tsBuf.subarray(0, start));
    for (let off = start; off + 188 <= tsBuf.byteLength; off += 188) {
      if (tsBuf[off] !== 0x47) continue;
      const pid = ((tsBuf[off + 1] & 0x1f) << 8) | tsBuf[off + 2];
      if (dropFallback.has(pid)) continue;
      outChunks.push(tsBuf.subarray(off, off + 188));
    }
    return outChunks.length > 0 ? Buffer.concat(outChunks) : tsBuf;
  }

  const audioEntries = parsed.esEntries.filter((e) => e.isAudio);
  if (audioEntries.length <= 1 || !audioEntries.some((e) => e.pid === targetApid)) {
    return tsBuf;
  }

  const dropPids = new Set(audioEntries.filter((e) => e.pid !== targetApid).map((e) => e.pid));
  const keptEs = parsed.esEntries.filter((e) => !e.isAudio || e.pid === targetApid);

  // Build new PMT section payload (tableId=0x02 + 2-byte len + 5-byte hdr + pcr(2) + progInfoLen(2) + progInfo + ES loop)
  const esBuffers = keptEs.map((e) => {
    const hdr = Buffer.alloc(5);
    hdr[0] = e.streamType;
    hdr[1] = 0xe0 | ((e.pid >> 8) & 0x1f);
    hdr[2] = e.pid & 0xff;
    hdr[3] = 0xf0 | ((e.esInfo.length >> 8) & 0x0f);
    hdr[4] = e.esInfo.length & 0xff;
    return Buffer.concat([hdr, e.esInfo]);
  });

  const pcrAndProgInfoHdr = Buffer.alloc(4);
  pcrAndProgInfoHdr[0] = 0xe0 | ((parsed.pcrPid >> 8) & 0x1f);
  pcrAndProgInfoHdr[1] = parsed.pcrPid & 0xff;
  pcrAndProgInfoHdr[2] = 0xf0 | ((parsed.programInfo.length >> 8) & 0x0f);
  pcrAndProgInfoHdr[3] = parsed.programInfo.length & 0xff;

  const sectionBody = Buffer.concat([
    parsed.pmtHeaderBytes,
    pcrAndProgInfoHdr,
    parsed.programInfo,
    ...esBuffers
  ]);
  const sectionLen = sectionBody.length + 4; // +4 for CRC32
  const sectionHeader = Buffer.alloc(3);
  sectionHeader[0] = 0x02;
  sectionHeader[1] = 0xb0 | ((sectionLen >> 8) & 0x0f);
  sectionHeader[2] = sectionLen & 0xff;

  const sectionWithoutCrc = Buffer.concat([sectionHeader, sectionBody]);
  const crcVal = mpeg2Crc32(sectionWithoutCrc);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  const fullPmtSection = Buffer.concat([sectionWithoutCrc, crcBuf]);

  const start = findTsSyncOffset(tsBuf);
  const outChunks: Buffer[] = [];
  if (start > 0) {
    outChunks.push(tsBuf.subarray(0, start));
  }

  for (let off = start; off + 188 <= tsBuf.byteLength; off += 188) {
    if (tsBuf[off] !== 0x47) continue;
    const pid = ((tsBuf[off + 1] & 0x1f) << 8) | tsBuf[off + 2];
    if (dropPids.has(pid)) continue;

    if (pid === parsed.pmtPid && (tsBuf[off + 1] & 0x40) !== 0 && fullPmtSection.length <= 183) {
      const newPkt = Buffer.alloc(188, 0xff);
      newPkt[0] = 0x47;
      newPkt[1] = tsBuf[off + 1];
      newPkt[2] = tsBuf[off + 2];
      newPkt[3] = (tsBuf[off + 3] & 0x0f) | 0x10; // payload only, keep CC
      newPkt[4] = 0x00; // pointer_field = 0
      fullPmtSection.copy(newPkt, 5);
      outChunks.push(newPkt);
      continue;
    }

    outChunks.push(tsBuf.subarray(off, off + 188));
  }

  return outChunks.length > 0 ? Buffer.concat(outChunks) : tsBuf;
}

function getStableUrlCacheKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return rawUrl.split('?')[0];
  }
}

async function probeTsAudioPids(
  m3u8Text: string,
  m3u8Url: string
): Promise<Array<{ pid: number; lang: string }>> {
  const stableKey = getStableUrlCacheKey(m3u8Url);
  const cached = tsAudioPidCache.get(stableKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
    return cached.pids;
  }

  try {
    let mediaM3u8 = m3u8Text;
    let mediaBaseUrl = m3u8Url;
    const lines = mediaM3u8.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
      const firstVariantRel = lines.find((l) => !l.startsWith('#'));
      if (!firstVariantRel) return [];
      mediaBaseUrl = new URL(firstVariantRel, m3u8Url).href;
      const vRes = await fetchWithTimeout(
        mediaBaseUrl,
        { headers: getUpstreamStreamHeaders(mediaBaseUrl) },
        2800
      );
      if (!vRes.ok) return [];
      mediaM3u8 = await vRes.text();
    }

    const mediaLines = mediaM3u8.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const firstSegRel = mediaLines.find((l) => !l.startsWith('#'));
    if (!firstSegRel) return [];

    const segUrl = new URL(firstSegRel, mediaBaseUrl).href;
    const parentHost = new URL(mediaBaseUrl).hostname.toLowerCase();
    const parentOverride = dynamicHostHeaderOverrides.get(parentHost);
    const childHost = new URL(segUrl).hostname.toLowerCase();
    if (parentOverride && !dynamicHostHeaderOverrides.has(childHost)) {
      dynamicHostHeaderOverrides.set(childHost, parentOverride);
    }

    const segRes = await fetchWithTimeout(
      segUrl,
      {
        headers: {
          ...getUpstreamStreamHeaders(segUrl),
          Range: 'bytes=0-262143'
        }
      },
      3200
    );
    if (!segRes.ok && segRes.status !== 206) return [];

    let rawBuf: Buffer;
    if (segRes.body) {
      const reader = segRes.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      while (total < 262144) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const b = Buffer.from(value);
        chunks.push(b);
        total += b.byteLength;
      }
      reader.cancel().catch(() => {});
      rawBuf = Buffer.concat(chunks);
    } else {
      rawBuf = Buffer.from(await segRes.arrayBuffer());
    }

    const cleanBuf = unwrapTsSegmentIfNeeded(rawBuf);
    const parsed = parsePatAndPmt(cleanBuf);
    const audioPids = (parsed?.esEntries || [])
      .filter((e) => e.isAudio)
      .map((e) => ({ pid: e.pid, lang: e.lang || 'und' }));

    if (audioPids.length > 0) {
      tsAudioPidCache.set(stableKey, { pids: audioPids, timestamp: Date.now() });
      try {
        const segFolderKey = new URL('.', segUrl).href;
        knownAudioPidsByOriginPath.set(segFolderKey, audioPids.map((p) => p.pid));
      } catch {
        // ignore folder cache error
      }
    }
    return audioPids;
  } catch {
    return [];
  }
}

function getM3u8MaxHeight(rawM3u8: string, urlHint = ''): number {
  let maxH = 0;
  for (const line of rawM3u8.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('#EXT-X-STREAM-INF')) continue;
    const resMatch = trimmed.match(/RESOLUTION=\s*\d+x(\d+)/i);
    if (resMatch) {
      maxH = Math.max(maxH, Number(resMatch[1]) || 0);
      continue;
    }
    const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
    if (nameMatch) {
      if (/4k|2160/i.test(nameMatch[1])) maxH = Math.max(maxH, 2160);
      else {
        const nh = Number(nameMatch[1].replace(/[^\d]/g, ''));
        if (nh >= 144 && nh <= 4320) maxH = Math.max(maxH, nh === 380 ? 360 : nh);
      }
    }
  }
  if (maxH > 0) return maxH;
  const hint = urlHint.toLowerCase();
  if (/(?:^|[/_.-])(2160|4k)(?:$|[/_.-])/.test(hint)) return 2160;
  if (/(?:^|[/_.-])1080p?(?:$|[/_.-])/.test(hint)) return 1080;
  if (/(?:^|[/_.-])720p?(?:$|[/_.-])/.test(hint)) return 720;
  if (/(?:^|[/_.-])480p?(?:$|[/_.-])/.test(hint)) return 480;
  if (/(?:^|[/_.-])360p?(?:$|[/_.-])/.test(hint)) return 360;
  return 0;
}

/**
 * Rewrites an HLS playlist so all relative/absolute URLs route through /api/hls-proxy,
 * preserving the server-IP-bound token query parameter across child manifests and segments,
 * and sorting real advertised resolutions highest-first without fabricating missing tiers.
 */
function rewriteAndPrioritizeM3u8(
  rawM3u8: string,
  baseTargetUrl: string,
  apid = 0,
  enforceMin1080 = false
): string {
  let baseToken = '';
  let baseOrigin = '';
  try {
    const parsedBase = new URL(baseTargetUrl);
    baseToken = parsedBase.searchParams.get('token') || '';
    baseOrigin = parsedBase.origin;
  } catch {
    baseToken = '';
  }

  const ensureToken = (resolvedHref: string): string => {
    if (!baseToken || resolvedHref.includes('token=')) return resolvedHref;
    try {
      const u = new URL(resolvedHref);
      if (!baseOrigin || u.origin === baseOrigin) {
        u.searchParams.set('token', baseToken);
        return u.href;
      }
    } catch {
      // ignore
    }
    return resolvedHref;
  };

  const baseIsVidSpark = isVidSparkCdnUrl(baseTargetUrl);
  let baseHostname = '';
  try {
    baseHostname = new URL(baseTargetUrl).hostname.toLowerCase();
  } catch {
    baseHostname = '';
  }
  const baseIsIptv = baseHostname ? registeredIptvHosts.has(baseHostname) : false;
  const parentOverride = baseHostname ? dynamicHostHeaderOverrides.get(baseHostname) : undefined;
  const propagateHostOverride = (resolvedHref: string) => {
    try {
      const childHost = new URL(resolvedHref).hostname.toLowerCase();
      if (childHost && parentOverride && !dynamicHostHeaderOverrides.has(childHost)) {
        dynamicHostHeaderOverrides.set(childHost, parentOverride);
      }
      if (baseIsVidSpark) registerVidSparkHost(resolvedHref);
      if (baseIsIptv) registerIptvHost(resolvedHref);
    } catch {
      // ignore
    }
  };

  const apidSuffix = apid > 0 ? `&apid=${apid}` : '';
  const strictHdSuffix = enforceMin1080 ? '&strictHd=1' : '';
  const lines = rawM3u8.split(/\r?\n/);
  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
        try {
          const abs = ensureToken(new URL(uri, baseTargetUrl).href);
          propagateHostOverride(abs);
          return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}${apidSuffix}${strictHdSuffix}"`;
        } catch {
          return _match;
        }
      });
    }
    try {
      const abs = ensureToken(new URL(trimmed, baseTargetUrl).href);
      propagateHostOverride(abs);
      return `/api/hls-proxy?url=${encodeURIComponent(abs)}${apidSuffix}${strictHdSuffix}`;
    } catch {
      return line;
    }
  });

  // Prioritize master playlist variants highest-resolution -> lowest-resolution and filter <1080p when 1080p/4K exists
  if (rewrittenLines.some((l) => l.trim().startsWith('#EXT-X-STREAM-INF'))) {
    const headerLines: string[] = [];
    const variants: Array<{ height: number; bandwidth: number; block: string[] }> = [];
    const trailingLines: string[] = [];

    for (let i = 0; i < rewrittenLines.length; i++) {
      const line = rewrittenLines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
        const block: string[] = [line];
        let j = i + 1;
        while (j < rewrittenLines.length) {
          const nextTrimmed = rewrittenLines[j].trim();
          block.push(rewrittenLines[j]);
          if (nextTrimmed && !nextTrimmed.startsWith('#')) {
            break;
          }
          j++;
        }
        i = j;

        const resMatch = trimmed.match(/RESOLUTION=\s*\d+x(\d+)/i);
        const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
        let height = resMatch ? Number(resMatch[1]) : 0;
        if (!height && nameMatch) {
          if (/4k|2160/i.test(nameMatch[1])) height = 2160;
          else {
            const nh = Number(nameMatch[1].replace(/[^\d]/g, ''));
            if (nh === 380) height = 360;
            else if (nh >= 144 && nh <= 4320) height = nh;
          }
        }
        const bwMatch = trimmed.match(/BANDWIDTH=(\d+)/i);
        const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;
        variants.push({ height, bandwidth, block });
      } else if (variants.length === 0) {
        headerLines.push(line);
      } else if (trimmed) {
        trailingLines.push(line);
      }
    }

    if (variants.length > 0) {
      const ordered = enforceMin1080
        ? filterAndSortMasterVariants(variants, 1080)
        : [...variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
      return [
        ...headerLines,
        ...ordered.flatMap((v) => v.block),
        ...trailingLines
      ].join('\n');
    }
  }

  return rewrittenLines.join('\n');
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const inflightHostTokens = new Map<string, Promise<string>>();

/**
 * Fetches and caches the server-IP-bound JWT from a stream CDN host's /generate.php
 */
async function getStreamHostToken(streamUrl: string, forceRefresh = false): Promise<string> {
  try {
    const origin = new URL(streamUrl).origin;
    if (!forceRefresh) {
      const cached = hostTokenCache.get(origin);
      if (cached && Date.now() - cached.timestamp < 15 * 60 * 1000) {
        return cached.token;
      }
      const pending = inflightHostTokens.get(origin);
      if (pending) return pending;
    }

    const fetchPromise = (async () => {
      try {
        const r = await fetchWithTimeout(
          `${origin}/generate.php`,
          {
            headers: {
              Origin: activePlayerOrigin,
              Referer: `${activePlayerOrigin}/`,
              'User-Agent': UPSTREAM_USER_AGENT
            }
          },
          2600
        );
        if (!r.ok) return '';

        let raw = (await r.text()).trim();
        if (raw.startsWith('{')) {
          try {
            const j = JSON.parse(raw);
            raw = j.token || j.data || j.string || j.result || raw;
          } catch {
            // use raw string
          }
        }
        if (raw) {
          hostTokenCache.set(origin, { token: raw, timestamp: Date.now() });
        }
        return raw;
      } catch {
        return '';
      } finally {
        inflightHostTokens.delete(origin);
      }
    })();

    inflightHostTokens.set(origin, fetchPromise);
    return await fetchPromise;
  } catch {
    return '';
  }
}

function applyTokenToStreamUrl(rawUrl: string, token: string): string {
  if (!token) return rawUrl;
  if (rawUrl.includes('__TOKEN__')) return rawUrl.split('__TOKEN__').join(token);
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set('token', token);
    return parsed.href;
  } catch {
    if (rawUrl.includes('token=')) return rawUrl;
    return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
  }
}

const dynamicVidSparkHosts = new Set<string>(['fcxmb.com', 'vercetti.org', 'hscow.com']);
const dynamicHostHeaderOverrides = new Map<string, { Origin: string; Referer: string }>([
  ['vercetti.org', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['cdn.ngcloud.app', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['cdn2.ngcloud.app', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['img1.hscow.com', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['img.hscow.com', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['img1.fcxmb.com', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['img.fcxmb.com', { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ['paretocdn.site', { Origin: MOVIESAPI_ORIGIN, Referer: `${MOVIESAPI_ORIGIN}/` }]
]);

function registerVidSparkHost(rawUrl: string): void {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname) {
      dynamicVidSparkHosts.add(hostname);
    }
  } catch {
    // ignore malformed URL
  }
}

function registerHostHeaderOverride(rawUrl: string, origin: string, referer?: string): void {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname && origin) {
      dynamicHostHeaderOverrides.set(hostname, {
        Origin: origin,
        Referer: referer || `${origin}/`
      });
    }
  } catch {
    // ignore malformed URL
  }
}

/**
 * Unwraps VidSpark's Cloudflare Worker wrapper (`/proxy?url=...&data=...`) so the server
 * fetches the direct origin (e.g., `vercetti.org` 1080p HLS) with its decoded Origin/Referer headers,
 * bypassing Cloudflare bot blocks on `*.workers.dev`.
 */
function unwrapVidSparkProxyUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.pathname === '/proxy') {
      const innerUrl = parsed.searchParams.get('url');
      if (innerUrl && /^https?:\/\//i.test(innerUrl)) {
        let decodedOrigin = 'https://vidrock.to';
        let decodedReferer = 'https://vidrock.to/';
        const dataParam = parsed.searchParams.get('data');
        if (dataParam) {
          try {
            const decoded = Buffer.from(dataParam, 'base64').toString('utf8');
            for (const part of decoded.split('|')) {
              const eq = part.indexOf('=');
              if (eq > 0) {
                const k = part.slice(0, eq).trim().toLowerCase();
                const v = part.slice(eq + 1).trim();
                if (k === 'origin' && v) decodedOrigin = v;
                else if (k === 'referer' && v) decodedReferer = v;
              }
            }
          } catch {
            // keep default vidrock headers
          }
        }
        registerVidSparkHost(innerUrl);
        registerHostHeaderOverride(innerUrl, decodedOrigin, decodedReferer);
        return innerUrl;
      }
    }
  } catch {
    // return original URL
  }
  return rawUrl;
}

function matchesDynamicVidSparkHost(hostname: string): boolean {
  for (const h of dynamicVidSparkHosts) {
    if (hostname === h || hostname.endsWith(`.${h}`)) {
      return true;
    }
  }
  return false;
}

function isVidSparkCdnUrl(targetUrl: string): boolean {
  try {
    const hostname = new URL(targetUrl).hostname.toLowerCase();
    return (
      hostname.endsWith('.workers.dev') ||
      hostname.endsWith('vidspark.to') ||
      hostname.endsWith('hscow.com') ||
      hostname.endsWith('vercetti.org') ||
      hostname.endsWith('slowcloud.live') ||
      hostname.endsWith('hakunaymatata.com') ||
      matchesDynamicVidSparkHost(hostname)
    );
  } catch {
    return false;
  }
}

function getUpstreamStreamHeaders(targetUrl: string): Record<string, string> {
  try {
    const hostname = new URL(targetUrl).hostname.toLowerCase();
    const override = dynamicHostHeaderOverrides.get(hostname);
    if (override) {
      return {
        Origin: override.Origin,
        Referer: override.Referer,
        'User-Agent': UPSTREAM_USER_AGENT
      };
    }
    if (
      isVidSparkCdnUrl(targetUrl) ||
      hostname.endsWith('vidrock.net') ||
      hostname.endsWith('vidrock.to')
    ) {
      return {
        Origin: VIDSPARK_ORIGIN,
        Referer: `${VIDSPARK_ORIGIN}/`,
        'User-Agent': UPSTREAM_USER_AGENT
      };
    }
    if (
      registeredIptvHosts.has(hostname) ||
      hostname.endsWith('dmcdn.net') ||
      hostname.endsWith('dailymotion.com') ||
      hostname.endsWith('archive.org')
    ) {
      return {
        'User-Agent': UPSTREAM_USER_AGENT
      };
    }
  } catch {
    // fallback below
  }
  const playerOrigin = activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN;
  return {
    Origin: playerOrigin,
    Referer: `${playerOrigin}/`,
    'User-Agent': UPSTREAM_USER_AGENT
  };
}

/**
 * Unwraps VidSpark PNG-disguised MPEG-TS segments (custom `tsDa` PNG chunk) back into
 * standard 188-byte-aligned MPEG-TS packets so Hls.js and native players decode cleanly.
 */
function unwrapTsSegmentIfNeeded(buf: Buffer): Buffer {
  if (
    buf.byteLength > 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    const tsDaIdx = buf.indexOf(Buffer.from('tsDa'));
    if (tsDaIdx >= 4) {
      const chunkLen = buf.readUInt32BE(tsDaIdx - 4);
      const dataStart = tsDaIdx + 4;
      if (chunkLen > 0 && dataStart + chunkLen <= buf.byteLength) {
        return buf.subarray(dataStart, dataStart + chunkLen);
      }
    }
  }
  return buf;
}

/**
 * Pre-warms the Level 0 variant playlist and first media segment
 * into server RAM so Hls.js receives the first 5 seconds of video in < 10ms with zero 0:00 stall.
 */
async function prewarmFirstVariantAndSegment(
  rewrittenMasterM3u8: string,
  options?: { isBackup?: boolean }
): Promise<void> {
  const isBackup = Boolean(options?.isBackup);
  try {
    const proxyLines = rewrittenMasterM3u8
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('/api/hls-proxy?url='));
    if (proxyLines.length === 0) return;

    const isDirectMediaPlaylist =
      !rewrittenMasterM3u8.includes('#EXT-X-STREAM-INF') &&
      rewrittenMasterM3u8.includes('#EXTINF:');

    const warmSegments = async (segLines: string[]) => {
      await Promise.allSettled(
        segLines.map(async (segLine) => {
          const parsedSeg = new URL(segLine, 'http://local');
          const segUrl = parsedSeg.searchParams.get('url') || '';
          const segApid = Number(parsedSeg.searchParams.get('apid')) || 0;
          const segCacheKey = segApid > 0 ? `${segUrl}|apid=${segApid}` : segUrl;
          if (!segUrl || !/^https?:\/\//i.test(segUrl) || segmentBufferCache.has(segCacheKey)) return;

          const sRes = await fetchWithTimeout(
            segUrl,
            { headers: getUpstreamStreamHeaders(segUrl) },
            3500
          );
          if (!sRes.ok) return;
          const rawBuf = Buffer.from(await sRes.arrayBuffer());
          let cleanBuf = unwrapTsSegmentIfNeeded(rawBuf);
          if (segApid > 0) {
            let folderPids: number[] | undefined;
            try {
              folderPids = knownAudioPidsByOriginPath.get(new URL('.', segUrl).href);
            } catch {
              folderPids = undefined;
            }
            cleanBuf = filterTsAudioPid(cleanBuf, segApid, folderPids);
          }
          if (cleanBuf.byteLength >= 188) {
            cacheSegmentBuffer(segCacheKey, cleanBuf);
          }
        })
      );
    };

    if (isDirectMediaPlaylist) {
      if (isBackup) {
        await warmSegments(proxyLines.slice(0, 1));
        return;
      }
      await warmSegments(proxyLines.slice(0, 2));
      if (proxyLines.length > 2) {
        void warmSegments(proxyLines.slice(2, 4));
      }
      return;
    }

    const parsedProxy = new URL(proxyLines[0], 'http://local');
    const variantUrl = parsedProxy.searchParams.get('url') || '';
    const variantApid = Number(parsedProxy.searchParams.get('apid')) || 0;
    if (!variantUrl || !/^https?:\/\//i.test(variantUrl)) return;

    const playlistCacheKey = variantApid > 0 ? `${variantUrl}|apid=${variantApid}` : variantUrl;
    const cachedVariant = m3u8PlaylistCache.get(playlistCacheKey);
    let rewrittenVariant =
      cachedVariant && Date.now() - cachedVariant.timestamp < cachedVariant.ttlMs
        ? cachedVariant.content
        : undefined;
    if (!rewrittenVariant) {
      const vRes = await fetchWithTimeout(
        variantUrl,
        { headers: getUpstreamStreamHeaders(variantUrl) },
        2800
      );
      if (!vRes.ok) return;
      const vText = await vRes.text();
      if (!vText.trimStart().startsWith('#EXTM3U')) return;
      rewrittenVariant = rewriteAndPrioritizeM3u8(vText, variantUrl, variantApid, false);
      cacheM3u8Playlist(playlistCacheKey, rewrittenVariant);
    }

    const firstSegLines = rewrittenVariant
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('/api/hls-proxy?url='));
    if (firstSegLines.length === 0) return;

    if (isBackup) {
      await warmSegments(firstSegLines.slice(0, 1));
      return;
    }

    await warmSegments(firstSegLines.slice(0, 2));
    if (firstSegLines.length > 2) {
      void warmSegments(firstSegLines.slice(2, 4));
    }
  } catch {
    // Best-effort background prewarm
  }
}

async function fetchTmdbServerJson(pathAndQuery: string): Promise<any> {
  for (const key of TMDB_API_KEYS) {
    const sep = pathAndQuery.includes('?') ? '&' : '?';
    try {
      const r = await fetchWithTimeout(
        `https://api.themoviedb.org/3${pathAndQuery}${sep}api_key=${key}`,
        {},
        6000
      );
      if (r.ok) {
        return await r.json();
      }
    } catch {
      // try next key
    }
  }
  return null;
}

function getFallbackCatalogUpdates(): CatalogUpdatesSnapshot {
  return {
    syncedAt: Date.now(),
    comingSoon: [
      {
        id: 1260649,
        title: 'Jumanji: Open World',
        name: 'Jumanji: Open World',
        media_type: 'movie',
        catalog_status: 'coming-soon',
        catalog_date: '2026-12-25',
        poster_path: '/vaYfhMuwFwsMqyMnu9amtS9hUHE.jpg',
        backdrop_path: '/vaYfhMuwFwsMqyMnu9amtS9hUHE.jpg',
        overview: 'The next high-stakes chapter in the Jumanji universe.',
        vote_average: 7.8,
        popularity: 85
      },
      {
        id: 1084244,
        title: 'Spider-Man: Brand New Day',
        name: 'Spider-Man: Brand New Day',
        media_type: 'movie',
        catalog_status: 'coming-soon',
        catalog_date: '2026-07-29',
        poster_path: '/5xKG5iB1R2eT3u4N1zL8kY3jE5s.jpg',
        backdrop_path: '/qS40eZ8mYn7eZ4p2d4h3g6k1j.jpg',
        overview: 'Peter Parker navigates life in a world that forgot him.',
        vote_average: 8.4,
        popularity: 120
      }
    ],
    newEpisodes: []
  };
}

function getCatalogResults(response: any, mediaType: 'movie' | 'tv'): CatalogUpdateItem[] {
  if (!Array.isArray(response?.results)) return [];
  return response.results.filter(
    (item: any): item is CatalogUpdateItem =>
      item && Number.isInteger(Number(item.id)) && Number(item.id) > 0
  ).map((item: CatalogUpdateItem) => ({ ...item, media_type: mediaType }));
}

function isWithinDateRange(date: unknown, from: string, to: string): date is string {
  return typeof date === 'string' && date >= from && date <= to;
}

function formatCatalogEpisode(episode: CatalogEpisode): string {
  const season = Number(episode.season_number);
  const number = Number(episode.episode_number);
  const episodeLabel =
    Number.isFinite(season) && Number.isFinite(number)
      ? `S${season} E${number}`
      : 'New episode';
  return episode.name ? `${episodeLabel} · ${episode.name}` : episodeLabel;
}

async function refreshCatalogUpdates(): Promise<CatalogUpdatesSnapshot> {
  if (catalogUpdatesRefresh) return catalogUpdatesRefresh;

  catalogUpdatesRefresh = (async () => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const upcomingLimit = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const recentLimit = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const [upcomingMoviesResponse, upcomingShowsResponse, airingTodayResponse, onTheAirResponse] =
      await Promise.all([
        fetchTmdbServerJson(`/movie/upcoming?language=en-US&page=1`),
        fetchTmdbServerJson(
          `/discover/tv?first_air_date.gte=${today}&first_air_date.lte=${upcomingLimit}&sort_by=popularity.desc&language=en-US&page=1`
        ),
        fetchTmdbServerJson(`/tv/airing_today?language=en-US&page=1`),
        fetchTmdbServerJson(`/tv/on_the_air?language=en-US&page=1`)
      ]);

    if (
      !upcomingMoviesResponse &&
      !upcomingShowsResponse &&
      !airingTodayResponse &&
      !onTheAirResponse
    ) {
      if (catalogUpdatesSnapshot) {
        return catalogUpdatesSnapshot;
      }
      const fallback = getFallbackCatalogUpdates();
      catalogUpdatesSnapshot = fallback;
      return fallback;
    }

    const upcomingMovieHorizon = new Date(now.getTime() + 270 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const upcomingCandidates: CatalogUpdateItem[] = [
      ...getCatalogResults(upcomingMoviesResponse, 'movie').flatMap((item) => {
        const releaseDate = item.release_date;
        if (typeof releaseDate !== 'string' || releaseDate <= today || releaseDate > upcomingMovieHorizon) return [];
        if (!item.poster_path && !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        const pop = Number(item.popularity) || 0;
        if (votes < 5 && pop < 15) return [];
        return [{ ...item, catalog_status: 'coming-soon' as const, catalog_date: releaseDate }];
      }),
      ...getCatalogResults(upcomingShowsResponse, 'tv').flatMap((item) => {
        const firstAirDate = item.first_air_date;
        if (typeof firstAirDate !== 'string' || firstAirDate <= today || firstAirDate > upcomingLimit) return [];
        if (!item.poster_path && !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        if (votes < 10 && (Number(item.popularity) || 0) < 12) return [];
        return [{ ...item, catalog_status: 'coming-soon' as const, catalog_date: firstAirDate }];
      })
    ];

    const televisionById = new Map<number, CatalogUpdateItem>();
    for (const show of [
      ...getCatalogResults(airingTodayResponse, 'tv'),
      ...getCatalogResults(onTheAirResponse, 'tv')
    ]) {
      televisionById.set(show.id, show);
    }

    const details = await Promise.all(
      Array.from(televisionById.values())
        .slice(0, 12)
        .map(async (show) => ({
          show,
          details: await fetchTmdbServerJson(`/tv/${show.id}?language=en-US`)
        }))
    );

    const newEpisodes: CatalogUpdateItem[] = [];
    for (const { show, details: tvDetails } of details) {
      if (!tvDetails) continue;

      const lastEpisode = tvDetails.last_episode_to_air as CatalogEpisode | undefined;
      if (lastEpisode && isWithinDateRange(lastEpisode.air_date, recentLimit, today)) {
        newEpisodes.push({
          ...show,
          ...tvDetails,
          media_type: 'tv',
          catalog_status: 'new-episode',
          catalog_date: lastEpisode.air_date,
          catalog_note: formatCatalogEpisode(lastEpisode)
        });
      }
    }

    // Automatically check if any "Coming Soon" candidate is ALREADY available on upstream streaming platforms!
    // As soon as a movie/series becomes streamable on upstream indexers, automatically promote it to Available Now!
    const verifiedComingSoon: CatalogUpdateItem[] = [];
    await Promise.all(
      upcomingCandidates.slice(0, 8).map(async (candidate) => {
        try {
          const mediaType = candidate.media_type === 'tv' ? 'tv' : 'movie';
          const probe = await extractDecryptedVidSrcStreams(
            mediaType,
            String(candidate.id),
            1,
            1
          );
          if (probe.streams.length > 0) {
            newEpisodes.unshift({
              ...candidate,
              catalog_status: 'new-episode',
              catalog_date: today,
              catalog_note: 'Available Now · Full HD'
            });
            return;
          }
        } catch {
          // Keep in coming soon if probe fails
        }
        verifiedComingSoon.push(candidate);
      })
    );

    const uniqueUpdates = (items: CatalogUpdateItem[]) =>
      Array.from(
        new Map(items.map((item) => [`${item.media_type}:${item.id}`, item])).values()
      );

    const snapshot: CatalogUpdatesSnapshot = {
      syncedAt: Date.now(),
      comingSoon: uniqueUpdates(verifiedComingSoon),
      newEpisodes: uniqueUpdates(newEpisodes)
    };
    catalogUpdatesSnapshot = snapshot;
    return snapshot;
  })().finally(() => {
    catalogUpdatesRefresh = null;
  });

  return catalogUpdatesRefresh;
}

function sanitizeIds(imdbId: string, tmdbId: string): { cleanImdbId: string; cleanTmdbId: string } {
  const numericTmdb = Number(tmdbId);
  const cleanTmdbId =
    Number.isFinite(numericTmdb) && numericTmdb > 0 && numericTmdb < 90000000
      ? String(numericTmdb)
      : '';

  const trimmedImdb = (imdbId || '').trim();
  const cleanImdbId =
    /^tt\d{6,10}$/.test(trimmedImdb) &&
    trimmedImdb !== `tt${cleanTmdbId}` &&
    trimmedImdb !== `tt${tmdbId}` &&
    !/^tt9\d{7,}$/.test(trimmedImdb)
      ? trimmedImdb
      : '';

  return { cleanImdbId, cleanTmdbId };
}

/**
 * Resolves canonical TMDB ID, IMDb ID, and media type ('movie' | 'tv') using TMDB /find, /search, and /external_ids
 * so items from Cinemeta, Kitsu Anime, or custom regional catalogs always map to real streamable IDs.
 */
async function resolveCanonicalIds(params: {
  title: string;
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
}): Promise<{ tmdbId: string; imdbId: string; resolvedType: 'movie' | 'tv' }> {
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);
  const cacheKey = `${params.type}|${cleanImdbId}|${cleanTmdbId}|${params.title.toLowerCase().trim()}`;
  const cached = canonicalIdCache.get(cacheKey);
  if (cached) return cached;

  let resolvedTmdbId = cleanTmdbId;
  let resolvedImdbId = cleanImdbId;
  let resolvedType: 'movie' | 'tv' = params.type;

  // 1. If we have a real IMDb ID but no TMDB ID, resolve TMDB ID via /find/{imdb_id}
  if (!resolvedTmdbId && resolvedImdbId) {
    const findData = await fetchTmdbServerJson(
      `/find/${encodeURIComponent(resolvedImdbId)}?external_source=imdb_id`
    );
    if (findData) {
      if (params.type === 'movie' && findData.movie_results?.[0]?.id) {
        resolvedTmdbId = String(findData.movie_results[0].id);
        resolvedType = 'movie';
      } else if (params.type === 'tv' && findData.tv_results?.[0]?.id) {
        resolvedTmdbId = String(findData.tv_results[0].id);
        resolvedType = 'tv';
      } else if (findData.movie_results?.[0]?.id) {
        resolvedTmdbId = String(findData.movie_results[0].id);
        resolvedType = 'movie';
      } else if (findData.tv_results?.[0]?.id) {
        resolvedTmdbId = String(findData.tv_results[0].id);
        resolvedType = 'tv';
      }
    }
  }

  // 2. If we still have no TMDB ID, search TMDB using progressive title normalizations
  const rawTitle = params.title.trim();
  const parenAltMatches = Array.from(rawTitle.matchAll(/\(([^()]{2,80})\)/g)).map((m) => m[1].trim());
  const stripSeasonSuffix = (value: string) =>
    value
      .replace(/\s*\(.*?\)\s*/g, ' ')
      .replace(/\s*(?:[:\-–—|]\s*)?(?:Season\s*\d+|\d+(?:st|nd|rd|th)\s+Season|Part\s*\d+|Cour\s*\d+|The\s+Final\s+Season).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const cleanTitle = stripSeasonSuffix(rawTitle);
  const colonPrefix = cleanTitle.split(/\s*[:\-–—|]\s*/)[0].trim();
  const searchCandidates = Array.from(
    new Set(
      [
        cleanTitle,
        colonPrefix,
        ...parenAltMatches.map((p) => stripSeasonSuffix(p)).filter((p) => !/^\d{4}$/.test(p))
      ].filter((q) => q.length >= 2)
    )
  );

  const parenLowers = parenAltMatches.map((p) => p.toLowerCase());
  for (const queryTitle of searchCandidates) {
    if (resolvedTmdbId) break;
    const [searchSpecific, searchMulti] = await Promise.all([
      fetchTmdbServerJson(`/search/${params.type}?query=${encodeURIComponent(queryTitle)}&page=1`),
      fetchTmdbServerJson(`/search/multi?query=${encodeURIComponent(queryTitle)}&page=1`)
    ]);
    const specificHit = searchSpecific?.results?.[0];
    const multiHits: any[] = (searchMulti?.results || []).filter(
      (r: any) => r && (r.media_type === 'movie' || r.media_type === 'tv') && r.id
    );
    const parenMatchedMulti = multiHits.find((r: any) => {
      const origT = String(r?.original_title || r?.original_name || '').toLowerCase();
      return origT && parenLowers.some((p) => origT.includes(p) || p.includes(origT));
    });
    const bestMulti = parenMatchedMulti || multiHits[0];

    if (specificHit?.id && bestMulti?.id) {
      const specPop = Number(specificHit.popularity) || 0;
      const multiPop = Number(bestMulti.popularity) || 0;
      if (parenMatchedMulti || (specPop < 8 && multiPop >= specPop * 4)) {
        resolvedTmdbId = String(bestMulti.id);
        resolvedType = bestMulti.media_type === 'tv' ? 'tv' : 'movie';
        break;
      }
      resolvedTmdbId = String(specificHit.id);
      resolvedType = params.type;
      break;
    } else if (specificHit?.id) {
      resolvedTmdbId = String(specificHit.id);
      resolvedType = params.type;
      break;
    } else if (bestMulti?.id) {
      resolvedTmdbId = String(bestMulti.id);
      resolvedType = bestMulti.media_type === 'tv' ? 'tv' : 'movie';
      break;
    }
  }

  // 3. If we have a TMDB ID but no IMDb ID, fetch external_ids
  if (resolvedTmdbId && !resolvedImdbId) {
    const ext = await fetchTmdbServerJson(`/${resolvedType}/${resolvedTmdbId}/external_ids`);
    if (ext?.imdb_id && /^tt\d{6,10}$/.test(String(ext.imdb_id))) {
      resolvedImdbId = String(ext.imdb_id);
    }
  }

  const out = { tmdbId: resolvedTmdbId, imdbId: resolvedImdbId, resolvedType };
  canonicalIdCache.set(cacheKey, out);
  return out;
}

/**
 * Dynamically refreshes VidSpark's `x-player-key` from its frontend bundle when rotated.
 */
async function refreshVidSparkKey(): Promise<string> {
  if (Date.now() - vidSparkKeyFetchedAt < 5 * 60 * 1000 && cachedVidSparkKey) {
    return cachedVidSparkKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${VIDSPARK_ORIGIN}/movie/693134`,
      { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedVidSparkKey;
    const html = await htmlRes.text();
    const assetPaths = Array.from(
      new Set([
        ...(html.match(/\/assets\/main-[^"']+\.js/g) || []),
        ...(html.match(/\/assets\/[^"']+\.js/g) || [])
      ])
    ).slice(0, 6);
    for (const assetPath of assetPaths) {
      try {
        const jsRes = await fetchWithTimeout(
          `${VIDSPARK_ORIGIN}${assetPath}`,
          { headers: { 'User-Agent': UPSTREAM_USER_AGENT, Referer: `${VIDSPARK_ORIGIN}/` } },
          4500
        );
        if (!jsRes.ok) continue;
        const jsText = await jsRes.text();
        const keyMatch =
          jsText.match(/x-player-key[`"']?\s*[:=]\s*[`"']([a-f0-9]{32,128})[`"']/i) ||
          jsText.match(/[`"']([a-f0-9]{64})[`"']/);
        if (keyMatch?.[1]) {
          cachedVidSparkKey = keyMatch[1];
          vidSparkKeyFetchedAt = Date.now();
          break;
        }
      } catch {
        // try next asset
      }
    }
  } catch {
    // retain last valid key
  }
  return cachedVidSparkKey;
}

/**
 * Dynamically refreshes MoviesAPI's `x-player-key` from its frontend bundle when rotated.
 */
async function refreshMoviesApiKey(): Promise<string> {
  if (Date.now() - moviesApiKeyFetchedAt < 5 * 60 * 1000 && cachedMoviesApiKey) {
    return cachedMoviesApiKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${MOVIESAPI_ORIGIN}/movie/360814`,
      { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedMoviesApiKey;
    const html = await htmlRes.text();
    const jsMatch = html.match(/\/assets\/[^"']+\.js/);
    if (!jsMatch) return cachedMoviesApiKey;
    const jsRes = await fetchWithTimeout(
      `${MOVIESAPI_ORIGIN}${jsMatch[0]}`,
      { headers: { 'User-Agent': UPSTREAM_USER_AGENT, Referer: `${MOVIESAPI_ORIGIN}/` } },
      4500
    );
    if (!jsRes.ok) return cachedMoviesApiKey;
    const jsText = await jsRes.text();
    const keyMatch =
      jsText.match(/x-player-key[`"']?\s*[:=]\s*[`"']([a-f0-9]{32,128})[`"']/i) ||
      jsText.match(/[`"']([a-f0-9]{64})[`"']/);
    if (keyMatch?.[1]) {
      cachedMoviesApiKey = keyMatch[1];
      moviesApiKeyFetchedAt = Date.now();
    }
  } catch {
    // retain last valid key
  }
  return cachedMoviesApiKey;
}

interface VidSparkSourceEntry {
  url?: string;
  source?: string;
  tracks?: Array<{ label?: string; file?: string; lang?: string }>;
}

interface VidSparkApiResponse {
  result?: boolean;
  sources?: VidSparkSourceEntry[];
  tracks?: Array<{ label?: string; file?: string; lang?: string }>;
}

function normalizeSubtitleLangCode(label: string): string {
  const lower = (label || '').trim().toLowerCase();
  if (!lower) return 'en';
  if (lower.includes('english') || lower === 'eng' || lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower.includes('hindi') || lower === 'hin' || lower === 'hi') return 'hi';
  if (lower.includes('urdu') || lower === 'urd' || lower === 'ur') return 'ur';
  if (lower.includes('spanish') || lower.includes('español') || lower === 'spa' || lower === 'es' || lower.startsWith('es-')) return 'es';
  if (lower.includes('french') || lower.includes('français') || lower === 'fre' || lower === 'fra' || lower === 'fr' || lower.startsWith('fr-')) return 'fr';
  if (lower.includes('arabic') || lower === 'ara' || lower === 'ar') return 'ar';
  if (lower.includes('japanese') || lower === 'jpn' || lower === 'ja') return 'ja';
  if (lower.includes('korean') || lower === 'kor' || lower === 'ko') return 'ko';
  if (lower.includes('german') || lower === 'ger' || lower === 'deu' || lower === 'de') return 'de';
  if (lower.includes('portuguese') || lower === 'por' || lower === 'pt' || lower.startsWith('pt-')) return 'pt';
  if (lower.includes('italian') || lower === 'ita' || lower === 'it') return 'it';
  if (lower.includes('bengali') || lower.includes('bangla') || lower === 'ben' || lower === 'bn') return 'bn';
  if (lower.includes('turkish') || lower === 'tur' || lower === 'tr') return 'tr';
  if (lower.includes('indonesian') || lower === 'ind' || lower === 'id') return 'id';
  if (lower.includes('russian') || lower === 'rus' || lower === 'ru') return 'ru';
  if (lower.includes('chinese') || lower.includes('mandarin') || lower.includes('cantonese') || lower === 'chi' || lower === 'zho' || lower === 'cmn' || lower === 'yue' || lower.startsWith('zh')) return 'zh';
  if (lower.includes('tamil') || lower === 'tam' || lower === 'ta') return 'ta';
  if (lower.includes('telugu') || lower === 'tel' || lower === 'te') return 'te';
  if (lower.includes('malayalam') || lower === 'mal' || lower === 'ml') return 'ml';
  if (lower.includes('kannada') || lower === 'kan' || lower === 'kn') return 'kn';
  if (lower.includes('marathi') || lower === 'mar' || lower === 'mr') return 'mr';
  if (lower.includes('punjabi') || lower === 'pan' || lower === 'pa') return 'pa';
  if (lower.includes('gujarati') || lower === 'guj' || lower === 'gu') return 'gu';
  if (lower.includes('thai') || lower === 'tha' || lower === 'th') return 'th';
  if (lower.includes('vietnamese') || lower === 'vie' || lower === 'vi') return 'vi';
  if (lower.includes('persian') || lower.includes('farsi') || lower === 'fas' || lower === 'per' || lower === 'fa') return 'fa';
  if (lower.includes('polish') || lower === 'pol' || lower === 'pl') return 'pl';
  if (lower.includes('dutch') || lower === 'nld' || lower === 'dut' || lower === 'nl') return 'nl';
  if (lower.includes('swedish') || lower === 'swe' || lower === 'sv') return 'sv';
  if (lower.includes('norwegian') || lower === 'nor' || lower === 'no') return 'no';
  if (lower.includes('danish') || lower === 'dan' || lower === 'da') return 'da';
  if (lower.includes('finnish') || lower === 'fin' || lower === 'fi') return 'fi';
  if (lower.includes('greek') || lower === 'ell' || lower === 'gre' || lower === 'el') return 'el';
  if (lower.includes('czech') || lower === 'ces' || lower === 'cze' || lower === 'cs') return 'cs';
  if (lower.includes('hungarian') || lower === 'hun' || lower === 'hu') return 'hu';
  if (lower.includes('romanian') || lower === 'ron' || lower === 'rum' || lower === 'ro') return 'ro';
  if (lower.includes('ukrainian') || lower === 'ukr' || lower === 'uk') return 'uk';
  if (lower.includes('hebrew') || lower === 'heb' || lower === 'he' || lower === 'iw') return 'he';
  if (lower.includes('malay') || lower === 'msa' || lower === 'may' || lower === 'ms') return 'ms';
  if (lower.includes('filipino') || lower.includes('tagalog') || lower === 'fil' || lower === 'tgl' || lower === 'tl') return 'tl';
  if (lower.includes('swahili') || lower === 'swa' || lower === 'sw') return 'sw';
  if (lower.includes('burmese') || lower === 'mya' || lower === 'bur' || lower === 'my') return 'my';
  if (lower.includes('khmer') || lower === 'khm' || lower === 'km') return 'km';
  if (lower.includes('nepali') || lower === 'nep' || lower === 'ne') return 'ne';
  if (lower.includes('sinhala') || lower === 'sin' || lower === 'si') return 'si';
  if (lower.includes('pashto') || lower === 'pus' || lower === 'ps') return 'ps';
  if (lower.includes('kurdish') || lower === 'kur' || lower === 'ckb' || lower === 'kmr' || lower === 'ku') return 'ku';
  return lower.slice(0, 2) || 'en';
}

let vidSparkQueueChain: Promise<unknown> = Promise.resolve();
let lastVidSparkRequestAt = 0;

function enqueueVidSparkFetch(url: string, options: RequestInit, timeoutMs = 4000): Promise<Response> {
  const run = async (): Promise<Response> => {
    const now = Date.now();
    const waitMs = Math.max(0, 220 - (now - lastVidSparkRequestAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastVidSparkRequestAt = Date.now();
    return fetchWithTimeout(url, options, timeoutMs);
  };
  const next = vidSparkQueueChain.then(run, run);
  vidSparkQueueChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

let vidSparkCooldownUntil = 0;

async function fetchVidSparkSource(
  type: 'movie' | 'tv',
  tmdbId: string,
  season: number,
  episode: number,
  sourceName: 'w7dn' | 'vjej' | 'p9fx'
): Promise<VidSparkApiResponse | null> {
  if (Date.now() < vidSparkCooldownUntil) {
    return null;
  }
  const pathPart =
    type === 'tv'
      ? `/api/vidora/v1/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}?source=${sourceName}`
      : `/api/vidora/v1/movie/${encodeURIComponent(tmdbId)}?source=${sourceName}`;
  const url = `${VIDSPARK_ORIGIN}${pathPart}`;

  const doRequest = async (key: string) =>
    enqueueVidSparkFetch(
      url,
      {
        headers: {
          'User-Agent': UPSTREAM_USER_AGENT,
          Referer: `${VIDSPARK_ORIGIN}/`,
          Origin: VIDSPARK_ORIGIN,
          'x-player-key': key
        }
      },
      2600
    );

  try {
    let res = await doRequest(cachedVidSparkKey);
    if (res.status === 429) {
      vidSparkCooldownUntil = Date.now() + 30_000;
      return null;
    }
    if (res.status === 502 || res.status === 503) {
      await new Promise((r) => setTimeout(r, 250));
      res = await doRequest(cachedVidSparkKey);
    }
    if (res.status === 401 || res.status === 403) {
      const freshKey = await refreshVidSparkKey();
      if (freshKey) {
        res = await doRequest(freshKey);
      }
    }
    if (!res.ok) return null;
    const data = (await res.json()) as VidSparkApiResponse;
    return data?.result ? data : null;
  } catch {
    vidSparkCooldownUntil = Date.now() + 5 * 60 * 1000;
    return null;
  }
}

async function fetchOpenSubtitlesTracks(
  type: 'movie' | 'tv',
  imdbId: string,
  season: number,
  episode: number
): Promise<ResolvedSubtitleTrack[]> {
  if (!/^tt\d{6,10}$/.test(imdbId)) return [];
  try {
    const endpoint =
      type === 'tv'
        ? `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json`
        : `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`;
    const res = await fetchWithTimeout(endpoint, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 4500);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      subtitles?: Array<{ url?: string; lang?: string }>;
    };
    const items = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const langLabels: Record<string, string> = {
      eng: 'English',
      hin: 'Hindi',
      urd: 'Urdu',
      spa: 'Spanish',
      fre: 'French',
      ara: 'Arabic',
      ger: 'German',
      jpn: 'Japanese',
      kor: 'Korean',
      por: 'Portuguese',
      tur: 'Turkish',
      ind: 'Indonesian',
      ben: 'Bengali',
      ita: 'Italian',
      rus: 'Russian'
    };
    const out: ResolvedSubtitleTrack[] = [];
    const seenLangs = new Set<string>();
    const preferredOrder = ['eng', 'hin', 'urd', 'spa', 'fre', 'ara', 'kor', 'jpn', 'ger', 'por'];
    const sorted = [...items].sort((a, b) => {
      const ai = preferredOrder.indexOf(String(a.lang || '').toLowerCase());
      const bi = preferredOrder.indexOf(String(b.lang || '').toLowerCase());
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
    for (const item of sorted) {
      if (!item?.url || !/^https?:\/\//i.test(item.url)) continue;
      const rawLang = String(item.lang || 'eng').toLowerCase();
      if (seenLangs.has(rawLang)) continue;
      seenLangs.add(rawLang);
      const label = langLabels[rawLang] || rawLang.toUpperCase();
      out.push({
        label,
        lang: normalizeSubtitleLangCode(label),
        url: `/api/subtitle-proxy?url=${encodeURIComponent(item.url)}`
      });
      if (out.length >= 12) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function extractVidSparkStreams(
  type: 'movie' | 'tv',
  tmdbId: string,
  season: number,
  episode: number
): Promise<{ streams: string[]; tracks: ResolvedSubtitleTrack[] }> {
  if (!/^\d{1,9}$/.test(tmdbId)) {
    return { streams: [], tracks: [] };
  }

  const rawCacheKey = `vs:${type}:${tmdbId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1000) {
    return { streams: cachedRaw.streams, tracks: cachedRaw.tracks };
  }

  const [w7dn, vjej] = await Promise.all([
    fetchVidSparkSource(type, tmdbId, season, episode, 'w7dn'),
    fetchVidSparkSource(type, tmdbId, season, episode, 'vjej')
  ]);

  const streams: string[] = [];
  const collectRespStreams = (resp: VidSparkApiResponse | null) => {
    const fallbackWrapped: string[] = [];
    for (const src of resp?.sources || []) {
      if (typeof src?.url === 'string' && /^https?:\/\//i.test(src.url)) {
        // Skip MPEG-DASH .mpd feeds that Hls.js cannot decode; unwrap /proxy?url=... directly first
        if (src.url.includes('/dash-mpd')) continue;
        const resolvedUrl = unwrapVidSparkProxyUrl(src.url);
        registerVidSparkHost(resolvedUrl);
        if (!streams.includes(resolvedUrl)) {
          streams.push(resolvedUrl);
        }
        if (src.url !== resolvedUrl) {
          registerVidSparkHost(src.url);
          registerHostHeaderOverride(src.url, VIDSPARK_ORIGIN, `${VIDSPARK_ORIGIN}/`);
          if (!fallbackWrapped.includes(src.url)) {
            fallbackWrapped.push(src.url);
          }
        }
      }
    }
    for (const wrappedUrl of fallbackWrapped) {
      if (!streams.includes(wrappedUrl)) {
        streams.push(wrappedUrl);
      }
    }
  };
  collectRespStreams(w7dn);
  collectRespStreams(vjej);

  const tracks: ResolvedSubtitleTrack[] = [];
  const seenLabels = new Set<string>();
  const collectTracks = (list?: Array<{ label?: string; file?: string; lang?: string }>) => {
    for (const t of list || []) {
      if (!t?.file || !/^https?:\/\//i.test(t.file)) continue;
      const label = String(t.label || 'English').trim();
      if (seenLabels.has(label.toLowerCase())) continue;
      seenLabels.add(label.toLowerCase());
      tracks.push({
        label,
        lang: normalizeSubtitleLangCode(t.lang || label),
        url: `/api/subtitle-proxy?url=${encodeURIComponent(t.file)}`
      });
    }
  };
  for (const resp of [w7dn, vjej]) {
    collectTracks(resp?.tracks);
    for (const src of resp?.sources || []) {
      collectTracks(src?.tracks);
    }
  }

  if (streams.length > 0 || tracks.length > 0) {
    rawVidSrcCache.set(rawCacheKey, {
      streams,
      tracks,
      timestamp: Date.now()
    });
  }

  return { streams, tracks };
}

function decryptVidRockUrl(encrypted: string): string {
  try {
    let b64 = encrypted.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const buf = Buffer.from(b64, 'base64');
    if (buf.length <= 28) return '';
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(buf.length - 16);
    const ciphertext = buf.subarray(12, buf.length - 16);
    const keyBuf = Buffer.from(cachedVidRockKey, 'hex');
    if (keyBuf.length !== 32) return '';
    const decipher = createDecipheriv('aes-256-gcm', keyBuf, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8').trim();
  } catch {
    return '';
  }
}

async function refreshVidRockKey(): Promise<string> {
  if (Date.now() - vidRockKeyFetchedAt < 10 * 60 * 1000 && cachedVidRockKey) {
    return cachedVidRockKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${VIDROCK_ORIGIN}/movie/693134`,
      { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedVidRockKey;
    const html = await htmlRes.text();
    const assetPaths = Array.from(new Set(html.match(/\/assets\/[^"']+\.js/g) || [])).slice(0, 5);
    for (const assetPath of assetPaths) {
      const jsRes = await fetchWithTimeout(
        `${VIDROCK_ORIGIN}${assetPath}`,
        { headers: { 'User-Agent': UPSTREAM_USER_AGENT, Referer: `${VIDROCK_ORIGIN}/` } },
        4000
      ).catch(() => null);
      if (!jsRes?.ok) continue;
      const jsText = await jsRes.text();
      const keyMatch = jsText.match(/[`"']([a-f0-9]{64})[`"']/);
      if (keyMatch?.[1]) {
        cachedVidRockKey = keyMatch[1];
        vidRockKeyFetchedAt = Date.now();
        break;
      }
    }
  } catch {
    // retain cached key
  }
  return cachedVidRockKey;
}

interface PreVerifiedStreamMeta extends VidQueenCandidate {
  rewritten?: string;
  rawM3u8?: string;
}

const vidRockResultCache = new Map<
  string,
  {
    streams: string[];
    dubTracks: ResolvedDubTrack[];
    sourceTags?: Record<string, string>;
    verifiedMeta?: Record<string, PreVerifiedStreamMeta>;
    timestamp: number;
  }
>();

/**
 * Extracts multi-server HD (up to 1080p/4K) and multi-language HLS streams from VidRock,
 * decrypting per-server AES-256-GCM URLs, grouping resolution pairs (e.g. Lyra 720p + Elara 480p),
 * and splitting muxed multi-audio MPEG-TS streams into isolated language tracks.
 */
async function extractVidRockStreams(params: {
  type: 'movie' | 'tv';
  tmdbId: string;
  season: number;
  episode: number;
  originalLanguageCode: string;
  category?: string;
}): Promise<{
  streams: string[];
  dubTracks: ResolvedDubTrack[];
  sourceTags?: Record<string, string>;
  verifiedMeta?: Record<string, PreVerifiedStreamMeta>;
}> {
  const { type, tmdbId, season, episode, originalLanguageCode, category } = params;
  if (!/^\d{1,9}$/.test(tmdbId)) {
    return { streams: [], dubTracks: [] };
  }

  const cacheKey = `vr:v3:${type}:${category || ''}:${tmdbId}:${season}:${episode}`;
  const cached = vidRockResultCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 20 * 60 * 1000) {
    return {
      streams: cached.streams,
      dubTracks: cached.dubTracks,
      sourceTags: cached.sourceTags,
      verifiedMeta: cached.verifiedMeta
    };
  }

  const apiUrl =
    type === 'tv'
      ? `${VIDROCK_ORIGIN}/api/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}`
      : `${VIDROCK_ORIGIN}/api/movie/${encodeURIComponent(tmdbId)}`;

  try {
    const fetchVrApi = async (timeoutMs: number) =>
      fetchWithTimeout(
        apiUrl,
        {
          headers: {
            Origin: VIDROCK_ORIGIN,
            Referer: `${VIDROCK_ORIGIN}/`,
            'User-Agent': UPSTREAM_USER_AGENT,
            Accept: 'application/json'
          }
        },
        timeoutMs
      );
    let res = await fetchVrApi(2400).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) {
      res = await fetchVrApi(3200).catch(() => null);
    }
    if (!res || !res.ok) return { streams: [], dubTracks: [] };
    const json = (await res.json().catch(() => null)) as Record<
      string,
      { url?: string; language?: string }
    > | null;
    if (!json || typeof json !== 'object') return { streams: [], dubTracks: [] };

    const decryptedEntries: Array<{ server: string; url: string; rawLang: string }> = [];
    let anyDecryptFailed = false;
    for (const [server, entry] of Object.entries(json)) {
      if (!entry || typeof entry.url !== 'string' || !entry.url) continue;
      const dec = decryptVidRockUrl(entry.url);
      if (!dec) {
        anyDecryptFailed = true;
        continue;
      }
      if (isPublicHttpUrl(dec) && !isPreviewOrShortClipUrl(dec)) {
        decryptedEntries.push({
          server,
          url: dec,
          rawLang: String(entry.language || '').trim()
        });
      }
    }

    if (decryptedEntries.length === 0 && anyDecryptFailed) {
      await refreshVidRockKey();
      for (const [server, entry] of Object.entries(json)) {
        if (!entry || typeof entry.url !== 'string' || !entry.url) continue;
        const dec = decryptVidRockUrl(entry.url);
        if (dec && isPublicHttpUrl(dec) && !isPreviewOrShortClipUrl(dec)) {
          decryptedEntries.push({
            server,
            url: dec,
            rawLang: String(entry.language || '').trim()
          });
        }
      }
    }

    if (decryptedEntries.length === 0) return { streams: [], dubTracks: [] };

    for (const entry of decryptedEntries) {
      registerVidSparkHost(entry.url);
      registerHostHeaderOverride(entry.url, VIDROCK_ORIGIN, `${VIDROCK_ORIGIN}/`);
    }

    interface VerifiedVrEntry {
      server: string;
      url: string;
      rawLang: string;
      langMeta: { code: string; name: string; nativeName: string };
      m3u8Text: string;
      rewritten: string;
      maxHeight: number;
      hostGroup: string;
      isMaster: boolean;
      isMultiVariant: boolean;
      durationSec: number;
      hasEndlist: boolean;
      ttfbMs: number;
      sourceTag: string;
    }

    const origMeta = findDubLangMeta(originalLanguageCode);
    const neutralMeta = { code: 'und', name: 'Source Audio', nativeName: 'Default' };
    const verified: VerifiedVrEntry[] = [];

    // Probe up to 14 entries concurrently, but resolve early once fast HD mirrors arrive so 1-2 slow hosts never stall playback
    let softCutoffTimer: ReturnType<typeof setTimeout> | null = null;
    let resolveRace: (() => void) | null = null;
    const raceGate = new Promise<void>((resolve) => {
      resolveRace = resolve;
    });
    const armCutoff = (delayMs: number) => {
      if (softCutoffTimer) return;
      softCutoffTimer = setTimeout(() => {
        resolveRace?.();
      }, delayMs);
    };

    const probeTasks = Promise.all(
      decryptedEntries.slice(0, 14).map(async (entry) => {
        try {
          const t0 = Date.now();
          const r = await fetchWithTimeout(
            entry.url,
            { headers: getUpstreamStreamHeaders(entry.url) },
            2800
          );
          if (!r.ok) return;
          const text = await r.text();
          const ttfbMs = Date.now() - t0;
          if (!text.trimStart().startsWith('#EXTM3U')) return;
          const playlistStats = sumM3u8DurationSeconds(text);
          const isMaster = playlistStats.isMaster;
          let finalDurationSec = playlistStats.durationSec;
          let finalHasEndlist = playlistStats.hasEndlist;
          let rawChildForProbe = '';
          let rawChildUrlForProbe = '';

          if (!isMaster) {
            if (!isVodDurationValid(type, category, playlistStats.durationSec, playlistStats.hasEndlist)) {
              return;
            }
          } else {
            // Inspect top variant URL for preview filename or 10-minute VOD clip length
            const masterLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const firstVarRel = masterLines.find((l) => !l.startsWith('#'));
            if (firstVarRel) {
              try {
                const topVarUrl = new URL(firstVarRel, entry.url).href;
                if (isPreviewOrShortClipUrl(topVarUrl)) return;
                const vrChild = await fetchWithTimeout(
                  topVarUrl,
                  { headers: getUpstreamStreamHeaders(topVarUrl) },
                  1400
                );
                if (vrChild.ok) {
                  const childText = await vrChild.text();
                  if (childText.trimStart().startsWith('#EXTM3U')) {
                    const childStats = sumM3u8DurationSeconds(childText);
                    if (!childStats.isMaster && !isVodDurationValid(type, category, childStats.durationSec, childStats.hasEndlist)) {
                      return;
                    }
                    if (!childStats.isMaster) {
                      finalDurationSec = childStats.durationSec;
                      finalHasEndlist = childStats.hasEndlist;
                      rawChildForProbe = childText;
                      rawChildUrlForProbe = topVarUrl;
                    }
                    cacheM3u8Playlist(topVarUrl, rewriteAndPrioritizeM3u8(childText, topVarUrl, 0, false));
                  }
                }
              } catch {
                // proceed if child check fails softly
              }
            }
          }

          const hasPoisonedLeadSegments = async (mediaM3u8: string, baseUrl: string): Promise<boolean> => {
            if (!/(?:tiktokcdn\.com|ngcloud\.app|planetaryodyssey\.xyz)/i.test(`${baseUrl}\n${mediaM3u8}`)) {
              return false;
            }
            const segLines = mediaM3u8
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l && !l.startsWith('#'))
              .slice(0, 3);
            const probeResults = await Promise.all(
              segLines.map(async (segLine) => {
                try {
                  const segUrl = new URL(segLine, baseUrl).href;
                  const probeRes = await fetchWithTimeout(
                    segUrl,
                    { headers: { ...getUpstreamStreamHeaders(segUrl), Range: 'bytes=0-511' } },
                    1600
                  );
                  if (!probeRes.ok && probeRes.status !== 206) return true;
                  const rangeHeader = probeRes.headers.get('content-range') || '';
                  const totalMatch = rangeHeader.match(/\/(\d+)\s*$/);
                  const knownTotal = totalMatch ? Number(totalMatch[1]) : undefined;
                  const probeBuf = Buffer.from(await probeRes.arrayBuffer());
                  return isPoisonedDummySegment(probeBuf, probeRes.headers.get('content-type') || '', knownTotal);
                } catch {
                  return true;
                }
              })
            );
            return probeResults.some(Boolean);
          };

          if (isMaster) {
            if (rawChildForProbe && (await hasPoisonedLeadSegments(rawChildForProbe, rawChildUrlForProbe))) {
              return;
            }
          } else if (await hasPoisonedLeadSegments(text, entry.url)) {
            return;
          }
          const rewritten = rewriteAndPrioritizeM3u8(text, entry.url, 0, false);
          cacheM3u8Playlist(entry.url, rewritten);
          const maxHeight = getM3u8MaxHeight(text, entry.url);
          const levelMatches = text.match(/#EXT-X-STREAM-INF/g);
          const isMultiVariant = Boolean(levelMatches && levelMatches.length >= 2);
          let hostGroup = 'other';
          try {
            const parts = new URL(entry.url).hostname.toLowerCase().split('.');
            hostGroup = parts.slice(-2).join('.');
          } catch {
            // ignore
          }
          const safeInitial = resolveTrackLangSafely({
            rawLang: entry.rawLang,
            tsPidCount: 0,
            originalLanguageCode
          });
          const langMeta =
            safeInitial.code === 'und'
              ? neutralMeta
              : findDubLangMeta(safeInitial.code, neutralMeta);

          verified.push({
            server: entry.server,
            url: entry.url,
            rawLang: entry.rawLang,
            langMeta,
            m3u8Text: text,
            rewritten,
            maxHeight,
            hostGroup,
            isMaster,
            isMultiVariant,
            durationSec: finalDurationSec,
            hasEndlist: finalHasEndlist,
            ttfbMs,
            sourceTag: inferSourceTagFromUrl(entry.url, `vidrock_${entry.server}`)
          });

          if (verified.some((v) => v.maxHeight >= 720 || v.isMaster) && verified.length >= 2) {
            armCutoff(550);
          } else if (verified.length >= 1) {
            armCutoff(1100);
          }
        } catch {
          // ignore dead server entry
        }
      })
    );

    await Promise.race([probeTasks, raceGate]);
    if (softCutoffTimer) {
      clearTimeout(softCutoffTimer);
      softCutoffTimer = null;
    }

    if (verified.length === 0) return { streams: [], dubTracks: [] };

    const serverOrderRank = (s: string): number => {
      if (/^nova$/i.test(s)) return 0;
      if (/^astra$/i.test(s)) return 1;
      if (/^lyra$/i.test(s)) return 2;
      if (/^elara$/i.test(s)) return 3;
      return 10;
    };

    const sortedVerified = [...verified].sort((a, b) => {
      const aHd = a.maxHeight >= 1080 ? 1 : 0;
      const bHd = b.maxHeight >= 1080 ? 1 : 0;
      if (bHd !== aHd) return bHd - aHd;
      if (b.maxHeight !== a.maxHeight) return b.maxHeight - a.maxHeight;
      if (a.ttfbMs !== b.ttfbMs && Math.abs(a.ttfbMs - b.ttfbMs) > 150) return a.ttfbMs - b.ttfbMs;
      return serverOrderRank(a.server) - serverOrderRank(b.server);
    });

    const orderedStreams: string[] = [];
    const dubTracks: ResolvedDubTrack[] = [];
    const sourceTags: Record<string, string> = {};
    for (const v of sortedVerified) {
      sourceTags[v.url] = v.sourceTag;
    }

    const masterProbePromises = sortedVerified
      .filter((v) => v.isMaster)
      .map(async (v) => {
        if (!orderedStreams.includes(v.url)) {
          orderedStreams.push(v.url);
        }
        const proxied = `/api/hls-proxy?url=${encodeURIComponent(v.url)}`;
        const embeddedRenditions = parseHlsAudioRenditions(v.m3u8Text, origMeta);
        if (embeddedRenditions.length > 1) {
          for (const ar of embeddedRenditions) {
            dubTracks.push({
              id: `vr-hls:${v.server.toLowerCase()}:${ar.index}:${ar.lang}`,
              lang: ar.lang,
              languageName: ar.languageName,
              nativeName: ar.nativeName,
              label: `${ar.languageName} · ${ar.label}`,
              sourceType: 'hls-audio',
              streamUrl: proxied,
              audioTrackIndex: ar.index,
              isOriginal: ar.isOriginal || ar.lang === originalLanguageCode,
              provider: `VidRock (${v.server})`
            });
          }
          return;
        }
        const tsPids = await probeTsAudioPids(v.m3u8Text, v.url);
        if (tsPids.length > 1) {
          for (const p of tsPids) {
            const safePid = resolveTrackLangSafely({
              rawLang: '',
              tsPidLang: p.lang,
              tsPidCount: tsPids.length,
              originalLanguageCode
            });
            const pidMeta =
              safePid.code === 'und'
                ? { code: 'und', name: `Audio PID ${p.pid}`, nativeName: 'Default' }
                : findDubLangMeta(safePid.code, neutralMeta);
            const isOrig = safePid.isOriginal;
            dubTracks.push({
              id: `vr-pid:${v.server.toLowerCase()}:${p.pid}:${pidMeta.code}`,
              lang: pidMeta.code,
              languageName: pidMeta.name,
              nativeName: pidMeta.nativeName,
              label: isOrig
                ? `${pidMeta.name} (Original · ${v.maxHeight >= 1080 ? '1080p' : 'HD'} HLS)`
                : `${pidMeta.name} (${pidMeta.nativeName}) · Dubbed`,
              sourceType: 'hls-dub',
              streamUrl: `/api/hls-proxy?url=${encodeURIComponent(v.url)}&apid=${p.pid}`,
              isOriginal: isOrig,
              provider: `VidRock (${v.server})`
            });
          }
          return;
        }
        const safeSingle = resolveTrackLangSafely({
          rawLang: v.rawLang,
          tsPidLang: tsPids[0]?.lang,
          tsPidCount: tsPids.length,
          originalLanguageCode
        });
        const effectiveMeta =
          safeSingle.code === 'und'
            ? neutralMeta
            : findDubLangMeta(safeSingle.code, v.langMeta);
        const isOrig = safeSingle.isOriginal;
        const qualTag = v.maxHeight >= 2160 ? '4K' : v.maxHeight >= 1080 ? '1080p' : v.maxHeight >= 720 ? '720p' : 'HD';
        dubTracks.push({
          id: `vr:${effectiveMeta.code}:${v.server.toLowerCase()}`,
          lang: effectiveMeta.code,
          languageName: effectiveMeta.name,
          nativeName: effectiveMeta.nativeName,
          label: isOrig
            ? `${effectiveMeta.name} (Original · ${qualTag} HLS)`
            : effectiveMeta.code === 'und'
              ? `Source Stream (${qualTag} HLS)`
              : `${effectiveMeta.name} (${effectiveMeta.nativeName}) · ${qualTag} Dub`,
          sourceType: 'hls-dub',
          streamUrl: proxied,
          isOriginal: isOrig,
          provider: `VidRock (${v.server})`
        });
      });

    for (const v of sortedVerified) {
      if (!v.isMaster && v.maxHeight >= 1080 && !orderedStreams.includes(v.url)) {
        orderedStreams.push(v.url);
      }
    }

    const groupedByLangHost = new Map<string, VerifiedVrEntry[]>();
    for (const v of sortedVerified) {
      if (v.isMaster) continue;
      const gKey = `${v.langMeta.code}|${v.hostGroup}`;
      const list = groupedByLangHost.get(gKey) || [];
      list.push(v);
      groupedByLangHost.set(gKey, list);
    }

    const groupProbePromises = Array.from(groupedByLangHost.entries()).map(async ([gKey, group]) => {
      const variants = group
        .filter((g) => g.maxHeight > 0)
        .map((g) => ({
          height: g.maxHeight,
          width: Math.round((g.maxHeight * 16) / 9),
          bandwidth: g.maxHeight * 3500,
          url: g.url
        }));
      const primary = group[0];
      const primaryProxied =
        variants.length > 1
          ? buildAdaptiveMasterProxyUrl(variants, primary.url)
          : `/api/hls-proxy?url=${encodeURIComponent(primary.url)}`;

      const isOrigOrEn =
        primary.langMeta.code === originalLanguageCode || primary.langMeta.code === 'en';
      if (isOrigOrEn) {
        if (!orderedStreams.includes(primary.url)) {
          orderedStreams.push(primary.url);
        }
      }

      const embeddedRenditions = parseHlsAudioRenditions(primary.m3u8Text, origMeta);
      if (embeddedRenditions.length > 1) {
        for (const ar of embeddedRenditions) {
          dubTracks.push({
            id: `vr-hls:${gKey}:${ar.index}:${ar.lang}`,
            lang: ar.lang,
            languageName: ar.languageName,
            nativeName: ar.nativeName,
            label: `${ar.languageName} · ${ar.label}`,
            sourceType: 'hls-audio',
            streamUrl: primaryProxied,
            audioTrackIndex: ar.index,
            isOriginal: ar.isOriginal || ar.lang === originalLanguageCode,
            provider: `VidRock (${primary.server})`
          });
        }
        return;
      }

      const tsPids = await probeTsAudioPids(primary.m3u8Text, primary.url);
      if (tsPids.length > 1) {
        for (const p of tsPids) {
          const safePid = resolveTrackLangSafely({
            rawLang: '',
            tsPidLang: p.lang,
            tsPidCount: tsPids.length,
            originalLanguageCode
          });
          const pidMeta =
            safePid.code === 'und'
              ? { code: 'und', name: `Audio PID ${p.pid}`, nativeName: 'Default' }
              : findDubLangMeta(safePid.code, neutralMeta);
          const pidProxied =
            variants.length > 1
              ? buildAdaptiveMasterProxyUrl(variants, primary.url, p.pid)
              : `/api/hls-proxy?url=${encodeURIComponent(primary.url)}&apid=${p.pid}`;
          const isOrig = safePid.isOriginal;
          dubTracks.push({
            id: `vr-pid:${gKey}:${p.pid}:${pidMeta.code}`,
            lang: pidMeta.code,
            languageName: pidMeta.name,
            nativeName: pidMeta.nativeName,
            label: isOrig
              ? `${pidMeta.name} (Original · HD HLS)`
              : `${pidMeta.name} (${pidMeta.nativeName}) · Dubbed`,
            sourceType: 'hls-dub',
            streamUrl: pidProxied,
            isOriginal: isOrig,
            provider: 'Multi-Audio HLS'
          });
        }
        return;
      }

      const safeGroupLang = resolveTrackLangSafely({
        rawLang: primary.rawLang,
        tsPidLang: tsPids[0]?.lang,
        tsPidCount: tsPids.length,
        originalLanguageCode
      });
      const effectiveMeta =
        safeGroupLang.code === 'und'
          ? neutralMeta
          : findDubLangMeta(safeGroupLang.code, primary.langMeta);
      const isOrig = safeGroupLang.isOriginal;
      dubTracks.push({
        id: `vr:${effectiveMeta.code}:${primary.server.toLowerCase()}`,
        lang: effectiveMeta.code,
        languageName: effectiveMeta.name,
        nativeName: effectiveMeta.nativeName,
        label: isOrig
          ? `${effectiveMeta.name} (Original · HD HLS)`
          : effectiveMeta.code === 'und'
            ? 'Source Stream (HD HLS)'
            : `${effectiveMeta.name} (${effectiveMeta.nativeName}) · Dubbed`,
        sourceType: 'hls-dub',
        streamUrl: primaryProxied,
        isOriginal: isOrig,
        provider: `VidRock (${group.map((g) => g.server).join('/')})`
      });
    });

    const groupedByLangOnly = new Map<string, VerifiedVrEntry[]>();
    for (const v of sortedVerified) {
      if (v.isMaster || v.maxHeight <= 0 || v.langMeta.code === 'und') continue;
      const lList = groupedByLangOnly.get(v.langMeta.code) || [];
      lList.push(v);
      groupedByLangOnly.set(v.langMeta.code, lList);
    }

    await Promise.race([
      Promise.all([...masterProbePromises, ...groupProbePromises]),
      new Promise<void>((r) => setTimeout(r, 2200))
    ]);

    for (const [langCode, langGroup] of groupedByLangOnly.entries()) {
      const langVariants = getDistinctHlsVariants(
        langGroup.map((g) => ({
          height: g.maxHeight,
          width: Math.round((g.maxHeight * 16) / 9),
          bandwidth: g.maxHeight >= 2160 ? 14500000 : g.maxHeight >= 1080 ? 5200000 : g.maxHeight * 3500,
          url: g.url
        }))
      );
      if (langVariants.length >= 2) {
        const adaptiveUrl = buildAdaptiveMasterProxyUrl(langVariants, langGroup[0].url);
        const existingDubIdx = dubTracks.findIndex(
          (d) => d.lang === langCode && d.sourceType === 'hls-dub' && d.provider?.startsWith('VidRock')
        );
        if (existingDubIdx >= 0 && !dubTracks[existingDubIdx].streamUrl?.startsWith('/api/hls-master')) {
          dubTracks[existingDubIdx] = {
            ...dubTracks[existingDubIdx],
            streamUrl: adaptiveUrl
          };
        }
      }
    }

    const verifiedMeta: Record<string, PreVerifiedStreamMeta> = {};
    for (const v of sortedVerified) {
      if (!orderedStreams.includes(v.url)) {
        orderedStreams.push(v.url);
      }
      verifiedMeta[v.url] = {
        rawUrl: v.url,
        proxiedUrl: `/api/hls-proxy?url=${encodeURIComponent(v.url)}`,
        rewritten: v.rewritten,
        rawM3u8: v.m3u8Text,
        maxHeight: v.maxHeight,
        ttfbMs: v.ttfbMs,
        durationSec: v.durationSec,
        hasEndlist: v.hasEndlist,
        isMultiVariant: v.isMultiVariant,
        sourceTag: v.sourceTag
      };
    }

    if (orderedStreams.length > 0 || dubTracks.length > 0) {
      vidRockResultCache.set(cacheKey, {
        streams: orderedStreams,
        dubTracks,
        sourceTags,
        verifiedMeta,
        timestamp: Date.now()
      });
    }

    return { streams: orderedStreams, dubTracks, sourceTags, verifiedMeta };
  } catch {
    return { streams: [], dubTracks: [] };
  }
}

/**
 * Reverse-engineered VidSrc (vsembed.ru -> stellarconductornexus -> data.vidsrc.sh)
 * secondary fallback extractor.
 */
let vidsrcOutageUntil = 0;

async function extractDecryptedVidSrcStreams(
  type: 'movie' | 'tv',
  streamId: string,
  season: number,
  episode: number
): Promise<{ streams: string[]; backdrop?: string }> {
  if (!streamId || streamId === 'undefined' || streamId === 'null') {
    return { streams: [] };
  }

  const rawCacheKey = `vsembed:${type}:${streamId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1000) {
    return { streams: cachedRaw.streams, backdrop: cachedRaw.backdrop };
  }

  if (Date.now() < vidsrcOutageUntil) {
    return { streams: [] };
  }

  try {
    const vsPath =
      type === 'movie'
        ? `/vs_src.php?type=movie&id=${encodeURIComponent(streamId)}`
        : `/vs_src.php?type=tv&id=${encodeURIComponent(streamId)}&season=${season}&episode=${episode}`;

    const vsHeaders = {
      Referer: 'https://vsembed.ru/',
      'User-Agent': UPSTREAM_USER_AGENT
    };

    const r1 = await enqueueVsembedFetch(`https://vsembed.ru${vsPath}`, { headers: vsHeaders }, 2000);
    if (r1.status === 429 || r1.status >= 500) {
      vidsrcOutageUntil = Date.now() + 2 * 60 * 1000;
      return { streams: [] };
    }
    if (!r1.ok) return { streams: [] };

    const j1 = (await r1.json()) as { src?: string };
    if (!j1?.src) return { streams: [] };

    const landingUrl = j1.src;
    const origin = new URL(landingUrl).origin;
    activePlayerOrigin = origin;

    let r2: Response;
    try {
      r2 = await fetchWithTimeout(
        landingUrl,
        {
          headers: {
            Referer: 'https://vsembed.ru/',
            'User-Agent': UPSTREAM_USER_AGENT
          }
        },
        2200
      );
    } catch {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1000;
      return { streams: [] };
    }

    if (r2.status >= 500 || r2.status === 429) {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1000;
      return { streams: [] };
    }
    if (!r2.ok) return { streams: [] };

    const landingHtml = await r2.text();
    const playerUrlMatch = landingHtml.match(/"playerUrl":"([^"]+)"/);
    if (!playerUrlMatch) return { streams: [] };

    const playerUrl = origin + playerUrlMatch[1].replace(/\\u0026/g, '&');
    const r3 = await fetchWithTimeout(
      playerUrl,
      {
        headers: {
          Referer: landingUrl,
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      2500
    );
    if (!r3.ok) return { streams: [] };

    const playerHtml = await r3.text();
    const cfgMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{[^;]+\});/);
    if (!cfgMatch) return { streams: [] };

    const cfg = JSON.parse(cfgMatch[1]) as {
      api?: string;
      streamBase?: string;
      season?: number | string;
      episode?: number | string;
      apiToken?: string;
    };
    const baseApi: string | undefined =
      cfg.api ||
      (cfg.streamBase
        ? `${cfg.streamBase}&season=${cfg.season || season}&episode=${cfg.episode || episode}&stream_urls`
        : undefined);

    if (!baseApi || !cfg.apiToken) {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1000;
      return { streams: [] };
    }

    const apiUrl = `${baseApi}${baseApi.includes('?') ? '&' : '?'}api_token=${encodeURIComponent(cfg.apiToken)}`;
    const apiRes = await fetchWithTimeout(
      apiUrl,
      {
        headers: {
          Referer: `${origin}/`,
          Origin: origin,
          'User-Agent': UPSTREAM_USER_AGENT,
          Accept: 'application/json'
        }
      },
      2800
    );
    if (!apiRes.ok) return { streams: [] };

    const apiJson = (await apiRes.json()) as {
      status_code?: string | number;
      vs?: { w?: string | number; wasm?: string; wasm_url?: string };
      data?: { stream_urls?: string | string[]; backdrop?: string };
    };

    if (!apiJson?.data || String(apiJson.status_code) === '404') {
      return { streams: [] };
    }

    if (Array.isArray(apiJson.data.stream_urls)) {
      const cleanList = apiJson.data.stream_urls.filter(Boolean);
      if (cleanList.length > 0) {
        rawVidSrcCache.set(rawCacheKey, {
          streams: cleanList,
          tracks: [],
          backdrop: apiJson.data.backdrop,
          timestamp: Date.now()
        });
      }
      return {
        streams: cleanList,
        backdrop: apiJson.data.backdrop
      };
    }

    if (typeof apiJson.data.stream_urls === 'string' && apiJson.vs) {
      const cacheKey = String(apiJson.vs.w || apiJson.vs.wasm_url || 'default');
      let mod = wasmModuleCache.get(cacheKey);
      if (!mod) {
        let wasmBytes: Buffer | null = null;
        if (apiJson.vs.wasm) {
          wasmBytes = Buffer.from(apiJson.vs.wasm, 'base64');
        } else if (apiJson.vs.wasm_url) {
          const wr = await fetchWithTimeout(apiJson.vs.wasm_url, {}, 4000);
          if (wr.ok) {
            wasmBytes = Buffer.from(await wr.arrayBuffer());
          }
        }
        if (wasmBytes) {
          mod = await WebAssembly.compile(new Uint8Array(wasmBytes));
          wasmModuleCache.set(cacheKey, mod);
        }
      }

      if (mod) {
        const inst = await WebAssembly.instantiate(mod, {});
        const ex = inst.exports as {
          memory: WebAssembly.Memory;
          alloc: (len: number) => number;
          decrypt: (ptr: number, len: number) => number;
        };
        const enc = Buffer.from(apiJson.data.stream_urls, 'base64');
        const ptr = ex.alloc(enc.length);
        new Uint8Array(ex.memory.buffer, ptr, enc.length).set(enc);
        const outLen = ex.decrypt(ptr, enc.length);
        const decryptedText = new TextDecoder().decode(
          new Uint8Array(ex.memory.buffer, ptr + 12, outLen)
        );
        const streams = decryptedText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        if (streams.length > 0) {
          rawVidSrcCache.set(rawCacheKey, {
            streams,
            tracks: [],
            backdrop: apiJson.data.backdrop,
            timestamp: Date.now()
          });
        }
        return {
          streams,
          backdrop: apiJson.data.backdrop
        };
      }
    }

    return { streams: [] };
  } catch {
    return { streams: [] };
  }
}

let moviesApiCooldownUntil = 0;

async function extractMoviesApiStreams(
  type: 'movie' | 'tv',
  tmdbId: string,
  season: number,
  episode: number
): Promise<{ streams: string[]; tracks: ResolvedSubtitleTrack[] }> {
  if (!/^\d{1,9}$/.test(tmdbId) || Date.now() < moviesApiCooldownUntil) {
    return { streams: [], tracks: [] };
  }

  const rawCacheKey = `ma:${type}:${tmdbId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1000) {
    return { streams: cachedRaw.streams, tracks: cachedRaw.tracks };
  }

  const streamPath =
    type === 'tv'
      ? `/api/vidora/v1/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}`
      : `/api/vidora/v1/movie/${encodeURIComponent(tmdbId)}`;
  const subPath =
    type === 'tv'
      ? `/api/vidora/v1/subtitles/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}`
      : `/api/vidora/v1/subtitles/movie/${encodeURIComponent(tmdbId)}`;

  const doFetch = async (url: string, key: string) =>
    fetchWithTimeout(
      url,
      {
        headers: {
          Origin: MOVIESAPI_ORIGIN,
          Referer: `${MOVIESAPI_ORIGIN}/`,
          'x-player-key': key,
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      2400
    );

  let key = cachedMoviesApiKey || (await refreshMoviesApiKey());
  let streamFailedNet = false;
  const [streamResInitial, subRes] = await Promise.all([
    doFetch(`${MOVIESAPI_ORIGIN}${streamPath}`, key).catch(() => {
      streamFailedNet = true;
      return null;
    }),
    doFetch(`${MOVIESAPI_ORIGIN}${subPath}`, key).catch(() => null)
  ]);

  if (streamFailedNet) {
    moviesApiCooldownUntil = Date.now() + 5 * 60 * 1000;
    return { streams: [], tracks: [] };
  }

  let streamRes = streamResInitial;
  if (streamRes && (streamRes.status === 401 || streamRes.status === 403)) {
    moviesApiKeyFetchedAt = 0;
    key = await refreshMoviesApiKey();
    streamRes = await doFetch(`${MOVIESAPI_ORIGIN}${streamPath}`, key).catch(() => null);
  }

  const streams: string[] = [];
  if (streamRes && streamRes.ok) {
    const json = (await streamRes.json().catch(() => null)) as VidSparkApiResponse | null;
    for (const src of json?.sources || []) {
      if (typeof src?.url === 'string' && /^https?:\/\//i.test(src.url)) {
        registerHostHeaderOverride(src.url, MOVIESAPI_ORIGIN, `${MOVIESAPI_ORIGIN}/`);
        if (!streams.includes(src.url)) {
          streams.push(src.url);
        }
      }
    }
  }

  const tracks: ResolvedSubtitleTrack[] = [];
  const seenLabels = new Set<string>();
  if (subRes && subRes.ok) {
    const subJson = (await subRes.json().catch(() => null)) as {
      tracks?: Array<{ label?: string; languageName?: string; language?: string; src?: string }>;
    } | null;
    for (const t of subJson?.tracks || []) {
      if (!t?.src) continue;
      const absSub = t.src.startsWith('http')
        ? t.src
        : `${MOVIESAPI_ORIGIN}/api/vidora/${t.src.replace(/^\/+/, '')}`;
      const label = String(t.label || t.languageName || t.language || 'English').trim();
      if (seenLabels.has(label.toLowerCase())) continue;
      seenLabels.add(label.toLowerCase());
      tracks.push({
        label,
        lang: normalizeSubtitleLangCode(t.language || label),
        url: `/api/subtitle-proxy?url=${encodeURIComponent(absSub)}`
      });
    }
  }

  if (streams.length > 0 || tracks.length > 0) {
    rawVidSrcCache.set(rawCacheKey, {
      streams,
      tracks,
      timestamp: Date.now()
    });
  }

  return { streams, tracks };
}

const SERIAL_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'part', 'movie', 'season', 'episode', 'full', 'hindi', 'urdu', 'drama', 'series', 'show'
]);

const EDITION_OR_LANG_TOKENS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'and', 'for', 'with', 'or',
  'movie', 'film', 'series', 'show', 'drama', 'anime', 'season', 'episode', 'ep',
  'part', 'pt', 'chapter', 'vol', 'volume', 'full', 'complete', 'official', 'hd', 'fhd',
  'uhd', '4k', '1080p', '720p', '480p', '360p', 'mp4', 'hls', 'sub', 'subbed',
  'dub', 'dubbed', 'dual', 'multi', 'audio', 'original', 'uncut', 'extended',
  'remastered', 'remaster', 'special', 'edition', 'version', 'vf', 'vostfr',
  'latino', 'castellano', 'dublado', 'deutsch', 'hindi', 'urdu', 'english',
  'tamil', 'telugu', 'kannada', 'malayalam', 'marathi', 'bengali', 'punjabi',
  'french', 'spanish', 'german', 'portuguese', 'italian', 'arabic', 'turkish',
  'japanese', 'korean', 'russian', 'indonesian', 'hin', 'eng', 'urd', 'tam', 'tel',
  'cinema', 'theatrical', 'ary', 'films', 'pakistani', 'bollywood', 'telefilm', 'eid'
]);

function normalizeStrictMatchWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/c\.?\s*i\.?\s*d\.?/gi, 'cid')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(?:s\d{1,2}e\d{1,3}|s\d{1,2}|e\d{1,3}|19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !EDITION_OR_LANG_TOKENS.has(w));
}

function isStrictTitleMatch(
  targetTitle: string,
  candidateTitle: string,
  alternateTitles: string[] = []
): boolean {
  const candWords = normalizeStrictMatchWords(candidateTitle);
  if (candWords.length === 0) return false;
  const candSet = new Set(candWords);

  const candidatesToCompare = Array.from(new Set([targetTitle, ...alternateTitles])).filter(Boolean);
  for (const t of candidatesToCompare) {
    const targetWords = normalizeStrictMatchWords(t);
    if (targetWords.length === 0) continue;
    const allPresent = targetWords.every((w) => candSet.has(w));
    if (!allPresent) continue;

    const targetSet = new Set(targetWords);
    const extraWords = candWords.filter((w) => !targetSet.has(w));
    // For single-word or 2-word titles (like "Nocturne"), allow zero unrelated franchise words
    // (rejects "Castlevania: Nocturne"); for longer titles allow at most 1 trailing subtitle word.
    const maxExtra = targetWords.length <= 2 ? 0 : 1;
    if (extraWords.length <= maxExtra) {
      return true;
    }
  }
  return false;
}

const tmdbEpisodeAirCache = new Map<
  string,
  { isUnaired: boolean; airDate?: string; timestamp: number }
>();

async function checkTmdbEpisodeAirStatus(
  type: 'movie' | 'tv',
  tmdbId: string,
  season: number,
  episode: number
): Promise<{ isUnaired: boolean; airDate?: string }> {
  if (type !== 'tv' || !/^\d{1,9}$/.test(tmdbId)) {
    return { isUnaired: false };
  }
  const cacheKey = `air:${tmdbId}:${season}:${episode}`;
  const cached = tmdbEpisodeAirCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
    return { isUnaired: cached.isUnaired, airDate: cached.airDate };
  }
  try {
    const sData = await fetchTmdbServerJson(`/tv/${tmdbId}/season/${season}`);
    const todayStr = new Date().toISOString().slice(0, 10);
    const episodes: any[] = Array.isArray(sData?.episodes) ? sData.episodes : [];
    const ep = episodes.find((e) => Number(e?.episode_number) === episode);
    const epAir = typeof ep?.air_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ep.air_date) ? ep.air_date : undefined;
    const seasonAir = typeof sData?.air_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sData.air_date) ? sData.air_date : undefined;
    const effectiveAir = epAir || seasonAir;
    const isUnaired = Boolean(
      (epAir && epAir > todayStr) ||
      (!ep && episodes.length > 0 && episode > episodes.length && seasonAir && seasonAir > todayStr)
    );
    const out = { isUnaired, airDate: effectiveAir };
    tmdbEpisodeAirCache.set(cacheKey, { ...out, timestamp: Date.now() });
    return out;
  } catch {
    return { isUnaired: false };
  }
}

function normalizeSearchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/c\.?\s*i\.?\s*d\.?/gi, 'cid')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !SERIAL_STOP_WORDS.has(w));
}

function getTitleAliasQueries(title: string, type: 'movie' | 'tv', episode: number): {
  dmQueries: string[];
  archiveQueries: string[];
  matchKeywords: string[];
} {
  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = cleanTitle.toLowerCase();
  const dmQueries: string[] = [];
  const archiveQueries: string[] = [];
  const matchKeywords: string[] = [...normalizeSearchTokens(cleanTitle)];

  if (/^c\.?\s*i\.?\s*d\.?$/i.test(cleanTitle)) {
    dmQueries.push(`CID Episode ${episode}`, 'CID latest episode 2024', 'CID Hindi full episode');
    archiveQueries.push('"CID" abhijeet daya', '"CID" sony tv');
    matchKeywords.push('cid', 'abhijeet', 'daya', 'pradyuman');
  } else if (/taarak\s*mehta|tarak\s*mehta|tmkoc/i.test(lower)) {
    dmQueries.push(`Taarak Mehta Ka Ooltah Chashmah Episode ${episode}`, 'Tarak Mehta Ka Ulta Chashma', 'TMKOC full episode');
    archiveQueries.push('"Taarak Mehta"', '"Taarak Mehta Ka Ooltah Chashmah"');
    matchKeywords.push('taarak', 'tarak', 'mehta', 'tmkoc', 'jethalal', 'popatlal', 'bapuji');
  } else if (/anupamaa?/i.test(lower)) {
    dmQueries.push(`Anupamaa Episode ${episode}`, 'Anupamaa Star Plus', 'Anupama full episode');
    archiveQueries.push('"Anupamaa"');
    matchKeywords.push('anupamaa', 'anupama');
  } else if (/sarabhai/i.test(lower)) {
    dmQueries.push(`Sarabhai vs Sarabhai Episode ${episode}`, 'Sarabhai vs Sarabhai');
    archiveQueries.push('"Sarabhai vs Sarabhai"');
  } else if (/shrimad\s*ramayan/i.test(lower)) {
    dmQueries.push(`Shrimad Ramayan Episode ${episode}`, 'Ramayan full episode Hindi');
    archiveQueries.push('"Shrimad Ramayan"', '"Ramayan"');
    matchKeywords.push('ramayan');
  } else if (/mahabharat/i.test(lower)) {
    dmQueries.push(`Mahabharat Episode ${episode}`, 'Mahabharat BR Chopra Episode 1');
    archiveQueries.push('"Mahabharat" Chopra', '"Mahabharat"');
  } else if (/maula\s*jatt/i.test(lower)) {
    dmQueries.push('The Legend of Maula Jatt full movie', 'Maula Jatt');
    archiveQueries.push('"Maula Jatt"');
  } else if (/yeh\s*rishta/i.test(lower)) {
    dmQueries.push(`Yeh Rishta Kya Kehlata Hai Episode ${episode}`, 'Yeh Rishta Kya Kehlata Hai');
    archiveQueries.push('"Yeh Rishta Kya Kehlata Hai"');
  } else if (/coke\s*studio\s*pakistan/i.test(lower)) {
    dmQueries.push('Coke Studio Pakistan', 'Coke Studio Season');
    archiveQueries.push('"Coke Studio Pakistan"');
  } else if (type === 'tv') {
    dmQueries.push(`${cleanTitle} Episode ${episode}`, `${cleanTitle} full episode`);
    archiveQueries.push(`"${cleanTitle}"`);
  } else {
    dmQueries.push(`${cleanTitle} full movie`, cleanTitle);
    archiveQueries.push(`"${cleanTitle}"`);
  }

  return {
    dmQueries: Array.from(new Set(dmQueries)),
    archiveQueries: Array.from(new Set(archiveQueries)),
    matchKeywords: Array.from(new Set(matchKeywords))
  };
}

function isSouthAsianBroadcastTitle(title: string, category?: string): boolean {
  if (category === 'pakistani' || category === 'bollywood' || category === 'indian_serial') return true;
  const lower = title.toLowerCase();
  return /\b(c\.?\s*i\.?\s*d\.?|taarak\s*mehta|tmkoc|anupamaa?|sarabhai|mahabharat|shrimad\s*ramayan|yeh\s*rishta|kumkum\s*bhagya|kundali\s*bhagya|bhabiji|kapil\s*sharma|bigg\s*boss|naagin|balika\s*vadhu|crime\s*patrol|savdhaan\s*india|coke\s*studio|tere\s*bin|kabhi\s*main|ishq\s*murshid|parizaad|humsafar|zindagi\s*gulzar|meray\s*paas|suno\s*chanda|chupke\s*chupke|alif|ehd-e-wafa|sinf-e-aahan|sang-e-mah|pyarey\s*afzal|dastaan|udaari|jaan-e-jahan|noor\s*jahan|yakeen\s*ka\s*safar|duniyapur|maula\s*jatt|mere\s*humsafar|khuda\s*aur\s*mohabbat|parvarish|hum\s*tum|jaan\s*nisar|iqtidar|aag\s*lagay|basti\s*mein|fahad\s*mustafa|mahira\s*khan|fawad\s*khan|hum\s*tv|ary\s*digital|ary\s*films|geo\s*tv|har\s*pal\s*geo|green\s*tv|express\s*tv|punjabi\s*movie|urdu\s*movie)\b/i.test(
    lower
  );
}

/**
 * Extracts direct adaptive HLS (.m3u8) streams from Dailymotion for Pakistani dramas,
 * Indian broadcast TV serials (CID, TMKOC, Anupamaa, Mahabharat, Sarabhai), sports & movies.
 */
async function extractDailymotionHlsStreams(params: {
  title: string;
  type: 'movie' | 'tv';
  episode: number;
  category?: string;
}): Promise<string[]> {
  const { title, type, episode, category } = params;
  const rawCacheKey = `dm:v3:${type}:${title.toLowerCase().trim()}:${episode}`;
  const cached = rawVidSrcCache.get(rawCacheKey);
  if (cached && Date.now() - cached.timestamp < 45 * 60 * 1000) {
    return cached.streams;
  }

  const { dmQueries, matchKeywords } = getTitleAliasQueries(title, type, episode);
  const rejectSpamRegex =
    /\b(trailer|teaser|promo|upcoming|twist|spoiler|shorts|#shorts|status|ringtone|reaction|karelasyon|making|interview|behind the scenes|scene|clip|clips|recap|summary|highlights|review|preview)\b/i;

  const candidateVideos = new Map<string, { id: string; title: string; duration: number; score: number }>();

  const runSearch = async (query: string, loc?: 'in' | 'pk') => {
    try {
      const url =
        `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}` +
        `&fields=id,title,duration&limit=25&sort=relevance` +
        (loc ? `&localization=${loc}` : '');
      const r = await fetchWithTimeout(url, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 4500);
      if (!r.ok) return;
      const json = (await r.json()) as {
        list?: Array<{ id?: string; title?: string; duration?: number }>;
      };
      for (const item of json?.list || []) {
        const vidId = String(item?.id || '').trim();
        const vidTitle = String(item?.title || '').trim();
        const dur = Number(item?.duration) || 0;
        // Allow full movies (>= 25 min / 1500s) or multi-part uploads, and appropriate TV/anime durations
        const minDur = type === 'movie' ? 1500 : (category === 'anime' ? 600 : 720);
        if (!vidId || !vidTitle || dur < minDur) continue;
        if (rejectSpamRegex.test(vidTitle)) continue;
        if (/\b(?:short|preview|clip|sample)\b/i.test(vidTitle) && dur < 1800) continue;

        const normVidTitle = vidTitle.toLowerCase().replace(/c\.?\s*i\.?\s*d\.?/gi, 'cid');
        const matched = matchKeywords.filter((kw) => normVidTitle.includes(kw));
        if (matched.length === 0) continue;
        if (
          !isSouthAsianBroadcastTitle(title, category) &&
          !isStrictTitleMatch(title, vidTitle)
        ) {
          continue;
        }
        if (
          type === 'tv' &&
          episode > 1 &&
          !new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, 'i').test(vidTitle)
        ) {
          continue;
        }

        let score = matched.length * 100;
        if (type === 'movie') {
          if (dur >= 4500) score += 650;
          else if (dur >= 3000) score += 400;
        } else {
          if (dur >= 1200) score += 350;
          else if (dur >= 720) score += 220;
        }
        if (type === 'tv' && new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, 'i').test(vidTitle)) {
          score += 300;
        }
        if (/full|hd|1080p|720p/i.test(vidTitle)) score += 60;

        const existing = candidateVideos.get(vidId);
        if (!existing || score > existing.score) {
          candidateVideos.set(vidId, { id: vidId, title: vidTitle, duration: dur, score });
        }
      }
    } catch {
      // ignore search timeout
    }
  };

  await Promise.all([
    ...dmQueries.slice(0, 2).map((q) => runSearch(q)),
    ...(category !== 'pakistani' && dmQueries[0] ? [runSearch(dmQueries[0], 'in')] : [])
  ]);

  if (candidateVideos.size === 0 && dmQueries[2]) {
    await runSearch(dmQueries[2]);
  }

  const ranked = Array.from(candidateVideos.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const m3u8Streams: string[] = [];
  await Promise.all(
    ranked.map(async (cand) => {
      try {
        const metaRes = await fetchWithTimeout(
          `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(cand.id)}`,
          { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
          4800
        );
        if (!metaRes.ok) return;
        const meta = (await metaRes.json()) as {
          qualities?: { auto?: Array<{ url?: string }> };
        };
        const m3u8Url = meta?.qualities?.auto?.[0]?.url;
        if (m3u8Url && /^https?:\/\//i.test(m3u8Url)) {
          registerIptvHost(m3u8Url);
          if (!m3u8Streams.includes(m3u8Url)) {
            m3u8Streams.push(m3u8Url);
          }
        }
      } catch {
        // ignore metadata error
      }
    })
  );

  if (m3u8Streams.length > 0) {
    rawVidSrcCache.set(rawCacheKey, { streams: m3u8Streams, tracks: [], timestamp: Date.now() });
  }
  return m3u8Streams;
}

/**
 * Extracts direct MP4 video streams from Archive.org for Indian TV serials
 * (Taarak Mehta Ka Ooltah Chashmah, C.I.D., Mahabharat, Sarabhai, Yeh Rishta, etc.),
 * Pakistani cinema (The Legend of Maula Jatt), and Hindi classics.
 */
async function extractArchiveOrgMp4Streams(params: {
  title: string;
  type: 'movie' | 'tv';
  alternateTitles?: string[];
}): Promise<string[]> {
  const { title, type, alternateTitles = [] } = params;
  const rawCacheKey = `arch:v3:${type}:${title.toLowerCase().trim()}`;
  const cached = rawVidSrcCache.get(rawCacheKey);
  if (cached && Date.now() - cached.timestamp < 2 * 60 * 60 * 1000) {
    return cached.streams;
  }

  const { archiveQueries, matchKeywords } = getTitleAliasQueries(title, type, 1);
  const plainTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/[:\-&.,!?'"()]/g, ' ').replace(/\s+/g, ' ').trim();
  const extraQueries = [
    ...archiveQueries,
    ...(plainTitle ? [`(${plainTitle}) AND (1080p OR 720p OR mp4 OR sub OR dub)`] : []),
    ...alternateTitles
      .slice(0, 2)
      .map((alt) => `"${alt.replace(/["']/g, '').trim()}"`)
      .filter((q) => q.length > 4)
  ];
  const coreTokens = normalizeSearchTokens(title);
  const altTokenSets = alternateTitles.map((a) => normalizeSearchTokens(a)).filter((t) => t.length > 0);
  const isCid = /^c\.?\s*i\.?\s*d\.?$/i.test(title.replace(/\s*\(.*?\)\s*/g, '').trim());

  const candidateDocs = new Map<string, { identifier: string; score: number }>();

  await Promise.all(
    Array.from(new Set(extraQueries)).slice(0, 4).map(async (q) => {
      try {
        const searchUrl =
          `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${q}) AND mediatype:movies`)}` +
          `&fl[]=identifier,title,downloads&rows=8&output=json`;
        const r = await fetchWithTimeout(searchUrl, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 3600);
        if (!r.ok) return;
        const j = (await r.json()) as {
          response?: { docs?: Array<{ identifier?: string; title?: string | string[]; downloads?: number }> };
        };
        for (const doc of j?.response?.docs || []) {
          const id = String(doc?.identifier || '').trim();
          const docTitle = Array.isArray(doc?.title) ? doc.title.join(' ') : String(doc?.title || '');
          const hay = `${id} ${docTitle}`.toLowerCase();
          if (!id || /^youtube-/i.test(id)) continue;
          if (/trailer|teaser|promo|san bernardino|glendale/i.test(hay)) continue;

          if (isCid) {
            const hasCidContext =
              /\bcid\b/.test(hay) &&
              /(abhijeet|daya|pradyuman|sony|season|episode|bollywood|hindi)/.test(hay);
            if (!hasCidContext) continue;
          } else if (!isStrictTitleMatch(title, docTitle || id, alternateTitles)) {
            const matchedCore = coreTokens.filter((tok) => hay.includes(tok));
            const matchedAlias = matchKeywords.filter((kw) => hay.includes(kw));
            const minRequired = coreTokens.length >= 2 ? Math.min(2, coreTokens.length) : 1;
            const matchedAlt = altTokenSets.some((set) => {
              const req = set.length >= 2 ? Math.min(2, set.length) : 1;
              return set.filter((t) => hay.includes(t)).length >= req;
            });
            if (!isSouthAsianBroadcastTitle(title) || (matchedCore.length < minRequired && matchedAlias.length < 2 && !matchedAlt)) {
              continue;
            }
          }

          const score =
            (Number(doc.downloads) > 0 ? Math.min(200, Math.log10(Number(doc.downloads) + 1) * 35) : 0) +
            (coreTokens.filter((t) => hay.includes(t)).length * 100);
          const existing = candidateDocs.get(id);
          if (!existing || score > existing.score) {
            candidateDocs.set(id, { identifier: id, score });
          }
        }
      } catch {
        // ignore archive search error
      }
    })
  );

  const topDocs = Array.from(candidateDocs.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const mp4Streams: string[] = [];
  await Promise.all(
    topDocs.map(async (doc) => {
      try {
        const mr = await fetchWithTimeout(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
          { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
          3500
        );
        if (!mr.ok) return;
        const mj = (await mr.json()) as {
          result?: Array<{ name?: string; size?: string | number; format?: string }>;
        };
        const minSize = type === 'movie' ? 80 * 1024 * 1024 : 15 * 1024 * 1024;
        const mp4Files = (mj?.result || [])
          .filter((f) => {
            const name = String(f?.name || '');
            const size = Number(f?.size) || 0;
            return (
              /\.mp4$/i.test(name) &&
              size >= minSize &&
              !/(_thumb|sample|trailer|teaser|clip|preview|part\s*[0-9]|pt\s*[0-9])\./i.test(name)
            );
          })
          .sort((a, b) => {
            const aIa = /\.ia\.mp4$/i.test(String(a.name || '')) ? 1 : 0;
            const bIa = /\.ia\.mp4$/i.test(String(b.name || '')) ? 1 : 0;
            if (aIa !== bIa) return bIa - aIa;
            const a720 = /720|1080|h\.264|mpeg4/i.test(`${a.name} ${a.format}`) ? 1 : 0;
            const b720 = /720|1080|h\.264|mpeg4/i.test(`${b.name} ${b.format}`) ? 1 : 0;
            if (a720 !== b720) return b720 - a720;
            return (Number(a.size) || 0) - (Number(b.size) || 0);
          });

        if (mp4Files[0]?.name) {
          const url = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(
            mp4Files[0].name
          )}`;
          registerIptvHost(url);
          if (!mp4Streams.includes(url)) {
            mp4Streams.push(url);
          }
        }
      } catch {
        // ignore metadata error
      }
    })
  );

  if (mp4Streams.length > 0) {
    rawVidSrcCache.set(rawCacheKey, { streams: mp4Streams, tracks: [], timestamp: Date.now() });
  }
  return mp4Streams;
}

/**
 * Parses embedded #EXT-X-MEDIA:TYPE=AUDIO renditions out of a master HLS playlist.
 */
function parseHlsAudioRenditions(
  rawM3u8: string,
  fallbackOriginal?: { code: string; name: string; nativeName?: string }
): Array<{ index: number; lang: string; languageName: string; nativeName?: string; label: string; isOriginal: boolean }> {
  const tracks: Array<{
    index: number;
    lang: string;
    languageName: string;
    nativeName?: string;
    label: string;
    isOriginal: boolean;
  }> = [];
  let audioIndex = 0;
  for (const line of rawM3u8.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('#EXT-X-MEDIA:')) continue;
    if (!/TYPE=AUDIO/i.test(trimmed)) continue;
    const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
    const langMatch = trimmed.match(/LANGUAGE="([^"]+)"/i);
    const isDefault = /DEFAULT=YES/i.test(trimmed);
    const rawName = (nameMatch?.[1] || langMatch?.[1] || `Audio ${audioIndex + 1}`).trim();
    const meta = findDubLangMeta(langMatch?.[1] || rawName, fallbackOriginal);
    tracks.push({
      index: audioIndex,
      lang: meta.code,
      languageName: meta.name,
      nativeName: meta.nativeName,
      label: rawName.toLowerCase().includes(meta.name.toLowerCase()) ? rawName : `${meta.name} (${rawName})`,
      isOriginal: isDefault
    });
    audioIndex += 1;
  }
  return tracks;
}

/**
 * Fetches TMDB original_language, release year, and localized title translations map
 * (for accurate multi-language dub searches).
 */
async function getTmdbLanguageInfo(
  type: 'movie' | 'tv',
  tmdbId: string
): Promise<{
  originalLanguage: { code: string; name: string; nativeName?: string };
  localizedTitles: Record<string, string>;
  alternateTitles: string[];
  releaseYear?: string;
}> {
  const defaultRes = {
    originalLanguage: { code: 'en', name: 'English', nativeName: 'English' },
    localizedTitles: {} as Record<string, string>,
    alternateTitles: [] as string[],
    releaseYear: undefined as string | undefined
  };
  if (!/^\d{1,9}$/.test(tmdbId)) return defaultRes;
  const cacheKey = `${type}:${tmdbId}`;
  const cached = tmdbLanguageCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 6 * 60 * 60 * 1000) {
    return {
      originalLanguage: cached.originalLanguage,
      localizedTitles: cached.localizedTitles,
      alternateTitles: cached.alternateTitles,
      releaseYear: cached.releaseYear
    };
  }
  try {
    const details = await fetchTmdbServerJson(
      `/${type}/${tmdbId}?language=en-US&append_to_response=alternative_titles,translations`
    );
    const origCode = String(details?.original_language || 'en').toLowerCase();
    const origMeta = findDubLangMeta(origCode);
    const localizedTitles: Record<string, string> = {};
    const alternateTitlesSet = new Set<string>();
    const addAltTitle = (candidate: unknown) => {
      const s = String(candidate || '').trim();
      if (s && s.length >= 2 && /[a-zA-Z0-9]{2,}/.test(s)) {
        alternateTitlesSet.add(s);
      }
    };

    const origTitle = String(details?.original_title || details?.original_name || '').trim();
    if (origTitle && origCode) {
      localizedTitles[origCode] = origTitle;
      addAltTitle(origTitle);
    }
    addAltTitle(details?.title || details?.name);

    const releaseYear = String(details?.release_date || details?.first_air_date || '').slice(0, 4) || undefined;
    const rawAltList: any[] = details?.alternative_titles?.titles || details?.alternative_titles?.results || [];
    for (const alt of rawAltList) {
      const altType = String(alt?.type || '').toLowerCase();
      if (/working\s*title|tentative|development|internal/i.test(altType)) continue;
      addAltTitle(alt?.title);
    }
    for (const tr of details?.translations?.translations || []) {
      const code = String(tr?.iso_639_1 || '').toLowerCase();
      const trTitle = String(tr?.data?.title || tr?.data?.name || '').trim();
      if (code && trTitle && !localizedTitles[code]) {
        localizedTitles[code] = trTitle;
      }
      if (['en', 'fr', 'es', 'de', 'pt', 'ja', 'hi'].includes(code)) {
        addAltTitle(trTitle);
      }
    }
    const alternateTitles = Array.from(alternateTitlesSet).slice(0, 8);
    const result = { originalLanguage: origMeta, localizedTitles, alternateTitles, releaseYear };
    tmdbLanguageCache.set(cacheKey, { ...result, timestamp: Date.now() });
    return result;
  } catch {
    return defaultRes;
  }
}

const CASTLE_API_BASE = 'https://api.hlowb.com';
const CASTLE_PKG = 'com.external.castle';
const CASTLE_CHANNEL = 'IndiaA';
const CASTLE_API_HEADERS: Record<string, string> = {
  'User-Agent': 'okhttp/4.9.3',
  Accept: 'application/json',
  'Accept-Language': 'en-US,en;q=0.9',
  Connection: 'Keep-Alive',
  Referer: CASTLE_API_BASE
};

let cachedCastleSecKey = '';
let castleSecKeyFetchedAt = 0;
const castleTvDubCache = new Map<string, { tracks: ResolvedDubTrack[]; timestamp: number }>();

function decryptCastlePayload(cipherText: string, secKey: string): any {
  const keyBytes = Buffer.from(secKey, 'base64');
  const combined = Buffer.concat([keyBytes, Buffer.from('T!BgJB', 'utf8')]);
  const key = combined.length < 16 ? Buffer.concat([combined, Buffer.alloc(16 - combined.length, 0)]) : combined.subarray(0, 16);
  const decipher = createDecipheriv('aes-128-cbc', key, key);
  decipher.setAutoPadding(true);
  const plain = Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(plain.replace(/([:{[,]\s*)(\d{16,})/g, '$1"$2"'));
}

async function getCastleSecurityKey(): Promise<string> {
  if (cachedCastleSecKey && Date.now() - castleSecKeyFetchedAt < 20 * 60 * 1000) {
    return cachedCastleSecKey;
  }
  const res = await fetchWithTimeout(
    `${CASTLE_API_BASE}/v0.1/system/getSecurityKey/1?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US`,
    { headers: CASTLE_API_HEADERS },
    4000
  );
  if (!res.ok) throw new Error(`Castle key HTTP ${res.status}`);
  const j = (await res.json()) as { code?: number; data?: string };
  if (!j?.data) throw new Error('Castle key empty');
  cachedCastleSecKey = j.data;
  castleSecKeyFetchedAt = Date.now();
  return cachedCastleSecKey;
}

async function fetchCastleEncrypted(url: string, secKey: string, init: RequestInit = {}): Promise<any> {
  const res = await fetchWithTimeout(
    url,
    { ...init, headers: { ...CASTLE_API_HEADERS, ...(init.headers || {}) } },
    5000
  );
  if (!res.ok) return null;
  const text = (await res.text()).trim();
  if (!text) return null;
  let cipher = text;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.data === 'string') cipher = parsed.data.trim();
    else if (parsed?.data && typeof parsed.data === 'object') return parsed.data;
  } catch {
    // raw cipher
  }
  try {
    const dec = decryptCastlePayload(cipher, secKey);
    return dec?.data && typeof dec.data === 'object' ? dec.data : dec;
  } catch {
    return null;
  }
}

function buildAdaptiveMasterProxyUrl(
  variants: Array<{ height: number; width: number; bandwidth: number; url: string }>,
  fallbackUrl: string,
  apid = 0
): string {
  const unique = [...getDistinctHlsVariants(variants)].sort(
    (a, b) => b.height - a.height || b.bandwidth - a.bandwidth
  );
  const apidSuffix = apid > 0 ? `&apid=${apid}` : '';
  if (unique.length >= 2) {
    const encoded = Buffer.from(JSON.stringify(unique), 'utf8').toString('base64url');
    return `/api/hls-master?v=${encoded}${apidSuffix}`;
  }
  const singleUrl = unique[0]?.url || fallbackUrl;
  return `/api/hls-proxy?url=${encodeURIComponent(singleUrl)}${apidSuffix}`;
}

/**
 * Extracts multi-language Hindi / Tamil / Telugu / Kannada / Malayalam / English / Spanish / Korean / Japanese
 * direct adaptive HLS (.m3u8) streams via CastleTV IndiaA CDN.
 */
async function extractCastleTvDubTracks(params: {
  title: string;
  type: 'movie' | 'tv';
  season: number;
  episode: number;
  originalLanguageCode: string;
  releaseYear?: string;
  preferredLang?: string;
  alternateTitles?: string[];
  category?: string;
}): Promise<ResolvedDubTrack[]> {
  const { title, type, season, episode, originalLanguageCode, releaseYear, preferredLang, alternateTitles = [], category } = params;
  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/[.:&!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return [];

  const cacheKey = `castle:v4:${type}:${cleanTitle.toLowerCase()}:${season}:${episode}`;
  const cached = castleTvDubCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
    return preferredLang ? cached.tracks.filter((t) => t.lang === preferredLang.toLowerCase()) : cached.tracks;
  }

  try {
    const secKey = await getCastleSecurityKey();
    const colonShort = title.replace(/\s*\(.*?\)\s*/g, ' ').split(/\s*[:\-–—|]\s*/)[0].replace(/[.:&!?]+/g, ' ').replace(/\s+/g, ' ').trim();
    const searchKeywords = Array.from(
      new Set(
        [
          cleanTitle,
          colonShort,
          ...alternateTitles.map((a) => a.replace(/\s*\(.*?\)\s*/g, ' ').replace(/[.:&!?]+/g, ' ').replace(/\s+/g, ' ').trim())
        ].filter((k) => k.length >= 2)
      )
    ).slice(0, 3);

    let rankedRows: any[] = [];
    for (const keyword of searchKeywords) {
      const searchParams = new URLSearchParams({
        channel: CASTLE_CHANNEL,
        clientType: '1',
        keyword,
        lang: 'en-US',
        mode: '1',
        packageName: CASTLE_PKG,
        page: '1',
        size: '15'
      });
      const searchData = await fetchCastleEncrypted(
        `${CASTLE_API_BASE}/film-api/v1.1.0/movie/searchByKeyword?${searchParams.toString()}`,
        secKey
      );
      const rows: any[] = Array.isArray(searchData?.rows) ? searchData.rows : [];
      if (rows.length === 0) continue;

      const targetTokens = normalizeSearchTokens(keyword);
      const cleanLower = keyword.toLowerCase();
      const scoreRow = (row: any): number => {
        const rTitle = String(row?.title || row?.name || '').trim();
        const rLower = rTitle.toLowerCase().replace(/[.:&!?]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!rLower) return -1;
        if (!isStrictTitleMatch(keyword, rTitle, alternateTitles)) return -1;
        let score = 0;
        if (rLower === cleanLower) score += 1000;
        else if (rLower.startsWith(cleanLower) || cleanLower.startsWith(rLower)) score += 600;
        const rTokens = normalizeSearchTokens(rTitle);
        const matched = targetTokens.filter((t) => rTokens.includes(t));
        if (targetTokens.length > 0 && matched.length < targetTokens.length) {
          return -1;
        }
        const extraTokens = rTokens.filter((t) => !targetTokens.includes(t));
        score += matched.length * 200 - extraTokens.length * 60;
        if (/\b(hindi|dubbed|dual)\b/i.test(rLower)) {
          score += 120;
        }
        const rawPub = Number(row?.publishTime);
        const rYear =
          Number.isFinite(rawPub) && rawPub > 1e11
            ? String(new Date(rawPub).getUTCFullYear())
            : String(row?.publishTime || row?.year || '').slice(0, 4);
        if (releaseYear && /^\d{4}$/.test(releaseYear) && /^\d{4}$/.test(rYear)) {
          const yearDiff = Math.abs(Number(rYear) - Number(releaseYear));
          if (yearDiff > 2) return -1;
          if (yearDiff === 0) score += 400;
        }

        const mt = Number(row?.movieType);
        if (type === 'tv') {
          if (mt === 5 || mt === 3) score += 360;
          else if (mt === 1) score += 140;
          else if (mt === 2) score -= 500;
        } else {
          if (mt === 2 || mt === 1) score += 260;
          else if (mt === 5 || mt === 3) score -= 450;
        }
        return score;
      };

      rankedRows = rows
        .map((r) => ({ r, score: scoreRow(r) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.r);
      if (rankedRows.length > 0) break;
    }

    if (rankedRows.length === 0) return [];

    // Inspect up to 3 top matching rows (e.g. primary multi-audio entry + Hindi-specific regional release if separate)
    const matchedDetailsList: Array<{ movieId: string; episodeId: string; tracks: any[] }> = [];
    for (const candidateRow of rankedRows.slice(0, 3)) {
      if (!candidateRow?.id) continue;
      let candId = String(candidateRow.id);
      let det = await fetchCastleEncrypted(
        `${CASTLE_API_BASE}/film-api/v1.9.9/movie?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US&movieId=${encodeURIComponent(candId)}&packageName=${CASTLE_PKG}`,
        secKey
      );
      if (!det) continue;
      const candSeasons = Array.isArray(det?.seasons) ? det.seasons : [];
      const candEpisodes = Array.isArray(det?.episodes) ? det.episodes : [];
      if (type === 'tv' && candSeasons.length === 0 && candEpisodes.length <= 1 && Number(candidateRow?.movieType) === 2) {
        continue;
      }

      if (type === 'tv' && Array.isArray(det?.seasons) && det.seasons.length > 0) {
        const sEntry = det.seasons.find((s: any) => Number(s?.number) === season);
        if (!sEntry) continue;
        if (sEntry?.movieId && String(sEntry.movieId) !== candId) {
          candId = String(sEntry.movieId);
          const sDet = await fetchCastleEncrypted(
            `${CASTLE_API_BASE}/film-api/v1.9.9/movie?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US&movieId=${encodeURIComponent(candId)}&packageName=${CASTLE_PKG}`,
            secKey
          );
          if (sDet) det = sDet;
        }
      }

      const episodes: any[] = Array.isArray(det?.episodes) ? det.episodes : [];
      const epEntry =
        type === 'tv'
          ? episodes.find((e: any) => Number(e?.number) === episode)
          : episodes[0];
      if (!epEntry?.id) continue;

      const rawTracks: any[] = Array.isArray(epEntry?.tracks) ? epEntry.tracks : [];
      const rowUsable = rawTracks.filter((t) => {
        const lbl = String(t?.languageName || t?.abbreviate || '').trim();
        return Boolean(lbl) && !/^ost$/i.test(lbl) && !/soundtrack/i.test(lbl);
      });
      if (rowUsable.length > 0) {
        matchedDetailsList.push({ movieId: candId, episodeId: String(epEntry.id), tracks: rowUsable });
        // If primary row already has Hindi and >= 2 languages, no need to probe extra rows
        if (matchedDetailsList.length >= 2) break;
        const hasHindi = rowUsable.some((t) => findDubLangMeta(String(t?.languageName || t?.abbreviate || '')).code === 'hi');
        if (hasHindi && rowUsable.length >= 2) break;
      }
    }

    if (matchedDetailsList.length === 0) return [];

    // Merge distinct language tracks across matched rows (keeping primary row's track if duplicate language)
    const seenLangCodes = new Set<string>();
    const targetTrackList: Array<{ movieId: string; episodeId: string; tr: any }> = [];
    for (const detail of matchedDetailsList) {
      for (const tr of detail.tracks) {
        const rawLangLabel = String(tr?.languageName || tr?.abbreviate || 'Audio').trim();
        const meta = findDubLangMeta(rawLangLabel);
        if (seenLangCodes.has(meta.code)) continue;
        seenLangCodes.add(meta.code);
        targetTrackList.push({ movieId: detail.movieId, episodeId: detail.episodeId, tr });
        if (targetTrackList.length >= 16) break;
      }
      if (targetTrackList.length >= 16) break;
    }

    const resolvedCandidates: Array<{
      track: ResolvedDubTrack;
      baseUrlKey: string;
      rawUrl: string;
      isMp4: boolean;
      proxiedUrl: string;
      variants: Array<{ height: number; width: number; bandwidth: number; url: string }>;
    }> = [];

    await Promise.all(
      targetTrackList.map(async ({ movieId: activeMovieId, episodeId, tr }) => {
        const rawLangLabel = String(tr?.languageName || tr?.abbreviate || 'Audio').trim();
        const langMeta = findDubLangMeta(rawLangLabel);
        if (preferredLang && langMeta.code !== preferredLang.toLowerCase()) return;

        try {
          const body = {
            mode: '1',
            appMarket: 'GuanWang',
            clientType: '1',
            woolUser: 'false',
            apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
            androidVersion: '13',
            movieId: activeMovieId,
            episodeId,
            languageId: String(tr.languageId),
            isNewUser: 'true',
            resolution: '2',
            packageName: CASTLE_PKG
          };
          const vData = await fetchCastleEncrypted(
            `${CASTLE_API_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=en-US`,
            secKey,
            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
          );
          const videos: any[] = Array.isArray(vData?.videos) ? vData.videos : [];
          const validVideos = videos.filter(
            (v) => typeof v?.url === 'string' && /^https?:\/\//i.test(v.url) && !isPreviewOrShortClipUrl(v.url)
          );
          const bestVideo =
            validVideos.find((v) => /2160|4k/i.test(String(v?.resolutionDescription || ''))) ||
            validVideos.find((v) => /1080/i.test(String(v?.resolutionDescription || ''))) ||
            validVideos.find((v) => /720/i.test(String(v?.resolutionDescription || ''))) ||
            validVideos[0] ||
            (typeof vData?.videoUrl === 'string' && /^https?:\/\//i.test(vData.videoUrl) && !isPreviewOrShortClipUrl(vData.videoUrl)
              ? { url: vData.videoUrl }
              : null);

          const rawUrl = String(bestVideo?.url || '').trim();
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || isPreviewOrShortClipUrl(rawUrl)) return;

          registerIptvHost(rawUrl);
          const isMp4 = /\.mp4(\?|$)/i.test(rawUrl);

          const variants: Array<{ height: number; width: number; bandwidth: number; url: string }> = [];
          const inferResSpec = (desc: string, urlStr: string) => {
            let pathname = '';
            try {
              pathname = new URL(urlStr).pathname;
            } catch {
              pathname = urlStr.split('?')[0];
            }
            const hay = `${desc} ${pathname}`.toLowerCase();
            if (/(?:^|[\s/_.-])(2160p?|4k)(?:$|[\s/_.-])/.test(hay)) return { height: 2160, width: 3840, bandwidth: 9000000 };
            if (/(?:^|[\s/_.-])1080p?(?:$|[\s/_.-])/.test(hay)) return { height: 1080, width: 1920, bandwidth: 5000000 };
            if (/(?:^|[\s/_.-])720p?(?:$|[\s/_.-])/.test(hay)) return { height: 720, width: 1280, bandwidth: 2800000 };
            if (/(?:^|[\s/_.-])480p?(?:$|[\s/_.-])/.test(hay)) return { height: 480, width: 854, bandwidth: 1200000 };
            if (/(?:^|[\s/_.-])360p?(?:$|[\s/_.-])/.test(hay)) return { height: 360, width: 640, bandwidth: 700000 };
            return { height: 720, width: 1280, bandwidth: 2600000 };
          };

          if (!isMp4) {
            if (validVideos.length > 0) {
              for (const vv of validVideos) {
                const vUrl = String(vv.url).trim();
                if (/\.mp4(\?|$)/i.test(vUrl) || isPreviewOrShortClipUrl(vUrl)) continue;
                registerIptvHost(vUrl);
                variants.push({
                  ...inferResSpec(String(vv?.resolutionDescription || ''), vUrl),
                  url: vUrl
                });
              }
            }
            if (variants.length === 0) {
              variants.push({
                ...inferResSpec(String(bestVideo?.resolutionDescription || ''), rawUrl),
                url: rawUrl
              });
            }
          }

          const probeExtraTiers: string[] = [];
          if (!isMp4) {
            if (videos.some((v) => Number(v?.resolution) === 4 && !v?.url) || !variants.some((v) => v.height >= 2160)) {
              probeExtraTiers.push('4');
            }
            if (videos.some((v) => Number(v?.resolution) === 3 && !v?.url) || !variants.some((v) => v.height >= 1080)) {
              probeExtraTiers.push('3');
            }
            if (videos.some((v) => Number(v?.resolution) === 1 && !v?.url)) {
              probeExtraTiers.push('1');
            }
          }

          if (probeExtraTiers.length > 0) {
            await Promise.all(
              probeExtraTiers.map(async (tierCode) => {
                try {
                  const vExtra = await fetchCastleEncrypted(
                    `${CASTLE_API_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=en-US`,
                    secKey,
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ ...body, resolution: tierCode })
                    }
                  );
                  const extraList: any[] = Array.isArray(vExtra?.videos) ? vExtra.videos : [];
                  for (const ev of extraList) {
                    const eUrl = String(ev?.url || '').trim();
                    if (!eUrl || !/^https?:\/\//i.test(eUrl) || /\.mp4(\?|$)/i.test(eUrl) || isPreviewOrShortClipUrl(eUrl)) continue;
                    if (variants.some((existing) => existing.url === eUrl)) continue;
                    registerIptvHost(eUrl);
                    const spec = inferResSpec(String(ev?.resolutionDescription || ''), eUrl);
                    variants.push({ ...spec, url: eUrl });
                  }
                  const directExtra = String(vExtra?.videoUrl || '').trim();
                  if (
                    directExtra &&
                    /^https?:\/\//i.test(directExtra) &&
                    !/\.mp4(\?|$)/i.test(directExtra) &&
                    !isPreviewOrShortClipUrl(directExtra) &&
                    !variants.some((existing) => existing.url === directExtra)
                  ) {
                    registerIptvHost(directExtra);
                    const fallbackTierHeight =
                      tierCode === '4' ? 2160 : tierCode === '3' ? 1080 : tierCode === '1' ? 480 : 720;
                    const inferred = inferResSpec(String(vExtra?.resolutionDescription || ''), directExtra);
                    const finalHeight =
                      fallbackTierHeight === 480 || inferred.height !== 720
                        ? Math.max(inferred.height, fallbackTierHeight === 480 ? 480 : inferred.height)
                        : fallbackTierHeight;
                    const finalWidth = finalHeight >= 2160 ? 3840 : finalHeight >= 1080 ? 1920 : finalHeight >= 720 ? 1280 : 854;
                    const finalBw = finalHeight >= 2160 ? 14500000 : finalHeight >= 1080 ? 5200000 : finalHeight >= 720 ? 2800000 : 1200000;
                    variants.push({ height: finalHeight, width: finalWidth, bandwidth: finalBw, url: directExtra });
                  }
                } catch {
                  // ignore optional resolution tier fetch failure
                }
              })
            );
          }

          const uniqueVariants = [...getDistinctHlsVariants(variants)].sort(
            (a, b) => b.height - a.height || b.bandwidth - a.bandwidth
          );
          const bestRawUrl = uniqueVariants[0]?.url || rawUrl;
          const proxiedUrl = isMp4
            ? `/api/mp4-proxy?url=${encodeURIComponent(rawUrl)}`
            : buildAdaptiveMasterProxyUrl(uniqueVariants, bestRawUrl);
          const isOrig = langMeta.code === originalLanguageCode;
          let baseUrlKey = rawUrl;
          try {
            const parsed = new URL(rawUrl);
            const stableParams = new URLSearchParams();
            const entries = Array.from(parsed.searchParams.entries()).sort((a, b) => a[0].localeCompare(b[0]));
            for (const [k, v] of entries) {
              if (!/^(signature|expires|key-pair-id|policy|token|sig|hdnts|e|t|exp|auth)$/i.test(k)) {
                stableParams.append(k, v);
              }
            }
            const qs = stableParams.toString();
            baseUrlKey = `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ''}`;
          } catch {
            baseUrlKey = rawUrl.split('?')[0];
          }

          resolvedCandidates.push({
            baseUrlKey,
            rawUrl: bestRawUrl,
            isMp4,
            proxiedUrl,
            variants: uniqueVariants,
            track: {
              id: `castle:${langMeta.code}:${tr.languageId}`,
              lang: langMeta.code,
              languageName: langMeta.name,
              nativeName: langMeta.nativeName,
              label: isOrig
                ? `${langMeta.name} (Original · HD HLS)`
                : `${langMeta.name} (${langMeta.nativeName}) · Dubbed`,
              sourceType: isMp4 ? 'mp4-dub' : 'hls-dub',
              streamUrl: proxiedUrl,
              isOriginal: isOrig,
              provider: 'Multi-Audio HLS'
            }
          });
        } catch {
          // skip failed language track lookup
        }
      })
    );

    const byBaseUrl = new Map<string, typeof resolvedCandidates>();
    for (const item of resolvedCandidates) {
      const list = byBaseUrl.get(item.baseUrlKey) || [];
      list.push(item);
      byBaseUrl.set(item.baseUrlKey, list);
    }

    const outTracks: ResolvedDubTrack[] = [];
    for (const group of byBaseUrl.values()) {
      const firstItem = group[0];
      let extractedEmbeddedAudio = false;
      let rejectedShortClip = false;
      let inspectedTsPidLang = '';

      if (!firstItem.isMp4) {
        try {
          const m3u8Res = await fetchWithTimeout(
            firstItem.rawUrl,
            { headers: getUpstreamStreamHeaders(firstItem.rawUrl) },
            3500
          );
          if (m3u8Res.ok) {
            const text = await m3u8Res.text();
            if (text.trimStart().startsWith('#EXTM3U')) {
              const stats = sumM3u8DurationSeconds(text);
              if (!stats.isMaster) {
                if (!isVodDurationValid(type, category, stats.durationSec, stats.hasEndlist)) {
                  rejectedShortClip = true;
                }
              } else {
                const topVar = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
                if (topVar) {
                  try {
                    const topVarUrl = new URL(topVar, firstItem.rawUrl).href;
                    if (isPreviewOrShortClipUrl(topVarUrl)) {
                      rejectedShortClip = true;
                    } else {
                      const vrRes = await fetchWithTimeout(
                        topVarUrl,
                        { headers: getUpstreamStreamHeaders(topVarUrl) },
                        2400
                      );
                      if (vrRes.ok) {
                        const childText = await vrRes.text();
                        const childStats = sumM3u8DurationSeconds(childText);
                        if (!childStats.isMaster && !isVodDurationValid(type, category, childStats.durationSec, childStats.hasEndlist)) {
                          rejectedShortClip = true;
                        }
                      }
                    }
                  } catch {
                    // ignore optional child check
                  }
                }
              }

              if (rejectedShortClip) {
                continue;
              }

              const renditions = parseHlsAudioRenditions(text);
              if (renditions.length > 0 && group.length > 1) {
                extractedEmbeddedAudio = true;
                for (const ar of renditions) {
                  outTracks.push({
                    id: `castle-hls:${ar.index}:${ar.lang}`,
                    lang: ar.lang,
                    languageName: ar.languageName,
                    nativeName: ar.nativeName,
                    label: `${ar.languageName} · ${ar.label}`,
                    sourceType: 'hls-audio',
                    streamUrl: firstItem.proxiedUrl,
                    audioTrackIndex: ar.index,
                    isOriginal: ar.isOriginal,
                    provider: 'Multi-Audio HLS'
                  });
                }
              } else if (group.length > 1) {
                const tsPids = await probeTsAudioPids(text, firstItem.rawUrl);
                if (tsPids.length > 1) {
                  extractedEmbeddedAudio = true;
                  for (const p of tsPids) {
                    const safePid = resolveTrackLangSafely({
                      rawLang: '',
                      tsPidLang: p.lang,
                      tsPidCount: tsPids.length,
                      originalLanguageCode
                    });
                    const pidMeta =
                      safePid.code === 'und'
                        ? { code: 'und', name: `Audio PID ${p.pid}`, nativeName: 'Default' }
                        : findDubLangMeta(safePid.code);
                    const pidProxied = buildAdaptiveMasterProxyUrl(
                      firstItem.variants,
                      firstItem.rawUrl,
                      p.pid
                    );
                    const isOrig = safePid.isOriginal;
                    outTracks.push({
                      id: `castle-pid:${p.pid}:${pidMeta.code}`,
                      lang: pidMeta.code,
                      languageName: pidMeta.name,
                      nativeName: pidMeta.nativeName,
                      label: isOrig
                        ? `${pidMeta.name} (Original · HD HLS)`
                        : `${pidMeta.name} (${pidMeta.nativeName}) · Dubbed`,
                      sourceType: 'hls-dub',
                      streamUrl: pidProxied,
                      isOriginal: isOrig,
                      provider: 'Multi-Audio HLS'
                    });
                  }
                } else if (tsPids.length === 1 && tsPids[0].lang && tsPids[0].lang !== 'und') {
                  const actualMeta = findDubLangMeta(tsPids[0].lang);
                  inspectedTsPidLang = actualMeta.code;
                  const matchedActual = group.find((g) => g.track.lang === actualMeta.code);
                  if (matchedActual) {
                    extractedEmbeddedAudio = true;
                    outTracks.push(matchedActual.track);
                  } else {
                    extractedEmbeddedAudio = true;
                    const isOrigActual = actualMeta.code === originalLanguageCode;
                    outTracks.push({
                      ...firstItem.track,
                      id: `castle:${actualMeta.code}:verified`,
                      lang: actualMeta.code,
                      languageName: actualMeta.name,
                      nativeName: actualMeta.nativeName,
                      label: isOrigActual
                        ? `${actualMeta.name} (Original · HD HLS)`
                        : `${actualMeta.name} (${actualMeta.nativeName}) · Dubbed`,
                      isOriginal: isOrigActual
                    });
                  }
                }
              }
            }
          }
        } catch {
          // ignore manifest audio probe error
        }
      }

      if (rejectedShortClip) continue;

      if (!extractedEmbeddedAudio) {
        // When CastleTV assigns multiple languages onto one shared URL without distinguishable PIDs,
        // never emit a mislabeled K-Drama "Original Audio" badge if actual language could be English/dubbed.
        if (group.length > 1) {
          const fallbackEn = group.find((g) => g.track.lang === 'en');
          if (inspectedTsPidLang) {
            const meta = findDubLangMeta(inspectedTsPidLang);
            outTracks.push({
              ...firstItem.track,
              id: `castle:${meta.code}:single`,
              lang: meta.code,
              languageName: meta.name,
              nativeName: meta.nativeName,
              label: `${meta.name} (${meta.nativeName})`,
              isOriginal: meta.code === originalLanguageCode
            });
          } else if (fallbackEn) {
            outTracks.push(fallbackEn.track);
          } else if (originalLanguageCode !== 'ko' && originalLanguageCode !== 'ja') {
            const preferred = group.find((g) => g.track.isOriginal) || group[0];
            if (preferred) outTracks.push(preferred.track);
          }
        } else if (group[0]) {
          outTracks.push(group[0].track);
        }
      }
    }

    if (!preferredLang && outTracks.length > 0) {
      castleTvDubCache.set(cacheKey, { tracks: outTracks, timestamp: Date.now() });
    }
    return outTracks;
  } catch {
    return [];
  }
}

/**
 * Discovers ALL real available dubbed audio languages for a title across:
 * 1) Embedded HLS #EXT-X-MEDIA:TYPE=AUDIO renditions in verified manifests
 * 2) Multi-Audio HLS (Hindi, Tamil, Telugu, Kannada, Malayalam, English, Spanish, etc.) via CastleTV
 * 3) Multi-language VidSpark streams (Original vs English Dub `vjej`)
 * 4) Language-verified Dailymotion adaptive HLS (.m3u8) streams across 21 languages
 * 5) Language-verified Archive.org byte-range MP4 dubbed releases
 */
async function discoverAllDubbedStreams(params: {
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
  season: number;
  episode: number;
  title: string;
  category?: string;
  existingProxiedStreams?: string[];
  existingDubTracks?: ResolvedDubTrack[];
  preferredLang?: string;
  priorityLang?: string;
}): Promise<{
  originalLanguage?: { code: string; name: string; nativeName?: string };
  dubTracks: ResolvedDubTrack[];
}> {
  const { type: rawType, imdbId, tmdbId, season, episode, title, category, preferredLang, priorityLang } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  let bestTmdbId = cleanTmdbId;
  let type: 'movie' | 'tv' = rawType;
  if (!bestTmdbId && title) {
    const canon = await resolveCanonicalIds({ title, type: rawType, imdbId: cleanImdbId, tmdbId: cleanTmdbId });
    bestTmdbId = canon.tmdbId || cleanTmdbId;
    type = canon.resolvedType || rawType;
  }

  const cacheKey = `dubs:v4:${type}:${bestTmdbId || title.toLowerCase().trim()}:${season}:${episode}:${title.toLowerCase().trim()}`;
  const cached = dubCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000 && !preferredLang) {
    return { originalLanguage: cached.originalLanguage, dubTracks: cached.dubTracks };
  }

  if (!preferredLang) {
    const inflight = inflightDubResolves.get(cacheKey);
    if (inflight) return inflight;
  }

  const runDiscovery = async () => {
    const langInfo = bestTmdbId
      ? await getTmdbLanguageInfo(type, bestTmdbId)
      : {
          originalLanguage: category === 'pakistani'
            ? { code: 'ur', name: 'Urdu', nativeName: 'اردو' }
            : category === 'bollywood' || category === 'indian_serial'
            ? { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' }
            : category === 'anime'
            ? { code: 'ja', name: 'Japanese', nativeName: '日本語' }
            : category === 'kdrama'
            ? { code: 'ko', name: 'Korean', nativeName: '한국어' }
            : { code: 'en', name: 'English', nativeName: 'English' },
          localizedTitles: {} as Record<string, string>,
          alternateTitles: [] as string[]
        };

    if (bestTmdbId && type === 'tv') {
      const airStatus = await checkTmdbEpisodeAirStatus(type, bestTmdbId, season, episode);
      if (airStatus.isUnaired) {
        return { originalLanguage: langInfo.originalLanguage, dubTracks: [] };
      }
    }

    const collected: ResolvedDubTrack[] = [...(params.existingDubTracks || [])];
    const seenIds = new Set<string>(collected.map((d) => d.id));
    const pushTrack = (track: ResolvedDubTrack) => {
      if (seenIds.has(track.id)) return;
      // Avoid duplicate entries for the exact same language + streamUrl
      const dupSameUrl = collected.some(
        (d) =>
          d.lang === track.lang &&
          (d.streamUrl || '') === (track.streamUrl || '') &&
          d.audioTrackIndex === track.audioTrackIndex
      );
      if (dupSameUrl) return;
      seenIds.add(track.id);
      collected.push(track);
    };

    // Inspect ALL active mirrors for embedded audio tracks; only label cachedStreams[0] as Original if no real original-language track is discovered
    const cachedStreams =
      params.existingProxiedStreams && params.existingProxiedStreams.length > 0
        ? params.existingProxiedStreams
        : streamResolveCache.get(`v12:${type}:${bestTmdbId || cleanImdbId || title.toLowerCase().trim()}:${season}:${episode}:${title}`)?.proxiedStreams || [];
    const firstProxied = cachedStreams[0];

    for (let mIdx = 0; mIdx < Math.min(8, cachedStreams.length); mIdx++) {
      const proxied = cachedStreams[mIdx];
      try {
        const uObj = new URL(proxied, 'http://local');
        if (uObj.pathname === '/api/hls-proxy') {
          const targetUpstream = uObj.searchParams.get('url') || '';
          const cachedM3u8 = targetUpstream ? m3u8PlaylistCache.get(targetUpstream)?.content : '';
          if (cachedM3u8) {
            const renditions = parseHlsAudioRenditions(cachedM3u8, langInfo.originalLanguage);
            for (const ar of renditions) {
              pushTrack({
                id: `hls-audio:${mIdx}:${ar.index}:${ar.lang}`,
                lang: ar.lang,
                languageName: ar.languageName,
                nativeName: ar.nativeName,
                label: `${ar.languageName} · ${ar.label}`,
                sourceType: 'hls-audio',
                streamUrl: proxied,
                audioTrackIndex: ar.index,
                mirrorIndex: mIdx,
                isOriginal: ar.isOriginal,
                provider: 'Embedded HLS Audio'
              });
            }
          }
        }
      } catch {
        // ignore URL parse error
      }
    }

    // 1. Check VidSpark English dub mirror ('vjej') for non-English originals if not already added
    const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const shortTitle = cleanTitle.split(/\s*[:\-–—|]\s*/)[0].trim();
    const coreTokens = normalizeSearchTokens(shortTitle || cleanTitle);
    const minTokenCount =
      coreTokens.length <= 2 ? coreTokens.length : coreTokens.length === 3 ? 2 : Math.ceil(coreTokens.length * 0.75);

    const rejectsDubSpam =
      /\b(trailer|teaser|promo|upcoming|twist|spoiler|shorts|#shorts|status|ringtone|reaction|explained|ending explained|recap|review|summary|breakdown|parody|spoof|amv|gmv|slideshow|ost|song|lyric|jukebox|gameplay|walkthrough|making|interview|behind the scenes|behind-the-scenes|reel film talk|vlogs|cinepolis|top 10|fan made)\b/i;

    const normalizedPriorityLang = (priorityLang || preferredLang || '').trim().toLowerCase();
    const targetLangs = preferredLang
      ? DUB_LANGUAGE_CATALOG.filter((l) => l.code === preferredLang.toLowerCase())
      : normalizedPriorityLang
        ? [
            ...DUB_LANGUAGE_CATALOG.filter((l) => l.code === normalizedPriorityLang),
            ...DUB_LANGUAGE_CATALOG.filter((l) => l.code !== normalizedPriorityLang)
          ]
        : DUB_LANGUAGE_CATALOG;

    const vidSparkEngPromise =
      bestTmdbId && langInfo.originalLanguage.code !== 'en'
        ? (async () => {
            try {
              const vjejResp = await fetchVidSparkSource(type, bestTmdbId, season, episode, 'vjej');
              for (const src of vjejResp?.sources || []) {
                if (typeof src?.url !== 'string' || !/^https?:\/\//i.test(src.url) || src.url.includes('/dash-mpd')) {
                  continue;
                }
                const unwrapped = unwrapVidSparkProxyUrl(src.url);
                registerVidSparkHost(unwrapped);
                const proxied = `/api/hls-proxy?url=${encodeURIComponent(unwrapped)}`;
                if (proxied === firstProxied) continue;
                const checkRes = await fetchWithTimeout(
                  unwrapped,
                  { headers: getUpstreamStreamHeaders(unwrapped) },
                  3200
                );
                if (!checkRes.ok) continue;
                const text = await checkRes.text();
                if (!text.trimStart().startsWith('#EXTM3U')) continue;
                cacheM3u8Playlist(unwrapped, rewriteAndPrioritizeM3u8(text, unwrapped));
                const audioRenditions = parseHlsAudioRenditions(text);
                if (audioRenditions.length > 0) {
                  for (const ar of audioRenditions) {
                    pushTrack({
                      id: `vs-vjej-audio:${ar.index}:${ar.lang}`,
                      lang: ar.lang,
                      languageName: ar.languageName,
                      nativeName: ar.nativeName,
                      label: `${ar.languageName} · ${ar.label}`,
                      sourceType: 'hls-audio',
                      streamUrl: proxied,
                      audioTrackIndex: ar.index,
                      isOriginal: ar.isOriginal,
                      provider: 'VidSpark Multi-Audio'
                    });
                  }
                } else {
                  pushTrack({
                    id: 'vs-vjej:en',
                    lang: 'en',
                    languageName: 'English',
                    nativeName: 'English',
                    label: 'English (Dubbed · HLS)',
                    sourceType: 'provider-stream',
                    streamUrl: proxied,
                    isOriginal: false,
                    provider: 'VidSpark English'
                  });
                }
                break;
              }
            } catch {
              // ignore vjej lookup errors
            }
          })()
        : Promise.resolve();

    // Helper: check if a candidate video title accurately matches our target movie/series (or its TMDB translation)
    const tokenMatchesCandidate = (candLower: string, tok: string): boolean => {
      if (tok.length <= 4) {
        const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${escaped}\\b`, 'i').test(candLower);
      }
      return candLower.includes(tok);
    };

    const isCidQuery = /^c\.?\s*i\.?\s*d\.?$/i.test(cleanTitle);
    const matchesTargetTitle = (candidateTitle: string, langCode: string): boolean => {
      const lowerCand = candidateTitle
        .toLowerCase()
        .replace(/[_-]+/g, ' ')
        .replace(/c\.?\s*i\.?\s*d\.?/gi, 'cid');
      if (rejectsDubSpam.test(lowerCand)) return false;

      if (isCidQuery) {
        return /\bcid\b/.test(lowerCand) && /(abhijeet|daya|pradyuman|sony|season|episode|bollywood|hindi)/.test(lowerCand);
      }

      const trTitle = langInfo.localizedTitles[langCode];
      const titleVariants = Array.from(
        new Set([
          cleanTitle,
          ...(shortTitle && shortTitle.length >= 3 ? [shortTitle] : []),
          ...(trTitle && trTitle !== cleanTitle ? [trTitle] : []),
          ...((langInfo.alternateTitles || []).slice(0, 6))
        ])
      );

      if (isStrictTitleMatch(cleanTitle, candidateTitle, titleVariants)) {
        return true;
      }

      if (!isSouthAsianBroadcastTitle(cleanTitle, category)) {
        return false;
      }

      for (const variant of titleVariants) {
        const lowerVar = variant.toLowerCase().trim();
        if (lowerVar.length >= 4 && lowerCand.includes(lowerVar)) {
          return true;
        }
        const tokens = normalizeSearchTokens(variant);
        if (tokens.length > 0) {
          const matched = tokens.filter((t) => tokenMatchesCandidate(lowerCand, t));
          const req = tokens.length <= 2 ? tokens.length : Math.max(2, Math.ceil(tokens.length * 0.75));
          if (matched.length >= req) return true;
        }
      }

      if (coreTokens.length > 0) {
        const matched = coreTokens.filter((t) => tokenMatchesCandidate(lowerCand, t));
        if (matched.length >= Math.max(1, minTokenCount)) return true;
      }
      return false;
    };

    // 2. Parallel Dailymotion & Archive.org dubbed stream discovery per language
    interface DubCandidateHit {
      langDef: DubLanguageDef;
      platform: 'dm' | 'arch';
      vidId: string;
      vidTitle: string;
      duration: number;
      score: number;
    }
    const candidateHits: DubCandidateHit[] = [];

    const PRIORITY_DM_LANGS = new Set([
      'hi', 'ur', 'fr', 'es', 'en', 'de', 'ar', 'pt', 'ta', 'te', 'ml', 'id', 'kn', 'mr', 'bn', 'pa', 'ko', 'ja', 'tr', 'ru',
      ...(normalizedPriorityLang ? [normalizedPriorityLang] : [])
    ]);

    const searchLangDailymotion = async (langDef: DubLanguageDef) => {
      const trTitle = langInfo.localizedTitles[langDef.code];
      const latinTrTitle =
        trTitle && /^[a-zA-Z0-9\s:'\-!&.,áéíóúñçàèùâêîôûäöüß]+$/i.test(trTitle) ? trTitle : '';
      const baseTitle = latinTrTitle || shortTitle || cleanTitle;
      const epSuffix = type === 'tv' ? ` Episode ${episode}` : '';
      const primaryQuery = `${baseTitle}${epSuffix} ${langDef.dmKeywords[0]}`.trim();

      const runDmQuery = async (q: string): Promise<DubCandidateHit | null> => {
        try {
          const dmUrl =
            `https://api.dailymotion.com/videos?search=${encodeURIComponent(q)}` +
            `&fields=id,title,duration,language&limit=14&sort=relevance`;
          const r = await fetchWithTimeout(dmUrl, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 3400);
          if (!r.ok) return null;
          const json = (await r.json()) as {
            list?: Array<{ id?: string; title?: string; duration?: number; language?: string }>;
          };
          let bestForLang: DubCandidateHit | null = null;
          for (const item of json?.list || []) {
            const vidId = String(item?.id || '').trim();
            const vidTitle = String(item?.title || '').trim();
            const dur = Number(item?.duration) || 0;
            const itemLang = String(item?.language || '').toLowerCase();
            const minDur = type === 'movie' ? 2700 : (category === 'anime' ? 600 : 720);
            if (!vidId || !vidTitle || dur < minDur) continue;
            if (/\b(trailer|teaser|promo|clip|scene|recap|summary|highlights|review|part\s*[0-9]+|pt\s*[0-9]+)\b/i.test(vidTitle)) continue;
            if (!matchesTargetTitle(vidTitle, langDef.code)) continue;
            if (
              type === 'tv' &&
              episode > 1 &&
              !new RegExp(`\\b(episode|ep|e|capitulo|cap)\\s*0*${episode}\\b`, 'i').test(vidTitle)
            ) {
              continue;
            }

            const langInMeta = langDef.dmLangCodes.includes(itemLang);
            const langInTitle = langDef.titleMarkers.test(vidTitle);
            const isOrigLang = langDef.code === langInfo.originalLanguage.code;
            if (isOrigLang ? !langInMeta && !langInTitle : !langInTitle) continue;

            let score = 0;
            if (langInTitle) score += 450;
            if (langInMeta) score += 300;
            if (dur >= 1200) score += 300;
            else if (dur >= 480) score += 160;
            if (type === 'tv' && new RegExp(`\\b(episode|ep|e|capitulo|cap)\\s*0*${episode}\\b`, 'i').test(vidTitle)) {
              score += 350;
            }
            if (/dub|dubbed|vf|latino|castellano|dublado|deutsch/i.test(vidTitle)) {
              score += 180;
            }
            if (!bestForLang || score > bestForLang.score) {
              bestForLang = { langDef, platform: 'dm', vidId, vidTitle, duration: dur, score };
            }
          }
          return bestForLang;
        } catch {
          return null;
        }
      };

      const firstHit = await runDmQuery(primaryQuery);
      if (firstHit) {
        candidateHits.push(firstHit);
        return;
      }

      if (PRIORITY_DM_LANGS.has(langDef.code) && langDef.dmKeywords[1]) {
        const altBase = shortTitle || cleanTitle;
        const altQuery = `${altBase}${type === 'tv' ? ` Ep ${episode}` : ''} ${langDef.dmKeywords[1]}`.trim();
        const secondHit = await runDmQuery(altQuery);
        if (secondHit) {
          candidateHits.push(secondHit);
          return;
        }
        if (langDef.code === 'hi') {
          const thirdHit = await runDmQuery(`${altBase} in Hindi${type === 'tv' ? ` Episode ${episode}` : ''}`.trim());
          if (thirdHit) {
            candidateHits.push(thirdHit);
          }
        }
      }
    };

    const searchArchiveDubs = async () => {
      try {
        const plainTitle = (shortTitle || cleanTitle).replace(/[:\-&.,!?'"()]/g, ' ').replace(/\s+/g, ' ').trim();
        const altLatinTitles = (langInfo.alternateTitles || [])
          .map((t) => t.replace(/[:\-&.,!?'"()]/g, ' ').replace(/\s+/g, ' ').trim())
          .filter(
            (t) =>
              t.length >= 4 &&
              /^[a-zA-Z0-9\s]+$/.test(t) &&
              t.toLowerCase() !== plainTitle.toLowerCase()
          );
        const relYear = (langInfo as { releaseYear?: string }).releaseYear;
        const priorityLangDef = normalizedPriorityLang
          ? DUB_LANGUAGE_CATALOG.find((l) => l.code === normalizedPriorityLang)
          : undefined;
        const priorityArchiveClause = priorityLangDef
          ? ` OR "${priorityLangDef.name.toLowerCase()}"`
          : '';
        const archiveQueries = [
          `"${plainTitle}" AND mediatype:movies`,
          `(${plainTitle}) AND (hindi OR malayalam OR indonesian OR tamil OR telugu OR kannada OR korean OR japanese OR "dual audio" OR "multi audio" OR dubbed OR urdu OR french OR spanish${priorityArchiveClause}) AND mediatype:movies`
        ];
        if (altLatinTitles[0]) {
          archiveQueries.push(
            relYear && /^\d{4}$/.test(relYear)
              ? `title:("${altLatinTitles[0]}") AND ${relYear} AND (hindi OR "dual audio" OR dubbed OR "${plainTitle}") AND mediatype:movies`
              : `title:("${altLatinTitles[0]}") AND (hindi OR "dual audio" OR dubbed) AND mediatype:movies`
          );
        }
        const docsResponses = await Promise.all(
          archiveQueries.map(async (q) => {
            const searchUrl =
              `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
              `&fl[]=identifier,title,language,description,downloads&rows=14&output=json`;
            const r = await fetchWithTimeout(searchUrl, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 3400);
            if (!r.ok) return [] as Array<{ identifier?: string; title?: string | string[]; language?: string | string[]; description?: string | string[]; downloads?: number }>;
            const j = (await r.json()) as {
              response?: {
                docs?: Array<{ identifier?: string; title?: string | string[]; language?: string | string[]; description?: string | string[]; downloads?: number }>;
              };
            };
            return j?.response?.docs || [];
          })
        );
        const seenArchiveIds = new Set<string>();
        for (const doc of docsResponses.flat()) {
          const id = String(doc?.identifier || '').trim();
          const docTitle = Array.isArray(doc?.title) ? doc.title.join(' ') : String(doc?.title || '');
          const docLangRaw = Array.isArray(doc?.language) ? doc.language.join(' ') : String(doc?.language || '');
          const docDesc = Array.isArray(doc?.description) ? doc.description.join(' ') : String(doc?.description || '');
          if (!id || !docTitle || /^youtube-/i.test(id) || seenArchiveIds.has(id)) continue;
          seenArchiveIds.add(id);
          if (!matchesTargetTitle(docTitle, 'en') && !matchesTargetTitle(id, 'en')) continue;

          if (relYear && /^\d{4}$/.test(relYear)) {
            const yearsInDoc = Array.from(`${docTitle} ${id}`.matchAll(/\b(19\d{2}|20\d{2})\b/g)).map((m) => Number(m[1]));
            if (yearsInDoc.length > 0 && yearsInDoc.every((y) => Math.abs(y - Number(relYear)) > 2)) {
              continue;
            }
          }
          if (
            type === 'tv' &&
            episode > 1 &&
            !new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, 'i').test(`${docTitle} ${id}`)
          ) {
            continue;
          }

          const hay = `${docTitle} ${docLangRaw} ${docDesc.slice(0, 300)} ${id}`;
          let matchedForDoc = 0;
          for (const langDef of targetLangs) {
            if (langDef.titleMarkers.test(hay) || langDef.dmLangCodes.some((c) => docLangRaw.toLowerCase().includes(c))) {
              candidateHits.push({
                langDef,
                platform: 'arch',
                vidId: id,
                vidTitle: docTitle,
                duration: 3600,
                score: (langDef.code === 'hi' ? 520 : 400) + (Number(doc.downloads) > 0 ? 100 : 0)
              });
              matchedForDoc += 1;
              if (matchedForDoc >= 3) break;
            }
          }
        }
      } catch {
        // ignore archive search error
      }
    };

    const vidRockDubsPromise = bestTmdbId
      ? extractVidRockStreams({
          type,
          tmdbId: bestTmdbId,
          season,
          episode,
          originalLanguageCode: langInfo.originalLanguage.code,
          category
        }).then((vr) => {
          for (const t of vr.dubTracks) pushTrack(t);
        })
      : Promise.resolve();

    const castleDubsPromise = extractCastleTvDubTracks({
      title: cleanTitle,
      type,
      season,
      episode,
      originalLanguageCode: langInfo.originalLanguage.code,
      releaseYear: (langInfo as { releaseYear?: string }).releaseYear,
      preferredLang,
      alternateTitles: langInfo.alternateTitles,
      category
    }).then((tracks) => {
      for (const t of tracks) pushTrack(t);
    });

    const runBoundedDmDiscovery = async () => {
      let cursor = 0;
      const concurrency = Math.min(8, Math.max(1, targetLangs.length));
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (cursor < targetLangs.length) {
            const langDef = targetLangs[cursor++];
            if (langDef) {
              await searchLangDailymotion(langDef);
            }
          }
        })
      );
    };

    await Promise.all([
      vidRockDubsPromise,
      castleDubsPromise,
      vidSparkEngPromise,
      searchArchiveDubs(),
      runBoundedDmDiscovery()
    ]);

    const genuineOrigHit = collected.find((d) => d.lang === langInfo.originalLanguage.code);
    if (genuineOrigHit) {
      genuineOrigHit.isOriginal = true;
      genuineOrigHit.label = `${langInfo.originalLanguage.name} (Original Audio)`;
    }

    const extractInnerUpstreamUrl = (proxyUrl: string): string => {
      try {
        return new URL(proxyUrl, 'http://local').searchParams.get('url') || proxyUrl;
      } catch {
        return proxyUrl;
      }
    };
    const firstProxiedInner = firstProxied ? extractInnerUpstreamUrl(firstProxied) : '';
    const hasTrackRepresentingPrimary = Boolean(
      firstProxied &&
        collected.some(
          (d) =>
            d.streamUrl === firstProxied ||
            (d.streamUrl && firstProxiedInner && extractInnerUpstreamUrl(d.streamUrl) === firstProxiedInner)
        )
    );

    if (firstProxied && !hasTrackRepresentingPrimary) {
      if (langInfo.originalLanguage.code === 'en') {
        pushTrack({
          id: `orig:en:0`,
          lang: 'en',
          languageName: 'English',
          nativeName: 'English',
          label: 'English (Original Audio)',
          sourceType: 'provider-stream',
          streamUrl: firstProxied,
          isOriginal: true,
          provider: 'Primary Stream'
        });
      } else {
        pushTrack({
          id: `stream:en:primary`,
          lang: 'en',
          languageName: 'English',
          nativeName: 'English',
          label: 'English Dub / Stream',
          sourceType: 'provider-stream',
          streamUrl: firstProxied,
          isOriginal: false,
          provider: 'Primary Stream'
        });
      }
    }

    // Deduplicate: keep highest scoring hit per language (preferring priorityLang/Malayalam/Indonesian before 20-slot cap)
    const byLangBest = new Map<string, DubCandidateHit[]>();
    for (const hit of candidateHits.sort((a, b) => {
      const aPri = normalizedPriorityLang && a.langDef.code === normalizedPriorityLang ? 1 : 0;
      const bPri = normalizedPriorityLang && b.langDef.code === normalizedPriorityLang ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;
      return b.score - a.score;
    })) {
      const list = byLangBest.get(hit.langDef.code) || [];
      if (list.length < 2 && !list.some((x) => x.platform === hit.platform && x.vidId === hit.vidId)) {
        list.push(hit);
        byLangBest.set(hit.langDef.code, list);
      }
    }

    const prioritizedLangHits = normalizedPriorityLang ? (byLangBest.get(normalizedPriorityLang) || []) : [];
    const remainingHits = Array.from(byLangBest.entries())
      .filter(([code]) => code !== normalizedPriorityLang)
      .flatMap(([, hits]) => hits);
    const resolveTargets = [...prioritizedLangHits, ...remainingHits].slice(0, 24);
    await Promise.all(
      resolveTargets.map(async (hit) => {
        if (hit.platform === 'dm') {
          try {
            const metaRes = await fetchWithTimeout(
              `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(hit.vidId)}`,
              { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
              3600
            );
            if (!metaRes.ok) return;
            const meta = (await metaRes.json()) as {
              qualities?: { auto?: Array<{ url?: string }> };
            };
            const m3u8Url = meta?.qualities?.auto?.[0]?.url;
            if (m3u8Url && /^https?:\/\//i.test(m3u8Url)) {
              registerIptvHost(m3u8Url);
              const proxied = `/api/hls-proxy?url=${encodeURIComponent(m3u8Url)}`;
              const isOrig = hit.langDef.code === langInfo.originalLanguage.code;
              pushTrack({
                id: `dm:${hit.langDef.code}:${hit.vidId}`,
                lang: hit.langDef.code,
                languageName: hit.langDef.name,
                nativeName: hit.langDef.nativeName,
                label: isOrig ? `${hit.langDef.name} (HLS Stream)` : `${hit.langDef.name} (${hit.langDef.nativeName}) · Dubbed`,
                sourceType: 'hls-dub',
                streamUrl: proxied,
                isOriginal: isOrig,
                provider: 'HLS Dub'
              });
            }
          } catch {
            // ignore metadata failure
          }
        } else {
          try {
            const mr = await fetchWithTimeout(
              `https://archive.org/metadata/${encodeURIComponent(hit.vidId)}/files`,
              { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
              3000
            );
            if (!mr.ok) return;
            const mj = (await mr.json()) as {
              result?: Array<{ name?: string; size?: string | number }>;
            };
            const allMatchTokens = Array.from(
              new Set([
                ...coreTokens,
                ...(langInfo.alternateTitles || []).flatMap((a) => normalizeSearchTokens(a))
              ])
            );
            const mp4Candidates = (mj?.result || [])
              .filter(
                (f) =>
                  /\.mp4$/i.test(String(f?.name || '')) &&
                  !/(_thumb|sample|trailer)\./i.test(String(f?.name || '')) &&
                  Number(f?.size || 0) >= 2 * 1024 * 1024
              )
              .map((f) => {
                const fname = String(f?.name || '');
                const fLower = fname.toLowerCase().replace(/[_.-]+/g, ' ');
                const titleMatchedCount = allMatchTokens.filter((t) => tokenMatchesCandidate(fLower, t)).length;
                const langMatched = hit.langDef.titleMarkers.test(fLower) ? 1 : 0;
                const isIaMp4 = /\.ia\.mp4$/i.test(fname) ? 1 : 0;
                const isSplitPart = /\b[1-9]\s*of\s*[2-9]\b/i.test(fLower) ? -120 : 80;
                return {
                  name: fname,
                  titleMatchedCount,
                  score: titleMatchedCount * 300 + langMatched * 200 + isIaMp4 * 30 + isSplitPart
                };
              })
              .filter((x) => allMatchTokens.length === 0 || x.titleMatchedCount >= 1)
              .sort((a, b) => b.score - a.score);

            const mp4 = mp4Candidates[0];
            if (mp4?.name) {
              const rawMp4 = `https://archive.org/download/${encodeURIComponent(hit.vidId)}/${encodeURIComponent(mp4.name)}`;
              registerIptvHost(rawMp4);
              const proxied = `/api/mp4-proxy?url=${encodeURIComponent(rawMp4)}`;
              pushTrack({
                id: `arch:${hit.langDef.code}:${hit.vidId}`,
                lang: hit.langDef.code,
                languageName: hit.langDef.name,
                nativeName: hit.langDef.nativeName,
                label: `${hit.langDef.name} (${hit.langDef.nativeName}) · MP4 Dub`,
                sourceType: 'mp4-dub',
                streamUrl: proxied,
                isOriginal: hit.langDef.code === langInfo.originalLanguage.code,
                provider: 'Archive MP4 Dub'
              });
            }
          } catch {
            // ignore archive file metadata error
          }
        }
      })
    );

    const langPriorityOrder = new Map<string, number>([
      ...(normalizedPriorityLang ? [[normalizedPriorityLang, 0] as [string, number]] : []),
      ['hi', 1],
      ['ur', 2],
      ['en', 3],
      ['ml', 4],
      ['id', 5],
      ['ta', 6],
      ['te', 7],
      ['kn', 8],
      ['fr', 9],
      ['es', 10],
      ['de', 11],
      ['ar', 12],
      ['tr', 13],
      ['ko', 14],
      ['ja', 15]
    ]);
    const sortedTracks = [...collected].sort((a, b) => {
      if (normalizedPriorityLang && a.lang !== b.lang) {
        if (a.lang === normalizedPriorityLang) return -1;
        if (b.lang === normalizedPriorityLang) return 1;
      }
      if (Boolean(a.isOriginal) !== Boolean(b.isOriginal)) return a.isOriginal ? -1 : 1;
      const ap = langPriorityOrder.get(a.lang) ?? 50;
      const bp = langPriorityOrder.get(b.lang) ?? 50;
      if (ap !== bp) return ap - bp;
      const aAdaptive = /dailymotion\.com|hls-master|vidspark|vercetti/i.test(a.streamUrl || '') ? 0 : 1;
      const bAdaptive = /dailymotion\.com|hls-master|vidspark|vercetti/i.test(b.streamUrl || '') ? 0 : 1;
      if (aAdaptive !== bAdaptive) return aAdaptive - bAdaptive;
      const aHls = a.sourceType === 'hls-audio' || a.sourceType === 'hls-dub' ? 0 : 1;
      const bHls = b.sourceType === 'hls-audio' || b.sourceType === 'hls-dub' ? 0 : 1;
      return aHls - bHls;
    });

    const finalPayload = {
      originalLanguage: langInfo.originalLanguage,
      dubTracks: sortedTracks
    };
    if (!preferredLang) {
      dubCatalogCache.set(cacheKey, { ...finalPayload, timestamp: Date.now() });
    }
    return finalPayload;
  };

  if (!preferredLang) {
    const p = runDiscovery().finally(() => {
      inflightDubResolves.delete(cacheKey);
    });
    inflightDubResolves.set(cacheKey, p);
    return p;
  }

  return runDiscovery();
}

/**
 * Multi-stage full-movie / full-episode HLS & MP4 extractor:
 * 1. Queries VidSpark (`w7dn`) + MoviesAPI (`paretocdn.site` / `vidora`) in parallel
 *    (plus Dailymotion HLS + Archive.org MP4 in Stage 1 for Pakistani dramas & Indian TV serials)
 * 2. Resolves canonical TMDB & IMDb IDs by title/IMDb if TMDB ID was absent
 * 3. Falls back cleanly in parallel to Dailymotion HLS, Archive.org MP4, VidSpark (`vjej`), and VidSrc
 */
async function extractFullHlsStreamsWithFailover(params: {
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
  season: number;
  episode: number;
  title: string;
  category?: string;
  alternateTitles?: string[];
  originalLanguageCode?: string;
  server?: string;
  skipAirCheck?: boolean;
}): Promise<{
  streams: string[];
  tracks: ResolvedSubtitleTrack[];
  dubTracks?: ResolvedDubTrack[];
  sourceTags?: Record<string, string>;
  verifiedMeta?: Record<string, PreVerifiedStreamMeta>;
  backdrop?: string;
  unavailableReason?: string;
}> {
  const {
    type,
    season,
    episode,
    title,
    category,
    alternateTitles = [],
    originalLanguageCode = 'en',
    server = 'vidqueen_auto',
    skipAirCheck = false
  } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);

  let effectiveTmdbId = cleanTmdbId;
  let effectiveImdbId = cleanImdbId;
  let effectiveType: 'movie' | 'tv' = type;

  if (!effectiveTmdbId || !effectiveImdbId) {
    const canonical = await resolveCanonicalIds({
      title,
      type,
      imdbId: cleanImdbId,
      tmdbId: cleanTmdbId
    });
    if (!effectiveTmdbId && canonical.tmdbId) {
      effectiveTmdbId = canonical.tmdbId;
      effectiveType = canonical.resolvedType;
    }
    if (!effectiveImdbId && canonical.imdbId) {
      effectiveImdbId = canonical.imdbId;
    }
  }

  if (!skipAirCheck && effectiveTmdbId && effectiveType === 'tv') {
    const airStatus = await checkTmdbEpisodeAirStatus(effectiveType, effectiveTmdbId, season, episode);
    if (airStatus.isUnaired) {
      return {
        streams: [],
        tracks: [],
        dubTracks: [],
        unavailableReason: airStatus.airDate
          ? `Season ${season} Episode ${episode} has not aired yet (scheduled ${airStatus.airDate}).`
          : `Season ${season} Episode ${episode} has not aired yet.`
      };
    }
  }

  let collectedTracks: ResolvedSubtitleTrack[] = [];
  const sourceTags: Record<string, string> = {};
  const preferBroadcastSources = effectiveType === 'tv' && isSouthAsianBroadcastTitle(title, category);

  if (preferBroadcastSources) {
    const [dmStreams, archStreams, moviesApiRes] = await Promise.all([
      Promise.race([
        extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }),
        new Promise<string[]>((r) => setTimeout(() => r([]), 3800))
      ]),
      Promise.race([
        extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles }),
        new Promise<string[]>((r) => setTimeout(() => r([]), 3000))
      ]),
      effectiveTmdbId
        ? extractMoviesApiStreams(effectiveType, effectiveTmdbId, season, episode)
        : Promise.resolve({ streams: [], tracks: [] })
    ]);
    for (const u of moviesApiRes.streams) sourceTags[u] = 'moviesapi_vidora';
    for (const u of dmStreams) sourceTags[u] = 'dailymotion';
    for (const u of archStreams) sourceTags[u] = 'archive';
    collectedTracks = [...moviesApiRes.tracks];
    const broadcastCombined = Array.from(
      new Set([...moviesApiRes.streams, ...dmStreams, ...archStreams])
    ).filter((u) => !isPreviewOrShortClipUrl(u));
    if (broadcastCombined.length > 0) {
      return { streams: broadcastCombined, tracks: collectedTracks, sourceTags };
    }
  }

  const shouldProbeVidSrcEarly =
    Date.now() >= vidsrcOutageUntil &&
    Boolean(effectiveTmdbId || effectiveImdbId) &&
    ['vidqueen_auto', 'vidgold', 'vidqueen_bloodstone', 'vidqueen_jet', 'cinezo', 'vsembed'].includes(server);

  const vidRockPromise =
    effectiveTmdbId && !preferBroadcastSources
      ? extractVidRockStreams({
          type: effectiveType,
          tmdbId: effectiveTmdbId,
          season,
          episode,
          originalLanguageCode,
          category
        })
      : Promise.resolve({
          streams: [] as string[],
          dubTracks: [] as ResolvedDubTrack[],
          sourceTags: {} as Record<string, string>,
          verifiedMeta: {} as Record<string, PreVerifiedStreamMeta>
        });

  const primaryPromise = effectiveTmdbId
    ? extractVidSparkStreams(effectiveType, effectiveTmdbId, season, episode)
    : Promise.resolve({ streams: [] as string[], tracks: [] as ResolvedSubtitleTrack[] });
  const secondaryPromise =
    effectiveTmdbId && !preferBroadcastSources
      ? extractMoviesApiStreams(effectiveType, effectiveTmdbId, season, episode)
      : Promise.resolve({ streams: [] as string[], tracks: [] as ResolvedSubtitleTrack[] });
  const earlyVidSrcPromise = shouldProbeVidSrcEarly
    ? extractDecryptedVidSrcStreams(effectiveType, effectiveTmdbId || effectiveImdbId, season, episode)
    : Promise.resolve({ streams: [] as string[], backdrop: undefined });

  // Smart First-Winner + 650ms Grace Race:
  // - Never kills slow cold TLS providers at 2.6s when nothing has returned yet (hard cap 6000ms)
  // - Early-exits 650ms after the FIRST provider returns real streams (catching parallel 1080p/4K + subtitles)
  const stage1Results = await new Promise<{
    vidRockRes: {
      streams: string[];
      dubTracks: ResolvedDubTrack[];
      sourceTags?: Record<string, string>;
      verifiedMeta?: Record<string, PreVerifiedStreamMeta>;
    };
    primary: { streams: string[]; tracks: ResolvedSubtitleTrack[] };
    secondaryApi: { streams: string[]; tracks: ResolvedSubtitleTrack[] };
    earlyVidSrc: { streams: string[]; backdrop?: string };
  }>((resolve) => {
    const out: {
      vidRockRes: {
        streams: string[];
        dubTracks: ResolvedDubTrack[];
        sourceTags?: Record<string, string>;
        verifiedMeta?: Record<string, PreVerifiedStreamMeta>;
      };
      primary: { streams: string[]; tracks: ResolvedSubtitleTrack[] };
      secondaryApi: { streams: string[]; tracks: ResolvedSubtitleTrack[] };
      earlyVidSrc: { streams: string[]; backdrop?: string };
    } = {
      vidRockRes: {
        streams: [],
        dubTracks: [],
        sourceTags: {},
        verifiedMeta: {}
      },
      primary: { streams: [], tracks: [] },
      secondaryApi: { streams: [], tracks: [] },
      earlyVidSrc: { streams: [], backdrop: undefined }
    };
    let settled = false;
    let remaining = 4;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const hardTimer = setTimeout(() => finish(), 6000);

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (graceTimer) clearTimeout(graceTimer);
      resolve(out);
    };

    const onOneDone = (foundStreams: boolean) => {
      remaining -= 1;
      if (remaining <= 0) {
        finish();
        return;
      }
      if (foundStreams && !graceTimer) {
        graceTimer = setTimeout(() => finish(), 650);
      }
    };

    void vidRockPromise
      .then((res) => {
        out.vidRockRes = res;
        onOneDone(res.streams.length > 0);
      })
      .catch(() => onOneDone(false));

    void primaryPromise
      .then((res) => {
        out.primary = res;
        onOneDone(res.streams.length > 0);
      })
      .catch(() => onOneDone(false));

    void secondaryPromise
      .then((res) => {
        out.secondaryApi = res;
        onOneDone(res.streams.length > 0);
      })
      .catch(() => onOneDone(false));

    void earlyVidSrcPromise
      .then((res) => {
        out.earlyVidSrc = res;
        onOneDone(res.streams.length > 0);
      })
      .catch(() => onOneDone(false));
  });

  const { vidRockRes, primary, secondaryApi, earlyVidSrc } = stage1Results;

  Object.assign(sourceTags, vidRockRes.sourceTags || {});
  for (const u of primary.streams) if (!sourceTags[u]) sourceTags[u] = 'vidspark';
  for (const u of secondaryApi.streams) if (!sourceTags[u]) sourceTags[u] = 'moviesapi_vidora';
  for (const u of earlyVidSrc.streams) if (!sourceTags[u]) sourceTags[u] = 'vidsrc_vsembed';

  const combinedStage1 = Array.from(
    new Set([...vidRockRes.streams, ...primary.streams, ...secondaryApi.streams, ...earlyVidSrc.streams])
  ).filter((u) => !isPreviewOrShortClipUrl(u));
  if (collectedTracks.length === 0) {
    collectedTracks = [...primary.tracks, ...secondaryApi.tracks];
  }
  if (combinedStage1.length > 0) {
    return {
      streams: combinedStage1,
      tracks: collectedTracks,
      dubTracks: vidRockRes.dubTracks,
      sourceTags,
      verifiedMeta: vidRockRes.verifiedMeta,
      backdrop: earlyVidSrc.backdrop
    };
  }

  // Track any late Stage 1 winners that complete while Stage 2 runs so slow cold TLS never drops to a fake trailer
  const lateStage1 = {
    vidRockRes,
    primary,
    secondaryApi,
    earlyVidSrc
  };
  const stage1Waiters = [
    vidRockPromise.then((r) => { lateStage1.vidRockRes = r; }).catch(() => {}),
    primaryPromise.then((r) => { lateStage1.primary = r; }).catch(() => {}),
    secondaryPromise.then((r) => { lateStage1.secondaryApi = r; }).catch(() => {}),
    earlyVidSrcPromise.then((r) => { lateStage1.earlyVidSrc = r; }).catch(() => {})
  ];

  const [dmFallback, archFallback, vidsrcFallback] = await Promise.all([
    preferBroadcastSources
      ? Promise.resolve([] as string[])
      : Promise.race([
          extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }),
          new Promise<string[]>((r) => setTimeout(() => r([]), 3200))
        ]),
    preferBroadcastSources
      ? Promise.resolve([] as string[])
      : Promise.race([
          extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles }),
          new Promise<string[]>((r) => setTimeout(() => r([]), 2400))
        ]),
    !shouldProbeVidSrcEarly && Date.now() >= vidsrcOutageUntil && (effectiveTmdbId || effectiveImdbId)
      ? Promise.race([
          extractDecryptedVidSrcStreams(effectiveType, effectiveTmdbId || effectiveImdbId, season, episode),
          new Promise<{ streams: string[]; backdrop?: string }>((r) => setTimeout(() => r({ streams: [] }), 1800))
        ])
      : Promise.resolve({ streams: [] as string[], backdrop: undefined })
  ]);

  // Give already-running Stage 1 promises a tiny window to finish if they haven't yet
  const buildLateStage1Streams = () =>
    Array.from(
      new Set([
        ...lateStage1.vidRockRes.streams,
        ...lateStage1.primary.streams,
        ...lateStage1.secondaryApi.streams,
        ...lateStage1.earlyVidSrc.streams
      ])
    ).filter((u) => !isPreviewOrShortClipUrl(u));

  let rescuedStage1 = buildLateStage1Streams();
  if (rescuedStage1.length === 0) {
    await Promise.race([
      Promise.allSettled(stage1Waiters),
      new Promise<void>((r) => setTimeout(r, 1200))
    ]);
    rescuedStage1 = buildLateStage1Streams();
  }
  if (rescuedStage1.length > 0) {
    Object.assign(sourceTags, lateStage1.vidRockRes.sourceTags || {});
    for (const u of lateStage1.primary.streams) if (!sourceTags[u]) sourceTags[u] = 'vidspark';
    for (const u of lateStage1.secondaryApi.streams) if (!sourceTags[u]) sourceTags[u] = 'moviesapi_vidora';
    for (const u of lateStage1.earlyVidSrc.streams) if (!sourceTags[u]) sourceTags[u] = 'vidsrc_vsembed';
    if (collectedTracks.length === 0) {
      collectedTracks = [...lateStage1.primary.tracks, ...lateStage1.secondaryApi.tracks];
    }
    return {
      streams: rescuedStage1,
      tracks: collectedTracks,
      dubTracks: lateStage1.vidRockRes.dubTracks,
      sourceTags,
      verifiedMeta: lateStage1.vidRockRes.verifiedMeta,
      backdrop: lateStage1.earlyVidSrc.backdrop
    };
  }

  for (const u of dmFallback) sourceTags[u] = 'dailymotion';
  for (const u of archFallback) sourceTags[u] = 'archive';
  for (const u of vidsrcFallback.streams) sourceTags[u] = 'vidsrc_vsembed';

  const combinedFallback = Array.from(
    new Set([...dmFallback, ...archFallback, ...vidsrcFallback.streams])
  ).filter((u) => !isPreviewOrShortClipUrl(u));
  if (combinedFallback.length > 0) {
    return {
      streams: combinedFallback,
      tracks: collectedTracks,
      dubTracks: vidRockRes.dubTracks,
      sourceTags,
      verifiedMeta: vidRockRes.verifiedMeta,
      backdrop: vidsrcFallback.backdrop
    };
  }

  return {
    streams: [],
    tracks: collectedTracks,
    dubTracks: vidRockRes.dubTracks,
    sourceTags,
    verifiedMeta: vidRockRes.verifiedMeta
  };
}

function parseYouTubeDurationSeconds(durationStr: string): number {
  if (!durationStr) return 0;
  const parts = durationStr.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

async function fetchOfficialTmdbYouTubeId(type: 'movie' | 'tv', tmdbId: string): Promise<string> {
  const numId = Number(tmdbId);
  if (!Number.isSafeInteger(numId) || numId <= 0 || numId >= 90000000) return '';
  const cacheKey = `tmdb-yt:${type}:${numId}`;
  const cached = trailerLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.key;
  }
  try {
    let response = await fetchTmdbServerJson(`/${type}/${numId}/videos?language=en-US`);
    let results: any[] = Array.isArray(response?.results) ? response.results : [];
    if (results.length === 0) {
      response = await fetchTmdbServerJson(`/${type}/${numId}/videos`);
      results = Array.isArray(response?.results) ? response.results : [];
    }
    const ytVideos = results.filter(
      (v) => v?.site === 'YouTube' && typeof v?.key === 'string' && /^[\w-]{11}$/.test(v.key)
    );
    const ordered = [
      ...ytVideos.filter((v) => v.type === 'Trailer' && v.official),
      ...ytVideos.filter((v) => v.type === 'Trailer' && !v.official),
      ...ytVideos.filter((v) => v.type !== 'Trailer' && v.official),
      ...ytVideos.filter((v) => v.type !== 'Trailer' && !v.official)
    ];
    for (const candidate of ordered.slice(0, 3)) {
      if (!candidate?.key) continue;
      try {
        const oembed = await fetchWithTimeout(
          `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${candidate.key}&format=json`,
          {},
          1200
        );
        if (oembed.ok) {
          trailerLookupCache.set(cacheKey, {
            key: candidate.key,
            expiresAt: Date.now() + 24 * 60 * 60 * 1000
          });
          return candidate.key;
        }
      } catch {
        // try next candidate
      }
    }
    if (ordered[0]?.key) {
      trailerLookupCache.set(cacheKey, {
        key: ordered[0].key,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000
      });
      return ordered[0].key;
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * Resolves a verified, embeddable YouTube Movie, Full Episode, or Official Studio Video ID.
 * Strictly blocks fake AI channels (e.g. DarkSignalStori), clickbait slideshows, muted copyright uploads,
 * and unrelated titles so users never see fake movies.
 */
async function resolveEmbeddableYouTubeId(
  title: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number,
  category: string,
  tmdbId: string,
  fallbackTrailerKey: string
): Promise<string> {
  const cacheKey = `fullstream:v3|${title}|${type}|${season}|${episode}|${category}|${tmdbId}`;
  const cached = youtubeSearchCache.get(cacheKey);
  if (cached) return cached;

  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const titleTokens = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'part', 'movie', 'season'].includes(w));

  const isPakistani =
    category === 'pakistani' ||
    /parizaad|tere bin|kabhi main kabhi tum|ishq murshid|humsafar|meray paas tum ho|zindagi gulzar hai|maula jatt/i.test(
      cleanTitle
    );
  const isBollywood = category === 'bollywood';
  const isKdrama = category === 'kdrama';
  const isAnime = category === 'anime';
  const isSports = category === 'sports';
  const isRegionalOrSeriesHostedOnYt =
    isPakistani || isBollywood || isKdrama || isAnime || isSports;

  const queries: string[] = [];
  if (type === 'tv') {
    if (isPakistani) {
      queries.push(`${cleanTitle} Episode ${episode} Full Episode HD`);
      queries.push(`${cleanTitle} Ep ${episode} Full Drama`);
    } else if (isKdrama) {
      queries.push(`${cleanTitle} Episode ${episode} Full Episode Eng Sub`);
      queries.push(`${cleanTitle} Season ${season} Episode ${episode} Full Episode`);
    } else if (isAnime) {
      queries.push(`${cleanTitle} Season ${season} Episode ${episode} Full Episode`);
      queries.push(`${cleanTitle} Episode ${episode} Full Anime`);
    } else if (isSports) {
      queries.push(`${cleanTitle} Full Episode Documentary Replay HD`);
    } else {
      queries.push(`${cleanTitle} Season ${season} Episode ${episode} Full Episode HD`);
      queries.push(`${cleanTitle} Episode ${episode} Full Episode`);
    }
  } else {
    if (isBollywood) {
      queries.push(`${cleanTitle} Full Movie HD Hindi`);
      queries.push(`${cleanTitle} Complete Full Movie Hindi`);
    } else if (isPakistani) {
      queries.push(`${cleanTitle} Full Pakistani Movie HD`);
    } else if (isAnime) {
      queries.push(`${cleanTitle} Full Anime Movie HD`);
    } else if (isSports) {
      queries.push(`${cleanTitle} Full Match Replay Documentary HD`);
    } else {
      queries.push(`${cleanTitle} Full Movie HD`);
      queries.push(`${cleanTitle} Complete Full Movie English HD`);
    }
  }

  // Strictly block trailers, teasers, clips, fake AI story channels, clickbait recaps, and muted/slideshow spam
  const fakeOrTrailerRegex =
    /\b(trailer|teaser|promo|preview|sneak peek|official clip|scene|shorts|darksignal|signalstori|storytime|creepypasta|ai movie|ai film|ai generated|fan made|fan-made|concept trailer|fake|parody|spoof|recap|movie recap|explained|ending explained|summary|review|reaction|breakdown|gameplay|walkthrough|playthrough|no commentary|audiobook|podcast|soundtrack|ost|lyric|audio song|jukebox|slideshow|ambient|relaxing|sleep|asmr|no sound|muted)\b/i;

  const trustedChannelRegex =
    /\b(hum tv|ary digital|har pal geo|green entertainment|t-series|yrf|yash raj|shemaroo|goldmines|eros|zee|sony|netflix|prime video|marvel|warner|universal|paramount|lionsgate|a24|hbo|apple tv|crunchyroll|muse asia|ani-one|toho|bandai|red bull|fifa|icc|ufc|formula 1|nba|youtube movies)\b/i;

  for (const searchQuery of queries) {
    try {
      const ytRes = await fetchWithTimeout(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
        {
          headers: {
            'User-Agent': UPSTREAM_USER_AGENT,
            'Accept-Language': 'en-US,en;q=0.9'
          }
        },
        3200
      );

      if (!ytRes.ok) continue;
      const html = await ytRes.text();
      const rendererBlocks = html.split('"videoRenderer":');

      interface YtCandidate {
        id: string;
        vTitle: string;
        durationSec: number;
        score: number;
      }

      const parsedCandidates: YtCandidate[] = [];
      const seenIds = new Set<string>();

      for (let i = 1; i < Math.min(rendererBlocks.length, 25); i++) {
        const block = rendererBlocks[i];
        const idMatch = block.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
        if (!idMatch) continue;
        const vid = idMatch[1];
        if (seenIds.has(vid)) continue;
        seenIds.add(vid);

        const titleMatch = block.match(/"title":\{"runs":\[\{"text":"([^"]+)"/);
        const vTitle = titleMatch ? titleMatch[1] : '';
        const ownerMatch =
          block.match(/"ownerText":\{"runs":\[\{"text":"([^"]+)"/) ||
          block.match(/"longBylineText":\{"runs":\[\{"text":"([^"]+)"/);
        const ownerName = ownerMatch ? ownerMatch[1] : '';
        const lenMatch = block.match(/"simpleText":"([0-9]+:[0-9:]+)"/);
        const durationSec = lenMatch ? parseYouTubeDurationSeconds(lenMatch[1]) : 0;

        // 1. Strictly reject trailers, teasers, clips, or fake AI/spam channels
        if (fakeOrTrailerRegex.test(vTitle) || fakeOrTrailerRegex.test(ownerName)) continue;

        // 2. Require full-length duration (never accept 2-minute trailers!)
        const minDurationSec = type === 'movie' ? 1200 : 600;
        if (durationSec < minDurationSec) continue;

        // 3. Require title relevance so unrelated videos are never picked
        if (titleTokens.length > 0) {
          const lowerVTitle = vTitle.toLowerCase();
          const matchedTokens = titleTokens.filter((tok) => lowerVTitle.includes(tok));
          if (matchedTokens.length === 0) continue;
        }

        const isTrustedChannel = trustedChannelRegex.test(ownerName) || trustedChannelRegex.test(vTitle);

        let score = 0;
        if (isTrustedChannel) score += 800;

        if (type === 'movie') {
          if (durationSec >= 3600) score += 1200;
          else if (durationSec >= 2400) score += 900;
          else if (durationSec >= 1200) score += 500;
        } else {
          if (durationSec >= 1200 && durationSec <= 7200) score += 1100;
          else if (durationSec >= 600) score += 750;
          const epRegex = new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, 'i');
          if (epRegex.test(vTitle)) score += 450;
        }

        if (/full movie|full episode|complete/i.test(vTitle)) {
          score += 300;
        }

        parsedCandidates.push({ id: vid, vTitle, durationSec, score });
      }

      parsedCandidates.sort((a, b) => b.score - a.score);
      const topCandidates = parsedCandidates.slice(0, 2);

      for (const cand of topCandidates) {
        try {
          const oembed = await fetchWithTimeout(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${cand.id}&format=json`,
            {},
            1200
          );
          if (oembed.ok) {
            youtubeSearchCache.set(cacheKey, cand.id);
            return cand.id;
          }
        } catch {
          // try next candidate
        }
      }

      if (topCandidates.length > 0) {
        youtubeSearchCache.set(cacheKey, topCandidates[0].id);
        return topCandidates[0].id;
      }
    } catch {
      // try next query
    }
  }

  return '';
}

interface IptvChannelEntry {
  id: string;
  name: string;
  country: 'PK' | 'IN' | 'GLOBAL';
  group: string;
  logo: string;
  url: string;
}

const VERIFIED_LIVE_MIRRORS = {
  cricket: [
    'https://streams2.sofast.tv/ptnr-yupptv/title-cricketgold/v1/master/611d79b11b77e2f571934fd80ca1413453772ac7/b2048bb8-1686-4432-aa50-647245383e0c/manifest.m3u8',
    'https://cdn.rabta.stream/M-Sports/index.m3u8',
    'https://cdn.pishow.tv/ott/live/1161/master.m3u8'
  ],
  sports: [
    'https://streams2.sofast.tv/ptnr-yupptv/title-cricketgold/v1/master/611d79b11b77e2f571934fd80ca1413453772ac7/b2048bb8-1686-4432-aa50-647245383e0c/manifest.m3u8',
    'https://cdn.rabta.stream/M-Sports/index.m3u8',
    'https://samitaorigin.tangotv.in/KABADDI24X7/SAMITAORIGIN/index.m3u8',
    'https://skynewsau-live-premium.akamaized.net/hls/live/2105307/foxsportsnews/live_1080p.m3u8',
    'https://streams2.sofast.tv/vglive-sk-462904/playlist.m3u8'
  ],
  pk: [
    'https://falak.rst.ae/index.m3u8',
    'https://imob.dunyanews.tv/livehd/ngrp:dunyalivehd_2_all/playlist.m3u8',
    'https://livecdn.live247stream.com/discoverpakistan/web/playlist.m3u8',
    'https://livecdn.live247stream.com/joomusic/tv/playlist.m3u8',
    'http://124.109.47.101/hls/stream1.m3u8'
  ],
  in: [
    'https://amg00877-b4unew-amg00877c2-xiaomi-in-5489.playouts.now.amagi.tv/playlist.m3u8',
    'https://feeds.intoday.in/aajtak/api/aajtakhd/master.m3u8',
    'https://amg00877-b4unew-amg00877c4-xiaomi-in-5473.playouts.now.amagi.tv/playlist.m3u8',
    'https://d2l4ar6y3mrs4k.cloudfront.net/live-streaming/ananda-livetv/master.m3u8',
    'https://7xshreeshyam.akamaized.net/7XPunjabi/index.m3u8'
  ]
};

let cachedIptvDirectory: { syncedAt: number; entries: IptvChannelEntry[] } | null = null;
let inflightIptvSync: Promise<IptvChannelEntry[]> | null = null;

function parseM3uPlaylistText(
  text: string,
  country: 'PK' | 'IN' | 'GLOBAL',
  maxCount = 120
): IptvChannelEntry[] {
  const lines = text.split(/\r?\n/);
  const out: IptvChannelEntry[] = [];
  for (let i = 0; i < lines.length && out.length < maxCount; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXTINF:')) continue;
    const rawName = (line.split(',').pop() || '').trim();
    const name = rawName.replace(/\s*\([^)]*\)\s*$/g, '').trim() || rawName;
    const group = (line.match(/group-title="([^"]+)"/) || [])[1] || (country === 'PK' ? 'Pakistan' : country === 'IN' ? 'India' : 'Sports');
    const logo = (line.match(/tvg-logo="([^"]+)"/) || [])[1] || '';
    const streamUrl = (lines[i + 1] || '').trim();
    if (!name || !/^https?:\/\//i.test(streamUrl)) continue;
    registerIptvHost(streamUrl);
    const slug = `${country.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${out.length}`;
    out.push({ id: `iptv-${slug}`, name, country, group, logo, url: streamUrl });
  }
  return out;
}

async function getIptvOrgDirectory(): Promise<IptvChannelEntry[]> {
  if (cachedIptvDirectory && Date.now() - cachedIptvDirectory.syncedAt < 60 * 60 * 1000) {
    return cachedIptvDirectory.entries;
  }
  if (inflightIptvSync) return inflightIptvSync;

  inflightIptvSync = (async () => {
    const sources: Array<{ url: string; country: 'PK' | 'IN' | 'GLOBAL' }> = [
      { url: 'https://iptv-org.github.io/iptv/countries/pk.m3u', country: 'PK' },
      { url: 'https://iptv-org.github.io/iptv/countries/in.m3u', country: 'IN' },
      { url: 'https://iptv-org.github.io/iptv/categories/sports.m3u', country: 'GLOBAL' }
    ];
    const results = await Promise.allSettled(
      sources.map(async (src) => {
        const res = await fetchWithTimeout(src.url, { headers: { 'User-Agent': UPSTREAM_USER_AGENT } }, 4500);
        if (!res.ok) return [];
        const text = await res.text();
        return parseM3uPlaylistText(text, src.country, src.country === 'PK' ? 110 : 140);
      })
    );
    const merged: IptvChannelEntry[] = [];
    const seenUrls = new Set<string>();
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      for (const entry of r.value) {
        if (seenUrls.has(entry.url)) continue;
        seenUrls.add(entry.url);
        merged.push(entry);
      }
    }
    cachedIptvDirectory = { syncedAt: Date.now(), entries: merged };
    return merged;
  })().finally(() => {
    inflightIptvSync = null;
  });

  return inflightIptvSync;
}

async function resolveStreamForRequest(params: {
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
  season: number;
  episode: number;
  title: string;
  category: string;
  trailerKey: string;
  requireYoutube?: boolean;
  isLive?: boolean;
  comingSoon?: boolean;
  liveStreamUrls?: string[];
  server?: string;
}): Promise<ResolvedStreamPayload> {
  const { type, imdbId, tmdbId, season, episode, title, category, isLive, liveStreamUrls, server = 'vidqueen_auto' } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();

  if (isLive || category === 'livetv' || (liveStreamUrls && liveStreamUrls.length > 0)) {
    const liveCacheKey = `live:v1:${title.toLowerCase().trim()}:${(liveStreamUrls || []).join('|')}`;
    const cachedLive = streamResolveCache.get(liveCacheKey);
    if (cachedLive && Date.now() - cachedLive.timestamp < 2 * 60 * 1000 && cachedLive.proxiedStreams.length > 0) {
      return cachedLive;
    }

    const candidates: string[] = [];
    for (const u of liveStreamUrls || []) {
      if (u && /^https?:\/\//i.test(u) && !candidates.includes(u)) {
        registerIptvHost(u);
        candidates.push(u);
      }
    }

    const directory = await Promise.race([
      getIptvOrgDirectory().catch(() => [] as IptvChannelEntry[]),
      new Promise<IptvChannelEntry[]>((r) => setTimeout(() => r([]), 1500))
    ]);
    const cleanNeedle = title
      .toLowerCase()
      .replace(/\b(live|hd|1080p|720p|pakistan|india|tv)\b/g, '')
      .trim();
    if (cleanNeedle.length >= 3) {
      for (const entry of directory) {
        if (entry.name.toLowerCase().includes(cleanNeedle) && !candidates.includes(entry.url)) {
          registerIptvHost(entry.url);
          candidates.push(entry.url);
          if (candidates.length >= 6) break;
        }
      }
    }

    const lowerTitle = title.toLowerCase();
    const mirrorPool = /cricket|psl|ipl|sports|ptv sports|a sports|ten sports|dd sports/.test(lowerTitle)
      ? VERIFIED_LIVE_MIRRORS.cricket
      : category === 'sports'
      ? VERIFIED_LIVE_MIRRORS.sports
      : /hum|ary|geo|green|dunya|lahore|aurlife|fazal|abn urdu|joo|falak|pakistan/.test(lowerTitle)
      ? VERIFIED_LIVE_MIRRORS.pk
      : VERIFIED_LIVE_MIRRORS.in;
    for (const u of mirrorPool) {
      registerIptvHost(u);
      if (!candidates.includes(u)) candidates.push(u);
    }

    const checkLiveStream = async (rawUrl: string): Promise<string | null> => {
      try {
        registerIptvHost(rawUrl);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(rawUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': UPSTREAM_USER_AGENT }
        });
        if (!res.ok || !res.body) {
          clearTimeout(timer);
          return null;
        }
        const reader = res.body.getReader();
        const { value } = await reader.read();
        reader.cancel().catch(() => {});
        clearTimeout(timer);
        const head = value ? Buffer.from(value).toString('utf8').trimStart() : '';
        if (head.startsWith('#EXTM3U')) {
          return `/api/hls-proxy?url=${encodeURIComponent(rawUrl)}`;
        }
      } catch {
        // Ignore offline live channel mirror
      }
      return null;
    };

    const checked = await Promise.all(candidates.slice(0, 8).map(checkLiveStream));
    let proxiedStreams = checked.filter((u): u is string => Boolean(u));
    if (proxiedStreams.length === 0 && mirrorPool.length > 0) {
      proxiedStreams = mirrorPool.slice(0, 2).map((u) => `/api/hls-proxy?url=${encodeURIComponent(u)}`);
    }
    const livePayload: ResolvedStreamPayload = {
      streams: candidates,
      proxiedStreams,
      subtitles: [],
      youtubeId: '',
      title,
      timestamp: Date.now()
    };
    if (proxiedStreams.length > 0) {
      setStreamResolveCache(liveCacheKey, livePayload);
    }
    return livePayload;
  }

  const cacheKey = `v12:${type}:${streamKeyId}:${season}:${episode}:${title}`;
  const cached = streamResolveCache.get(cacheKey);
  if (
    cached &&
    Date.now() - cached.timestamp < 15 * 60 * 1000 &&
    cached.proxiedStreams.length > 0
  ) {
    return cached;
  }

  let inflight = inflightStreamResolves.get(cacheKey);
  if (!inflight) {
    inflight = (async (): Promise<ResolvedStreamPayload> => {
      let bestTmdbId = cleanTmdbId;
      let bestImdbId = cleanImdbId;
      let effectiveType: 'movie' | 'tv' = type;
      if (!bestTmdbId || !bestImdbId) {
        const canonical = await resolveCanonicalIds({
          title,
          type,
          imdbId: cleanImdbId,
          tmdbId: cleanTmdbId
        });
        bestTmdbId = canonical.tmdbId || cleanTmdbId;
        bestImdbId = canonical.imdbId || cleanImdbId;
        effectiveType = canonical.resolvedType || type;
      }

      const fallbackLangInfo = {
        originalLanguage:
          category === 'pakistani'
            ? { code: 'ur', name: 'Urdu', nativeName: 'اردو' }
            : category === 'bollywood' || category === 'indian_serial'
            ? { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' }
            : category === 'anime'
            ? { code: 'ja', name: 'Japanese', nativeName: '日本語' }
            : category === 'kdrama'
            ? { code: 'ko', name: 'Korean', nativeName: '한국어' }
            : { code: 'en', name: 'English', nativeName: 'English' },
        localizedTitles: {} as Record<string, string>,
        alternateTitles: [] as string[],
        releaseYear: undefined as string | undefined
      };
      const todayStr = new Date().toISOString().slice(0, 10);

      // Run TMDB release check, TMDB language lookup, episode air check, stream extraction, subtitles & CastleTV in PARALLEL
      const releaseCheckPromise =
        !params.comingSoon && bestTmdbId && /^\d{1,9}$/.test(bestTmdbId)
          ? Promise.race([
              fetchTmdbServerJson(`/${effectiveType}/${bestTmdbId}?language=en-US`)
                .then((relDetails) => {
                  const relDate = String(relDetails?.release_date || relDetails?.first_air_date || '').trim();
                  const status = String(relDetails?.status || '').toLowerCase();
                  if (
                    (/^\d{4}-\d{2}-\d{2}$/.test(relDate) && relDate > todayStr) ||
                    /planned|in production|post production|upcoming/.test(status)
                  ) {
                    return { isComingSoon: true, relDate };
                  }
                  return { isComingSoon: false, relDate };
                })
                .catch(() => ({ isComingSoon: false, relDate: '' })),
              new Promise<{ isComingSoon: boolean; relDate: string }>((r) =>
                setTimeout(() => r({ isComingSoon: false, relDate: '' }), 1200)
              )
            ])
          : Promise.resolve({ isComingSoon: Boolean(params.comingSoon), relDate: '' });

      const tmdbLangPromise = bestTmdbId
        ? Promise.race([
            getTmdbLanguageInfo(effectiveType, bestTmdbId).catch(() => fallbackLangInfo),
            new Promise<typeof fallbackLangInfo>((r) => setTimeout(() => r(fallbackLangInfo), 1100))
          ])
        : Promise.resolve(fallbackLangInfo);

      const airStatusPromise =
        bestTmdbId && effectiveType === 'tv'
          ? Promise.race([
              checkTmdbEpisodeAirStatus(effectiveType, bestTmdbId, season, episode).catch(() => ({
                isUnaired: false as boolean,
                airDate: undefined as string | undefined
              })),
              new Promise<{ isUnaired: boolean; airDate?: string }>((r) =>
                setTimeout(() => r({ isUnaired: false }), 1100)
              )
            ])
          : Promise.resolve({ isUnaired: false, airDate: undefined as string | undefined });

      const [releaseProbe, tmdbLangInfo, airStatus, extractResult, openSubTracks, fastCastleDubs] =
        await Promise.all([
          releaseCheckPromise,
          tmdbLangPromise,
          airStatusPromise,
          extractFullHlsStreamsWithFailover({
            type: effectiveType,
            imdbId: bestImdbId,
            tmdbId: bestTmdbId,
            season,
            episode,
            title,
            category,
            alternateTitles: fallbackLangInfo.alternateTitles,
            originalLanguageCode: fallbackLangInfo.originalLanguage.code,
            server,
            skipAirCheck: true
          }),
          bestImdbId
            ? Promise.race([
                fetchOpenSubtitlesTracks(effectiveType, bestImdbId, season, episode),
                new Promise<ResolvedSubtitleTrack[]>((r) => setTimeout(() => r([]), 1500))
              ])
            : Promise.resolve([]),
          Promise.race([
            extractCastleTvDubTracks({
              title,
              type: effectiveType,
              season,
              episode,
              originalLanguageCode: fallbackLangInfo.originalLanguage.code,
              category
            }).catch(() => [] as ResolvedDubTrack[]),
            new Promise<ResolvedDubTrack[]>((r) => setTimeout(() => r([]), 1200))
          ])
        ]);

      if (releaseProbe.isComingSoon && extractResult.streams.length === 0 && fastCastleDubs.length === 0) {
        const officialTrailerKey =
          (bestTmdbId ? await fetchOfficialTmdbYouTubeId(effectiveType, bestTmdbId) : '') ||
          (params.trailerKey && /^[\w-]{11}$/.test(params.trailerKey) ? params.trailerKey : '');
        const dateLabel = releaseProbe.relDate ? ` (${releaseProbe.relDate})` : '';
        return {
          streams: [],
          proxiedStreams: [],
          subtitles: [],
          dubTracks: [],
          originalLanguage: tmdbLangInfo.originalLanguage,
          youtubeId: officialTrailerKey,
          title,
          tmdbId: bestTmdbId,
          imdbId: bestImdbId,
          unavailableReason: `Coming Soon${dateLabel} — Watch the Official Trailer until premiere.`,
          timestamp: Date.now()
        };
      }

      if (airStatus.isUnaired && !extractResult.unavailableReason) {
        extractResult.unavailableReason = airStatus.airDate
          ? `Season ${season} Episode ${episode} has not aired yet (scheduled ${airStatus.airDate}).`
          : `Season ${season} Episode ${episode} has not aired yet.`;
      }

      const mergedSubtitles: ResolvedSubtitleTrack[] = [];
      const seenSubLangs = new Set<string>();
      for (const track of [...extractResult.tracks, ...openSubTracks]) {
        const key = track.label.toLowerCase();
        if (seenSubLangs.has(key)) continue;
        seenSubLangs.add(key);
        mergedSubtitles.push(track);
      }

      if (extractResult.unavailableReason) {
        let ytId = '';
        if (bestTmdbId) {
          ytId = await fetchOfficialTmdbYouTubeId(effectiveType, bestTmdbId);
        }
        if (!ytId && params.trailerKey && /^[\w-]{11}$/.test(params.trailerKey)) {
          ytId = params.trailerKey;
        }
        return {
          streams: [],
          proxiedStreams: [],
          subtitles: mergedSubtitles,
          dubTracks: [],
          originalLanguage: tmdbLangInfo.originalLanguage,
          youtubeId: ytId,
          title,
          backdrop: extractResult.backdrop,
          tmdbId: bestTmdbId,
          imdbId: bestImdbId,
          unavailableReason: extractResult.unavailableReason,
          timestamp: Date.now()
        };
      }

      interface VerifiedCandidateInternal extends VidQueenCandidate {
        rewritten?: string;
        rawM3u8?: string;
      }

      const verifyCandidateStream = async (
        rawUrl: string,
        explicitSource?: string
      ): Promise<VerifiedCandidateInternal | null> => {
        if (!rawUrl || isPreviewOrShortClipUrl(rawUrl)) return null;
        if (upstreamHostHealth.isCoolingDown(rawUrl)) return null;
        try {
          if (/\.mp4(\?|$)/i.test(rawUrl)) {
            const t0 = Date.now();
            const headRes = await fetchWithTimeout(
              rawUrl,
              { method: 'HEAD', redirect: 'follow', headers: getUpstreamStreamHeaders(rawUrl) },
              4200
            );
            const ttfbMs = Date.now() - t0;
            if (headRes.ok) {
              upstreamHostHealth.markSuccess(rawUrl);
              return {
                proxiedUrl: `/api/mp4-proxy?url=${encodeURIComponent(rawUrl)}`,
                rawUrl,
                maxHeight: inferHeightFromStreamUrl(rawUrl) || 1080,
                ttfbMs,
                durationSec: 3600,
                hasEndlist: true,
                sourceTag: inferSourceTagFromUrl(rawUrl, explicitSource)
              };
            }
            if (headRes.status === 405 || headRes.status === 403) {
              const t1 = Date.now();
              const rangeRes = await fetchWithTimeout(
                rawUrl,
                {
                  method: 'GET',
                  redirect: 'follow',
                  headers: { ...getUpstreamStreamHeaders(rawUrl), Range: 'bytes=0-1' }
                },
                3200
              );
              const rangeTtfb = Date.now() - t1;
              rangeRes.body?.cancel().catch(() => {});
              if (rangeRes.ok || rangeRes.status === 206) {
                return {
                  proxiedUrl: `/api/mp4-proxy?url=${encodeURIComponent(rawUrl)}`,
                  rawUrl,
                  maxHeight: inferHeightFromStreamUrl(rawUrl) || 1080,
                  ttfbMs: rangeTtfb,
                  durationSec: 3600,
                  hasEndlist: true,
                  sourceTag: inferSourceTagFromUrl(rawUrl, explicitSource)
                };
              }
            }
            return null;
          }

          const needsHostToken = !isVidSparkCdnUrl(rawUrl) && rawUrl.includes('__TOKEN__');
          const token = needsHostToken ? await getStreamHostToken(rawUrl) : '';
          const stamped = token ? applyTokenToStreamUrl(rawUrl, token) : rawUrl;
          if (isPreviewOrShortClipUrl(stamped)) return null;
          const proxiedUrl = `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;

          const t0 = Date.now();
          const res = await fetchWithTimeout(
            stamped,
            { headers: getUpstreamStreamHeaders(stamped) },
            4200
          );
          const ttfbMs = Date.now() - t0;
          if (res.ok) {
            const contentType = (res.headers.get('content-type') || '').toLowerCase();
            if (contentType.includes('video/mp4')) {
              res.body?.cancel().catch(() => {});
              return {
                proxiedUrl: `/api/mp4-proxy?url=${encodeURIComponent(stamped)}`,
                rawUrl: stamped,
                maxHeight: inferHeightFromStreamUrl(stamped) || 1080,
                ttfbMs,
                durationSec: 3600,
                hasEndlist: true,
                sourceTag: inferSourceTagFromUrl(stamped, explicitSource)
              };
            }
            const text = await res.text();
            if (text.trimStart().startsWith('#EXTM3U')) {
              const stats = sumM3u8DurationSeconds(text);
              let finalDurationSec = stats.durationSec;
              let finalHasEndlist = stats.hasEndlist;
              let rawChildForProbe = '';
              let rawChildUrlForProbe = '';

              if (!stats.isMaster) {
                if (!isVodDurationValid(effectiveType, category, stats.durationSec, stats.hasEndlist)) {
                  return null;
                }
              } else {
                const topVar = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
                if (topVar) {
                  try {
                    const topVarUrl = new URL(topVar, stamped).href;
                    if (isPreviewOrShortClipUrl(topVarUrl)) return null;
                    const vrChild = await fetchWithTimeout(
                      topVarUrl,
                      { headers: getUpstreamStreamHeaders(topVarUrl) },
                      1600
                    );
                    if (vrChild.ok) {
                      const childText = await vrChild.text();
                      if (childText.trimStart().startsWith('#EXTM3U')) {
                        const childStats = sumM3u8DurationSeconds(childText);
                        if (!childStats.isMaster) {
                          if (!isVodDurationValid(effectiveType, category, childStats.durationSec, childStats.hasEndlist)) {
                            return null;
                          }
                          finalDurationSec = childStats.durationSec;
                          finalHasEndlist = childStats.hasEndlist;
                          rawChildForProbe = childText;
                          rawChildUrlForProbe = topVarUrl;
                        }
                        cacheM3u8Playlist(topVarUrl, rewriteAndPrioritizeM3u8(childText, topVarUrl, 0, false));
                      }
                    }
                  } catch {
                    // keep verified master if optional variant peek timed out
                  }
                }
              }

              const probeM3u8Text = stats.isMaster ? rawChildForProbe : text;
              const probeBaseUrl = stats.isMaster ? rawChildUrlForProbe : stamped;
              if (
                probeM3u8Text &&
                probeBaseUrl &&
                /(?:tiktokcdn\.com|ngcloud\.app|planetaryodyssey\.xyz)/i.test(`${probeBaseUrl}\n${probeM3u8Text}`)
              ) {
                const segLines = probeM3u8Text
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter((l) => l && !l.startsWith('#'))
                  .slice(0, 3);
                const probeResults = await Promise.all(
                  segLines.map(async (segLine) => {
                    try {
                      const segUrl = new URL(segLine, probeBaseUrl).href;
                      const probeRes = await fetchWithTimeout(
                        segUrl,
                        { headers: { ...getUpstreamStreamHeaders(segUrl), Range: 'bytes=0-511' } },
                        2200
                      );
                      if (!probeRes.ok && probeRes.status !== 206) return true;
                      const rangeHeader = probeRes.headers.get('content-range') || '';
                      const totalMatch = rangeHeader.match(/\/(\d+)\s*$/);
                      const knownTotal = totalMatch ? Number(totalMatch[1]) : undefined;
                      const probeBuf = Buffer.from(await probeRes.arrayBuffer());
                      return isPoisonedDummySegment(probeBuf, probeRes.headers.get('content-type') || '', knownTotal);
                    } catch {
                      return true;
                    }
                  })
                );
                if (probeResults.some(Boolean)) {
                  return null;
                }
              }
              const rewritten = rewriteAndPrioritizeM3u8(text, stamped, 0, true);
              cacheM3u8Playlist(stamped, rewritten);
              upstreamHostHealth.markSuccess(stamped);
              const maxHeight = getM3u8MaxHeight(text, stamped);
              const levelMatches = text.match(/#EXT-X-STREAM-INF/g);
              const isMultiVariant = Boolean(levelMatches && levelMatches.length >= 2);
              return {
                proxiedUrl,
                rewritten,
                rawM3u8: text,
                rawUrl: stamped,
                maxHeight,
                ttfbMs,
                durationSec: finalDurationSec,
                hasEndlist: finalHasEndlist,
                isMultiVariant,
                sourceTag: inferSourceTagFromUrl(stamped, explicitSource)
              };
            }
          } else {
            upstreamHostHealth.markFailure(stamped);
          }
        } catch {
          upstreamHostHealth.markFailure(rawUrl);
        }
        return null;
      };

      const preVerifiedMap = extractResult.verifiedMeta || {};
      const verifyCandidates = extractResult.streams.slice(0, 10);
      const verifiedResults = await new Promise<Array<VerifiedCandidateInternal & { origIdx: number }>>(
        (resolve) => {
          if (verifyCandidates.length === 0) {
            resolve([]);
            return;
          }
          const slots: Array<(VerifiedCandidateInternal & { origIdx: number }) | null> = new Array(
            verifyCandidates.length
          ).fill(null);
          let settled = false;
          let remaining = verifyCandidates.length;
          let hasVerified = false;
          let graceTimer: ReturnType<typeof setTimeout> | null = null;
          const hardTimer = setTimeout(() => finish(), 4500);

          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(hardTimer);
            if (graceTimer) clearTimeout(graceTimer);
            resolve(
              slots.filter((r): r is VerifiedCandidateInternal & { origIdx: number } => Boolean(r))
            );
          };

          const onSettled = (idx: number, res: VerifiedCandidateInternal | null) => {
            if (res) {
              slots[idx] = { ...res, origIdx: idx };
              if (!hasVerified) {
                hasVerified = true;
                if (!graceTimer && remaining > 1) {
                  graceTimer = setTimeout(() => finish(), 500);
                }
              }
            }
            remaining -= 1;
            if (remaining <= 0) {
              finish();
            }
          };

          verifyCandidates.forEach((rawUrl, idx) => {
            const pre = preVerifiedMap[rawUrl];
            const task = pre
              ? (() => {
                  if (/^https?:\/\//i.test(pre.proxiedUrl)) {
                    const isMp4 = /\.mp4(\?|$)/i.test(pre.proxiedUrl);
                    return Promise.resolve({
                      ...pre,
                      proxiedUrl: `${isMp4 ? '/api/mp4-proxy' : '/api/hls-proxy'}?url=${encodeURIComponent(pre.proxiedUrl)}`
                    });
                  }
                  return Promise.resolve(pre);
                })()
              : verifyCandidateStream(rawUrl, extractResult.sourceTags?.[rawUrl]);
            void task.then((res) => onSettled(idx, res)).catch(() => onSettled(idx, null));
          });
        }
      );

      const verifiedCandidates: VidQueenCandidate[] = verifiedResults.map(
        ({ rewritten: _rw, rawM3u8: _rm, ...rest }) => rest
      );

      const extraVerifiedForAudio: Array<{
        proxiedUrl: string;
        rewritten?: string;
        rawM3u8?: string;
        rawUrl: string;
        maxHeight: number;
      }> = [...verifiedResults];

      const singleResHlsVariants = getDistinctHlsVariants(
        verifiedResults
          .filter((r) => Boolean(r.rawM3u8) && !r.rawM3u8!.includes('#EXT-X-STREAM-INF') && r.maxHeight > 0)
          .map((r) => ({
            height: r.maxHeight,
            width: Math.round((r.maxHeight * 16) / 9),
            bandwidth: r.maxHeight >= 2160 ? 14500000 : r.maxHeight >= 1080 ? 5200000 : r.maxHeight * 3500,
            url: r.rawUrl
          }))
      );
      if (singleResHlsVariants.length >= 2) {
        const hasNativeMultiMaster = verifiedResults.some((r) => {
          const levelMatches = r.rawM3u8?.match(/#EXT-X-STREAM-INF/g);
          return Boolean(levelMatches && levelMatches.length >= 2);
        });
        if (!hasNativeMultiMaster) {
          const adaptiveMaster = buildAdaptiveMasterProxyUrl(singleResHlsVariants, verifiedResults[0].rawUrl);
          if (!verifiedCandidates.some((c) => c.proxiedUrl === adaptiveMaster)) {
            verifiedCandidates.unshift({
              rawUrl: verifiedResults[0].rawUrl,
              proxiedUrl: adaptiveMaster,
              sourceTag: verifiedResults[0].sourceTag,
              maxHeight: Math.max(...singleResHlsVariants.map((v) => v.height)),
              ttfbMs: Math.min(...verifiedResults.map((v) => v.ttfbMs)),
              durationSec: verifiedResults[0].durationSec,
              hasEndlist: verifiedResults[0].hasEndlist,
              isMultiVariant: true
            });
          }
        }
      }

      const rescuedDubTracks: ResolvedDubTrack[] = [];

      // Attach verified CastleTV streams as reliable multi-audio / HD failover mirrors
      if (!extractResult.unavailableReason && fastCastleDubs.length > 0) {
        const origLang = tmdbLangInfo.originalLanguage.code;
        const matchingCastleStreams = [
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl) && (dt.isOriginal || dt.lang === origLang)),
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl) && dt.lang === 'en'),
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl))
        ].map((dt) => dt.streamUrl!);
        for (const cu of Array.from(new Set(matchingCastleStreams)).slice(0, 4)) {
          if (!verifiedCandidates.some((c) => c.proxiedUrl === cu)) {
            const inferredHeight = inferHeightFromStreamUrl(cu) || 720;
            verifiedCandidates.push({
              rawUrl: cu,
              proxiedUrl: cu,
              sourceTag: 'castletv',
              maxHeight: inferredHeight,
              ttfbMs: 320,
              durationSec: 3600,
              hasEndlist: true,
              isMultiVariant: cu.startsWith('/api/hls-master')
            });
          }
        }
      }

      // Multi-source rescue when Stage 1 mirrors return 403/timeout/empty (skipped if episode is unaired):
      if (verifiedCandidates.length === 0 && !extractResult.unavailableReason) {
        const rescueUrls: string[] = [];
        const [vjejResp, castleRescueTracks, dmRescue, archRescue, vidsrcRescue] = await Promise.all([
          bestTmdbId && /^\d{1,9}$/.test(bestTmdbId)
            ? Promise.race([
                fetchVidSparkSource(effectiveType, bestTmdbId, season, episode, 'vjej'),
                new Promise<null>((r) => setTimeout(() => r(null), 2600))
              ])
            : Promise.resolve(null),
          Promise.race([
            extractCastleTvDubTracks({
              title,
              type: effectiveType,
              season,
              episode,
              originalLanguageCode: tmdbLangInfo.originalLanguage.code,
              releaseYear: tmdbLangInfo.releaseYear,
              alternateTitles: tmdbLangInfo.alternateTitles,
              category
            }).catch(() => [] as ResolvedDubTrack[]),
            new Promise<ResolvedDubTrack[]>((r) => setTimeout(() => r([]), 2800))
          ]),
          Promise.race([
            extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }).catch(() => [] as string[]),
            new Promise<string[]>((r) => setTimeout(() => r([]), 3200))
          ]),
          Promise.race([
            extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles: tmdbLangInfo.alternateTitles }).catch(() => [] as string[]),
            new Promise<string[]>((r) => setTimeout(() => r([]), 2800))
          ]),
          Date.now() >= vidsrcOutageUntil && (bestTmdbId || bestImdbId)
            ? Promise.race([
                extractDecryptedVidSrcStreams(effectiveType, bestTmdbId || bestImdbId, season, episode).catch(() => ({
                  streams: [] as string[],
                  backdrop: undefined
                })),
                new Promise<{ streams: string[]; backdrop?: string }>((r) => setTimeout(() => r({ streams: [] }), 2600))
              ])
            : Promise.resolve({ streams: [] as string[], backdrop: undefined })
        ]);

        for (const src of vjejResp?.sources || []) {
          if (typeof src?.url === 'string' && /^https?:\/\//i.test(src.url) && !src.url.includes('/dash-mpd')) {
            const unwrapped = unwrapVidSparkProxyUrl(src.url);
            registerVidSparkHost(unwrapped);
            if (!extractResult.streams.includes(unwrapped) && !rescueUrls.includes(unwrapped)) {
              rescueUrls.push(unwrapped);
            }
            if (src.url !== unwrapped) {
              registerVidSparkHost(src.url);
              registerHostHeaderOverride(src.url, VIDSPARK_ORIGIN, `${VIDSPARK_ORIGIN}/`);
              if (!rescueUrls.includes(src.url)) rescueUrls.push(src.url);
            }
          }
        }
        for (const extraRaw of [...dmRescue, ...archRescue, ...vidsrcRescue.streams]) {
          if (!extractResult.streams.includes(extraRaw) && !rescueUrls.includes(extraRaw)) {
            rescueUrls.push(extraRaw);
          }
        }

        const rescueSlice = rescueUrls.slice(0, 8);
        const rescueVerifiedRaw: Array<VerifiedCandidateInternal | null> =
          rescueSlice.length > 0
            ? await new Promise<Array<VerifiedCandidateInternal | null>>((resolve) => {
                const slots: Array<VerifiedCandidateInternal | null> = new Array(rescueSlice.length).fill(null);
                let settled = false;
                let remaining = rescueSlice.length;
                let graceTimer: ReturnType<typeof setTimeout> | null = null;
                const finish = () => {
                  if (settled) return;
                  settled = true;
                  clearTimeout(hardTimer);
                  if (graceTimer) clearTimeout(graceTimer);
                  resolve(slots);
                };
                const hardTimer = setTimeout(finish, 3800);
                rescueSlice.forEach((u, idx) => {
                  void verifyCandidateStream(u)
                    .then((res) => {
                      slots[idx] = res;
                      remaining -= 1;
                      if (remaining <= 0) {
                        finish();
                        return;
                      }
                      if (res && !graceTimer) {
                        graceTimer = setTimeout(finish, 500);
                      }
                    })
                    .catch(() => {
                      remaining -= 1;
                      if (remaining <= 0) finish();
                    });
                });
              })
            : [];
        const rescueVerified = rescueVerifiedRaw
          .map((item, idx) => (item ? { ...item, origIdx: idx } : null))
          .filter((r): r is VerifiedCandidateInternal & { origIdx: number } => Boolean(r));
        for (const item of rescueVerified) {
          extraVerifiedForAudio.push(item);
          verifiedResults.push(item);
          const { rewritten: _rw, rawM3u8: _rm, ...cand } = item;
          verifiedCandidates.push(cand);
        }

        const rescueSingleVariants = getDistinctHlsVariants(
          rescueVerified
            .filter((r) => Boolean(r.rawM3u8) && !r.rawM3u8!.includes('#EXT-X-STREAM-INF') && r.maxHeight > 0)
            .map((r) => ({
              height: r.maxHeight,
              width: Math.round((r.maxHeight * 16) / 9),
              bandwidth: r.maxHeight >= 2160 ? 14500000 : r.maxHeight >= 1080 ? 5200000 : r.maxHeight * 3500,
              url: r.rawUrl
            }))
        );
        if (rescueSingleVariants.length >= 2) {
          const adaptiveRescue = buildAdaptiveMasterProxyUrl(rescueSingleVariants, rescueVerified[0].rawUrl);
          if (!verifiedCandidates.some((c) => c.proxiedUrl === adaptiveRescue)) {
            verifiedCandidates.unshift({
              rawUrl: rescueVerified[0].rawUrl,
              proxiedUrl: adaptiveRescue,
              sourceTag: rescueVerified[0].sourceTag,
              maxHeight: Math.max(...rescueSingleVariants.map((v) => v.height)),
              ttfbMs: Math.min(...rescueVerified.map((v) => v.ttfbMs)),
              durationSec: rescueVerified[0].durationSec,
              hasEndlist: rescueVerified[0].hasEndlist,
              isMultiVariant: true
            });
          }
        }

        if (castleRescueTracks.length > 0) {
          rescuedDubTracks.push(...castleRescueTracks);
          const orderedCastleUrls = [
            ...castleRescueTracks.filter((t) => t.isOriginal && t.streamUrl).map((t) => t.streamUrl!),
            ...castleRescueTracks.filter((t) => !t.isOriginal && t.lang === 'en' && t.streamUrl).map((t) => t.streamUrl!),
            ...castleRescueTracks.filter((t) => !t.isOriginal && t.lang === 'hi' && t.streamUrl).map((t) => t.streamUrl!),
            ...castleRescueTracks.map((t) => t.streamUrl).filter((u): u is string => Boolean(u))
          ];
          for (const cu of orderedCastleUrls) {
            if (!verifiedCandidates.some((c) => c.proxiedUrl === cu)) {
              const inferredHeight = inferHeightFromStreamUrl(cu) || 720;
              verifiedCandidates.push({
                rawUrl: cu,
                proxiedUrl: cu,
                sourceTag: 'castletv',
                maxHeight: inferredHeight,
                ttfbMs: 320,
                durationSec: 3600,
                hasEndlist: true,
                isMultiVariant: cu.startsWith('/api/hls-master')
              });
            }
          }
        }
      }

      const variantHeightsByUrl: Record<string, number[]> = {};
      for (const vr of verifiedResults) {
        const heights: number[] = [];
        if (vr.rawM3u8) {
          for (const line of vr.rawM3u8.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('#EXT-X-STREAM-INF')) continue;
            const resMatch = trimmed.match(/RESOLUTION=\s*\d+x(\d+)/i);
            const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
            let h = resMatch ? Number(resMatch[1]) : 0;
            if (!h && nameMatch) {
              if (/4k|2160/i.test(nameMatch[1])) h = 2160;
              else {
                const nh = Number(nameMatch[1].replace(/[^\d]/g, ''));
                if (nh === 380) h = 360;
                else if (nh >= 144 && nh <= 4320) h = nh;
              }
            }
            if (h > 0) heights.push(h);
          }
        }
        if (heights.length === 0 && vr.maxHeight > 0) {
          heights.push(vr.maxHeight);
        }
        variantHeightsByUrl[vr.proxiedUrl] = heights;
        variantHeightsByUrl[vr.rawUrl] = heights;
      }
      for (const cand of verifiedCandidates) {
        if (cand.proxiedUrl.startsWith('/api/hls-master')) {
          try {
            const parsedMaster = new URL(cand.proxiedUrl, 'http://local');
            const vParam = parsedMaster.searchParams.get('v');
            if (vParam) {
              const arr = JSON.parse(Buffer.from(vParam, 'base64url').toString('utf8'));
              if (Array.isArray(arr)) {
                variantHeightsByUrl[cand.proxiedUrl] = arr
                  .map((v: any) => Number(v?.height) || 0)
                  .filter((h: number) => h > 0);
              }
            }
          } catch {
            // ignore malformed hls-master payload
          }
        } else if (!variantHeightsByUrl[cand.proxiedUrl] && cand.maxHeight > 0) {
          variantHeightsByUrl[cand.proxiedUrl] = [cand.maxHeight];
        }
      }

      const rankedDefaultCandidates = rankVidQueenCandidates(verifiedCandidates, server);
      const qualitySources = buildQualitySourceOptions(verifiedCandidates, variantHeightsByUrl);
      const proxiedStreams = rankedDefaultCandidates.map((c) => c.proxiedUrl);
      const topVerified = verifiedResults.find((r) => r.proxiedUrl === proxiedStreams[0]) || verifiedResults[0];
      const primaryRewritten = topVerified?.rewritten;

      const initialDubTracks: ResolvedDubTrack[] = [];
      const seenDubIds = new Set<string>();
      extraVerifiedForAudio.forEach((vr, mirrorIdx) => {
        if (!vr.rawM3u8) return;
        const audioRenditions = parseHlsAudioRenditions(vr.rawM3u8, tmdbLangInfo.originalLanguage);
        for (const ar of audioRenditions) {
          const id = `hls-audio:${mirrorIdx}:${ar.index}:${ar.lang}`;
          if (seenDubIds.has(id)) continue;
          seenDubIds.add(id);
          initialDubTracks.push({
            id,
            lang: ar.lang,
            languageName: ar.languageName,
            nativeName: ar.nativeName,
            label: `${ar.languageName} · ${ar.label}`,
            sourceType: 'hls-audio',
            streamUrl: vr.proxiedUrl,
            audioTrackIndex: ar.index,
            mirrorIndex: mirrorIdx,
            isOriginal: ar.isOriginal,
            provider: 'Embedded HLS Audio'
          });
        }
      });

      for (const dt of [...(extractResult.dubTracks || []), ...rescuedDubTracks, ...fastCastleDubs]) {
        if (!seenDubIds.has(dt.id)) {
          seenDubIds.add(dt.id);
          initialDubTracks.push(dt);
        }
      }

      const genuineOrig = initialDubTracks.find((d) => d.lang === tmdbLangInfo.originalLanguage.code);
      if (genuineOrig) {
        genuineOrig.isOriginal = true;
        genuineOrig.label = `${tmdbLangInfo.originalLanguage.name} (Original Audio)`;
      }

      const extractInnerUrl = (u: string) => {
        try {
          return new URL(u, 'http://local').searchParams.get('url') || u;
        } catch {
          return u;
        }
      };
      const primaryInner = proxiedStreams[0] ? extractInnerUrl(proxiedStreams[0]) : '';
      const primaryAlreadyTagged = Boolean(
        proxiedStreams[0] &&
          initialDubTracks.some(
            (d) =>
              d.streamUrl === proxiedStreams[0] ||
              (d.streamUrl && primaryInner && extractInnerUrl(d.streamUrl) === primaryInner)
          )
      );

      if (proxiedStreams.length > 0 && !primaryAlreadyTagged) {
        if (tmdbLangInfo.originalLanguage.code === 'en') {
          initialDubTracks.unshift({
            id: 'orig:en:0',
            lang: 'en',
            languageName: 'English',
            nativeName: 'English',
            label: 'English (Original Audio)',
            sourceType: 'provider-stream',
            streamUrl: proxiedStreams[0],
            isOriginal: true,
            provider: 'Primary Stream'
          });
        } else {
          initialDubTracks.push({
            id: 'stream:en:primary',
            lang: 'en',
            languageName: 'English',
            nativeName: 'English',
            label: 'English Dub / Stream',
            sourceType: 'provider-stream',
            streamUrl: proxiedStreams[0],
            isOriginal: false,
            provider: 'Primary Stream'
          });
        }
      }

      const dubCacheKey = `dubs:v4:${effectiveType}:${bestTmdbId || title.toLowerCase().trim()}:${season}:${episode}:${title.toLowerCase().trim()}`;
      const cachedDubs = dubCatalogCache.get(dubCacheKey);
      if (cachedDubs && Date.now() - cachedDubs.timestamp < 30 * 60 * 1000) {
        for (const dt of cachedDubs.dubTracks) {
          if (!seenDubIds.has(dt.id)) {
            seenDubIds.add(dt.id);
            initialDubTracks.push(dt);
          }
        }
      }

      const primaryWarmTarget =
        primaryRewritten || verifiedResults.find((r) => Boolean(r.rewritten))?.rewritten;
      const backupWarmTarget = verifiedResults.find(
        (r) => Boolean(r.rewritten) && r.rewritten !== primaryWarmTarget
      )?.rewritten;
      if (primaryWarmTarget) {
        // Warm primary segments first so backup mirror never steals cold-start sockets
        void prewarmFirstVariantAndSegment(primaryWarmTarget, { isBackup: false })
          .catch(() => {})
          .finally(() => {
            if (backupWarmTarget) {
              void prewarmFirstVariantAndSegment(backupWarmTarget, { isBackup: true }).catch(() => {});
            }
          });
      } else if (backupWarmTarget) {
        void prewarmFirstVariantAndSegment(backupWarmTarget, { isBackup: true }).catch(() => {});
      }

      let resolvedYoutubeId = '';
      let effectiveUnavailableReason = extractResult.unavailableReason;

      if (proxiedStreams.length === 0) {
        if (bestTmdbId) {
          resolvedYoutubeId = await fetchOfficialTmdbYouTubeId(effectiveType, bestTmdbId);
        }
        if (!resolvedYoutubeId && params.trailerKey && /^[\w-]{11}$/.test(params.trailerKey)) {
          resolvedYoutubeId = params.trailerKey;
        }
        if (!effectiveUnavailableReason) {
          if (releaseProbe.isComingSoon) {
            const dateLabel = releaseProbe.relDate ? ` (${releaseProbe.relDate})` : '';
            effectiveUnavailableReason = `Coming Soon${dateLabel} — Watch the Official Trailer until premiere.`;
          } else {
            effectiveUnavailableReason = resolvedYoutubeId
              ? 'Theatrical / Studio Exclusive — Playing Official Studio HD Presentation.'
              : 'Theatrical Release — Streaming rights are currently exclusive to theaters.';
          }
        }
      }

      const payload: ResolvedStreamPayload = {
        streams: extractResult.streams,
        proxiedStreams,
        verifiedCandidates,
        qualitySources,
        subtitles: mergedSubtitles,
        dubTracks: initialDubTracks,
        originalLanguage: tmdbLangInfo.originalLanguage,
        youtubeId: resolvedYoutubeId,
        title,
        backdrop: extractResult.backdrop,
        tmdbId: bestTmdbId,
        imdbId: bestImdbId,
        unavailableReason: effectiveUnavailableReason,
        timestamp: Date.now()
      };

      if (
        proxiedStreams.length > 0 ||
        (resolvedYoutubeId && (releaseProbe.isComingSoon || airStatus.isUnaired))
      ) {
        setStreamResolveCache(cacheKey, payload);
      }

      return payload;
    })().finally(() => {
      inflightStreamResolves.delete(cacheKey);
    });
    inflightStreamResolves.set(cacheKey, inflight);
  }

  return inflight;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.disable('trust proxy');
  app.use(compression());

  const opaqueNodeId = process.env.NODE_ID && /^[a-zA-Z0-9-]{1,32}$/.test(process.env.NODE_ID)
    ? process.env.NODE_ID
    : 'node-alpha';
  const ipSalt = process.env.RATE_LIMIT_SALT || randomBytes(16).toString('hex');
  const rateBuckets = new Map<string, { windowStarted: number; count: number }>();
  const inflightReadRequests = new Map<string, Promise<{ status: number; body: unknown; headers: Record<string, string> }>>();

  app.use((req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Accept-Encoding');

    const playbackPaths = [
      '/api/hls-proxy',
      '/api/hls-master',
      '/api/mp4-proxy',
      '/api/resolve-stream',
      '/api/prewarm-stream',
      '/api/subtitle-proxy',
    ];
    if (
      req.path === '/health' ||
      !req.path.startsWith('/api/') ||
      req.path === '/api/img' ||
      playbackPaths.includes(req.path)
    ) {
      next();
      return;
    }

    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const hashedIp = createHash('sha256').update(`${ipSalt}:${rawIp}`).digest('hex');
    const now = Date.now();
    const bucket = rateBuckets.get(hashedIp);
    if (!bucket || now - bucket.windowStarted >= 60_000) {
      if (rateBuckets.size >= 10_000) {
        const oldest = rateBuckets.keys().next().value;
        if (oldest) rateBuckets.delete(oldest);
      }
      rateBuckets.set(hashedIp, { windowStarted: now, count: 1 });
    } else {
      bucket.count += 1;
      if (bucket.count > 240) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({ error: 'Too many requests' });
        return;
      }
    }
    next();
  });

  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ status: 'ok', node: opaqueNodeId, ts: Date.now() });
  };
  app.get('/health', healthHandler);
  app.head('/health', healthHandler);
  app.options('/health', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
  });

  const loadRemoteConfigSnapshot = () => {
    const publicPath = path.join(__dirname, 'public', 'remote-config.json');
    let snapshot: Record<string, unknown> = {};
    try {
      snapshot = JSON.parse(fs.readFileSync(publicPath, 'utf8')) as Record<string, unknown>;
    } catch {}
    const origin = process.env.PUBLIC_ORIGIN || '';
    const primaryApi = process.env.PRIMARY_API || origin;
    const primaryWeb = process.env.PRIMARY_WEB || origin;
    const backupApis = (process.env.BACKUP_APIS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const backupWebs = (process.env.BACKUP_WEBS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const configMirrors = (process.env.CONFIG_MIRRORS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    return {
      version: String(snapshot.version || '1'),
      primary_web: primaryWeb,
      backup_webs: backupWebs.length ? backupWebs : (snapshot.backup_webs as string[] || []),
      primary_api: primaryApi,
      backup_apis: backupApis.length ? backupApis : (snapshot.backup_apis as string[] || []),
      config_mirrors: configMirrors.length ? configMirrors : (snapshot.config_mirrors as string[] || ['/remote-config.json', '/api/remote-config']),
      timeout_ms: 3000,
      cache_ttl_seconds: Number(snapshot.cache_ttl_seconds) || 300,
      force_redirect_web: snapshot.force_redirect_web === true,
      maintenance_notice: typeof snapshot.maintenance_notice === 'string' ? snapshot.maintenance_notice : null,
    };
  };

  const coalesceInflight = <T>(key: string, producer: () => Promise<T>): Promise<T> => {
    const existing = inflightReadRequests.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = producer();
    inflightReadRequests.set(key, promise as Promise<{ status: number; body: unknown; headers: Record<string, string> }>);
    void promise.finally(() => inflightReadRequests.delete(key));
    return promise;
  };

  const serveRemoteConfig = async (req: express.Request, res: express.Response) => {
    const body = await coalesceInflight('remote-config', async () => ({
      status: 200,
      body: loadRemoteConfigSnapshot(),
      headers: {},
    }));
    const configBody = body.body as ReturnType<typeof loadRemoteConfigSnapshot>;
    const serialized = JSON.stringify(configBody);
    const etag = `"${createHash('sha256').update(serialized).digest('base64url').slice(0, 24)}"`;
    res.setHeader('Cache-Control', `public, max-age=${configBody.cache_ttl_seconds}, stale-while-revalidate=60`);
    res.setHeader('ETag', etag);
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.status(body.status).json(configBody);
  };

  app.get('/remote-config.json', serveRemoteConfig);
  app.get('/api/remote-config', serveRemoteConfig);
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  const sendCachedJson = (
    req: express.Request,
    res: express.Response,
    body: unknown,
    cacheControl: string,
  ): void => {
    const serialized = JSON.stringify(body);
    const etag = `"${createHash('sha256').update(serialized).digest('base64url').slice(0, 24)}"`;
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.status(200).json(body);
  };

  /**
   * Serve hls.min.js directly from same-origin /api/hls.min.js so playback NEVER breaks
   * when external CDNs (cdn.jsdelivr.net) are blocked or throttled by the user's ISP.
   */
  app.get('/api/hls.min.js', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    if (hlsMinJsBuffer) {
      res.send(hlsMinJsBuffer);
      return;
    }
    res.status(404).send('// hls.min.js not found');
  });

  app.get('/api/vast-proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isPublicHttpUrl(rawUrl)) {
      res.status(400).json({ error: 'Valid VAST URL required.' });
      return;
    }

    try {
      const clientUa = String(req.headers['user-agent'] || '');
      const safeUa =
        clientUa && !/HeadlessChrome|Playwright|curl|wget/i.test(clientUa)
          ? clientUa
          : UPSTREAM_USER_AGENT;
      const upstreamRes = await fetchWithTimeout(
        rawUrl,
        {
          headers: {
            'User-Agent': safeUa,
            Accept: 'application/xml, text/xml, */*;q=0.8',
            Referer: 'https://stardusty.net/',
            Origin: 'https://stardusty.net'
          }
        },
        7500
      );

      if (!upstreamRes.ok) {
        res.status(502).end();
        return;
      }

      const xmlText = await upstreamRes.text();
      if (!/<VAST\b/i.test(xmlText)) {
        res.status(204).end();
        return;
      }

      res.setHeader('Content-Type', 'text/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache');
      res.send(xmlText);
    } catch {
      res.status(504).end();
    }
  });

  app.get('/api/trailer', async (req, res) => {
    const rawType = req.query.type === 'tv' ? 'tv' : req.query.type === 'movie' ? 'movie' : null;
    const rawId = Number(req.query.id);
    const title = String(req.query.title || '').trim();
    const imdbId = String(req.query.imdbId || '').trim();
    if (!rawType && !title) {
      res.status(400).json({ error: 'A valid title type and TMDB ID or title are required.' });
      return;
    }

    let type: 'movie' | 'tv' = rawType || 'movie';
    let id = Number.isSafeInteger(rawId) && rawId > 0 && rawId < 90000000 ? rawId : 0;

    if (!id && (title || imdbId)) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId,
        tmdbId: ''
      }).catch(() => ({ tmdbId: '', imdbId, resolvedType: type }));
      const resolvedNum = Number(canonical.tmdbId);
      if (Number.isSafeInteger(resolvedNum) && resolvedNum > 0 && resolvedNum < 90000000) {
        id = resolvedNum;
        type = canonical.resolvedType || type;
      }
    }

    if (!id) {
      res.status(404).json({ error: 'No official trailer is available for this title.' });
      return;
    }

    const cacheKey = `${type}:${id}`;
    const cached = trailerLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      sendCachedJson(req, res, { key: cached.key }, 'public, max-age=86400, stale-while-revalidate=21600');
      return;
    }

    const key = await fetchOfficialTmdbYouTubeId(type, String(id));
    if (!key) {
      res.status(404).json({ error: 'No official trailer is available for this title.' });
      return;
    }

    trailerLookupCache.set(cacheKey, {
      key,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
    sendCachedJson(req, res, { key }, 'public, max-age=86400, stale-while-revalidate=21600');
  });

  app.get('/api/media-details', async (req, res) => {
    const rawType = req.query.type === 'tv' ? 'tv' : 'movie';
    const rawId = Number(req.query.id);
    const title = String(req.query.title || '').trim();
    const imdbId = String(req.query.imdbId || '').trim();

    let type: 'movie' | 'tv' = rawType;
    let tmdbId = Number.isSafeInteger(rawId) && rawId > 0 && rawId < 90000000 ? rawId : 0;
    if (!tmdbId && (title || imdbId)) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId,
        tmdbId: ''
      }).catch(() => ({ tmdbId: '', imdbId, resolvedType: type }));
      const num = Number(canonical.tmdbId);
      if (Number.isSafeInteger(num) && num > 0 && num < 90000000) {
        tmdbId = num;
        type = canonical.resolvedType || type;
      }
    }

    if (!tmdbId) {
      res.status(404).json({ error: 'Title details unavailable.' });
      return;
    }

    const data = await fetchTmdbServerJson(
      `/${type}/${tmdbId}?language=en-US&append_to_response=credits,videos,external_ids`
    );
    if (!data) {
      res.status(503).json({ error: 'Metadata temporarily unavailable.' });
      return;
    }

    const overview = typeof data.overview === 'string' && data.overview.trim().length > 0 ? data.overview.trim() : '';
    const runtimeMinutes = Number(data.runtime || (Array.isArray(data.episode_run_time) ? data.episode_run_time[0] : 0)) || 0;
    const runtime =
      type === 'movie'
        ? runtimeMinutes >= 60
          ? `${Math.floor(runtimeMinutes / 60)}h ${runtimeMinutes % 60}m`
          : runtimeMinutes > 0
          ? `${runtimeMinutes}m`
          : undefined
        : data.number_of_seasons
        ? `${data.number_of_seasons} ${data.number_of_seasons === 1 ? 'Season' : 'Seasons'}`
        : undefined;
    const cast = Array.isArray(data.credits?.cast)
      ? data.credits.cast.slice(0, 6).map((c: any) => String(c?.name || '')).filter(Boolean)
      : undefined;
    const crewDirEntry = Array.isArray(data.credits?.crew)
      ? data.credits.crew.find((c: any) => c?.job === 'Director')
      : undefined;
    const creatorEntry = Array.isArray(data.created_by) ? data.created_by[0] : undefined;
    const seenCreditNames = new Set<string>();
    const creditProfiles: Array<{ name: string; role: string; profile_path: string | null }> = [];
    const leadEntry = crewDirEntry || creatorEntry;
    if (leadEntry?.name) {
      const leadName = String(leadEntry.name).trim();
      seenCreditNames.add(leadName.toLowerCase());
      creditProfiles.push({
        name: leadName,
        role: crewDirEntry ? 'Director' : 'Creator',
        profile_path: typeof leadEntry.profile_path === 'string' ? leadEntry.profile_path : null
      });
    }
    if (Array.isArray(data.credits?.cast)) {
      for (const c of data.credits.cast.slice(0, 12)) {
        const name = String(c?.name || '').trim();
        if (!name || seenCreditNames.has(name.toLowerCase())) continue;
        seenCreditNames.add(name.toLowerCase());
        creditProfiles.push({
          name,
          role: String(c?.character || '').trim() || 'Cast',
          profile_path: typeof c?.profile_path === 'string' ? c.profile_path : null
        });
      }
    }
    const ytVideos = Array.isArray(data.videos?.results)
      ? data.videos.results.filter((v: any) => v?.site === 'YouTube' && /^[\w-]{11}$/.test(String(v?.key || '')))
      : [];
    const trailerKey =
      ytVideos.find((v: any) => v.type === 'Trailer' && v.official)?.key ||
      ytVideos.find((v: any) => v.type === 'Trailer')?.key ||
      ytVideos.find((v: any) => v.type === 'Teaser')?.key ||
      undefined;

    sendCachedJson(
      req,
      res,
      {
        tmdbId,
        imdbId: data.external_ids?.imdb_id || data.imdb_id || imdbId || '',
        overview,
        runtime,
        releaseDate: data.release_date || data.first_air_date || '',
        status: data.status || '',
        cast,
        creditProfiles,
        director: crewDirEntry?.name || creatorEntry?.name || undefined,
        trailerKey
      },
      'public, max-age=21600, stale-while-revalidate=86400'
    );
  });

  app.get('/api/title-logo', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : req.query.type === 'movie' ? 'movie' : null;
    const id = Number(req.query.id);
    if (!type || !Number.isSafeInteger(id) || id <= 0 || id >= 90000000) {
      res.status(400).json({ error: 'A valid title type and TMDB ID are required.' });
      return;
    }

    const cacheKey = `${type}:${id}`;
    const cached = titleLogoCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      sendCachedJson(req, res, { logo_path: cached.path }, 'public, max-age=86400, stale-while-revalidate=21600');
      return;
    }

    const response = await fetchTmdbServerJson(`/${type}/${id}/images?include_image_language=en,null`);
    if (!response) {
      res.status(503).json({ error: 'Title artwork is temporarily unavailable.' });
      return;
    }

    const logos = Array.isArray(response.logos)
      ? response.logos.filter(
          (logo: any) =>
            typeof logo?.file_path === 'string' &&
            /^\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(logo.file_path) &&
            (logo.iso_639_1 === 'en' || logo.iso_639_1 === null)
        )
      : [];
    logos.sort((left: any, right: any) => {
      const languageRank = (language: unknown) => (language === 'en' ? 0 : 1);
      return (
        languageRank(left.iso_639_1) - languageRank(right.iso_639_1) ||
        (Number(right.vote_average) || 0) - (Number(left.vote_average) || 0) ||
        (Number(right.width) || 0) - (Number(left.width) || 0)
      );
    });

    const logoPath = logos[0]?.file_path ?? null;
    titleLogoCache.set(cacheKey, {
      path: logoPath,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000
    });
    sendCachedJson(req, res, { logo_path: logoPath }, 'public, max-age=86400, stale-while-revalidate=21600');
  });

  app.get('/api/catalog/updates', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=21600');

    if (
      catalogUpdatesSnapshot &&
      Date.now() - catalogUpdatesSnapshot.syncedAt < CATALOG_SYNC_INTERVAL_MS
    ) {
      sendCachedJson(req, res, catalogUpdatesSnapshot, 'public, max-age=300, stale-while-revalidate=21600');
      return;
    }

    if (catalogUpdatesSnapshot) {
      res.setHeader('X-Catalog-Cache', 'stale');
      sendCachedJson(req, res, catalogUpdatesSnapshot, 'public, max-age=300, stale-while-revalidate=21600');
      void refreshCatalogUpdates().catch((error: unknown) => {
        console.warn('[catalog-sync] Refresh failed; keeping the last snapshot.', error);
      });
      return;
    }

    try {
      sendCachedJson(req, res, await refreshCatalogUpdates(), 'public, max-age=300, stale-while-revalidate=21600');
    } catch (error) {
      console.warn('[catalog-sync] Initial refresh fallback engaged.', error);
      sendCachedJson(req, res, catalogUpdatesSnapshot || getFallbackCatalogUpdates(), 'public, max-age=300, stale-while-revalidate=21600');
    }
  });

  /**
   * Same-origin HD Image Proxy (/api/img?url=...)
   * - Bypasses ISP blocks or rate-limiting on image.tmdb.org in South Asia / globally
   * - Caches up to 250 images in memory with 7-day immutable HTTP caching
   * - Automatically retries via wsrv.nl CDN mirror and returns 404 if the image is unavailable
   */
  const MAX_CONCURRENT_IMG_FETCHES = 16;
  const metahubTmdbLookupCache = new Map<
    string,
    { backdropPath: string; posterPath: string; timestamp: number }
  >();
  const metahubTmdbInflight = new Map<
    string,
    Promise<{ backdropPath: string; posterPath: string } | null>
  >();
  let activeImgFetches = 0;
  const imgFetchWaiters: Array<() => void> = [];
  const acquireImgSlot = async () => {
    if (activeImgFetches < MAX_CONCURRENT_IMG_FETCHES) {
      activeImgFetches++;
      return;
    }
    await new Promise<void>((resolve) => imgFetchWaiters.push(resolve));
    activeImgFetches++;
  };
  const releaseImgSlot = () => {
    activeImgFetches = Math.max(0, activeImgFetches - 1);
    const next = imgFetchWaiters.shift();
    if (next) next();
  };

  app.get('/api/img', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isPublicHttpUrl(rawUrl)) {
      res.status(400).end();
      return;
    }
    const targetUrl = rawUrl;

    res.setHeader('Access-Control-Allow-Origin', '*');

    const cached = imageBufferCache.get(targetUrl);
    if (cached && Date.now() - cached.timestamp < 6 * 60 * 60 * 1000) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.send(cached.buffer);
      return;
    }

    const missedAt = imageMissCache.get(targetUrl);
    if (missedAt && Date.now() - missedAt < 30 * 60 * 1000) {
      res.status(404).end();
      return;
    }

    const fetchImageCandidate = async (
      candidateUrl: string,
      timeoutMs = 2600
    ): Promise<{ buf: Buffer; ct: string; notFound?: boolean } | null> => {
      await acquireImgSlot();
      try {
        const r = await fetchWithTimeout(
          candidateUrl,
          {
            headers: {
              'User-Agent': UPSTREAM_USER_AGENT,
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
            }
          },
          timeoutMs
        );
        if (r.status === 404 || r.status === 410) return { buf: Buffer.alloc(0), ct: '', notFound: true };
        if (!r.ok) return null;
        const ct = r.headers.get('content-type') || 'image/jpeg';
        if (!ct.startsWith('image/')) return null;
        const arr = await r.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.byteLength < 200) return null;
        return { buf, ct };
      } catch {
        return null;
      } finally {
        releaseImgSlot();
      }
    };

    const isMetahubUrl = /images\.metahub\.space/i.test(targetUrl);
    const effectiveTargetUrl = isMetahubUrl
      ? targetUrl.replace(
          /(https?:\/\/images\.metahub\.space\/[^/]+\/)(?:small|medium)\//i,
          '$1large/'
        )
      : /(?:i\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(targetUrl)
      ? targetUrl.replace(
          /\/(?:hqdefault|mqdefault|sddefault|default)\.(jpg|webp)(\?.*)?$/i,
          '/maxresdefault.$1$2'
        )
      : targetUrl;

    let pending = inflightImageRequests.get(targetUrl);
    if (!pending) {
      pending = (async () => {
        let primaryNotFound = false;
        let resCandidate: { buf: Buffer; ct: string } | null = null;

        if (!isMetahubUrl) {
          // Hedge race direct origin vs wsrv CDN after 1350ms so healthy TMDB responses resolve on one connection
          const primaryPromise = fetchImageCandidate(effectiveTargetUrl, 4500).then((attempt) => {
            if (attempt?.notFound) primaryNotFound = true;
            if (attempt && !attempt.notFound) return attempt;
            throw new Error('Primary miss');
          });
          const hedgeMirrorPromise = new Promise<{ buf: Buffer; ct: string }>((resolve, reject) => {
            const t = setTimeout(async () => {
              if (primaryNotFound) {
                reject(new Error('Primary 404'));
                return;
              }
              const attempt = await fetchImageCandidate(
                `https://wsrv.nl/?url=${encodeURIComponent(effectiveTargetUrl)}`,
                3200
              );
              if (attempt && !attempt.notFound) resolve(attempt);
              else reject(new Error('Hedge miss'));
            }, 1350);
            primaryPromise.then(() => clearTimeout(t)).catch(() => {});
          });
          try {
            resCandidate = await Promise.any([primaryPromise, hedgeMirrorPromise]);
          } catch {
            resCandidate = null;
          }
        } else {
          const primaryAttempt = await fetchImageCandidate(effectiveTargetUrl, 3400);
          if (primaryAttempt?.notFound) primaryNotFound = true;
          else if (primaryAttempt) resCandidate = primaryAttempt;
        }

        if (!resCandidate && /(?:i\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(effectiveTargetUrl)) {
          for (const ytSize of ['sddefault', 'hqdefault']) {
            const ytFallback = effectiveTargetUrl.replace(/\/maxresdefault\.(jpg|webp)/i, `/${ytSize}.$1`);
            if (ytFallback !== effectiveTargetUrl) {
              const attempt = await fetchImageCandidate(ytFallback, 3000);
              if (attempt && !attempt.notFound) {
                resCandidate = attempt;
                break;
              }
            }
          }
        }

        if (!resCandidate && isMetahubUrl) {
          const imdbMatch = targetUrl.match(/\/(poster|background)\/[^/]+\/(tt\d{6,10})\//i);
          if (imdbMatch) {
            const artKind = imdbMatch[1].toLowerCase();
            const imdbCode = imdbMatch[2];
            let tmdbMeta = metahubTmdbLookupCache.get(imdbCode);
            if (!tmdbMeta || Date.now() - tmdbMeta.timestamp > 30 * 60 * 1000) {
              let lookupPromise = metahubTmdbInflight.get(imdbCode);
              if (!lookupPromise) {
                lookupPromise = Promise.race([
                  fetchTmdbServerJson(`/find/${encodeURIComponent(imdbCode)}?external_source=imdb_id`).then(
                    (findData) => {
                      const hit = findData?.movie_results?.[0] || findData?.tv_results?.[0];
                      return {
                        backdropPath: typeof hit?.backdrop_path === 'string' ? hit.backdrop_path : '',
                        posterPath: typeof hit?.poster_path === 'string' ? hit.poster_path : ''
                      };
                    }
                  ),
                  new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000))
                ])
                  .catch(() => null)
                  .finally(() => {
                    metahubTmdbInflight.delete(imdbCode);
                  });
                metahubTmdbInflight.set(imdbCode, lookupPromise);
              }
              const resolved = await lookupPromise;
              if (resolved) {
                if (metahubTmdbLookupCache.size > 1500) metahubTmdbLookupCache.clear();
                tmdbMeta = { ...resolved, timestamp: Date.now() };
                metahubTmdbLookupCache.set(imdbCode, tmdbMeta);
              }
            }
            if (tmdbMeta) {
              const tmdbArtUrl =
                artKind === 'background' && tmdbMeta.backdropPath
                  ? `https://image.tmdb.org/t/p/original${tmdbMeta.backdropPath}`
                  : tmdbMeta.posterPath
                  ? `https://image.tmdb.org/t/p/original${tmdbMeta.posterPath}`
                  : tmdbMeta.backdropPath
                  ? `https://image.tmdb.org/t/p/original${tmdbMeta.backdropPath}`
                  : '';
              if (tmdbArtUrl) {
                const attempt = await fetchImageCandidate(tmdbArtUrl, 2800);
                if (attempt && !attempt.notFound) resCandidate = attempt;
              }
            }
          }
          if (resCandidate) {
            cacheImageBuffer(targetUrl, resCandidate.buf, resCandidate.ct);
            return resCandidate;
          }
          if (primaryNotFound) {
            if (imageMissCache.size > 2000) imageMissCache.clear();
            imageMissCache.set(targetUrl, Date.now());
          }
          return null;
        }

        if (!resCandidate && !primaryNotFound) {
          const mirrorAttempt = await fetchImageCandidate(
            `https://images.weserv.nl/?url=${encodeURIComponent(effectiveTargetUrl)}`,
            3000
          );
          if (mirrorAttempt && !mirrorAttempt.notFound) {
            resCandidate = mirrorAttempt;
          }
        }
        if (!resCandidate && /image\.tmdb\.org\/t\/p\/(original|w1280|w780)\//i.test(effectiveTargetUrl)) {
          const stepDowns = effectiveTargetUrl.includes('/t/p/original/')
            ? ['w1280', 'w780', 'w500']
            : effectiveTargetUrl.includes('/t/p/w1280/')
            ? ['w780', 'w500']
            : ['w500'];
          for (const nextSize of stepDowns) {
            const downgraded = effectiveTargetUrl.replace(/\/t\/p\/(?:original|w1280|w780)\//i, `/t/p/${nextSize}/`);
            const attempt = await fetchImageCandidate(downgraded, 2800);
            if (attempt && !attempt.notFound) {
              resCandidate = attempt;
              break;
            }
          }
        }
        if (resCandidate) {
          cacheImageBuffer(targetUrl, resCandidate.buf, resCandidate.ct);
          return resCandidate;
        }
        // Only cache negative hits on genuine upstream 404/410 responses so transient load timeouts never poison images
        if (primaryNotFound) {
          if (imageMissCache.size > 2000) imageMissCache.clear();
          imageMissCache.set(targetUrl, Date.now());
        }
        return null;
      })().finally(() => {
        inflightImageRequests.delete(targetUrl);
      });
      inflightImageRequests.set(targetUrl, pending);
    }

    const result = await pending;
    if (result) {
      res.setHeader('Content-Type', result.ct);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.send(result.buf);
      return;
    }

    res.status(404).end();
  });

  /**
   * Adaptive Multi-Variant HLS Master Playlist builder (/api/hls-master?v=...)
   */
  app.get('/api/hls-master', (req, res) => {
    const encoded = String(req.query.v || '').trim();
    const apidRaw = Number(req.query.apid);
    const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
    const strictHd = req.query.strictHd === '1';
    const apidSuffix = apid > 0 ? `&apid=${apid}` : '';
    const strictHdSuffix = strictHd ? '&strictHd=1' : '';
    if (!encoded) {
      res.status(400).send('Missing variants payload');
      return;
    }
    try {
      const jsonStr = Buffer.from(encoded, 'base64url').toString('utf8');
      const parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        res.status(400).send('Invalid variants');
        return;
      }
      const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
      const validRaw = [...parsed]
        .filter((v) => v && typeof v.url === 'string' && isPublicHttpUrl(v.url) && Number(v.height) > 0)
        .map((v) => ({
          url: String(v.url),
          height: Math.round(Number(v.height)),
          width: Math.round(Number(v.width) || Math.round((Number(v.height) * 16) / 9)),
          bandwidth: Math.round(Number(v.bandwidth) || Number(v.height) * 3500)
        }));
      const sorted = strictHd
        ? filterAndSortMasterVariants(validRaw, 1080)
        : [...validRaw].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
      if (sorted.length === 0) {
        res.status(400).send('No valid stream variants');
        return;
      }
      for (const v of sorted) {
        const label = v.height >= 2160 ? '4K' : `${v.height}p`;
        registerIptvHost(v.url);
        lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${v.width}x${v.height},NAME="${label}"`);
        lines.push(`/api/hls-proxy?url=${encodeURIComponent(v.url)}${apidSuffix}${strictHdSuffix}`);
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(lines.join('\n') + '\n');
    } catch {
      res.status(400).send('Malformed master playlist payload');
    }
  });

  const setMobileProxyCorsHeaders = (res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  };

  app.options(['/api/hls-proxy', '/api/mp4-proxy', '/api/hls-master'], (_req, res) => {
    setMobileProxyCorsHeaders(res);
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  const fetchUpstreamHlsBuffered = async (
    targetUrl: string,
    apid: number,
    strictHd: boolean,
    cacheKey: string
  ): Promise<HlsResolvedPayload | { kind: 'error'; status: number; message: string }> => {
    const reqHeaders = getUpstreamStreamHeaders(targetUrl);
    const isVidSparkUrl = isVidSparkCdnUrl(targetUrl);
    const looksLikeM3u8ByUrl =
      targetUrl.includes('.m3u8') || /\/proxy(?:\/|\?|$)/i.test(targetUrl);
    const timeoutMs = resolveHlsUpstreamTimeoutMs(looksLikeM3u8ByUrl);

    let currentTargetUrl = targetUrl;
    let upstream = await fetchWithTimeout(
      currentTargetUrl,
      { headers: reqHeaders },
      timeoutMs
    );

    if ((upstream.status === 401 || upstream.status === 403) && !isVidSparkUrl) {
      const freshToken = await getStreamHostToken(currentTargetUrl, true);
      if (freshToken) {
        currentTargetUrl = applyTokenToStreamUrl(currentTargetUrl, freshToken);
        upstream = await fetchWithTimeout(
          currentTargetUrl,
          { headers: getUpstreamStreamHeaders(currentTargetUrl) },
          timeoutMs
        );
      } else if (reqHeaders.Origin || reqHeaders.Referer) {
        registerIptvHost(currentTargetUrl);
        upstream = await fetchWithTimeout(
          currentTargetUrl,
          { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
          timeoutMs
        );
      }
    }

    if (!upstream.ok && upstream.status !== 206) {
      upstreamHostHealth.markFailure(currentTargetUrl);
      return { kind: 'error', status: upstream.status, message: `Upstream error ${upstream.status}` };
    }

    upstreamHostHealth.markSuccess(currentTargetUrl);
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    const rawBuf = Buffer.from(await upstream.arrayBuffer());
    const headText = rawBuf.subarray(0, 64).toString('utf8').trimStart();
    if (headText.startsWith('#EXTM3U')) {
      const rawStr = rawBuf.toString('utf8');
      const rewritten = rewriteAndPrioritizeM3u8(rawStr, currentTargetUrl, apid, strictHd);
      const ttlMs = resolveM3u8CacheTtlMs(rawStr);
      const isLive = ttlMs <= 5000;
      cacheM3u8Playlist(cacheKey, rewritten, ttlMs);
      return { kind: 'm3u8', content: rewritten, ttlMs, isLive };
    }

    let cleanSegment = unwrapTsSegmentIfNeeded(rawBuf);
    if (apid > 0) {
      let folderPids: number[] | undefined;
      try {
        folderPids = knownAudioPidsByOriginPath.get(new URL('.', currentTargetUrl).href);
      } catch {
        folderPids = undefined;
      }
      cleanSegment = filterTsAudioPid(cleanSegment, apid, folderPids);
    }
    if (cleanSegment.byteLength === 0) {
      return { kind: 'error', status: 502, message: 'Empty upstream segment' };
    }
    if (isPoisonedDummySegment(cleanSegment, contentType)) {
      upstreamHostHealth.markFailure(currentTargetUrl);
      return { kind: 'error', status: 502, message: 'Invalid decoy media segment' };
    }
    const detectedMime = detectHlsSegmentMimeType(cleanSegment, currentTargetUrl, contentType);
    cacheSegmentBuffer(cacheKey, cleanSegment, detectedMime);
    return { kind: 'segment', buffer: cleanSegment, contentType: detectedMime };
  };

  const scheduleSegmentReadAhead = (servedCacheKey: string) => {
    const nextLinks = segmentReadAheadIndex.get(servedCacheKey);
    if (!nextLinks || nextLinks.length === 0) return;
    for (const next of nextLinks) {
      if (activePrefetchCount >= MAX_CONCURRENT_PREFETCH) break;
      if (segmentBufferCache.has(next.cacheKey) || inflightHlsRequests.has(next.cacheKey)) continue;
      if (!isPublicHttpUrl(next.targetUrl) || upstreamHostHealth.isCoolingDown(next.targetUrl)) continue;
      activePrefetchCount += 1;
      const prefetchPromise = fetchUpstreamHlsBuffered(
        next.targetUrl,
        next.apid,
        next.strictHd,
        next.cacheKey
      )
        .catch(() => ({ kind: 'error' as const, status: 502, message: 'Prefetch miss' }))
        .finally(() => {
          activePrefetchCount = Math.max(0, activePrefetchCount - 1);
          inflightHlsRequests.delete(next.cacheKey);
        });
      inflightHlsRequests.set(next.cacheKey, prefetchPromise);
    }
  };

  app.get('/api/hls-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '');
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send('Invalid URL');
      return;
    }
    const apidRaw = Number(req.query.apid);
    const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
    const strictHd = req.query.strictHd === '1';
    const cacheKey = `${targetUrl}${apid > 0 ? `|apid=${apid}` : ''}${strictHd ? '|strictHd=1' : ''}`;

    setMobileProxyCorsHeaders(res);

    const cachedM3u8 = m3u8PlaylistCache.get(cacheKey);
    if (cachedM3u8 && Date.now() - cachedM3u8.timestamp < cachedM3u8.ttlMs) {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader(
        'Cache-Control',
        cachedM3u8.ttlMs <= 5000 ? 'no-cache, no-store, must-revalidate' : 'public, max-age=60'
      );
      res.send(cachedM3u8.content);
      return;
    }

    if (!req.headers.range) {
      const cachedSeg = getSegmentFromCacheLru(cacheKey);
      if (cachedSeg) {
        res.setHeader('Content-Type', cachedSeg.contentType || 'video/mp2t');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', String(cachedSeg.buffer.byteLength));
        res.setHeader('Cache-Control', 'public, max-age=7200, immutable');
        res.send(cachedSeg.buffer);
        scheduleSegmentReadAhead(cacheKey);
        return;
      }
    }

    try {
      const isVidSparkUrl = isVidSparkCdnUrl(targetUrl);
      const looksLikeM3u8ByUrl =
        targetUrl.includes('.m3u8') || /\/proxy(?:\/|\?|$)/i.test(targetUrl);

      // Direct streaming path for explicit byte-range requests (e.g. iOS fMP4 byte-range)
      if (req.headers.range && !looksLikeM3u8ByUrl && apid === 0 && !isVidSparkUrl) {
        const reqHeaders = getUpstreamStreamHeaders(targetUrl);
        reqHeaders['Range'] = String(req.headers.range);
        const upstream = await fetchWithTimeout(
          targetUrl,
          { headers: reqHeaders },
          resolveHlsUpstreamTimeoutMs(false)
        );
        if (!upstream.ok && upstream.status !== 206) {
          upstreamHostHealth.markFailure(targetUrl);
          res.status(upstream.status).send(`Upstream error ${upstream.status}`);
          return;
        }
        upstreamHostHealth.markSuccess(targetUrl);
        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
        const upstreamLenHeader = Number(upstream.headers.get('content-length') || 0);
        if (upstream.status === 206 || Boolean(upstream.headers.get('content-range'))) {
          res.status(206);
        }
        res.setHeader('Content-Type', detectHlsSegmentMimeType(Buffer.alloc(0), targetUrl, contentType));
        res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        res.setHeader('Cache-Control', 'public, max-age=7200, immutable');
        if (upstreamLenHeader > 0) res.setHeader('Content-Length', String(upstreamLenHeader));
        if (upstream.body) {
          const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
          nodeStream.pipe(res);
          req.on('close', () => {
            nodeStream.destroy();
          });
          return;
        }
        res.send(Buffer.from(await upstream.arrayBuffer()));
        return;
      }

      // Coalesce concurrent requests (player + prewarmer + read-ahead) into one upstream fetch
      // with automatic single retry on transient edge blips (502/503/504/429 or socket reset)
      let inflight = inflightHlsRequests.get(cacheKey);
      if (!inflight) {
        const fetchWithTransientRetry = async () => {
          const retryDelaysMs = [150, 400];
          let lastResult: { kind: 'error'; status: number; message: string } | null = null;
          for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
            try {
              const out = await fetchUpstreamHlsBuffered(targetUrl, apid, strictHd, cacheKey);
              if (
                out.kind !== 'error' ||
                (out.status !== 502 && out.status !== 503 && out.status !== 504 && out.status !== 429) ||
                attempt === retryDelaysMs.length
              ) {
                return out;
              }
              lastResult = out;
            } catch {
              if (attempt === retryDelaysMs.length) {
                return { kind: 'error' as const, status: 502, message: 'Stream proxy error' };
              }
            }
            await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
          }
          return lastResult || { kind: 'error' as const, status: 502, message: 'Stream proxy error' };
        };
        inflight = fetchWithTransientRetry().finally(() => {
          inflightHlsRequests.delete(cacheKey);
        });
        inflightHlsRequests.set(cacheKey, inflight);
      }

      const resolved = await inflight;
      if (resolved.kind === 'error') {
        res.status(resolved.status).send(resolved.message);
        return;
      }
      if (resolved.kind === 'm3u8') {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader(
          'Cache-Control',
          resolved.isLive ? 'no-cache, no-store, must-revalidate' : 'public, max-age=60'
        );
        res.send(resolved.content);
        return;
      }

      res.setHeader('Content-Type', resolved.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(resolved.buffer.byteLength));
      res.setHeader('Cache-Control', 'public, max-age=7200, immutable');
      res.send(resolved.buffer);
      scheduleSegmentReadAhead(cacheKey);
    } catch {
      upstreamHostHealth.markFailure(targetUrl);
      if (!res.headersSent) {
        res.status(502).send('Stream proxy error');
      }
    }
  });

  // Same-origin byte-range streaming proxy for Archive.org and direct .mp4 files
  app.get('/api/mp4-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '');
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send('Invalid URL');
      return;
    }
    setMobileProxyCorsHeaders(res);

    try {
      const headers: Record<string, string> = {
        'User-Agent': UPSTREAM_USER_AGENT
      };
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers, redirect: 'follow' },
        15000
      );
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream MP4 error ${upstream.status}`);
        return;
      }

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'public, max-age=3600');

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
        nodeStream.pipe(res);
        req.on('close', () => {
          nodeStream.destroy();
        });
        return;
      }
      res.end();
    } catch {
      if (!res.headersSent) {
        res.status(502).send('MP4 proxy error');
      }
    }
  });

  // Keep the WebVTT endpoint compatible without inventing captions.
  app.get('/api/subtitles.vtt', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send('WEBVTT\n\n');
  });

  // Real multilingual subtitle lookup endpoint (VidSpark p9fx + Vidora + OpenSubtitles v3 + optional Wyzie)
  app.get('/api/subtitles', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const tmdbId = String(req.query.tmdbId || '').trim();
    const imdbId = String(req.query.imdbId || '').trim();
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);

    const cacheKey = `${type}:${tmdbId}:${imdbId}:${season}:${episode}`;
    const cached = subtitleCatalogCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
      res.json({ subtitles: cached.tracks });
      return;
    }

    try {
      let cleanImdb = /^tt\d{6,10}$/.test(imdbId) ? imdbId : '';
      const cleanTmdb = /^\d{1,9}$/.test(tmdbId) ? tmdbId : '';
      if (!cleanImdb && cleanTmdb) {
        const ext = await fetchTmdbServerJson(`/${type}/${cleanTmdb}/external_ids`);
        if (ext?.imdb_id && /^tt\d{6,10}$/.test(String(ext.imdb_id))) {
          cleanImdb = String(ext.imdb_id);
        }
      }

      const wyzieApiKey = String(process.env.WYZIE_API_KEY || '').trim();
      const fetchWyzieTracks = async (): Promise<ResolvedSubtitleTrack[]> => {
        if (!wyzieApiKey || (!cleanImdb && !cleanTmdb)) return [];
        try {
          const params = new URLSearchParams({
            key: wyzieApiKey,
            id: cleanImdb || cleanTmdb,
            format: 'vtt'
          });
          if (type === 'tv') {
            params.set('season', String(season));
            params.set('episode', String(episode));
          }
          const wRes = await fetchWithTimeout(
            `https://sub.wyzie.io/search?${params.toString()}`,
            { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
            3200
          );
          if (!wRes.ok) return [];
          const rows = (await wRes.json()) as Array<{
            url?: string;
            language?: string;
            display?: string;
          }>;
          if (!Array.isArray(rows)) return [];
          const tracks: ResolvedSubtitleTrack[] = [];
          const seenLang = new Set<string>();
          for (const row of rows) {
            if (!row?.url || !/^https?:\/\//i.test(row.url)) continue;
            const code = normalizeSubtitleLangCode(row.language || row.display || 'en');
            if (seenLang.has(code)) continue;
            seenLang.add(code);
            tracks.push({
              label: String(row.display || row.language || 'English').trim(),
              lang: code,
              url: `/api/subtitle-proxy?url=${encodeURIComponent(row.url)}`
            });
          }
          return tracks;
        } catch {
          return [];
        }
      };

      const [p9fxRes, vidoraRes, openSubs, wyzieSubs] = await Promise.all([
        cleanTmdb ? fetchVidSparkSource(type, cleanTmdb, season, episode, 'p9fx') : Promise.resolve(null),
        cleanTmdb ? extractMoviesApiStreams(type, cleanTmdb, season, episode) : Promise.resolve({ streams: [], tracks: [] }),
        cleanImdb ? fetchOpenSubtitlesTracks(type, cleanImdb, season, episode) : Promise.resolve([]),
        fetchWyzieTracks()
      ]);

      const merged: ResolvedSubtitleTrack[] = [];
      const seen = new Set<string>();
      const pushUnique = (t: ResolvedSubtitleTrack) => {
        const key = `${t.lang.toLowerCase()}::${t.label.toLowerCase()}`;
        if (!t.url || seen.has(key)) return;
        seen.add(key);
        merged.push(t);
      };

      for (const s of p9fxRes?.sources || []) {
        for (const t of s.tracks || []) {
          if (!t?.file || !/^https?:\/\//i.test(t.file)) continue;
          const label = String(t.label || 'English').trim();
          pushUnique({
            label,
            lang: normalizeSubtitleLangCode(t.lang || label),
            url: `/api/subtitle-proxy?url=${encodeURIComponent(t.file)}`
          });
        }
      }
      for (const t of vidoraRes?.tracks || []) pushUnique(t);
      for (const t of openSubs) pushUnique(t);
      for (const t of wyzieSubs) pushUnique(t);

      // Never poison the 30-minute subtitle cache with an empty array caused by a cold upstream blip
      if (merged.length > 0) {
        subtitleCatalogCache.set(cacheKey, { tracks: merged, timestamp: Date.now() });
        res.setHeader('Cache-Control', 'public, max-age=1800');
      } else {
        res.setHeader('Cache-Control', 'no-store');
      }
      res.json({ subtitles: merged });
    } catch {
      res.json({ subtitles: [] });
    }
  });

  // Proxies upstream .srt/.vtt subtitle files into CORS-clean WebVTT for <track> tags
  app.get('/api/subtitle-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send('Invalid subtitle URL');
      return;
    }
    try {
      const subHeaders: Record<string, string> = { 'User-Agent': UPSTREAM_USER_AGENT };
      if (targetUrl.includes('moviesapi.to')) {
        subHeaders.Origin = MOVIESAPI_ORIGIN;
        subHeaders.Referer = `${MOVIESAPI_ORIGIN}/`;
      } else if (targetUrl.includes('vidspark.to')) {
        subHeaders.Origin = VIDSPARK_ORIGIN;
        subHeaders.Referer = `${VIDSPARK_ORIGIN}/`;
      }
      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers: subHeaders },
        6000
      );
      if (!upstream.ok) {
        res.status(upstream.status).send('WEBVTT\n\n');
        return;
      }
      let text = (await upstream.text()).replace(/^\uFEFF/, '');
      if (!text.trimStart().startsWith('WEBVTT')) {
        text =
          'WEBVTT\n\n' +
          text
            .replace(/\r\n/g, '\n')
            .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(text);
    } catch {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.send('WEBVTT\n\n');
    }
  });

  // Full Multi-Language Dubbed Streams Discovery endpoint (/api/dub-languages)
  app.get('/api/dub-languages', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || '').trim();
    const category = String(req.query.category || '');
    const preferredLang = String(req.query.preferredLang || '').trim().toLowerCase();
    const priorityLang = String(req.query.priorityLang || '').trim().toLowerCase();
    const isLive = req.query.isLive === '1' || category === 'livetv';
    const existingProxiedStreams = String(req.query.existingStreams || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!title || isLive) {
      res.json({ dubTracks: [] });
      return;
    }

    try {
      const result = await discoverAllDubbedStreams({
        type,
        imdbId,
        tmdbId,
        season,
        episode,
        title,
        category,
        existingProxiedStreams,
        preferredLang: preferredLang || undefined,
        priorityLang: priorityLang || undefined
      });
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({
        ...result,
        dubTracks: deduplicateDubTracks(result.dubTracks || [])
      });
    } catch {
      res.json({ dubTracks: [] });
    }
  });

  // On-demand Multi-Language Dubbed Stream Resolver (/api/resolve-dub) — direct HLS / MP4 dubs
  app.get('/api/resolve-dub', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const title = String(req.query.title || 'Featured Stream');
    const category = String(req.query.category || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const audioLang = String(req.query.audioLang || 'hi').toLowerCase();

    try {
      const result = await discoverAllDubbedStreams({
        type,
        imdbId,
        tmdbId,
        season,
        episode,
        title,
        category,
        preferredLang: audioLang
      });
      const uniqueDubs = deduplicateDubTracks(result.dubTracks || []);
      const langMeta = findDubLangMeta(audioLang);
      const matchingStreams = uniqueDubs
        .map((d) => d.streamUrl)
        .filter((u): u is string => Boolean(u));
      res.json({
        audioLang: langMeta.code,
        dubLabel: `${langMeta.name} (${langMeta.nativeName}) Dubbed`,
        dubTracks: uniqueDubs,
        proxiedStreams: matchingStreams
      });
    } catch {
      res.json({
        audioLang,
        dubLabel: audioLang,
        dubTracks: [],
        proxiedStreams: []
      });
    }
  });

  // On-demand YouTube fallback resolver (/api/resolve-youtube)
  app.get('/api/resolve-youtube', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const title = String(req.query.title || 'Featured Stream');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const category = String(req.query.category || '');
    const tmdbId = String(req.query.tmdbId || '');
    const trailerKey = String(req.query.trailerKey || 'Way9Dexny3w');

    const youtubeId = await resolveEmbeddableYouTubeId(
      title,
      type,
      season,
      episode,
      category,
      tmdbId,
      trailerKey
    );

    res.json({ youtubeId });
  });

  // Background non-blocking pre-warm endpoint so Hero / Detail / Hover / Next Episode open at 0ms
  app.get('/api/prewarm-stream', (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || '').trim();
    const category = String(req.query.category || '');
    const server = String(req.query.server || 'vidqueen_auto');
    if (!title && !tmdbId && !imdbId) {
      res.status(400).json({ warmed: false });
      return;
    }
    const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
    const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();
    const cacheKey = `v12:${type}:${streamKeyId}:${season}:${episode}:${title}`;
    const alreadyCached = streamResolveCache.get(cacheKey);
    if (alreadyCached && Date.now() - alreadyCached.timestamp < 15 * 60 * 1000 && alreadyCached.proxiedStreams.length > 0) {
      res.status(200).json({ warmed: true, cached: true });
      return;
    }
    void resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title: title || 'Stream',
      category,
      trailerKey: 'Way9Dexny3w',
      server
    }).catch(() => {});
    res.status(202).json({ warmed: true, cached: false });
  });

  // Shared verified-4K resolution cache (populated by both /api/resolve-stream & /api/verify-4k)
  const VERIFY_4K_TTL_MS = 6 * 60 * 60 * 1000;
  const verify4KCache = new Map<string, { maxHeight: number; has4K: boolean; expiresAt: number }>();

  const extractMaxHeightFromResolved = (resolved: {
    qualitySources?: unknown;
    verifiedCandidates?: Array<{ maxHeight?: number }>;
  }): number => {
    let maxHeight = 0;
    const qSources = (resolved.qualitySources || {}) as Record<string, unknown>;
    const hasEntry = (val: unknown) =>
      (typeof val === 'string' && val.length > 0) ||
      (Array.isArray(val) && val.length > 0);
    if (hasEntry(qSources['4K']) || hasEntry(qSources['2160p']) || hasEntry(qSources['2160'])) {
      maxHeight = Math.max(maxHeight, 2160);
    }
    if (hasEntry(qSources['1080p']) || hasEntry(qSources['1080'])) {
      maxHeight = Math.max(maxHeight, 1080);
    }
    if (hasEntry(qSources['720p']) || hasEntry(qSources['720'])) {
      maxHeight = Math.max(maxHeight, 720);
    }
    if (hasEntry(qSources['480p']) || hasEntry(qSources['480'])) {
      maxHeight = Math.max(maxHeight, 480);
    }
    if (Array.isArray(qSources['availableHeights'])) {
      for (const h of qSources['availableHeights']) {
        if (typeof h === 'number' && h > maxHeight) maxHeight = h;
      }
    }
    if (Array.isArray(resolved.verifiedCandidates)) {
      for (const c of resolved.verifiedCandidates) {
        if (c && typeof c.maxHeight === 'number' && c.maxHeight > maxHeight) {
          maxHeight = c.maxHeight;
        }
      }
    }
    return maxHeight;
  };

  // JSON endpoint for stream diagnostics / metadata
  app.get('/api/resolve-stream', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Featured Stream');
    const category = String(req.query.category || '');
    const trailerKey = String(req.query.trailerKey || 'Way9Dexny3w');
    const server = String(req.query.server || 'vidqueen_auto');
    const isLive = req.query.isLive === '1' || category === 'livetv';
    const comingSoon = req.query.comingSoon === '1';
    const liveStreamUrls = String(req.query.streamUrls || '')
      .split('|')
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u));

    try {
      const resolved = await resolveStreamForRequest({
        type,
        imdbId,
        tmdbId,
        season,
        episode,
        title,
        category,
        trailerKey,
        requireYoutube: server === 'official_cinema' || req.query.requireYoutube === '1',
        isLive,
        comingSoon,
        liveStreamUrls,
        server
      });

      const rankedCandidates =
        resolved.verifiedCandidates && resolved.verifiedCandidates.length > 0
          ? rankVidQueenCandidates(resolved.verifiedCandidates, server)
          : null;

      let orderedStreams = rankedCandidates
        ? rankedCandidates.map((c) => c.proxiedUrl)
        : [...resolved.proxiedStreams];
      let responseDubTracks = [...(resolved.dubTracks || [])];

      const requestedLang =
        String(req.query.preferredLang || '').trim().toLowerCase() ||
        (server === 'vidhindi' ? 'hi' : '');
      if (requestedLang && !isLive) {
        const alreadyHasTrack = responseDubTracks.find((d) => d.lang === requestedLang && d.streamUrl);
        if (alreadyHasTrack?.streamUrl) {
          orderedStreams = [alreadyHasTrack.streamUrl, ...orderedStreams.filter((u) => u !== alreadyHasTrack.streamUrl)];
        } else {
          try {
            const targetedDubs = await Promise.race([
              discoverAllDubbedStreams({
                type,
                imdbId: resolved.imdbId || imdbId,
                tmdbId: resolved.tmdbId || tmdbId,
                season,
                episode,
                title,
                category,
                existingProxiedStreams: orderedStreams,
                preferredLang: requestedLang
              }),
              new Promise<{ dubTracks: ResolvedDubTrack[] }>((resolve) =>
                setTimeout(() => resolve({ dubTracks: [] }), 3600)
              )
            ]);
            const langTrack = targetedDubs.dubTracks.find((d) => d.lang === requestedLang && d.streamUrl);
            if (langTrack?.streamUrl) {
              orderedStreams = [langTrack.streamUrl, ...orderedStreams.filter((u) => u !== langTrack.streamUrl)];
              responseDubTracks = [langTrack, ...responseDubTracks.filter((d) => d.id !== langTrack.id)];
            }
          } catch {
            // keep default orderedStreams
          }
        }
      }

      const { verifiedCandidates: _omitCandidates, ...publicResolved } = resolved;
      const deduplicatedDubTracks = deduplicateDubTracks(responseDubTracks);
      if (!isLive && tmdbId && /^\d{1,9}$/.test(tmdbId)) {
        const mh = extractMaxHeightFromResolved(resolved);
        if (mh > 0) {
          verify4KCache.set(`${type}:${tmdbId}`, {
            maxHeight: mh,
            has4K: mh >= 2000,
            expiresAt: Date.now() + VERIFY_4K_TTL_MS
          });
        }
      }
      res.setHeader(
        'Cache-Control',
        orderedStreams.length > 0 ? 'private, max-age=60' : 'no-store'
      );
      res.json({
        ...publicResolved,
        qualitySources: resolved.qualitySources,
        dubTracks: deduplicatedDubTracks,
        isLive,
        activeServer: server,
        proxiedStreams: orderedStreams
      });
    } catch {
      res.json({
        streams: [],
        proxiedStreams: [],
        subtitles: [],
        youtubeId: trailerKey && /^[\w-]{11}$/.test(trailerKey) ? trailerKey : 'Way9Dexny3w',
        title,
        isLive,
        timestamp: Date.now()
      });
    }
  });

  // Instant endpoint returning all live-verified stream resolutions (0 scraping)
  app.get('/api/verified-4k', (_req, res) => {
    const now = Date.now();
    const results: Record<string, { maxHeight: number; has4K: boolean }> = {};
    for (const [key, entry] of verify4KCache.entries()) {
      if (entry.expiresAt > now) {
        results[key] = { maxHeight: entry.maxHeight, has4K: entry.has4K };
      }
    }
    return res.json({ results });
  });

  app.get('/api/verify-4k', async (req, res) => {
    const rawItems = String(req.query.items || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^(movie|tv):\d{1,9}$/.test(s))
      .slice(0, 6);

    if (rawItems.length === 0) {
      return res.json({ results: {} });
    }

    const now = Date.now();
    const results: Record<string, { maxHeight: number; has4K: boolean }> = {};
    const toProbe: string[] = [];

    for (const key of rawItems) {
      const cached = verify4KCache.get(key);
      if (cached && cached.expiresAt > now) {
        results[key] = { maxHeight: cached.maxHeight, has4K: cached.has4K };
      } else {
        toProbe.push(key);
      }
    }

    // Probe max 2 items at a time so upstream providers never throttle or drop 4K manifests
    for (let i = 0; i < toProbe.length; i += 2) {
      const chunk = toProbe.slice(i, i + 2);
      await Promise.all(
        chunk.map(async (key) => {
          const [typeRaw, idStr] = key.split(':');
          const type = typeRaw === 'tv' ? 'tv' : 'movie';
          try {
            const resolved = await Promise.race([
              resolveStreamForRequest({
                type,
                imdbId: '',
                tmdbId: idStr,
                season: 1,
                episode: 1,
                title: key,
                category: '',
                trailerKey: '',
                requireYoutube: false,
                isLive: false,
                comingSoon: false,
                liveStreamUrls: [],
                server: 'vidqueen_auto'
              }),
              new Promise<null>((r) => setTimeout(() => r(null), 7500))
            ]);

            if (!resolved) return;

            const maxHeight = extractMaxHeightFromResolved(resolved);
            if (maxHeight > 0) {
              const entry = {
                maxHeight,
                has4K: maxHeight >= 2000,
                expiresAt: now + VERIFY_4K_TTL_MS
              };
              verify4KCache.set(key, entry);
              results[key] = { maxHeight: entry.maxHeight, has4K: entry.has4K };
            }
          } catch {
            // ignore individual probe failures
          }
        })
      );
    }

    if (verify4KCache.size > 1200) {
      const oldestKeys = Array.from(verify4KCache.keys()).slice(0, 300);
      oldestKeys.forEach((k) => verify4KCache.delete(k));
    }

    return res.json({ results });
  });

  // ---------------------------------------------------------------------------
  // Watch Party Private Rooms (Server-Authoritative SSE + REST Broadcast)
  // ---------------------------------------------------------------------------
  interface WatchPartyChatMessage {
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    audioDataUrl?: string;
    audioDurationSec?: number;
    kind?: 'text' | 'voice' | 'system';
    createdAt: number;
    system?: boolean;
  }

  interface WatchPartyMember {
    id: string;
    name: string;
    isHost: boolean;
    lastSeen: number;
  }

  interface WatchPartyMediaRef {
    id: string;
    tmdbId?: number;
    imdbId?: string;
    media_type: 'movie' | 'tv';
    title: string;
    poster_path?: string;
    backdrop_path?: string;
    season?: number;
    episode?: number;
  }

  interface WatchPartyTyper {
    id: string;
    name: string;
    expiresAt: number;
  }

  interface WatchPartyRoom {
    code: string;
    hostId: string;
    hostOnlyControl: boolean;
    createdAt: number;
    updatedAt: number;
    media: WatchPartyMediaRef | null;
    isPlaying: boolean;
    currentTime: number;
    playbackUpdatedAt: number;
    members: Map<string, WatchPartyMember>;
    messages: WatchPartyChatMessage[];
    typingUsers: Map<string, WatchPartyTyper>;
    clients: Set<express.Response>;
  }

  const DATA_DIR = path.join(__dirname, 'data');
  const WATCH_PARTY_FILE = path.join(DATA_DIR, 'watch-party-rooms.json');
  const REPORTS_FILE = path.join(DATA_DIR, 'reports.json');
  const REFERRALS_FILE = path.join(DATA_DIR, 'referrals.json');
  const ensureDataDir = () => {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch {
      // ignore mkdir error
    }
  };

  const WATCH_PARTY_TTL_MS = 12 * 60 * 60 * 1000;
  const WATCH_PARTY_MAX_ROOMS = 400;
  const WATCH_PARTY_MAX_MESSAGES = 200;
  const WATCH_PARTY_TYPING_TTL_MS = 4500;
  const watchPartyRooms = new Map<string, WatchPartyRoom>();

  const getActiveTypers = (room: WatchPartyRoom): Array<{ id: string; name: string }> => {
    const now = Date.now();
    const active: Array<{ id: string; name: string }> = [];
    for (const [uid, entry] of room.typingUsers.entries()) {
      if (entry.expiresAt <= now) {
        room.typingUsers.delete(uid);
      } else {
        active.push({ id: entry.id, name: entry.name });
      }
    }
    return active;
  };

  const persistWatchPartyRooms = () => {
    try {
      ensureDataDir();
      const snapshot = Array.from(watchPartyRooms.values()).map((room) => ({
        code: room.code,
        hostId: room.hostId,
        hostOnlyControl: room.hostOnlyControl,
        createdAt: room.createdAt,
        updatedAt: room.updatedAt,
        media: room.media,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime,
        playbackUpdatedAt: room.playbackUpdatedAt,
        members: Array.from(room.members.entries()),
        messages: room.messages.slice(-WATCH_PARTY_MAX_MESSAGES)
      }));
      fs.writeFileSync(WATCH_PARTY_FILE, JSON.stringify(snapshot));
    } catch {
      // non-fatal on read-only FS
    }
  };

  // Restore active Watch Party rooms on startup
  try {
    if (fs.existsSync(WATCH_PARTY_FILE)) {
      const saved = JSON.parse(fs.readFileSync(WATCH_PARTY_FILE, 'utf8'));
      const now = Date.now();
      if (Array.isArray(saved)) {
        for (const raw of saved) {
          if (!raw?.code || now - Number(raw.updatedAt || 0) > WATCH_PARTY_TTL_MS) continue;
          watchPartyRooms.set(String(raw.code), {
            code: String(raw.code),
            hostId: String(raw.hostId || ''),
            hostOnlyControl: typeof raw.hostOnlyControl === 'boolean' ? raw.hostOnlyControl : true,
            createdAt: Number(raw.createdAt || now),
            updatedAt: Number(raw.updatedAt || now),
            media: raw.media || null,
            isPlaying: Boolean(raw.isPlaying),
            currentTime: Number(raw.currentTime || 0),
            playbackUpdatedAt: Number(raw.playbackUpdatedAt || now),
            members: new Map(Array.isArray(raw.members) ? raw.members : []),
            messages: Array.isArray(raw.messages) ? raw.messages : [],
            typingUsers: new Map(),
            clients: new Set()
          });
        }
      }
    }
  } catch {
    // ignore corrupt room snapshot
  }

  const makePartyCode = (): string => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return watchPartyRooms.has(code) ? makePartyCode() : code;
  };

  const normalizePartyCode = (raw: unknown): string =>
    String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

  const sanitizePartyName = (raw: unknown): string => {
    const clean = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return clean || 'Guest';
  };

  const serializePartyRoom = (room: WatchPartyRoom) => {
    const now = Date.now();
    // Prune stale members (>15min inactive) when building snapshot
    for (const [mid, member] of room.members.entries()) {
      if (now - member.lastSeen > 15 * 60_000 && mid !== room.hostId) {
        room.members.delete(mid);
      }
    }
    const elapsedSec =
      room.isPlaying ? Math.max(0, (now - room.playbackUpdatedAt) / 1000) : 0;
    return {
      code: room.code,
      hostId: room.hostId,
      hostOnlyControl: room.hostOnlyControl,
      typers: getActiveTypers(room),
      media: room.media,
      isPlaying: room.isPlaying,
      currentTime: Number((room.currentTime + elapsedSec).toFixed(2)),
      playbackUpdatedAt: room.playbackUpdatedAt,
      members: Array.from(room.members.values()).map((m) => ({
        id: m.id,
        name: m.name,
        isHost: m.isHost
      })),
      messages: room.messages.slice(-WATCH_PARTY_MAX_MESSAGES),
      updatedAt: room.updatedAt
    };
  };

  const broadcastPartyEvent = (room: WatchPartyRoom, eventName: string, payload: unknown) => {
    const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of room.clients) {
      try {
        client.write(serialized);
      } catch {
        room.clients.delete(client);
      }
    }
  };

  const pruneWatchPartyRooms = () => {
    const now = Date.now();
    for (const [code, room] of watchPartyRooms.entries()) {
      if (room.clients.size === 0 && now - room.updatedAt > WATCH_PARTY_TTL_MS) {
        watchPartyRooms.delete(code);
      }
    }
    if (watchPartyRooms.size > WATCH_PARTY_MAX_ROOMS) {
      const oldest = Array.from(watchPartyRooms.entries())
        .sort((a, b) => a[1].updatedAt - b[1].updatedAt)
        .slice(0, 60);
      for (const [code] of oldest) {
        watchPartyRooms.delete(code);
      }
    }
  };

  app.use('/api/watch-party', express.json({ limit: '1.5mb' }));

  app.post('/api/watch-party/create', (req, res) => {
    pruneWatchPartyRooms();
    const hostId = String(req.body?.userId || `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 48);
    const hostName = sanitizePartyName(req.body?.userName);
    const mediaRaw = req.body?.media;
    const media: WatchPartyMediaRef | null =
      mediaRaw && typeof mediaRaw === 'object' && mediaRaw.title
        ? {
            id: String(mediaRaw.id || mediaRaw.tmdbId || '').slice(0, 64),
            tmdbId: Number.isFinite(Number(mediaRaw.tmdbId)) ? Number(mediaRaw.tmdbId) : undefined,
            imdbId: typeof mediaRaw.imdbId === 'string' ? mediaRaw.imdbId.slice(0, 24) : undefined,
            media_type: mediaRaw.media_type === 'tv' ? 'tv' : 'movie',
            title: String(mediaRaw.title).slice(0, 140),
            poster_path: typeof mediaRaw.poster_path === 'string' ? mediaRaw.poster_path.slice(0, 400) : undefined,
            backdrop_path: typeof mediaRaw.backdrop_path === 'string' ? mediaRaw.backdrop_path.slice(0, 400) : undefined,
            season: Number.isFinite(Number(mediaRaw.season)) ? Math.max(1, Number(mediaRaw.season)) : 1,
            episode: Number.isFinite(Number(mediaRaw.episode)) ? Math.max(1, Number(mediaRaw.episode)) : 1
          }
        : null;

    const code = makePartyCode();
    const now = Date.now();
    const room: WatchPartyRoom = {
      code,
      hostId,
      hostOnlyControl: typeof req.body?.hostOnlyControl === 'boolean' ? req.body.hostOnlyControl : true,
      createdAt: now,
      updatedAt: now,
      media,
      isPlaying: false,
      currentTime: Math.max(0, Number(req.body?.currentTime) || 0),
      playbackUpdatedAt: now,
      members: new Map([[hostId, { id: hostId, name: hostName, isHost: true, lastSeen: now }]]),
      messages: [
        {
          id: `sys-${now}`,
          senderId: 'system',
          senderName: 'Watch Party',
          text: `${hostName} created room ${code}`,
          createdAt: now,
          system: true
        }
      ],
      typingUsers: new Map(),
      clients: new Set()
    };
    watchPartyRooms.set(code, room);
    persistWatchPartyRooms();
    return res.status(201).json(serializePartyRoom(room));
  });

  app.get('/api/watch-party/:code', (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'Watch Party room not found or expired.' });
    }
    return res.json(serializePartyRoom(room));
  });

  app.get('/api/watch-party/:code/events', (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'Watch Party room not found or expired.' });
    }

    const userId = String(req.query.userId || '').slice(0, 48);
    const userName = sanitizePartyName(req.query.userName);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const now = Date.now();
    if (userId) {
      const existed = room.members.has(userId);
      room.members.set(userId, {
        id: userId,
        name: userName,
        isHost: userId === room.hostId,
        lastSeen: now
      });
      if (!existed) {
        const joinMsg: WatchPartyChatMessage = {
          id: `sys-join-${userId}-${now}`,
          senderId: 'system',
          senderName: 'Watch Party',
          text: `${userName} joined the room`,
          createdAt: now,
          system: true
        };
        room.messages.push(joinMsg);
        if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) room.messages.shift();
        broadcastPartyEvent(room, 'chat', joinMsg);
      }
    }

    room.clients.add(res);
    room.updatedAt = now;
    res.write(`event: state\ndata: ${JSON.stringify(serializePartyRoom(room))}\n\n`);
    broadcastPartyEvent(room, 'presence', {
      members: serializePartyRoom(room).members
    });

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
        if (userId && room.members.has(userId)) {
          const m = room.members.get(userId)!;
          m.lastSeen = Date.now();
        }
      } catch {
        clearInterval(keepAlive);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      room.clients.delete(res);
      if (userId && room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, 'typing', {
          typers: getActiveTypers(room)
        });
      }
      room.updatedAt = Date.now();
    });
  });

  app.post('/api/watch-party/:code/action', (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'Watch Party room not found or expired.' });
    }

    const type = String(req.body?.type || '');
    const userId = String(req.body?.userId || '').slice(0, 48);
    const userName = sanitizePartyName(req.body?.userName);
    const now = Date.now();
    room.updatedAt = now;

    if (userId && type !== 'leave') {
      room.members.set(userId, {
        id: userId,
        name: userName,
        isHost: userId === room.hostId,
        lastSeen: now
      });
    }

    const isHostUser = Boolean(userId && userId === room.hostId);
    if (
      (type === 'play' || type === 'pause' || type === 'seek' || type === 'media' || type === 'sync') &&
      room.hostOnlyControl &&
      !isHostUser
    ) {
      return res.status(403).json({ error: 'Host-only playback control is active.' });
    }

    if (type === 'typing') {
      if (userId) {
        const isTyping = Boolean(req.body?.isTyping);
        if (isTyping) {
          room.typingUsers.set(userId, {
            id: userId,
            name: userName,
            expiresAt: now + WATCH_PARTY_TYPING_TTL_MS
          });
        } else {
          room.typingUsers.delete(userId);
        }
        broadcastPartyEvent(room, 'typing', {
          typers: getActiveTypers(room)
        });
      }
      return res.json(serializePartyRoom(room));
    }

    if (type === 'host-lock') {
      if (!isHostUser) {
        return res.status(403).json({ error: 'Only the room host can change playback permissions.' });
      }
      const nextLock =
        typeof req.body?.hostOnlyControl === 'boolean' ? req.body.hostOnlyControl : !room.hostOnlyControl;
      if (nextLock !== room.hostOnlyControl) {
        room.hostOnlyControl = nextLock;
        const lockMsg: WatchPartyChatMessage = {
          id: `sys-lock-${now}-${Math.random().toString(36).slice(2, 5)}`,
          senderId: 'system',
          senderName: 'Watch Party',
          text: nextLock
            ? `${userName} enabled Host-only playback control`
            : `${userName} allowed everyone to control playback`,
          createdAt: now,
          system: true
        };
        room.messages.push(lockMsg);
        if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
          room.messages.shift();
        }
        broadcastPartyEvent(room, 'chat', lockMsg);
        broadcastPartyEvent(room, 'state', serializePartyRoom(room));
      }
    } else if (type === 'play' || type === 'pause' || type === 'seek') {
      const nextTime = Number(req.body?.currentTime);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        room.currentTime = Number(nextTime.toFixed(2));
      }
      if (type === 'play') room.isPlaying = true;
      if (type === 'pause') room.isPlaying = false;
      room.playbackUpdatedAt = now;
      broadcastPartyEvent(room, 'playback', {
        type,
        senderId: userId,
        senderName: userName,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime,
        playbackUpdatedAt: now
      });
    } else if (type === 'media' && req.body?.media && typeof req.body.media === 'object') {
      const m = req.body.media;
      if (m.title) {
        room.media = {
          id: String(m.id || m.tmdbId || '').slice(0, 64),
          tmdbId: Number.isFinite(Number(m.tmdbId)) ? Number(m.tmdbId) : undefined,
          imdbId: typeof m.imdbId === 'string' ? m.imdbId.slice(0, 24) : undefined,
          media_type: m.media_type === 'tv' ? 'tv' : 'movie',
          title: String(m.title).slice(0, 140),
          poster_path: typeof m.poster_path === 'string' ? m.poster_path.slice(0, 400) : undefined,
          backdrop_path: typeof m.backdrop_path === 'string' ? m.backdrop_path.slice(0, 400) : undefined,
          season: Number.isFinite(Number(m.season)) ? Math.max(1, Number(m.season)) : 1,
          episode: Number.isFinite(Number(m.episode)) ? Math.max(1, Number(m.episode)) : 1
        };
        room.currentTime = 0;
        room.isPlaying = false;
        room.playbackUpdatedAt = now;
        broadcastPartyEvent(room, 'media', {
          senderId: userId,
          senderName: userName,
          media: room.media
        });
      }
    } else if (type === 'chat' || type === 'voice') {
      if (userId && room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, 'typing', {
          typers: getActiveTypers(room)
        });
      }
      const msgId = String(req.body?.messageId || `msg-${now}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 64);
      if (type === 'voice') {
        const audioDataUrl = typeof req.body?.audioDataUrl === 'string' ? req.body.audioDataUrl.trim() : '';
        if (audioDataUrl.length > 950_000) {
          res.status(413).json({ error: 'Voice clip is too large. Please keep it under 25 seconds.' });
          return;
        }
        const isValidAudio =
          audioDataUrl.length >= 40 &&
          audioDataUrl.length <= 950_000 &&
          /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*;base64,[A-Za-z0-9+/=]+$/i.test(audioDataUrl);
        if (!isValidAudio) {
          res.status(400).json({ error: 'Invalid or unsupported audio format for voice message.' });
          return;
        }
        if (!room.messages.some((existing) => existing.id === msgId)) {
          const rawDur = Number(req.body?.audioDurationSec);
          const audioDurationSec = Number.isFinite(rawDur)
            ? Math.min(60, Math.max(0.5, Number(rawDur.toFixed(1))))
            : 2;
          const msg: WatchPartyChatMessage = {
            id: msgId,
            senderId: userId || 'anon',
            senderName: userName,
            text: 'Voice message',
            kind: 'voice',
            audioDataUrl,
            audioDurationSec,
            createdAt: now
          };
          room.messages.push(msg);
          if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
            room.messages.shift();
          }
          broadcastPartyEvent(room, 'chat', msg);
        }
      } else {
        const text = String(req.body?.text || '').trim().slice(0, 280);
        if (text && !room.messages.some((existing) => existing.id === msgId)) {
          const msg: WatchPartyChatMessage = {
            id: msgId,
            senderId: userId || 'anon',
            senderName: userName,
            text,
            kind: 'text',
            createdAt: now
          };
          room.messages.push(msg);
          if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
            room.messages.shift();
          }
          broadcastPartyEvent(room, 'chat', msg);
        }
      }
    } else if (type === 'leave' && userId) {
      room.members.delete(userId);
      if (room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, 'typing', {
          typers: getActiveTypers(room)
        });
      }
      broadcastPartyEvent(room, 'presence', {
        members: serializePartyRoom(room).members
      });
    } else if (type === 'join') {
      broadcastPartyEvent(room, 'presence', {
        members: serializePartyRoom(room).members
      });
    } else if (type === 'sync' && req.body?.currentTime !== undefined) {
      const nextTime = Number(req.body.currentTime);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        room.currentTime = Number(nextTime.toFixed(2));
        room.playbackUpdatedAt = now;
      }
      if (typeof req.body?.isPlaying === 'boolean') {
        room.isPlaying = req.body.isPlaying;
      }
      broadcastPartyEvent(room, 'playback', {
        type: 'seek',
        senderId: userId,
        senderName: userName,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime,
        playbackUpdatedAt: now
      });
    }

    persistWatchPartyRooms();
    return res.json(serializePartyRoom(room));
  });

  // ── Report a Problem (forwarded directly to Telegram Bot chat + saved locally) ──
  const buildTelegramReportMessage = (entry: {
    ticketId: string;
    category: string;
    title: string;
    mediaType: string;
    season?: number;
    episode?: number;
    details: string;
    contact: string;
    pageUrl: string;
  }) => {
    const mediaLabel = entry.title
      ? `${entry.title}${entry.mediaType === 'tv' && entry.season && entry.episode ? ` (S${entry.season}E${entry.episode})` : ''}`
      : 'General App';
    return [
      `Stardusty Bug Report [${entry.ticketId}]`,
      `Category: ${entry.category}`,
      `Title: ${mediaLabel}`,
      `Details: ${entry.details}`,
      entry.contact ? `User Contact: ${entry.contact}` : null,
      entry.pageUrl ? `Page: ${entry.pageUrl}` : null
    ]
      .filter(Boolean)
      .join('\n');
  };

  app.use('/api/reports', express.json({ limit: '32kb' }));
  app.post('/api/reports', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const details = String(body.details || '').trim().slice(0, 800);
    if (!details) {
      return res.status(400).json({ error: 'Please include issue details.' });
    }
    const ticketId = `RPT-${randomBytes(3).toString('hex').toUpperCase()}`;
    const entry = {
      ticketId,
      createdAt: new Date().toISOString(),
      category: String(body.category || 'General').slice(0, 80),
      details,
      contact: String(body.contact || '').slice(0, 120),
      title: String(body.title || '').slice(0, 160),
      mediaType: String(body.mediaType || '').slice(0, 16),
      season: Number(body.season) || undefined,
      episode: Number(body.episode) || undefined,
      pageUrl: String(body.pageUrl || '').slice(0, 300),
      userAgent: String(body.userAgent || '').slice(0, 220)
    };
    console.log(`[Stardusty Problem Report] ${ticketId} | ${entry.category} | ${entry.title || 'App'} | ${entry.details}`);
    try {
      ensureDataDir();
      let list: unknown[] = [];
      if (fs.existsSync(REPORTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REPORTS_FILE, 'utf8'));
        if (Array.isArray(parsed)) list = parsed;
      }
      list.unshift(entry);
      if (list.length > 500) list.length = 500;
      fs.writeFileSync(REPORTS_FILE, JSON.stringify(list, null, 2));
    } catch {
      // keep non-fatal even on read-only FS
    }

    const telegramText = buildTelegramReportMessage(entry);
    const telegramChannelBase = (process.env.VITE_TELEGRAM_URL || 'https://t.me/StarDustyMovies').replace(/\/+$/, '');
    const telegramDirectUrl = `${telegramChannelBase}?text=${encodeURIComponent(telegramText)}`;
    let telegramDelivered = false;
    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
    if (botToken && chatId) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            chat_id: chatId,
            text: telegramText
          })
        });
        clearTimeout(timer);
        telegramDelivered = tgRes.ok;
      } catch {
        telegramDelivered = false;
      }
    }

    return res.status(201).json({
      ok: true,
      ticketId,
      telegramDelivered,
      telegramDirectUrl
    });
  });

  app.get('/api/reports', (_req, res) => {
    try {
      if (fs.existsSync(REPORTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REPORTS_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          return res.json({ count: parsed.length, reports: parsed.slice(0, 50) });
        }
      }
    } catch {
      // fall through
    }
    return res.json({ count: 0, reports: [] });
  });

  // ── Earn Points / Invite Friends Referral System (persisted to data/referrals.json) ──
  const MAX_REFERRAL_DAYS = 10;
  const POINTS_PER_REFERRAL = 100;
  type ReferralRecord = {
    code: string;
    points: number;
    invitesCount: number;
    rewardDaysEarned: number;
    redeemedFriendCode: string | null;
    updatedAt: number;
  };
  const readReferralsMap = (): Record<string, ReferralRecord> => {
    try {
      if (fs.existsSync(REFERRALS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REFERRALS_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object') return parsed as Record<string, ReferralRecord>;
      }
    } catch {
      // ignore
    }
    return {};
  };
  const writeReferralsMap = (map: Record<string, ReferralRecord>) => {
    try {
      ensureDataDir();
      fs.writeFileSync(REFERRALS_FILE, JSON.stringify(map, null, 2));
    } catch {
      // ignore read-only FS
    }
  };
  const normRef = (raw: unknown) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);

  app.use('/api/referrals', express.json({ limit: '16kb' }));
  app.get('/api/referrals/:code', (req, res) => {
    const code = normRef(req.params.code);
    if (code.length < 5) return res.status(400).json({ error: 'Invalid code.' });
    const map = readReferralsMap();
    const rec = map[code] || {
      code,
      points: 0,
      invitesCount: 0,
      rewardDaysEarned: 0,
      redeemedFriendCode: null,
      updatedAt: Date.now()
    };
    return res.json(rec);
  });

  app.post('/api/referrals/redeem', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const myCode = normRef(body.myCode);
    const friendCode = normRef(body.friendCode);
    if (myCode.length < 5 || friendCode.length < 5) {
      return res.status(400).json({ error: 'Please enter a valid invite code.' });
    }
    if (myCode === friendCode) {
      return res.status(400).json({ error: 'You cannot redeem your own invite code.' });
    }
    const map = readReferralsMap();
    const now = Date.now();
    const me: ReferralRecord = map[myCode] || {
      code: myCode,
      points: 0,
      invitesCount: 0,
      rewardDaysEarned: 0,
      redeemedFriendCode: null,
      updatedAt: now
    };
    if (me.redeemedFriendCode) {
      return res.status(409).json({ error: 'This account has already redeemed an invite code.' });
    }
    const friend: ReferralRecord = map[friendCode] || {
      code: friendCode,
      points: 0,
      invitesCount: 0,
      rewardDaysEarned: 0,
      redeemedFriendCode: null,
      updatedAt: now
    };

    me.redeemedFriendCode = friendCode;
    me.points += POINTS_PER_REFERRAL;
    me.rewardDaysEarned = Math.min(MAX_REFERRAL_DAYS, me.rewardDaysEarned + 1);
    me.updatedAt = now;

    if (friend.rewardDaysEarned < MAX_REFERRAL_DAYS) {
      friend.rewardDaysEarned += 1;
    }
    friend.invitesCount += 1;
    friend.points += POINTS_PER_REFERRAL;
    friend.updatedAt = now;

    map[myCode] = me;
    map[friendCode] = friend;
    writeReferralsMap(map);
    return res.json(me);
  });

  // ── Verified Skip Intro / Outro Lookup (AniSkip for anime, IntroDB + TheIntroDB for live-action TV) ──
  const skipTimesCache = new Map<string, { at: number; data: unknown }>();
  app.get('/api/skip-times', async (req, res) => {
    const title = String(req.query.title || '').trim();
    const rawImdb = String(req.query.imdbId || '').trim();
    const rawTmdb = String(req.query.tmdbId || '').trim();
    const season = Math.max(1, Number(req.query.season) || 1);
    const ep = Math.max(1, Number(req.query.episode) || 1);
    const isAnime = req.query.isAnime === '1' || req.query.isAnime === 'true';

    const cleanImdb = /^tt\d{6,10}$/.test(rawImdb) ? rawImdb : '';
    const cleanTmdb = /^\d{1,9}$/.test(rawTmdb) ? rawTmdb : '';
    if (!title && !cleanImdb && !cleanTmdb) {
      return res.json({ intro: null, outro: null });
    }

    const cacheKey = `${isAnime ? 'anime' : 'tv'}:${cleanTmdb || cleanImdb || title.toLowerCase()}:s${season}e${ep}`;
    const cached = skipTimesCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) {
      return res.json(cached.data);
    }

    const validSeg = (s: unknown, e: unknown) => {
      const start = Number(s);
      const end = Number(e);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start + 5) {
        return null;
      }
      return { start: Math.floor(start), end: Math.ceil(end), verified: true };
    };

    try {
      if (isAnime && title) {
        const malRes = await fetch(
          `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(title)}&limit=1`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (malRes.ok) {
          const malJson = (await malRes.json()) as { data?: Array<{ mal_id?: number }> };
          const malId = malJson?.data?.[0]?.mal_id;
          if (malId) {
            const skipRes = await fetch(
              `https://api.aniskip.com/v2/skip-times/${malId}/${ep}?types[]=op&types[]=ed&episodeLength=0`,
              { signal: AbortSignal.timeout(4000) }
            );
            if (skipRes.ok) {
              const skipJson = (await skipRes.json()) as {
                results?: Array<{ skipType?: string; interval?: { startTime?: number; endTime?: number } }>;
              };
              const op = skipJson?.results?.find((r) => r.skipType === 'op')?.interval;
              const ed = skipJson?.results?.find((r) => r.skipType === 'ed')?.interval;
              const data = {
                intro: op ? validSeg(op.startTime, op.endTime) : null,
                outro: ed ? validSeg(ed.startTime, ed.endTime) : null,
                source: 'aniskip'
              };
              skipTimesCache.set(cacheKey, { at: Date.now(), data });
              return res.json(data);
            }
          }
        }
      }

      // Live-action TV lookup via IntroDB and TheIntroDB in parallel
      const [introDbRes, theIntroDbRes] = await Promise.all([
        cleanImdb
          ? fetchWithTimeout(
              `https://api.introdb.app/intro?imdb_id=${encodeURIComponent(cleanImdb)}&season=${season}&episode=${ep}`,
              { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
              2800
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        cleanTmdb
          ? fetchWithTimeout(
              `https://api.theintrodb.org/v1/media?tmdb_id=${encodeURIComponent(cleanTmdb)}&season=${season}&episode=${ep}`,
              { headers: { 'User-Agent': UPSTREAM_USER_AGENT } },
              2800
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null)
      ]);

      const introFromIntroDb =
        introDbRes && typeof introDbRes === 'object'
          ? validSeg(
              (introDbRes as { start_sec?: number; start?: number }).start_sec ??
                (introDbRes as { start?: number }).start,
              (introDbRes as { end_sec?: number; end?: number }).end_sec ??
                (introDbRes as { end?: number }).end
            )
          : null;
      const tidbIntro = (theIntroDbRes as { intro?: Array<{ start_ms?: number; end_ms?: number }> } | null)?.intro?.[0];
      const tidbOutro = (theIntroDbRes as { outro?: Array<{ start_ms?: number; end_ms?: number }> } | null)?.outro?.[0];
      const introFromTidb =
        tidbIntro && Number.isFinite(tidbIntro.start_ms) && Number.isFinite(tidbIntro.end_ms)
          ? validSeg(Number(tidbIntro.start_ms) / 1000, Number(tidbIntro.end_ms) / 1000)
          : null;
      const outroFromTidb =
        tidbOutro && Number.isFinite(tidbOutro.start_ms) && Number.isFinite(tidbOutro.end_ms)
          ? validSeg(Number(tidbOutro.start_ms) / 1000, Number(tidbOutro.end_ms) / 1000)
          : null;

      const data = {
        intro: introFromIntroDb || introFromTidb || null,
        outro: outroFromTidb || null,
        source: introFromIntroDb ? 'introdb' : introFromTidb || outroFromTidb ? 'theintrodb' : null
      };
      skipTimesCache.set(cacheKey, { at: Date.now(), data });
      return res.json(data);
    } catch {
      return res.json({ intro: null, outro: null });
    }
  });

  // Pure HTML5 HLS Cinema Player embed route with live frame-safe embed failover.
  app.get('/api/embed', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Stream');
    const category = String(req.query.category || '');
    const server = String(req.query.server || 'vidqueen_auto');
    const backdrop = String(req.query.backdrop || '');

    const sanitized = sanitizeIds(imdbId, tmdbId);
    let cleanTmdbId = sanitized.cleanTmdbId;
    let cleanImdbId = sanitized.cleanImdbId;
    if (!cleanTmdbId && (cleanImdbId || title !== 'Stream')) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId: cleanImdbId,
        tmdbId: cleanTmdbId
      }).catch(() => ({ tmdbId: cleanTmdbId, imdbId: cleanImdbId, resolvedType: type }));
      cleanTmdbId = canonical.tmdbId || cleanTmdbId;
      cleanImdbId = canonical.imdbId || cleanImdbId;
    }
    const cleanId = cleanTmdbId || cleanImdbId || '693134';

    const cacheKey = `v12:${type}:${cleanTmdbId || cleanImdbId || title.toLowerCase().trim()}:${season}:${episode}:${title}`;
    const cachedResolved = streamResolveCache.get(cacheKey);
    const orderedStreams = cachedResolved ? [...cachedResolved.proxiedStreams] : [];
    const initialSubtitles = cachedResolved?.subtitles || [];

    const rawBackdrop = cachedResolved?.backdrop || backdrop || FALLBACK_CINEMA_IMAGE_URL;
    const proxiedBackdrop =
      rawBackdrop && /^https?:\/\//i.test(rawBackdrop)
        ? `/api/img?url=${encodeURIComponent(rawBackdrop)}`
        : rawBackdrop;

    const secondaryServers = new Set(['mahalala', 'awsply', 'stremfx', 'citadel', 'vidhindi', 'vidpro', 'vidsrc_cc', 'multiembed']);
    const tertiaryServers = new Set(['multibill', 'castvid', 'vixo', 'vidfk', 'vidmv', 'vidbo', 'autoembed', 'videmt']);
    const preferredStreamOffset = secondaryServers.has(server) ? 1 : tertiaryServers.has(server) ? 2 : 0;

    const serializedConfig = JSON.stringify({
      streams: orderedStreams,
      subtitles: initialSubtitles,
      needsAsyncResolve: !cachedResolved,
      preferredStreamOffset,
      server,
      rawTitle: title,
      type,
      season,
      episode,
      category,
      imdbId: cleanImdbId,
      tmdbId: cleanTmdbId || cachedResolved?.tmdbId || tmdbId,
      title: type === 'tv' ? `${title} — S${season}:E${episode}` : title,
      backdrop: proxiedBackdrop
    }).replace(/</g, '\\u003c');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  <script>
    (function() {
      try {
        var noop = function() { return null; };
        try {
          Object.defineProperty(window, 'open', {
            configurable: false,
            writable: false,
            value: function(url) {
              console.info('[Stardusty ZERO-AD SHIELD] Neutralized ad popup:', url);
              return null;
            }
          });
        } catch(e) {
          window.open = function() { return null; };
        }
        window.alert = noop;
        window.confirm = function() { return false; };
        window.prompt = noop;

        // Neutralize programmatic clicks on rogue anchor popups
        try {
          var origAnchorClick = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function() {
            var href = this.getAttribute('href') || '';
            var target = this.getAttribute('target') || '';
            if (target === '_blank' || (/ad|pop|track|click|bet|casino|traffic/i.test(href))) {
              console.info('[Stardusty ZERO-AD SHIELD] Blocked programmatic anchor click:', href);
              return;
            }
            return origAnchorClick.apply(this, arguments);
          };
        } catch(e) {}

        // Neutralize simulated clicks on rogue advertising overlays and popunders
        document.addEventListener('click', function(e) {
          var target = e.target;
          while (target && target.tagName !== 'A') {
            target = target.parentElement;
          }
          if (target && target.tagName === 'A') {
            var href = target.getAttribute('href') || '';
            var isAd = /ads|traffic|popunder|onclick|track|doubleclick|betting|casino/i.test(href) ||
                       (target.target === '_blank' && !href.startsWith('http://localhost') && !href.startsWith('/'));
            if (isAd) {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              console.info('[Stardusty ZERO-AD SHIELD] Intercepted ad link:', href);
              return false;
            }
          }
        }, true);
      } catch (e) {}
    })();
  </script>
  <script src="/api/hls.min.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; background: #000; color: #fff; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    #player-root { position: relative; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; }
    video { width: 100%; height: 100%; border: 0; display: block; background: #000; }
    .hidden { display: none !important; }
    #loading-backdrop {
      position: absolute; inset: 0; z-index: 22;
      background-color: #0a0a0a;
      background-size: cover; background-position: center;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
      transition: opacity 0.28s ease;
      pointer-events: none;
    }
    #loading-backdrop::before {
      content: ''; position: absolute; inset: 0;
      background: radial-gradient(circle, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.85) 100%);
    }
    #loading-backdrop.fade-out { opacity: 0; }
    .netflix-spinner {
      position: relative; z-index: 2;
      width: 44px; height: 44px;
      border: 4px solid rgba(229, 9, 20, 0.25);
      border-top-color: #E50914;
      border-radius: 50%;
      animation: flix-spin 0.75s linear infinite;
    }
    @keyframes flix-spin { to { transform: rotate(360deg); } }
    #status-pill {
      position: absolute; top: 10px; left: 10px; z-index: 30;
      background: rgba(10, 10, 10, 0.78); border: 1px solid rgba(255,255,255,0.14);
      backdrop-filter: blur(8px); padding: 4px 10px; border-radius: 6px;
      font-size: 11px; font-weight: 600; color: #f5f5f5;
      display: flex; align-items: center; gap: 6px; pointer-events: none;
      transition: opacity 0.35s ease;
      max-width: calc(100% - 20px);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #status-badge {
      background: #E50914; color: #fff; font-size: 9px; font-weight: 800;
      padding: 2px 5px; border-radius: 4px; letter-spacing: 0.04em; shrink: 0;
    }
    #unmute-pill {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 35;
      background: rgba(229, 9, 20, 0.95); color: #fff; border: 1px solid rgba(255,255,255,0.3);
      padding: 10px 20px; border-radius: 999px; font-size: 13px; font-weight: 700;
      cursor: pointer; box-shadow: 0 8px 28px rgba(0,0,0,0.65);
      display: flex; align-items: center; gap: 8px;
    }
    #transport-overlay {
      position: absolute; bottom: 56px; left: 50%; transform: translateX(-50%); z-index: 28;
      display: flex; align-items: center; gap: 12px;
      background: rgba(14, 14, 14, 0.84); border: 1px solid rgba(255,255,255,0.16);
      backdrop-filter: blur(10px); padding: 6px 14px; border-radius: 999px;
      opacity: 0; transition: opacity 0.25s ease;
      box-shadow: 0 8px 24px rgba(0,0,0,0.7);
    }
    #player-root:hover #transport-overlay,
    #transport-overlay.show-briefly {
      opacity: 1;
    }
    .transport-btn {
      background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.18);
      color: #fff; font-size: 12px; font-weight: 700; padding: 6px 12px;
      border-radius: 999px; cursor: pointer; display: flex; align-items: center; gap: 5px;
      transition: all 0.15s ease; user-select: none;
    }
    .transport-btn:hover {
      background: #E50914; border-color: #E50914; transform: scale(1.04);
    }
    .transport-btn.primary {
      background: #E50914; border-color: #E50914; padding: 6px 16px;
    }
    #top-right-controls {
      position: absolute; top: 10px; right: 10px; z-index: 30;
      display: flex; align-items: center; gap: 6px; opacity: 0.75; transition: opacity 0.25s ease;
      flex-wrap: wrap; justify-content: flex-end; max-width: 72%;
    }
    body.in-iframe #top-right-controls {
      display: none !important;
    }
    body.in-iframe #transport-overlay {
      display: none !important;
    }
    #player-root:hover #top-right-controls { opacity: 1; }
    .mode-btn, .quality-select {
      background: rgba(18, 18, 18, 0.92); border: 1px solid rgba(255,255,255,0.22);
      color: #fff; font-size: 11px; font-weight: 600; padding: 5px 9px;
      border-radius: 6px; cursor: pointer; transition: all 0.15s ease;
      backdrop-filter: blur(8px);
    }
    .mode-btn:hover, .mode-btn.active { background: #E50914; border-color: #E50914; }
    .quality-select { outline: none; }
    .quality-select:focus { border-color: #E50914; }
    #native-fallback {
      position: absolute; inset: 0; z-index: 25;
      background: rgba(8, 10, 16, 0.92);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
      padding: 24px; text-align: center;
    }
    #native-fallback.hidden { display: none !important; }
    .retry-btn {
      background: #E50914; color: #fff; border: 0; border-radius: 6px;
      padding: 10px 18px; font-size: 13px; font-weight: 700; cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="player-root">
    <div id="loading-backdrop" style="${proxiedBackdrop ? `background-image:url('${proxiedBackdrop.replace(/'/g, "\\'")}');` : ''}">
      <div class="netflix-spinner"></div>
    </div>
    <div id="native-fallback" class="hidden">
      <p style="font-size:15px;font-weight:700;">Stream unavailable on the selected mirror</p>
      <p id="native-fallback-msg" style="font-size:12px;color:#a5a5b0;max-width:360px;">No direct .m3u8 or .mp4 link responded yet. Retry to scan all mirrors again.</p>
      <button id="btn-retry-stream" class="retry-btn" type="button">Retry Stream</button>
    </div>
    <div id="status-pill">
      <span id="status-badge">Stardusty 1080p</span>
      <span id="zero-ad-badge" style="background:rgba(70,211,105,0.22);color:#46d369;border:1px solid rgba(70,211,105,0.45);font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;letter-spacing:0.04em;">NATIVE HLS</span>
      <span id="status-text">Loading stream...</span>
    </div>
    <button id="unmute-pill" class="hidden">🔊 Tap to Unmute Sound</button>
    <div id="transport-overlay" class="show-briefly">
      <button id="btn-rewind-10" class="transport-btn" title="Rewind 10 seconds">↺ -10s</button>
      <button id="btn-play-pause" class="transport-btn primary" title="Play / Pause">⏸ Pause</button>
      <button id="btn-forward-10" class="transport-btn" title="Forward 10 seconds">+10s ↻</button>
    </div>
    <div id="top-right-controls">
      <div id="mode-switch" style="display:flex;gap:6px;"></div>
    </div>
    <video id="hls-video" controls autoplay playsinline preload="auto" crossorigin="anonymous" poster="${proxiedBackdrop ? proxiedBackdrop.replace(/"/g, '&quot;') : ''}"></video>
  </div>
  <script>
    (function() {
      if (window.self !== window.top) {
        document.body.classList.add('in-iframe');
      }
      var CFG = ${serializedConfig};
      var video = document.getElementById('hls-video');
      var nativeFallback = document.getElementById('native-fallback');
      var nativeFallbackMsg = document.getElementById('native-fallback-msg');
      var btnRetryStream = document.getElementById('btn-retry-stream');
      var loadingBackdrop = document.getElementById('loading-backdrop');
      var statusPill = document.getElementById('status-pill');
      var statusBadge = document.getElementById('status-badge');
      var statusText = document.getElementById('status-text');
      var unmutePill = document.getElementById('unmute-pill');
      var transportOverlay = document.getElementById('transport-overlay');
      var btnRewind10 = document.getElementById('btn-rewind-10');
      var btnPlayPause = document.getElementById('btn-play-pause');
      var btnForward10 = document.getElementById('btn-forward-10');
      var modeSwitch = document.getElementById('mode-switch');
      var currentHls = null;
      var hidePillTimer = null;
      var transportTimer = null;
      var activeWatchdog = null;
      var userHasInteracted = false;

      var audioCtx = null;
      var boostGainNode = null;
      var vocalEqNode = null;
      var bassEqNode = null;
      var mediaSourceAttached = false;
      var currentBoostLevel = 1.0;

      function flashTransportOverlay() {
        if (!transportOverlay) return;
        transportOverlay.classList.add('show-briefly');
        if (transportTimer) clearTimeout(transportTimer);
        transportTimer = setTimeout(function() {
          transportOverlay.classList.remove('show-briefly');
        }, 2500);
      }
      flashTransportOverlay();

      function syncPlayPauseUI() {
        if (btnPlayPause) {
          btnPlayPause.textContent = video.paused ? '▶ Play' : '⏸ Pause';
        }
        if (window.parent && window.parent !== window) {
          try {
            window.parent.postMessage({
              type: 'PLAYER_PLAYBACK_STATE',
              paused: video.paused,
              currentTime: video.currentTime,
              duration: Number.isFinite(video.duration) ? video.duration : 0,
              volume: video.volume,
              muted: video.muted
            }, '*');
          } catch (e) {}
        }
      }

      function postPlayerOptions() {
        if (!window.parent || window.parent === window) return;
        var qualities = [];
        var audioTracks = [];
        var subtitleTracks = [];

        if (currentHls) {
          var bestQualityByHeight = {};
          (currentHls.levels || []).forEach(function(level, index) {
            var height = Number(level.height) || 0;
            if (!height) return;
            var quality = bestQualityByHeight[height];
            if (!quality || (Number(level.bitrate) || 0) > quality.bitrate) {
              bestQualityByHeight[height] = {
                index: index,
                height: height,
                bitrate: Number(level.bitrate) || 0,
                label: height >= 2160 ? '4K' : height + 'p'
              };
            }
          });
          qualities = Object.keys(bestQualityByHeight)
            .map(function(height) { return bestQualityByHeight[height]; })
            .sort(function(left, right) { return right.height - left.height; });

          audioTracks = (currentHls.audioTracks || []).map(function(track, index) {
            var isOriginal = Boolean(track.default);
            return {
              index: index,
              label: String(track.name || track.lang || 'Audio ' + (index + 1)),
              language: String(track.lang || ''),
              isOriginal: isOriginal
            };
          });

          subtitleTracks = (currentHls.subtitleTracks || []).map(function(track, index) {
            return {
              index: index,
              label: String(track.name || track.lang || 'Subtitles ' + (index + 1)),
              language: String(track.lang || '')
            };
          });
        }

        if (audioTracks.length === 0 && video.audioTracks) {
          for (var audioIndex = 0; audioIndex < video.audioTracks.length; audioIndex++) {
            var nativeAudio = video.audioTracks[audioIndex];
            audioTracks.push({
              index: audioIndex,
              label: String(nativeAudio.label || nativeAudio.language || 'Audio ' + (audioIndex + 1)),
              language: String(nativeAudio.language || ''),
              isOriginal: false
            });
          }
        }

        var activeSubtitleIndex = currentHls ? currentHls.subtitleTrack : -1;
        if (subtitleTracks.length === 0 && video.textTracks) {
          for (var subtitleIndex = 0; subtitleIndex < video.textTracks.length; subtitleIndex++) {
            var nativeSubtitle = video.textTracks[subtitleIndex];
            var label = String(nativeSubtitle.label || nativeSubtitle.language || '');
            if (!label || nativeSubtitle.kind === 'metadata') continue;
            subtitleTracks.push({
              index: subtitleIndex,
              label: label,
              language: String(nativeSubtitle.language || '')
            });
            if (nativeSubtitle.mode === 'showing' && activeSubtitleIndex < 0) {
              activeSubtitleIndex = subtitleIndex;
            }
          }
        }

        var nativeAudioIndex = -1;
        if (video.audioTracks) {
          for (var enabledAudioIndex = 0; enabledAudioIndex < video.audioTracks.length; enabledAudioIndex++) {
            if (video.audioTracks[enabledAudioIndex].enabled) {
              nativeAudioIndex = enabledAudioIndex;
              break;
            }
          }
        }

        try {
          window.parent.postMessage({
            type: 'PLAYER_OPTIONS',
            qualities: qualities,
            audioTracks: audioTracks,
            subtitleTracks: subtitleTracks,
            qualityIndex: currentHls ? currentHls.currentLevel : -1,
            audioIndex: currentHls ? currentHls.audioTrack : nativeAudioIndex,
            subtitleIndex: activeSubtitleIndex,
            source: currentHls ? 'hls' : 'provider'
          }, '*');
        } catch (e) {}
      }

      if (window.self !== window.top) {
        video.controls = false;
      }
      video.addEventListener('timeupdate', syncPlayPauseUI);
      video.addEventListener('durationchange', syncPlayPauseUI);
      video.addEventListener('volumechange', syncPlayPauseUI);
      video.addEventListener('loadedmetadata', postPlayerOptions);
      if (video.textTracks && video.textTracks.addEventListener) {
        video.textTracks.addEventListener('addtrack', postPlayerOptions);
      }

      function togglePlayPause() {
        userHasInteracted = true;
        if (video.paused) {
          video.play().catch(function() {});
          setStatus('PLAYING', CFG.title, true);
        } else {
          video.pause();
          setStatus('PAUSED', CFG.title, true);
        }
        flashTransportOverlay();
        syncPlayPauseUI();
      }

      function seekRelative(deltaSeconds) {
        userHasInteracted = true;
        var delta = Number(deltaSeconds) || 0;
        if (!delta) return;
        var label = delta > 0 ? '+' + delta + 's Forward' : delta + 's Rewind';
        setStatus(delta > 0 ? '↻ +' + delta + 's' : '↺ ' + delta + 's', label + ' · ' + CFG.title, true);
        flashTransportOverlay();
        var target = Math.max(0, (video.currentTime || 0) + delta);
        if (video.duration && isFinite(video.duration)) {
          target = Math.min(video.duration, target);
        }
        try {
          video.currentTime = target;
        } catch (e) {}
      }

      if (btnRewind10) {
        btnRewind10.onclick = function(e) {
          e.stopPropagation();
          seekRelative(-10);
        };
      }
      if (btnPlayPause) {
        btnPlayPause.onclick = function(e) {
          e.stopPropagation();
          togglePlayPause();
        };
      }
      if (btnForward10) {
        btnForward10.onclick = function(e) {
          e.stopPropagation();
          seekRelative(10);
        };
      }

      video.addEventListener('play', syncPlayPauseUI);
      video.addEventListener('pause', syncPlayPauseUI);

      document.addEventListener('keydown', function(e) {
        if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
          e.preventDefault();
          togglePlayPause();
        } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
          e.preventDefault();
          seekRelative(-10);
        } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
          e.preventDefault();
          seekRelative(10);
        }
      });

      window.addEventListener('message', function(ev) {
        if (!ev || !ev.data || typeof ev.data !== 'object') return;
        if (ev.data.type === 'TOGGLE_PLAY') {
          togglePlayPause();
        } else if (ev.data.type === 'SEEK_RELATIVE') {
          seekRelative(ev.data.delta);
        }
      });

      function hideLoadingBackdrop() {
        if (loadingBackdrop && !loadingBackdrop.classList.contains('fade-out')) {
          loadingBackdrop.classList.add('fade-out');
        }
      }

      function ensureAudioBooster() {
        if (currentBoostLevel <= 1.05 && !mediaSourceAttached) {
          return;
        }
        try {
          var AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          if (!audioCtx) {
            audioCtx = new AudioCtx();
          }
          var attachGraph = function() {
            if (mediaSourceAttached || !audioCtx || audioCtx.state !== 'running') return;
            try {
              var source = audioCtx.createMediaElementSource(video);
              mediaSourceAttached = true;

              vocalEqNode = audioCtx.createBiquadFilter();
              vocalEqNode.type = 'peaking';
              vocalEqNode.frequency.value = 2200;
              vocalEqNode.Q.value = 1.0;
              vocalEqNode.gain.value = 3.5;

              bassEqNode = audioCtx.createBiquadFilter();
              bassEqNode.type = 'lowshelf';
              bassEqNode.frequency.value = 110;
              bassEqNode.gain.value = 2.0;

              var compressor = audioCtx.createDynamicsCompressor();
              compressor.threshold.value = -24;
              compressor.knee.value = 18;
              compressor.ratio.value = 3.5;
              compressor.attack.value = 0.003;
              compressor.release.value = 0.22;

              boostGainNode = audioCtx.createGain();
              boostGainNode.gain.value = currentBoostLevel;

              source.connect(bassEqNode);
              bassEqNode.connect(vocalEqNode);
              vocalEqNode.connect(compressor);
              compressor.connect(boostGainNode);
              boostGainNode.connect(audioCtx.destination);
            } catch (err) {}
          };

          if (audioCtx.state === 'suspended') {
            audioCtx.resume().then(attachGraph).catch(function() {});
          } else if (audioCtx.state === 'running') {
            attachGraph();
          }
        } catch (e) {}
      }

      function applyAudioBoost(gainVal) {
        var numeric = Number(gainVal) || 1.0;
        currentBoostLevel = Math.max(1.0, Math.min(4.0, numeric));
        video.muted = false;
        video.volume = 1.0;
        if (currentBoostLevel > 1.05 || mediaSourceAttached) {
          ensureAudioBooster();
        }
        if (boostGainNode && audioCtx) {
          boostGainNode.gain.setTargetAtTime(currentBoostLevel, audioCtx.currentTime, 0.05);
        }
        setStatus('Audio ' + currentBoostLevel.toFixed(1) + 'x', 'Volume boost active', true);
      }

      function applyAudioTrack(index) {
        if (currentHls && currentHls.audioTracks && index >= 0 && index < currentHls.audioTracks.length) {
          currentHls.audioTrack = index;
        } else if (video.audioTracks && index >= 0 && index < video.audioTracks.length) {
          for (var i = 0; i < video.audioTracks.length; i++) {
            video.audioTracks[i].enabled = i === index;
          }
        }
        userHasInteracted = true;
        postPlayerOptions();
      }

      function applySubtitleTrack(index) {
        if (currentHls && currentHls.subtitleTracks && currentHls.subtitleTracks.length > 0) {
          if (index >= 0 && index < currentHls.subtitleTracks.length) {
            currentHls.subtitleTrack = index;
          } else {
            currentHls.subtitleTrack = -1;
          }
        } else if (video.textTracks) {
          for (var i = 0; i < video.textTracks.length; i++) {
            video.textTracks[i].mode = i === index ? 'showing' : 'disabled';
          }
        }
        postPlayerOptions();
      }

      function attachExternalSubtitles(list) {
        if (!Array.isArray(list) || list.length === 0) return;
        var existing = video.querySelectorAll('track[data-flix-sub="1"]');
        if (existing.length > 0) return;
        list.forEach(function(sub) {
          if (!sub || !sub.url) return;
          var tr = document.createElement('track');
          tr.kind = 'subtitles';
          tr.label = sub.label || 'Subtitles';
          tr.srclang = sub.lang || 'en';
          tr.src = sub.url;
          tr.setAttribute('data-flix-sub', '1');
          video.appendChild(tr);
        });
        setTimeout(postPlayerOptions, 150);
      }

      function forceUnmuteOnInteraction() {
        userHasInteracted = true;
        if (video) {
          video.muted = false;
          video.volume = 1.0;
          unmutePill.classList.add('hidden');
        }
        if (currentBoostLevel > 1.05 || mediaSourceAttached) {
          ensureAudioBooster();
        }
      }

      document.addEventListener('click', forceUnmuteOnInteraction);
      document.addEventListener('touchstart', forceUnmuteOnInteraction, { passive: true });
      document.addEventListener('keydown', forceUnmuteOnInteraction);

      unmutePill.onclick = function(e) {
        e.stopPropagation();
        userHasInteracted = true;
        unmutePill.classList.add('hidden');
        if (video) {
          video.muted = false;
          video.volume = 1.0;
          if (currentBoostLevel > 1.05) ensureAudioBooster();
          video.play().catch(function() {});
        }
      };

      video.addEventListener('play', function() {
        if (!video.muted) {
          video.volume = 1.0;
          unmutePill.classList.add('hidden');
        }
      });

      video.addEventListener('volumechange', function() {
        if (!video.muted && video.volume > 0) {
          unmutePill.classList.add('hidden');
        }
      });

      function setStatus(badge, msg, autoHide) {
        if (statusBadge && badge) statusBadge.textContent = badge;
        if (statusText) statusText.textContent = msg;
        if (statusPill) statusPill.style.opacity = '1';
        if (hidePillTimer) clearTimeout(hidePillTimer);
        if (autoHide) {
          hidePillTimer = setTimeout(function() {
            if (statusPill) statusPill.style.opacity = '0';
          }, 2200);
        }
      }

      function applyQualityIndex(index) {
        if (!currentHls || !currentHls.levels || index < 0 || index >= currentHls.levels.length) return;
        currentHls.currentLevel = index;
        postPlayerOptions();
      }

      window.addEventListener('message', function(ev) {
        if (!ev || !ev.data || typeof ev.data !== 'object') return;
        if (ev.data.type === 'TOGGLE_PLAY') {
          togglePlayPause();
        } else if (ev.data.type === 'SEEK_RELATIVE' && typeof ev.data.delta === 'number') {
          seekRelative(ev.data.delta);
        } else if (ev.data.type === 'SET_QUALITY' && Number.isInteger(ev.data.index)) {
          applyQualityIndex(ev.data.index);
        } else if (ev.data.type === 'SET_SPEED' && typeof ev.data.speed === 'number') {
          video.playbackRate = ev.data.speed;
        } else if (ev.data.type === 'SET_AUDIO_TRACK' && Number.isInteger(ev.data.index)) {
          applyAudioTrack(ev.data.index);
        } else if (ev.data.type === 'SET_SUBTITLE_TRACK') {
          applySubtitleTrack(Number.isInteger(ev.data.index) ? ev.data.index : -1);
        } else if (ev.data.type === 'SEEK_TO' && typeof ev.data.time === 'number' && Number.isFinite(video.duration)) {
          video.currentTime = Math.max(0, Math.min(video.duration, ev.data.time));
        } else if (ev.data.type === 'SET_AUDIO_BOOST' && ev.data.boost) {
          userHasInteracted = true;
          video.muted = false;
          applyAudioBoost(Number(ev.data.boost));
        }
      });

      function startVideoPlayback() {
        video.volume = 1.0;
        var p = video.play();
        if (p !== undefined) {
          p.then(function() {
            if (!video.muted) {
              unmutePill.classList.add('hidden');
            }
            setStatus('PLAYING', CFG.title, true);
            syncPlayPauseUI();
          }).catch(function() {
            video.muted = true;
            unmutePill.classList.remove('hidden');
            video.play().then(function() {
              setStatus('PLAYING', CFG.title, true);
              syncPlayPauseUI();
            }).catch(function() {});
          });
        }
        setTimeout(function() {
          if (video.paused && video.readyState >= 2) {
            video.muted = true;
            unmutePill.classList.remove('hidden');
            video.play().then(syncPlayPauseUI).catch(function() {});
          }
        }, 300);
      }

      video.addEventListener('loadeddata', function() {
        if (video.paused) {
          startVideoPlayback();
        }
      });

      function showNativeFallback(msg) {
        if (activeWatchdog) {
          clearTimeout(activeWatchdog);
          activeWatchdog = null;
        }
        if (currentHls) {
          try { currentHls.destroy(); } catch (e) {}
          currentHls = null;
        }
        hideLoadingBackdrop();
        if (nativeFallbackMsg && msg) {
          nativeFallbackMsg.textContent = msg;
        }
        if (nativeFallback) {
          nativeFallback.classList.remove('hidden');
        }
        setStatus('RETRY', CFG.title, false);
        postPlayerOptions();
      }

      if (btnRetryStream) {
        btnRetryStream.onclick = function() {
          if (nativeFallback) nativeFallback.classList.add('hidden');
          if (loadingBackdrop) loadingBackdrop.classList.remove('fade-out');
          bootPlayer(true);
        };
      }

      function playHlsStream(index, attemptCount) {
        var currentAttempt = attemptCount || 1;
        if (!CFG.streams || !CFG.streams[index]) {
          showNativeFallback('No direct .m3u8 or .mp4 stream responded yet. Click Retry to scan servers again.');
          return;
        }
        var advanceOrFallback = function() {
          if (currentAttempt < CFG.streams.length) {
            playHlsStream((index + 1) % CFG.streams.length, currentAttempt + 1);
          } else {
            showNativeFallback('All direct stream mirrors failed to load. Click Retry to switch mirrors.');
          }
        };
        if (activeWatchdog) {
          clearTimeout(activeWatchdog);
          activeWatchdog = null;
        }
        if (nativeFallback) nativeFallback.classList.add('hidden');
        var proxiedUrl = CFG.streams[index];
        video.classList.remove('hidden');
        if (CFG.backdrop) video.poster = CFG.backdrop;
        var serverLabels = {
          nitro: 'Nitro [Multi-Lang] 1080p',
          mahalala: 'Mahalala [Multi-Lang] 1080p',
          multibill: 'Multi-bill [Multi-Lang] 1080p',
          awsply: 'AwsPly [Multi-Lang] 1080p',
          castvid: 'CastVid 1080p',
          stremfx: 'StremFx 1080p',
          purewave: 'PureWave 1080p',
          citadel: 'Citadel 1080p',
          vixo: 'Vixo 1080p',
          prvibd: 'Prvibd 1080p',
          ophm: 'Ophm 1080p',
          vidstpm: 'VidStpM 1080p',
          shownitro: 'ShowNitro 1080p',
          vidhindi: 'VidHindi [Bollywood/Hindi] 1080p',
          videmd: 'VidEmd 1080p',
          videmt: 'VidEmt 1080p',
          vidfk: 'VidFk 1080p',
          vidmv: 'VidMv 1080p',
          vidpro: 'VidPro 1080p',
          vidbo: 'VidBo 1080p',
          vidsrc_pm: 'Nitro [Multi-Lang] 1080p',
          vidsrc_cc: 'VidSrc v2 1080p',
          multiembed: 'MultiEmbed 1080p',
          autoembed: 'AutoEmbed 1080p'
        };
        var badge = serverLabels[CFG.server] || 'Stardusty 1080p';
        setStatus(badge, 'Loading ' + CFG.title + '...', false);
        highlightButton('hls-' + index);

        var isMp4Stream = /\\.mp4(\\?|$)/i.test(proxiedUrl);
        if (!isMp4Stream && window.Hls && Hls.isSupported()) {
          if (currentHls) {
            try { currentHls.destroy(); } catch (e) {}
          }
          var hls = new Hls({
            enableWorker: true,
            startFragPrefetch: true,
            capLevelToPlayerSize: false,
            startLevel: -1,
            abrEwmaDefaultEstimate: 22000000,
            abrBandWidthFactor: 0.92,
            abrBandWidthUpFactor: 0.85,
            maxBufferLength: 20,
            maxMaxBufferLength: 60,
            backBufferLength: 30,
            maxBufferHole: 0.4,
            highBufferWatchdogPeriod: 2,
            nudgeOffset: 0.15,
            nudgeMaxRetry: 3,
            manifestLoadingTimeOut: 9000,
            manifestLoadingMaxRetry: 2,
            levelLoadingTimeOut: 9000,
            levelLoadingMaxRetry: 2,
            fragLoadingTimeOut: 9000,
            fragLoadingMaxRetry: 2,
            fragLoadingRetryDelay: 250
          });
          currentHls = hls;
          var frameStarted = false;
          var abrRamped = false;

          var onFrameCheck = function() {
            if (video.currentTime > 0.05 && !video.paused) {
              if (!frameStarted) {
                frameStarted = true;
                if (activeWatchdog) {
                  clearTimeout(activeWatchdog);
                  activeWatchdog = null;
                }
                hideLoadingBackdrop();
                setStatus('PLAYING', CFG.title, true);
                syncPlayPauseUI();
              }
              if (!abrRamped && video.currentTime > 0.35 && currentHls === hls) {
                abrRamped = true;
                postPlayerOptions();
              }
            }
          };

          video.addEventListener('timeupdate', onFrameCheck);
          video.addEventListener('playing', onFrameCheck);

          activeWatchdog = setTimeout(function() {
            var hasBufferedData = video.readyState >= 1 || (video.buffered && video.buffered.length > 0);
            if (!frameStarted && video.currentTime <= 0.05 && !hasBufferedData) {
              video.removeEventListener('timeupdate', onFrameCheck);
              video.removeEventListener('playing', onFrameCheck);
              advanceOrFallback();
            }
          }, 11000);

          hls.on(Hls.Events.MANIFEST_PARSED, function() {
            if (hls.levels && hls.levels.length > 1) {
              var bestIdx = -1;
              var bestH = -1;
              for (var li = 0; li < hls.levels.length; li++) {
                var lh = Number(hls.levels[li] && hls.levels[li].height) || 0;
                if (lh > bestH) {
                  bestH = lh;
                  bestIdx = li;
                }
              }
              if (bestIdx >= 0) {
                hls.startLevel = bestIdx;
                hls.loadLevel = bestIdx;
              }
            }
            hideLoadingBackdrop();
            postPlayerOptions();
            startVideoPlayback();
          });
          hls.on(Hls.Events.LEVEL_SWITCHED, postPlayerOptions);
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, postPlayerOptions);
          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, postPlayerOptions);

          hls.on(Hls.Events.ERROR, function(ev, data) {
            if (!data) return;
            if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
              return;
            }
            var isAuthOrNotFound = data.response && (data.response.code === 401 || data.response.code === 403 || data.response.code === 404);
            var isManifestOrFragError =
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT;

            if (isAuthOrNotFound || isManifestOrFragError || data.fatal) {
              if (data.fatal && data.type === Hls.ErrorTypes.MEDIA_ERROR && frameStarted) {
                hls.recoverMediaError();
                return;
              }
              if (activeWatchdog) {
                clearTimeout(activeWatchdog);
                activeWatchdog = null;
              }
              video.removeEventListener('timeupdate', onFrameCheck);
              video.removeEventListener('playing', onFrameCheck);
              advanceOrFallback();
            }
          });

          hls.loadSource(proxiedUrl);
          hls.attachMedia(video);
        } else {
          video.src = proxiedUrl;
          video.addEventListener('loadeddata', function() {
            hideLoadingBackdrop();
            setStatus('PLAYING', CFG.title, true);
            postPlayerOptions();
            startVideoPlayback();
          }, { once: true });
          video.addEventListener('error', function() {
            advanceOrFallback();
          }, { once: true });
        }
      }

      function highlightButton(id) {
        var btns = modeSwitch.querySelectorAll('.mode-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-id') === id) btns[i].classList.add('active');
          else btns[i].classList.remove('active');
        }
      }

      function rebuildSourceButtons() {
        modeSwitch.innerHTML = '';
        if (CFG.streams && CFG.streams.length > 0) {
          CFG.streams.slice(0, 3).forEach(function(_, idx) {
            var b = document.createElement('button');
            b.className = 'mode-btn';
            b.setAttribute('data-id', 'hls-' + idx);
            b.textContent = 'Source ' + (idx + 1);
            b.onclick = function() { playHlsStream(idx); };
            modeSwitch.appendChild(b);
          });
        }
      }

      rebuildSourceButtons();

      function getInitialStreamIndex() {
        if (!CFG.streams || CFG.streams.length === 0) return 0;
        var offset = Number(CFG.preferredStreamOffset) || 0;
        return offset > 0 && offset < CFG.streams.length ? offset : 0;
      }

      function bootPlayer(forceRefresh) {
        if (CFG.subtitles && CFG.subtitles.length > 0) {
          attachExternalSubtitles(CFG.subtitles);
        }

        if (!forceRefresh && CFG.streams && CFG.streams.length > 0) {
          playHlsStream(getInitialStreamIndex());
          return;
        }

        var mounted = false;
        var fastFallbackTimer = setTimeout(function() {
          if (!mounted) {
            mounted = true;
            showNativeFallback('Stream request timed out. Click Retry to scan mirrors again.');
          }
        }, 8500);

        setStatus('Stardusty 1080p', 'Securing direct 1080p HLS stream...', false);
        var resolveUrl = '/api/resolve-stream?type=' + encodeURIComponent(CFG.type) +
          '&imdbId=' + encodeURIComponent(CFG.imdbId || '') +
          '&tmdbId=' + encodeURIComponent(CFG.tmdbId || '') +
          '&season=' + encodeURIComponent(CFG.season || 1) +
          '&episode=' + encodeURIComponent(CFG.episode || 1) +
          '&server=' + encodeURIComponent(CFG.server || 'vidsrc_pm') +
          '&title=' + encodeURIComponent(CFG.rawTitle || CFG.title || '');
        fetch(resolveUrl)
          .then(function(res) { return res.json(); })
          .then(function(data) {
            if (mounted) return;
            clearTimeout(fastFallbackTimer);
            mounted = true;
            if (data && data.subtitles && data.subtitles.length > 0) {
              CFG.subtitles = data.subtitles;
              attachExternalSubtitles(data.subtitles);
            }
            if (data && data.proxiedStreams && data.proxiedStreams.length > 0) {
              CFG.streams = data.proxiedStreams;
              rebuildSourceButtons();
              playHlsStream(getInitialStreamIndex());
            } else {
              showNativeFallback('No direct .m3u8 or .mp4 link was found on this mirror.');
            }
          })
          .catch(function() {
            if (mounted) return;
            clearTimeout(fastFallbackTimer);
            mounted = true;
            showNativeFallback('Network error resolving stream link. Click Retry.');
          });
      }

      bootPlayer();
    })();
  </script>
</body>
</html>`);
  });

  app.all(['/api/live-channels', '/api/channel-art'], (_req, res) => {
    res.sendStatus(404);
  });

  app.all('/api/auto-deploy', (req, res) => {
    const authKey = String(req.query.key || req.headers['x-deploy-key'] || '');
    const expectedKey = process.env.DEPLOY_KEY || 'stardusty_auto_deploy_2026';
    if (authKey !== expectedKey) {
      return res.status(401).json({ error: 'Unauthorized: Invalid deploy key' });
    }
    res.json({ ok: true, message: 'Auto-deployment started in background' });

    const deployProc = spawn('sh', ['-c', 'git pull && npm run build && pm2 restart flix'], {
      cwd: path.resolve(__dirname),
      detached: true,
      stdio: 'ignore'
    });
    deployProc.unref();
  });

  app.get('/robots.txt', (req, res) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'https';
    const host = String(req.get('host') || 'stardusty.app');
    const origin = `${proto}://${host}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt(origin));
  });

  app.get('/sitemap.xml', (req, res) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'https';
    const host = String(req.get('host') || 'stardusty.net');
    const origin = `${proto}://${host}`;
    const dynamicEntries: SitemapCatalogEntry[] = [
      ...MOCK_MEDIA_CATALOG,
      ...SOUTH_ASIA_CATALOG,
      ...KDRAMA_CATALOG,
      ...(catalogUpdatesSnapshot?.comingSoon || []).map((item) => ({
        id: item.id,
        media_type: item.media_type,
        release_date: item.catalog_date
      })),
      ...(catalogUpdatesSnapshot?.newEpisodes || []).map((item) => ({
        id: item.id,
        media_type: item.media_type,
        first_air_date: item.catalog_date
      }))
    ];
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(buildSitemapXml(origin, dynamicEntries, undefined, DEFAULT_SEO_CATEGORY_PATHS));
  });

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(__dirname, 'dist'));
  if (!isProd) {
    const viteModule = (await import('vite')) as any;
    const createViteServer =
      typeof viteModule.createServer === 'function'
        ? viteModule.createServer
        : viteModule.default?.createServer || viteModule.default;
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), { maxAge: '1y', immutable: true })
    );
    app.use(
      express.static(distPath, {
        etag: true,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (/\.(png|jpg|jpeg|webp|avif|svg|ico|woff2?|mp4|webm)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          }
        }
      })
    );
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|cjs|css|map|wasm|json)$/i.test(req.path)
      ) {
        res.status(404).setHeader('Cache-Control', 'no-store').type('text/plain').send('Asset not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  void refreshCatalogUpdates().catch((error: unknown) => {
    console.warn('[catalog-sync] Initial refresh failed; the API will retry on demand.', error);
  });
  const catalogSyncTimer = setInterval(() => {
    void refreshCatalogUpdates().catch((error: unknown) => {
      console.warn('[catalog-sync] Scheduled refresh failed; keeping the last snapshot.', error);
    });
  }, CATALOG_SYNC_INTERVAL_MS);
  catalogSyncTimer.unref();

  // Pre-warm top featured & popular streams gently on server startup for 0ms initial playback
  const startupWarmupQueue: Array<{
    type: 'movie' | 'tv';
    imdbId: string;
    tmdbId: string;
    title: string;
    category: string;
  }> = [
    { type: 'movie', imdbId: 'tt15239678', tmdbId: '693134', title: 'Dune: Part Two', category: 'movie' },
    { type: 'movie', imdbId: 'tt1187043', tmdbId: '20453', title: '3 Idiots', category: 'bollywood' },
    { type: 'movie', imdbId: 'tt6263850', tmdbId: '533535', title: 'Deadpool & Wolverine', category: 'movie' },
    { type: 'movie', imdbId: 'tt0137523', tmdbId: '550', title: 'Fight Club', category: 'movie' },
    { type: 'tv', imdbId: 'tt1190634', tmdbId: '76479', title: 'The Boys', category: 'tv' },
    { type: 'movie', imdbId: 'tt8178634', tmdbId: '579974', title: 'RRR (Rise Roar Revolt)', category: 'bollywood' }
  ];

  void (async () => {
    for (const item of startupWarmupQueue) {
      await resolveStreamForRequest({
        type: item.type,
        imdbId: item.imdbId,
        tmdbId: item.tmdbId,
        season: 1,
        episode: 1,
        title: item.title,
        category: item.category,
        trailerKey: 'Way9Dexny3w'
      }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1200));
    }
  })();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
