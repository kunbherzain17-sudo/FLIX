export interface VidQueenCandidate {
  rawUrl: string;
  proxiedUrl: string;
  sourceTag: string;
  maxHeight: number;
  ttfbMs: number;
  durationSec: number;
  hasEndlist: boolean;
  isMultiVariant?: boolean;
  origIdx?: number;
}

export type VidQueenServerId =
  | 'vidqueen_auto'
  | 'vidqueen_bloodstone'
  | 'vidqueen_blackhole'
  | 'vidqueen_obsidian'
  | 'vidqueen_garnet'
  | 'vidqueen_ruby'
  | 'vidqueen_jet'
  | 'vidgold'
  | 'vidrift'
  | 'cinezo'
  | 'vidcine'
  | 'vidmario'
  | 'vidbolt'
  | 'vidora'
  | 'vidlink_pro'
  | 'vidup'
  | 'vsembed'
  | string;

const PREVIEW_CLIP_URL_REGEX =
  /(?:^|[/_.-])(?:index_preview|preview(?:[_/.-]\d+)?|sample|trailer|teaser|short_clip|promo)(?:$|[/_.-])/i;

/**
 * Detects known 10-minute preview / sample / trailer clip playlist URLs
 * (e.g. `.../480/index_preview_266.m3u8`).
 */
export function isPreviewOrShortClipUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let target = rawUrl.trim();
  try {
    const parsed = new URL(target, 'http://local');
    const nested = parsed.searchParams.get('url');
    if (nested) target = nested;
    if (PREVIEW_CLIP_URL_REGEX.test(new URL(target, 'http://local').pathname)) {
      return true;
    }
  } catch {
    if (PREVIEW_CLIP_URL_REGEX.test(target)) return true;
  }
  return PREVIEW_CLIP_URL_REGEX.test(target);
}

/**
 * Sums all `#EXTINF:<duration>` segments inside a media `.m3u8` playlist.
 * Returns 0 for master playlists (`#EXT-X-STREAM-INF`) or playlists without EXTINF tags.
 */
