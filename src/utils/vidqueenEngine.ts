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
    const aliases: Array<[RegExp, string]> = [
      [/^(en|eng|english)$/i, 'en'],
      [/^(ko|kor|korean)$/i, 'ko'],
      [/^(hi|hin|hindi)$/i, 'hi'],
      [/^(ja|jpn|japanese)$/i, 'ja'],
      [/^(ur|urd|urdu)$/i, 'ur'],
      [/^(ta|tam|tamil)$/i, 'ta'],
      [/^(te|tel|telugu)$/i, 'te'],
      [/^(es|spa|spanish|latino|castellano)$/i, 'es'],
      [/^(fr|fra|fre|french)$/i, 'fr'],
      [/^(de|deu|ger|german)$/i, 'de'],
      [/^(pt|por|portuguese|dublado)$/i, 'pt'],
      [/^(it|ita|italian)$/i, 'it'],
      [/^(ar|ara|arabic)$/i, 'ar'],
      [/^(tr|tur|turkish)$/i, 'tr'],
      [/^(id|ind|indonesian)$/i, 'id'],
      [/^(ru|rus|russian)$/i, 'ru'],
      [/^(bn|ben|bengali|bangla)$/i, 'bn'],
      [/^(pa|pan|punjabi)$/i, 'pa'],
      [/^(kn|kan|kannada)$/i, 'kn'],
      [/^(ml|mal|malayalam)$/i, 'ml'],
      [/^(mr|mar|marathi)$/i, 'mr'],
      [/^(zh|chi|zho|cmn|yue|chinese|mandarin|cantonese)$/i, 'zh'],
      [/^(th|tha|thai)$/i, 'th'],
      [/^(vi|vie|vietnamese)$/i, 'vi'],
      [/^(ku|kur|ckb|kmr|kurdish)$/i, 'ku'],
      [/^(fa|fas|per|prs|persian|farsi)$/i, 'fa'],
      [/^(pl|pol|polish|lektor)$/i, 'pl'],
      [/^(nl|nld|dut|dutch|vlaams)$/i, 'nl'],
      [/^(sv|swe|swedish)$/i, 'sv'],
      [/^(no|nor|nob|nno|norwegian)$/i, 'no'],
      [/^(da|dan|danish)$/i, 'da'],
      [/^(fi|fin|finnish)$/i, 'fi'],
      [/^(el|ell|gre|greek)$/i, 'el'],
      [/^(cs|ces|cze|czech)$/i, 'cs'],
      [/^(hu|hun|hungarian)$/i, 'hu'],
      [/^(ro|ron|rum|romanian)$/i, 'ro'],
      [/^(uk|ukr|ukrainian)$/i, 'uk'],
      [/^(he|heb|iw|hebrew)$/i, 'he'],
      [/^(ms|msa|may|malay)$/i, 'ms'],
      [/^(tl|fil|tgl|tagalog|filipino)$/i, 'tl'],
      [/^(sw|swa|swahili)$/i, 'sw'],
      [/^(my|mya|bur|burmese)$/i, 'my'],
      [/^(km|khm|khmer)$/i, 'km'],
      [/^(ne|nep|nepali)$/i, 'ne'],
      [/^(si|sin|sinhala)$/i, 'si'],
      [/^(ps|pus|pashto)$/i, 'ps'],
      [/^(gu|guj|gujarati)$/i, 'gu']
    ];
    for (const [rx, code] of aliases) {
      if (rx.test(val)) return code;
    }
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

    // Strictly run the mirror offering the highest quality tier first across ALL servers (4K > 1440p > 1080p > 720p > 480p)
    if (tierB !== tierA) return tierB - tierA;

    if (isStrictAutoBest) {
      // Multi-variant adaptive streams beat single-variant when same max resolution unless dramatically slower
      const ttfbDiff = (a.ttfbMs || 9999) - (b.ttfbMs || 9999);
      if (Boolean(a.isMultiVariant) !== Boolean(b.isMultiVariant) && Math.abs(ttfbDiff) < 400) {
        return a.isMultiVariant ? -1 : 1;
      }
      if (Math.abs(ttfbDiff) > 80) return ttfbDiff;
      if (Boolean(a.isMultiVariant) !== Boolean(b.isMultiVariant)) {
        return a.isMultiVariant ? -1 : 1;
      }
      return ttfbDiff;
    }

    // Specific server: break ties within the highest quality tier using server affinity, multi-variant, and TTFB
    const affA = matchesAffinityPattern(`${a.sourceTag} ${a.rawUrl}`, affinityPatterns);
    const affB = matchesAffinityPattern(`${b.sourceTag} ${b.rawUrl}`, affinityPatterns);
    if (affA !== affB) return affB - affA;

    if (Boolean(a.isMultiVariant) !== Boolean(b.isMultiVariant)) {
      return a.isMultiVariant ? -1 : 1;
    }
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