export function sumM3u8DurationSeconds(rawM3u8: string): {
  durationSec: number;
  hasEndlist: boolean;
  isMaster: boolean;
  segmentCount: number;
} {
  if (!rawM3u8 || typeof rawM3u8 !== 'string') {
    return { durationSec: 0, hasEndlist: false, isMaster: false, segmentCount: 0 };
  }
  const isMaster = rawM3u8.includes('#EXT-X-STREAM-INF');
  const hasEndlist = rawM3u8.includes('#EXT-X-ENDLIST');
  if (isMaster) {
    return { durationSec: 0, hasEndlist, isMaster: true, segmentCount: 0 };
  }
  let durationSec = 0;
  let segmentCount = 0;
  for (const line of rawM3u8.split(/\r?\n/)) {
    const match = line.trim().match(/^#EXTINF:\s*([\d.]+)/i);
    if (match) {
      const val = Number(match[1]);
      if (Number.isFinite(val) && val > 0) {
        durationSec += val;
        segmentCount += 1;
      }
    }
  }
  return { durationSec, hasEndlist, isMaster: false, segmentCount };
}

/**
 * Rejects VOD media playlists that are shorter than a real movie / episode
 * (eliminates 600s 10-minute preview clips served as full movies).
 */
export function isVodDurationValid(
  type: 'movie' | 'tv',
  category: string | undefined,
  durationSec: number,
  hasEndlist: boolean
): boolean {
  if (!hasEndlist || !(durationSec > 0)) {
    return true;
  }
  const minDuration = type === 'movie' ? 2700 : category === 'anime' ? 600 : 660;
  return durationSec >= minDuration;
}

/**
 * Extracts height and bandwidth from `#EXT-X-STREAM-INF` blocks and filters master variants
 * so whenever `>= minPreferredHeight` (default 1080p) exists, all lower `< 1080p` tiers are excluded
 * and variants are ordered highest resolution first (4K -> 1440p -> 1080p).
 */
export function filterAndSortMasterVariants<
  T extends { height: number; bandwidth?: number }
>(variants: ReadonlyArray<T>, minPreferredHeight = 1080): T[] {
  const valid = [...variants].sort(
    (a, b) => (b.height || 0) - (a.height || 0) || (b.bandwidth || 0) - (a.bandwidth || 0)
  );
  if (valid.length <= 1) return valid;
  const hdOrHigher = valid.filter((v) => (v.height || 0) >= minPreferredHeight);
  if (hdOrHigher.length > 0) {
    return hdOrHigher;
  }
  const maxHeight = Math.max(...valid.map((v) => v.height || 0));
  if (maxHeight >= 720) {
    const atLeast720 = valid.filter((v) => (v.height || 0) >= 720);
    return atLeast720.length > 0 ? atLeast720 : valid;
  }
  return valid;
}

/**
 * Resolves track language conservatively so unknown/ambiguous provider labels do NOT
 * silently masquerade as a K-Drama / Anime / Bollywood Original language when they might be English.
 */
export function resolveTrackLangSafely(params: {
  rawLang?: string;
  tsPidLang?: string;
  tsPidCount: number;
  originalLanguageCode: string;
}): { code: string; isOriginal: boolean; inferredFromDefault: boolean } {
  const cleanRaw = (params.rawLang || '').trim().toLowerCase();
  const cleanPid = (params.tsPidLang || '').trim().toLowerCase();
  const orig = (params.originalLanguageCode || 'en').toLowerCase();

  const normalize = (val: string): string => {
    if (!val || /^(und|qaa|mul|unknown|default|main|audio(?:\s*\d+)?)$/i.test(val)) return '';
    if (/^(orig|original|native)$/i.test(val)) return orig;
    if (/^(en|eng|english)$/i.test(val)) return 'en';
    if (/^(ko|kor|korean)$/i.test(val)) return 'ko';
    if (/^(hi|hin|hindi)$/i.test(val)) return 'hi';
    if (/^(ja|jpn|japanese)$/i.test(val)) return 'ja';
    if (/^(ur|urd|urdu)$/i.test(val)) return 'ur';
    if (/^(ta|tam|tamil)$/i.test(val)) return 'ta';
    if (/^(te|tel|telugu)$/i.test(val)) return 'te';
    if (/^(es|spa|spanish|latino|castellano)$/i.test(val)) return 'es';
    if (/^(fr|fra|fre|french)$/i.test(val)) return 'fr';
    if (/^(de|deu|ger|german)$/i.test(val)) return 'de';
    if (/^(pt|por|portuguese|dublado)$/i.test(val)) return 'pt';
    if (/^(it|ita|italian)$/i.test(val)) return 'it';
    if (/^(ar|ara|arabic)$/i.test(val)) return 'ar';
    if (/^(tr|tur|turkish)$/i.test(val)) return 'tr';
    if (/^(id|ind|indonesian)$/i.test(val)) return 'id';
    if (/^(ru|rus|russian)$/i.test(val)) return 'ru';
    if (/^(bn|ben|bengali|bangla)$/i.test(val)) return 'bn';
    if (/^(pa|pan|punjabi)$/i.test(val)) return 'pa';
    if (/^(kn|kan|kannada)$/i.test(val)) return 'kn';
    if (/^(ml|mal|malayalam)$/i.test(val)) return 'ml';
    if (/^(mr|mar|marathi)$/i.test(val)) return 'mr';
    if (/^(zh|chi|zho|chinese|mandarin)$/i.test(val)) return 'zh';
    return val.slice(0, 2);
  };

  const explicitCode = normalize(cleanRaw);
  const pidCode = normalize(cleanPid);

  // If multi-PID stream, the PID descriptor is authoritative for that isolated PID
  if (params.tsPidCount > 1 && pidCode) {
    return { code: pidCode, isOriginal: pidCode === orig, inferredFromDefault: false };
  }

  // If provider explicitly told us the language (e.g. "English"), DO NOT let a buggy single-PID tag override it to Korean
  if (explicitCode) {
    return { code: explicitCode, isOriginal: explicitCode === orig, inferredFromDefault: false };
  }

  // Provider left language blank; only accept PID language if explicitly set (never blind fallback to `orig`)
  if (pidCode) {
    return { code: pidCode, isOriginal: pidCode === orig, inferredFromDefault: false };
  }

  return { code: orig === 'en' ? 'en' : 'und', isOriginal: orig === 'en', inferredFromDefault: true };
}

function matchesAffinityPattern(sourceTag: string, patterns: RegExp[]): number {
  const tag = sourceTag.toLowerCase();
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(tag)) return patterns.length - i;
  }
  return 0;
}

const SERVER_SOURCE_AFFINITY: Record<string, RegExp[]> = {
  vidqueen_auto: [/nova|planetary|vercetti/, /astra|ngcloud/, /vidsrc|vsembed/, /castletv/, /vidspark|moviesapi/, /dailymotion|archive/],
  vidqueen_bloodstone: [/nova|planetary|vercetti/, /astra|ngcloud/, /vidsrc|vsembed/, /castletv/],
  vidqueen_blackhole: [/vidspark|moviesapi/, /vidrock|nova|astra|lyra/, /vidsrc|vsembed/],
  vidqueen_obsidian: [/astra|ngcloud/, /nova|planetary/, /castletv/, /vidsrc/],
  vidqueen_garnet: [/castletv|pid/, /dailymotion/, /vidrock/, /archive/],
  vidqueen_ruby: [/archive|dailymotion/, /castletv/, /vidrock|nova/],
  vidqueen_jet: [/moviesapi|vidora/, /vidsrc|vsembed/, /vidspark/, /vidrock/],
  vidgold: [/4k|2160|nova|planetary|vercetti/, /astra|ngcloud/, /vidsrc|vsembed/, /castletv/],
  vidrift: [/vidspark|moviesapi/, /vidrock|nova|astra/, /vidsrc/],
  cinezo: [/vidsrc|vsembed/, /moviesapi/, /vidrock/, /castletv/],
  vidcine: [/archive|dailymotion/, /castletv/, /vidrock/],
  vidmario: [/astra|ngcloud|nova|planetary/, /castletv/, /vidsrc/],
  vidbolt: [/castletv|pid/, /vidrock/, /dailymotion/, /archive/],
  vidora: [/moviesapi|vidora/, /vidspark/, /vidrock/],
  vidlink_pro: [/vidspark/, /vidsrc|vsembed/, /vidrock/],
  vidup: [/vidrock|lyra|elara/, /castletv/, /dailymotion/],
  vsembed: [/vidsrc|vsembed/, /vidrock|nova/, /moviesapi/],
  nitro: [/nova|planetary|vercetti/, /astra|ngcloud/, /vidrock/],
  mahalala: [/astra|ngcloud/, /moviesapi/, /vidrock/],
  multibill: [/castletv|pid/, /vidrock/, /dailymotion/],
  vidhindi: [/castletv|pid/, /dailymotion/, /archive/, /vidrock/]
};

export function inferSourceTagFromUrl(rawUrl: string, explicitSource?: string): string {
  if (explicitSource && explicitSource.trim()) return explicitSource.trim().toLowerCase();
  const u = (rawUrl || '').toLowerCase();
  if (/planetaryodyssey|vercetti/.test(u)) return 'vidrock_nova';
  if (/ngcloud|tiktokcdn/.test(u)) return 'vidrock_astra';
  if (/fcxmb|hscow/.test(u)) return 'vidrock_lyra';
  if (/vsembed|stellarconductornexus|vidsrc/.test(u)) return 'vidsrc_vsembed';
  if (/moviesapi|paretocdn|vidora/.test(u)) return 'moviesapi_vidora';
  if (/vidspark/.test(u)) return 'vidspark';
  if (/dmcdn|dailymotion/.test(u)) return 'dailymotion';
  if (/archive\.org/.test(u)) return 'archive';
  if (/hlowb|akamaized|cloudfront|hls-master/.test(u)) return 'castletv';
  return 'stream_mirror';
}

export function getQualityTierWeight(height: number): number {
  if (height >= 2160) return 5;
  if (height >= 1440) return 4;
  if (height >= 1080) return 3;
  if (height >= 720) return 2;
  if (height >= 480) return 1;
  return 0;
}

/**
 * Ranks verified candidate streams for VidQueen Auto (highest quality + fastest TTFB + full length)
 * as well as each individual requested server (putting that server's live 1080p/4K affinity first,
 * while never placing short preview clips or <1080p streams ahead of verified 1080p/4K streams).
 */