/**
 * Resolves the highest advertised vertical height (2160, 1440, 1080, 720, 480, ...)
 * for a given mirror URL using server-reported `qualitySources` plus URL hints.
 */
export function resolveStreamHeightHint(
  streamUrl: string,
  qualitySources?: QualitySourceMap | null
): number {
  if (!streamUrl) return 0;
  let best = inferHeightFromStreamUrl(streamUrl);
  if (qualitySources) {
    if (qualitySources['2160'] && streamUrl === qualitySources['2160']) {
      best = Math.max(best, 2160);
    }
    if (qualitySources['1080'] && streamUrl === qualitySources['1080']) {
      best = Math.max(best, 1080);
    }
    if (qualitySources['720'] && streamUrl === qualitySources['720']) {
      best = Math.max(best, 720);
    }
    if (qualitySources['480'] && streamUrl === qualitySources['480']) {
      best = Math.max(best, 480);
    }
    if (qualitySources.auto && streamUrl === qualitySources.auto) {
      const topAvail = qualitySources.availableHeights?.[0] || 0;
      if (topAvail > best) best = topAvail;
    }
  }
  return best;
}

/**
 * Deduplicates mirror URLs and ensures whichever mirror offers the highest resolution
 * (`qualitySources` + URL resolution hints) always appears first so the player defaults
 * to the highest-quality stream. Only honors `preferredUrl` at index 0 when it does not
 * downgrade resolution below the highest available mirror.
 */
export function prioritizeBestQualityStreams(
  streams: ReadonlyArray<string>,
  qualitySources?: QualitySourceMap | null,
  preferredUrl?: string | null
): string[] {
  const unique = Array.from(
    new Set(streams.filter((u): u is string => typeof u === 'string' && u.length > 0))
  );
  if (unique.length === 0) return [];

  const scoreOf = (url: string, origIdx: number) => {
    const height = resolveStreamHeightHint(url, qualitySources);
    const tier = getQualityTierWeight(height);
    const isAutoMatch = Boolean(qualitySources?.auto && url === qualitySources.auto);
    const isMaster = url.includes('/api/hls-master');
    return { tier, isAutoMatch, isMaster, origIdx };
  };

  const indexed = unique.map((url, origIdx) => ({ url, ...scoreOf(url, origIdx) }));
  indexed.sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    if (a.isAutoMatch !== b.isAutoMatch) return a.isAutoMatch ? -1 : 1;
    if (a.isMaster !== b.isMaster) return a.isMaster ? -1 : 1;
    return a.origIdx - b.origIdx;
  });

  const ordered = indexed.map((entry) => entry.url);
  if (preferredUrl && ordered.includes(preferredUrl)) {
    const topTier = indexed[0]?.tier ?? 0;
    const prefTier = getQualityTierWeight(resolveStreamHeightHint(preferredUrl, qualitySources));
    if (prefTier >= topTier || prefTier === 0 && topTier === 0) {
      return [preferredUrl, ...ordered.filter((u) => u !== preferredUrl)];
    }
  }
  return ordered;
}

/**
 * Tracks repeated upstream streaming failures per host so dead or throttled CDN nodes
 * enter a brief cooldown instead of stalling every user play request.
 */
export class UpstreamHostHealthTracker {
  private readonly hostState = new Map<string, { failures: number; cooldownUntil: number }>();

  constructor(
    private readonly failureThreshold = 2,
    private readonly cooldownMs = 90_000
  ) {}

  private extractHost(urlOrHost: string): string {
    if (!urlOrHost) return '';
    try {
      return new URL(urlOrHost).hostname.toLowerCase();
    } catch {
      return urlOrHost.trim().toLowerCase();
    }
  }

  markFailure(urlOrHost: string, now = Date.now()): boolean {
    const host = this.extractHost(urlOrHost);
    if (!host) return false;
    const prev = this.hostState.get(host);
    const failures = (prev && now < prev.cooldownUntil + this.cooldownMs ? prev.failures : 0) + 1;
    const cooldownUntil = failures >= this.failureThreshold ? now + this.cooldownMs : prev?.cooldownUntil || 0;
    this.hostState.set(host, { failures, cooldownUntil });
    return cooldownUntil > now;
  }

  markSuccess(urlOrHost: string): void {
    const host = this.extractHost(urlOrHost);
    if (host) this.hostState.delete(host);
  }

  isCoolingDown(urlOrHost: string, now = Date.now()): boolean {
    const host = this.extractHost(urlOrHost);
    if (!host) return false;
    const entry = this.hostState.get(host);
    if (!entry) return false;
    if (now >= entry.cooldownUntil) {
      if (now >= entry.cooldownUntil + this.cooldownMs) {
        this.hostState.delete(host);
      }
      return false;
    }
    return true;
  }
}