export function rankVidQueenCandidates<T extends VidQueenCandidate>(
  candidates: ReadonlyArray<T>,
  serverId: VidQueenServerId = 'vidqueen_auto'
): T[] {
  if (!candidates || candidates.length === 0) return [];
  const normalizedServer = (serverId || 'vidqueen_auto').toLowerCase();
  const affinityPatterns =
    SERVER_SOURCE_AFFINITY[normalizedServer] || SERVER_SOURCE_AFFINITY.vidqueen_auto;
  const isStrictAutoBest =
    normalizedServer === 'vidqueen_auto' || normalizedServer === 'vidgold';

  return [...candidates].sort((a, b) => {
    const tierA = getQualityTierWeight(a.maxHeight || 0);
    const tierB = getQualityTierWeight(b.maxHeight || 0);

    // Quality gate: 4K / 1440p / 1080p ALWAYS beat < 1080p (no 720p/480p when 1080p+ exists)
    const isHdPlusA = tierA >= 3 ? 1 : 0;
    const isHdPlusB = tierB >= 3 ? 1 : 0;
    if (isHdPlusA !== isHdPlusB) return isHdPlusB - isHdPlusA;

    if (isStrictAutoBest) {
      // Strictly highest tier (4K > 1440p > 1080p), then fastest verified response TTFB, then multi-variant master
      if (tierB !== tierA) return tierB - tierA;
      const ttfbDiff = (a.ttfbMs || 9999) - (b.ttfbMs || 9999);
      if (Math.abs(ttfbDiff) > 80) return ttfbDiff;
      if (Boolean(a.isMultiVariant) !== Boolean(b.isMultiVariant)) {
        return a.isMultiVariant ? -1 : 1;
      }
      return ttfbDiff;
    }

    // Specific server: try its affinity pool first among >= 1080p streams, then best quality + fastest TTFB
    const affA = matchesAffinityPattern(`${a.sourceTag} ${a.rawUrl}`, affinityPatterns);
    const affB = matchesAffinityPattern(`${b.sourceTag} ${b.rawUrl}`, affinityPatterns);
    if (affA !== affB) return affB - affA;

    if (tierB !== tierA) return tierB - tierA;
    return (a.ttfbMs || 9999) - (b.ttfbMs || 9999);
  });
}

/**
 * Picks optimal Hls.js ABR bounds so playback always starts & stays at >= 1080p whenever available.
 */
export function computeAutoQualityFloor(
  levels: ReadonlyArray<{ height?: number; bitrate?: number; name?: string; attrs?: { RESOLUTION?: string } }>
): { startLevel: number; minAutoLevel: number; maxAutoLevel: number } {
  if (!levels || levels.length === 0) {
    return { startLevel: -1, minAutoLevel: 0, maxAutoLevel: -1 };
  }
  const parsed = levels.map((lvl, index) => {
    let height = Number(lvl?.height) || 0;
    if (!height && lvl?.attrs?.RESOLUTION) {
      const m = String(lvl.attrs.RESOLUTION).match(/x(\d{3,4})/i);
      if (m) height = Number(m[1]) || 0;
    }
    if (!height && lvl?.name) {
      const m = String(lvl.name).match(/(\d{3,4})/);
      if (m) height = Number(m[1]) || 0;
    }
    return { index, height, bitrate: Number(lvl?.bitrate) || 0 };
  });

  const best = [...parsed].sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)[0];
  const hdLevels = parsed.filter((l) => l.height >= 1080);
  if (hdLevels.length > 0) {
    // Lowest index in sorted-ascending or exact Hls levels matching >= 1080p
    const lowestHd = [...hdLevels].sort((a, b) => a.height - b.height || a.bitrate - b.bitrate)[0];
    return {
      startLevel: best.index,
      minAutoLevel: lowestHd.index,
      maxAutoLevel: best.index
    };
  }

  return {
    startLevel: best.index,
    minAutoLevel: 0,
    maxAutoLevel: best.index
  };
}

export interface QualitySourceMap {
  auto?: string;
  '2160'?: string;
  '1080'?: string;
  '720'?: string;
  '480'?: string;
  availableHeights: number[];
}

/**
 * Extracts genuine video height from a stream URL or `/api/hls-master?v=...` base64url payload.
 * Never fabricates 1080p for a 720p/480p stream.
 */
export function inferHeightFromStreamUrl(rawUrl: string): number {
  if (!rawUrl || typeof rawUrl !== 'string') return 0;
  try {
    const parsed = new URL(rawUrl, 'http://local');
    const vParam = parsed.searchParams.get('v');
    if (parsed.pathname.includes('hls-master') && vParam) {
      const jsonStr =
        typeof Buffer !== 'undefined'
          ? Buffer.from(vParam, 'base64url').toString('utf8')
          : atob(vParam.replace(/-/g, '+').replace(/_/g, '/'));
      const arr = JSON.parse(jsonStr);
      if (Array.isArray(arr) && arr.length > 0) {
        return Math.max(0, ...arr.map((item) => Number(item?.height) || 0));
      }
    }
    const inner = parsed.searchParams.get('url') || rawUrl;
    const cleanInner = inner.split('?')[0].toLowerCase();
    if (/(?:^|[/_.-])(2160p?|4k|uhd)(?:$|[/_.-])/.test(cleanInner)) return 2160;
    if (/(?:^|[/_.-])1440p?(?:$|[/_.-])/.test(cleanInner)) return 1440;
    if (/(?:^|[/_.-])(1080p?|fhd)(?:$|[/_.-])/.test(cleanInner)) return 1080;
    if (/(?:^|[/_.-])720p?(?:$|[/_.-])/.test(cleanInner)) return 720;
    if (/(?:^|[/_.-])480p?(?:$|[/_.-])/.test(cleanInner)) return 480;
    if (/(?:^|[/_.-])360p?(?:$|[/_.-])/.test(cleanInner)) return 360;
  } catch {
    // ignore malformed URL
  }
  return 0;
}

/**
 * Builds deterministic real stream URLs per target quality (`auto`, `2160`, `1080`, `720`, `480`)
 * from verified candidates and parsed master playlist heights.
 */
export function buildQualitySourceOptions(
  candidates: ReadonlyArray<VidQueenCandidate>,
  variantHeightsByUrl: Record<string, ReadonlyArray<number>> = {}
): QualitySourceMap {
  if (!candidates || candidates.length === 0) {
    return { availableHeights: [] };
  }

  const ranked = rankVidQueenCandidates(candidates, 'vidqueen_auto');
  const heightSet = new Set<number>();
  const bestByTier = new Map<number, VidQueenCandidate>();

  const considerTier = (tierHeight: number, cand: VidQueenCandidate) => {
    if (!(tierHeight > 0)) return;
    heightSet.add(tierHeight);
    const prev = bestByTier.get(tierHeight);
    if (!prev) {
      bestByTier.set(tierHeight, cand);
      return;
    }
    // Prefer multi-variant or matching direct tier with lower TTFB
    const prevExact = prev.maxHeight === tierHeight ? 1 : 0;
    const candExact = cand.maxHeight === tierHeight ? 1 : 0;
    if (candExact !== prevExact) {
      if (candExact > prevExact) bestByTier.set(tierHeight, cand);
      return;
    }
    if ((cand.ttfbMs || 9999) < (prev.ttfbMs || 9999)) {
      bestByTier.set(tierHeight, cand);
    }
  };

  for (const cand of ranked) {
    const heights = variantHeightsByUrl[cand.proxiedUrl] || variantHeightsByUrl[cand.rawUrl];
    if (heights && heights.length > 0) {
      for (const h of heights) {
        if (h > 0) considerTier(h, cand);
      }
    }
    if (cand.maxHeight > 0) {
      considerTier(cand.maxHeight, cand);
    }
  }

  const availableHeights = Array.from(heightSet).sort((a, b) => b - a);
  const pickUrl = (h: number): string | undefined => bestByTier.get(h)?.proxiedUrl;

  const h2160 = pickUrl(2160);
  const h1080 = pickUrl(1080) || pickUrl(1440);
  const h720 = pickUrl(720);
  const h480 = pickUrl(480);

  return {
    auto: ranked[0]?.proxiedUrl,
    ...(h2160 ? { '2160': h2160 } : {}),
    ...(h1080 ? { '1080': h1080 } : {}),
    ...(h720 ? { '720': h720 } : {}),
    ...(h480 ? { '480': h480 } : {}),
    availableHeights
  };
}

