// server.ts
import express from "express";
import compression from "compression";
import { createDecipheriv, createHash, randomBytes } from "crypto";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { Readable } from "stream";
import { fileURLToPath } from "url";

// src/utils/mediaPlaybackIntegrity.ts
function getDistinctHlsVariants(variants) {
  const byHeight = /* @__PURE__ */ new Map();
  const seenUrls = /* @__PURE__ */ new Set();
  for (const variant of variants) {
    if (!variant.url || !/^https?:\/\//i.test(variant.url) || !Number.isFinite(variant.height) || variant.height <= 0 || seenUrls.has(variant.url)) {
      continue;
    }
    if (!byHeight.has(variant.height)) {
      byHeight.set(variant.height, variant);
      seenUrls.add(variant.url);
    }
  }
  return Array.from(byHeight.values()).sort((a, b) => b.height - a.height);
}

// src/utils/hlsPrefetch.ts
function buildSegmentReadAheadMap(rewrittenM3u8, readAheadCount = 2) {
  const result = /* @__PURE__ */ new Map();
  if (!rewrittenM3u8 || readAheadCount <= 0) return result;
  if (rewrittenM3u8.includes("#EXT-X-STREAM-INF")) return result;
  if (!rewrittenM3u8.includes("#EXT-X-ENDLIST")) return result;
  const segments = [];
  const lines = rewrittenM3u8.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (!line.startsWith("/api/hls-proxy?")) continue;
    try {
      const parsed = new URL(line, "http://localhost");
      const targetUrl = String(parsed.searchParams.get("url") || "");
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) continue;
      const apidRaw = Number(parsed.searchParams.get("apid"));
      const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
      const strictHd = parsed.searchParams.get("strictHd") === "1";
      const cacheKey = `${targetUrl}${apid > 0 ? `|apid=${apid}` : ""}${strictHd ? "|strictHd=1" : ""}`;
      segments.push({ cacheKey, targetUrl, apid, strictHd });
    } catch {
    }
  }
  for (let i = 0; i < segments.length; i++) {
    const next = [];
    for (let offset = 1; offset <= readAheadCount && i + offset < segments.length; offset++) {
      next.push(segments[i + offset]);
    }
    if (next.length > 0) {
      result.set(segments[i].cacheKey, next);
    }
  }
  return result;
}
function resolveHlsUpstreamTimeoutMs(isLikelyPlaylist) {
  return isLikelyPlaylist ? 6500 : 9e3;
}
function resolveM3u8CacheTtlMs(rawM3u8) {
  const isLiveMediaPlaylist = !rawM3u8.includes("#EXT-X-ENDLIST") && !rawM3u8.includes("#EXT-X-STREAM-INF");
  return isLiveMediaPlaylist ? 1500 : 15 * 60 * 1e3;
}
function isPoisonedDummySegment(bytes, contentType = "", knownTotalLength) {
  const totalLen = typeof knownTotalLength === "number" && Number.isFinite(knownTotalLength) && knownTotalLength >= 0 ? knownTotalLength : bytes.byteLength;
  if (bytes.byteLength === 0) return true;
  if (totalLen >= 1024) return false;
  if (bytes.byteLength >= 12) {
    if (bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) {
      return true;
    }
  }
  if (bytes.byteLength >= 4) {
    if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
      return true;
    }
    if (bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 56) {
      return true;
    }
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
      return true;
    }
  }
  const ct = contentType.toLowerCase();
  if (ct.includes("text/html")) return true;
  if (bytes.byteLength >= 5 && ct.includes("text/plain")) {
    const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 32)).trimStart().toLowerCase();
    if (head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("forbidden")) {
      return true;
    }
  }
  return false;
}

// src/utils/vidqueenEngine.ts
var PREVIEW_CLIP_URL_REGEX = /(?:^|[/_.-])(?:index_preview|preview(?:[_/.-]\d+)?|sample|trailer|teaser|short_clip|promo)(?:$|[/_.-])/i;
function isPreviewOrShortClipUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let target = rawUrl.trim();
  try {
    const parsed = new URL(target, "http://local");
    const nested = parsed.searchParams.get("url");
    if (nested) target = nested;
    if (PREVIEW_CLIP_URL_REGEX.test(new URL(target, "http://local").pathname)) {
      return true;
    }
  } catch {
    if (PREVIEW_CLIP_URL_REGEX.test(target)) return true;
  }
  return PREVIEW_CLIP_URL_REGEX.test(target);
}
function sumM3u8DurationSeconds(rawM3u8) {
  if (!rawM3u8 || typeof rawM3u8 !== "string") {
    return { durationSec: 0, hasEndlist: false, isMaster: false, segmentCount: 0 };
  }
  const isMaster = rawM3u8.includes("#EXT-X-STREAM-INF");
  const hasEndlist = rawM3u8.includes("#EXT-X-ENDLIST");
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
function isVodDurationValid(type, category, durationSec, hasEndlist) {
  if (!hasEndlist || !(durationSec > 0)) {
    return true;
  }
  const minDuration = type === "movie" ? 2700 : category === "anime" ? 600 : 660;
  return durationSec >= minDuration;
}
function filterAndSortMasterVariants(variants, minPreferredHeight = 1080) {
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
function resolveTrackLangSafely(params) {
  const cleanRaw = (params.rawLang || "").trim().toLowerCase();
  const cleanPid = (params.tsPidLang || "").trim().toLowerCase();
  const orig = (params.originalLanguageCode || "en").toLowerCase();
  const normalize = (val) => {
    if (!val || /^(und|qaa|mul|unknown|default|main|audio(?:\s*\d+)?)$/i.test(val)) return "";
    if (/^(orig|original|native)$/i.test(val)) return orig;
    const aliases = [
      [/^(en|eng|english)$/i, "en"],
      [/^(ko|kor|korean)$/i, "ko"],
      [/^(hi|hin|hindi)$/i, "hi"],
      [/^(ja|jpn|japanese)$/i, "ja"],
      [/^(ur|urd|urdu)$/i, "ur"],
      [/^(ta|tam|tamil)$/i, "ta"],
      [/^(te|tel|telugu)$/i, "te"],
      [/^(es|spa|spanish|latino|castellano)$/i, "es"],
      [/^(fr|fra|fre|french)$/i, "fr"],
      [/^(de|deu|ger|german)$/i, "de"],
      [/^(pt|por|portuguese|dublado)$/i, "pt"],
      [/^(it|ita|italian)$/i, "it"],
      [/^(ar|ara|arabic)$/i, "ar"],
      [/^(tr|tur|turkish)$/i, "tr"],
      [/^(id|ind|indonesian)$/i, "id"],
      [/^(ru|rus|russian)$/i, "ru"],
      [/^(bn|ben|bengali|bangla)$/i, "bn"],
      [/^(pa|pan|punjabi)$/i, "pa"],
      [/^(kn|kan|kannada)$/i, "kn"],
      [/^(ml|mal|malayalam)$/i, "ml"],
      [/^(mr|mar|marathi)$/i, "mr"],
      [/^(zh|chi|zho|cmn|yue|chinese|mandarin|cantonese)$/i, "zh"],
      [/^(th|tha|thai)$/i, "th"],
      [/^(vi|vie|vietnamese)$/i, "vi"],
      [/^(ku|kur|ckb|kmr|kurdish)$/i, "ku"],
      [/^(fa|fas|per|prs|persian|farsi)$/i, "fa"],
      [/^(pl|pol|polish|lektor)$/i, "pl"],
      [/^(nl|nld|dut|dutch|vlaams)$/i, "nl"],
      [/^(sv|swe|swedish)$/i, "sv"],
      [/^(no|nor|nob|nno|norwegian)$/i, "no"],
      [/^(da|dan|danish)$/i, "da"],
      [/^(fi|fin|finnish)$/i, "fi"],
      [/^(el|ell|gre|greek)$/i, "el"],
      [/^(cs|ces|cze|czech)$/i, "cs"],
      [/^(hu|hun|hungarian)$/i, "hu"],
      [/^(ro|ron|rum|romanian)$/i, "ro"],
      [/^(uk|ukr|ukrainian)$/i, "uk"],
      [/^(he|heb|iw|hebrew)$/i, "he"],
      [/^(ms|msa|may|malay)$/i, "ms"],
      [/^(tl|fil|tgl|tagalog|filipino)$/i, "tl"],
      [/^(sw|swa|swahili)$/i, "sw"],
      [/^(my|mya|bur|burmese)$/i, "my"],
      [/^(km|khm|khmer)$/i, "km"],
      [/^(ne|nep|nepali)$/i, "ne"],
      [/^(si|sin|sinhala)$/i, "si"],
      [/^(ps|pus|pashto)$/i, "ps"],
      [/^(gu|guj|gujarati)$/i, "gu"]
    ];
    for (const [rx, code] of aliases) {
      if (rx.test(val)) return code;
    }
    return val.slice(0, 2);
  };
  const explicitCode = normalize(cleanRaw);
  const pidCode = normalize(cleanPid);
  if (params.tsPidCount > 1 && pidCode) {
    return { code: pidCode, isOriginal: pidCode === orig, inferredFromDefault: false };
  }
  if (explicitCode) {
    return { code: explicitCode, isOriginal: explicitCode === orig, inferredFromDefault: false };
  }
  if (pidCode) {
    return { code: pidCode, isOriginal: pidCode === orig, inferredFromDefault: false };
  }
  return { code: orig === "en" ? "en" : "und", isOriginal: orig === "en", inferredFromDefault: true };
}
function matchesAffinityPattern(sourceTag, patterns) {
  const tag = sourceTag.toLowerCase();
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(tag)) return patterns.length - i;
  }
  return 0;
}
var SERVER_SOURCE_AFFINITY = {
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
function inferSourceTagFromUrl(rawUrl, explicitSource) {
  if (explicitSource && explicitSource.trim()) return explicitSource.trim().toLowerCase();
  const u = (rawUrl || "").toLowerCase();
  if (/planetaryodyssey|vercetti/.test(u)) return "vidrock_nova";
  if (/ngcloud|tiktokcdn/.test(u)) return "vidrock_astra";
  if (/fcxmb|hscow/.test(u)) return "vidrock_lyra";
  if (/vsembed|stellarconductornexus|vidsrc/.test(u)) return "vidsrc_vsembed";
  if (/moviesapi|paretocdn|vidora/.test(u)) return "moviesapi_vidora";
  if (/vidspark/.test(u)) return "vidspark";
  if (/dmcdn|dailymotion/.test(u)) return "dailymotion";
  if (/archive\.org/.test(u)) return "archive";
  if (/hlowb|akamaized|cloudfront|hls-master/.test(u)) return "castletv";
  return "stream_mirror";
}
function getQualityTierWeight(height) {
  if (height >= 2160) return 5;
  if (height >= 1440) return 4;
  if (height >= 1080) return 3;
  if (height >= 720) return 2;
  if (height >= 480) return 1;
  return 0;
}
function rankVidQueenCandidates(candidates, serverId = "vidqueen_auto") {
  if (!candidates || candidates.length === 0) return [];
  const normalizedServer = (serverId || "vidqueen_auto").toLowerCase();
  const affinityPatterns = SERVER_SOURCE_AFFINITY[normalizedServer] || SERVER_SOURCE_AFFINITY.vidqueen_auto;
  const isStrictAutoBest = normalizedServer === "vidqueen_auto" || normalizedServer === "vidgold";
  return [...candidates].sort((a, b) => {
    const tierA = getQualityTierWeight(a.maxHeight || 0);
    const tierB = getQualityTierWeight(b.maxHeight || 0);
    if (tierB !== tierA) return tierB - tierA;
    if (isStrictAutoBest) {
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
    const affA = matchesAffinityPattern(`${a.sourceTag} ${a.rawUrl}`, affinityPatterns);
    const affB = matchesAffinityPattern(`${b.sourceTag} ${b.rawUrl}`, affinityPatterns);
    if (affA !== affB) return affB - affA;
    if (Boolean(a.isMultiVariant) !== Boolean(b.isMultiVariant)) {
      return a.isMultiVariant ? -1 : 1;
    }
    return (a.ttfbMs || 9999) - (b.ttfbMs || 9999);
  });
}
function inferHeightFromStreamUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return 0;
  try {
    const parsed = new URL(rawUrl, "http://local");
    const vParam = parsed.searchParams.get("v");
    if (parsed.pathname.includes("hls-master") && vParam) {
      const jsonStr = typeof Buffer !== "undefined" ? Buffer.from(vParam, "base64url").toString("utf8") : atob(vParam.replace(/-/g, "+").replace(/_/g, "/"));
      const arr = JSON.parse(jsonStr);
      if (Array.isArray(arr) && arr.length > 0) {
        return Math.max(0, ...arr.map((item) => Number(item?.height) || 0));
      }
    }
    const inner = parsed.searchParams.get("url") || rawUrl;
    const cleanInner = inner.split("?")[0].toLowerCase();
    if (/(?:^|[/_.-])(2160p?|4k|uhd)(?:$|[/_.-])/.test(cleanInner)) return 2160;
    if (/(?:^|[/_.-])1440p?(?:$|[/_.-])/.test(cleanInner)) return 1440;
    if (/(?:^|[/_.-])(1080p?|fhd)(?:$|[/_.-])/.test(cleanInner)) return 1080;
    if (/(?:^|[/_.-])720p?(?:$|[/_.-])/.test(cleanInner)) return 720;
    if (/(?:^|[/_.-])480p?(?:$|[/_.-])/.test(cleanInner)) return 480;
    if (/(?:^|[/_.-])360p?(?:$|[/_.-])/.test(cleanInner)) return 360;
  } catch {
  }
  return 0;
}
function buildQualitySourceOptions(candidates, variantHeightsByUrl = {}) {
  if (!candidates || candidates.length === 0) {
    return { availableHeights: [] };
  }
  const ranked = rankVidQueenCandidates(candidates, "vidqueen_auto");
  const heightSet = /* @__PURE__ */ new Set();
  const bestByTier = /* @__PURE__ */ new Map();
  const considerTier = (tierHeight, cand) => {
    if (!(tierHeight > 0)) return;
    heightSet.add(tierHeight);
    const prev = bestByTier.get(tierHeight);
    if (!prev) {
      bestByTier.set(tierHeight, cand);
      return;
    }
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
  const pickUrl = (h) => bestByTier.get(h)?.proxiedUrl;
  const h2160 = pickUrl(2160);
  const h1080 = pickUrl(1080) || pickUrl(1440);
  const h720 = pickUrl(720);
  const h480 = pickUrl(480);
  return {
    auto: ranked[0]?.proxiedUrl,
    ...h2160 ? { "2160": h2160 } : {},
    ...h1080 ? { "1080": h1080 } : {},
    ...h720 ? { "720": h720 } : {},
    ...h480 ? { "480": h480 } : {},
    availableHeights
  };
}
var UpstreamHostHealthTracker = class {
  constructor(failureThreshold = 2, cooldownMs = 9e4) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.hostState = /* @__PURE__ */ new Map();
  }
  extractHost(urlOrHost) {
    if (!urlOrHost) return "";
    try {
      return new URL(urlOrHost).hostname.toLowerCase();
    } catch {
      return urlOrHost.trim().toLowerCase();
    }
  }
  markFailure(urlOrHost, now = Date.now()) {
    const host = this.extractHost(urlOrHost);
    if (!host) return false;
    const prev = this.hostState.get(host);
    const failures = (prev && now < prev.cooldownUntil + this.cooldownMs ? prev.failures : 0) + 1;
    const cooldownUntil = failures >= this.failureThreshold ? now + this.cooldownMs : prev?.cooldownUntil || 0;
    this.hostState.set(host, { failures, cooldownUntil });
    return cooldownUntil > now;
  }
  markSuccess(urlOrHost) {
    const host = this.extractHost(urlOrHost);
    if (host) this.hostState.delete(host);
  }
  isCoolingDown(urlOrHost, now = Date.now()) {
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
};

// src/data/mockCatalog.ts
var MOCK_MEDIA_CATALOG = [
  // ==================== TOP MOVIES ====================
  {
    id: 693134,
    tmdbId: 693134,
    imdbId: "tt15239678",
    title: "Dune: Part Two",
    overview: "Follow the mythic journey of Paul Atreides as he unites with Chani and the Fremen while on a warpath of revenge against the conspirators who destroyed his family. Facing a choice between the love of his life and the fate of the universe, he endeavors to prevent a terrible future only he can foresee.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/eZ239CUp1d6OryZEBPnO2n87gMG.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2024-03-01",
    vote_average: 8.3,
    vote_count: 5120,
    genres: ["Sci-Fi", "Adventure", "Action", "Drama"],
    runtime: "2h 46m",
    age_rating: "16+",
    match_score: 98,
    badge: "Trending #1",
    trailer_key: "Way9Dexny3w",
    cast: ["Timoth\xE9e Chalamet", "Zendaya", "Rebecca Ferguson", "Javier Bardem", "Austin Butler"],
    director: "Denis Villeneuve",
    audio_formats: ["4K Ultra HD", "Dolby Atmos", "5.1 Audio"]
  },
  {
    id: 533535,
    tmdbId: 533535,
    imdbId: "tt6263850",
    title: "Deadpool & Wolverine",
    overview: "A listless Wade Wilson toils away in civilian life with his days as the morally flexible mercenary Deadpool behind him. But when his homeworld faces an existential threat, Wade must reluctantly suit-up again with an even more reluctant Wolverine.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/by8z9Fe8y7p4jo2YlW2SZDnptyT.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2024-07-26",
    vote_average: 7.7,
    vote_count: 5600,
    genres: ["Action", "Comedy", "Sci-Fi"],
    runtime: "2h 08m",
    age_rating: "18+",
    match_score: 96,
    badge: "Blockbuster",
    trailer_key: "73_1biulkYk",
    cast: ["Ryan Reynolds", "Hugh Jackman", "Emma Corrin", "Morena Baccarin"],
    director: "Shawn Levy",
    audio_formats: ["4K Ultra HD", "Dolby Vision", "5.1 Audio"]
  },
  {
    id: 872585,
    tmdbId: 872585,
    imdbId: "tt15398776",
    title: "Oppenheimer",
    overview: "The story of J. Robert Oppenheimer\u2019s role in the development of the atomic bomb during World War II, probing deep into moral dilemmas, historical triumphs, and personal consequences of scientific revolution.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/neeNHeXjMF5fXoCJRsOmkNGC7q.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2023-07-21",
    vote_average: 8.1,
    vote_count: 8900,
    genres: ["Drama", "History", "Biography"],
    runtime: "3h 00m",
    age_rating: "18+",
    match_score: 97,
    badge: "Oscar Winner",
    trailer_key: "uYPbbksJxIg",
    cast: ["Cillian Murphy", "Emily Blunt", "Matt Damon", "Robert Downey Jr.", "Florence Pugh"],
    director: "Christopher Nolan",
    audio_formats: ["4K Ultra HD", "Dolby Vision", "5.1 Audio"]
  },
  {
    id: 558449,
    tmdbId: 558449,
    imdbId: "tt9660502",
    title: "Gladiator II",
    overview: "Years after witnessing the death of the revered hero Maximus at the hands of his uncle, Lucius must enter the Colosseum after his home is conquered by the tyrannical Emperors who now lead Rome with an iron fist.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/tOqIwliWMovSIZ9DyvHcHI7p2im.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/2cxhvwyEwRlysAmRH4iodkvo0z5.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2024-11-15",
    vote_average: 6.9,
    vote_count: 2400,
    genres: ["Action", "Adventure", "Drama"],
    runtime: "2h 28m",
    age_rating: "18+",
    match_score: 92,
    badge: "Epic Cinema",
    trailer_key: "4rgYUipGJNo",
    cast: ["Paul Mescal", "Pedro Pascal", "Denzel Washington", "Connie Nielsen"],
    director: "Ridley Scott",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 157336,
    tmdbId: 157336,
    imdbId: "tt0816692",
    title: "Interstellar",
    overview: "The adventures of a group of explorers who make use of a newly discovered wormhole to surpass the limitations on human space travel and conquer the vast distances involved in an interstellar voyage.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/8sNiAPPYU14PUepFNeSNGUTiHW.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/yQvGrMoipbRoddT0ZR8tPoR7NfX.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2014-11-05",
    vote_average: 8.4,
    vote_count: 34200,
    genres: ["Sci-Fi", "Drama", "Adventure"],
    runtime: "2h 49m",
    age_rating: "13+",
    match_score: 99,
    badge: "Masterpiece",
    trailer_key: "zSWdZVtXT7E",
    cast: ["Matthew McConaughey", "Anne Hathaway", "Jessica Chastain", "Michael Caine"],
    director: "Christopher Nolan",
    audio_formats: ["4K Ultra HD", "Dolby Atmos", "5.1 Audio"]
  },
  {
    id: 155,
    tmdbId: 155,
    imdbId: "tt0468569",
    title: "The Dark Knight",
    overview: "Batman raises the stakes in his war on crime. With the help of Lt. Jim Gordon and District Attorney Harvey Dent, Batman sets out to dismantle the remaining criminal organizations that plague the streets. The partnership proves to be effective, but they soon find themselves prey to a reign of chaos unleashed by the Joker.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/9FE5eD92WfVCiivM9Pq9GVSrlWk.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/qJ2tW6WMUDux911r6m7haRef0WH.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2008-07-16",
    vote_average: 8.5,
    vote_count: 32e3,
    genres: ["Action", "Crime", "Drama", "Thriller"],
    runtime: "2h 32m",
    age_rating: "16+",
    match_score: 99,
    badge: "Top Rated",
    trailer_key: "EXeTwQWrcwY",
    cast: ["Christian Bale", "Heath Ledger", "Aaron Eckhart", "Michael Caine", "Maggie Gyllenhaal"],
    director: "Christopher Nolan",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 27205,
    tmdbId: 27205,
    imdbId: "tt1375666",
    title: "Inception",
    overview: "Cobb, a skilled thief who steals corporate secrets through the use of dream-sharing technology, is given the inverse task of planting an idea into the mind of a C.E.O., but his tragic past may doom the project and his team to disaster.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/xlaY2zyzMfkhk0HSC5VUwzoZPU1.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2010-07-15",
    vote_average: 8.4,
    vote_count: 36e3,
    genres: ["Action", "Sci-Fi", "Adventure"],
    runtime: "2h 28m",
    age_rating: "16+",
    match_score: 98,
    badge: "Mind Bending",
    trailer_key: "YoHD9XEInc0",
    cast: ["Leonardo DiCaprio", "Joseph Gordon-Levitt", "Elliot Page", "Tom Hardy", "Ken Watanabe"],
    director: "Christopher Nolan",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 569094,
    tmdbId: 569094,
    imdbId: "tt9362722",
    title: "Spider-Man: Across the Spider-Verse",
    overview: "After reuniting with Gwen Stacy, Brooklyn\u2019s full-time, friendly neighborhood Spider-Man is catapulted across the Multiverse, where he encounters the Spider Society, a team of Spider-People charged with protecting the Multiverse\u2019s very existence.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/kVd3a9YeLGkoeR50jGEXM6EqseS.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2023-05-31",
    vote_average: 8.4,
    vote_count: 6700,
    genres: ["Animation", "Action", "Adventure", "Sci-Fi"],
    runtime: "2h 20m",
    age_rating: "10+",
    match_score: 98,
    badge: "Visually Stunning",
    trailer_key: "cqGjhVJWtEg",
    cast: ["Shameik Moore", "Hailee Steinfeld", "Oscar Isaac", "Jake Johnson"],
    director: "Joaquim Dos Santos, Kemp Powers",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 680,
    tmdbId: 680,
    imdbId: "tt0110912",
    title: "Pulp Fiction",
    overview: "A burger-loving hit man, his philosophical partner, a drug-addled gangster's moll and a washed-up boxer converge in four tales of violence and redemption.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/suaEOtk1N1sgg2MTM7oZd2cfVp3.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/vQWk5YBFWF4bZaofAbv0tShwBvQ.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "1994-09-10",
    vote_average: 8.5,
    vote_count: 27500,
    genres: ["Thriller", "Crime"],
    runtime: "2h 34m",
    age_rating: "18+",
    match_score: 98,
    badge: "Tarantino Classic",
    trailer_key: "s7EdQ4FqbhY",
    cast: ["John Travolta", "Samuel L. Jackson", "Uma Thurman", "Bruce Willis"],
    director: "Quentin Tarantino",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 603692,
    tmdbId: 603692,
    imdbId: "tt10366206",
    title: "John Wick: Chapter 4",
    overview: "With the price on his head ever increasing, John Wick uncovers a path to defeating The High Table. But before he can earn his freedom, Wick must face off against a new enemy with powerful alliances across the globe.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/7I6VUdPj6tQECNHdviJkUHD2u89.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/vZloFAK7NmvMGKE7VkF5UHaz0I.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2023-03-22",
    vote_average: 7.8,
    vote_count: 6100,
    genres: ["Action", "Thriller", "Crime"],
    runtime: "2h 49m",
    age_rating: "18+",
    match_score: 95,
    badge: "Pure Action",
    trailer_key: "qEVUtrk8_B4",
    cast: ["Keanu Reeves", "Donnie Yen", "Bill Skarsg\xE5rd", "Laurence Fishburne", "Hiroyuki Sanada"],
    director: "Chad Stahelski",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 671,
    tmdbId: 671,
    imdbId: "tt0241527",
    title: "Harry Potter and the Philosopher's Stone",
    overview: "Harry Potter has lived under the stairs at his aunt and uncle's house his whole life. But on his 11th birthday, he learns he's a powerful wizard\u2014with a place waiting for him at the Hogwarts School of Witchcraft and Wizardry.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/bfh9Z3Ghz4FOJAfLOAhmc3ccnHU.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/wuMc08IPKEatf9rnMNXvIDxqP4W.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2001-11-16",
    vote_average: 7.9,
    vote_count: 27400,
    genres: ["Adventure", "Fantasy"],
    runtime: "2h 32m",
    age_rating: "10+",
    match_score: 99,
    badge: "Wizarding World",
    trailer_key: "VyHV0BRtdxo",
    cast: ["Daniel Radcliffe", "Rupert Grint", "Emma Watson", "Alan Rickman", "Robbie Coltrane"],
    director: "Chris Columbus",
    audio_formats: ["4K Ultra HD", "Dolby Atmos", "5.1 Audio"]
  },
  {
    id: 335984,
    tmdbId: 335984,
    imdbId: "tt1856101",
    title: "Blade Runner 2049",
    overview: "Thirty years after the events of the first film, a new blade runner, LAPD Officer K, unearths a long-buried secret that has the potential to plunge what's left of society into chaos. K's discovery leads him on a quest to find Rick Deckard.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/gNdLJU9TxrpGx4dkZidjys3fyy0.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg",
    media_type: "movie",
    category: "movie",
    release_date: "2017-10-04",
    vote_average: 7.6,
    vote_count: 13800,
    genres: ["Sci-Fi", "Drama", "Mystery"],
    runtime: "2h 44m",
    age_rating: "18+",
    match_score: 97,
    badge: "Sci-Fi Masterpiece",
    trailer_key: "gCcx85zbxz4",
    cast: ["Ryan Gosling", "Harrison Ford", "Ana de Armas", "Sylvia Hoeks", "Jared Leto"],
    director: "Denis Villeneuve",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  // ==================== BOLLYWOOD & HINDI CINEMA / WEB SERIES ====================
  {
    id: 84105,
    tmdbId: 84105,
    imdbId: "tt6473300",
    title: "Mirzapur",
    overview: 'A shocking incident at a wedding procession ignites a series of events entangling the lives of two families in the lawless city of Mirzapur. Across three explosive seasons, Akhandanand "Kaleen" Bhaiya and Guddu Pandit wage a ruthless war for the throne of Mirzapur.',
    backdrop_path: "https://image.tmdb.org/t/p/w1280/3dV7pWAdwIPKR2lMIACMfObXdgK.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/p0qM8hhlMF5DuxHBzl2EZR6TehX.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2024-07-05",
    first_air_date: "2018-11-15",
    vote_average: 8.5,
    vote_count: 9200,
    genres: ["Bollywood", "Crime", "Action", "Drama", "Thriller"],
    runtime: "3 Seasons",
    age_rating: "18+",
    match_score: 99,
    badge: "Season 3 Streaming",
    trailer_key: "33o3s4Vs4Sw",
    cast: ["Pankaj Tripathi", "Ali Fazal", "Divyenndu", "Shweta Tripathi", "Rasika Dugal", "Vijay Varma"],
    director: "Karan Anshuman, Gurmmeet Singh",
    audio_formats: ["Hindi 5.1", "4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 101352,
    tmdbId: 101352,
    imdbId: "tt12004706",
    title: "Panchayat",
    overview: "An engineering graduate, unable to find a better job option, joins as secretary of a Panchayat office in a remote village Phulera of Uttar Pradesh, navigating quirky village politics, heartfelt friendships, and rural life across three acclaimed seasons.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/iZ8EtGAqKWZdRJPzWfFseNfVxjh.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/8ivTX5q2otqXvH815BcOhxVkTPW.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2024-05-28",
    first_air_date: "2020-03-05",
    vote_average: 9,
    vote_count: 8500,
    genres: ["Bollywood", "Comedy", "Drama"],
    runtime: "3 Seasons",
    age_rating: "13+",
    match_score: 99,
    badge: "Season 3 Streaming",
    trailer_key: "mojZJ7oeD_g",
    cast: ["Jitendra Kumar", "Raghubir Yadav", "Neena Gupta", "Chandan Roy", "Faisal Malik"],
    director: "Deepak Kumar Mishra",
    audio_formats: ["Hindi 5.1", "4K Ultra HD"]
  },
  {
    id: 93352,
    tmdbId: 93352,
    imdbId: "tt9544034",
    title: "The Family Man",
    overview: "Srikant Tiwari is a middle-class man who also serves as a world-class spy for a special cell of the National Investigation Agency, trying to balance his high-stakes covert counter-terrorism operations with his unsuspecting family.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/eEzKigDI64OomZV6VTJvoPGmVu1.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/tE1NUJqw9gV6AVjQ1GTK78LbWJ9.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2021-06-04",
    first_air_date: "2019-09-20",
    vote_average: 8.7,
    vote_count: 7800,
    genres: ["Bollywood", "Action", "Thriller", "Drama"],
    runtime: "2 Seasons",
    age_rating: "16+",
    match_score: 99,
    badge: "#1 Spy Thriller",
    trailer_key: "XatRGut65VI",
    cast: ["Manoj Bajpayee", "Samantha Ruth Prabhu", "Priyamani", "Sharib Hashmi"],
    director: "Raj & DK",
    audio_formats: ["Hindi 5.1", "Tamil & Telugu", "Dolby Atmos"]
  },
  {
    id: 132117,
    tmdbId: 132117,
    imdbId: "tt15477488",
    title: "Farzi",
    overview: "Sunny, a brilliant small-time artist, is propelled into the high-stakes underworld of counterfeiting when he designs the ultimate fake currency note, drawing the relentless pursuit of fiery task force officer Michael.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/rGkjtv6UdL1ysDmZuBjbNl3PAA1.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/cTS86RwEBIDgCgUmjWQTSoPsK6p.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2023-02-10",
    first_air_date: "2023-02-10",
    vote_average: 8.4,
    vote_count: 5400,
    genres: ["Bollywood", "Crime", "Thriller", "Drama"],
    runtime: "1 Season",
    age_rating: "18+",
    match_score: 98,
    badge: "Blockbuster Series",
    trailer_key: "rcQ_xZdzPBc",
    cast: ["Shahid Kapoor", "Vijay Sethupathi", "Kay Kay Menon", "Raashii Khanna", "Bhuvan Arora"],
    director: "Raj & DK",
    audio_formats: ["Hindi 5.1", "4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 79352,
    tmdbId: 79352,
    imdbId: "tt6077448",
    title: "Sacred Games",
    overview: "A link in their pasts leads an honest cop to a fugitive gang boss, whose cryptic warning spurs the officer on a quest to save Mumbai from cataclysm.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/qtac9X9lSLqZFbxS71347N8MiID.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/uEbNtFbK4At9WBDGap23lt1qO9n.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2019-08-15",
    first_air_date: "2018-07-06",
    vote_average: 8.5,
    vote_count: 6800,
    genres: ["Bollywood", "Crime", "Drama", "Thriller"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 98,
    badge: "Cult Classic",
    trailer_key: "RWpuZXhCEkQ",
    cast: ["Saif Ali Khan", "Nawazuddin Siddiqui", "Pankaj Tripathi", "Radhika Apte"],
    director: "Anurag Kashyap, Vikramaditya Motwane",
    audio_formats: ["Hindi 5.1", "Dolby Vision"]
  },
  {
    id: 103051,
    tmdbId: 103051,
    imdbId: "tt9680440",
    title: "Paatal Lok",
    overview: "A down-and-out cop lands the case of a lifetime when four suspects are nabbed in the assassination attempt of a prime-time journalist. The pursuit leads him to the dark netherworld\u2014Paatal Lok.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/bVKoX1AiN1jjUcvC7BkXypJPF2X.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/8Hcq3HoJE4shH7BWkp9UNSFCE3O.jpg",
    media_type: "tv",
    category: "bollywood",
    release_date: "2020-05-15",
    first_air_date: "2020-05-15",
    vote_average: 8.2,
    vote_count: 4200,
    genres: ["Bollywood", "Crime", "Thriller", "Mystery"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 97,
    badge: "Critics Choice",
    trailer_key: "cNwWMW4mxO8",
    cast: ["Jaideep Ahlawat", "Neeraj Kabi", "Abhishek Banerjee", "Ishwak Singh"],
    director: "Avinash Arun, Prosit Roy",
    audio_formats: ["Hindi 5.1", "Dolby Atmos"]
  },
  {
    id: 781732,
    tmdbId: 781732,
    imdbId: "tt13751694",
    title: "Animal",
    overview: "A hardened son undergoes a ruthless transformation as heconsumes himself in a bloody war of vengeance after an assassination attempt on his powerful industrialist father.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/lprsAHkwMxk2iC6VZxNmV0H7g1t.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/hr9rjR3J0xBBKmlJ4n3gHId9ccx.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2023-12-01",
    vote_average: 7.4,
    vote_count: 1450,
    genres: ["Bollywood", "Action", "Crime", "Drama"],
    runtime: "3h 21m",
    age_rating: "18+",
    match_score: 98,
    badge: "Mega Blockbuster",
    trailer_key: "Dydmpfo68DA",
    cast: ["Ranbir Kapoor", "Anil Kapoor", "Bobby Deol", "Rashmika Mandanna", "Triptii Dimri"],
    director: "Sandeep Reddy Vanga",
    audio_formats: ["Hindi 5.1", "4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 864692,
    tmdbId: 864692,
    imdbId: "tt12844910",
    title: "Pathaan",
    overview: "Absen from the field for years, RAW agent Pathaan is pulled back into action to stop Jim, a former decorated agent turned rogue mercenary planning a biological attack against India.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/9wRAIQeOv2qzcgpfvA4dYZKeezl.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/arf00BkwvXo0CFKbaD9OpqdE4Nu.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2023-01-25",
    vote_average: 7.2,
    vote_count: 1320,
    genres: ["Bollywood", "Action", "Thriller", "Adventure"],
    runtime: "2h 26m",
    age_rating: "16+",
    match_score: 97,
    badge: "YRF Spy Universe",
    trailer_key: "vqu4z34wENw",
    cast: ["Shah Rukh Khan", "Deepika Padukone", "John Abraham", "Dimple Kapadia"],
    director: "Siddharth Anand",
    audio_formats: ["Hindi 5.1", "Dolby Atmos"]
  },
  {
    id: 587412,
    tmdbId: 587412,
    imdbId: "tt10698680",
    title: "K.G.F: Chapter 2",
    overview: "In the blood-soaked Kolar Gold Fields, Rocky's name strikes fear into his foes. While his allies look up to him, the government sees him as a threat to law and order, and Rocky must battle Adheera and Inayat Khalil for supremacy.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/nsV5Mfi9FAV4w8eDsdr7uqVswOk.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/khNVygolU0TxLIDWff5tQlAhZ23.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2022-04-14",
    vote_average: 8.2,
    vote_count: 2400,
    genres: ["Bollywood", "Action", "Crime", "Drama"],
    runtime: "2h 48m",
    age_rating: "16+",
    match_score: 99,
    badge: "All-Time Blockbuster",
    trailer_key: "JKa05nyUmuQ",
    cast: ["Yash", "Sanjay Dutt", "Raveena Tandon", "Srinidhi Shetty", "Prakash Raj"],
    director: "Prashanth Neel",
    audio_formats: ["Hindi 5.1", "Kannada Original", "Dolby Atmos"]
  },
  {
    id: 690957,
    tmdbId: 690957,
    imdbId: "tt9389998",
    title: "Pushpa: The Rise",
    overview: "Pushpa Raj, a coolie who rises in the world of red sandalwood smuggling, braves rival syndicates and ruthless police officer Bhanwar Singh Shekhawat with his iconic defiance: Jhukega Nahi!",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/jQIcn51nsvMrpB9NFwEOb9QHhFt.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/h6Pd89ngvl9quPVsx3KoJlQsvk9.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2021-12-16",
    vote_average: 7.8,
    vote_count: 1900,
    genres: ["Bollywood", "Action", "Drama", "Crime"],
    runtime: "2h 59m",
    age_rating: "16+",
    match_score: 98,
    badge: "Pan-India Phenomenon",
    trailer_key: "Q1NKMPhP8PY",
    cast: ["Allu Arjun", "Rashmika Mandanna", "Fahadh Faasil", "Sunil"],
    director: "Sukumar",
    audio_formats: ["Hindi 5.1", "Telugu Original", "Dolby Atmos"]
  },
  {
    id: 579974,
    tmdbId: 579974,
    imdbId: "tt8178634",
    title: "RRR (Rise Roar Revolt)",
    overview: "A fearless revolutionary and an officer in the British force, who once shared an unbreakable bond of brotherhood, decide to join hands and wage a fierce war against the British tyrants in 1920s India.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/i0Y0wP8H6SRgjr6QmuwbtQbS24D.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/wE0I6efAW4cDDmZQWtwZMOW44EJ.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2022-03-24",
    vote_average: 7.9,
    vote_count: 1700,
    genres: ["Bollywood", "Action", "Drama", "History"],
    runtime: "3h 07m",
    age_rating: "16+",
    match_score: 99,
    badge: "Oscar Winner",
    trailer_key: "GY4BgdUSpbE",
    cast: ["N. T. Rama Rao Jr.", "Ram Charan", "Alia Bhatt", "Ajay Devgn"],
    director: "S. S. Rajamouli",
    audio_formats: ["Hindi 5.1", "Telugu 5.1", "Dolby Atmos"]
  },
  {
    id: 801688,
    tmdbId: 801688,
    imdbId: "tt12735488",
    title: "Kalki 2898 AD",
    overview: "Set in a post-apocalyptic world in the year 2898 AD, a modern avatar of Vishnu is believed to have descended to earth to protect the world from evil forces in the sacred city of Kasi.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/o8XSR1SONnjcsv84NRu6Mwsl5io.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/rstcAnBeCkxNQjNp3YXrF6IP1tW.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2024-06-27",
    vote_average: 7.6,
    vote_count: 950,
    original_language: "te",
    genres: ["Bollywood", "South Indian", "Sci-Fi", "Action", "Fantasy"],
    runtime: "3h 01m",
    age_rating: "16+",
    match_score: 98,
    badge: "Sci-Fi Epic",
    trailer_key: "kQDd1AhGIHk",
    cast: ["Prabhas", "Amitabh Bachchan", "Kamal Haasan", "Deepika Padukone"],
    director: "Nag Ashwin",
    audio_formats: ["Hindi 5.1", "Telugu Original", "Dolby Atmos"]
  },
  {
    id: 872906,
    tmdbId: 872906,
    imdbId: "tt15354916",
    title: "Jawan",
    overview: "A man is driven by a personal vendetta to rectify the wrongs in society, while keeping a promise made years ago. He comes up against a monstrous outlaw with no fear who has caused extreme suffering to many.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/5LtSjMNw6j3LkG29Oa4O0iY5U8.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/jFt1gS4BGHlK8xt76Y81Alp4dbt.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2023-09-07",
    vote_average: 7.3,
    vote_count: 1100,
    genres: ["Bollywood", "Action", "Thriller"],
    runtime: "2h 49m",
    age_rating: "16+",
    match_score: 97,
    badge: "All-Time Record",
    trailer_key: "COv52Qyctws",
    cast: ["Shah Rukh Khan", "Nayanthara", "Vijay Sethupathi", "Deepika Padukone"],
    director: "Atlee Kumar",
    audio_formats: ["Hindi 5.1", "Dolby Vision"]
  },
  {
    id: 20453,
    tmdbId: 20453,
    imdbId: "tt1187043",
    title: "3 Idiots",
    overview: "Two friends embark on a quest for a lost buddy. On this journey, they encounter a long forgotten bet, a wedding they must crash, and a funeral that goes impossibly out of control, remembering their college days with the eccentric Rancho.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/u7kuUaySqXBVAtqEl9vkTkAzHV9.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/66A9MqXOyVFCssoloscw79z8Tew.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2009-12-25",
    vote_average: 8,
    vote_count: 2200,
    genres: ["Bollywood", "Comedy", "Drama"],
    runtime: "2h 50m",
    age_rating: "13+",
    match_score: 99,
    badge: "Timeless Classic",
    trailer_key: "K0eDlFX9GMc",
    cast: ["Aamir Khan", "R. Madhavan", "Sharman Joshi", "Kareena Kapoor"],
    director: "Rajkumar Hirani",
    audio_formats: ["Hindi 5.1", "Subtitles in 24 Languages"]
  },
  {
    id: 360814,
    tmdbId: 360814,
    imdbId: "tt5074352",
    title: "Dangal",
    overview: "Former wrestler Mahavir Singh Phogat and his two wrestler daughters struggle towards glory at the Commonwealth Games in the face of societal oppression.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/l0fNAHLOFReQJsxCOmGWvJDnimn.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/cJRPOLEexI7qp2DKtFfCh7YaaUG.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2016-12-21",
    vote_average: 8,
    vote_count: 980,
    genres: ["Bollywood", "Drama", "Sports", "Biography"],
    runtime: "2h 41m",
    age_rating: "13+",
    match_score: 98,
    badge: "Inspiring True Story",
    trailer_key: "x_7YlGv9u1g",
    cast: ["Aamir Khan", "Fatima Sana Shaikh", "Sanya Malhotra", "Sakshi Tanwar"],
    director: "Nitesh Tiwari",
    audio_formats: ["Hindi 5.1 Audio", "Dolby Atmos"]
  },
  {
    id: 1112426,
    tmdbId: 1112426,
    imdbId: "tt27510174",
    title: "Stree 2: Sarkate Ka Aatank",
    overview: "The town of Chanderi is haunted once again by a terrifying headless spirit who kidnaps modern women. The local youth, armed with bizarre remedies, seek the help of their old supernatural acquaintance to save their town.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/fVV0A67kDjTTQ4CvUn8LoletRmI.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/nfnhwfUEFuSOxxf4jDdBlY6Lccw.jpg",
    media_type: "movie",
    category: "bollywood",
    release_date: "2024-08-15",
    vote_average: 7.2,
    vote_count: 520,
    original_language: "hi",
    genres: ["Bollywood", "Comedy", "Horror"],
    runtime: "2h 27m",
    age_rating: "16+",
    match_score: 96,
    badge: "Mega Hit",
    trailer_key: "KVnhiNmS3v4",
    cast: ["Rajkummar Rao", "Shraddha Kapoor", "Pankaj Tripathi", "Aparshakti Khurana"],
    director: "Amar Kaushik",
    audio_formats: ["Hindi 5.1", "Spatial Audio"]
  },
  // ==================== SPORTS & CHAMPIONS ====================
  {
    id: 87083,
    tmdbId: 87083,
    imdbId: "tt8289930",
    title: "Formula 1: Drive to Survive",
    overview: "Drivers, managers and team owners live life in the fast lane \u2014 both on and off the track \u2014 during each cutthroat season of Formula 1 racing around the world.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/xefmNmSGCApfRPaqhIRTaAjFlpo.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/xGOGjJFYYeRSoOpnhN9IHZTXIxj.jpg",
    media_type: "tv",
    category: "sports",
    first_air_date: "2019-03-08",
    vote_average: 8.2,
    vote_count: 1400,
    genres: ["Sports", "Documentary"],
    runtime: "6 Seasons",
    age_rating: "16+",
    match_score: 98,
    badge: "Global Hit",
    trailer_key: "wtJPe1ksS6E",
    cast: ["Lewis Hamilton", "Max Verstappen", "Charles Leclerc", "Christian Horner", "Toto Wolff"],
    director: "James Gay-Rees, Paul Martin",
    audio_formats: ["4K Ultra HD", "Dolby Atmos", "Spatial Audio"]
  },
  {
    id: 79525,
    tmdbId: 79525,
    imdbId: "tt8420184",
    title: "The Last Dance",
    overview: "This docuseries gives a definitive, never-before-seen account of Michael Jordan and the 1990s Chicago Bulls, featuring exclusive unreleased footage from the unforgettable 1997-98 championship season.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/kY0h95L73t7a6ev6Rv0aHSCtN7y.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/oVf4xGGbDtwVHiKn8uTuSriY7PH.jpg",
    media_type: "tv",
    category: "sports",
    first_air_date: "2020-04-19",
    vote_average: 8.8,
    vote_count: 2600,
    genres: ["Sports", "Documentary", "History"],
    runtime: "10 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Emmy Winner",
    trailer_key: "Peh9Yqf1GX8",
    cast: ["Michael Jordan", "Scottie Pippen", "Dennis Rodman", "Phil Jackson", "Steve Kerr"],
    director: "Jason Hehir",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 235345,
    tmdbId: 235345,
    imdbId: "tt21287010",
    title: "Beckham",
    overview: "Featuring never-before-seen footage, this docuseries follows David Beckham's meteoric rise from humble working-class beginnings to global football icon.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/aYpkxxsDznjkAsJ7tsSH7I0ZbGT.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/y9d3trMAczZWFqYvGSW6V695vf3.jpg",
    media_type: "tv",
    category: "sports",
    first_air_date: "2023-10-04",
    vote_average: 8.4,
    vote_count: 850,
    genres: ["Sports", "Documentary", "Biography"],
    runtime: "4 Episodes",
    age_rating: "16+",
    match_score: 98,
    badge: "Critically Acclaimed",
    trailer_key: "jP1eY2B9E4k",
    cast: ["David Beckham", "Victoria Beckham", "Alex Ferguson", "Gary Neville"],
    director: "Fisher Stevens",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  // ==================== ANIME SERIES & MOVIES ====================
  {
    id: 1429,
    tmdbId: 1429,
    imdbId: "tt2560140",
    title: "Attack on Titan",
    overview: "After his hometown is destroyed and his mother is killed, young Eren Jaeger vows to cleanse the earth of the giant humanoid Titans that have brought humanity to the brink of extinction.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2013-04-07",
    vote_average: 8.7,
    vote_count: 6200,
    genres: ["Anime", "Animation", "Action", "Sci-Fi", "Fantasy"],
    runtime: "4 Seasons",
    age_rating: "18+",
    match_score: 99,
    badge: "Anime #1",
    trailer_key: "M_OauHnAFc8",
    cast: ["Yuki Kaji", "Yui Ishikawa", "Marina Inoue", "Hiroshi Kamiya"],
    director: "Tetsuro Araki, Yuichiro Hayashi",
    audio_formats: ["Original Japanese", "English Dub", "5.1 Audio"]
  },
  {
    id: 85937,
    tmdbId: 85937,
    imdbId: "tt9335498",
    title: "Demon Slayer: Kimetsu no Yaiba",
    overview: "It is the Taisho Period in Japan. Tanjiro, a kindhearted boy who sells charcoal for a living, finds his family slaughtered by a demon. To make matters worse, his younger sister Nezuko, the sole survivor, has been transformed into a demon herself. Tanjiro sets out on a dangerous journey to turn his sister back into a human and hunt down the demon who murdered his family.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/nTvM4mhqNlHIvUkI1gVnW6XP7GG.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/xUfRZu2mi8jH6SzQEJGP6tjBuYj.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2019-04-06",
    vote_average: 8.7,
    vote_count: 6100,
    genres: ["Anime", "Animation", "Action", "Fantasy"],
    runtime: "4 Seasons",
    age_rating: "16+",
    match_score: 99,
    badge: "Global Hit",
    trailer_key: "VQGCKyvzIM4",
    cast: ["Natsuki Hanae", "Akari Kito", "Hiro Shimono", "Yoshitsugu Matsuoka"],
    director: "Haruo Sotozaki (ufotable)",
    audio_formats: ["Japanese 5.1", "English Dub", "Dolby Atmos"]
  },
  {
    id: 95479,
    tmdbId: 95479,
    imdbId: "tt12343534",
    title: "Jujutsu Kaisen",
    overview: "Yuji Itadori, a high school student possessing phenomenal physical strength, joins the Tokyo Metropolitan Magic Technical College after swallowing a cursed talisman\u2014the finger of Ryomen Sukuna\u2014to become a powerful sorcerer who can protect others from grotesque Curses.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/qpin8cASXEVtwhzNsprHYFiOAGk.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/6qQzMJG27XOJsyAEEIisoJB45j2.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2020-10-03",
    vote_average: 8.6,
    vote_count: 3600,
    genres: ["Anime", "Animation", "Action", "Fantasy", "Supernatural"],
    runtime: "2 Seasons",
    age_rating: "16+",
    match_score: 98,
    badge: "Shibuya Incident",
    trailer_key: "pkKu9hVR-Ps",
    cast: ["Junya Enoki", "Yuma Uchida", "Asami Seto", "Yuichi Nakamura (Satoru Gojo)"],
    director: "Sunghoo Park, Shota Goshozono (MAPPA)",
    audio_formats: ["Japanese Original", "English 5.1", "Dolby Atmos"]
  },
  {
    id: 127532,
    tmdbId: 127532,
    imdbId: "tt21209876",
    title: "Solo Leveling",
    overview: "They say whatever doesn\u2019t kill you makes you stronger, but that\u2019s not the case for the world\u2019s weakest hunter Sung Jinwoo. After being brutally slaughtered by monsters in a high-ranking dungeon, Jinwoo came back with the System, a program only he can see, that\u2019s leveling him up in every way.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/xMNH87maNLt9n2bMDYeI6db5VFm.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/geCRueV3ElhRTr0xtJuEWJt6dJ1.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2024-01-07",
    vote_average: 8.6,
    vote_count: 1400,
    genres: ["Anime", "Animation", "Action", "Fantasy"],
    runtime: "2 Seasons",
    age_rating: "16+",
    match_score: 98,
    badge: "Trending Worldwide",
    trailer_key: "x81mS8F1xMo",
    cast: ["Taito Ban", "Genta Nakamura", "Reina Ueda", "Banjou Ginga"],
    director: "Shunsuke Nakashige (A-1 Pictures)",
    audio_formats: ["Japanese 5.1", "English Dub"]
  },
  {
    id: 13916,
    tmdbId: 13916,
    imdbId: "tt0877057",
    title: "Death Note",
    overview: "Light Yagami, a brilliant high school student, stumbles upon a notebook dropped by a Shinigami god of death. Those whose names are written in the notebook die. Light decides to use this divine power to eliminate criminals and create a utopian world where he reigns as god.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/koBa94NxTaGe2FoDzlXMuJptsv0.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/tCZFfYTIwrR7n94J6G14Y4hAFU6.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2006-10-04",
    vote_average: 8.6,
    vote_count: 4200,
    genres: ["Anime", "Mystery", "Psychological", "Crime", "Thriller"],
    runtime: "37 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Masterpiece",
    trailer_key: "NlJZ-YgAt-c",
    cast: ["Mamoru Miyano", "Kappei Yamaguchi", "Shidou Nakamura"],
    director: "Tetsuro Araki (Madhouse)",
    audio_formats: ["Japanese", "English Dub", "5.1 Audio"]
  },
  {
    id: 105248,
    tmdbId: 105248,
    imdbId: "tt12590266",
    title: "Cyberpunk: Edgerunners",
    overview: "In a dystopia riddled with corruption and cybernetic implants, a talented but reckless street kid named David Martinez strives to become a mercenary outlaw known as an edgerunner after losing everything.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/w0lU7U89Fm4K8BQD4hJQpQthxu9.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/v3JuB15WybKmxDeT1hWdK3j6eSJ.jpg",
    media_type: "tv",
    category: "anime",
    first_air_date: "2022-09-13",
    vote_average: 8.6,
    vote_count: 2300,
    genres: ["Anime", "Sci-Fi", "Action", "Cyberpunk"],
    runtime: "10 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "Studio TRIGGER",
    trailer_key: "JtqIas3bYhg",
    cast: ["KENN", "Aoi Yuki", "Hiroki Touchi", "Michiko Kaiden"],
    director: "Hiroyuki Imaishi",
    audio_formats: ["Original Japanese", "English Dub", "Dolby Atmos"]
  },
  {
    id: 372058,
    tmdbId: 372058,
    imdbId: "tt5311514",
    title: "Your Name (Kimi no Na wa)",
    overview: "High schoolers Mitsuha and Taki are complete strangers living separate lives. But suddenly, one night, they switch bodies in their dreams. To survive each other's lives, they must leave notes, forming a deep connection across space and time.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/mMtUybQ6hL24FXo0F3Z4j2KG7kZ.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/vfJFJPepRKapMd5G2ro7klIRysq.jpg",
    media_type: "movie",
    category: "anime",
    release_date: "2016-08-26",
    vote_average: 8.5,
    vote_count: 11e3,
    genres: ["Anime", "Animation", "Romance", "Fantasy", "Drama"],
    runtime: "1h 46m",
    age_rating: "10+",
    match_score: 99,
    badge: "Iconic Romance",
    trailer_key: "xU47nhruN-Q",
    cast: ["Ryunosuke Kamiki", "Mone Kamishiraishi", "Ryo Narita"],
    director: "Makoto Shinkai",
    audio_formats: ["RADWIMPS Soundtrack", "5.1 Audio"]
  },
  {
    id: 129,
    tmdbId: 129,
    imdbId: "tt0245429",
    title: "Spirited Away",
    overview: "A young girl, Chihiro, becomes trapped in a strange new world of spirits. When her parents undergo a mysterious transformation, she must call upon the courage she never knew she had to free her family.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/m4TUa2ciEWSlk37rOsjiSIvZDXE.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg",
    media_type: "movie",
    category: "anime",
    release_date: "2001-07-20",
    vote_average: 8.5,
    vote_count: 16e3,
    genres: ["Anime", "Animation", "Family", "Fantasy"],
    runtime: "2h 05m",
    age_rating: "All Ages",
    match_score: 99,
    badge: "Studio Ghibli",
    trailer_key: "ByXuk9QqQkk",
    cast: ["Rumi Hiiragi", "Miyu Irino", "Mari Natsuki", "Takashi Naito"],
    director: "Hayao Miyazaki",
    audio_formats: ["Joe Hisaishi Score", "5.1 Audio"]
  },
  // ==================== ASIAN DRAMAS / K-DRAMAS ====================
  {
    id: 93405,
    tmdbId: 93405,
    imdbId: "tt10919420",
    title: "Squid Game",
    overview: "Hundreds of cash-strapped players accept a strange invitation to compete in children's games with high stakes. Inside awaits a tempting prize: 45.6 billion won. But the price of losing is fatal.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/2meX1nMdScFOoV4370rqHWKmXhY.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/1QdXdRYfktUSONkl1oD5gc6Be0s.jpg",
    media_type: "tv",
    category: "kdrama",
    first_air_date: "2021-09-17",
    vote_average: 7.8,
    vote_count: 14e3,
    genres: ["Drama", "Thriller", "Mystery", "Action"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 99,
    badge: "#1 Worldwide Hit",
    trailer_key: "oqxAJKy0ii4",
    cast: ["Lee Jung-jae", "Park Hae-soo", "Wi Ha-jun", "Jung Ho-yeon"],
    director: "Hwang Dong-hyuk",
    audio_formats: ["Original Korean 5.1", "English Dub", "Dolby Atmos"]
  },
  {
    id: 94796,
    tmdbId: 94796,
    imdbId: "tt10850932",
    title: "Crash Landing on You",
    overview: "A paragliding mishap drops a South Korean heiress into North Korea - and into the life of an army officer, who decides he will help her hide and escape, sparking an impossible romance across the DMZ.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/3yEHM2HT2vrUtO93YzTJNgEfiZG.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/fgBNLPr6mC8pxuR79ENAJY4nBmj.jpg",
    media_type: "tv",
    category: "kdrama",
    first_air_date: "2019-12-14",
    vote_average: 8.7,
    vote_count: 1200,
    genres: ["K-Drama", "Romance", "Comedy", "Drama"],
    runtime: "16 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Beloved Romance",
    trailer_key: "GVQGWgeVc4k",
    cast: ["Hyun Bin", "Son Ye-jin", "Seo Ji-hye", "Kim Jung-hyun"],
    director: "Lee Jeong-hyo",
    audio_formats: ["Korean 5.1", "Subtitles in 32 Languages"]
  },
  {
    id: 215720,
    tmdbId: 215720,
    imdbId: "tt27668559",
    title: "Queen of Tears",
    overview: "The queen of department stores and the prince of supermarkets weather a marital crisis - until love miraculously begins to bloom again between them against all odds.",
    backdrop_path: "https://images.metahub.space/background/medium/tt27668559/img",
    poster_path: "https://image.tmdb.org/t/p/w500/7ZXLZ3KYL3IVvsSHBZaHjcNQzNU.jpg",
    media_type: "tv",
    category: "kdrama",
    first_air_date: "2024-03-09",
    vote_average: 8.8,
    vote_count: 980,
    genres: ["K-Drama", "Romance", "Drama", "Comedy"],
    runtime: "16 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Record Breaker",
    trailer_key: "qL4b9WwQ68M",
    cast: ["Kim Soo-hyun", "Kim Ji-won", "Park Sung-hoon", "Kwak Dong-yeon"],
    director: "Jang Young-woo, Kim Hee-won",
    audio_formats: ["Korean 5.1", "Spatial Audio"]
  },
  {
    id: 136283,
    tmdbId: 136283,
    imdbId: "tt21344706",
    title: "The Glory",
    overview: "Years after surviving horrific abuse in high school, a woman puts an elaborate revenge plot in motion to make her perpetrators pay for their crimes one by one.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/AjwoDj77HLlqcpwEGqsnvMXm5my.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/uUM4LVlPgIrww07OoEKrGWlS1Ej.jpg",
    media_type: "tv",
    category: "kdrama",
    first_air_date: "2022-12-30",
    vote_average: 8.5,
    vote_count: 1800,
    genres: ["K-Drama", "Thriller", "Drama", "Revenge"],
    runtime: "16 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "Award Winner",
    trailer_key: "tqFFztsbc9w",
    cast: ["Song Hye-kyo", "Lee Do-hyun", "Lim Ji-yeon", "Yeom Hye-ran"],
    director: "Ahn Gil-ho",
    audio_formats: ["Korean 5.1", "English Dub"]
  },
  {
    id: 99966,
    tmdbId: 99966,
    imdbId: "tt14169960",
    title: "All of Us Are Dead",
    overview: "A high school becomes ground zero for a zombie virus outbreak. Trapped students must fight their way out or turn into one of the rabid infected.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/8hp2CuGnw1iP5dLBVMAPUv23swx.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/pTEFqAjLd5YTsMD6NSUxV6Dq7A6.jpg",
    media_type: "tv",
    category: "kdrama",
    first_air_date: "2022-01-28",
    vote_average: 8.3,
    vote_count: 3800,
    genres: ["K-Drama", "Horror", "Action", "Sci-Fi"],
    runtime: "12 Episodes",
    age_rating: "18+",
    match_score: 97,
    badge: "Zombie Sensation",
    trailer_key: "IN5TD4vrcZU",
    cast: ["Park Ji-hu", "Yoon Chan-young", "Cho Yi-hyun", "Lomon"],
    director: "Lee JQ, Kim Nam-su",
    audio_formats: ["Korean 5.1", "English Dub"]
  },
  {
    id: 496243,
    tmdbId: 496243,
    imdbId: "tt6751668",
    title: "Parasite",
    overview: "All unemployed, Ki-taek's family takes peculiar interest in the wealthy and glamorous Parks for their livelihood until they get entangled in an unexpected incident.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/TU9NIjwzjoKPwQHoHshkFcQUCG.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg",
    media_type: "movie",
    category: "kdrama",
    release_date: "2019-05-30",
    vote_average: 8.5,
    vote_count: 17500,
    genres: ["Comedy", "Thriller", "Drama"],
    runtime: "2h 12m",
    age_rating: "16+",
    match_score: 99,
    badge: "4x Oscar Winner",
    trailer_key: "5xH0R_46n4Q",
    cast: ["Song Kang-ho", "Lee Sun-kyun", "Cho Yeo-jeong", "Choi Woo-shik", "Park So-dam"],
    director: "Bong Joon-ho",
    audio_formats: ["Korean 5.1", "Dolby Atmos"]
  },
  // ==================== BINGE-WORTHY TV SERIES ====================
  {
    id: 66732,
    tmdbId: 66732,
    imdbId: "tt4574334",
    title: "Stranger Things",
    overview: "When a young boy vanishes, a small town uncovers a mystery involving secret experiments, terrifying supernatural forces and one strange little girl.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/9P4IIMYY3HifqeruZq0ZZ9g7YUi.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/uOOtwVbSr4QDjAGIifLDwpb2Pdl.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2016-07-15",
    vote_average: 8.6,
    vote_count: 17200,
    genres: ["Sci-Fi", "Horror", "Drama", "Mystery"],
    runtime: "4 Seasons",
    age_rating: "16+",
    match_score: 99,
    badge: "Netflix Global Hit",
    trailer_key: "b9EkMc79ZSU",
    cast: ["Millie Bobby Brown", "Finn Wolfhard", "Winona Ryder", "David Harbour"],
    director: "The Duffer Brothers",
    audio_formats: ["4K Ultra HD", "Dolby Atmos", "Spatial Audio"]
  },
  {
    id: 1396,
    tmdbId: 1396,
    imdbId: "tt0903747",
    title: "Breaking Bad",
    overview: "Walter White, a New Mexico chemistry teacher, is diagnosed with Stage III cancer and given a prognosis of two years to live. He chooses to enter a dangerous world of drugs and crime with ex-student Jesse Pinkman to ensure his family's financial future.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/anFx9aTOOYqgS3v7x3R84Kz67ly.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2008-01-20",
    vote_average: 8.9,
    vote_count: 14e3,
    genres: ["Drama", "Crime", "Thriller"],
    runtime: "5 Seasons",
    age_rating: "18+",
    match_score: 99,
    badge: "#1 Rated Series",
    trailer_key: "HhesaQXLuRY",
    cast: ["Bryan Cranston", "Aaron Paul", "Anna Gunn", "Dean Norris", "Giancarlo Esposito"],
    director: "Vince Gilligan",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 100088,
    tmdbId: 100088,
    imdbId: "tt3581920",
    title: "The Last of Us",
    overview: "Twenty years after modern civilization has been destroyed, Joel, a hardened survivor, is hired to smuggle Ellie, a 14-year-old girl, out of an oppressive quarantine zone across a brutal, post-apocalyptic United States.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/lY2DhbA7Hy44fAKddr06UrXWWaQ.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/dmo6TYuuJgaYinXBPjrgG9mB5od.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2023-01-15",
    vote_average: 8.6,
    vote_count: 5100,
    genres: ["Drama", "Sci-Fi", "Action", "Adventure"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 98,
    badge: "HBO Masterpiece",
    trailer_key: "uLtkt8BonwM",
    cast: ["Pedro Pascal", "Bella Ramsey", "Gabriel Luna", "Anna Torv"],
    director: "Craig Mazin, Neil Druckmann",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 94605,
    tmdbId: 94605,
    imdbId: "tt11126994",
    title: "Arcane",
    overview: "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and incompatible convictions.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/87C0wecB8bHb1PsrKBI4kJiEkgV.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2021-11-06",
    vote_average: 8.7,
    vote_count: 4200,
    genres: ["Animation", "Sci-Fi", "Action", "Fantasy", "Drama"],
    runtime: "2 Seasons",
    age_rating: "16+",
    match_score: 99,
    badge: "Emmy Winner",
    trailer_key: "fXmAurh012s",
    cast: ["Hailee Steinfeld", "Ella Purnell", "Kevin Alejandro", "Katie Leung"],
    director: "Christian Linke, Alex Yee (Fortiche)",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 119051,
    tmdbId: 119051,
    imdbId: "tt13443470",
    title: "Wednesday",
    overview: "A sleuthing, supernaturally infused mystery charting Wednesday Addams' years as a student at Nevermore Academy, as she attempts to master her emerging psychic ability and thwart a monstrous killing spree.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/iHSwvRVsRyxpX7FE7GbviaDvgGZ.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/9PFonBhy4cQy7Jz20NpMygczOkv.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2022-11-23",
    vote_average: 8.4,
    vote_count: 8500,
    genres: ["Sci-Fi", "Mystery", "Comedy", "Fantasy"],
    runtime: "2 Seasons",
    age_rating: "13+",
    match_score: 97,
    badge: "Global Sensation",
    trailer_key: "Di310BC8zMg",
    cast: ["Jenna Ortega", "Gwendoline Christie", "Riki Lindhome", "Christina Ricci"],
    director: "Tim Burton",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 76479,
    tmdbId: 76479,
    imdbId: "tt1190634",
    title: "The Boys",
    overview: "A fun and irreverent take on what happens when superheroes\u2014who are as popular as celebrities, as influential as politicians, and as revered as gods\u2014abuse their superpowers rather than use them for good.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/bq28ajZaoMyzEIm6REelqyqtEDZ.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/in1R2dDc421JxsoRWaIIAqVI2KE.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2019-07-26",
    vote_average: 8.5,
    vote_count: 9800,
    genres: ["Action", "Sci-Fi", "Comedy", "Drama"],
    runtime: "4 Seasons",
    age_rating: "18+",
    match_score: 97,
    badge: "Action Packed",
    trailer_key: "06rueu_fh30",
    cast: ["Karl Urban", "Jack Quaid", "Antony Starr", "Erin Moriarty"],
    director: "Eric Kripke",
    audio_formats: ["4K Ultra HD", "5.1 Audio"]
  },
  {
    id: 95396,
    tmdbId: 95396,
    imdbId: "tt11280740",
    title: "Severance",
    overview: "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious colleague appears outside of work, it begins a journey to discover the truth about their jobs.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2022-02-18",
    vote_average: 8.4,
    vote_count: 2100,
    genres: ["Sci-Fi", "Mystery", "Drama", "Thriller"],
    runtime: "2 Seasons",
    age_rating: "16+",
    match_score: 96,
    badge: "Mind Bending",
    trailer_key: "xEQP4VVuyrY",
    cast: ["Adam Scott", "Patricia Arquette", "John Turturro", "Christopher Walken"],
    director: "Ben Stiller",
    audio_formats: ["4K Ultra HD", "Dolby Vision", "5.1 Surround"]
  },
  {
    id: 94997,
    tmdbId: 94997,
    imdbId: "tt11198330",
    title: "House of the Dragon",
    overview: "The Targaryen dynasty is at the absolute apex of its power, with more than 15 dragons under their yoke. Most empires crumble from such heights. In the case of the Targaryens, their slow fall begins when King Viserys breaks with a century of tradition by naming his daughter Rhaenyra heir to the Iron Throne.",
    backdrop_path: "https://image.tmdb.org/t/p/w1280/577eXC8wFQT0eUrJcgznSiFPRmk.jpg",
    poster_path: "https://image.tmdb.org/t/p/w500/7V0Ebks0GgpKvQ7QbLAIdX5dos4.jpg",
    media_type: "tv",
    category: "tv",
    first_air_date: "2022-08-21",
    vote_average: 8.4,
    vote_count: 4800,
    genres: ["Action", "Adventure", "Drama", "Fantasy"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 97,
    badge: "Fire & Blood",
    trailer_key: "DotnJ7tTA34",
    cast: ["Matt Smith", "Emma D'Arcy", "Olivia Cooke", "Rhys Ifans"],
    director: "Ryan Condal, George R.R. Martin",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  }
];

// src/data/southAsiaCatalog.ts
var TMDB_W1280 = "https://image.tmdb.org/t/p/w1280";
var TMDB_W500 = "https://image.tmdb.org/t/p/w500";
function makeSeriesSeasons(seriesTitle, count, backdropUrl, runtime = "42m") {
  return [
    {
      season_number: 1,
      name: `Season 1 (${count} Episodes)`,
      episodes: Array.from({ length: count }, (_, idx) => ({
        episode_number: idx + 1,
        title: `Episode ${idx + 1}`,
        duration: runtime,
        overview: `${seriesTitle} \u2014 Episode ${idx + 1}: Full HD streaming with adaptive HLS playback.`,
        thumbnail: backdropUrl
      }))
    }
  ];
}
var PAKISTANI_DRAMAS_AND_MOVIES = [
  {
    id: 217904,
    tmdbId: 217904,
    imdbId: "tt24223450",
    title: "Tere Bin",
    overview: "Meerab, an ambitious and headstrong young woman, is forced into a marriage of convenience with Murtasim, a powerful feudal lord with deep-rooted traditions, sparking an unforgettable saga of pride and love.",
    backdrop_path: `${TMDB_W1280}/pUIsEL8JyeIFrvgNU8i6Zb6kSd1.jpg`,
    poster_path: `${TMDB_W500}/4mBTFqDRzSxuLD8MM59nXvwyWEU.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2022-12-28",
    first_air_date: "2022-12-28",
    vote_average: 8.9,
    vote_count: 4200,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Drama"],
    runtime: "58 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Blockbuster Serial",
    cast: ["Wahaj Ali", "Yumna Zaidi", "Bushra Ansari", "Sabeena Farooq"],
    director: "Siraj-ul-Haq",
    audio_formats: ["4K Ultra HD", "Urdu Original"],
    seasons: makeSeriesSeasons("Tere Bin", 58, `${TMDB_W1280}/pUIsEL8JyeIFrvgNU8i6Zb6kSd1.jpg`)
  },
  {
    id: 260875,
    tmdbId: 260875,
    imdbId: "tt32820990",
    title: "Kabhi Main Kabhi Tum",
    overview: "Mustafa, an easygoing coder, marries Sharjeena after a sudden wedding fallout\u2014discovering unconditional partnership amidst financial struggle and family betrayal.",
    backdrop_path: `${TMDB_W1280}/iavWdHPaiMnUf0xhcsjudqEzjif.jpg`,
    poster_path: `${TMDB_W500}/l21CIu76YwyZBn3GIPqXULgKVQu.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2024-07-02",
    first_air_date: "2024-07-02",
    vote_average: 9.3,
    vote_count: 5200,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Drama", "Family"],
    runtime: "34 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Trending #1 PK",
    cast: ["Fahad Mustafa", "Hania Aamir", "Emmad Irfani", "Javed Sheikh"],
    director: "Badar Mehmood",
    audio_formats: ["4K Ultra HD", "Urdu Original"],
    seasons: makeSeriesSeasons("Kabhi Main Kabhi Tum", 34, `${TMDB_W1280}/iavWdHPaiMnUf0xhcsjudqEzjif.jpg`)
  },
  {
    id: 244909,
    tmdbId: 244909,
    imdbId: "tt29420551",
    title: "Ishq Murshid",
    overview: "Shahmeer Sikandar disguises himself as the humble Fazal Bakhsh to win the heart of Shibra, a principled young woman who despises political corruption.",
    backdrop_path: `${TMDB_W1280}/bOWeRgeqmjLNuZQI3SjZMW7w4tB.jpg`,
    poster_path: `${TMDB_W500}/m3meE0v00iTarAl4oMzPN9fq2zm.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2023-10-08",
    first_air_date: "2023-10-08",
    vote_average: 8.8,
    vote_count: 3600,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Comedy", "Drama"],
    runtime: "31 Episodes",
    age_rating: "13+",
    match_score: 98,
    badge: "Fan Favorite",
    cast: ["Bilal Abbas Khan", "Durefishan Saleem", "Omair Rana"],
    director: "Farooq Rind",
    audio_formats: ["4K Ultra HD", "Urdu Original"],
    seasons: makeSeriesSeasons("Ishq Murshid", 31, `${TMDB_W1280}/bOWeRgeqmjLNuZQI3SjZMW7w4tB.jpg`)
  },
  {
    id: 129682,
    tmdbId: 129682,
    imdbId: "tt15135108",
    title: "Parizaad",
    overview: "Parizaad, a sensitive poet born into humble beginnings, navigates heartbreak, societal prejudice, underworld trials, and extraordinary fortune in one of Pakistani television\u2019s finest classics.",
    backdrop_path: `${TMDB_W1280}/rir2tvfLpYZym2G9WBUHWgapNwV.jpg`,
    poster_path: `${TMDB_W500}/rKPB1TNRmHLvB7CWDs5qltwSlwG.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2021-07-20",
    first_air_date: "2021-07-20",
    vote_average: 9.2,
    vote_count: 5800,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama"],
    runtime: "29 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "All-Time Classic",
    cast: ["Ahmed Ali Akbar", "Yumna Zaidi", "Ushna Shah", "Naumaan Ijaz"],
    director: "Shahzad Kashmiri",
    audio_formats: ["4K Ultra HD", "Urdu Original"],
    seasons: makeSeriesSeasons("Parizaad", 29, `${TMDB_W1280}/rir2tvfLpYZym2G9WBUHWgapNwV.jpg`)
  },
  {
    id: 42109,
    tmdbId: 42109,
    imdbId: "tt2093982",
    title: "Humsafar",
    overview: "Ashar and Khirad are bound in a sudden marriage by a dying parent\u2019s wish. Just as deep love blossoms between them, deceitful family conspiracies tear them apart.",
    backdrop_path: `${TMDB_W1280}/jvmhaK1IMtTuDmhLkqxTJTlLhKp.jpg`,
    poster_path: `${TMDB_W500}/6zEJBpSl42mCwMghEyzCsloVscZ.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2011-09-24",
    first_air_date: "2011-09-24",
    vote_average: 9,
    vote_count: 6400,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Drama"],
    runtime: "23 Episodes",
    age_rating: "13+",
    match_score: 98,
    badge: "Iconic Hit",
    cast: ["Fawad Khan", "Mahira Khan", "Naveen Waqar", "Atiqa Odho"],
    director: "Sarmad Khoosat",
    audio_formats: ["HD Stream", "Urdu Original"],
    seasons: makeSeriesSeasons("Humsafar", 23, `${TMDB_W1280}/jvmhaK1IMtTuDmhLkqxTJTlLhKp.jpg`)
  },
  {
    id: 67170,
    tmdbId: 67170,
    imdbId: "tt2390729",
    title: "Zindagi Gulzar Hai",
    overview: "Kashaf Murtaza, a resilient middle-class scholar raised by a single mother, crosses paths with Zaroon Junaid, challenging class divides and expectations.",
    backdrop_path: `${TMDB_W1280}/93Y7yqk0KdYsZt4n3q7lgQ5pqdg.jpg`,
    poster_path: `${TMDB_W500}/hssHwWMboXTENQ7QlAj45ojTEmy.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2012-11-30",
    first_air_date: "2012-11-30",
    vote_average: 9.1,
    vote_count: 7100,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Drama"],
    runtime: "26 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Award Winner",
    cast: ["Fawad Khan", "Sanam Saeed", "Samina Peerzada"],
    director: "Sultana Siddiqui",
    audio_formats: ["HD Stream", "Urdu Original"],
    seasons: makeSeriesSeasons("Zindagi Gulzar Hai", 26, `${TMDB_W1280}/93Y7yqk0KdYsZt4n3q7lgQ5pqdg.jpg`)
  },
  {
    id: 95096,
    tmdbId: 95096,
    imdbId: "tt10810830",
    title: "Meray Paas Tum Ho",
    overview: "Danish, a devoted civil servant whose entire world revolves around his wife Mehwish and son Roomi, faces the ultimate betrayal.",
    backdrop_path: `${TMDB_W1280}/nNLawHQXWoDzyuTeC03P0DvYUio.jpg`,
    poster_path: `${TMDB_W500}/p9pWJEjI92sV9MRFgRc8WoOUPr7.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2019-08-17",
    first_air_date: "2019-08-17",
    vote_average: 8.7,
    vote_count: 4900,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Romance"],
    runtime: "23 Episodes",
    age_rating: "16+",
    match_score: 97,
    badge: "Record Breaker",
    cast: ["Humayun Saeed", "Ayeza Khan", "Adnan Siddiqui", "Hira Mani"],
    director: "Nadeem Baig",
    audio_formats: ["4K Ultra HD", "Urdu Original"],
    seasons: makeSeriesSeasons("Meray Paas Tum Ho", 23, `${TMDB_W1280}/nNLawHQXWoDzyuTeC03P0DvYUio.jpg`)
  },
  {
    id: 80018,
    tmdbId: 80018,
    imdbId: "tt8492818",
    title: "Suno Chanda",
    overview: "Arsal and Jiya live in an eccentric joint family and constantly scheme to break off their childhood engagement\u2014only to fall hilariously in love.",
    backdrop_path: `${TMDB_W1280}/y3vJWu4ZJJuuKGYjF0lbGwTxB5y.jpg`,
    poster_path: `${TMDB_W500}/9LHUup1oFpO3OYIiuVIbNUmrP9T.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2018-05-17",
    first_air_date: "2018-05-17",
    vote_average: 8.6,
    vote_count: 1850,
    original_language: "ur",
    genres: ["Pakistani Drama", "Comedy", "Romance", "Family"],
    runtime: "60 Episodes",
    age_rating: "TV-PG",
    match_score: 96,
    badge: "Ramzan Classic",
    cast: ["Iqra Aziz", "Farhan Saeed", "Nadia Afgan"],
    seasons: makeSeriesSeasons("Suno Chanda", 30, `${TMDB_W1280}/y3vJWu4ZJJuuKGYjF0lbGwTxB5y.jpg`)
  },
  {
    id: 124807,
    tmdbId: 124807,
    imdbId: "tt14472196",
    title: "Chupke Chupke",
    overview: "Two feuding branches of the Nawab family\u2014led by spirited grandmothers Bebe and Amma\u2014ignite chaotic generational banter, academic rivalry, and unexpected romance.",
    backdrop_path: `${TMDB_W1280}/wh5zuYORJjb6sQA9ktCWzNbBxON.jpg`,
    poster_path: `${TMDB_W500}/2yp3k5yLWR6MPIXXPA9nri9crh1.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2021-04-14",
    first_air_date: "2021-04-14",
    vote_average: 8.7,
    vote_count: 1400,
    original_language: "ur",
    genres: ["Pakistani Drama", "Comedy", "Romance", "Family"],
    runtime: "30 Episodes",
    age_rating: "TV-PG",
    match_score: 96,
    badge: "Family Comedy",
    cast: ["Ayeza Khan", "Osman Khalid Butt", "Arslan Naseer", "Aymen Saleem"],
    seasons: makeSeriesSeasons("Chupke Chupke", 30, `${TMDB_W1280}/wh5zuYORJjb6sQA9ktCWzNbBxON.jpg`)
  },
  {
    id: 95357,
    tmdbId: 95357,
    imdbId: "tt10631954",
    title: "Alif",
    overview: "A celebrated filmmaker plagued by past losses and a spiritual calligrapher\u2019s granddaughter collide in a lyrical journey of art, faith, and redemption.",
    backdrop_path: `${TMDB_W1280}/yeMYqo3FtsxPPAh8SlLvR0ef9Zt.jpg`,
    poster_path: `${TMDB_W500}/gdNytcms9fONO3KRYw9dW9FAA9a.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2019-10-05",
    first_air_date: "2019-10-05",
    vote_average: 9,
    vote_count: 1120,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama"],
    runtime: "24 Episodes",
    age_rating: "13+",
    match_score: 97,
    badge: "Critically Acclaimed",
    cast: ["Hamza Ali Abbasi", "Sajal Aly", "Kubra Khan", "Ahsan Khan"],
    seasons: makeSeriesSeasons("Alif", 24, `${TMDB_W1280}/yeMYqo3FtsxPPAh8SlLvR0ef9Zt.jpg`)
  },
  {
    id: 95048,
    tmdbId: 95048,
    imdbId: "tt10984824",
    title: "Ehd-e-Wafa",
    overview: "Four inseparable Lawrence College friends\u2014Saad, Shahzain, Shariq, and Shehryar\u2014forge vastly different paths across the military, politics, media, and bureaucracy.",
    backdrop_path: `${TMDB_W1280}/pctpXKKsCpncOUmwIP4VQUGgWs8.jpg`,
    poster_path: `${TMDB_W500}/jpful9u5gMOwx2WqRSU2eQ12c7p.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2019-09-22",
    first_air_date: "2019-09-22",
    vote_average: 8.9,
    vote_count: 1650,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama"],
    runtime: "25 Episodes",
    age_rating: "TV-PG",
    match_score: 97,
    badge: "Youth Anthem",
    cast: ["Ahad Raza Mir", "Osman Khalid Butt", "Ahmed Ali Akbar", "Wahaj Ali"],
    seasons: makeSeriesSeasons("Ehd-e-Wafa", 25, `${TMDB_W1280}/pctpXKKsCpncOUmwIP4VQUGgWs8.jpg`)
  },
  {
    id: 153305,
    tmdbId: 153305,
    imdbId: "tt15848772",
    title: "Sinf-e-Aahan",
    overview: "Seven courageous young women from diverse Pakistani backgrounds unite at the Pakistan Military Academy, proving women of steel forge their own destiny.",
    backdrop_path: `${TMDB_W1280}/bEB51hmKaNP7498VINIKrqbtlxw.jpg`,
    poster_path: `${TMDB_W500}/mWX5FpshI04cCHIkULTDimxFWlU.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2021-11-27",
    first_air_date: "2021-11-27",
    vote_average: 8.6,
    vote_count: 980,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Action"],
    runtime: "24 Episodes",
    age_rating: "13+",
    match_score: 96,
    cast: ["Sajal Aly", "Yumna Zaidi", "Syra Yousuf", "Kubra Khan", "Ramsha Khan"],
    seasons: makeSeriesSeasons("Sinf-e-Aahan", 24, `${TMDB_W1280}/bEB51hmKaNP7498VINIKrqbtlxw.jpg`)
  },
  {
    id: 156358,
    tmdbId: 156358,
    imdbId: "tt15524088",
    title: "Sang-e-Mah",
    overview: "Set against majestic northern valleys, Hilmand challenges deeply entrenched tribal customs and dark family secrets in a gripping drama starring Atif Aslam.",
    backdrop_path: `${TMDB_W1280}/qg5nCbW0ivnbZMBplxx9aBPMVnG.jpg`,
    poster_path: `${TMDB_W500}/3CUYnTFC0h4fbcdQYYpGCnqWHrB.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2022-01-09",
    first_air_date: "2022-01-09",
    vote_average: 8.7,
    vote_count: 890,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Mystery"],
    runtime: "26 Episodes",
    age_rating: "16+",
    match_score: 96,
    cast: ["Atif Aslam", "Naumaan Ijaz", "Kubra Khan", "Sania Saeed", "Hania Aamir"],
    seasons: makeSeriesSeasons("Sang-e-Mah", 26, `${TMDB_W1280}/qg5nCbW0ivnbZMBplxx9aBPMVnG.jpg`)
  },
  {
    id: 76444,
    tmdbId: 76444,
    imdbId: "tt3655270",
    title: "Pyarey Afzal",
    overview: "Afzal Subhanullah, a carefree cricketer turned Karachi underworld enforcer, loves Farah silently through heartfelt unsent letters that reshape both their fates.",
    backdrop_path: `${TMDB_W1280}/yl2k5AOCFnkofMz19v5j4fgtxmR.jpg`,
    poster_path: `${TMDB_W500}/gjzwM4HlIVoU71KzVdIr4JPliEY.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2013-11-26",
    first_air_date: "2013-11-26",
    vote_average: 9,
    vote_count: 1400,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Romance"],
    runtime: "37 Episodes",
    age_rating: "13+",
    match_score: 97,
    cast: ["Hamza Ali Abbasi", "Ayeza Khan", "Sana Javed"],
    seasons: makeSeriesSeasons("Pyarey Afzal", 37, `${TMDB_W1280}/yl2k5AOCFnkofMz19v5j4fgtxmR.jpg`)
  },
  {
    id: 34479,
    tmdbId: 34479,
    imdbId: "tt1842669",
    title: "Dastaan",
    overview: "Adapted from Razia Butt\u2019s Bano, an epic historical romance capturing love, resilience, and harrowing sacrifice during the 1947 Partition.",
    backdrop_path: `${TMDB_W1280}/3nyve6KverdEFfEzQTXqhakHlDk.jpg`,
    poster_path: `${TMDB_W500}/e1NjIaPK1hY0mevYE6xNZwfUpQu.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2010-06-26",
    first_air_date: "2010-06-26",
    vote_average: 9.2,
    vote_count: 1320,
    original_language: "ur",
    genres: ["Pakistani Drama", "History", "Drama", "Romance"],
    runtime: "23 Episodes",
    age_rating: "16+",
    match_score: 98,
    badge: "Masterpiece",
    cast: ["Fawad Khan", "Sanam Baloch", "Ahsan Khan", "Saba Qamar"],
    seasons: makeSeriesSeasons("Dastaan", 23, `${TMDB_W1280}/3nyve6KverdEFfEzQTXqhakHlDk.jpg`)
  },
  {
    id: 67306,
    tmdbId: 67306,
    imdbId: "tt5873440",
    title: "Udaari",
    overview: "A groundbreaking social drama following courageous mothers and daughters confronting abuse while chasing hope through folk and pop music.",
    backdrop_path: `${TMDB_W1280}/8OfRhI60hftnlAAiWHwVZOvKhSv.jpg`,
    poster_path: `${TMDB_W500}/mV2qV7jHxEFHUnhQwMagghLNl7C.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2016-04-10",
    first_air_date: "2016-04-10",
    vote_average: 8.9,
    vote_count: 1100,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama"],
    runtime: "24 Episodes",
    age_rating: "16+",
    match_score: 97,
    cast: ["Bushra Ansari", "Ahsan Khan", "Urwa Hocane", "Farhan Saeed"],
    seasons: makeSeriesSeasons("Udaari", 24, `${TMDB_W1280}/8OfRhI60hftnlAAiWHwVZOvKhSv.jpg`)
  },
  {
    id: 242530,
    tmdbId: 242530,
    imdbId: "tt28651204",
    title: "Jaan-e-Jahan",
    overview: "Shehram must guard his late father\u2019s ancestral legacy against scheming step-relatives while Mahnoor teaches dignity and quiet courage.",
    backdrop_path: `${TMDB_W1280}/f0PodnhUgmRTfyrShPrN65dwnhz.jpg`,
    poster_path: `${TMDB_W500}/ouB9Gf3B06j6e78DBnFD3e5qxp7.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2023-12-22",
    first_air_date: "2023-12-22",
    vote_average: 8.5,
    vote_count: 680,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Drama"],
    runtime: "40 Episodes",
    age_rating: "13+",
    match_score: 96,
    cast: ["Hamza Ali Abbasi", "Ayeza Khan", "Nawal Saeed"],
    seasons: makeSeriesSeasons("Jaan-e-Jahan", 40, `${TMDB_W1280}/f0PodnhUgmRTfyrShPrN65dwnhz.jpg`)
  },
  {
    id: 277765,
    tmdbId: 277765,
    imdbId: "tt32281414",
    title: "Noor Jahan",
    overview: "Behind the grand gates of Noor Jahan\u2019s mansion, a matriarch rules her three sons\u2019 marriages with iron resolve\u2014until Noor Bano confronts the family\u2019s past.",
    backdrop_path: `${TMDB_W1280}/ktwuD9P0TJQgZ2xHRAAD5WLnXVQ.jpg`,
    poster_path: `${TMDB_W500}/ud3ZJym0FhsewK9IFJg1qx9M9US.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2024-05-24",
    first_air_date: "2024-05-24",
    vote_average: 8.6,
    vote_count: 540,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Family"],
    runtime: "34 Episodes",
    age_rating: "13+",
    match_score: 96,
    cast: ["Saba Hamid", "Kubra Khan", "Ali Rehman Khan", "Zoya Nasir"],
    seasons: makeSeriesSeasons("Noor Jahan", 34, `${TMDB_W1280}/ktwuD9P0TJQgZ2xHRAAD5WLnXVQ.jpg`)
  },
  {
    id: 157375,
    tmdbId: 157375,
    imdbId: "tt6815152",
    title: "Yakeen Ka Safar",
    overview: "Zubiya battles trauma and guilt to build a healing life as a young doctor in the northern mountains, where Dr. Asfandyar teaches her to trust again.",
    backdrop_path: `${TMDB_W1280}/fIiMw9fl6NVAvms5IirVf4iaLmH.jpg`,
    poster_path: `${TMDB_W500}/xTghA3EG1EGbF4HKJ59AFRFs8Vn.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2017-04-19",
    first_air_date: "2017-04-19",
    vote_average: 8.9,
    vote_count: 920,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama", "Romance"],
    runtime: "29 Episodes",
    age_rating: "13+",
    match_score: 97,
    cast: ["Sajal Aly", "Ahad Raza Mir", "Hira Mani"],
    seasons: makeSeriesSeasons("Yakeen Ka Safar", 29, `${TMDB_W1280}/fIiMw9fl6NVAvms5IirVf4iaLmH.jpg`)
  },
  {
    id: 272685,
    tmdbId: 272685,
    imdbId: "tt33425060",
    title: "Duniyapur",
    overview: "Two rival dynasties fight for absolute dominance in the lawless town of Duniyapur in Pakistan\u2019s most ambitious action-drama television production.",
    backdrop_path: `${TMDB_W1280}/xs1OvZuuKxvwwOcP92RNRs2dkbS.jpg`,
    poster_path: `${TMDB_W500}/eWbJoxsmKNw8KywdHGApT82Jbdo.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2024-09-25",
    first_air_date: "2024-09-25",
    vote_average: 8.8,
    vote_count: 420,
    original_language: "ur",
    genres: ["Pakistani Drama", "Action", "Drama"],
    runtime: "28 Episodes",
    age_rating: "16+",
    match_score: 96,
    cast: ["Khushhal Khan", "Ramsha Khan", "Naumaan Ijaz", "Sami Khan"],
    seasons: makeSeriesSeasons("Duniyapur", 28, `${TMDB_W1280}/xs1OvZuuKxvwwOcP92RNRs2dkbS.jpg`)
  },
  {
    id: 21630,
    tmdbId: 21630,
    imdbId: "tt1634385",
    title: "Coke Studio Pakistan",
    overview: "Iconic Pakistani music series uniting classical qawwali, folk, sufi, rock, and modern hip-hop live studio performances.",
    backdrop_path: `${TMDB_W1280}/4iKWLtlBFULPxrgDRaeXvquLrt5.jpg`,
    poster_path: `${TMDB_W500}/lh716YKnwHuKzzmcziL27YdqAB.jpg`,
    media_type: "tv",
    category: "pakistani",
    release_date: "2008-06-07",
    first_air_date: "2008-06-07",
    vote_average: 8.9,
    vote_count: 1200,
    original_language: "ur",
    genres: ["Pakistani Drama", "Music", "Documentary"],
    runtime: "15 Seasons",
    age_rating: "TV-G",
    match_score: 97,
    seasons: makeSeriesSeasons("Coke Studio Pakistan", 12, `${TMDB_W1280}/4iKWLtlBFULPxrgDRaeXvquLrt5.jpg`)
  },
  {
    id: 464293,
    tmdbId: 464293,
    imdbId: "tt10698680",
    title: "The Legend of Maula Jatt",
    overview: "From times untold where legends are written in soil with blood, Maula Jatt takes on his brutal arch-nemesis Noori Natt in Pakistan\u2019s biggest blockbuster film.",
    backdrop_path: `${TMDB_W1280}/xf4RWs9M3USzgscDBIZP93BwpGE.jpg`,
    poster_path: `${TMDB_W500}/yUEOw8086kiIYyJRg9ebFXSfqna.jpg`,
    media_type: "movie",
    category: "pakistani",
    release_date: "2022-10-13",
    vote_average: 8.6,
    vote_count: 6800,
    original_language: "pa",
    genres: ["Pakistani Drama", "Action", "Drama"],
    runtime: "2h 33m",
    age_rating: "18+",
    match_score: 98,
    badge: "Epic Cinema",
    cast: ["Fawad Khan", "Hamza Ali Abbasi", "Mahira Khan", "Humaima Malick"],
    director: "Bilal Lashari",
    audio_formats: ["4K Ultra HD", "Dolby Atmos"]
  },
  {
    id: 465134,
    tmdbId: 465134,
    imdbId: "tt6870618",
    title: "Punjab Nahi Jaungi",
    overview: "Fawad Khagga travels from rural Sargodha to Karachi to win over city-bred Amal in Nadeem Baig\u2019s beloved Lollywood romantic comedy blockbuster.",
    backdrop_path: `${TMDB_W1280}/whHc0tLO6I4ALvlUHGuJM329RUB.jpg`,
    poster_path: `${TMDB_W500}/j00DqulduMkONV8yE46uQgk06I2.jpg`,
    media_type: "movie",
    category: "pakistani",
    release_date: "2017-09-01",
    vote_average: 8.1,
    vote_count: 890,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Comedy"],
    runtime: "2h 38m",
    age_rating: "13+",
    match_score: 95,
    badge: "Lollywood Hit",
    cast: ["Humayun Saeed", "Mehwish Hayat", "Urwa Hocane", "Ahmed Ali Butt"],
    director: "Nadeem Baig"
  },
  {
    id: 361759,
    tmdbId: 361759,
    imdbId: "tt4915928",
    title: "Jawani Phir Nahi Ani",
    overview: "A divorce lawyer Whisking three henpecked friends off on a Bangkok boys\u2019 getaway sparks hilarious misunderstandings and non-stop comedy.",
    backdrop_path: `${TMDB_W1280}/rvyoEeQdSqWZnzbWJ8EMxdTu82K.jpg`,
    poster_path: `${TMDB_W500}/5HGNGMKPoVPDRN5I8UWQPtqDFYj.jpg`,
    media_type: "movie",
    category: "pakistani",
    release_date: "2015-09-25",
    vote_average: 7.9,
    vote_count: 760,
    original_language: "ur",
    genres: ["Pakistani Drama", "Comedy"],
    runtime: "2h 20m",
    age_rating: "13+",
    match_score: 94,
    cast: ["Humayun Saeed", "Hamza Ali Abbasi", "Vasay Chaudhry", "Mehwish Hayat"],
    director: "Nadeem Baig"
  },
  {
    id: 995170,
    tmdbId: 995170,
    imdbId: "tt11509172",
    title: "London Nahi Jaunga",
    overview: "Sara discovers secrets in her mother\u2019s diary and travels to Punjab, where charming Chaudhary Jameel turns her assumptions upside down.",
    backdrop_path: "",
    poster_path: `${TMDB_W500}/tnbUx3tuweKlLFtCpFtV7y2zZ8O.jpg`,
    media_type: "movie",
    category: "pakistani",
    release_date: "2022-07-08",
    vote_average: 8,
    vote_count: 640,
    original_language: "ur",
    genres: ["Pakistani Drama", "Romance", "Comedy", "Drama"],
    runtime: "2h 30m",
    age_rating: "13+",
    match_score: 95,
    cast: ["Humayun Saeed", "Mehwish Hayat", "Kubra Khan", "Gohar Rasheed"],
    director: "Nadeem Baig"
  },
  {
    id: 962571,
    tmdbId: 962571,
    imdbId: "tt19719976",
    title: "Joyland",
    overview: "Haider, the youngest son in a traditional Lahore family, secretly takes a job at an erotic dance theatre and falls for trans starlet Biba in this Cannes Jury Prize winner.",
    backdrop_path: `${TMDB_W1280}/aO4DsNW3YwldPl9CyChkWFLbFV8.jpg`,
    poster_path: `${TMDB_W500}/7InKwVFgvIgfwuPKd0C3R9OeoN7.jpg`,
    media_type: "movie",
    category: "pakistani",
    release_date: "2022-11-18",
    vote_average: 8.1,
    vote_count: 1450,
    original_language: "ur",
    genres: ["Pakistani Drama", "Drama"],
    runtime: "2h 06m",
    age_rating: "18+",
    match_score: 96,
    badge: "Cannes Winner",
    cast: ["Ali Junejo", "Alina Khan", "Rasti Farooq", "Sania Saeed"],
    director: "Saim Sadiq"
  }
];
var INDIAN_DRAMAS_AND_CINEMA = [
  {
    id: 111188,
    tmdbId: 111188,
    imdbId: "tt12392504",
    title: "Scam 1992: The Harshad Mehta Story",
    overview: "Set in 1980s and 90s Bombay, Harshad Mehta single-handedly lifts the stock market to dizzying heights before triggering India\u2019s biggest financial scandal.",
    backdrop_path: `${TMDB_W1280}/tTYP1npvBU90NthceezScfXGiOl.jpg`,
    poster_path: `${TMDB_W500}/cBVPwBSVNSVtQocQfyHPFqoIohj.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2020-10-09",
    first_air_date: "2020-10-09",
    vote_average: 9.2,
    vote_count: 4200,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Crime", "Biography"],
    runtime: "10 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Masterpiece",
    cast: ["Pratik Gandhi", "Shreya Dhanwanthary", "Hemant Kher"],
    director: "Hansal Mehta",
    seasons: makeSeriesSeasons("Scam 1992", 10, `${TMDB_W1280}/tTYP1npvBU90NthceezScfXGiOl.jpg`, "52m")
  },
  {
    id: 100911,
    tmdbId: 100911,
    imdbId: "tt11912196",
    title: "Asur",
    overview: "Forensic expert Nikhil Nair returns to CBI alongside mentor Dhananjay Rajpoot to hunt a ruthless serial killer obsessed with Indian mythology.",
    backdrop_path: `${TMDB_W1280}/eXUr34XTqYaDwyOerFpL6sUOgDL.jpg`,
    poster_path: `${TMDB_W500}/aw8W6JCrE3zsQexfvsu4cDjb1ub.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2020-03-02",
    first_air_date: "2020-03-02",
    vote_average: 8.6,
    vote_count: 2300,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Crime", "Mystery", "Thriller"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 97,
    badge: "Crime Thriller",
    cast: ["Arshad Warsi", "Barun Sobti", "Anupriya Goenka", "Ridhi Dogra"],
    seasons: makeSeriesSeasons("Asur", 8, `${TMDB_W1280}/eXUr34XTqYaDwyOerFpL6sUOgDL.jpg`, "45m")
  },
  {
    id: 89113,
    tmdbId: 89113,
    imdbId: "tt9432978",
    title: "Kota Factory",
    overview: "Dedicated to Shrimati SL Loney ji\u2014Vaibhav moves to India\u2019s coaching capital Kota to crack IIT-JEE amidst friendship, pressure, and Jeetu Bhaiya\u2019s mentorship.",
    backdrop_path: `${TMDB_W1280}/mQEmKXSFlzBlSoYgut0VfjxAzoA.jpg`,
    poster_path: `${TMDB_W500}/fMBookmwL6HjIgIVTjQ6EMr3pCH.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2019-04-16",
    first_air_date: "2019-04-16",
    vote_average: 8.9,
    vote_count: 3100,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Drama", "Comedy"],
    runtime: "3 Seasons",
    age_rating: "13+",
    match_score: 98,
    badge: "TVF Classic",
    cast: ["Jitendra Kumar", "Mayur More", "Ranjan Raj", "Ahsaas Channa"],
    seasons: makeSeriesSeasons("Kota Factory", 5, `${TMDB_W1280}/mQEmKXSFlzBlSoYgut0VfjxAzoA.jpg`, "40m")
  },
  {
    id: 90966,
    tmdbId: 90966,
    imdbId: "tt10530900",
    title: "Gullak",
    overview: "Set in quaint North Indian lanes, the endearing Mishra family opens its piggy bank of everyday joys, squabbles, bills, and nostalgia.",
    backdrop_path: `${TMDB_W1280}/t0J74zw5N5Ux7CvvBtIHvjnSB4n.jpg`,
    poster_path: `${TMDB_W500}/arn3mvRYSrEqO7vaKbH8QxM8EEK.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2019-06-27",
    first_air_date: "2019-06-27",
    vote_average: 9.1,
    vote_count: 2600,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Comedy", "Family"],
    runtime: "4 Seasons",
    age_rating: "TV-PG",
    match_score: 98,
    badge: "Heartwarming Hit",
    cast: ["Jameel Khan", "Geetanjali Kulkarni", "Vaibhav Raj Gupta", "Harsh Mayar"],
    seasons: makeSeriesSeasons("Gullak", 5, `${TMDB_W1280}/t0J74zw5N5Ux7CvvBtIHvjnSB4n.jpg`, "32m")
  },
  {
    id: 124411,
    tmdbId: 124411,
    imdbId: "tt14392248",
    title: "Aspirants",
    overview: "Abhilash, SK, and Guri navigate Old Rajinder Nagar\u2019s UPSC Civil Services grind between past dreams and present responsibilities.",
    backdrop_path: `${TMDB_W1280}/1g3856hsrYrSp6gWQMUpwqDw8Nb.jpg`,
    poster_path: `${TMDB_W500}/lG8wK40jH4EX6dbVFI1fzw2E96N.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2021-04-07",
    first_air_date: "2021-04-07",
    vote_average: 9,
    vote_count: 2150,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Drama"],
    runtime: "2 Seasons",
    age_rating: "13+",
    match_score: 98,
    cast: ["Naveen Kasturia", "Shivankit Singh Parihar", "Abhilash Thapliyal", "Sunny Hinduja"],
    seasons: makeSeriesSeasons("Aspirants", 5, `${TMDB_W1280}/1g3856hsrYrSp6gWQMUpwqDw8Nb.jpg`, "42m")
  },
  {
    id: 156716,
    tmdbId: 156716,
    imdbId: "tt15204292",
    title: "Heeramandi: The Diamond Bazaar",
    overview: "Sanjay Leela Bhansali\u2019s opulent period saga of courtesans Mallikajaan and Fareedan battling over power, love, and India\u2019s freedom movement in 1940s Lahore.",
    backdrop_path: `${TMDB_W1280}/z0F11p7HBaIUizZHGzyZ32FLm7O.jpg`,
    poster_path: `${TMDB_W500}/uSmnvWK3bCPz87jkE0GpZsMnYpT.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2024-05-01",
    first_air_date: "2024-05-01",
    vote_average: 8.2,
    vote_count: 1950,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "History", "Drama"],
    runtime: "8 Episodes",
    age_rating: "18+",
    match_score: 96,
    cast: ["Manisha Koirala", "Sonakshi Sinha", "Aditi Rao Hydari", "Richa Chadha"],
    director: "Sanjay Leela Bhansali",
    seasons: makeSeriesSeasons("Heeramandi", 8, `${TMDB_W1280}/z0F11p7HBaIUizZHGzyZ32FLm7O.jpg`, "54m")
  },
  {
    id: 100612,
    tmdbId: 100612,
    imdbId: "tt11854694",
    title: "Special Ops",
    overview: "RAW officer Himmat Singh suspects a single mastermind behind nineteen years of terror attacks across India and leads a covert global manhunt.",
    backdrop_path: `${TMDB_W1280}/A7A1s8O4M2rFlAbbcSlIxrgCY9i.jpg`,
    poster_path: `${TMDB_W500}/Alt3SumKnwARDJTUnkEKQrttSBd.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2020-03-17",
    first_air_date: "2020-03-17",
    vote_average: 8.6,
    vote_count: 1850,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Action", "Thriller"],
    runtime: "8 Episodes",
    age_rating: "16+",
    match_score: 97,
    cast: ["Kay Kay Menon", "Karan Tacker", "Vinay Pathak", "Saiyami Kher"],
    director: "Neeraj Pandey",
    seasons: makeSeriesSeasons("Special Ops", 8, `${TMDB_W1280}/A7A1s8O4M2rFlAbbcSlIxrgCY9i.jpg`, "48m")
  },
  {
    id: 87508,
    tmdbId: 87508,
    imdbId: "tt9398466",
    title: "Delhi Crime",
    overview: "International Emmy-winning police procedural following DCP Vartika Chaturvedi\u2019s relentless team racing to crack India\u2019s most harrowing criminal investigations.",
    backdrop_path: `${TMDB_W1280}/j6djmR4hi8ULL0xUPQN4ZVyzgVN.jpg`,
    poster_path: `${TMDB_W500}/xkpkTj6KGsjSaet0VQaq0aTn31D.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2019-03-22",
    first_air_date: "2019-03-22",
    vote_average: 8.5,
    vote_count: 2400,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Crime", "Drama"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 97,
    badge: "Emmy Winner",
    cast: ["Shefali Shah", "Rasika Dugal", "Rajesh Tailang", "Adil Hussain"],
    seasons: makeSeriesSeasons("Delhi Crime", 7, `${TMDB_W1280}/j6djmR4hi8ULL0xUPQN4ZVyzgVN.jpg`, "50m")
  },
  {
    id: 87407,
    tmdbId: 87407,
    imdbId: "tt6494622",
    title: "Made in Heaven",
    overview: "Tara Khanna and Karan Mehra run an upscale Delhi wedding agency where dazzling celebrations collide with modern class divides and hidden truths.",
    backdrop_path: `${TMDB_W1280}/1sBBZGtJj31IgYQoQ26hb3t1Do3.jpg`,
    poster_path: `${TMDB_W500}/leBOnbO2aLyfhMEdgO9tMlwcCY.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2019-03-08",
    first_air_date: "2019-03-08",
    vote_average: 8.4,
    vote_count: 1620,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Drama"],
    runtime: "2 Seasons",
    age_rating: "18+",
    match_score: 95,
    cast: ["Sobhita Dhulipala", "Arjun Mathur", "Kalki Koechlin", "Jim Sarbh"],
    seasons: makeSeriesSeasons("Made in Heaven", 9, `${TMDB_W1280}/1sBBZGtJj31IgYQoQ26hb3t1Do3.jpg`, "54m")
  },
  {
    id: 138211,
    tmdbId: 138211,
    imdbId: "tt15079718",
    title: "Rocket Boys",
    overview: "The extraordinary story of nuclear physicist Homi J. Bhabha and space visionary Vikram Sarabhai, architects of modern Indian science and rocketry.",
    backdrop_path: `${TMDB_W1280}/xhwbLfYfKimKYpzjzk5KOmGIWwX.jpg`,
    poster_path: `${TMDB_W500}/oCE0UGhIy7VdRV2mZOOCPRlLEoa.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2022-02-04",
    first_air_date: "2022-02-04",
    vote_average: 8.9,
    vote_count: 1480,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "History", "Drama"],
    runtime: "2 Seasons",
    age_rating: "13+",
    match_score: 97,
    cast: ["Jim Sarbh", "Ishwak Singh", "Regina Cassandra"],
    seasons: makeSeriesSeasons("Rocket Boys", 8, `${TMDB_W1280}/xhwbLfYfKimKYpzjzk5KOmGIWwX.jpg`, "46m")
  },
  {
    id: 8630,
    tmdbId: 8630,
    imdbId: "tt1708446",
    title: "Taarak Mehta Ka Ooltah Chashmah",
    overview: "The ever-cheerful residents of Gokuldham Society share daily laughter, festivals, and comical misadventures led by Jethalal Champaklal Gada.",
    backdrop_path: `${TMDB_W1280}/ztBJOWaolee4DipbGeSJnCixk4F.jpg`,
    poster_path: `${TMDB_W500}/3p9EtiZJKV5L8CBYjjL2b4T8cWP.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2008-07-28",
    first_air_date: "2008-07-28",
    vote_average: 8.4,
    vote_count: 3900,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Comedy", "Family"],
    runtime: "4000+ Episodes",
    age_rating: "TV-G",
    match_score: 97,
    badge: "Comedy Legend",
    cast: ["Dilip Joshi", "Disha Vakani", "Amit Bhatt", "Shailesh Lodha"],
    seasons: makeSeriesSeasons("Taarak Mehta Ka Ooltah Chashmah", 24, `${TMDB_W1280}/ztBJOWaolee4DipbGeSJnCixk4F.jpg`, "22m")
  },
  {
    id: 116479,
    tmdbId: 116479,
    imdbId: "tt11968386",
    title: "Anupamaa",
    overview: "After dedicating twenty-five years to her family, devoted homemaker Anupamaa charts an inspiring journey of self-respect and independence.",
    backdrop_path: `${TMDB_W1280}/wBu3BErMuZ51H701J8QjmoHdBHr.jpg`,
    poster_path: `${TMDB_W500}/i3ZcFxUiGr6HV5yv1i6n7uKHyj7.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2020-07-13",
    first_air_date: "2020-07-13",
    vote_average: 8.2,
    vote_count: 1400,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Drama", "Family"],
    runtime: "Daily Serial",
    age_rating: "TV-PG",
    match_score: 95,
    badge: "#1 Hindi Serial",
    cast: ["Rupali Ganguly", "Gaurav Khanna", "Sudhanshu Pandey"],
    seasons: makeSeriesSeasons("Anupamaa", 25, `${TMDB_W1280}/wBu3BErMuZ51H701J8QjmoHdBHr.jpg`, "24m")
  },
  {
    id: 15226,
    tmdbId: 15226,
    imdbId: "tt0401916",
    title: "C.I.D.",
    overview: "ACP Pradyuman, Senior Inspector Daya, and Abhijeet lead Mumbai\u2019s elite Crime Investigation Department solving forensic mysteries every week.",
    backdrop_path: `${TMDB_W1280}/1gZrOa2E9DOohEvSLLBJqus2zGu.jpg`,
    poster_path: `${TMDB_W500}/3UymnlLfLMKxG8OcFhSnAlnhQfZ.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "1998-01-21",
    first_air_date: "1998-01-21",
    vote_average: 8.5,
    vote_count: 2500,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Crime", "Mystery"],
    runtime: "1547 Episodes",
    age_rating: "TV-PG",
    match_score: 96,
    badge: "Cult Classic",
    cast: ["Shivaji Satam", "Aditya Srivastava", "Dayanand Shetty"],
    seasons: makeSeriesSeasons("C.I.D.", 20, `${TMDB_W1280}/1gZrOa2E9DOohEvSLLBJqus2zGu.jpg`, "44m")
  },
  {
    id: 4165,
    tmdbId: 4165,
    imdbId: "tt1518542",
    title: "Sarabhai vs Sarabhai",
    overview: "High-society Maya Sarabhai clashes daily with her middle-class daughter-in-law Monisha inside a brilliantly eccentric South Mumbai family.",
    backdrop_path: `${TMDB_W1280}/6dO01CoIfDxDxIuqFxOwVjR3aYu.jpg`,
    poster_path: `${TMDB_W500}/b4YbLCWGeaY0YTy2vawNccLmTE6.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2004-11-01",
    first_air_date: "2004-11-01",
    vote_average: 9.1,
    vote_count: 1950,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Comedy"],
    runtime: "2 Seasons",
    age_rating: "TV-PG",
    match_score: 98,
    cast: ["Satish Shah", "Ratna Pathak Shah", "Sumeet Raghavan", "Rupali Ganguly"],
    seasons: makeSeriesSeasons("Sarabhai vs Sarabhai", 20, `${TMDB_W1280}/6dO01CoIfDxDxIuqFxOwVjR3aYu.jpg`, "24m")
  },
  {
    id: 60550,
    tmdbId: 60550,
    imdbId: "tt3212600",
    title: "Mahabharat",
    overview: "Grand mythological epic narrating the dynasty of Hastinapur, Lord Krishna\u2019s wisdom, and the monumental Kurukshetra war of dharma.",
    backdrop_path: `${TMDB_W1280}/rTJs4h02VzsX8MiHIklyjMhjdsp.jpg`,
    poster_path: `${TMDB_W500}/l4Kwq6rcXejuCglNCm8LoMzpK85.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2013-09-16",
    first_air_date: "2013-09-16",
    vote_average: 9,
    vote_count: 2300,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "History", "Drama"],
    runtime: "267 Episodes",
    age_rating: "TV-PG",
    match_score: 98,
    badge: "Mythology Epic",
    cast: ["Saurabh Raj Jain", "Shaheer Sheikh", "Pooja Sharma", "Aham Sharma"],
    seasons: makeSeriesSeasons("Mahabharat", 25, `${TMDB_W1280}/rTJs4h02VzsX8MiHIklyjMhjdsp.jpg`, "24m")
  },
  {
    id: 242722,
    tmdbId: 242722,
    imdbId: "tt30493026",
    title: "Shrimad Ramayan",
    overview: "Visually majestic adaptation tracing Maryada Purushottam Lord Ram\u2019s life, exile, and victory of righteousness over Ravana.",
    backdrop_path: `${TMDB_W1280}/hjUAvBrkc3EymvGIxHoCBk185DN.jpg`,
    poster_path: `${TMDB_W500}/m07WTClRMy05nW76KE07rcPcVYJ.jpg`,
    media_type: "tv",
    category: "bollywood",
    release_date: "2024-01-01",
    first_air_date: "2024-01-01",
    vote_average: 8.6,
    vote_count: 720,
    original_language: "hi",
    genres: ["Bollywood", "Indian Drama", "Drama", "Family"],
    runtime: "200+ Episodes",
    age_rating: "TV-G",
    match_score: 95,
    cast: ["Sujay Reu", "Prachi Bansal", "Nikitin Dheer"],
    seasons: makeSeriesSeasons("Shrimad Ramayan", 20, `${TMDB_W1280}/hjUAvBrkc3EymvGIxHoCBk185DN.jpg`, "25m")
  },
  {
    id: 1163258,
    tmdbId: 1163258,
    imdbId: "tt23849204",
    title: "12th Fail",
    overview: "Based on true events, Chambal village boy Manoj Kumar Sharma restarts after failing his Class 12 exams to conquer India\u2019s toughest UPSC challenge.",
    backdrop_path: `${TMDB_W1280}/6RV2o8PBCEyw9ylOWViV1CtULIF.jpg`,
    poster_path: `${TMDB_W500}/eebUPRI4Z5e1Z7Hev4JZAwMIFkX.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2023-10-27",
    vote_average: 8.8,
    vote_count: 5400,
    original_language: "hi",
    genres: ["Bollywood", "Drama", "Biography"],
    runtime: "2h 27m",
    age_rating: "13+",
    match_score: 99,
    badge: "Inspiring #1",
    cast: ["Vikrant Massey", "Medha Shankr", "Anant Joshi"],
    director: "Vidhu Vinod Chopra"
  },
  {
    id: 1163194,
    tmdbId: 1163194,
    imdbId: "tt21626284",
    title: "Laapataa Ladies",
    overview: "Two veiled brides get accidentally swapped on a crowded rural train in 2001, sparking an unforgettable comedy-drama of liberation and heart.",
    backdrop_path: `${TMDB_W1280}/uUVXEEyMsyWxrcbmAppUCYg6egV.jpg`,
    poster_path: `${TMDB_W500}/yXt07MYeiyQRzS69PMHy0BPjCGP.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2024-03-01",
    vote_average: 8.5,
    vote_count: 3200,
    original_language: "hi",
    genres: ["Bollywood", "Comedy", "Drama"],
    runtime: "2h 02m",
    age_rating: "13+",
    match_score: 98,
    badge: "Oscar Entry",
    cast: ["Nitanshi Goel", "Pratibha Ranta", "Sparsh Shrivastava", "Ravi Kishan"],
    director: "Kiran Rao"
  },
  {
    id: 350312,
    tmdbId: 350312,
    imdbId: "tt4849438",
    title: "B\u0101hubali 2: The Conclusion",
    overview: "Shivudu discovers his royal heritage as Mahendra Baahubali and uncovers why loyal commander Kattappa betrayed his legendary father Amarendra.",
    backdrop_path: `${TMDB_W1280}/whNjsTOUVg2lZLCKgGhnACnmV8E.jpg`,
    poster_path: `${TMDB_W500}/21sC2assImQIYCEDA84Qh9d1RsK.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2017-04-28",
    vote_average: 8.6,
    vote_count: 8900,
    original_language: "te",
    genres: ["Bollywood", "South Indian", "Action", "Drama"],
    runtime: "2h 47m",
    age_rating: "16+",
    match_score: 99,
    badge: "Pan-India Epic",
    cast: ["Prabhas", "Rana Daggubati", "Anushka Shetty", "Ramya Krishnan"],
    director: "S. S. Rajamouli"
  },
  {
    id: 858485,
    tmdbId: 858485,
    imdbId: "tt15327088",
    title: "Kantara",
    overview: "When greed clashes with sacred forest traditions and folklore spirits in coastal Karnataka, rebellious tribal youth Shiva must fulfill an ancient pact.",
    backdrop_path: `${TMDB_W1280}/kXElm7wt2kAXEVwJqW4cFhP43nW.jpg`,
    poster_path: `${TMDB_W500}/jIsKmkxMzdCZ0Ux1GVSnu8m6Na6.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2022-09-30",
    vote_average: 8.5,
    vote_count: 4200,
    original_language: "kn",
    genres: ["Bollywood", "South Indian", "Action", "Thriller", "Drama"],
    runtime: "2h 28m",
    age_rating: "16+",
    match_score: 98,
    badge: "National Award",
    cast: ["Rishab Shetty", "Sapthami Gowda", "Kishore Kumar G."],
    director: "Rishab Shetty"
  },
  {
    id: 743563,
    tmdbId: 743563,
    imdbId: "tt9179430",
    title: "Vikram",
    overview: "A special investigator probing masked vigilante killings uncovers an explosive syndicate war pitting retired black-ops legend Vikram against ruthless cartel kingpin Sandhanam.",
    backdrop_path: `${TMDB_W1280}/dkIX4dSMuVqjfrPGunBJUR7K3LQ.jpg`,
    poster_path: `${TMDB_W500}/774UV1aCURb4s4JfEFg3IEMu5Zj.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2022-06-03",
    vote_average: 8.4,
    vote_count: 4900,
    original_language: "ta",
    genres: ["Bollywood", "South Indian", "Action", "Thriller", "Crime"],
    runtime: "2h 55m",
    age_rating: "16+",
    match_score: 98,
    cast: ["Kamal Haasan", "Vijay Sethupathi", "Fahadh Faasil", "Suriya"],
    director: "Lokesh Kanagaraj"
  },
  {
    id: 123463,
    tmdbId: 123463,
    imdbId: "tt2469980",
    title: "Carry On Jatta",
    overview: "Jass tries to marry Mahie who wants an orphan groom, sparking a legendary comedy of mistaken identities that defined modern Punjabi cinema.",
    backdrop_path: `${TMDB_W1280}/aGMnsSAps1tSmbWrUbmVEijaJWe.jpg`,
    poster_path: `${TMDB_W500}/3KJ8UiNloo0Un2osnQOuyXfqNO2.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "2012-07-27",
    vote_average: 8.3,
    vote_count: 1650,
    original_language: "pa",
    genres: ["Bollywood", "Punjabi", "Comedy"],
    runtime: "2h 12m",
    age_rating: "13+",
    match_score: 96,
    badge: "Punjabi Cult Hit",
    cast: ["Gippy Grewal", "Mahie Gill", "Binnu Dhillon", "Jaswinder Bhalla"]
  },
  {
    id: 12259,
    tmdbId: 12259,
    imdbId: "tt0073707",
    title: "Sholay",
    overview: "Two charismatic outlaws, Jai and Veeru, are hired by retired police officer Thakur to capture merciless bandit Gabbar Singh in Ramgarh.",
    backdrop_path: `${TMDB_W1280}/mUAvhPWY4r7O32txXa7VvzKMrhJ.jpg`,
    poster_path: `${TMDB_W500}/ya9bwgqA4eNl5bQ9QqS0jcmRoBS.jpg`,
    media_type: "movie",
    category: "bollywood",
    release_date: "1975-08-15",
    vote_average: 8.6,
    vote_count: 4600,
    original_language: "hi",
    genres: ["Bollywood", "Action", "Drama"],
    runtime: "3h 24m",
    age_rating: "16+",
    match_score: 98,
    badge: "All-Time Classic",
    cast: ["Amitabh Bachchan", "Dharmendra", "Amjad Khan", "Hema Malini"],
    director: "Ramesh Sippy"
  }
];
var CRICKET_AND_SOUTH_ASIAN_SPORTS = [
  {
    id: 388333,
    tmdbId: 388333,
    imdbId: "tt4169250",
    title: "M.S. Dhoni: The Untold Story",
    overview: "From ticket collector in Kharagpur to lifting the 2011 Cricket World Cup, the inspiring journey of India\u2019s Captain Cool, Mahendra Singh Dhoni.",
    backdrop_path: `${TMDB_W1280}/oQCrHuAqqQCJ5H2gvAbsXd0T4Sw.jpg`,
    poster_path: `${TMDB_W500}/lUpMckVHaB55YJ3SMK0arwxKmCt.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2016-09-30",
    vote_average: 8.4,
    vote_count: 3400,
    original_language: "hi",
    genres: ["Sports", "Cricket", "Biography", "Bollywood"],
    runtime: "3h 10m",
    age_rating: "TV-PG",
    match_score: 98,
    badge: "Cricket Biopic",
    cast: ["Sushant Singh Rajput", "Kiara Advani", "Disha Patani", "Anupam Kher"],
    director: "Neeraj Pandey"
  },
  {
    id: 601337,
    tmdbId: 601337,
    imdbId: "tt7518786",
    title: "83",
    overview: "On 25 June 1983, Kapil Dev\u2019s underdog Indian cricket squad stunned the mighty West Indies at Lord\u2019s to win India\u2019s historic first Cricket World Cup.",
    backdrop_path: `${TMDB_W1280}/h2mMP0V8HSbVKYgCWZlhGRtL3aP.jpg`,
    poster_path: `${TMDB_W500}/gTOMTFUbMxSApPRTuECMrl5RyQ2.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2021-12-24",
    vote_average: 8.1,
    vote_count: 2600,
    original_language: "hi",
    genres: ["Sports", "Cricket", "History", "Bollywood"],
    runtime: "2h 43m",
    age_rating: "13+",
    match_score: 97,
    badge: "World Cup Classic",
    cast: ["Ranveer Singh", "Deepika Padukone", "Pankaj Tripathi", "Tahir Raj Bhasin"],
    director: "Kabir Khan"
  },
  {
    id: 401552,
    tmdbId: 401552,
    imdbId: "tt4640206",
    title: "Sachin: A Billion Dreams",
    overview: "Little Master Sachin Tendulkar recounts his extraordinary 24-year international cricket journey carrying the hopes of a billion fans.",
    backdrop_path: `${TMDB_W1280}/puAmHhymh1Iq8x9LqfxvrAQSSOD.jpg`,
    poster_path: `${TMDB_W500}/ysOy2g2NcDRszOM8YF14aru82fy.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2017-05-26",
    vote_average: 8.5,
    vote_count: 1900,
    original_language: "hi",
    genres: ["Sports", "Cricket", "Documentary", "Bollywood"],
    runtime: "2h 18m",
    age_rating: "TV-G",
    match_score: 97,
    cast: ["Sachin Tendulkar", "Virat Kohli", "MS Dhoni"]
  },
  {
    id: 14163,
    tmdbId: 14163,
    imdbId: "tt0871510",
    title: "Chak De! India",
    overview: "Disgraced former hockey captain Kabir Khan coaches India\u2019s fractured women\u2019s national field hockey squad into World Championship glory.",
    backdrop_path: `${TMDB_W1280}/dRl7PCVhBgosXuivxRg4fCz5G7D.jpg`,
    poster_path: `${TMDB_W500}/mmFMgEsTRCAGAtwffGpuo3mJsxN.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2007-08-10",
    vote_average: 8.4,
    vote_count: 3100,
    original_language: "hi",
    genres: ["Sports", "Hockey", "Drama", "Bollywood"],
    runtime: "2h 33m",
    age_rating: "TV-PG",
    match_score: 98,
    badge: "Iconic Sports Film",
    cast: ["Shah Rukh Khan", "Vidya Malvade", "Sagarika Ghatge"]
  },
  {
    id: 206324,
    tmdbId: 206324,
    imdbId: "tt2356180",
    title: "Bhaag Milkha Bhaag",
    overview: "The gripping true story of The Flying Sikh, Milkha Singh, who overcame Partition tragedy to become one of the greatest track champions in history.",
    backdrop_path: `${TMDB_W1280}/eryhpwnyvEWnsDapQ9jwbam8itA.jpg`,
    poster_path: `${TMDB_W500}/bXywc0CEzS1fIshPWWi4V8A58U3.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2013-07-12",
    vote_average: 8.3,
    vote_count: 2700,
    original_language: "hi",
    genres: ["Sports", "Biography", "Drama", "Bollywood"],
    runtime: "3h 06m",
    age_rating: "13+",
    match_score: 97,
    cast: ["Farhan Akhtar", "Sonam Kapoor", "Pavan Malhotra"]
  },
  {
    id: 19666,
    tmdbId: 19666,
    imdbId: "tt0169102",
    title: "Lagaan: Once Upon a Time in India",
    overview: "In drought-stricken 1893 Champaner, villagers led by Bhuvan gamble their entire harvest by challenging British officers to a historic game of cricket.",
    backdrop_path: `${TMDB_W1280}/76VwduxQMkVXOUktps85dE0lLeP.jpg`,
    poster_path: `${TMDB_W500}/yNX9lFRAFeNLNRIXdqZK9gYrYKa.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2001-06-15",
    vote_average: 8.3,
    vote_count: 4100,
    original_language: "hi",
    genres: ["Sports", "Cricket", "Drama", "Bollywood"],
    runtime: "3h 44m",
    age_rating: "TV-PG",
    match_score: 98,
    badge: "Oscar Nominated",
    cast: ["Aamir Khan", "Gracy Singh", "Rachel Shelley", "Paul Blackthorne"]
  },
  {
    id: 21567,
    tmdbId: 21567,
    imdbId: "tt0453729",
    title: "Iqbal",
    overview: "A deaf-and-mute village boy obsessed with fast bowling teams up with a retired alcoholic coach to fulfill his dream of wearing India\u2019s cricket jersey.",
    backdrop_path: `${TMDB_W1280}/zKZnrVibEVUApzkcdyAZKM2jnwW.jpg`,
    poster_path: `${TMDB_W500}/oPdtscy3BYDsM83wddWkmQxcTEg.jpg`,
    media_type: "movie",
    category: "sports",
    release_date: "2005-08-26",
    vote_average: 8.2,
    vote_count: 1400,
    original_language: "hi",
    genres: ["Sports", "Cricket", "Drama", "Bollywood"],
    runtime: "2h 12m",
    age_rating: "TV-PG",
    match_score: 96,
    cast: ["Shreyas Talpade", "Naseeruddin Shah", "Shweta Basu Prasad"]
  },
  {
    id: 95837,
    tmdbId: 95837,
    imdbId: "tt11508090",
    title: "The Test: A New Era for Australia\u2019s Team",
    overview: "Inside the dressing rooms of fiercely competitive Test cricket battles, including unforgettable series clashes against India and England.",
    backdrop_path: `${TMDB_W1280}/6EknnQI7qwPo6qF0fcj74OIHcLO.jpg`,
    poster_path: `${TMDB_W500}/7dxzUrCNttaTKzlfbIzZGYoc4YP.jpg`,
    media_type: "tv",
    category: "sports",
    release_date: "2020-03-12",
    first_air_date: "2020-03-12",
    vote_average: 8.8,
    vote_count: 1120,
    original_language: "en",
    genres: ["Sports", "Cricket", "Documentary"],
    runtime: "3 Seasons",
    age_rating: "13+",
    match_score: 97,
    seasons: makeSeriesSeasons("The Test", 8, `${TMDB_W1280}/6EknnQI7qwPo6qF0fcj74OIHcLO.jpg`, "48m")
  },
  {
    id: 87070,
    tmdbId: 87070,
    imdbId: "tt9667892",
    title: "Cricket Fever: Mumbai Indians",
    overview: "Behind-the-scenes access to IPL powerhouse Mumbai Indians\u2014capturing high-stakes auctions, dressing-room speeches, and T20 thriller finishes.",
    backdrop_path: `${TMDB_W1280}/uh2m51pKHSe2GjwdLuZnRLnlR2B.jpg`,
    poster_path: `${TMDB_W500}/eXBGAAG40JKJWDQDtrqugaN4Fgr.jpg`,
    media_type: "tv",
    category: "sports",
    release_date: "2019-03-01",
    first_air_date: "2019-03-01",
    vote_average: 7.9,
    vote_count: 850,
    original_language: "en",
    genres: ["Sports", "Cricket", "Documentary"],
    runtime: "8 Episodes",
    age_rating: "TV-PG",
    match_score: 95,
    badge: "IPL Inside Look",
    cast: ["Rohit Sharma", "Jasprit Bumrah", "Hardik Pandya"],
    seasons: makeSeriesSeasons("Cricket Fever: Mumbai Indians", 8, `${TMDB_W1280}/uh2m51pKHSe2GjwdLuZnRLnlR2B.jpg`, "40m")
  },
  {
    id: 87752,
    tmdbId: 87752,
    imdbId: "tt9744542",
    title: "Roar of the Lion",
    overview: "MS Dhoni leads Chennai Super Kings\u2019 emotional 2018 IPL comeback triumph against all odds in front of a roaring yellow army.",
    backdrop_path: `${TMDB_W1280}/3DHGrbuIduiyAwt6eWOQTFSZEyb.jpg`,
    poster_path: `${TMDB_W500}/tbdEBQCafN7kK41ALwpErRvO9pt.jpg`,
    media_type: "tv",
    category: "sports",
    release_date: "2019-03-20",
    first_air_date: "2019-03-20",
    vote_average: 8.3,
    vote_count: 910,
    original_language: "hi",
    genres: ["Sports", "Cricket", "Documentary", "Bollywood"],
    runtime: "5 Episodes",
    age_rating: "TV-PG",
    match_score: 96,
    cast: ["MS Dhoni", "Suresh Raina", "Ravindra Jadeja"],
    seasons: makeSeriesSeasons("Roar of the Lion", 5, `${TMDB_W1280}/3DHGrbuIduiyAwt6eWOQTFSZEyb.jpg`, "30m")
  }
];
var SOUTH_ASIA_CATALOG = [
  ...PAKISTANI_DRAMAS_AND_MOVIES.map((item) => ({
    ...item,
    recommendationMarkets: Array.from(/* @__PURE__ */ new Set([...item.recommendationMarkets || [], "PK"]))
  })),
  ...INDIAN_DRAMAS_AND_CINEMA,
  ...CRICKET_AND_SOUTH_ASIAN_SPORTS
];

// src/data/kdramaCatalog.ts
var TMDB_W12802 = "https://image.tmdb.org/t/p/w1280";
var TMDB_W5002 = "https://image.tmdb.org/t/p/w500";
function makeKdramaSeasons(seriesTitle, count, backdropUrl, runtime = "62m") {
  return [
    {
      season_number: 1,
      name: `Season 1 (${count} Episodes)`,
      episodes: Array.from({ length: count }, (_, idx) => ({
        episode_number: idx + 1,
        title: `Episode ${idx + 1}`,
        duration: runtime,
        overview: `${seriesTitle} \xB7 Episode ${idx + 1}: Full HD & 4K K-Drama streaming with multi-language subtitles and dubbed audio options.`,
        thumbnail: backdropUrl
      }))
    }
  ];
}
var KDRAMA_CATALOG = [
  {
    id: 93405,
    tmdbId: 93405,
    imdbId: "tt10919420",
    title: "Squid Game",
    overview: "Hundreds of cash-strapped players accept a strange invitation to compete in children\u2019s games for a tempting prize \u2014 with deadly high stakes.",
    backdrop_path: `${TMDB_W12802}/2meX1nMdScFOoV4370rqHWKmXhY.jpg`,
    poster_path: `${TMDB_W5002}/1QdXdRYfktUSONkl1oD5gc6Be0s.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2021-09-17",
    first_air_date: "2021-09-17",
    vote_average: 8.1,
    vote_count: 14500,
    popularity: 980,
    original_language: "ko",
    genres: ["K-Drama", "Thriller", "Action & Adventure", "Mystery"],
    runtime: "16 Episodes",
    age_rating: "18+",
    match_score: 99,
    badge: "4K Ultra HD",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Lee Jung-jae", "Park Hae-soo", "Wi Ha-jun", "Jung Ho-yeon"],
    director: "Hwang Dong-hyuk",
    audio_formats: ["4K Ultra HD", "Korean Original", "English & Hindi Dubs"],
    seasons: makeKdramaSeasons("Squid Game", 9, `${TMDB_W12802}/2meX1nMdScFOoV4370rqHWKmXhY.jpg`, "58m")
  },
  {
    id: 215720,
    tmdbId: 215720,
    imdbId: "tt27668559",
    title: "Queen of Tears",
    overview: "The queen of department stores and her small-town supermarket-prince husband weather a marital crisis until love miraculously begins to bloom again.",
    backdrop_path: "https://images.metahub.space/background/medium/tt27668559/img",
    poster_path: `${TMDB_W5002}/7ZXLZ3KYL3IVvsSHBZaHjcNQzNU.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2024-03-09",
    first_air_date: "2024-03-09",
    vote_average: 8.7,
    vote_count: 2400,
    popularity: 640,
    original_language: "ko",
    genres: ["K-Drama", "Romance", "Comedy", "Drama"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Top Rated K-Drama",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Kim Soo-hyun", "Kim Ji-won", "Park Sung-hoon", "Kwak Dong-yeon"],
    director: "Jang Young-woo",
    audio_formats: ["4K Ultra HD", "Korean Original", "English Subtitles"],
    seasons: makeKdramaSeasons("Queen of Tears", 16, "https://images.metahub.space/background/medium/tt27668559/img", "78m")
  },
  {
    id: 99966,
    tmdbId: 99966,
    imdbId: "tt14169960",
    title: "All of Us Are Dead",
    overview: "A high school becomes ground zero for a zombie virus outbreak. Trapped students must fight their way out \u2014 or turn into one of the rabid infected.",
    backdrop_path: `${TMDB_W12802}/jZAtLKNZbQZZLm9OLcY9rdZZV5F.jpg`,
    poster_path: `${TMDB_W5002}/738vdQ3diENL2NJ7XvST6kMd6D7.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-01-28",
    first_air_date: "2022-01-28",
    vote_average: 8.3,
    vote_count: 4200,
    popularity: 610,
    original_language: "ko",
    genres: ["K-Drama", "Action & Adventure", "Horror", "Sci-Fi & Fantasy"],
    runtime: "12 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "4K Dolby Audio",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Park Ji-hu", "Yoon Chan-young", "Cho Yi-hyun", "Lomon"],
    director: "Lee Jae-kyoo",
    audio_formats: ["4K Ultra HD", "Korean Original", "Multi-Dub"],
    seasons: makeKdramaSeasons("All of Us Are Dead", 12, `${TMDB_W12802}/jZAtLKNZbQZZLm9OLcY9rdZZV5F.jpg`, "64m")
  },
  {
    id: 94796,
    tmdbId: 94796,
    imdbId: "tt10850932",
    title: "Crash Landing on You",
    overview: "A paragliding mishap drops a South Korean heiress into North Korea \u2014 and into the life of an army officer who decides he will help her hide.",
    backdrop_path: `${TMDB_W12802}/3yEHM2HT2vrUtO93YzTJNgEfiZG.jpg`,
    poster_path: `${TMDB_W5002}/fgBNLPr6mC8pxuR79ENAJY4nBmj.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2019-12-14",
    first_air_date: "2019-12-14",
    vote_average: 8.7,
    vote_count: 3900,
    popularity: 590,
    original_language: "ko",
    genres: ["K-Drama", "Romance", "Comedy", "Drama"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Fan Favorite",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Hyun Bin", "Son Ye-jin", "Seo Ji-hye", "Kim Jung-hyun"],
    director: "Lee Jung-hyo",
    audio_formats: ["Full HD", "Korean Original", "Hindi & English Dubs"],
    seasons: makeKdramaSeasons("Crash Landing on You", 16, `${TMDB_W12802}/3yEHM2HT2vrUtO93YzTJNgEfiZG.jpg`, "82m")
  },
  {
    id: 117376,
    tmdbId: 117376,
    imdbId: "tt13433812",
    title: "Vincenzo",
    overview: "During a visit to his motherland, a Korean-Italian mafia lawyer gives an unrivaled conglomerate a taste of its own medicine with a side of justice.",
    backdrop_path: `${TMDB_W12802}/sf7NCqyVUNoyjYuwW5oJke1T1lH.jpg`,
    poster_path: `${TMDB_W5002}/qbkSS1cTjT4DzIwD44bdhTuYgdT.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2021-02-20",
    first_air_date: "2021-02-20",
    vote_average: 8.6,
    vote_count: 3100,
    popularity: 560,
    original_language: "ko",
    genres: ["K-Drama", "Crime", "Action & Adventure", "Comedy"],
    runtime: "20 Episodes",
    age_rating: "16+",
    match_score: 98,
    badge: "Top Hit",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Song Joong-ki", "Jeon Yeo-been", "Ok Taec-yeon"],
    director: "Kim Hee-won",
    audio_formats: ["4K Ultra HD", "Korean Original", "Hindi & English Subtitles"],
    seasons: makeKdramaSeasons("Vincenzo", 20, `${TMDB_W12802}/sf7NCqyVUNoyjYuwW5oJke1T1lH.jpg`, "80m")
  },
  {
    id: 136283,
    tmdbId: 136283,
    imdbId: "tt21344706",
    title: "The Glory",
    overview: "Years after surviving horrific abuse in high school, a woman puts an elaborate revenge scheme in motion to make the perpetrators pay for their crimes.",
    backdrop_path: `${TMDB_W12802}/AjwoDj77HLlqcpwEGqsnvMXm5my.jpg`,
    poster_path: `${TMDB_W5002}/uUM4LVlPgIrww07OoEKrGWlS1Ej.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-12-30",
    first_air_date: "2022-12-30",
    vote_average: 8.5,
    vote_count: 2600,
    popularity: 530,
    original_language: "ko",
    genres: ["K-Drama", "Drama", "Thriller", "Mystery"],
    runtime: "16 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "Critics Choice",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Song Hye-kyo", "Lee Do-hyun", "Lim Ji-yeon"],
    director: "Ahn Gil-ho",
    audio_formats: ["4K Ultra HD", "Korean Original", "English Dub"],
    seasons: makeKdramaSeasons("The Glory", 16, `${TMDB_W12802}/AjwoDj77HLlqcpwEGqsnvMXm5my.jpg`, "54m")
  },
  {
    id: 67915,
    tmdbId: 67915,
    imdbId: "tt5994364",
    title: "Goblin (Guardian: The Lonely and Great God)",
    overview: "In his quest for a bride to break his immortal curse, a 939-year-old guardian of souls meets a grim reaper and a sprightly student with a tragic past.",
    backdrop_path: `${TMDB_W12802}/smSbK5cd8T9XHcxEUcems23BDEF.jpg`,
    poster_path: `${TMDB_W5002}/sPkxHNw5BFvuCFGWw825TS7n6X3.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2016-12-02",
    first_air_date: "2016-12-02",
    vote_average: 8.7,
    vote_count: 3400,
    popularity: 510,
    original_language: "ko",
    genres: ["K-Drama", "Sci-Fi & Fantasy", "Romance", "Drama"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "All-Time Classic",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix", "Amazon Prime"],
    cast: ["Gong Yoo", "Kim Go-eun", "Lee Dong-wook", "Yoo In-na"],
    director: "Lee Eung-bok",
    audio_formats: ["Full HD", "Korean Original"],
    seasons: makeKdramaSeasons("Goblin", 16, `${TMDB_W12802}/smSbK5cd8T9XHcxEUcems23BDEF.jpg`, "75m")
  },
  {
    id: 96162,
    tmdbId: 96162,
    imdbId: "tt11239552",
    title: "Itaewon Class",
    overview: "In a colorful Seoul neighborhood, an ex-con and his friends fight a mighty foe to make their ambitious dreams for their street bar a reality.",
    backdrop_path: `${TMDB_W12802}/rtYQCa2NzX8RspbOmwfAla6BemO.jpg`,
    poster_path: `${TMDB_W5002}/qg7q0piY0fTt2enlIRHwKKRwNjS.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2020-01-31",
    first_air_date: "2020-01-31",
    vote_average: 8.4,
    vote_count: 2500,
    popularity: 470,
    original_language: "ko",
    genres: ["K-Drama", "Drama"],
    runtime: "16 Episodes",
    age_rating: "16+",
    match_score: 97,
    badge: "Fan Favorite",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Park Seo-joon", "Kim Da-mi", "Yoo Jae-myung", "Kwon Nara"],
    director: "Kim Sung-yoon",
    audio_formats: ["Full HD", "Korean Original"],
    seasons: makeKdramaSeasons("Itaewon Class", 16, `${TMDB_W12802}/rtYQCa2NzX8RspbOmwfAla6BemO.jpg`, "68m")
  },
  {
    id: 70593,
    tmdbId: 70593,
    imdbId: "tt6611916",
    title: "Kingdom",
    overview: "While strange rumors about their ill king grip a kingdom, the crown prince becomes their only hope against a mysterious plague overtaking the land.",
    backdrop_path: `${TMDB_W12802}/jRhJlV4inm8wAAqTeHUX5HpjZcc.jpg`,
    poster_path: `${TMDB_W5002}/AsICtiVtz4icMQQRwDvOzfaTzjK.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2019-01-25",
    first_air_date: "2019-01-25",
    vote_average: 8.4,
    vote_count: 2200,
    popularity: 460,
    original_language: "ko",
    genres: ["K-Drama", "Action & Adventure", "Horror", "History"],
    runtime: "12 Episodes",
    age_rating: "18+",
    match_score: 97,
    badge: "4K Dolby Vision",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Ju Ji-hoon", "Bae Doona", "Ryu Seung-ryong"],
    director: "Kim Seong-hun",
    audio_formats: ["4K Ultra HD", "Korean Original", "English Dub"],
    seasons: makeKdramaSeasons("Kingdom", 6, `${TMDB_W12802}/jRhJlV4inm8wAAqTeHUX5HpjZcc.jpg`, "52m")
  },
  {
    id: 218237,
    tmdbId: 218237,
    imdbId: "tt29569035",
    title: "My Demon",
    overview: "A pitiless demon becomes powerless after getting entangled with an icy heiress, who may hold the key to his lost abilities \u2014 and his heart.",
    backdrop_path: `${TMDB_W12802}/nvG38PkOotu8fxRbW2tet4Lsz1J.jpg`,
    poster_path: `${TMDB_W5002}/37fq2b2DTMFrx45la5LPrOVZkdd.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2023-11-24",
    first_air_date: "2023-11-24",
    vote_average: 8.5,
    vote_count: 1950,
    popularity: 540,
    original_language: "ko",
    genres: ["K-Drama", "Romance", "Sci-Fi & Fantasy", "Comedy"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 98,
    badge: "Trending K-Drama",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Song Kang", "Kim Yoo-jung", "Lee Sang-yi"],
    director: "Kim Jang-han",
    audio_formats: ["4K Ultra HD", "Korean Original", "Hindi & English Dubs"],
    seasons: makeKdramaSeasons("My Demon", 16, `${TMDB_W12802}/nvG38PkOotu8fxRbW2tet4Lsz1J.jpg`, "68m")
  },
  {
    id: 195670,
    tmdbId: 195670,
    imdbId: "tt21614424",
    title: "Weak Hero Class 1",
    overview: "A seemingly frail top student relies on his sharp intellect, tools, and psychology to fight back against relentless school bullies.",
    backdrop_path: `${TMDB_W12802}/h0CQ36rm9cSLznve5ocCDtYlnwN.jpg`,
    poster_path: `${TMDB_W5002}/hxvTdKAwv27PUfpXOQp6AwWr6V.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-11-18",
    first_air_date: "2022-11-18",
    vote_average: 8.7,
    vote_count: 1450,
    popularity: 520,
    original_language: "ko",
    genres: ["K-Drama", "Action & Adventure", "Drama", "Crime"],
    runtime: "8 Episodes",
    age_rating: "18+",
    match_score: 99,
    badge: "Must Watch",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Park Ji-hoon", "Choi Hyun-wook", "Hong Kyung"],
    director: "You Su-min",
    audio_formats: ["Full HD", "Korean Original"],
    seasons: makeKdramaSeasons("Weak Hero Class 1", 8, `${TMDB_W12802}/h0CQ36rm9cSLznve5ocCDtYlnwN.jpg`, "44m")
  },
  {
    id: 135157,
    tmdbId: 135157,
    imdbId: "tt20859920",
    title: "Alchemy of Souls",
    overview: "A powerful sorceress in a blind woman\u2019s body encounters a man from a prestigious family, who wants her help to change his destiny.",
    backdrop_path: `${TMDB_W12802}/nBZyWSGAUEzCH7Mna0zUNTpBQlQ.jpg`,
    poster_path: `${TMDB_W5002}/gvOZN1NlAoL8iz9ghpES1zWA3w3.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-06-18",
    first_air_date: "2022-06-18",
    vote_average: 8.8,
    vote_count: 1900,
    popularity: 550,
    original_language: "ko",
    genres: ["K-Drama", "Sci-Fi & Fantasy", "Action & Adventure", "Romance"],
    runtime: "30 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Top Fantasy",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Lee Jae-wook", "Jung So-min", "Go Youn-jung", "Hwang Min-hyun"],
    director: "Park Joon-hwa",
    audio_formats: ["4K Ultra HD", "Korean Original", "Hindi Subtitles"],
    seasons: makeKdramaSeasons("Alchemy of Souls", 20, `${TMDB_W12802}/nBZyWSGAUEzCH7Mna0zUNTpBQlQ.jpg`, "78m")
  },
  {
    id: 110316,
    tmdbId: 110316,
    imdbId: "tt10795658",
    title: "Alice in Borderland",
    overview: "An aimless gamer and his two friends find themselves in a parallel Tokyo, where they\u2019re forced to compete in a series of sadistic games to survive.",
    backdrop_path: `${TMDB_W12802}/QZaPkNUvhdcKONuO2fXuqtcQRo.jpg`,
    poster_path: `${TMDB_W5002}/2iUyLK0QyTI6VlXOp3SZbBeR7UW.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2020-12-10",
    first_air_date: "2020-12-10",
    vote_average: 8.2,
    vote_count: 2800,
    popularity: 500,
    original_language: "ja",
    genres: ["K-Drama", "Thriller", "Sci-Fi & Fantasy", "Mystery"],
    runtime: "16 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "4K Ultra HD",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Kento Yamazaki", "Tao Tsuchiya", "Nijiro Murakami"],
    director: "Shinsuke Sato",
    audio_formats: ["4K Ultra HD", "Hindi & English Dubs"],
    seasons: makeKdramaSeasons("Alice in Borderland", 8, `${TMDB_W12802}/QZaPkNUvhdcKONuO2fXuqtcQRo.jpg`, "50m")
  },
  {
    id: 96648,
    tmdbId: 96648,
    imdbId: "tt11612120",
    title: "Sweet Home",
    overview: "As humans turn into savage monsters and wreak terror, one troubled teenager and his apartment neighbors fight to survive \u2014 and to hold on to their humanity.",
    backdrop_path: `${TMDB_W12802}/mceCXNTny6a5F3rQgShLoyARw4l.jpg`,
    poster_path: `${TMDB_W5002}/owGb1SExjoEZWOvPx6hAVAi2B7D.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2020-12-18",
    first_air_date: "2020-12-18",
    vote_average: 8.2,
    vote_count: 2300,
    popularity: 490,
    original_language: "ko",
    genres: ["K-Drama", "Horror", "Sci-Fi & Fantasy", "Drama"],
    runtime: "26 Episodes",
    age_rating: "18+",
    match_score: 97,
    badge: "4K HDR",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Song Kang", "Lee Jin-uk", "Lee Si-young", "Go Min-si"],
    director: "Lee Eung-bok",
    audio_formats: ["4K Ultra HD", "Korean Original", "English Dub"],
    seasons: makeKdramaSeasons("Sweet Home", 10, `${TMDB_W12802}/mceCXNTny6a5F3rQgShLoyARw4l.jpg`, "55m")
  },
  {
    id: 154825,
    tmdbId: 154825,
    imdbId: "tt14819828",
    title: "Business Proposal",
    overview: "In disguise as her friend, Ha-ri shows up on a blind date to scare him away. But plans go awry when he turns out to be her CEO \u2014 and makes a proposal.",
    backdrop_path: `${TMDB_W12802}/9XvDKzoFqDLepuC3K3FFXCuD8jc.jpg`,
    poster_path: `${TMDB_W5002}/iLh7L8ZuvgdxFaM9sImyv2iKYLe.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-02-28",
    first_air_date: "2022-02-28",
    vote_average: 8.5,
    vote_count: 2100,
    popularity: 485,
    original_language: "ko",
    genres: ["K-Drama", "Romance", "Comedy"],
    runtime: "12 Episodes",
    age_rating: "13+",
    match_score: 98,
    badge: "Rom-Com Hit",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Ahn Hyo-seop", "Kim Se-jeong", "Kim Min-kyu", "Seol In-ah"],
    director: "Park Seon-ho",
    audio_formats: ["Full HD", "Korean Original", "Hindi & English Dubs"],
    seasons: makeKdramaSeasons("Business Proposal", 12, `${TMDB_W12802}/9XvDKzoFqDLepuC3K3FFXCuD8jc.jpg`, "60m")
  },
  {
    id: 197067,
    tmdbId: 197067,
    imdbId: "tt20869502",
    title: "Extraordinary Attorney Woo",
    overview: "Brilliant attorney Woo Young-woo tackles challenges in the courtroom and beyond as a newbie at a top law firm and a woman on the autism spectrum.",
    backdrop_path: `${TMDB_W12802}/tmgtlnBnoFvk52xZBO7Z0pTmN9b.jpg`,
    poster_path: `${TMDB_W5002}/zuNOQVI4rEaqwknrfQUVKtlKE2C.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2022-06-29",
    first_air_date: "2022-06-29",
    vote_average: 8.7,
    vote_count: 2250,
    popularity: 475,
    original_language: "ko",
    genres: ["K-Drama", "Drama", "Comedy"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 99,
    badge: "Award Winner",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Park Eun-bin", "Kang Tae-oh", "Kang Ki-young"],
    director: "Yoo In-sik",
    audio_formats: ["Full HD", "Korean Original", "English Subtitles"],
    seasons: makeKdramaSeasons("Extraordinary Attorney Woo", 16, `${TMDB_W12802}/tmgtlnBnoFvk52xZBO7Z0pTmN9b.jpg`, "68m")
  },
  {
    id: 132752,
    tmdbId: 132752,
    imdbId: "tt24640580",
    title: "Moving",
    overview: "Children who live in hiding with superpowers, along with their parents who harbor painful secrets of the past, face enormous dangers together.",
    backdrop_path: `${TMDB_W12802}/leOTbaxPLkybrnj7kfEDlitYsDo.jpg`,
    poster_path: `${TMDB_W5002}/f4Ih65EVp6SQc8E89bQ7NbyGeei.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2023-08-09",
    first_air_date: "2023-08-09",
    vote_average: 8.7,
    vote_count: 1650,
    popularity: 505,
    original_language: "ko",
    genres: ["K-Drama", "Action & Adventure", "Sci-Fi & Fantasy", "Drama"],
    runtime: "20 Episodes",
    age_rating: "16+",
    match_score: 99,
    badge: "Disney+ Hit",
    ott_platform: "Disney+",
    ott_platforms: ["Disney+", "JioHotstar", "Hulu"],
    cast: ["Ryu Seung-ryong", "Han Hyo-joo", "Zo In-sung", "Go Youn-jung"],
    director: "Park In-je",
    audio_formats: ["4K Ultra HD", "Korean Original", "English & Hindi Dubs"],
    seasons: makeKdramaSeasons("Moving", 20, `${TMDB_W12802}/leOTbaxPLkybrnj7kfEDlitYsDo.jpg`, "48m")
  },
  {
    id: 120168,
    tmdbId: 120168,
    imdbId: "tt14518756",
    title: "Hometown Cha-Cha-Cha",
    overview: "A big-city dentist opens up a practice in a close-knit seaside village, home to a charming jack-of-all-trades who is her polar opposite in every way.",
    backdrop_path: `${TMDB_W12802}/dYvIUzdh6TUv4IFRq8UBkX7bNNu.jpg`,
    poster_path: `${TMDB_W5002}/o7uk5ChRt3quPIv8PcvPfzyXdMw.jpg`,
    media_type: "tv",
    category: "kdrama",
    release_date: "2021-08-28",
    first_air_date: "2021-08-28",
    vote_average: 8.6,
    vote_count: 1850,
    popularity: 455,
    original_language: "ko",
    genres: ["K-Drama", "Romance", "Comedy", "Drama"],
    runtime: "16 Episodes",
    age_rating: "13+",
    match_score: 98,
    badge: "Feel-Good Hit",
    ott_platform: "Netflix",
    ott_platforms: ["Netflix"],
    cast: ["Shin Min-a", "Kim Seon-ho", "Lee Sang-yi"],
    director: "Yoo Je-won",
    audio_formats: ["Full HD", "Korean Original"],
    seasons: makeKdramaSeasons("Hometown Cha-Cha-Cha", 16, `${TMDB_W12802}/dYvIUzdh6TUv4IFRq8UBkX7bNNu.jpg`, "75m")
  },
  {
    id: 396535,
    tmdbId: 396535,
    imdbId: "tt5700672",
    title: "Train to Busan",
    overview: "While a zombie virus breaks out in South Korea, passengers struggle to survive on the train from Seoul to Busan.",
    backdrop_path: `${TMDB_W12802}/brnfCYyz8EMbBrHgmh8sCwBi5i1.jpg`,
    poster_path: `${TMDB_W5002}/vNVFt6dtcqnI7hqa6LFBUibuFiw.jpg`,
    media_type: "movie",
    category: "kdrama",
    release_date: "2016-07-20",
    vote_average: 7.8,
    vote_count: 7800,
    popularity: 560,
    original_language: "ko",
    genres: ["K-Drama", "Horror", "Thriller", "Action & Adventure"],
    runtime: "118 min",
    age_rating: "16+",
    match_score: 98,
    badge: "4K Action Classic",
    ott_platform: "Amazon Prime",
    ott_platforms: ["Amazon Prime", "Netflix"],
    cast: ["Gong Yoo", "Jung Yu-mi", "Ma Dong-seok", "Kim Su-an"],
    director: "Yeon Sang-ho",
    audio_formats: ["4K Ultra HD", "Korean Original", "Hindi & English Dubs"]
  },
  {
    id: 496243,
    tmdbId: 496243,
    imdbId: "tt6751668",
    title: "Parasite",
    overview: "All unemployed, Ki-taek\u2019s family takes peculiar interest in the wealthy and glamorous Parks for their livelihood until they get entangled in an unexpected incident.",
    backdrop_path: `${TMDB_W12802}/hiKmpZMGZsrkA3cdce8a7Dpos1j.jpg`,
    poster_path: `${TMDB_W5002}/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg`,
    media_type: "movie",
    category: "kdrama",
    release_date: "2019-05-30",
    vote_average: 8.5,
    vote_count: 18500,
    popularity: 620,
    original_language: "ko",
    genres: ["K-Drama", "Thriller", "Drama", "Comedy"],
    runtime: "132 min",
    age_rating: "16+",
    match_score: 99,
    badge: "Oscar Best Picture",
    ott_platform: "Hulu",
    ott_platforms: ["Hulu", "HBO Max", "Amazon Prime"],
    cast: ["Song Kang-ho", "Lee Sun-kyun", "Cho Yeo-jeong", "Choi Woo-shik"],
    director: "Bong Joon Ho",
    audio_formats: ["4K Ultra HD", "Korean Original", "Hindi & English Dubs"]
  },
  {
    id: 1037858,
    tmdbId: 1037858,
    imdbId: "tt27802490",
    title: "Exhuma",
    overview: "After tracing the origin of a disturbing supernatural affliction to a wealthy family\u2019s ancestral gravesite, a team of feng shui masters and shamans uncover terrifying buried secrets.",
    backdrop_path: `${TMDB_W12802}/4kAnLio28ma3wIEbyb5sZQ1vIL.jpg`,
    poster_path: `${TMDB_W5002}/sWoYDNPNZs5MtzPbirXV73tIHrA.jpg`,
    media_type: "movie",
    category: "kdrama",
    release_date: "2024-02-22",
    vote_average: 7.7,
    vote_count: 850,
    popularity: 470,
    original_language: "ko",
    genres: ["K-Drama", "Horror", "Mystery", "Thriller"],
    runtime: "134 min",
    age_rating: "16+",
    match_score: 96,
    badge: "4K Korean Hit",
    ott_platform: "Amazon Prime",
    ott_platforms: ["Amazon Prime"],
    cast: ["Choi Min-sik", "Kim Go-eun", "Yoo Hai-jin", "Lee Do-hyun"],
    director: "Jang Jae-hyun",
    audio_formats: ["4K Ultra HD", "Korean Original"]
  },
  {
    id: 215810,
    tmdbId: 215810,
    imdbId: "tt26450613",
    title: "A Shop for Killers",
    overview: "After her uncle\u2019s mysterious death, college student Jeong Ji-an uncovers a secret online shopping mall that deals in deadly weapons \u2014 and becomes the target of elite assassins.",
    backdrop_path: "https://images.metahub.space/background/medium/tt26450613/img",
    poster_path: "https://images.metahub.space/poster/small/tt26450613/img",
    media_type: "tv",
    category: "kdrama",
    release_date: "2024-01-17",
    first_air_date: "2024-01-17",
    vote_average: 8.4,
    vote_count: 920,
    popularity: 480,
    original_language: "ko",
    genres: ["K-Drama", "Action & Adventure", "Mystery", "Drama"],
    runtime: "8 Episodes",
    age_rating: "18+",
    match_score: 98,
    badge: "Disney+ Action",
    ott_platform: "Disney+",
    ott_platforms: ["Disney+", "Hulu", "JioHotstar"],
    cast: ["Lee Dong-wook", "Kim Hye-jun", "Seo Hyun-woo"],
    director: "Lee Kwon",
    audio_formats: ["4K Ultra HD", "Korean Original", "English Dub"],
    seasons: makeKdramaSeasons("A Shop for Killers", 8, "https://images.metahub.space/background/medium/tt26450613/img", "50m")
  }
];

// src/utils/dubDeduplicator.ts
var LANG_CANONICAL_MAP = {
  en: { code: "en", name: "English", nativeName: "English" },
  eng: { code: "en", name: "English", nativeName: "English" },
  english: { code: "en", name: "English", nativeName: "English" },
  "en-us": { code: "en", name: "English", nativeName: "English" },
  "en-gb": { code: "en", name: "English", nativeName: "English" },
  es: { code: "es", name: "Spanish", nativeName: "Espa\xF1ol" },
  spa: { code: "es", name: "Spanish", nativeName: "Espa\xF1ol" },
  spanish: { code: "es", name: "Spanish", nativeName: "Espa\xF1ol" },
  espanol: { code: "es", name: "Spanish", nativeName: "Espa\xF1ol" },
  latino: { code: "es", name: "Spanish", nativeName: "Espa\xF1ol" },
  pt: { code: "pt", name: "Portuguese", nativeName: "Portugu\xEAs" },
  por: { code: "pt", name: "Portuguese", nativeName: "Portugu\xEAs" },
  portuguese: { code: "pt", name: "Portuguese", nativeName: "Portugu\xEAs" },
  portugues: { code: "pt", name: "Portuguese", nativeName: "Portugu\xEAs" },
  de: { code: "de", name: "German", nativeName: "Deutsch" },
  deu: { code: "de", name: "German", nativeName: "Deutsch" },
  ger: { code: "de", name: "German", nativeName: "Deutsch" },
  german: { code: "de", name: "German", nativeName: "Deutsch" },
  deutsch: { code: "de", name: "German", nativeName: "Deutsch" },
  fr: { code: "fr", name: "French", nativeName: "Fran\xE7ais" },
  fra: { code: "fr", name: "French", nativeName: "Fran\xE7ais" },
  fre: { code: "fr", name: "French", nativeName: "Fran\xE7ais" },
  french: { code: "fr", name: "French", nativeName: "Fran\xE7ais" },
  francais: { code: "fr", name: "French", nativeName: "Fran\xE7ais" },
  it: { code: "it", name: "Italian", nativeName: "Italiano" },
  ita: { code: "it", name: "Italian", nativeName: "Italiano" },
  italian: { code: "it", name: "Italian", nativeName: "Italiano" },
  italiano: { code: "it", name: "Italian", nativeName: "Italiano" },
  zh: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  zho: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  chi: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  cmn: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  yue: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  chinese: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  mandarin: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  cantonese: { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" },
  ja: { code: "ja", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" },
  jpn: { code: "ja", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" },
  japanese: { code: "ja", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" },
  ru: { code: "ru", name: "Russian", nativeName: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439" },
  rus: { code: "ru", name: "Russian", nativeName: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439" },
  russian: { code: "ru", name: "Russian", nativeName: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439" },
  ko: { code: "ko", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" },
  kor: { code: "ko", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" },
  korean: { code: "ko", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" },
  id: { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  ind: { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  indonesian: { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  bahasa: { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  ar: { code: "ar", name: "Arabic", nativeName: "\u0627\u0644\u0639\u0631\u0628\u064A\u0629" },
  ara: { code: "ar", name: "Arabic", nativeName: "\u0627\u0644\u0639\u0631\u0628\u064A\u0629" },
  arabic: { code: "ar", name: "Arabic", nativeName: "\u0627\u0644\u0639\u0631\u0628\u064A\u0629" },
  th: { code: "th", name: "Thai", nativeName: "\u0E44\u0E17\u0E22" },
  tha: { code: "th", name: "Thai", nativeName: "\u0E44\u0E17\u0E22" },
  thai: { code: "th", name: "Thai", nativeName: "\u0E44\u0E17\u0E22" },
  tr: { code: "tr", name: "Turkish", nativeName: "T\xFCrk\xE7e" },
  tur: { code: "tr", name: "Turkish", nativeName: "T\xFCrk\xE7e" },
  turkish: { code: "tr", name: "Turkish", nativeName: "T\xFCrk\xE7e" },
  turkce: { code: "tr", name: "Turkish", nativeName: "T\xFCrk\xE7e" },
  hi: { code: "hi", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" },
  hin: { code: "hi", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" },
  hindi: { code: "hi", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" },
  vi: { code: "vi", name: "Vietnamese", nativeName: "Ti\u1EBFng Vi\u1EC7t" },
  vie: { code: "vi", name: "Vietnamese", nativeName: "Ti\u1EBFng Vi\u1EC7t" },
  vietnamese: { code: "vi", name: "Vietnamese", nativeName: "Ti\u1EBFng Vi\u1EC7t" },
  bn: { code: "bn", name: "Bengali", nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE" },
  ben: { code: "bn", name: "Bengali", nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE" },
  bengali: { code: "bn", name: "Bengali", nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE" },
  bangla: { code: "bn", name: "Bengali", nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE" },
  ku: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  kur: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  ckb: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  kmr: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  kurdish: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  sorani: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  kurmanji: { code: "ku", name: "Kurdish", nativeName: "Kurd\xEE" },
  kn: { code: "kn", name: "Kannada", nativeName: "\u0C95\u0CA8\u0CCD\u0CA8\u0CA1" },
  kan: { code: "kn", name: "Kannada", nativeName: "\u0C95\u0CA8\u0CCD\u0CA8\u0CA1" },
  kannada: { code: "kn", name: "Kannada", nativeName: "\u0C95\u0CA8\u0CCD\u0CA8\u0CA1" },
  ml: { code: "ml", name: "Malayalam", nativeName: "\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02" },
  mal: { code: "ml", name: "Malayalam", nativeName: "\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02" },
  malayalam: { code: "ml", name: "Malayalam", nativeName: "\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02" },
  te: { code: "te", name: "Telugu", nativeName: "\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41" },
  tel: { code: "te", name: "Telugu", nativeName: "\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41" },
  telugu: { code: "te", name: "Telugu", nativeName: "\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41" },
  ta: { code: "ta", name: "Tamil", nativeName: "\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD" },
  tam: { code: "ta", name: "Tamil", nativeName: "\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD" },
  tamil: { code: "ta", name: "Tamil", nativeName: "\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD" },
  pa: { code: "pa", name: "Punjabi", nativeName: "\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40" },
  pan: { code: "pa", name: "Punjabi", nativeName: "\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40" },
  punjabi: { code: "pa", name: "Punjabi", nativeName: "\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40" },
  ur: { code: "ur", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" },
  urd: { code: "ur", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" },
  urdu: { code: "ur", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" },
  mr: { code: "mr", name: "Marathi", nativeName: "\u092E\u0930\u093E\u0920\u0940" },
  mar: { code: "mr", name: "Marathi", nativeName: "\u092E\u0930\u093E\u0920\u0940" },
  marathi: { code: "mr", name: "Marathi", nativeName: "\u092E\u0930\u093E\u0920\u0940" },
  fa: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  fas: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  per: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  persian: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  farsi: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  prs: { code: "fa", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" },
  pl: { code: "pl", name: "Polish", nativeName: "Polski" },
  pol: { code: "pl", name: "Polish", nativeName: "Polski" },
  polish: { code: "pl", name: "Polish", nativeName: "Polski" },
  polski: { code: "pl", name: "Polish", nativeName: "Polski" },
  lektor: { code: "pl", name: "Polish", nativeName: "Polski" },
  nl: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  nld: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  dut: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  dutch: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  nederlands: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  vlaams: { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  sv: { code: "sv", name: "Swedish", nativeName: "Svenska" },
  swe: { code: "sv", name: "Swedish", nativeName: "Svenska" },
  swedish: { code: "sv", name: "Swedish", nativeName: "Svenska" },
  svenska: { code: "sv", name: "Swedish", nativeName: "Svenska" },
  no: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  nor: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  nob: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  nno: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  norwegian: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  norsk: { code: "no", name: "Norwegian", nativeName: "Norsk" },
  da: { code: "da", name: "Danish", nativeName: "Dansk" },
  dan: { code: "da", name: "Danish", nativeName: "Dansk" },
  danish: { code: "da", name: "Danish", nativeName: "Dansk" },
  dansk: { code: "da", name: "Danish", nativeName: "Dansk" },
  fi: { code: "fi", name: "Finnish", nativeName: "Suomi" },
  fin: { code: "fi", name: "Finnish", nativeName: "Suomi" },
  finnish: { code: "fi", name: "Finnish", nativeName: "Suomi" },
  suomi: { code: "fi", name: "Finnish", nativeName: "Suomi" },
  el: { code: "el", name: "Greek", nativeName: "\u0395\u03BB\u03BB\u03B7\u03BD\u03B9\u03BA\u03AC" },
  ell: { code: "el", name: "Greek", nativeName: "\u0395\u03BB\u03BB\u03B7\u03BD\u03B9\u03BA\u03AC" },
  gre: { code: "el", name: "Greek", nativeName: "\u0395\u03BB\u03BB\u03B7\u03BD\u03B9\u03BA\u03AC" },
  greek: { code: "el", name: "Greek", nativeName: "\u0395\u03BB\u03BB\u03B7\u03BD\u03B9\u03BA\u03AC" },
  cs: { code: "cs", name: "Czech", nativeName: "\u010Ce\u0161tina" },
  ces: { code: "cs", name: "Czech", nativeName: "\u010Ce\u0161tina" },
  cze: { code: "cs", name: "Czech", nativeName: "\u010Ce\u0161tina" },
  czech: { code: "cs", name: "Czech", nativeName: "\u010Ce\u0161tina" },
  cestina: { code: "cs", name: "Czech", nativeName: "\u010Ce\u0161tina" },
  hu: { code: "hu", name: "Hungarian", nativeName: "Magyar" },
  hun: { code: "hu", name: "Hungarian", nativeName: "Magyar" },
  hungarian: { code: "hu", name: "Hungarian", nativeName: "Magyar" },
  magyar: { code: "hu", name: "Hungarian", nativeName: "Magyar" },
  ro: { code: "ro", name: "Romanian", nativeName: "Rom\xE2n\u0103" },
  ron: { code: "ro", name: "Romanian", nativeName: "Rom\xE2n\u0103" },
  rum: { code: "ro", name: "Romanian", nativeName: "Rom\xE2n\u0103" },
  romanian: { code: "ro", name: "Romanian", nativeName: "Rom\xE2n\u0103" },
  romana: { code: "ro", name: "Romanian", nativeName: "Rom\xE2n\u0103" },
  uk: { code: "uk", name: "Ukrainian", nativeName: "\u0423\u043A\u0440\u0430\u0457\u043D\u0441\u044C\u043A\u0430" },
  ukr: { code: "uk", name: "Ukrainian", nativeName: "\u0423\u043A\u0440\u0430\u0457\u043D\u0441\u044C\u043A\u0430" },
  ukrainian: { code: "uk", name: "Ukrainian", nativeName: "\u0423\u043A\u0440\u0430\u0457\u043D\u0441\u044C\u043A\u0430" },
  he: { code: "he", name: "Hebrew", nativeName: "\u05E2\u05D1\u05E8\u05D9\u05EA" },
  heb: { code: "he", name: "Hebrew", nativeName: "\u05E2\u05D1\u05E8\u05D9\u05EA" },
  iw: { code: "he", name: "Hebrew", nativeName: "\u05E2\u05D1\u05E8\u05D9\u05EA" },
  hebrew: { code: "he", name: "Hebrew", nativeName: "\u05E2\u05D1\u05E8\u05D9\u05EA" },
  ms: { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  msa: { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  may: { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  malay: { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  melayu: { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  tl: { code: "tl", name: "Filipino", nativeName: "Wikang Tagalog" },
  fil: { code: "tl", name: "Filipino", nativeName: "Wikang Tagalog" },
  tgl: { code: "tl", name: "Filipino", nativeName: "Wikang Tagalog" },
  tagalog: { code: "tl", name: "Filipino", nativeName: "Wikang Tagalog" },
  filipino: { code: "tl", name: "Filipino", nativeName: "Wikang Tagalog" },
  sw: { code: "sw", name: "Swahili", nativeName: "Kiswahili" },
  swa: { code: "sw", name: "Swahili", nativeName: "Kiswahili" },
  swahili: { code: "sw", name: "Swahili", nativeName: "Kiswahili" },
  my: { code: "my", name: "Burmese", nativeName: "\u1019\u103C\u1014\u103A\u1019\u102C\u1018\u102C\u101E\u102C" },
  mya: { code: "my", name: "Burmese", nativeName: "\u1019\u103C\u1014\u103A\u1019\u102C\u1018\u102C\u101E\u102C" },
  bur: { code: "my", name: "Burmese", nativeName: "\u1019\u103C\u1014\u103A\u1019\u102C\u1018\u102C\u101E\u102C" },
  burmese: { code: "my", name: "Burmese", nativeName: "\u1019\u103C\u1014\u103A\u1019\u102C\u1018\u102C\u101E\u102C" },
  km: { code: "km", name: "Khmer", nativeName: "\u1797\u17B6\u179F\u17B6\u1781\u17D2\u1798\u17C2\u179A" },
  khm: { code: "km", name: "Khmer", nativeName: "\u1797\u17B6\u179F\u17B6\u1781\u17D2\u1798\u17C2\u179A" },
  khmer: { code: "km", name: "Khmer", nativeName: "\u1797\u17B6\u179F\u17B6\u1781\u17D2\u1798\u17C2\u179A" },
  ne: { code: "ne", name: "Nepali", nativeName: "\u0928\u0947\u092A\u093E\u0932\u0940" },
  nep: { code: "ne", name: "Nepali", nativeName: "\u0928\u0947\u092A\u093E\u0932\u0940" },
  nepali: { code: "ne", name: "Nepali", nativeName: "\u0928\u0947\u092A\u093E\u0932\u0940" },
  si: { code: "si", name: "Sinhala", nativeName: "\u0DC3\u0DD2\u0D82\u0DC4\u0DBD" },
  sin: { code: "si", name: "Sinhala", nativeName: "\u0DC3\u0DD2\u0D82\u0DC4\u0DBD" },
  sinhala: { code: "si", name: "Sinhala", nativeName: "\u0DC3\u0DD2\u0D82\u0DC4\u0DBD" },
  ps: { code: "ps", name: "Pashto", nativeName: "\u067E\u069A\u062A\u0648" },
  pus: { code: "ps", name: "Pashto", nativeName: "\u067E\u069A\u062A\u0648" },
  pashto: { code: "ps", name: "Pashto", nativeName: "\u067E\u069A\u062A\u0648" },
  gu: { code: "gu", name: "Gujarati", nativeName: "\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0" },
  guj: { code: "gu", name: "Gujarati", nativeName: "\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0" },
  gujarati: { code: "gu", name: "Gujarati", nativeName: "\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0" }
};
function canonicalizeDubLanguage(rawLang, rawName) {
  const candidates = [rawLang, rawName].map((v) => String(v || "").trim().toLowerCase()).filter(Boolean);
  for (const key of candidates) {
    if (LANG_CANONICAL_MAP[key]) {
      return LANG_CANONICAL_MAP[key];
    }
    const base = key.split(/[-_\s·(]/)[0];
    if (base && LANG_CANONICAL_MAP[base]) {
      return LANG_CANONICAL_MAP[base];
    }
  }
  const fallbackCode = (rawLang || rawName || "und").trim().toLowerCase().slice(0, 8) || "und";
  const fallbackName = String(rawName || rawLang || "Audio").trim() || "Audio";
  return { code: fallbackCode, name: fallbackName };
}
function getSourceScore(track) {
  let score = 0;
  if (track.streamUrl) score += 100;
  if (track.sourceType === "hls-audio") score += 50;
  else if (track.sourceType === "provider-stream") score += 40;
  else if (track.sourceType === "hls-dub") score += 30;
  else if (track.sourceType === "mp4-dub") score += 20;
  if (track.isOriginal) score += 15;
  if (track.audioTrackIndex !== void 0 && track.audioTrackIndex >= 0) score += 10;
  if (track.id.startsWith("orig:")) score += 5;
  return score;
}
function deduplicateDubTracks(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const byCanonicalLang = /* @__PURE__ */ new Map();
  for (const rawTrack of tracks) {
    if (!rawTrack) continue;
    const canon = canonicalizeDubLanguage(rawTrack.lang, rawTrack.languageName);
    const normalized = {
      ...rawTrack,
      lang: canon.code,
      languageName: canon.name,
      nativeName: rawTrack.nativeName || canon.nativeName
    };
    const key = canon.code === "und" ? `und:${(rawTrack.languageName || rawTrack.label || rawTrack.id).toLowerCase().trim()}` : canon.code;
    const existing = byCanonicalLang.get(key);
    if (!existing) {
      byCanonicalLang.set(key, normalized);
      continue;
    }
    const existingScore = getSourceScore(existing);
    const nextScore = getSourceScore(normalized);
    const best = nextScore > existingScore ? normalized : existing;
    const merged = {
      ...best,
      isOriginal: Boolean(existing.isOriginal || normalized.isOriginal),
      nativeName: best.nativeName || existing.nativeName || normalized.nativeName,
      streamUrl: best.streamUrl || existing.streamUrl || normalized.streamUrl
    };
    byCanonicalLang.set(key, merged);
  }
  return Array.from(byCanonicalLang.values()).sort((a, b) => {
    if (Boolean(a.isOriginal) !== Boolean(b.isOriginal)) {
      return a.isOriginal ? -1 : 1;
    }
    return a.languageName.localeCompare(b.languageName);
  });
}

// src/utils/seoHelpers.ts
var DEFAULT_SEO_CATEGORY_PATHS = [
  "/?tab=movies",
  "/?tab=tv",
  "/?tab=4k",
  "/?tab=kdrama",
  "/?tab=bollywood",
  "/?tab=anime",
  "/?tab=pakistani",
  "/?tab=popular"
];
function escapeXml(unsafe) {
  return unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function buildRobotsTxt(origin) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    `Sitemap: ${cleanOrigin}/sitemap.xml`
  ].join("\n");
}
function buildSitemapXml(origin, entries, nowIso = (/* @__PURE__ */ new Date()).toISOString().split("T")[0], extraCategoryPaths = []) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const seen = /* @__PURE__ */ new Set();
  const urlTags = [];
  urlTags.push(
    `  <url>
    <loc>${escapeXml(`${cleanOrigin}/`)}</loc>
    <lastmod>${escapeXml(nowIso)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>`
  );
  for (const catPath of extraCategoryPaths) {
    const cleanPath = catPath.startsWith("/") ? catPath : `/${catPath}`;
    const fullUrl = `${cleanOrigin}${cleanPath}`;
    if (seen.has(fullUrl)) continue;
    seen.add(fullUrl);
    urlTags.push(
      `  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${escapeXml(nowIso)}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>`
    );
  }
  for (const item of entries) {
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const loc = `${cleanOrigin}/?watch=${encodeURIComponent(String(item.id))}&type=${item.media_type}`;
    const rawDate = item.release_date || item.first_air_date;
    const lastmod = rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : nowIso;
    urlTags.push(
      `  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urlTags,
    "</urlset>"
  ].join("\n");
}

// server.ts
process.env.DISABLE_HMR = "true";
process.on("uncaughtException", (err) => {
  console.error("[Stardusty Server Uncaught Exception]:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[Stardusty Server Unhandled Rejection]:", reason);
});
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var TMDB_API_KEYS = [
  ...process.env.VITE_TMDB_API_KEY ? [process.env.VITE_TMDB_API_KEY] : [],
  "8265bd1679663a7ea12ac168da84d2e8",
  "e9e9d8da18ae29fc430845952232787c"
];
var UPSTREAM_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
var UPSTREAM_PLAYER_ORIGIN = "https://stellarconductornexus.com";
var VIDSPARK_ORIGIN = "https://cdn.vidspark.to";
var VIDROCK_ORIGIN = "https://vidrock.net";
var MOVIESAPI_ORIGIN = "https://moviesapi.to";
var activePlayerOrigin = UPSTREAM_PLAYER_ORIGIN;
var cachedVidSparkKey = "f3b72e73c80c9a996574379798703796a1936efa3516a7105cb0e43048b46b5a";
var vidSparkKeyFetchedAt = 0;
var cachedMoviesApiKey = "3a67e8866ae1d2bb9e81fe7f73315a56eb3bdf5e3e755c7554c8be6910aa6b13";
var moviesApiKeyFetchedAt = 0;
var cachedVidRockKey = process.env.VIDROCK_DECRYPT_KEY || "7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f";
var vidRockKeyFetchedAt = 0;
var hlsMinJsBuffer = null;
try {
  const hlsPath = path.join(__dirname, "node_modules", "hls.js", "dist", "hls.min.js");
  if (fs.existsSync(hlsPath)) {
    hlsMinJsBuffer = fs.readFileSync(hlsPath);
  }
} catch {
  hlsMinJsBuffer = null;
}
var wasmModuleCache = /* @__PURE__ */ new Map();
var hostTokenCache = /* @__PURE__ */ new Map();
var DUB_LANGUAGE_CATALOG = [
  {
    code: "hi",
    name: "Hindi",
    nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940",
    dmKeywords: ["Hindi dubbed", "in Hindi", "Hindi"],
    dmLangCodes: ["hi", "in"],
    archiveKeywords: ["hindi dubbed", "hindi"],
    titleMarkers: /\b(hindi|hin|हिन्दी|हिंदी|bollywood)\b/i
  },
  {
    code: "ur",
    name: "Urdu",
    nativeName: "\u0627\u0631\u062F\u0648",
    dmKeywords: ["Urdu dubbed", "in Urdu", "Urdu"],
    dmLangCodes: ["ur", "pk"],
    archiveKeywords: ["urdu dubbed", "urdu"],
    titleMarkers: /\b(urdu|urd|اردو)\b/i
  },
  {
    code: "en",
    name: "English",
    nativeName: "English",
    dmKeywords: ["English dubbed", "English dub", "English"],
    dmLangCodes: ["en"],
    archiveKeywords: ["english dubbed", "english"],
    titleMarkers: /\b(english|eng dub|english dub)\b/i
  },
  {
    code: "fr",
    name: "French",
    nativeName: "Fran\xE7ais",
    dmKeywords: ["VF", "French dubbed", "Fran\xE7ais"],
    dmLangCodes: ["fr"],
    archiveKeywords: ["french", "fran\xE7ais", "vf"],
    titleMarkers: /\b(french|français|francais|vf|vostfr|version française)\b/i
  },
  {
    code: "es",
    name: "Spanish",
    nativeName: "Espa\xF1ol",
    dmKeywords: ["Espa\xF1ol Latino", "Castellano", "Spanish"],
    dmLangCodes: ["es"],
    archiveKeywords: ["spanish", "espa\xF1ol", "latino"],
    titleMarkers: /\b(spanish|español|espanol|latino|castellano|esp)\b/i
  },
  {
    code: "de",
    name: "German",
    nativeName: "Deutsch",
    dmKeywords: ["Deutsch", "German"],
    dmLangCodes: ["de"],
    archiveKeywords: ["german", "deutsch"],
    titleMarkers: /\b(german|deutsch|ger)\b/i
  },
  {
    code: "pt",
    name: "Portuguese",
    nativeName: "Portugu\xEAs",
    dmKeywords: ["Dublado", "Portugu\xEAs"],
    dmLangCodes: ["pt"],
    archiveKeywords: ["portuguese", "dublado", "portugu\xEAs"],
    titleMarkers: /\b(portuguese|português|portugues|dublado|pt-br)\b/i
  },
  {
    code: "it",
    name: "Italian",
    nativeName: "Italiano",
    dmKeywords: ["Italiano", "Italian"],
    dmLangCodes: ["it"],
    archiveKeywords: ["italian", "italiano"],
    titleMarkers: /\b(italian|italiano|ita)\b/i
  },
  {
    code: "ar",
    name: "Arabic",
    nativeName: "\u0627\u0644\u0639\u0631\u0628\u064A\u0629",
    dmKeywords: ["Arabic", "\u0645\u062F\u0628\u0644\u062C"],
    dmLangCodes: ["ar"],
    archiveKeywords: ["arabic", "\u0645\u062F\u0628\u0644\u062C"],
    titleMarkers: /\b(arabic|ara|مدبلج|مترجم)\b/i
  },
  {
    code: "tr",
    name: "Turkish",
    nativeName: "T\xFCrk\xE7e",
    dmKeywords: ["T\xFCrk\xE7e Dublaj", "Turkish"],
    dmLangCodes: ["tr"],
    archiveKeywords: ["turkish", "t\xFCrk\xE7e", "dublaj"],
    titleMarkers: /\b(turkish|türkçe|turkce|dublaj)\b/i
  },
  {
    code: "ja",
    name: "Japanese",
    nativeName: "\u65E5\u672C\u8A9E",
    dmKeywords: ["Japanese", "Raw"],
    dmLangCodes: ["ja"],
    archiveKeywords: ["japanese"],
    titleMarkers: /\b(japanese|jpn)\b/i
  },
  {
    code: "ko",
    name: "Korean",
    nativeName: "\uD55C\uAD6D\uC5B4",
    dmKeywords: ["Korean"],
    dmLangCodes: ["ko"],
    archiveKeywords: ["korean"],
    titleMarkers: /\b(korean|kor)\b/i
  },
  {
    code: "ta",
    name: "Tamil",
    nativeName: "\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD",
    dmKeywords: ["Tamil dubbed", "Tamil"],
    dmLangCodes: ["ta"],
    archiveKeywords: ["tamil dubbed", "tamil"],
    titleMarkers: /\b(tamil|tam)\b/i
  },
  {
    code: "te",
    name: "Telugu",
    nativeName: "\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41",
    dmKeywords: ["Telugu dubbed", "Telugu"],
    dmLangCodes: ["te"],
    archiveKeywords: ["telugu dubbed", "telugu"],
    titleMarkers: /\b(telugu|tel)\b/i
  },
  {
    code: "bn",
    name: "Bengali",
    nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE",
    dmKeywords: ["Bangla dubbed", "Bengali"],
    dmLangCodes: ["bn"],
    archiveKeywords: ["bengali", "bangla"],
    titleMarkers: /\b(bengali|bangla)\b/i
  },
  {
    code: "pa",
    name: "Punjabi",
    nativeName: "\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40",
    dmKeywords: ["Punjabi dubbed", "Punjabi"],
    dmLangCodes: ["pa"],
    archiveKeywords: ["punjabi"],
    titleMarkers: /\b(punjabi)\b/i
  },
  {
    code: "id",
    name: "Indonesian",
    nativeName: "Bahasa Indonesia",
    dmKeywords: ["Bahasa Indonesia", "Indonesian"],
    dmLangCodes: ["id"],
    archiveKeywords: ["indonesian"],
    titleMarkers: /\b(indonesian|bahasa|indo)\b/i
  },
  {
    code: "ru",
    name: "Russian",
    nativeName: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439",
    dmKeywords: ["Russian", "\u041D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C"],
    dmLangCodes: ["ru"],
    archiveKeywords: ["russian"],
    titleMarkers: /\b(russian|rus|озвучка)\b/i
  },
  {
    code: "kn",
    name: "Kannada",
    nativeName: "\u0C95\u0CA8\u0CCD\u0CA8\u0CA1",
    dmKeywords: ["Kannada dubbed", "Kannada"],
    dmLangCodes: ["kn"],
    archiveKeywords: ["kannada"],
    titleMarkers: /\b(kannada|kan)\b/i
  },
  {
    code: "ml",
    name: "Malayalam",
    nativeName: "\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02",
    dmKeywords: ["Malayalam dubbed", "Malayalam"],
    dmLangCodes: ["ml"],
    archiveKeywords: ["malayalam"],
    titleMarkers: /\b(malayalam|mal)\b/i
  },
  {
    code: "mr",
    name: "Marathi",
    nativeName: "\u092E\u0930\u093E\u0920\u0940",
    dmKeywords: ["Marathi dubbed", "Marathi"],
    dmLangCodes: ["mr"],
    archiveKeywords: ["marathi"],
    titleMarkers: /\b(marathi|mar)\b/i
  },
  {
    code: "zh",
    name: "Chinese",
    nativeName: "\u4E2D\u6587",
    dmKeywords: ["Mandarin dubbed", "Chinese dubbed", "Chinese"],
    dmLangCodes: ["zh"],
    archiveKeywords: ["chinese", "mandarin", "cantonese"],
    titleMarkers: /\b(chinese|mandarin|cantonese|zho|cmn|chi)\b/i
  },
  {
    code: "th",
    name: "Thai",
    nativeName: "\u0E44\u0E17\u0E22",
    dmKeywords: ["Thai dubbed", "\u0E1E\u0E32\u0E01\u0E22\u0E4C\u0E44\u0E17\u0E22", "Thai"],
    dmLangCodes: ["th"],
    archiveKeywords: ["thai dubbed", "thai"],
    titleMarkers: /\b(thai|tha|พากย์ไทย)\b/i
  },
  {
    code: "vi",
    name: "Vietnamese",
    nativeName: "Ti\u1EBFng Vi\u1EC7t",
    dmKeywords: ["Thuy\u1EBFt minh", "L\u1ED3ng ti\u1EBFng", "Vietnamese"],
    dmLangCodes: ["vi"],
    archiveKeywords: ["vietnamese", "thuy\u1EBFt minh", "l\u1ED3ng ti\u1EBFng"],
    titleMarkers: /\b(vietnamese|vie|thuyet minh|long tieng)\b/i
  },
  {
    code: "ku",
    name: "Kurdish",
    nativeName: "Kurd\xEE",
    dmKeywords: ["Kurdish dubbed", "Kurdish", "\u062F\u06C6\u0628\u0644\u0627\u0698\u06A9\u0631\u0627\u0648"],
    dmLangCodes: ["ku"],
    archiveKeywords: ["kurdish", "sorani", "kurmanji"],
    titleMarkers: /\b(kurdish|kurd|sorani|kurmanji|ckb|kmr|دۆبلاژکراو)\b/i
  },
  {
    code: "gu",
    name: "Gujarati",
    nativeName: "\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0",
    dmKeywords: ["Gujarati dubbed", "Gujarati"],
    dmLangCodes: ["gu"],
    archiveKeywords: ["gujarati"],
    titleMarkers: /\b(gujarati|guj|ગુજરાતી)\b/i
  },
  {
    code: "ms",
    name: "Malay",
    nativeName: "Bahasa Melayu",
    dmKeywords: ["Malay dubbed", "Bahasa Melayu"],
    dmLangCodes: ["ms"],
    archiveKeywords: ["malay", "melayu"],
    titleMarkers: /\b(malay|melayu|msa)\b/i
  },
  {
    code: "tl",
    name: "Filipino",
    nativeName: "Wikang Tagalog",
    dmKeywords: ["Tagalog dubbed", "Filipino dubbed", "Tagalog"],
    dmLangCodes: ["tl"],
    archiveKeywords: ["tagalog", "filipino"],
    titleMarkers: /\b(tagalog|filipino|tgl|fil)\b/i
  },
  {
    code: "fa",
    name: "Persian",
    nativeName: "\u0641\u0627\u0631\u0633\u06CC",
    dmKeywords: ["Persian dubbed", "Farsi dubbed", "\u062F\u0648\u0628\u0644\u0647 \u0641\u0627\u0631\u0633\u06CC"],
    dmLangCodes: ["fa"],
    archiveKeywords: ["persian", "farsi"],
    titleMarkers: /\b(persian|farsi|fas|دوبله|فارسی)\b/i
  },
  {
    code: "ps",
    name: "Pashto",
    nativeName: "\u067E\u069A\u062A\u0648",
    dmKeywords: ["Pashto dubbed", "Pashto"],
    dmLangCodes: ["ps"],
    archiveKeywords: ["pashto"],
    titleMarkers: /\b(pashto|pus|پښتو)\b/i
  },
  {
    code: "pl",
    name: "Polish",
    nativeName: "Polski",
    dmKeywords: ["Polish dubbed", "Polski dubbing", "Lektor PL"],
    dmLangCodes: ["pl"],
    archiveKeywords: ["polish", "polski", "lektor"],
    titleMarkers: /\b(polish|polski|lektor|pol)\b/i
  },
  {
    code: "nl",
    name: "Dutch",
    nativeName: "Nederlands",
    dmKeywords: ["Nederlands gesproken", "Dutch dubbed"],
    dmLangCodes: ["nl"],
    archiveKeywords: ["dutch", "nederlands"],
    titleMarkers: /\b(dutch|nederlands|vlaams|nld)\b/i
  },
  {
    code: "sv",
    name: "Swedish",
    nativeName: "Svenska",
    dmKeywords: ["Svenskt tal", "Swedish dubbed"],
    dmLangCodes: ["sv"],
    archiveKeywords: ["swedish", "svenska"],
    titleMarkers: /\b(swedish|svenska|swe)\b/i
  },
  {
    code: "no",
    name: "Norwegian",
    nativeName: "Norsk",
    dmKeywords: ["Norsk tale", "Norwegian dubbed"],
    dmLangCodes: ["no"],
    archiveKeywords: ["norwegian", "norsk"],
    titleMarkers: /\b(norwegian|norsk|nor)\b/i
  },
  {
    code: "da",
    name: "Danish",
    nativeName: "Dansk",
    dmKeywords: ["Dansk tale", "Danish dubbed"],
    dmLangCodes: ["da"],
    archiveKeywords: ["danish", "dansk"],
    titleMarkers: /\b(danish|dansk|dan)\b/i
  },
  {
    code: "fi",
    name: "Finnish",
    nativeName: "Suomi",
    dmKeywords: ["Suomeksi puhuttu", "Finnish dubbed"],
    dmLangCodes: ["fi"],
    archiveKeywords: ["finnish", "suomi"],
    titleMarkers: /\b(finnish|suomi|fin)\b/i
  },
  {
    code: "el",
    name: "Greek",
    nativeName: "\u0395\u03BB\u03BB\u03B7\u03BD\u03B9\u03BA\u03AC",
    dmKeywords: ["Greek dubbed", "\u039C\u03B5\u03C4\u03B1\u03B3\u03BB\u03C9\u03C4\u03C4\u03B9\u03C3\u03BC\u03AD\u03BD\u03BF"],
    dmLangCodes: ["el"],
    archiveKeywords: ["greek"],
    titleMarkers: /\b(greek|ell|ελληνικά)\b/i
  },
  {
    code: "cs",
    name: "Czech",
    nativeName: "\u010Ce\u0161tina",
    dmKeywords: ["CZ dabing", "Czech dubbed"],
    dmLangCodes: ["cs"],
    archiveKeywords: ["czech", "dabing"],
    titleMarkers: /\b(czech|cestina|dabing|ces)\b/i
  },
  {
    code: "hu",
    name: "Hungarian",
    nativeName: "Magyar",
    dmKeywords: ["Magyar szinkron", "Hungarian dubbed"],
    dmLangCodes: ["hu"],
    archiveKeywords: ["hungarian", "szinkron"],
    titleMarkers: /\b(hungarian|magyar|szinkron|hun)\b/i
  },
  {
    code: "ro",
    name: "Romanian",
    nativeName: "Rom\xE2n\u0103",
    dmKeywords: ["Dublat in romana", "Romanian dubbed"],
    dmLangCodes: ["ro"],
    archiveKeywords: ["romanian", "romana"],
    titleMarkers: /\b(romanian|romana|dublat|ron)\b/i
  },
  {
    code: "uk",
    name: "Ukrainian",
    nativeName: "\u0423\u043A\u0440\u0430\u0457\u043D\u0441\u044C\u043A\u0430",
    dmKeywords: ["Ukrainian dubbed", "\u0423\u043A\u0440\u0430\u0457\u043D\u0441\u044C\u043A\u043E\u044E"],
    dmLangCodes: ["uk"],
    archiveKeywords: ["ukrainian"],
    titleMarkers: /\b(ukrainian|ukr|українська)\b/i
  },
  {
    code: "he",
    name: "Hebrew",
    nativeName: "\u05E2\u05D1\u05E8\u05D9\u05EA",
    dmKeywords: ["Hebrew dubbed", "\u05DE\u05D3\u05D5\u05D1\u05D1 \u05DC\u05E2\u05D1\u05E8\u05D9\u05EA"],
    dmLangCodes: ["he"],
    archiveKeywords: ["hebrew"],
    titleMarkers: /\b(hebrew|heb|עברית)\b/i
  },
  {
    code: "sw",
    name: "Swahili",
    nativeName: "Kiswahili",
    dmKeywords: ["Swahili dubbed", "Kiswahili"],
    dmLangCodes: ["sw"],
    archiveKeywords: ["swahili", "kiswahili"],
    titleMarkers: /\b(swahili|kiswahili|swa)\b/i
  },
  {
    code: "my",
    name: "Burmese",
    nativeName: "\u1019\u103C\u1014\u103A\u1019\u102C\u1018\u102C\u101E\u102C",
    dmKeywords: ["Burmese dubbed", "Myanmar dubbed"],
    dmLangCodes: ["my"],
    archiveKeywords: ["burmese", "myanmar"],
    titleMarkers: /\b(burmese|myanmar|mya)\b/i
  },
  {
    code: "km",
    name: "Khmer",
    nativeName: "\u1797\u17B6\u179F\u17B6\u1781\u17D2\u1798\u17C2\u179A",
    dmKeywords: ["Khmer dubbed", "Khmer"],
    dmLangCodes: ["km"],
    archiveKeywords: ["khmer", "cambodian"],
    titleMarkers: /\b(khmer|cambodian|khm)\b/i
  },
  {
    code: "ne",
    name: "Nepali",
    nativeName: "\u0928\u0947\u092A\u093E\u0932\u0940",
    dmKeywords: ["Nepali dubbed", "Nepali"],
    dmLangCodes: ["ne"],
    archiveKeywords: ["nepali"],
    titleMarkers: /\b(nepali|nep|नेपाली)\b/i
  },
  {
    code: "si",
    name: "Sinhala",
    nativeName: "\u0DC3\u0DD2\u0D82\u0DC4\u0DBD",
    dmKeywords: ["Sinhala dubbed", "Sinhala"],
    dmLangCodes: ["si"],
    archiveKeywords: ["sinhala"],
    titleMarkers: /\b(sinhala|sin|සිංහල)\b/i
  }
];
function findDubLangMeta(codeOrLabel, fallbackOriginal) {
  const clean = (codeOrLabel || "").replace(/[()[\]{}]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!clean || /^(und|qaa|mul|orig|original|default|main|audio(?:\s*\d+)?)$/i.test(clean)) {
    if (fallbackOriginal?.code) {
      return {
        code: fallbackOriginal.code,
        name: fallbackOriginal.name,
        nativeName: fallbackOriginal.nativeName || fallbackOriginal.name
      };
    }
    return { code: "orig", name: "Original Audio", nativeName: "Original" };
  }
  const iso3Map = {
    eng: "en",
    hin: "hi",
    urd: "ur",
    fre: "fr",
    fra: "fr",
    spa: "es",
    deu: "de",
    ger: "de",
    por: "pt",
    ita: "it",
    ara: "ar",
    tur: "tr",
    jpn: "ja",
    kor: "ko",
    tam: "ta",
    tel: "te",
    ben: "bn",
    pan: "pa",
    ind: "id",
    rus: "ru",
    chi: "zh",
    zho: "zh",
    cmn: "zh",
    yue: "zh",
    kan: "kn",
    mal: "ml",
    mar: "mr",
    tha: "th",
    vie: "vi",
    kur: "ku",
    ckb: "ku",
    kmr: "ku",
    guj: "gu",
    msa: "ms",
    may: "ms",
    tgl: "tl",
    fil: "tl",
    fas: "fa",
    per: "fa",
    prs: "fa",
    pus: "ps",
    pol: "pl",
    nld: "nl",
    dut: "nl",
    swe: "sv",
    nor: "no",
    nob: "no",
    nno: "no",
    dan: "da",
    fin: "fi",
    ell: "el",
    gre: "el",
    ces: "cs",
    cze: "cs",
    hun: "hu",
    ron: "ro",
    rum: "ro",
    ukr: "uk",
    heb: "he",
    iw: "he",
    swa: "sw",
    mya: "my",
    bur: "my",
    khm: "km",
    nep: "ne",
    sin: "si",
    english: "en",
    hindi: "hi",
    urdu: "ur",
    french: "fr",
    fran\u00E7ais: "fr",
    francais: "fr",
    spanish: "es",
    espa\u00F1ol: "es",
    espanol: "es",
    latino: "es",
    castellano: "es",
    german: "de",
    deutsch: "de",
    portuguese: "pt",
    portugu\u00EAs: "pt",
    dublado: "pt",
    italian: "it",
    italiano: "it",
    arabic: "ar",
    turkish: "tr",
    t\u00FCrk\u00E7e: "tr",
    japanese: "ja",
    korean: "ko",
    tamil: "ta",
    telugu: "te",
    bengali: "bn",
    bangla: "bn",
    punjabi: "pa",
    indonesian: "id",
    bahasa: "id",
    russian: "ru",
    kannada: "kn",
    malayalam: "ml",
    marathi: "mr",
    chinese: "zh",
    mandarin: "zh",
    cantonese: "zh",
    thai: "th",
    vietnamese: "vi",
    kurdish: "ku",
    sorani: "ku",
    kurmanji: "ku",
    gujarati: "gu",
    malay: "ms",
    melayu: "ms",
    tagalog: "tl",
    filipino: "tl",
    persian: "fa",
    farsi: "fa",
    pashto: "ps",
    polish: "pl",
    polski: "pl",
    dutch: "nl",
    nederlands: "nl",
    swedish: "sv",
    svenska: "sv",
    norwegian: "no",
    norsk: "no",
    danish: "da",
    dansk: "da",
    finnish: "fi",
    suomi: "fi",
    greek: "el",
    czech: "cs",
    cestina: "cs",
    hungarian: "hu",
    magyar: "hu",
    romanian: "ro",
    romana: "ro",
    ukrainian: "uk",
    hebrew: "he",
    swahili: "sw",
    burmese: "my",
    khmer: "km",
    nepali: "ne",
    sinhala: "si"
  };
  const mappedCode = iso3Map[clean] || normalizeSubtitleLangCode(clean);
  const found = DUB_LANGUAGE_CATALOG.find(
    (d) => d.code === mappedCode || d.name.toLowerCase() === clean || clean.includes(d.name.toLowerCase())
  );
  if (found) {
    return { code: found.code, name: found.name, nativeName: found.nativeName };
  }
  if (clean === "zh") return { code: "zh", name: "Chinese", nativeName: "\u4E2D\u6587" };
  const alphaCode = clean.replace(/[^a-z]/g, "").slice(0, 2);
  const pretty = clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "Original";
  return { code: alphaCode || "orig", name: pretty, nativeName: pretty };
}
var rawVidSrcCache = /* @__PURE__ */ new Map();
var vsembedQueueChain = Promise.resolve();
var lastVsembedRequestAt = 0;
function enqueueVsembedFetch(url, options, timeoutMs = 5500) {
  const run = async () => {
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
    () => void 0,
    () => void 0
  );
  return next;
}
var streamResolveCache = /* @__PURE__ */ new Map();
function setStreamResolveCache(key, payload) {
  if (streamResolveCache.size >= 400) {
    const oldestKey = streamResolveCache.keys().next().value;
    if (oldestKey) streamResolveCache.delete(oldestKey);
  }
  streamResolveCache.set(key, payload);
}
var inflightStreamResolves = /* @__PURE__ */ new Map();
var youtubeSearchCache = /* @__PURE__ */ new Map();
var canonicalIdCache = /* @__PURE__ */ new Map();
var subtitleCatalogCache = /* @__PURE__ */ new Map();
var tmdbLanguageCache = /* @__PURE__ */ new Map();
var dubCatalogCache = /* @__PURE__ */ new Map();
var inflightDubResolves = /* @__PURE__ */ new Map();
var m3u8PlaylistCache = /* @__PURE__ */ new Map();
var segmentBufferCache = /* @__PURE__ */ new Map();
var upstreamHostHealth = new UpstreamHostHealthTracker(4, 45e3);
var imageBufferCache = /* @__PURE__ */ new Map();
var registeredIptvHosts = /* @__PURE__ */ new Set();
var MAX_CACHED_SEGMENTS = 360;
var MAX_CACHED_SEGMENT_BYTES = 256 * 1024 * 1024;
var cachedSegmentTotalBytes = 0;
var MAX_READ_AHEAD_INDEX_ENTRIES = 1800;
var segmentReadAheadIndex = /* @__PURE__ */ new Map();
var MAX_CONCURRENT_PREFETCH = 6;
var activePrefetchCount = 0;
var inflightHlsRequests = /* @__PURE__ */ new Map();
var MAX_CACHED_IMAGES = 1200;
var MAX_CACHED_IMAGE_BYTES = 192 * 1024 * 1024;
var cachedImageTotalBytes = 0;
var imageMissCache = /* @__PURE__ */ new Map();
var inflightImageRequests = /* @__PURE__ */ new Map();
var knownAudioPidsByOriginPath = /* @__PURE__ */ new Map();
function isPublicHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
    if (/^127\.|^10\.|^169\.254\.|^0\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host === "::1" || /^(fe80|fc00|fd00):/i.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}
function registerIptvHost(rawUrl) {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname) registeredIptvHosts.add(hostname);
  } catch {
  }
}
function cacheM3u8Playlist(cacheKey, content, ttlMs) {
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
  if (content.includes("#EXT-X-ENDLIST") && !content.includes("#EXT-X-STREAM-INF")) {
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
var FALLBACK_CINEMA_IMAGE_URL = "https://image.tmdb.org/t/p/w780/nb3xI8XI3w4pMVZ38VijbsyBqP4.jpg";
var CATALOG_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var catalogUpdatesSnapshot = null;
var catalogUpdatesRefresh = null;
var trailerLookupCache = /* @__PURE__ */ new Map();
var titleLogoCache = /* @__PURE__ */ new Map();
function detectHlsSegmentMimeType(buf, url, upstreamContentType = "") {
  const ct = upstreamContentType.toLowerCase();
  if (buf.byteLength >= 8) {
    const boxType = buf.subarray(4, 8).toString("ascii");
    if (boxType === "ftyp" || boxType === "styp" || boxType === "moof" || boxType === "moov" || boxType === "sidx") {
      return "video/mp4";
    }
    if (buf[0] === 71) {
      return "video/mp2t";
    }
    if (buf.subarray(0, 3).toString("ascii") === "ID3" || buf[0] === 255 && (buf[1] & 240) === 240) {
      return "audio/aac";
    }
  }
  const cleanUrl = url.split("?")[0].toLowerCase();
  if (/\.m4s$|\.mp4$|\.cmfv$|\.cmfa$|\.m4a$/.test(cleanUrl) || ct.includes("video/mp4")) return "video/mp4";
  if (/\.aac$|\.adts$/.test(cleanUrl) || ct.includes("audio/aac")) return "audio/aac";
  if (/\.vtt$/.test(cleanUrl) || ct.includes("text/vtt")) return "text/vtt; charset=utf-8";
  return "video/mp2t";
}
function cacheSegmentBuffer(url, buffer, contentType = "video/mp2t") {
  if (buffer.byteLength <= 0 || buffer.byteLength > 8 * 1024 * 1024) return;
  const existing = segmentBufferCache.get(url);
  if (existing) {
    cachedSegmentTotalBytes = Math.max(0, cachedSegmentTotalBytes - existing.buffer.byteLength);
    segmentBufferCache.delete(url);
  }
  while (segmentBufferCache.size > 0 && (segmentBufferCache.size >= MAX_CACHED_SEGMENTS || cachedSegmentTotalBytes + buffer.byteLength > MAX_CACHED_SEGMENT_BYTES)) {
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
function getSegmentFromCacheLru(cacheKey) {
  const entry = segmentBufferCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.timestamp >= 20 * 60 * 1e3) {
    cachedSegmentTotalBytes = Math.max(0, cachedSegmentTotalBytes - entry.buffer.byteLength);
    segmentBufferCache.delete(cacheKey);
    return null;
  }
  segmentBufferCache.delete(cacheKey);
  segmentBufferCache.set(cacheKey, entry);
  return entry;
}
function cacheImageBuffer(url, buffer, contentType) {
  if (buffer.byteLength < 200 || buffer.byteLength > 3 * 1024 * 1024) return;
  const existing = imageBufferCache.get(url);
  if (existing) {
    cachedImageTotalBytes = Math.max(0, cachedImageTotalBytes - existing.buffer.byteLength);
    imageBufferCache.delete(url);
  }
  while (imageBufferCache.size > 0 && (imageBufferCache.size >= MAX_CACHED_IMAGES || cachedImageTotalBytes + buffer.byteLength > MAX_CACHED_IMAGE_BYTES)) {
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
var tsAudioPidCache = /* @__PURE__ */ new Map();
function mpeg2Crc32(buf) {
  let crc = 4294967295;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 24;
    for (let b = 0; b < 8; b++) {
      if (crc & 2147483648) {
        crc = (crc << 1 ^ 79764919) >>> 0;
      } else {
        crc = crc << 1 >>> 0;
      }
    }
  }
  return crc >>> 0;
}
function isAudioStreamType(streamType) {
  return streamType === 3 || streamType === 4 || streamType === 15 || streamType === 17 || streamType === 129 || streamType === 130 || streamType === 135;
}
function findTsSyncOffset(tsBuf) {
  const maxCheck = Math.min(tsBuf.byteLength - 188, 4096);
  for (let i = 0; i <= maxCheck; i++) {
    if (tsBuf[i] === 71 && (i + 188 >= tsBuf.byteLength || tsBuf[i + 188] === 71) && (i + 376 >= tsBuf.byteLength || tsBuf[i + 376] === 71)) {
      return i;
    }
  }
  return 0;
}
function parsePatAndPmt(tsBuf) {
  const start = findTsSyncOffset(tsBuf);
  let pmtPid = -1;
  let programNumber = 1;
  for (let off = start; off + 188 <= tsBuf.byteLength; off += 188) {
    if (tsBuf[off] !== 71) continue;
    const pusi = (tsBuf[off + 1] & 64) !== 0;
    const pid = (tsBuf[off + 1] & 31) << 8 | tsBuf[off + 2];
    const afc = tsBuf[off + 3] >> 4 & 3;
    if ((afc & 1) === 0) continue;
    let pos = off + 4;
    if (afc === 3) {
      const afLen = tsBuf[pos];
      pos += 1 + afLen;
    }
    if (pos >= off + 188) continue;
    if (pid === 0 && pusi && pmtPid < 0) {
      const pointer = tsBuf[pos];
      const secStart = pos + 1 + pointer;
      if (secStart + 12 >= off + 188) continue;
      if (tsBuf[secStart] !== 0) continue;
      const secLen = (tsBuf[secStart + 1] & 15) << 8 | tsBuf[secStart + 2];
      const secEnd = Math.min(off + 188, secStart + 3 + secLen - 4);
      for (let p = secStart + 8; p + 4 <= secEnd; p += 4) {
        const progNum = tsBuf[p] << 8 | tsBuf[p + 1];
        const candidatePid = (tsBuf[p + 2] & 31) << 8 | tsBuf[p + 3];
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
      if (tsBuf[secStart] !== 2) continue;
      const secLen = (tsBuf[secStart + 1] & 15) << 8 | tsBuf[secStart + 2];
      const secEnd = Math.min(off + 188, secStart + 3 + secLen - 4);
      const pcrPid = (tsBuf[secStart + 8] & 31) << 8 | tsBuf[secStart + 9];
      const progInfoLen = (tsBuf[secStart + 10] & 15) << 8 | tsBuf[secStart + 11];
      const progInfoStart = secStart + 12;
      const progInfoEnd = Math.min(secEnd, progInfoStart + progInfoLen);
      const programInfo = Buffer.from(tsBuf.subarray(progInfoStart, progInfoEnd));
      const pmtHeaderBytes = Buffer.from(tsBuf.subarray(secStart + 3, secStart + 8));
      const esEntries = [];
      let p = progInfoEnd;
      while (p + 5 <= secEnd) {
        const streamType = tsBuf[p];
        const esPid = (tsBuf[p + 1] & 31) << 8 | tsBuf[p + 2];
        const esInfoLen = (tsBuf[p + 3] & 15) << 8 | tsBuf[p + 4];
        const descStart = p + 5;
        const descEnd = Math.min(secEnd, descStart + esInfoLen);
        const esInfo = Buffer.from(tsBuf.subarray(descStart, descEnd));
        let lang = "";
        let dp = descStart;
        while (dp + 2 <= descEnd) {
          const dTag = tsBuf[dp];
          const dLen = tsBuf[dp + 1];
          if (dp + 2 + dLen > descEnd) break;
          if (dTag === 10 && dLen >= 3) {
            lang = tsBuf.subarray(dp + 2, dp + 5).toString("ascii").replace(/[^a-zA-Z]/g, "").toLowerCase();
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
function filterTsAudioPid(tsBuf, targetApid, knownAudioPids) {
  if (!(targetApid > 0) || tsBuf.byteLength < 188) return tsBuf;
  const parsed = parsePatAndPmt(tsBuf);
  if (!parsed) {
    if (!knownAudioPids || knownAudioPids.length <= 1 || !knownAudioPids.includes(targetApid)) {
      return tsBuf;
    }
    const dropFallback = new Set(knownAudioPids.filter((pid) => pid !== targetApid));
    const start2 = findTsSyncOffset(tsBuf);
    const outChunks2 = [];
    if (start2 > 0) outChunks2.push(tsBuf.subarray(0, start2));
    for (let off = start2; off + 188 <= tsBuf.byteLength; off += 188) {
      if (tsBuf[off] !== 71) continue;
      const pid = (tsBuf[off + 1] & 31) << 8 | tsBuf[off + 2];
      if (dropFallback.has(pid)) continue;
      outChunks2.push(tsBuf.subarray(off, off + 188));
    }
    return outChunks2.length > 0 ? Buffer.concat(outChunks2) : tsBuf;
  }
  const audioEntries = parsed.esEntries.filter((e) => e.isAudio);
  if (audioEntries.length <= 1 || !audioEntries.some((e) => e.pid === targetApid)) {
    return tsBuf;
  }
  const dropPids = new Set(audioEntries.filter((e) => e.pid !== targetApid).map((e) => e.pid));
  const keptEs = parsed.esEntries.filter((e) => !e.isAudio || e.pid === targetApid);
  const esBuffers = keptEs.map((e) => {
    const hdr = Buffer.alloc(5);
    hdr[0] = e.streamType;
    hdr[1] = 224 | e.pid >> 8 & 31;
    hdr[2] = e.pid & 255;
    hdr[3] = 240 | e.esInfo.length >> 8 & 15;
    hdr[4] = e.esInfo.length & 255;
    return Buffer.concat([hdr, e.esInfo]);
  });
  const pcrAndProgInfoHdr = Buffer.alloc(4);
  pcrAndProgInfoHdr[0] = 224 | parsed.pcrPid >> 8 & 31;
  pcrAndProgInfoHdr[1] = parsed.pcrPid & 255;
  pcrAndProgInfoHdr[2] = 240 | parsed.programInfo.length >> 8 & 15;
  pcrAndProgInfoHdr[3] = parsed.programInfo.length & 255;
  const sectionBody = Buffer.concat([
    parsed.pmtHeaderBytes,
    pcrAndProgInfoHdr,
    parsed.programInfo,
    ...esBuffers
  ]);
  const sectionLen = sectionBody.length + 4;
  const sectionHeader = Buffer.alloc(3);
  sectionHeader[0] = 2;
  sectionHeader[1] = 176 | sectionLen >> 8 & 15;
  sectionHeader[2] = sectionLen & 255;
  const sectionWithoutCrc = Buffer.concat([sectionHeader, sectionBody]);
  const crcVal = mpeg2Crc32(sectionWithoutCrc);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  const fullPmtSection = Buffer.concat([sectionWithoutCrc, crcBuf]);
  const start = findTsSyncOffset(tsBuf);
  const outChunks = [];
  if (start > 0) {
    outChunks.push(tsBuf.subarray(0, start));
  }
  for (let off = start; off + 188 <= tsBuf.byteLength; off += 188) {
    if (tsBuf[off] !== 71) continue;
    const pid = (tsBuf[off + 1] & 31) << 8 | tsBuf[off + 2];
    if (dropPids.has(pid)) continue;
    if (pid === parsed.pmtPid && (tsBuf[off + 1] & 64) !== 0 && fullPmtSection.length <= 183) {
      const newPkt = Buffer.alloc(188, 255);
      newPkt[0] = 71;
      newPkt[1] = tsBuf[off + 1];
      newPkt[2] = tsBuf[off + 2];
      newPkt[3] = tsBuf[off + 3] & 15 | 16;
      newPkt[4] = 0;
      fullPmtSection.copy(newPkt, 5);
      outChunks.push(newPkt);
      continue;
    }
    outChunks.push(tsBuf.subarray(off, off + 188));
  }
  return outChunks.length > 0 ? Buffer.concat(outChunks) : tsBuf;
}
function getStableUrlCacheKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return rawUrl.split("?")[0];
  }
}
async function probeTsAudioPids(m3u8Text, m3u8Url) {
  const stableKey = getStableUrlCacheKey(m3u8Url);
  const cached = tsAudioPidCache.get(stableKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1e3) {
    return cached.pids;
  }
  try {
    let mediaM3u8 = m3u8Text;
    let mediaBaseUrl = m3u8Url;
    const lines = mediaM3u8.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.some((l) => l.startsWith("#EXT-X-STREAM-INF"))) {
      const firstVariantRel = lines.find((l) => !l.startsWith("#"));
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
    const firstSegRel = mediaLines.find((l) => !l.startsWith("#"));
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
          Range: "bytes=0-262143"
        }
      },
      3200
    );
    if (!segRes.ok && segRes.status !== 206) return [];
    let rawBuf;
    if (segRes.body) {
      const reader = segRes.body.getReader();
      const chunks = [];
      let total = 0;
      while (total < 262144) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const b = Buffer.from(value);
        chunks.push(b);
        total += b.byteLength;
      }
      reader.cancel().catch(() => {
      });
      rawBuf = Buffer.concat(chunks);
    } else {
      rawBuf = Buffer.from(await segRes.arrayBuffer());
    }
    const cleanBuf = unwrapTsSegmentIfNeeded(rawBuf);
    const parsed = parsePatAndPmt(cleanBuf);
    const audioPids = (parsed?.esEntries || []).filter((e) => e.isAudio).map((e) => ({ pid: e.pid, lang: e.lang || "und" }));
    if (audioPids.length > 0) {
      tsAudioPidCache.set(stableKey, { pids: audioPids, timestamp: Date.now() });
      try {
        const segFolderKey = new URL(".", segUrl).href;
        knownAudioPidsByOriginPath.set(segFolderKey, audioPids.map((p) => p.pid));
      } catch {
      }
    }
    return audioPids;
  } catch {
    return [];
  }
}
function getM3u8MaxHeight(rawM3u8, urlHint = "") {
  let maxH = 0;
  for (const line of rawM3u8.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("#EXT-X-STREAM-INF")) continue;
    const resMatch = trimmed.match(/RESOLUTION=\s*\d+x(\d+)/i);
    if (resMatch) {
      maxH = Math.max(maxH, Number(resMatch[1]) || 0);
      continue;
    }
    const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
    if (nameMatch) {
      if (/4k|2160/i.test(nameMatch[1])) maxH = Math.max(maxH, 2160);
      else {
        const nh = Number(nameMatch[1].replace(/[^\d]/g, ""));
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
function rewriteAndPrioritizeM3u8(rawM3u8, baseTargetUrl, apid = 0, enforceMin1080 = false) {
  let baseToken = "";
  let baseOrigin = "";
  try {
    const parsedBase = new URL(baseTargetUrl);
    baseToken = parsedBase.searchParams.get("token") || "";
    baseOrigin = parsedBase.origin;
  } catch {
    baseToken = "";
  }
  const ensureToken = (resolvedHref) => {
    if (!baseToken || resolvedHref.includes("token=")) return resolvedHref;
    try {
      const u = new URL(resolvedHref);
      if (!baseOrigin || u.origin === baseOrigin) {
        u.searchParams.set("token", baseToken);
        return u.href;
      }
    } catch {
    }
    return resolvedHref;
  };
  const baseIsVidSpark = isVidSparkCdnUrl(baseTargetUrl);
  let baseHostname = "";
  try {
    baseHostname = new URL(baseTargetUrl).hostname.toLowerCase();
  } catch {
    baseHostname = "";
  }
  const baseIsIptv = baseHostname ? registeredIptvHosts.has(baseHostname) : false;
  const parentOverride = baseHostname ? dynamicHostHeaderOverrides.get(baseHostname) : void 0;
  const propagateHostOverride = (resolvedHref) => {
    try {
      const childHost = new URL(resolvedHref).hostname.toLowerCase();
      if (childHost && parentOverride && !dynamicHostHeaderOverrides.has(childHost)) {
        dynamicHostHeaderOverrides.set(childHost, parentOverride);
      }
      if (baseIsVidSpark) registerVidSparkHost(resolvedHref);
      if (baseIsIptv) registerIptvHost(resolvedHref);
    } catch {
    }
  };
  const apidSuffix = apid > 0 ? `&apid=${apid}` : "";
  const strictHdSuffix = enforceMin1080 ? "&strictHd=1" : "";
  const lines = rawM3u8.split(/\r?\n/);
  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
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
  if (rewrittenLines.some((l) => l.trim().startsWith("#EXT-X-STREAM-INF"))) {
    const headerLines = [];
    const variants = [];
    const trailingLines = [];
    for (let i = 0; i < rewrittenLines.length; i++) {
      const line = rewrittenLines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith("#EXT-X-STREAM-INF")) {
        const block = [line];
        let j = i + 1;
        while (j < rewrittenLines.length) {
          const nextTrimmed = rewrittenLines[j].trim();
          block.push(rewrittenLines[j]);
          if (nextTrimmed && !nextTrimmed.startsWith("#")) {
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
            const nh = Number(nameMatch[1].replace(/[^\d]/g, ""));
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
      const ordered = enforceMin1080 ? filterAndSortMasterVariants(variants, 1080) : [...variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
      return [
        ...headerLines,
        ...ordered.flatMap((v) => v.block),
        ...trailingLines
      ].join("\n");
    }
  }
  return rewrittenLines.join("\n");
}
async function fetchWithTimeout(url, options = {}, timeoutMs = 6e3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
var inflightHostTokens = /* @__PURE__ */ new Map();
async function getStreamHostToken(streamUrl, forceRefresh = false) {
  try {
    const origin = new URL(streamUrl).origin;
    if (!forceRefresh) {
      const cached = hostTokenCache.get(origin);
      if (cached && Date.now() - cached.timestamp < 15 * 60 * 1e3) {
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
              "User-Agent": UPSTREAM_USER_AGENT
            }
          },
          2600
        );
        if (!r.ok) return "";
        let raw = (await r.text()).trim();
        if (raw.startsWith("{")) {
          try {
            const j = JSON.parse(raw);
            raw = j.token || j.data || j.string || j.result || raw;
          } catch {
          }
        }
        if (raw) {
          hostTokenCache.set(origin, { token: raw, timestamp: Date.now() });
        }
        return raw;
      } catch {
        return "";
      } finally {
        inflightHostTokens.delete(origin);
      }
    })();
    inflightHostTokens.set(origin, fetchPromise);
    return await fetchPromise;
  } catch {
    return "";
  }
}
function applyTokenToStreamUrl(rawUrl, token) {
  if (!token) return rawUrl;
  if (rawUrl.includes("__TOKEN__")) return rawUrl.split("__TOKEN__").join(token);
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set("token", token);
    return parsed.href;
  } catch {
    if (rawUrl.includes("token=")) return rawUrl;
    return `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
  }
}
var dynamicVidSparkHosts = /* @__PURE__ */ new Set(["fcxmb.com", "vercetti.org", "hscow.com"]);
var dynamicHostHeaderOverrides = /* @__PURE__ */ new Map([
  ["vercetti.org", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["cdn.ngcloud.app", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["cdn2.ngcloud.app", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["img1.hscow.com", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["img.hscow.com", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["img1.fcxmb.com", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["img.fcxmb.com", { Origin: VIDROCK_ORIGIN, Referer: `${VIDROCK_ORIGIN}/` }],
  ["paretocdn.site", { Origin: MOVIESAPI_ORIGIN, Referer: `${MOVIESAPI_ORIGIN}/` }]
]);
function registerVidSparkHost(rawUrl) {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname) {
      dynamicVidSparkHosts.add(hostname);
    }
  } catch {
  }
}
function registerHostHeaderOverride(rawUrl, origin, referer) {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname && origin) {
      dynamicHostHeaderOverrides.set(hostname, {
        Origin: origin,
        Referer: referer || `${origin}/`
      });
    }
  } catch {
  }
}
function unwrapVidSparkProxyUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.pathname === "/proxy") {
      const innerUrl = parsed.searchParams.get("url");
      if (innerUrl && /^https?:\/\//i.test(innerUrl)) {
        let decodedOrigin = "https://vidrock.to";
        let decodedReferer = "https://vidrock.to/";
        const dataParam = parsed.searchParams.get("data");
        if (dataParam) {
          try {
            const decoded = Buffer.from(dataParam, "base64").toString("utf8");
            for (const part of decoded.split("|")) {
              const eq = part.indexOf("=");
              if (eq > 0) {
                const k = part.slice(0, eq).trim().toLowerCase();
                const v = part.slice(eq + 1).trim();
                if (k === "origin" && v) decodedOrigin = v;
                else if (k === "referer" && v) decodedReferer = v;
              }
            }
          } catch {
          }
        }
        registerVidSparkHost(innerUrl);
        registerHostHeaderOverride(innerUrl, decodedOrigin, decodedReferer);
        return innerUrl;
      }
    }
  } catch {
  }
  return rawUrl;
}
function matchesDynamicVidSparkHost(hostname) {
  for (const h of dynamicVidSparkHosts) {
    if (hostname === h || hostname.endsWith(`.${h}`)) {
      return true;
    }
  }
  return false;
}
function isVidSparkCdnUrl(targetUrl) {
  try {
    const hostname = new URL(targetUrl).hostname.toLowerCase();
    return hostname.endsWith(".workers.dev") || hostname.endsWith("vidspark.to") || hostname.endsWith("hscow.com") || hostname.endsWith("vercetti.org") || hostname.endsWith("slowcloud.live") || hostname.endsWith("hakunaymatata.com") || matchesDynamicVidSparkHost(hostname);
  } catch {
    return false;
  }
}
function getUpstreamStreamHeaders(targetUrl) {
  try {
    const hostname = new URL(targetUrl).hostname.toLowerCase();
    const override = dynamicHostHeaderOverrides.get(hostname);
    if (override) {
      return {
        Origin: override.Origin,
        Referer: override.Referer,
        "User-Agent": UPSTREAM_USER_AGENT
      };
    }
    if (isVidSparkCdnUrl(targetUrl) || hostname.endsWith("vidrock.net") || hostname.endsWith("vidrock.to")) {
      return {
        Origin: VIDSPARK_ORIGIN,
        Referer: `${VIDSPARK_ORIGIN}/`,
        "User-Agent": UPSTREAM_USER_AGENT
      };
    }
    if (registeredIptvHosts.has(hostname) || hostname.endsWith("dmcdn.net") || hostname.endsWith("dailymotion.com") || hostname.endsWith("archive.org")) {
      return {
        "User-Agent": UPSTREAM_USER_AGENT
      };
    }
  } catch {
  }
  const playerOrigin = activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN;
  return {
    Origin: playerOrigin,
    Referer: `${playerOrigin}/`,
    "User-Agent": UPSTREAM_USER_AGENT
  };
}
function unwrapTsSegmentIfNeeded(buf) {
  if (buf.byteLength > 24 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) {
    const tsDaIdx = buf.indexOf(Buffer.from("tsDa"));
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
async function prewarmFirstVariantAndSegment(rewrittenMasterM3u8, options) {
  const isBackup = Boolean(options?.isBackup);
  try {
    const proxyLines = rewrittenMasterM3u8.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("/api/hls-proxy?url="));
    if (proxyLines.length === 0) return;
    const isDirectMediaPlaylist = !rewrittenMasterM3u8.includes("#EXT-X-STREAM-INF") && rewrittenMasterM3u8.includes("#EXTINF:");
    const warmSegments = async (segLines) => {
      await Promise.allSettled(
        segLines.map(async (segLine) => {
          const parsedSeg = new URL(segLine, "http://local");
          const segUrl = parsedSeg.searchParams.get("url") || "";
          const segApid = Number(parsedSeg.searchParams.get("apid")) || 0;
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
            let folderPids;
            try {
              folderPids = knownAudioPidsByOriginPath.get(new URL(".", segUrl).href);
            } catch {
              folderPids = void 0;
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
    const parsedProxy = new URL(proxyLines[0], "http://local");
    const variantUrl = parsedProxy.searchParams.get("url") || "";
    const variantApid = Number(parsedProxy.searchParams.get("apid")) || 0;
    if (!variantUrl || !/^https?:\/\//i.test(variantUrl)) return;
    const playlistCacheKey = variantApid > 0 ? `${variantUrl}|apid=${variantApid}` : variantUrl;
    const cachedVariant = m3u8PlaylistCache.get(playlistCacheKey);
    let rewrittenVariant = cachedVariant && Date.now() - cachedVariant.timestamp < cachedVariant.ttlMs ? cachedVariant.content : void 0;
    if (!rewrittenVariant) {
      const vRes = await fetchWithTimeout(
        variantUrl,
        { headers: getUpstreamStreamHeaders(variantUrl) },
        2800
      );
      if (!vRes.ok) return;
      const vText = await vRes.text();
      if (!vText.trimStart().startsWith("#EXTM3U")) return;
      rewrittenVariant = rewriteAndPrioritizeM3u8(vText, variantUrl, variantApid, false);
      cacheM3u8Playlist(playlistCacheKey, rewrittenVariant);
    }
    const firstSegLines = rewrittenVariant.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("/api/hls-proxy?url="));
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
  }
}
async function fetchTmdbServerJson(pathAndQuery) {
  for (const key of TMDB_API_KEYS) {
    const sep = pathAndQuery.includes("?") ? "&" : "?";
    try {
      const r = await fetchWithTimeout(
        `https://api.themoviedb.org/3${pathAndQuery}${sep}api_key=${key}`,
        {},
        6e3
      );
      if (r.ok) {
        return await r.json();
      }
    } catch {
    }
  }
  return null;
}
function getFallbackCatalogUpdates() {
  return {
    syncedAt: Date.now(),
    comingSoon: [
      {
        id: 1260649,
        title: "Jumanji: Open World",
        name: "Jumanji: Open World",
        media_type: "movie",
        catalog_status: "coming-soon",
        catalog_date: "2026-12-25",
        poster_path: "/vaYfhMuwFwsMqyMnu9amtS9hUHE.jpg",
        backdrop_path: "/vaYfhMuwFwsMqyMnu9amtS9hUHE.jpg",
        overview: "The next high-stakes chapter in the Jumanji universe.",
        vote_average: 7.8,
        popularity: 85
      },
      {
        id: 1084244,
        title: "Spider-Man: Brand New Day",
        name: "Spider-Man: Brand New Day",
        media_type: "movie",
        catalog_status: "coming-soon",
        catalog_date: "2026-07-29",
        poster_path: "/5xKG5iB1R2eT3u4N1zL8kY3jE5s.jpg",
        backdrop_path: "/qS40eZ8mYn7eZ4p2d4h3g6k1j.jpg",
        overview: "Peter Parker navigates life in a world that forgot him.",
        vote_average: 8.4,
        popularity: 120
      }
    ],
    newEpisodes: []
  };
}
function getCatalogResults(response, mediaType) {
  if (!Array.isArray(response?.results)) return [];
  return response.results.filter(
    (item) => item && Number.isInteger(Number(item.id)) && Number(item.id) > 0
  ).map((item) => ({ ...item, media_type: mediaType }));
}
function isWithinDateRange(date, from, to) {
  return typeof date === "string" && date >= from && date <= to;
}
function formatCatalogEpisode(episode) {
  const season = Number(episode.season_number);
  const number = Number(episode.episode_number);
  const episodeLabel = Number.isFinite(season) && Number.isFinite(number) ? `S${season} E${number}` : "New episode";
  return episode.name ? `${episodeLabel} \xB7 ${episode.name}` : episodeLabel;
}
async function refreshCatalogUpdates() {
  if (catalogUpdatesRefresh) return catalogUpdatesRefresh;
  catalogUpdatesRefresh = (async () => {
    const now = /* @__PURE__ */ new Date();
    const today = now.toISOString().slice(0, 10);
    const upcomingLimit = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
    const recentLimit = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
    const [upcomingMoviesResponse, upcomingShowsResponse, airingTodayResponse, onTheAirResponse] = await Promise.all([
      fetchTmdbServerJson(`/movie/upcoming?language=en-US&page=1`),
      fetchTmdbServerJson(
        `/discover/tv?first_air_date.gte=${today}&first_air_date.lte=${upcomingLimit}&sort_by=popularity.desc&language=en-US&page=1`
      ),
      fetchTmdbServerJson(`/tv/airing_today?language=en-US&page=1`),
      fetchTmdbServerJson(`/tv/on_the_air?language=en-US&page=1`)
    ]);
    if (!upcomingMoviesResponse && !upcomingShowsResponse && !airingTodayResponse && !onTheAirResponse) {
      if (catalogUpdatesSnapshot) {
        return catalogUpdatesSnapshot;
      }
      const fallback = getFallbackCatalogUpdates();
      catalogUpdatesSnapshot = fallback;
      return fallback;
    }
    const upcomingMovieHorizon = new Date(now.getTime() + 270 * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
    const upcomingCandidates = [
      ...getCatalogResults(upcomingMoviesResponse, "movie").flatMap((item) => {
        const releaseDate = item.release_date;
        if (typeof releaseDate !== "string" || releaseDate <= today || releaseDate > upcomingMovieHorizon) return [];
        if (!item.poster_path && !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        const pop = Number(item.popularity) || 0;
        if (votes < 5 && pop < 15) return [];
        return [{ ...item, catalog_status: "coming-soon", catalog_date: releaseDate }];
      }),
      ...getCatalogResults(upcomingShowsResponse, "tv").flatMap((item) => {
        const firstAirDate = item.first_air_date;
        if (typeof firstAirDate !== "string" || firstAirDate <= today || firstAirDate > upcomingLimit) return [];
        if (!item.poster_path && !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        if (votes < 10 && (Number(item.popularity) || 0) < 12) return [];
        return [{ ...item, catalog_status: "coming-soon", catalog_date: firstAirDate }];
      })
    ];
    const televisionById = /* @__PURE__ */ new Map();
    for (const show of [
      ...getCatalogResults(airingTodayResponse, "tv"),
      ...getCatalogResults(onTheAirResponse, "tv")
    ]) {
      televisionById.set(show.id, show);
    }
    const details = await Promise.all(
      Array.from(televisionById.values()).slice(0, 12).map(async (show) => ({
        show,
        details: await fetchTmdbServerJson(`/tv/${show.id}?language=en-US`)
      }))
    );
    const newEpisodes = [];
    for (const { show, details: tvDetails } of details) {
      if (!tvDetails) continue;
      const lastEpisode = tvDetails.last_episode_to_air;
      if (lastEpisode && isWithinDateRange(lastEpisode.air_date, recentLimit, today)) {
        newEpisodes.push({
          ...show,
          ...tvDetails,
          media_type: "tv",
          catalog_status: "new-episode",
          catalog_date: lastEpisode.air_date,
          catalog_note: formatCatalogEpisode(lastEpisode)
        });
      }
    }
    const verifiedComingSoon = [];
    await Promise.all(
      upcomingCandidates.slice(0, 8).map(async (candidate) => {
        try {
          const mediaType = candidate.media_type === "tv" ? "tv" : "movie";
          const probe = await extractDecryptedVidSrcStreams(
            mediaType,
            String(candidate.id),
            1,
            1
          );
          if (probe.streams.length > 0) {
            newEpisodes.unshift({
              ...candidate,
              catalog_status: "new-episode",
              catalog_date: today,
              catalog_note: "Available Now \xB7 Full HD"
            });
            return;
          }
        } catch {
        }
        verifiedComingSoon.push(candidate);
      })
    );
    const uniqueUpdates = (items) => Array.from(
      new Map(items.map((item) => [`${item.media_type}:${item.id}`, item])).values()
    );
    const snapshot = {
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
function sanitizeIds(imdbId, tmdbId) {
  const numericTmdb = Number(tmdbId);
  const cleanTmdbId = Number.isFinite(numericTmdb) && numericTmdb > 0 && numericTmdb < 9e7 ? String(numericTmdb) : "";
  const trimmedImdb = (imdbId || "").trim();
  const cleanImdbId = /^tt\d{6,10}$/.test(trimmedImdb) && trimmedImdb !== `tt${cleanTmdbId}` && trimmedImdb !== `tt${tmdbId}` && !/^tt9\d{7,}$/.test(trimmedImdb) ? trimmedImdb : "";
  return { cleanImdbId, cleanTmdbId };
}
async function resolveCanonicalIds(params) {
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);
  const cacheKey = `${params.type}|${cleanImdbId}|${cleanTmdbId}|${params.title.toLowerCase().trim()}`;
  const cached = canonicalIdCache.get(cacheKey);
  if (cached) return cached;
  let resolvedTmdbId = cleanTmdbId;
  let resolvedImdbId = cleanImdbId;
  let resolvedType = params.type;
  if (!resolvedTmdbId && resolvedImdbId) {
    const findData = await fetchTmdbServerJson(
      `/find/${encodeURIComponent(resolvedImdbId)}?external_source=imdb_id`
    );
    if (findData) {
      if (params.type === "movie" && findData.movie_results?.[0]?.id) {
        resolvedTmdbId = String(findData.movie_results[0].id);
        resolvedType = "movie";
      } else if (params.type === "tv" && findData.tv_results?.[0]?.id) {
        resolvedTmdbId = String(findData.tv_results[0].id);
        resolvedType = "tv";
      } else if (findData.movie_results?.[0]?.id) {
        resolvedTmdbId = String(findData.movie_results[0].id);
        resolvedType = "movie";
      } else if (findData.tv_results?.[0]?.id) {
        resolvedTmdbId = String(findData.tv_results[0].id);
        resolvedType = "tv";
      }
    }
  }
  const rawTitle = params.title.trim();
  const parenAltMatches = Array.from(rawTitle.matchAll(/\(([^()]{2,80})\)/g)).map((m) => m[1].trim());
  const stripSeasonSuffix = (value) => value.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s*(?:[:\-–—|]\s*)?(?:Season\s*\d+|\d+(?:st|nd|rd|th)\s+Season|Part\s*\d+|Cour\s*\d+|The\s+Final\s+Season).*$/i, "").replace(/\s+/g, " ").trim();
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
    const multiHits = (searchMulti?.results || []).filter(
      (r) => r && (r.media_type === "movie" || r.media_type === "tv") && r.id
    );
    const parenMatchedMulti = multiHits.find((r) => {
      const origT = String(r?.original_title || r?.original_name || "").toLowerCase();
      return origT && parenLowers.some((p) => origT.includes(p) || p.includes(origT));
    });
    const bestMulti = parenMatchedMulti || multiHits[0];
    if (specificHit?.id && bestMulti?.id) {
      const specPop = Number(specificHit.popularity) || 0;
      const multiPop = Number(bestMulti.popularity) || 0;
      if (parenMatchedMulti || specPop < 8 && multiPop >= specPop * 4) {
        resolvedTmdbId = String(bestMulti.id);
        resolvedType = bestMulti.media_type === "tv" ? "tv" : "movie";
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
      resolvedType = bestMulti.media_type === "tv" ? "tv" : "movie";
      break;
    }
  }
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
async function refreshVidSparkKey() {
  if (Date.now() - vidSparkKeyFetchedAt < 5 * 60 * 1e3 && cachedVidSparkKey) {
    return cachedVidSparkKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${VIDSPARK_ORIGIN}/movie/693134`,
      { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedVidSparkKey;
    const html = await htmlRes.text();
    const assetPaths = Array.from(
      /* @__PURE__ */ new Set([
        ...html.match(/\/assets\/main-[^"']+\.js/g) || [],
        ...html.match(/\/assets\/[^"']+\.js/g) || []
      ])
    ).slice(0, 6);
    for (const assetPath of assetPaths) {
      try {
        const jsRes = await fetchWithTimeout(
          `${VIDSPARK_ORIGIN}${assetPath}`,
          { headers: { "User-Agent": UPSTREAM_USER_AGENT, Referer: `${VIDSPARK_ORIGIN}/` } },
          4500
        );
        if (!jsRes.ok) continue;
        const jsText = await jsRes.text();
        const keyMatch = jsText.match(/x-player-key[`"']?\s*[:=]\s*[`"']([a-f0-9]{32,128})[`"']/i) || jsText.match(/[`"']([a-f0-9]{64})[`"']/);
        if (keyMatch?.[1]) {
          cachedVidSparkKey = keyMatch[1];
          vidSparkKeyFetchedAt = Date.now();
          break;
        }
      } catch {
      }
    }
  } catch {
  }
  return cachedVidSparkKey;
}
async function refreshMoviesApiKey() {
  if (Date.now() - moviesApiKeyFetchedAt < 5 * 60 * 1e3 && cachedMoviesApiKey) {
    return cachedMoviesApiKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${MOVIESAPI_ORIGIN}/movie/360814`,
      { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedMoviesApiKey;
    const html = await htmlRes.text();
    const jsMatch = html.match(/\/assets\/[^"']+\.js/);
    if (!jsMatch) return cachedMoviesApiKey;
    const jsRes = await fetchWithTimeout(
      `${MOVIESAPI_ORIGIN}${jsMatch[0]}`,
      { headers: { "User-Agent": UPSTREAM_USER_AGENT, Referer: `${MOVIESAPI_ORIGIN}/` } },
      4500
    );
    if (!jsRes.ok) return cachedMoviesApiKey;
    const jsText = await jsRes.text();
    const keyMatch = jsText.match(/x-player-key[`"']?\s*[:=]\s*[`"']([a-f0-9]{32,128})[`"']/i) || jsText.match(/[`"']([a-f0-9]{64})[`"']/);
    if (keyMatch?.[1]) {
      cachedMoviesApiKey = keyMatch[1];
      moviesApiKeyFetchedAt = Date.now();
    }
  } catch {
  }
  return cachedMoviesApiKey;
}
function normalizeSubtitleLangCode(label) {
  const lower = (label || "").trim().toLowerCase();
  if (!lower) return "en";
  if (lower.includes("english") || lower === "eng" || lower === "en" || lower.startsWith("en-")) return "en";
  if (lower.includes("hindi") || lower === "hin" || lower === "hi") return "hi";
  if (lower.includes("urdu") || lower === "urd" || lower === "ur") return "ur";
  if (lower.includes("spanish") || lower.includes("espa\xF1ol") || lower === "spa" || lower === "es" || lower.startsWith("es-")) return "es";
  if (lower.includes("french") || lower.includes("fran\xE7ais") || lower === "fre" || lower === "fra" || lower === "fr" || lower.startsWith("fr-")) return "fr";
  if (lower.includes("arabic") || lower === "ara" || lower === "ar") return "ar";
  if (lower.includes("japanese") || lower === "jpn" || lower === "ja") return "ja";
  if (lower.includes("korean") || lower === "kor" || lower === "ko") return "ko";
  if (lower.includes("german") || lower === "ger" || lower === "deu" || lower === "de") return "de";
  if (lower.includes("portuguese") || lower === "por" || lower === "pt" || lower.startsWith("pt-")) return "pt";
  if (lower.includes("italian") || lower === "ita" || lower === "it") return "it";
  if (lower.includes("bengali") || lower.includes("bangla") || lower === "ben" || lower === "bn") return "bn";
  if (lower.includes("turkish") || lower === "tur" || lower === "tr") return "tr";
  if (lower.includes("indonesian") || lower === "ind" || lower === "id") return "id";
  if (lower.includes("russian") || lower === "rus" || lower === "ru") return "ru";
  if (lower.includes("chinese") || lower.includes("mandarin") || lower.includes("cantonese") || lower === "chi" || lower === "zho" || lower === "cmn" || lower === "yue" || lower.startsWith("zh")) return "zh";
  if (lower.includes("tamil") || lower === "tam" || lower === "ta") return "ta";
  if (lower.includes("telugu") || lower === "tel" || lower === "te") return "te";
  if (lower.includes("malayalam") || lower === "mal" || lower === "ml") return "ml";
  if (lower.includes("kannada") || lower === "kan" || lower === "kn") return "kn";
  if (lower.includes("marathi") || lower === "mar" || lower === "mr") return "mr";
  if (lower.includes("punjabi") || lower === "pan" || lower === "pa") return "pa";
  if (lower.includes("gujarati") || lower === "guj" || lower === "gu") return "gu";
  if (lower.includes("thai") || lower === "tha" || lower === "th") return "th";
  if (lower.includes("vietnamese") || lower === "vie" || lower === "vi") return "vi";
  if (lower.includes("persian") || lower.includes("farsi") || lower === "fas" || lower === "per" || lower === "fa") return "fa";
  if (lower.includes("polish") || lower === "pol" || lower === "pl") return "pl";
  if (lower.includes("dutch") || lower === "nld" || lower === "dut" || lower === "nl") return "nl";
  if (lower.includes("swedish") || lower === "swe" || lower === "sv") return "sv";
  if (lower.includes("norwegian") || lower === "nor" || lower === "no") return "no";
  if (lower.includes("danish") || lower === "dan" || lower === "da") return "da";
  if (lower.includes("finnish") || lower === "fin" || lower === "fi") return "fi";
  if (lower.includes("greek") || lower === "ell" || lower === "gre" || lower === "el") return "el";
  if (lower.includes("czech") || lower === "ces" || lower === "cze" || lower === "cs") return "cs";
  if (lower.includes("hungarian") || lower === "hun" || lower === "hu") return "hu";
  if (lower.includes("romanian") || lower === "ron" || lower === "rum" || lower === "ro") return "ro";
  if (lower.includes("ukrainian") || lower === "ukr" || lower === "uk") return "uk";
  if (lower.includes("hebrew") || lower === "heb" || lower === "he" || lower === "iw") return "he";
  if (lower.includes("malay") || lower === "msa" || lower === "may" || lower === "ms") return "ms";
  if (lower.includes("filipino") || lower.includes("tagalog") || lower === "fil" || lower === "tgl" || lower === "tl") return "tl";
  if (lower.includes("swahili") || lower === "swa" || lower === "sw") return "sw";
  if (lower.includes("burmese") || lower === "mya" || lower === "bur" || lower === "my") return "my";
  if (lower.includes("khmer") || lower === "khm" || lower === "km") return "km";
  if (lower.includes("nepali") || lower === "nep" || lower === "ne") return "ne";
  if (lower.includes("sinhala") || lower === "sin" || lower === "si") return "si";
  if (lower.includes("pashto") || lower === "pus" || lower === "ps") return "ps";
  if (lower.includes("kurdish") || lower === "kur" || lower === "ckb" || lower === "kmr" || lower === "ku") return "ku";
  return lower.slice(0, 2) || "en";
}
var vidSparkQueueChain = Promise.resolve();
var lastVidSparkRequestAt = 0;
function enqueueVidSparkFetch(url, options, timeoutMs = 4e3) {
  const run = async () => {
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
    () => void 0,
    () => void 0
  );
  return next;
}
var vidSparkCooldownUntil = 0;
async function fetchVidSparkSource(type, tmdbId, season, episode, sourceName) {
  if (Date.now() < vidSparkCooldownUntil) {
    return null;
  }
  const pathPart = type === "tv" ? `/api/vidora/v1/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}?source=${sourceName}` : `/api/vidora/v1/movie/${encodeURIComponent(tmdbId)}?source=${sourceName}`;
  const url = `${VIDSPARK_ORIGIN}${pathPart}`;
  const doRequest = async (key) => enqueueVidSparkFetch(
    url,
    {
      headers: {
        "User-Agent": UPSTREAM_USER_AGENT,
        Referer: `${VIDSPARK_ORIGIN}/`,
        Origin: VIDSPARK_ORIGIN,
        "x-player-key": key
      }
    },
    2600
  );
  try {
    let res = await doRequest(cachedVidSparkKey);
    if (res.status === 429) {
      vidSparkCooldownUntil = Date.now() + 3e4;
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
    const data = await res.json();
    return data?.result ? data : null;
  } catch {
    vidSparkCooldownUntil = Date.now() + 5 * 60 * 1e3;
    return null;
  }
}
async function fetchOpenSubtitlesTracks(type, imdbId, season, episode) {
  if (!/^tt\d{6,10}$/.test(imdbId)) return [];
  try {
    const endpoint = type === "tv" ? `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json` : `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`;
    const res = await fetchWithTimeout(endpoint, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 4500);
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data?.subtitles) ? data.subtitles : [];
    const langLabels = {
      eng: "English",
      hin: "Hindi",
      urd: "Urdu",
      spa: "Spanish",
      fre: "French",
      ara: "Arabic",
      ger: "German",
      jpn: "Japanese",
      kor: "Korean",
      por: "Portuguese",
      tur: "Turkish",
      ind: "Indonesian",
      ben: "Bengali",
      ita: "Italian",
      rus: "Russian"
    };
    const out = [];
    const seenLangs = /* @__PURE__ */ new Set();
    const preferredOrder = ["eng", "hin", "urd", "spa", "fre", "ara", "kor", "jpn", "ger", "por"];
    const sorted = [...items].sort((a, b) => {
      const ai = preferredOrder.indexOf(String(a.lang || "").toLowerCase());
      const bi = preferredOrder.indexOf(String(b.lang || "").toLowerCase());
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
    for (const item of sorted) {
      if (!item?.url || !/^https?:\/\//i.test(item.url)) continue;
      const rawLang = String(item.lang || "eng").toLowerCase();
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
async function extractVidSparkStreams(type, tmdbId, season, episode) {
  if (!/^\d{1,9}$/.test(tmdbId)) {
    return { streams: [], tracks: [] };
  }
  const rawCacheKey = `vs:${type}:${tmdbId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1e3) {
    return { streams: cachedRaw.streams, tracks: cachedRaw.tracks };
  }
  const [w7dn, vjej] = await Promise.all([
    fetchVidSparkSource(type, tmdbId, season, episode, "w7dn"),
    fetchVidSparkSource(type, tmdbId, season, episode, "vjej")
  ]);
  const streams = [];
  const collectRespStreams = (resp) => {
    const fallbackWrapped = [];
    for (const src of resp?.sources || []) {
      if (typeof src?.url === "string" && /^https?:\/\//i.test(src.url)) {
        if (src.url.includes("/dash-mpd")) continue;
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
  const tracks = [];
  const seenLabels = /* @__PURE__ */ new Set();
  const collectTracks = (list) => {
    for (const t of list || []) {
      if (!t?.file || !/^https?:\/\//i.test(t.file)) continue;
      const label = String(t.label || "English").trim();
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
function decryptVidRockUrl(encrypted) {
  try {
    let b64 = encrypted.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const buf = Buffer.from(b64, "base64");
    if (buf.length <= 28) return "";
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(buf.length - 16);
    const ciphertext = buf.subarray(12, buf.length - 16);
    const keyBuf = Buffer.from(cachedVidRockKey, "hex");
    if (keyBuf.length !== 32) return "";
    const decipher = createDecipheriv("aes-256-gcm", keyBuf, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8").trim();
  } catch {
    return "";
  }
}
async function refreshVidRockKey() {
  if (Date.now() - vidRockKeyFetchedAt < 10 * 60 * 1e3 && cachedVidRockKey) {
    return cachedVidRockKey;
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `${VIDROCK_ORIGIN}/movie/693134`,
      { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
      3500
    );
    if (!htmlRes.ok) return cachedVidRockKey;
    const html = await htmlRes.text();
    const assetPaths = Array.from(new Set(html.match(/\/assets\/[^"']+\.js/g) || [])).slice(0, 5);
    for (const assetPath of assetPaths) {
      const jsRes = await fetchWithTimeout(
        `${VIDROCK_ORIGIN}${assetPath}`,
        { headers: { "User-Agent": UPSTREAM_USER_AGENT, Referer: `${VIDROCK_ORIGIN}/` } },
        4e3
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
  }
  return cachedVidRockKey;
}
var vidRockResultCache = /* @__PURE__ */ new Map();
async function extractVidRockStreams(params) {
  const { type, tmdbId, season, episode, originalLanguageCode, category } = params;
  if (!/^\d{1,9}$/.test(tmdbId)) {
    return { streams: [], dubTracks: [] };
  }
  const cacheKey = `vr:v3:${type}:${category || ""}:${tmdbId}:${season}:${episode}`;
  const cached = vidRockResultCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 20 * 60 * 1e3) {
    return {
      streams: cached.streams,
      dubTracks: cached.dubTracks,
      sourceTags: cached.sourceTags,
      verifiedMeta: cached.verifiedMeta
    };
  }
  const apiUrl = type === "tv" ? `${VIDROCK_ORIGIN}/api/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}` : `${VIDROCK_ORIGIN}/api/movie/${encodeURIComponent(tmdbId)}`;
  try {
    const fetchVrApi = async (timeoutMs) => fetchWithTimeout(
      apiUrl,
      {
        headers: {
          Origin: VIDROCK_ORIGIN,
          Referer: `${VIDROCK_ORIGIN}/`,
          "User-Agent": UPSTREAM_USER_AGENT,
          Accept: "application/json"
        }
      },
      timeoutMs
    );
    let res = await fetchVrApi(2400).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) {
      res = await fetchVrApi(3200).catch(() => null);
    }
    if (!res || !res.ok) return { streams: [], dubTracks: [] };
    const json = await res.json().catch(() => null);
    if (!json || typeof json !== "object") return { streams: [], dubTracks: [] };
    const decryptedEntries = [];
    let anyDecryptFailed = false;
    for (const [server, entry] of Object.entries(json)) {
      if (!entry || typeof entry.url !== "string" || !entry.url) continue;
      const dec = decryptVidRockUrl(entry.url);
      if (!dec) {
        anyDecryptFailed = true;
        continue;
      }
      if (isPublicHttpUrl(dec) && !isPreviewOrShortClipUrl(dec)) {
        decryptedEntries.push({
          server,
          url: dec,
          rawLang: String(entry.language || "").trim()
        });
      }
    }
    if (decryptedEntries.length === 0 && anyDecryptFailed) {
      await refreshVidRockKey();
      for (const [server, entry] of Object.entries(json)) {
        if (!entry || typeof entry.url !== "string" || !entry.url) continue;
        const dec = decryptVidRockUrl(entry.url);
        if (dec && isPublicHttpUrl(dec) && !isPreviewOrShortClipUrl(dec)) {
          decryptedEntries.push({
            server,
            url: dec,
            rawLang: String(entry.language || "").trim()
          });
        }
      }
    }
    if (decryptedEntries.length === 0) return { streams: [], dubTracks: [] };
    for (const entry of decryptedEntries) {
      registerVidSparkHost(entry.url);
      registerHostHeaderOverride(entry.url, VIDROCK_ORIGIN, `${VIDROCK_ORIGIN}/`);
    }
    const origMeta = findDubLangMeta(originalLanguageCode);
    const neutralMeta = { code: "und", name: "Source Audio", nativeName: "Default" };
    const verified = [];
    let softCutoffTimer = null;
    let resolveRace = null;
    const raceGate = new Promise((resolve) => {
      resolveRace = resolve;
    });
    const armCutoff = (delayMs) => {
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
          if (!text.trimStart().startsWith("#EXTM3U")) return;
          const playlistStats = sumM3u8DurationSeconds(text);
          const isMaster = playlistStats.isMaster;
          let finalDurationSec = playlistStats.durationSec;
          let finalHasEndlist = playlistStats.hasEndlist;
          let rawChildForProbe = "";
          let rawChildUrlForProbe = "";
          if (!isMaster) {
            if (!isVodDurationValid(type, category, playlistStats.durationSec, playlistStats.hasEndlist)) {
              return;
            }
          } else {
            const masterLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const firstVarRel = masterLines.find((l) => !l.startsWith("#"));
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
                  if (childText.trimStart().startsWith("#EXTM3U")) {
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
              }
            }
          }
          const hasPoisonedLeadSegments = async (mediaM3u8, baseUrl) => {
            if (!/(?:tiktokcdn\.com|ngcloud\.app|planetaryodyssey\.xyz)/i.test(`${baseUrl}
${mediaM3u8}`)) {
              return false;
            }
            const segLines = mediaM3u8.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(0, 3);
            const probeResults = await Promise.all(
              segLines.map(async (segLine) => {
                try {
                  const segUrl = new URL(segLine, baseUrl).href;
                  const probeRes = await fetchWithTimeout(
                    segUrl,
                    { headers: { ...getUpstreamStreamHeaders(segUrl), Range: "bytes=0-511" } },
                    1600
                  );
                  if (!probeRes.ok && probeRes.status !== 206) return true;
                  const rangeHeader = probeRes.headers.get("content-range") || "";
                  const totalMatch = rangeHeader.match(/\/(\d+)\s*$/);
                  const knownTotal = totalMatch ? Number(totalMatch[1]) : void 0;
                  const probeBuf = Buffer.from(await probeRes.arrayBuffer());
                  return isPoisonedDummySegment(probeBuf, probeRes.headers.get("content-type") || "", knownTotal);
                } catch {
                  return true;
                }
              })
            );
            return probeResults.some(Boolean);
          };
          if (isMaster) {
            if (rawChildForProbe && await hasPoisonedLeadSegments(rawChildForProbe, rawChildUrlForProbe)) {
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
          let hostGroup = "other";
          try {
            const parts = new URL(entry.url).hostname.toLowerCase().split(".");
            hostGroup = parts.slice(-2).join(".");
          } catch {
          }
          const safeInitial = resolveTrackLangSafely({
            rawLang: entry.rawLang,
            tsPidCount: 0,
            originalLanguageCode
          });
          const langMeta = safeInitial.code === "und" ? neutralMeta : findDubLangMeta(safeInitial.code, neutralMeta);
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
        }
      })
    );
    await Promise.race([probeTasks, raceGate]);
    if (softCutoffTimer) {
      clearTimeout(softCutoffTimer);
      softCutoffTimer = null;
    }
    if (verified.length === 0) return { streams: [], dubTracks: [] };
    const serverOrderRank = (s) => {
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
    const orderedStreams = [];
    const dubTracks = [];
    const sourceTags = {};
    for (const v of sortedVerified) {
      sourceTags[v.url] = v.sourceTag;
    }
    const masterProbePromises = sortedVerified.filter((v) => v.isMaster).map(async (v) => {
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
            label: `${ar.languageName} \xB7 ${ar.label}`,
            sourceType: "hls-audio",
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
            rawLang: "",
            tsPidLang: p.lang,
            tsPidCount: tsPids.length,
            originalLanguageCode
          });
          const pidMeta = safePid.code === "und" ? { code: "und", name: `Audio PID ${p.pid}`, nativeName: "Default" } : findDubLangMeta(safePid.code, neutralMeta);
          const isOrig2 = safePid.isOriginal;
          dubTracks.push({
            id: `vr-pid:${v.server.toLowerCase()}:${p.pid}:${pidMeta.code}`,
            lang: pidMeta.code,
            languageName: pidMeta.name,
            nativeName: pidMeta.nativeName,
            label: isOrig2 ? `${pidMeta.name} (Original \xB7 ${v.maxHeight >= 1080 ? "1080p" : "HD"} HLS)` : `${pidMeta.name} (${pidMeta.nativeName}) \xB7 Dubbed`,
            sourceType: "hls-dub",
            streamUrl: `/api/hls-proxy?url=${encodeURIComponent(v.url)}&apid=${p.pid}`,
            isOriginal: isOrig2,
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
      const effectiveMeta = safeSingle.code === "und" ? neutralMeta : findDubLangMeta(safeSingle.code, v.langMeta);
      const isOrig = safeSingle.isOriginal;
      const qualTag = v.maxHeight >= 2160 ? "4K" : v.maxHeight >= 1080 ? "1080p" : v.maxHeight >= 720 ? "720p" : "HD";
      dubTracks.push({
        id: `vr:${effectiveMeta.code}:${v.server.toLowerCase()}`,
        lang: effectiveMeta.code,
        languageName: effectiveMeta.name,
        nativeName: effectiveMeta.nativeName,
        label: isOrig ? `${effectiveMeta.name} (Original \xB7 ${qualTag} HLS)` : effectiveMeta.code === "und" ? `Source Stream (${qualTag} HLS)` : `${effectiveMeta.name} (${effectiveMeta.nativeName}) \xB7 ${qualTag} Dub`,
        sourceType: "hls-dub",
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
    const groupedByLangHost = /* @__PURE__ */ new Map();
    for (const v of sortedVerified) {
      if (v.isMaster) continue;
      const gKey = `${v.langMeta.code}|${v.hostGroup}`;
      const list = groupedByLangHost.get(gKey) || [];
      list.push(v);
      groupedByLangHost.set(gKey, list);
    }
    const groupProbePromises = Array.from(groupedByLangHost.entries()).map(async ([gKey, group]) => {
      const variants = group.filter((g) => g.maxHeight > 0).map((g) => ({
        height: g.maxHeight,
        width: Math.round(g.maxHeight * 16 / 9),
        bandwidth: g.maxHeight * 3500,
        url: g.url
      }));
      const primary = group[0];
      const primaryProxied = variants.length > 1 ? buildAdaptiveMasterProxyUrl(variants, primary.url) : `/api/hls-proxy?url=${encodeURIComponent(primary.url)}`;
      const isOrigOrEn = primary.langMeta.code === originalLanguageCode || primary.langMeta.code === "en";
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
            label: `${ar.languageName} \xB7 ${ar.label}`,
            sourceType: "hls-audio",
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
            rawLang: "",
            tsPidLang: p.lang,
            tsPidCount: tsPids.length,
            originalLanguageCode
          });
          const pidMeta = safePid.code === "und" ? { code: "und", name: `Audio PID ${p.pid}`, nativeName: "Default" } : findDubLangMeta(safePid.code, neutralMeta);
          const pidProxied = variants.length > 1 ? buildAdaptiveMasterProxyUrl(variants, primary.url, p.pid) : `/api/hls-proxy?url=${encodeURIComponent(primary.url)}&apid=${p.pid}`;
          const isOrig2 = safePid.isOriginal;
          dubTracks.push({
            id: `vr-pid:${gKey}:${p.pid}:${pidMeta.code}`,
            lang: pidMeta.code,
            languageName: pidMeta.name,
            nativeName: pidMeta.nativeName,
            label: isOrig2 ? `${pidMeta.name} (Original \xB7 HD HLS)` : `${pidMeta.name} (${pidMeta.nativeName}) \xB7 Dubbed`,
            sourceType: "hls-dub",
            streamUrl: pidProxied,
            isOriginal: isOrig2,
            provider: "Multi-Audio HLS"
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
      const effectiveMeta = safeGroupLang.code === "und" ? neutralMeta : findDubLangMeta(safeGroupLang.code, primary.langMeta);
      const isOrig = safeGroupLang.isOriginal;
      dubTracks.push({
        id: `vr:${effectiveMeta.code}:${primary.server.toLowerCase()}`,
        lang: effectiveMeta.code,
        languageName: effectiveMeta.name,
        nativeName: effectiveMeta.nativeName,
        label: isOrig ? `${effectiveMeta.name} (Original \xB7 HD HLS)` : effectiveMeta.code === "und" ? "Source Stream (HD HLS)" : `${effectiveMeta.name} (${effectiveMeta.nativeName}) \xB7 Dubbed`,
        sourceType: "hls-dub",
        streamUrl: primaryProxied,
        isOriginal: isOrig,
        provider: `VidRock (${group.map((g) => g.server).join("/")})`
      });
    });
    const groupedByLangOnly = /* @__PURE__ */ new Map();
    for (const v of sortedVerified) {
      if (v.isMaster || v.maxHeight <= 0 || v.langMeta.code === "und") continue;
      const lList = groupedByLangOnly.get(v.langMeta.code) || [];
      lList.push(v);
      groupedByLangOnly.set(v.langMeta.code, lList);
    }
    await Promise.race([
      Promise.all([...masterProbePromises, ...groupProbePromises]),
      new Promise((r) => setTimeout(r, 2200))
    ]);
    for (const [langCode, langGroup] of groupedByLangOnly.entries()) {
      const langVariants = getDistinctHlsVariants(
        langGroup.map((g) => ({
          height: g.maxHeight,
          width: Math.round(g.maxHeight * 16 / 9),
          bandwidth: g.maxHeight >= 2160 ? 145e5 : g.maxHeight >= 1080 ? 52e5 : g.maxHeight * 3500,
          url: g.url
        }))
      );
      if (langVariants.length >= 2) {
        const adaptiveUrl = buildAdaptiveMasterProxyUrl(langVariants, langGroup[0].url);
        const existingDubIdx = dubTracks.findIndex(
          (d) => d.lang === langCode && d.sourceType === "hls-dub" && d.provider?.startsWith("VidRock")
        );
        if (existingDubIdx >= 0 && !dubTracks[existingDubIdx].streamUrl?.startsWith("/api/hls-master")) {
          dubTracks[existingDubIdx] = {
            ...dubTracks[existingDubIdx],
            streamUrl: adaptiveUrl
          };
        }
      }
    }
    const verifiedMeta = {};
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
var vidsrcOutageUntil = 0;
async function extractDecryptedVidSrcStreams(type, streamId, season, episode) {
  if (!streamId || streamId === "undefined" || streamId === "null") {
    return { streams: [] };
  }
  const rawCacheKey = `vsembed:${type}:${streamId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1e3) {
    return { streams: cachedRaw.streams, backdrop: cachedRaw.backdrop };
  }
  if (Date.now() < vidsrcOutageUntil) {
    return { streams: [] };
  }
  try {
    const vsPath = type === "movie" ? `/vs_src.php?type=movie&id=${encodeURIComponent(streamId)}` : `/vs_src.php?type=tv&id=${encodeURIComponent(streamId)}&season=${season}&episode=${episode}`;
    const vsHeaders = {
      Referer: "https://vsembed.ru/",
      "User-Agent": UPSTREAM_USER_AGENT
    };
    const r1 = await enqueueVsembedFetch(`https://vsembed.ru${vsPath}`, { headers: vsHeaders }, 2e3);
    if (r1.status === 429 || r1.status >= 500) {
      vidsrcOutageUntil = Date.now() + 2 * 60 * 1e3;
      return { streams: [] };
    }
    if (!r1.ok) return { streams: [] };
    const j1 = await r1.json();
    if (!j1?.src) return { streams: [] };
    const landingUrl = j1.src;
    const origin = new URL(landingUrl).origin;
    activePlayerOrigin = origin;
    let r2;
    try {
      r2 = await fetchWithTimeout(
        landingUrl,
        {
          headers: {
            Referer: "https://vsembed.ru/",
            "User-Agent": UPSTREAM_USER_AGENT
          }
        },
        2200
      );
    } catch {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1e3;
      return { streams: [] };
    }
    if (r2.status >= 500 || r2.status === 429) {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1e3;
      return { streams: [] };
    }
    if (!r2.ok) return { streams: [] };
    const landingHtml = await r2.text();
    const playerUrlMatch = landingHtml.match(/"playerUrl":"([^"]+)"/);
    if (!playerUrlMatch) return { streams: [] };
    const playerUrl = origin + playerUrlMatch[1].replace(/\\u0026/g, "&");
    const r3 = await fetchWithTimeout(
      playerUrl,
      {
        headers: {
          Referer: landingUrl,
          "User-Agent": UPSTREAM_USER_AGENT
        }
      },
      2500
    );
    if (!r3.ok) return { streams: [] };
    const playerHtml = await r3.text();
    const cfgMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{[^;]+\});/);
    if (!cfgMatch) return { streams: [] };
    const cfg = JSON.parse(cfgMatch[1]);
    const baseApi = cfg.api || (cfg.streamBase ? `${cfg.streamBase}&season=${cfg.season || season}&episode=${cfg.episode || episode}&stream_urls` : void 0);
    if (!baseApi || !cfg.apiToken) {
      vidsrcOutageUntil = Date.now() + 5 * 60 * 1e3;
      return { streams: [] };
    }
    const apiUrl = `${baseApi}${baseApi.includes("?") ? "&" : "?"}api_token=${encodeURIComponent(cfg.apiToken)}`;
    const apiRes = await fetchWithTimeout(
      apiUrl,
      {
        headers: {
          Referer: `${origin}/`,
          Origin: origin,
          "User-Agent": UPSTREAM_USER_AGENT,
          Accept: "application/json"
        }
      },
      2800
    );
    if (!apiRes.ok) return { streams: [] };
    const apiJson = await apiRes.json();
    if (!apiJson?.data || String(apiJson.status_code) === "404") {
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
    if (typeof apiJson.data.stream_urls === "string" && apiJson.vs) {
      const cacheKey = String(apiJson.vs.w || apiJson.vs.wasm_url || "default");
      let mod = wasmModuleCache.get(cacheKey);
      if (!mod) {
        let wasmBytes = null;
        if (apiJson.vs.wasm) {
          wasmBytes = Buffer.from(apiJson.vs.wasm, "base64");
        } else if (apiJson.vs.wasm_url) {
          const wr = await fetchWithTimeout(apiJson.vs.wasm_url, {}, 4e3);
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
        const ex = inst.exports;
        const enc = Buffer.from(apiJson.data.stream_urls, "base64");
        const ptr = ex.alloc(enc.length);
        new Uint8Array(ex.memory.buffer, ptr, enc.length).set(enc);
        const outLen = ex.decrypt(ptr, enc.length);
        const decryptedText = new TextDecoder().decode(
          new Uint8Array(ex.memory.buffer, ptr + 12, outLen)
        );
        const streams = decryptedText.split("\n").map((s) => s.trim()).filter(Boolean);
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
var moviesApiCooldownUntil = 0;
async function extractMoviesApiStreams(type, tmdbId, season, episode) {
  if (!/^\d{1,9}$/.test(tmdbId) || Date.now() < moviesApiCooldownUntil) {
    return { streams: [], tracks: [] };
  }
  const rawCacheKey = `ma:${type}:${tmdbId}:${season}:${episode}`;
  const cachedRaw = rawVidSrcCache.get(rawCacheKey);
  if (cachedRaw && Date.now() - cachedRaw.timestamp < 2 * 60 * 60 * 1e3) {
    return { streams: cachedRaw.streams, tracks: cachedRaw.tracks };
  }
  const streamPath = type === "tv" ? `/api/vidora/v1/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}` : `/api/vidora/v1/movie/${encodeURIComponent(tmdbId)}`;
  const subPath = type === "tv" ? `/api/vidora/v1/subtitles/tv/${encodeURIComponent(tmdbId)}/${season}/${episode}` : `/api/vidora/v1/subtitles/movie/${encodeURIComponent(tmdbId)}`;
  const doFetch = async (url, key2) => fetchWithTimeout(
    url,
    {
      headers: {
        Origin: MOVIESAPI_ORIGIN,
        Referer: `${MOVIESAPI_ORIGIN}/`,
        "x-player-key": key2,
        "User-Agent": UPSTREAM_USER_AGENT
      }
    },
    2400
  );
  let key = cachedMoviesApiKey || await refreshMoviesApiKey();
  let streamFailedNet = false;
  const [streamResInitial, subRes] = await Promise.all([
    doFetch(`${MOVIESAPI_ORIGIN}${streamPath}`, key).catch(() => {
      streamFailedNet = true;
      return null;
    }),
    doFetch(`${MOVIESAPI_ORIGIN}${subPath}`, key).catch(() => null)
  ]);
  if (streamFailedNet) {
    moviesApiCooldownUntil = Date.now() + 5 * 60 * 1e3;
    return { streams: [], tracks: [] };
  }
  let streamRes = streamResInitial;
  if (streamRes && (streamRes.status === 401 || streamRes.status === 403)) {
    moviesApiKeyFetchedAt = 0;
    key = await refreshMoviesApiKey();
    streamRes = await doFetch(`${MOVIESAPI_ORIGIN}${streamPath}`, key).catch(() => null);
  }
  const streams = [];
  if (streamRes && streamRes.ok) {
    const json = await streamRes.json().catch(() => null);
    for (const src of json?.sources || []) {
      if (typeof src?.url === "string" && /^https?:\/\//i.test(src.url)) {
        registerHostHeaderOverride(src.url, MOVIESAPI_ORIGIN, `${MOVIESAPI_ORIGIN}/`);
        if (!streams.includes(src.url)) {
          streams.push(src.url);
        }
      }
    }
  }
  const tracks = [];
  const seenLabels = /* @__PURE__ */ new Set();
  if (subRes && subRes.ok) {
    const subJson = await subRes.json().catch(() => null);
    for (const t of subJson?.tracks || []) {
      if (!t?.src) continue;
      const absSub = t.src.startsWith("http") ? t.src : `${MOVIESAPI_ORIGIN}/api/vidora/${t.src.replace(/^\/+/, "")}`;
      const label = String(t.label || t.languageName || t.language || "English").trim();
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
var SERIAL_STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "part",
  "movie",
  "season",
  "episode",
  "full",
  "hindi",
  "urdu",
  "drama",
  "series",
  "show"
]);
var EDITION_OR_LANG_TOKENS = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "of",
  "in",
  "on",
  "at",
  "to",
  "and",
  "for",
  "with",
  "or",
  "movie",
  "film",
  "series",
  "show",
  "drama",
  "anime",
  "season",
  "episode",
  "ep",
  "part",
  "pt",
  "chapter",
  "vol",
  "volume",
  "full",
  "complete",
  "official",
  "hd",
  "fhd",
  "uhd",
  "4k",
  "1080p",
  "720p",
  "480p",
  "360p",
  "mp4",
  "hls",
  "sub",
  "subbed",
  "dub",
  "dubbed",
  "dual",
  "multi",
  "audio",
  "original",
  "uncut",
  "extended",
  "remastered",
  "remaster",
  "special",
  "edition",
  "version",
  "vf",
  "vostfr",
  "latino",
  "castellano",
  "dublado",
  "deutsch",
  "hindi",
  "urdu",
  "english",
  "tamil",
  "telugu",
  "kannada",
  "malayalam",
  "marathi",
  "bengali",
  "punjabi",
  "french",
  "spanish",
  "german",
  "portuguese",
  "italian",
  "arabic",
  "turkish",
  "japanese",
  "korean",
  "russian",
  "indonesian",
  "hin",
  "eng",
  "urd",
  "tam",
  "tel",
  "cinema",
  "theatrical",
  "ary",
  "films",
  "pakistani",
  "bollywood",
  "telefilm",
  "eid"
]);
function normalizeStrictMatchWords(text) {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/c\.?\s*i\.?\s*d\.?/gi, "cid").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\b(?:s\d{1,2}e\d{1,3}|s\d{1,2}|e\d{1,3}|19\d{2}|20\d{2})\b/g, " ").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !EDITION_OR_LANG_TOKENS.has(w));
}
function isStrictTitleMatch(targetTitle, candidateTitle, alternateTitles = []) {
  const candWords = normalizeStrictMatchWords(candidateTitle);
  if (candWords.length === 0) return false;
  const candSet = new Set(candWords);
  const candidatesToCompare = Array.from(/* @__PURE__ */ new Set([targetTitle, ...alternateTitles])).filter(Boolean);
  for (const t of candidatesToCompare) {
    const targetWords = normalizeStrictMatchWords(t);
    if (targetWords.length === 0) continue;
    const allPresent = targetWords.every((w) => candSet.has(w));
    if (!allPresent) continue;
    const targetSet = new Set(targetWords);
    const extraWords = candWords.filter((w) => !targetSet.has(w));
    const maxExtra = targetWords.length <= 2 ? 0 : 1;
    if (extraWords.length <= maxExtra) {
      return true;
    }
  }
  return false;
}
var tmdbEpisodeAirCache = /* @__PURE__ */ new Map();
async function checkTmdbEpisodeAirStatus(type, tmdbId, season, episode) {
  if (type !== "tv" || !/^\d{1,9}$/.test(tmdbId)) {
    return { isUnaired: false };
  }
  const cacheKey = `air:${tmdbId}:${season}:${episode}`;
  const cached = tmdbEpisodeAirCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1e3) {
    return { isUnaired: cached.isUnaired, airDate: cached.airDate };
  }
  try {
    const sData = await fetchTmdbServerJson(`/tv/${tmdbId}/season/${season}`);
    const todayStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const episodes = Array.isArray(sData?.episodes) ? sData.episodes : [];
    const ep = episodes.find((e) => Number(e?.episode_number) === episode);
    const epAir = typeof ep?.air_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ep.air_date) ? ep.air_date : void 0;
    const seasonAir = typeof sData?.air_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sData.air_date) ? sData.air_date : void 0;
    const effectiveAir = epAir || seasonAir;
    const isUnaired = Boolean(
      epAir && epAir > todayStr || !ep && episodes.length > 0 && episode > episodes.length && seasonAir && seasonAir > todayStr
    );
    const out = { isUnaired, airDate: effectiveAir };
    tmdbEpisodeAirCache.set(cacheKey, { ...out, timestamp: Date.now() });
    return out;
  } catch {
    return { isUnaired: false };
  }
}
function normalizeSearchTokens(text) {
  return text.toLowerCase().replace(/c\.?\s*i\.?\s*d\.?/gi, "cid").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !SERIAL_STOP_WORDS.has(w));
}
function getTitleAliasQueries(title, type, episode) {
  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
  const lower = cleanTitle.toLowerCase();
  const dmQueries = [];
  const archiveQueries = [];
  const matchKeywords = [...normalizeSearchTokens(cleanTitle)];
  if (/^c\.?\s*i\.?\s*d\.?$/i.test(cleanTitle)) {
    dmQueries.push(`CID Episode ${episode}`, "CID latest episode 2024", "CID Hindi full episode");
    archiveQueries.push('"CID" abhijeet daya', '"CID" sony tv');
    matchKeywords.push("cid", "abhijeet", "daya", "pradyuman");
  } else if (/taarak\s*mehta|tarak\s*mehta|tmkoc/i.test(lower)) {
    dmQueries.push(`Taarak Mehta Ka Ooltah Chashmah Episode ${episode}`, "Tarak Mehta Ka Ulta Chashma", "TMKOC full episode");
    archiveQueries.push('"Taarak Mehta"', '"Taarak Mehta Ka Ooltah Chashmah"');
    matchKeywords.push("taarak", "tarak", "mehta", "tmkoc", "jethalal", "popatlal", "bapuji");
  } else if (/anupamaa?/i.test(lower)) {
    dmQueries.push(`Anupamaa Episode ${episode}`, "Anupamaa Star Plus", "Anupama full episode");
    archiveQueries.push('"Anupamaa"');
    matchKeywords.push("anupamaa", "anupama");
  } else if (/sarabhai/i.test(lower)) {
    dmQueries.push(`Sarabhai vs Sarabhai Episode ${episode}`, "Sarabhai vs Sarabhai");
    archiveQueries.push('"Sarabhai vs Sarabhai"');
  } else if (/shrimad\s*ramayan/i.test(lower)) {
    dmQueries.push(`Shrimad Ramayan Episode ${episode}`, "Ramayan full episode Hindi");
    archiveQueries.push('"Shrimad Ramayan"', '"Ramayan"');
    matchKeywords.push("ramayan");
  } else if (/mahabharat/i.test(lower)) {
    dmQueries.push(`Mahabharat Episode ${episode}`, "Mahabharat BR Chopra Episode 1");
    archiveQueries.push('"Mahabharat" Chopra', '"Mahabharat"');
  } else if (/maula\s*jatt/i.test(lower)) {
    dmQueries.push("The Legend of Maula Jatt full movie", "Maula Jatt");
    archiveQueries.push('"Maula Jatt"');
  } else if (/yeh\s*rishta/i.test(lower)) {
    dmQueries.push(`Yeh Rishta Kya Kehlata Hai Episode ${episode}`, "Yeh Rishta Kya Kehlata Hai");
    archiveQueries.push('"Yeh Rishta Kya Kehlata Hai"');
  } else if (/coke\s*studio\s*pakistan/i.test(lower)) {
    dmQueries.push("Coke Studio Pakistan", "Coke Studio Season");
    archiveQueries.push('"Coke Studio Pakistan"');
  } else if (type === "tv") {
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
function isSouthAsianBroadcastTitle(title, category) {
  if (category === "pakistani" || category === "bollywood" || category === "indian_serial") return true;
  const lower = title.toLowerCase();
  return /\b(c\.?\s*i\.?\s*d\.?|taarak\s*mehta|tmkoc|anupamaa?|sarabhai|mahabharat|shrimad\s*ramayan|yeh\s*rishta|kumkum\s*bhagya|kundali\s*bhagya|bhabiji|kapil\s*sharma|bigg\s*boss|naagin|balika\s*vadhu|crime\s*patrol|savdhaan\s*india|coke\s*studio|tere\s*bin|kabhi\s*main|ishq\s*murshid|parizaad|humsafar|zindagi\s*gulzar|meray\s*paas|suno\s*chanda|chupke\s*chupke|alif|ehd-e-wafa|sinf-e-aahan|sang-e-mah|pyarey\s*afzal|dastaan|udaari|jaan-e-jahan|noor\s*jahan|yakeen\s*ka\s*safar|duniyapur|maula\s*jatt|mere\s*humsafar|khuda\s*aur\s*mohabbat|parvarish|hum\s*tum|jaan\s*nisar|iqtidar|aag\s*lagay|basti\s*mein|fahad\s*mustafa|mahira\s*khan|fawad\s*khan|hum\s*tv|ary\s*digital|ary\s*films|geo\s*tv|har\s*pal\s*geo|green\s*tv|express\s*tv|punjabi\s*movie|urdu\s*movie)\b/i.test(
    lower
  );
}
async function extractDailymotionHlsStreams(params) {
  const { title, type, episode, category } = params;
  const rawCacheKey = `dm:v3:${type}:${title.toLowerCase().trim()}:${episode}`;
  const cached = rawVidSrcCache.get(rawCacheKey);
  if (cached && Date.now() - cached.timestamp < 45 * 60 * 1e3) {
    return cached.streams;
  }
  const { dmQueries, matchKeywords } = getTitleAliasQueries(title, type, episode);
  const rejectSpamRegex = /\b(trailer|teaser|promo|upcoming|twist|spoiler|shorts|#shorts|status|ringtone|reaction|karelasyon|making|interview|behind the scenes|scene|clip|clips|recap|summary|highlights|review|preview)\b/i;
  const candidateVideos = /* @__PURE__ */ new Map();
  const runSearch = async (query, loc) => {
    try {
      const url = `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&fields=id,title,duration&limit=25&sort=relevance` + (loc ? `&localization=${loc}` : "");
      const r = await fetchWithTimeout(url, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 4500);
      if (!r.ok) return;
      const json = await r.json();
      for (const item of json?.list || []) {
        const vidId = String(item?.id || "").trim();
        const vidTitle = String(item?.title || "").trim();
        const dur = Number(item?.duration) || 0;
        const minDur = type === "movie" ? 1500 : category === "anime" ? 600 : 720;
        if (!vidId || !vidTitle || dur < minDur) continue;
        if (rejectSpamRegex.test(vidTitle)) continue;
        if (/\b(?:short|preview|clip|sample)\b/i.test(vidTitle) && dur < 1800) continue;
        const normVidTitle = vidTitle.toLowerCase().replace(/c\.?\s*i\.?\s*d\.?/gi, "cid");
        const matched = matchKeywords.filter((kw) => normVidTitle.includes(kw));
        if (matched.length === 0) continue;
        if (!isSouthAsianBroadcastTitle(title, category) && !isStrictTitleMatch(title, vidTitle)) {
          continue;
        }
        if (type === "tv" && episode > 1 && !new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, "i").test(vidTitle)) {
          continue;
        }
        let score = matched.length * 100;
        if (type === "movie") {
          if (dur >= 4500) score += 650;
          else if (dur >= 3e3) score += 400;
        } else {
          if (dur >= 1200) score += 350;
          else if (dur >= 720) score += 220;
        }
        if (type === "tv" && new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, "i").test(vidTitle)) {
          score += 300;
        }
        if (/full|hd|1080p|720p/i.test(vidTitle)) score += 60;
        const existing = candidateVideos.get(vidId);
        if (!existing || score > existing.score) {
          candidateVideos.set(vidId, { id: vidId, title: vidTitle, duration: dur, score });
        }
      }
    } catch {
    }
  };
  await Promise.all([
    ...dmQueries.slice(0, 2).map((q) => runSearch(q)),
    ...category !== "pakistani" && dmQueries[0] ? [runSearch(dmQueries[0], "in")] : []
  ]);
  if (candidateVideos.size === 0 && dmQueries[2]) {
    await runSearch(dmQueries[2]);
  }
  const ranked = Array.from(candidateVideos.values()).sort((a, b) => b.score - a.score).slice(0, 3);
  const m3u8Streams = [];
  await Promise.all(
    ranked.map(async (cand) => {
      try {
        const metaRes = await fetchWithTimeout(
          `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(cand.id)}`,
          { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
          4800
        );
        if (!metaRes.ok) return;
        const meta = await metaRes.json();
        const m3u8Url = meta?.qualities?.auto?.[0]?.url;
        if (m3u8Url && /^https?:\/\//i.test(m3u8Url)) {
          registerIptvHost(m3u8Url);
          if (!m3u8Streams.includes(m3u8Url)) {
            m3u8Streams.push(m3u8Url);
          }
        }
      } catch {
      }
    })
  );
  if (m3u8Streams.length > 0) {
    rawVidSrcCache.set(rawCacheKey, { streams: m3u8Streams, tracks: [], timestamp: Date.now() });
  }
  return m3u8Streams;
}
async function extractArchiveOrgMp4Streams(params) {
  const { title, type, alternateTitles = [] } = params;
  const rawCacheKey = `arch:v3:${type}:${title.toLowerCase().trim()}`;
  const cached = rawVidSrcCache.get(rawCacheKey);
  if (cached && Date.now() - cached.timestamp < 2 * 60 * 60 * 1e3) {
    return cached.streams;
  }
  const { archiveQueries, matchKeywords } = getTitleAliasQueries(title, type, 1);
  const plainTitle = title.replace(/\s*\(.*?\)\s*/g, " ").replace(/[:\-&.,!?'"()]/g, " ").replace(/\s+/g, " ").trim();
  const extraQueries = [
    ...archiveQueries,
    ...plainTitle ? [`(${plainTitle}) AND (1080p OR 720p OR mp4 OR sub OR dub)`] : [],
    ...alternateTitles.slice(0, 2).map((alt) => `"${alt.replace(/["']/g, "").trim()}"`).filter((q) => q.length > 4)
  ];
  const coreTokens = normalizeSearchTokens(title);
  const altTokenSets = alternateTitles.map((a) => normalizeSearchTokens(a)).filter((t) => t.length > 0);
  const isCid = /^c\.?\s*i\.?\s*d\.?$/i.test(title.replace(/\s*\(.*?\)\s*/g, "").trim());
  const candidateDocs = /* @__PURE__ */ new Map();
  await Promise.all(
    Array.from(new Set(extraQueries)).slice(0, 4).map(async (q) => {
      try {
        const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${q}) AND mediatype:movies`)}&fl[]=identifier,title,downloads&rows=8&output=json`;
        const r = await fetchWithTimeout(searchUrl, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 3600);
        if (!r.ok) return;
        const j = await r.json();
        for (const doc of j?.response?.docs || []) {
          const id = String(doc?.identifier || "").trim();
          const docTitle = Array.isArray(doc?.title) ? doc.title.join(" ") : String(doc?.title || "");
          const hay = `${id} ${docTitle}`.toLowerCase();
          if (!id || /^youtube-/i.test(id)) continue;
          if (/trailer|teaser|promo|san bernardino|glendale/i.test(hay)) continue;
          if (isCid) {
            const hasCidContext = /\bcid\b/.test(hay) && /(abhijeet|daya|pradyuman|sony|season|episode|bollywood|hindi)/.test(hay);
            if (!hasCidContext) continue;
          } else if (!isStrictTitleMatch(title, docTitle || id, alternateTitles)) {
            const matchedCore = coreTokens.filter((tok) => hay.includes(tok));
            const matchedAlias = matchKeywords.filter((kw) => hay.includes(kw));
            const minRequired = coreTokens.length >= 2 ? Math.min(2, coreTokens.length) : 1;
            const matchedAlt = altTokenSets.some((set) => {
              const req = set.length >= 2 ? Math.min(2, set.length) : 1;
              return set.filter((t) => hay.includes(t)).length >= req;
            });
            if (!isSouthAsianBroadcastTitle(title) || matchedCore.length < minRequired && matchedAlias.length < 2 && !matchedAlt) {
              continue;
            }
          }
          const score = (Number(doc.downloads) > 0 ? Math.min(200, Math.log10(Number(doc.downloads) + 1) * 35) : 0) + coreTokens.filter((t) => hay.includes(t)).length * 100;
          const existing = candidateDocs.get(id);
          if (!existing || score > existing.score) {
            candidateDocs.set(id, { identifier: id, score });
          }
        }
      } catch {
      }
    })
  );
  const topDocs = Array.from(candidateDocs.values()).sort((a, b) => b.score - a.score).slice(0, 3);
  const mp4Streams = [];
  await Promise.all(
    topDocs.map(async (doc) => {
      try {
        const mr = await fetchWithTimeout(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
          { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
          3500
        );
        if (!mr.ok) return;
        const mj = await mr.json();
        const minSize = type === "movie" ? 80 * 1024 * 1024 : 15 * 1024 * 1024;
        const mp4Files = (mj?.result || []).filter((f) => {
          const name = String(f?.name || "");
          const size = Number(f?.size) || 0;
          return /\.mp4$/i.test(name) && size >= minSize && !/(_thumb|sample|trailer|teaser|clip|preview|part\s*[0-9]|pt\s*[0-9])\./i.test(name);
        }).sort((a, b) => {
          const aIa = /\.ia\.mp4$/i.test(String(a.name || "")) ? 1 : 0;
          const bIa = /\.ia\.mp4$/i.test(String(b.name || "")) ? 1 : 0;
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
      }
    })
  );
  if (mp4Streams.length > 0) {
    rawVidSrcCache.set(rawCacheKey, { streams: mp4Streams, tracks: [], timestamp: Date.now() });
  }
  return mp4Streams;
}
function parseHlsAudioRenditions(rawM3u8, fallbackOriginal) {
  const tracks = [];
  let audioIndex = 0;
  for (const line of rawM3u8.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("#EXT-X-MEDIA:")) continue;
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
async function getTmdbLanguageInfo(type, tmdbId) {
  const defaultRes = {
    originalLanguage: { code: "en", name: "English", nativeName: "English" },
    localizedTitles: {},
    alternateTitles: [],
    releaseYear: void 0
  };
  if (!/^\d{1,9}$/.test(tmdbId)) return defaultRes;
  const cacheKey = `${type}:${tmdbId}`;
  const cached = tmdbLanguageCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 6 * 60 * 60 * 1e3) {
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
    const origCode = String(details?.original_language || "en").toLowerCase();
    const origMeta = findDubLangMeta(origCode);
    const localizedTitles = {};
    const alternateTitlesSet = /* @__PURE__ */ new Set();
    const addAltTitle = (candidate) => {
      const s = String(candidate || "").trim();
      if (s && s.length >= 2 && /[a-zA-Z0-9]{2,}/.test(s)) {
        alternateTitlesSet.add(s);
      }
    };
    const origTitle = String(details?.original_title || details?.original_name || "").trim();
    if (origTitle && origCode) {
      localizedTitles[origCode] = origTitle;
      addAltTitle(origTitle);
    }
    addAltTitle(details?.title || details?.name);
    const releaseYear = String(details?.release_date || details?.first_air_date || "").slice(0, 4) || void 0;
    const rawAltList = details?.alternative_titles?.titles || details?.alternative_titles?.results || [];
    for (const alt of rawAltList) {
      const altType = String(alt?.type || "").toLowerCase();
      if (/working\s*title|tentative|development|internal/i.test(altType)) continue;
      addAltTitle(alt?.title);
    }
    for (const tr of details?.translations?.translations || []) {
      const code = String(tr?.iso_639_1 || "").toLowerCase();
      const trTitle = String(tr?.data?.title || tr?.data?.name || "").trim();
      if (code && trTitle && !localizedTitles[code]) {
        localizedTitles[code] = trTitle;
      }
      if (["en", "fr", "es", "de", "pt", "ja", "hi"].includes(code)) {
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
var CASTLE_API_BASE = "https://api.hlowb.com";
var CASTLE_PKG = "com.external.castle";
var CASTLE_CHANNEL = "IndiaA";
var CASTLE_API_HEADERS = {
  "User-Agent": "okhttp/4.9.3",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  Connection: "Keep-Alive",
  Referer: CASTLE_API_BASE
};
var cachedCastleSecKey = "";
var castleSecKeyFetchedAt = 0;
var castleTvDubCache = /* @__PURE__ */ new Map();
function decryptCastlePayload(cipherText, secKey) {
  const keyBytes = Buffer.from(secKey, "base64");
  const combined = Buffer.concat([keyBytes, Buffer.from("T!BgJB", "utf8")]);
  const key = combined.length < 16 ? Buffer.concat([combined, Buffer.alloc(16 - combined.length, 0)]) : combined.subarray(0, 16);
  const decipher = createDecipheriv("aes-128-cbc", key, key);
  decipher.setAutoPadding(true);
  const plain = Buffer.concat([decipher.update(Buffer.from(cipherText, "base64")), decipher.final()]).toString("utf8");
  return JSON.parse(plain.replace(/([:{[,]\s*)(\d{16,})/g, '$1"$2"'));
}
async function getCastleSecurityKey() {
  if (cachedCastleSecKey && Date.now() - castleSecKeyFetchedAt < 20 * 60 * 1e3) {
    return cachedCastleSecKey;
  }
  const res = await fetchWithTimeout(
    `${CASTLE_API_BASE}/v0.1/system/getSecurityKey/1?channel=${CASTLE_CHANNEL}&clientType=1&lang=en-US`,
    { headers: CASTLE_API_HEADERS },
    4e3
  );
  if (!res.ok) throw new Error(`Castle key HTTP ${res.status}`);
  const j = await res.json();
  if (!j?.data) throw new Error("Castle key empty");
  cachedCastleSecKey = j.data;
  castleSecKeyFetchedAt = Date.now();
  return cachedCastleSecKey;
}
async function fetchCastleEncrypted(url, secKey, init = {}) {
  const res = await fetchWithTimeout(
    url,
    { ...init, headers: { ...CASTLE_API_HEADERS, ...init.headers || {} } },
    5e3
  );
  if (!res.ok) return null;
  const text = (await res.text()).trim();
  if (!text) return null;
  let cipher = text;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.data === "string") cipher = parsed.data.trim();
    else if (parsed?.data && typeof parsed.data === "object") return parsed.data;
  } catch {
  }
  try {
    const dec = decryptCastlePayload(cipher, secKey);
    return dec?.data && typeof dec.data === "object" ? dec.data : dec;
  } catch {
    return null;
  }
}
function buildAdaptiveMasterProxyUrl(variants, fallbackUrl, apid = 0) {
  const unique = [...getDistinctHlsVariants(variants)].sort(
    (a, b) => b.height - a.height || b.bandwidth - a.bandwidth
  );
  const apidSuffix = apid > 0 ? `&apid=${apid}` : "";
  if (unique.length >= 2) {
    const encoded = Buffer.from(JSON.stringify(unique), "utf8").toString("base64url");
    return `/api/hls-master?v=${encoded}${apidSuffix}`;
  }
  const singleUrl = unique[0]?.url || fallbackUrl;
  return `/api/hls-proxy?url=${encodeURIComponent(singleUrl)}${apidSuffix}`;
}
async function extractCastleTvDubTracks(params) {
  const { title, type, season, episode, originalLanguageCode, releaseYear, preferredLang, alternateTitles = [], category } = params;
  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, " ").replace(/[.:&!?]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleanTitle) return [];
  const cacheKey = `castle:v4:${type}:${cleanTitle.toLowerCase()}:${season}:${episode}`;
  const cached = castleTvDubCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1e3) {
    return preferredLang ? cached.tracks.filter((t) => t.lang === preferredLang.toLowerCase()) : cached.tracks;
  }
  try {
    const secKey = await getCastleSecurityKey();
    const colonShort = title.replace(/\s*\(.*?\)\s*/g, " ").split(/\s*[:\-–—|]\s*/)[0].replace(/[.:&!?]+/g, " ").replace(/\s+/g, " ").trim();
    const searchKeywords = Array.from(
      new Set(
        [
          cleanTitle,
          colonShort,
          ...alternateTitles.map((a) => a.replace(/\s*\(.*?\)\s*/g, " ").replace(/[.:&!?]+/g, " ").replace(/\s+/g, " ").trim())
        ].filter((k) => k.length >= 2)
      )
    ).slice(0, 3);
    let rankedRows = [];
    for (const keyword of searchKeywords) {
      const searchParams = new URLSearchParams({
        channel: CASTLE_CHANNEL,
        clientType: "1",
        keyword,
        lang: "en-US",
        mode: "1",
        packageName: CASTLE_PKG,
        page: "1",
        size: "15"
      });
      const searchData = await fetchCastleEncrypted(
        `${CASTLE_API_BASE}/film-api/v1.1.0/movie/searchByKeyword?${searchParams.toString()}`,
        secKey
      );
      const rows = Array.isArray(searchData?.rows) ? searchData.rows : [];
      if (rows.length === 0) continue;
      const targetTokens = normalizeSearchTokens(keyword);
      const cleanLower = keyword.toLowerCase();
      const scoreRow = (row) => {
        const rTitle = String(row?.title || row?.name || "").trim();
        const rLower = rTitle.toLowerCase().replace(/[.:&!?]+/g, " ").replace(/\s+/g, " ").trim();
        if (!rLower) return -1;
        if (!isStrictTitleMatch(keyword, rTitle, alternateTitles)) return -1;
        let score = 0;
        if (rLower === cleanLower) score += 1e3;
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
        const rYear = Number.isFinite(rawPub) && rawPub > 1e11 ? String(new Date(rawPub).getUTCFullYear()) : String(row?.publishTime || row?.year || "").slice(0, 4);
        if (releaseYear && /^\d{4}$/.test(releaseYear) && /^\d{4}$/.test(rYear)) {
          const yearDiff = Math.abs(Number(rYear) - Number(releaseYear));
          if (yearDiff > 2) return -1;
          if (yearDiff === 0) score += 400;
        }
        const mt = Number(row?.movieType);
        if (type === "tv") {
          if (mt === 5 || mt === 3) score += 360;
          else if (mt === 1) score += 140;
          else if (mt === 2) score -= 500;
        } else {
          if (mt === 2 || mt === 1) score += 260;
          else if (mt === 5 || mt === 3) score -= 450;
        }
        return score;
      };
      rankedRows = rows.map((r) => ({ r, score: scoreRow(r) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.r);
      if (rankedRows.length > 0) break;
    }
    if (rankedRows.length === 0) return [];
    const matchedDetailsList = [];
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
      if (type === "tv" && candSeasons.length === 0 && candEpisodes.length <= 1 && Number(candidateRow?.movieType) === 2) {
        continue;
      }
      if (type === "tv" && Array.isArray(det?.seasons) && det.seasons.length > 0) {
        const sEntry = det.seasons.find((s) => Number(s?.number) === season);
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
      const episodes = Array.isArray(det?.episodes) ? det.episodes : [];
      const epEntry = type === "tv" ? episodes.find((e) => Number(e?.number) === episode) : episodes[0];
      if (!epEntry?.id) continue;
      const rawTracks = Array.isArray(epEntry?.tracks) ? epEntry.tracks : [];
      const rowUsable = rawTracks.filter((t) => {
        const lbl = String(t?.languageName || t?.abbreviate || "").trim();
        return Boolean(lbl) && !/^ost$/i.test(lbl) && !/soundtrack/i.test(lbl);
      });
      if (rowUsable.length > 0) {
        matchedDetailsList.push({ movieId: candId, episodeId: String(epEntry.id), tracks: rowUsable });
        if (matchedDetailsList.length >= 2) break;
        const hasHindi = rowUsable.some((t) => findDubLangMeta(String(t?.languageName || t?.abbreviate || "")).code === "hi");
        if (hasHindi && rowUsable.length >= 2) break;
      }
    }
    if (matchedDetailsList.length === 0) return [];
    const seenLangCodes = /* @__PURE__ */ new Set();
    const targetTrackList = [];
    for (const detail of matchedDetailsList) {
      for (const tr of detail.tracks) {
        const rawLangLabel = String(tr?.languageName || tr?.abbreviate || "Audio").trim();
        const meta = findDubLangMeta(rawLangLabel);
        if (seenLangCodes.has(meta.code)) continue;
        seenLangCodes.add(meta.code);
        targetTrackList.push({ movieId: detail.movieId, episodeId: detail.episodeId, tr });
        if (targetTrackList.length >= 16) break;
      }
      if (targetTrackList.length >= 16) break;
    }
    const resolvedCandidates = [];
    await Promise.all(
      targetTrackList.map(async ({ movieId: activeMovieId, episodeId, tr }) => {
        const rawLangLabel = String(tr?.languageName || tr?.abbreviate || "Audio").trim();
        const langMeta = findDubLangMeta(rawLangLabel);
        if (preferredLang && langMeta.code !== preferredLang.toLowerCase()) return;
        try {
          const body = {
            mode: "1",
            appMarket: "GuanWang",
            clientType: "1",
            woolUser: "false",
            apkSignKey: "ED0955EB04E67A1D9F3305B95454FED485261475",
            androidVersion: "13",
            movieId: activeMovieId,
            episodeId,
            languageId: String(tr.languageId),
            isNewUser: "true",
            resolution: "2",
            packageName: CASTLE_PKG
          };
          const vData = await fetchCastleEncrypted(
            `${CASTLE_API_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=en-US`,
            secKey,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
          );
          const videos = Array.isArray(vData?.videos) ? vData.videos : [];
          const validVideos = videos.filter(
            (v) => typeof v?.url === "string" && /^https?:\/\//i.test(v.url) && !isPreviewOrShortClipUrl(v.url)
          );
          const bestVideo = validVideos.find((v) => /2160|4k/i.test(String(v?.resolutionDescription || ""))) || validVideos.find((v) => /1080/i.test(String(v?.resolutionDescription || ""))) || validVideos.find((v) => /720/i.test(String(v?.resolutionDescription || ""))) || validVideos[0] || (typeof vData?.videoUrl === "string" && /^https?:\/\//i.test(vData.videoUrl) && !isPreviewOrShortClipUrl(vData.videoUrl) ? { url: vData.videoUrl } : null);
          const rawUrl = String(bestVideo?.url || "").trim();
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || isPreviewOrShortClipUrl(rawUrl)) return;
          registerIptvHost(rawUrl);
          const isMp4 = /\.mp4(\?|$)/i.test(rawUrl);
          const variants = [];
          const inferResSpec = (desc, urlStr) => {
            let pathname = "";
            try {
              pathname = new URL(urlStr).pathname;
            } catch {
              pathname = urlStr.split("?")[0];
            }
            const hay = `${desc} ${pathname}`.toLowerCase();
            if (/(?:^|[\s/_.-])(2160p?|4k)(?:$|[\s/_.-])/.test(hay)) return { height: 2160, width: 3840, bandwidth: 9e6 };
            if (/(?:^|[\s/_.-])1080p?(?:$|[\s/_.-])/.test(hay)) return { height: 1080, width: 1920, bandwidth: 5e6 };
            if (/(?:^|[\s/_.-])720p?(?:$|[\s/_.-])/.test(hay)) return { height: 720, width: 1280, bandwidth: 28e5 };
            if (/(?:^|[\s/_.-])480p?(?:$|[\s/_.-])/.test(hay)) return { height: 480, width: 854, bandwidth: 12e5 };
            if (/(?:^|[\s/_.-])360p?(?:$|[\s/_.-])/.test(hay)) return { height: 360, width: 640, bandwidth: 7e5 };
            return { height: 720, width: 1280, bandwidth: 26e5 };
          };
          if (!isMp4) {
            if (validVideos.length > 0) {
              for (const vv of validVideos) {
                const vUrl = String(vv.url).trim();
                if (/\.mp4(\?|$)/i.test(vUrl) || isPreviewOrShortClipUrl(vUrl)) continue;
                registerIptvHost(vUrl);
                variants.push({
                  ...inferResSpec(String(vv?.resolutionDescription || ""), vUrl),
                  url: vUrl
                });
              }
            }
            if (variants.length === 0) {
              variants.push({
                ...inferResSpec(String(bestVideo?.resolutionDescription || ""), rawUrl),
                url: rawUrl
              });
            }
          }
          const probeExtraTiers = [];
          if (!isMp4) {
            if (videos.some((v) => Number(v?.resolution) === 4 && !v?.url) || !variants.some((v) => v.height >= 2160)) {
              probeExtraTiers.push("4");
            }
            if (videos.some((v) => Number(v?.resolution) === 3 && !v?.url) || !variants.some((v) => v.height >= 1080)) {
              probeExtraTiers.push("3");
            }
            if (videos.some((v) => Number(v?.resolution) === 1 && !v?.url)) {
              probeExtraTiers.push("1");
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
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ ...body, resolution: tierCode })
                    }
                  );
                  const extraList = Array.isArray(vExtra?.videos) ? vExtra.videos : [];
                  for (const ev of extraList) {
                    const eUrl = String(ev?.url || "").trim();
                    if (!eUrl || !/^https?:\/\//i.test(eUrl) || /\.mp4(\?|$)/i.test(eUrl) || isPreviewOrShortClipUrl(eUrl)) continue;
                    if (variants.some((existing) => existing.url === eUrl)) continue;
                    registerIptvHost(eUrl);
                    const spec = inferResSpec(String(ev?.resolutionDescription || ""), eUrl);
                    variants.push({ ...spec, url: eUrl });
                  }
                  const directExtra = String(vExtra?.videoUrl || "").trim();
                  if (directExtra && /^https?:\/\//i.test(directExtra) && !/\.mp4(\?|$)/i.test(directExtra) && !isPreviewOrShortClipUrl(directExtra) && !variants.some((existing) => existing.url === directExtra)) {
                    registerIptvHost(directExtra);
                    const fallbackTierHeight = tierCode === "4" ? 2160 : tierCode === "3" ? 1080 : tierCode === "1" ? 480 : 720;
                    const inferred = inferResSpec(String(vExtra?.resolutionDescription || ""), directExtra);
                    const finalHeight = fallbackTierHeight === 480 || inferred.height !== 720 ? Math.max(inferred.height, fallbackTierHeight === 480 ? 480 : inferred.height) : fallbackTierHeight;
                    const finalWidth = finalHeight >= 2160 ? 3840 : finalHeight >= 1080 ? 1920 : finalHeight >= 720 ? 1280 : 854;
                    const finalBw = finalHeight >= 2160 ? 145e5 : finalHeight >= 1080 ? 52e5 : finalHeight >= 720 ? 28e5 : 12e5;
                    variants.push({ height: finalHeight, width: finalWidth, bandwidth: finalBw, url: directExtra });
                  }
                } catch {
                }
              })
            );
          }
          const uniqueVariants = [...getDistinctHlsVariants(variants)].sort(
            (a, b) => b.height - a.height || b.bandwidth - a.bandwidth
          );
          const bestRawUrl = uniqueVariants[0]?.url || rawUrl;
          const proxiedUrl = isMp4 ? `/api/mp4-proxy?url=${encodeURIComponent(rawUrl)}` : buildAdaptiveMasterProxyUrl(uniqueVariants, bestRawUrl);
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
            baseUrlKey = `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
          } catch {
            baseUrlKey = rawUrl.split("?")[0];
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
              label: isOrig ? `${langMeta.name} (Original \xB7 HD HLS)` : `${langMeta.name} (${langMeta.nativeName}) \xB7 Dubbed`,
              sourceType: isMp4 ? "mp4-dub" : "hls-dub",
              streamUrl: proxiedUrl,
              isOriginal: isOrig,
              provider: "Multi-Audio HLS"
            }
          });
        } catch {
        }
      })
    );
    const byBaseUrl = /* @__PURE__ */ new Map();
    for (const item of resolvedCandidates) {
      const list = byBaseUrl.get(item.baseUrlKey) || [];
      list.push(item);
      byBaseUrl.set(item.baseUrlKey, list);
    }
    const outTracks = [];
    for (const group of byBaseUrl.values()) {
      const firstItem = group[0];
      let extractedEmbeddedAudio = false;
      let rejectedShortClip = false;
      let inspectedTsPidLang = "";
      if (!firstItem.isMp4) {
        try {
          const m3u8Res = await fetchWithTimeout(
            firstItem.rawUrl,
            { headers: getUpstreamStreamHeaders(firstItem.rawUrl) },
            3500
          );
          if (m3u8Res.ok) {
            const text = await m3u8Res.text();
            if (text.trimStart().startsWith("#EXTM3U")) {
              const stats = sumM3u8DurationSeconds(text);
              if (!stats.isMaster) {
                if (!isVodDurationValid(type, category, stats.durationSec, stats.hasEndlist)) {
                  rejectedShortClip = true;
                }
              } else {
                const topVar = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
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
                    label: `${ar.languageName} \xB7 ${ar.label}`,
                    sourceType: "hls-audio",
                    streamUrl: firstItem.proxiedUrl,
                    audioTrackIndex: ar.index,
                    isOriginal: ar.isOriginal,
                    provider: "Multi-Audio HLS"
                  });
                }
              } else if (group.length > 1) {
                const tsPids = await probeTsAudioPids(text, firstItem.rawUrl);
                if (tsPids.length > 1) {
                  extractedEmbeddedAudio = true;
                  for (const p of tsPids) {
                    const safePid = resolveTrackLangSafely({
                      rawLang: "",
                      tsPidLang: p.lang,
                      tsPidCount: tsPids.length,
                      originalLanguageCode
                    });
                    const pidMeta = safePid.code === "und" ? { code: "und", name: `Audio PID ${p.pid}`, nativeName: "Default" } : findDubLangMeta(safePid.code);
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
                      label: isOrig ? `${pidMeta.name} (Original \xB7 HD HLS)` : `${pidMeta.name} (${pidMeta.nativeName}) \xB7 Dubbed`,
                      sourceType: "hls-dub",
                      streamUrl: pidProxied,
                      isOriginal: isOrig,
                      provider: "Multi-Audio HLS"
                    });
                  }
                } else if (tsPids.length === 1 && tsPids[0].lang && tsPids[0].lang !== "und") {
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
                      label: isOrigActual ? `${actualMeta.name} (Original \xB7 HD HLS)` : `${actualMeta.name} (${actualMeta.nativeName}) \xB7 Dubbed`,
                      isOriginal: isOrigActual
                    });
                  }
                }
              }
            }
          }
        } catch {
        }
      }
      if (rejectedShortClip) continue;
      if (!extractedEmbeddedAudio) {
        if (group.length > 1) {
          const fallbackEn = group.find((g) => g.track.lang === "en");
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
          } else if (originalLanguageCode !== "ko" && originalLanguageCode !== "ja") {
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
async function discoverAllDubbedStreams(params) {
  const { type: rawType, imdbId, tmdbId, season, episode, title, category, preferredLang, priorityLang } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  let bestTmdbId = cleanTmdbId;
  let type = rawType;
  if (!bestTmdbId && title) {
    const canon = await resolveCanonicalIds({ title, type: rawType, imdbId: cleanImdbId, tmdbId: cleanTmdbId });
    bestTmdbId = canon.tmdbId || cleanTmdbId;
    type = canon.resolvedType || rawType;
  }
  const cacheKey = `dubs:v4:${type}:${bestTmdbId || title.toLowerCase().trim()}:${season}:${episode}:${title.toLowerCase().trim()}`;
  const cached = dubCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1e3 && !preferredLang) {
    return { originalLanguage: cached.originalLanguage, dubTracks: cached.dubTracks };
  }
  if (!preferredLang) {
    const inflight = inflightDubResolves.get(cacheKey);
    if (inflight) return inflight;
  }
  const runDiscovery = async () => {
    const langInfo = bestTmdbId ? await getTmdbLanguageInfo(type, bestTmdbId) : {
      originalLanguage: category === "pakistani" ? { code: "ur", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" } : category === "bollywood" || category === "indian_serial" ? { code: "hi", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" } : category === "anime" ? { code: "ja", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" } : category === "kdrama" ? { code: "ko", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" } : { code: "en", name: "English", nativeName: "English" },
      localizedTitles: {},
      alternateTitles: []
    };
    if (bestTmdbId && type === "tv") {
      const airStatus = await checkTmdbEpisodeAirStatus(type, bestTmdbId, season, episode);
      if (airStatus.isUnaired) {
        return { originalLanguage: langInfo.originalLanguage, dubTracks: [] };
      }
    }
    const collected = [...params.existingDubTracks || []];
    const seenIds = new Set(collected.map((d) => d.id));
    const pushTrack = (track) => {
      if (seenIds.has(track.id)) return;
      const dupSameUrl = collected.some(
        (d) => d.lang === track.lang && (d.streamUrl || "") === (track.streamUrl || "") && d.audioTrackIndex === track.audioTrackIndex
      );
      if (dupSameUrl) return;
      seenIds.add(track.id);
      collected.push(track);
    };
    const cachedStreams = params.existingProxiedStreams && params.existingProxiedStreams.length > 0 ? params.existingProxiedStreams : streamResolveCache.get(`v12:${type}:${bestTmdbId || cleanImdbId || title.toLowerCase().trim()}:${season}:${episode}:${title}`)?.proxiedStreams || [];
    const firstProxied = cachedStreams[0];
    for (let mIdx = 0; mIdx < Math.min(8, cachedStreams.length); mIdx++) {
      const proxied = cachedStreams[mIdx];
      try {
        const uObj = new URL(proxied, "http://local");
        if (uObj.pathname === "/api/hls-proxy") {
          const targetUpstream = uObj.searchParams.get("url") || "";
          const cachedM3u8 = targetUpstream ? m3u8PlaylistCache.get(targetUpstream)?.content : "";
          if (cachedM3u8) {
            const renditions = parseHlsAudioRenditions(cachedM3u8, langInfo.originalLanguage);
            for (const ar of renditions) {
              pushTrack({
                id: `hls-audio:${mIdx}:${ar.index}:${ar.lang}`,
                lang: ar.lang,
                languageName: ar.languageName,
                nativeName: ar.nativeName,
                label: `${ar.languageName} \xB7 ${ar.label}`,
                sourceType: "hls-audio",
                streamUrl: proxied,
                audioTrackIndex: ar.index,
                mirrorIndex: mIdx,
                isOriginal: ar.isOriginal,
                provider: "Embedded HLS Audio"
              });
            }
          }
        }
      } catch {
      }
    }
    const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
    const shortTitle = cleanTitle.split(/\s*[:\-–—|]\s*/)[0].trim();
    const coreTokens = normalizeSearchTokens(shortTitle || cleanTitle);
    const minTokenCount = coreTokens.length <= 2 ? coreTokens.length : coreTokens.length === 3 ? 2 : Math.ceil(coreTokens.length * 0.75);
    const rejectsDubSpam = /\b(trailer|teaser|promo|upcoming|twist|spoiler|shorts|#shorts|status|ringtone|reaction|explained|ending explained|recap|review|summary|breakdown|parody|spoof|amv|gmv|slideshow|ost|song|lyric|jukebox|gameplay|walkthrough|making|interview|behind the scenes|behind-the-scenes|reel film talk|vlogs|cinepolis|top 10|fan made)\b/i;
    const normalizedPriorityLang = (priorityLang || preferredLang || "").trim().toLowerCase();
    const targetLangs = preferredLang ? DUB_LANGUAGE_CATALOG.filter((l) => l.code === preferredLang.toLowerCase()) : normalizedPriorityLang ? [
      ...DUB_LANGUAGE_CATALOG.filter((l) => l.code === normalizedPriorityLang),
      ...DUB_LANGUAGE_CATALOG.filter((l) => l.code !== normalizedPriorityLang)
    ] : DUB_LANGUAGE_CATALOG;
    const vidSparkEngPromise = bestTmdbId && langInfo.originalLanguage.code !== "en" ? (async () => {
      try {
        const vjejResp = await fetchVidSparkSource(type, bestTmdbId, season, episode, "vjej");
        for (const src of vjejResp?.sources || []) {
          if (typeof src?.url !== "string" || !/^https?:\/\//i.test(src.url) || src.url.includes("/dash-mpd")) {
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
          if (!text.trimStart().startsWith("#EXTM3U")) continue;
          cacheM3u8Playlist(unwrapped, rewriteAndPrioritizeM3u8(text, unwrapped));
          const audioRenditions = parseHlsAudioRenditions(text);
          if (audioRenditions.length > 0) {
            for (const ar of audioRenditions) {
              pushTrack({
                id: `vs-vjej-audio:${ar.index}:${ar.lang}`,
                lang: ar.lang,
                languageName: ar.languageName,
                nativeName: ar.nativeName,
                label: `${ar.languageName} \xB7 ${ar.label}`,
                sourceType: "hls-audio",
                streamUrl: proxied,
                audioTrackIndex: ar.index,
                isOriginal: ar.isOriginal,
                provider: "VidSpark Multi-Audio"
              });
            }
          } else {
            pushTrack({
              id: "vs-vjej:en",
              lang: "en",
              languageName: "English",
              nativeName: "English",
              label: "English (Dubbed \xB7 HLS)",
              sourceType: "provider-stream",
              streamUrl: proxied,
              isOriginal: false,
              provider: "VidSpark English"
            });
          }
          break;
        }
      } catch {
      }
    })() : Promise.resolve();
    const tokenMatchesCandidate = (candLower, tok) => {
      if (tok.length <= 4) {
        const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`\\b${escaped}\\b`, "i").test(candLower);
      }
      return candLower.includes(tok);
    };
    const isCidQuery = /^c\.?\s*i\.?\s*d\.?$/i.test(cleanTitle);
    const matchesTargetTitle = (candidateTitle, langCode) => {
      const lowerCand = candidateTitle.toLowerCase().replace(/[_-]+/g, " ").replace(/c\.?\s*i\.?\s*d\.?/gi, "cid");
      if (rejectsDubSpam.test(lowerCand)) return false;
      if (isCidQuery) {
        return /\bcid\b/.test(lowerCand) && /(abhijeet|daya|pradyuman|sony|season|episode|bollywood|hindi)/.test(lowerCand);
      }
      const trTitle = langInfo.localizedTitles[langCode];
      const titleVariants = Array.from(
        /* @__PURE__ */ new Set([
          cleanTitle,
          ...shortTitle && shortTitle.length >= 3 ? [shortTitle] : [],
          ...trTitle && trTitle !== cleanTitle ? [trTitle] : [],
          ...(langInfo.alternateTitles || []).slice(0, 6)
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
    const candidateHits = [];
    const PRIORITY_DM_LANGS = /* @__PURE__ */ new Set([
      "hi",
      "ur",
      "fr",
      "es",
      "en",
      "de",
      "ar",
      "pt",
      "ta",
      "te",
      "ml",
      "id",
      "kn",
      "mr",
      "bn",
      "pa",
      "ko",
      "ja",
      "tr",
      "ru",
      ...normalizedPriorityLang ? [normalizedPriorityLang] : []
    ]);
    const searchLangDailymotion = async (langDef) => {
      const trTitle = langInfo.localizedTitles[langDef.code];
      const latinTrTitle = trTitle && /^[a-zA-Z0-9\s:'\-!&.,áéíóúñçàèùâêîôûäöüß]+$/i.test(trTitle) ? trTitle : "";
      const baseTitle = latinTrTitle || shortTitle || cleanTitle;
      const epSuffix = type === "tv" ? ` Episode ${episode}` : "";
      const primaryQuery = `${baseTitle}${epSuffix} ${langDef.dmKeywords[0]}`.trim();
      const runDmQuery = async (q) => {
        try {
          const dmUrl = `https://api.dailymotion.com/videos?search=${encodeURIComponent(q)}&fields=id,title,duration,language&limit=14&sort=relevance`;
          const r = await fetchWithTimeout(dmUrl, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 3400);
          if (!r.ok) return null;
          const json = await r.json();
          let bestForLang = null;
          for (const item of json?.list || []) {
            const vidId = String(item?.id || "").trim();
            const vidTitle = String(item?.title || "").trim();
            const dur = Number(item?.duration) || 0;
            const itemLang = String(item?.language || "").toLowerCase();
            const minDur = type === "movie" ? 2700 : category === "anime" ? 600 : 720;
            if (!vidId || !vidTitle || dur < minDur) continue;
            if (/\b(trailer|teaser|promo|clip|scene|recap|summary|highlights|review|part\s*[0-9]+|pt\s*[0-9]+)\b/i.test(vidTitle)) continue;
            if (!matchesTargetTitle(vidTitle, langDef.code)) continue;
            if (type === "tv" && episode > 1 && !new RegExp(`\\b(episode|ep|e|capitulo|cap)\\s*0*${episode}\\b`, "i").test(vidTitle)) {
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
            if (type === "tv" && new RegExp(`\\b(episode|ep|e|capitulo|cap)\\s*0*${episode}\\b`, "i").test(vidTitle)) {
              score += 350;
            }
            if (/dub|dubbed|vf|latino|castellano|dublado|deutsch/i.test(vidTitle)) {
              score += 180;
            }
            if (!bestForLang || score > bestForLang.score) {
              bestForLang = { langDef, platform: "dm", vidId, vidTitle, duration: dur, score };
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
        const altQuery = `${altBase}${type === "tv" ? ` Ep ${episode}` : ""} ${langDef.dmKeywords[1]}`.trim();
        const secondHit = await runDmQuery(altQuery);
        if (secondHit) {
          candidateHits.push(secondHit);
          return;
        }
        if (langDef.code === "hi") {
          const thirdHit = await runDmQuery(`${altBase} in Hindi${type === "tv" ? ` Episode ${episode}` : ""}`.trim());
          if (thirdHit) {
            candidateHits.push(thirdHit);
          }
        }
      }
    };
    const searchArchiveDubs = async () => {
      try {
        const plainTitle = (shortTitle || cleanTitle).replace(/[:\-&.,!?'"()]/g, " ").replace(/\s+/g, " ").trim();
        const altLatinTitles = (langInfo.alternateTitles || []).map((t) => t.replace(/[:\-&.,!?'"()]/g, " ").replace(/\s+/g, " ").trim()).filter(
          (t) => t.length >= 4 && /^[a-zA-Z0-9\s]+$/.test(t) && t.toLowerCase() !== plainTitle.toLowerCase()
        );
        const relYear = langInfo.releaseYear;
        const priorityLangDef = normalizedPriorityLang ? DUB_LANGUAGE_CATALOG.find((l) => l.code === normalizedPriorityLang) : void 0;
        const priorityArchiveClause = priorityLangDef ? ` OR "${priorityLangDef.name.toLowerCase()}"` : "";
        const archiveQueries = [
          `"${plainTitle}" AND mediatype:movies`,
          `(${plainTitle}) AND (hindi OR malayalam OR indonesian OR tamil OR telugu OR kannada OR korean OR japanese OR "dual audio" OR "multi audio" OR dubbed OR urdu OR french OR spanish${priorityArchiveClause}) AND mediatype:movies`
        ];
        if (altLatinTitles[0]) {
          archiveQueries.push(
            relYear && /^\d{4}$/.test(relYear) ? `title:("${altLatinTitles[0]}") AND ${relYear} AND (hindi OR "dual audio" OR dubbed OR "${plainTitle}") AND mediatype:movies` : `title:("${altLatinTitles[0]}") AND (hindi OR "dual audio" OR dubbed) AND mediatype:movies`
          );
        }
        const docsResponses = await Promise.all(
          archiveQueries.map(async (q) => {
            const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier,title,language,description,downloads&rows=14&output=json`;
            const r = await fetchWithTimeout(searchUrl, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 3400);
            if (!r.ok) return [];
            const j = await r.json();
            return j?.response?.docs || [];
          })
        );
        const seenArchiveIds = /* @__PURE__ */ new Set();
        for (const doc of docsResponses.flat()) {
          const id = String(doc?.identifier || "").trim();
          const docTitle = Array.isArray(doc?.title) ? doc.title.join(" ") : String(doc?.title || "");
          const docLangRaw = Array.isArray(doc?.language) ? doc.language.join(" ") : String(doc?.language || "");
          const docDesc = Array.isArray(doc?.description) ? doc.description.join(" ") : String(doc?.description || "");
          if (!id || !docTitle || /^youtube-/i.test(id) || seenArchiveIds.has(id)) continue;
          seenArchiveIds.add(id);
          if (!matchesTargetTitle(docTitle, "en") && !matchesTargetTitle(id, "en")) continue;
          if (relYear && /^\d{4}$/.test(relYear)) {
            const yearsInDoc = Array.from(`${docTitle} ${id}`.matchAll(/\b(19\d{2}|20\d{2})\b/g)).map((m) => Number(m[1]));
            if (yearsInDoc.length > 0 && yearsInDoc.every((y) => Math.abs(y - Number(relYear)) > 2)) {
              continue;
            }
          }
          if (type === "tv" && episode > 1 && !new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, "i").test(`${docTitle} ${id}`)) {
            continue;
          }
          const hay = `${docTitle} ${docLangRaw} ${docDesc.slice(0, 300)} ${id}`;
          let matchedForDoc = 0;
          for (const langDef of targetLangs) {
            if (langDef.titleMarkers.test(hay) || langDef.dmLangCodes.some((c) => docLangRaw.toLowerCase().includes(c))) {
              candidateHits.push({
                langDef,
                platform: "arch",
                vidId: id,
                vidTitle: docTitle,
                duration: 3600,
                score: (langDef.code === "hi" ? 520 : 400) + (Number(doc.downloads) > 0 ? 100 : 0)
              });
              matchedForDoc += 1;
              if (matchedForDoc >= 3) break;
            }
          }
        }
      } catch {
      }
    };
    const vidRockDubsPromise = bestTmdbId ? extractVidRockStreams({
      type,
      tmdbId: bestTmdbId,
      season,
      episode,
      originalLanguageCode: langInfo.originalLanguage.code,
      category
    }).then((vr) => {
      for (const t of vr.dubTracks) pushTrack(t);
    }) : Promise.resolve();
    const castleDubsPromise = extractCastleTvDubTracks({
      title: cleanTitle,
      type,
      season,
      episode,
      originalLanguageCode: langInfo.originalLanguage.code,
      releaseYear: langInfo.releaseYear,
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
    const extractInnerUpstreamUrl = (proxyUrl) => {
      try {
        return new URL(proxyUrl, "http://local").searchParams.get("url") || proxyUrl;
      } catch {
        return proxyUrl;
      }
    };
    const firstProxiedInner = firstProxied ? extractInnerUpstreamUrl(firstProxied) : "";
    const hasTrackRepresentingPrimary = Boolean(
      firstProxied && collected.some(
        (d) => d.streamUrl === firstProxied || d.streamUrl && firstProxiedInner && extractInnerUpstreamUrl(d.streamUrl) === firstProxiedInner
      )
    );
    if (firstProxied && !hasTrackRepresentingPrimary) {
      if (langInfo.originalLanguage.code === "en") {
        pushTrack({
          id: `orig:en:0`,
          lang: "en",
          languageName: "English",
          nativeName: "English",
          label: "English (Original Audio)",
          sourceType: "provider-stream",
          streamUrl: firstProxied,
          isOriginal: true,
          provider: "Primary Stream"
        });
      } else {
        pushTrack({
          id: `stream:en:primary`,
          lang: "en",
          languageName: "English",
          nativeName: "English",
          label: "English Dub / Stream",
          sourceType: "provider-stream",
          streamUrl: firstProxied,
          isOriginal: false,
          provider: "Primary Stream"
        });
      }
    }
    const byLangBest = /* @__PURE__ */ new Map();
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
    const prioritizedLangHits = normalizedPriorityLang ? byLangBest.get(normalizedPriorityLang) || [] : [];
    const remainingHits = Array.from(byLangBest.entries()).filter(([code]) => code !== normalizedPriorityLang).flatMap(([, hits]) => hits);
    const resolveTargets = [...prioritizedLangHits, ...remainingHits].slice(0, 24);
    await Promise.all(
      resolveTargets.map(async (hit) => {
        if (hit.platform === "dm") {
          try {
            const metaRes = await fetchWithTimeout(
              `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(hit.vidId)}`,
              { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
              3600
            );
            if (!metaRes.ok) return;
            const meta = await metaRes.json();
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
                label: isOrig ? `${hit.langDef.name} (HLS Stream)` : `${hit.langDef.name} (${hit.langDef.nativeName}) \xB7 Dubbed`,
                sourceType: "hls-dub",
                streamUrl: proxied,
                isOriginal: isOrig,
                provider: "HLS Dub"
              });
            }
          } catch {
          }
        } else {
          try {
            const mr = await fetchWithTimeout(
              `https://archive.org/metadata/${encodeURIComponent(hit.vidId)}/files`,
              { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
              3e3
            );
            if (!mr.ok) return;
            const mj = await mr.json();
            const allMatchTokens = Array.from(
              /* @__PURE__ */ new Set([
                ...coreTokens,
                ...(langInfo.alternateTitles || []).flatMap((a) => normalizeSearchTokens(a))
              ])
            );
            const mp4Candidates = (mj?.result || []).filter(
              (f) => /\.mp4$/i.test(String(f?.name || "")) && !/(_thumb|sample|trailer)\./i.test(String(f?.name || "")) && Number(f?.size || 0) >= 2 * 1024 * 1024
            ).map((f) => {
              const fname = String(f?.name || "");
              const fLower = fname.toLowerCase().replace(/[_.-]+/g, " ");
              const titleMatchedCount = allMatchTokens.filter((t) => tokenMatchesCandidate(fLower, t)).length;
              const langMatched = hit.langDef.titleMarkers.test(fLower) ? 1 : 0;
              const isIaMp4 = /\.ia\.mp4$/i.test(fname) ? 1 : 0;
              const isSplitPart = /\b[1-9]\s*of\s*[2-9]\b/i.test(fLower) ? -120 : 80;
              return {
                name: fname,
                titleMatchedCount,
                score: titleMatchedCount * 300 + langMatched * 200 + isIaMp4 * 30 + isSplitPart
              };
            }).filter((x) => allMatchTokens.length === 0 || x.titleMatchedCount >= 1).sort((a, b) => b.score - a.score);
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
                label: `${hit.langDef.name} (${hit.langDef.nativeName}) \xB7 MP4 Dub`,
                sourceType: "mp4-dub",
                streamUrl: proxied,
                isOriginal: hit.langDef.code === langInfo.originalLanguage.code,
                provider: "Archive MP4 Dub"
              });
            }
          } catch {
          }
        }
      })
    );
    const langPriorityOrder = new Map([
      ...normalizedPriorityLang ? [[normalizedPriorityLang, 0]] : [],
      ["hi", 1],
      ["ur", 2],
      ["en", 3],
      ["ml", 4],
      ["id", 5],
      ["ta", 6],
      ["te", 7],
      ["kn", 8],
      ["fr", 9],
      ["es", 10],
      ["de", 11],
      ["ar", 12],
      ["tr", 13],
      ["ko", 14],
      ["ja", 15]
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
      const aAdaptive = /dailymotion\.com|hls-master|vidspark|vercetti/i.test(a.streamUrl || "") ? 0 : 1;
      const bAdaptive = /dailymotion\.com|hls-master|vidspark|vercetti/i.test(b.streamUrl || "") ? 0 : 1;
      if (aAdaptive !== bAdaptive) return aAdaptive - bAdaptive;
      const aHls = a.sourceType === "hls-audio" || a.sourceType === "hls-dub" ? 0 : 1;
      const bHls = b.sourceType === "hls-audio" || b.sourceType === "hls-dub" ? 0 : 1;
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
async function extractFullHlsStreamsWithFailover(params) {
  const {
    type,
    season,
    episode,
    title,
    category,
    alternateTitles = [],
    originalLanguageCode = "en",
    server = "vidqueen_auto",
    skipAirCheck = false
  } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);
  let effectiveTmdbId = cleanTmdbId;
  let effectiveImdbId = cleanImdbId;
  let effectiveType = type;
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
  if (!skipAirCheck && effectiveTmdbId && effectiveType === "tv") {
    const airStatus = await checkTmdbEpisodeAirStatus(effectiveType, effectiveTmdbId, season, episode);
    if (airStatus.isUnaired) {
      return {
        streams: [],
        tracks: [],
        dubTracks: [],
        unavailableReason: airStatus.airDate ? `Season ${season} Episode ${episode} has not aired yet (scheduled ${airStatus.airDate}).` : `Season ${season} Episode ${episode} has not aired yet.`
      };
    }
  }
  let collectedTracks = [];
  const sourceTags = {};
  const preferBroadcastSources = effectiveType === "tv" && isSouthAsianBroadcastTitle(title, category);
  if (preferBroadcastSources) {
    const [dmStreams, archStreams, moviesApiRes] = await Promise.all([
      Promise.race([
        extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }),
        new Promise((r) => setTimeout(() => r([]), 3800))
      ]),
      Promise.race([
        extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles }),
        new Promise((r) => setTimeout(() => r([]), 3e3))
      ]),
      effectiveTmdbId ? extractMoviesApiStreams(effectiveType, effectiveTmdbId, season, episode) : Promise.resolve({ streams: [], tracks: [] })
    ]);
    for (const u of moviesApiRes.streams) sourceTags[u] = "moviesapi_vidora";
    for (const u of dmStreams) sourceTags[u] = "dailymotion";
    for (const u of archStreams) sourceTags[u] = "archive";
    collectedTracks = [...moviesApiRes.tracks];
    const broadcastCombined = Array.from(
      /* @__PURE__ */ new Set([...moviesApiRes.streams, ...dmStreams, ...archStreams])
    ).filter((u) => !isPreviewOrShortClipUrl(u));
    if (broadcastCombined.length > 0) {
      return { streams: broadcastCombined, tracks: collectedTracks, sourceTags };
    }
  }
  const shouldProbeVidSrcEarly = Date.now() >= vidsrcOutageUntil && Boolean(effectiveTmdbId || effectiveImdbId) && ["vidqueen_auto", "vidgold", "vidqueen_bloodstone", "vidqueen_jet", "cinezo", "vsembed"].includes(server);
  const vidRockPromise = effectiveTmdbId && !preferBroadcastSources ? extractVidRockStreams({
    type: effectiveType,
    tmdbId: effectiveTmdbId,
    season,
    episode,
    originalLanguageCode,
    category
  }) : Promise.resolve({
    streams: [],
    dubTracks: [],
    sourceTags: {},
    verifiedMeta: {}
  });
  const primaryPromise = effectiveTmdbId ? extractVidSparkStreams(effectiveType, effectiveTmdbId, season, episode) : Promise.resolve({ streams: [], tracks: [] });
  const secondaryPromise = effectiveTmdbId && !preferBroadcastSources ? extractMoviesApiStreams(effectiveType, effectiveTmdbId, season, episode) : Promise.resolve({ streams: [], tracks: [] });
  const earlyVidSrcPromise = shouldProbeVidSrcEarly ? extractDecryptedVidSrcStreams(effectiveType, effectiveTmdbId || effectiveImdbId, season, episode) : Promise.resolve({ streams: [], backdrop: void 0 });
  const stage1Results = await new Promise((resolve) => {
    const out = {
      vidRockRes: {
        streams: [],
        dubTracks: [],
        sourceTags: {},
        verifiedMeta: {}
      },
      primary: { streams: [], tracks: [] },
      secondaryApi: { streams: [], tracks: [] },
      earlyVidSrc: { streams: [], backdrop: void 0 }
    };
    let settled = false;
    let remaining = 4;
    let graceTimer = null;
    const hardTimer = setTimeout(() => finish(), 6e3);
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (graceTimer) clearTimeout(graceTimer);
      resolve(out);
    };
    const onOneDone = (foundStreams) => {
      remaining -= 1;
      if (remaining <= 0) {
        finish();
        return;
      }
      if (foundStreams && !graceTimer) {
        graceTimer = setTimeout(() => finish(), 650);
      }
    };
    void vidRockPromise.then((res) => {
      out.vidRockRes = res;
      onOneDone(res.streams.length > 0);
    }).catch(() => onOneDone(false));
    void primaryPromise.then((res) => {
      out.primary = res;
      onOneDone(res.streams.length > 0);
    }).catch(() => onOneDone(false));
    void secondaryPromise.then((res) => {
      out.secondaryApi = res;
      onOneDone(res.streams.length > 0);
    }).catch(() => onOneDone(false));
    void earlyVidSrcPromise.then((res) => {
      out.earlyVidSrc = res;
      onOneDone(res.streams.length > 0);
    }).catch(() => onOneDone(false));
  });
  const { vidRockRes, primary, secondaryApi, earlyVidSrc } = stage1Results;
  Object.assign(sourceTags, vidRockRes.sourceTags || {});
  for (const u of primary.streams) if (!sourceTags[u]) sourceTags[u] = "vidspark";
  for (const u of secondaryApi.streams) if (!sourceTags[u]) sourceTags[u] = "moviesapi_vidora";
  for (const u of earlyVidSrc.streams) if (!sourceTags[u]) sourceTags[u] = "vidsrc_vsembed";
  const combinedStage1 = Array.from(
    /* @__PURE__ */ new Set([...vidRockRes.streams, ...primary.streams, ...secondaryApi.streams, ...earlyVidSrc.streams])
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
  const lateStage1 = {
    vidRockRes,
    primary,
    secondaryApi,
    earlyVidSrc
  };
  const stage1Waiters = [
    vidRockPromise.then((r) => {
      lateStage1.vidRockRes = r;
    }).catch(() => {
    }),
    primaryPromise.then((r) => {
      lateStage1.primary = r;
    }).catch(() => {
    }),
    secondaryPromise.then((r) => {
      lateStage1.secondaryApi = r;
    }).catch(() => {
    }),
    earlyVidSrcPromise.then((r) => {
      lateStage1.earlyVidSrc = r;
    }).catch(() => {
    })
  ];
  const [dmFallback, archFallback, vidsrcFallback] = await Promise.all([
    preferBroadcastSources ? Promise.resolve([]) : Promise.race([
      extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }),
      new Promise((r) => setTimeout(() => r([]), 3200))
    ]),
    preferBroadcastSources ? Promise.resolve([]) : Promise.race([
      extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles }),
      new Promise((r) => setTimeout(() => r([]), 2400))
    ]),
    !shouldProbeVidSrcEarly && Date.now() >= vidsrcOutageUntil && (effectiveTmdbId || effectiveImdbId) ? Promise.race([
      extractDecryptedVidSrcStreams(effectiveType, effectiveTmdbId || effectiveImdbId, season, episode),
      new Promise((r) => setTimeout(() => r({ streams: [] }), 1800))
    ]) : Promise.resolve({ streams: [], backdrop: void 0 })
  ]);
  const buildLateStage1Streams = () => Array.from(
    /* @__PURE__ */ new Set([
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
      new Promise((r) => setTimeout(r, 1200))
    ]);
    rescuedStage1 = buildLateStage1Streams();
  }
  if (rescuedStage1.length > 0) {
    Object.assign(sourceTags, lateStage1.vidRockRes.sourceTags || {});
    for (const u of lateStage1.primary.streams) if (!sourceTags[u]) sourceTags[u] = "vidspark";
    for (const u of lateStage1.secondaryApi.streams) if (!sourceTags[u]) sourceTags[u] = "moviesapi_vidora";
    for (const u of lateStage1.earlyVidSrc.streams) if (!sourceTags[u]) sourceTags[u] = "vidsrc_vsembed";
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
  for (const u of dmFallback) sourceTags[u] = "dailymotion";
  for (const u of archFallback) sourceTags[u] = "archive";
  for (const u of vidsrcFallback.streams) sourceTags[u] = "vidsrc_vsembed";
  const combinedFallback = Array.from(
    /* @__PURE__ */ new Set([...dmFallback, ...archFallback, ...vidsrcFallback.streams])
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
function parseYouTubeDurationSeconds(durationStr) {
  if (!durationStr) return 0;
  const parts = durationStr.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}
async function fetchOfficialTmdbYouTubeId(type, tmdbId) {
  const numId = Number(tmdbId);
  if (!Number.isSafeInteger(numId) || numId <= 0 || numId >= 9e7) return "";
  const cacheKey = `tmdb-yt:${type}:${numId}`;
  const cached = trailerLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.key;
  }
  try {
    let response = await fetchTmdbServerJson(`/${type}/${numId}/videos?language=en-US`);
    let results = Array.isArray(response?.results) ? response.results : [];
    if (results.length === 0) {
      response = await fetchTmdbServerJson(`/${type}/${numId}/videos`);
      results = Array.isArray(response?.results) ? response.results : [];
    }
    const ytVideos = results.filter(
      (v) => v?.site === "YouTube" && typeof v?.key === "string" && /^[\w-]{11}$/.test(v.key)
    );
    const ordered = [
      ...ytVideos.filter((v) => v.type === "Trailer" && v.official),
      ...ytVideos.filter((v) => v.type === "Trailer" && !v.official),
      ...ytVideos.filter((v) => v.type !== "Trailer" && v.official),
      ...ytVideos.filter((v) => v.type !== "Trailer" && !v.official)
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
            expiresAt: Date.now() + 24 * 60 * 60 * 1e3
          });
          return candidate.key;
        }
      } catch {
      }
    }
    if (ordered[0]?.key) {
      trailerLookupCache.set(cacheKey, {
        key: ordered[0].key,
        expiresAt: Date.now() + 24 * 60 * 60 * 1e3
      });
      return ordered[0].key;
    }
  } catch {
  }
  return "";
}
async function resolveEmbeddableYouTubeId(title, type, season, episode, category, tmdbId, fallbackTrailerKey) {
  const cacheKey = `fullstream:v3|${title}|${type}|${season}|${episode}|${category}|${tmdbId}`;
  const cached = youtubeSearchCache.get(cacheKey);
  if (cached) return cached;
  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, " ").trim();
  const titleTokens = cleanTitle.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !["the", "and", "for", "with", "part", "movie", "season"].includes(w));
  const isPakistani = category === "pakistani" || /parizaad|tere bin|kabhi main kabhi tum|ishq murshid|humsafar|meray paas tum ho|zindagi gulzar hai|maula jatt/i.test(
    cleanTitle
  );
  const isBollywood = category === "bollywood";
  const isKdrama = category === "kdrama";
  const isAnime = category === "anime";
  const isSports = category === "sports";
  const isRegionalOrSeriesHostedOnYt = isPakistani || isBollywood || isKdrama || isAnime || isSports;
  const queries = [];
  if (type === "tv") {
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
  const fakeOrTrailerRegex = /\b(trailer|teaser|promo|preview|sneak peek|official clip|scene|shorts|darksignal|signalstori|storytime|creepypasta|ai movie|ai film|ai generated|fan made|fan-made|concept trailer|fake|parody|spoof|recap|movie recap|explained|ending explained|summary|review|reaction|breakdown|gameplay|walkthrough|playthrough|no commentary|audiobook|podcast|soundtrack|ost|lyric|audio song|jukebox|slideshow|ambient|relaxing|sleep|asmr|no sound|muted)\b/i;
  const trustedChannelRegex = /\b(hum tv|ary digital|har pal geo|green entertainment|t-series|yrf|yash raj|shemaroo|goldmines|eros|zee|sony|netflix|prime video|marvel|warner|universal|paramount|lionsgate|a24|hbo|apple tv|crunchyroll|muse asia|ani-one|toho|bandai|red bull|fifa|icc|ufc|formula 1|nba|youtube movies)\b/i;
  for (const searchQuery of queries) {
    try {
      const ytRes = await fetchWithTimeout(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
        {
          headers: {
            "User-Agent": UPSTREAM_USER_AGENT,
            "Accept-Language": "en-US,en;q=0.9"
          }
        },
        3200
      );
      if (!ytRes.ok) continue;
      const html = await ytRes.text();
      const rendererBlocks = html.split('"videoRenderer":');
      const parsedCandidates = [];
      const seenIds = /* @__PURE__ */ new Set();
      for (let i = 1; i < Math.min(rendererBlocks.length, 25); i++) {
        const block = rendererBlocks[i];
        const idMatch = block.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
        if (!idMatch) continue;
        const vid = idMatch[1];
        if (seenIds.has(vid)) continue;
        seenIds.add(vid);
        const titleMatch = block.match(/"title":\{"runs":\[\{"text":"([^"]+)"/);
        const vTitle = titleMatch ? titleMatch[1] : "";
        const ownerMatch = block.match(/"ownerText":\{"runs":\[\{"text":"([^"]+)"/) || block.match(/"longBylineText":\{"runs":\[\{"text":"([^"]+)"/);
        const ownerName = ownerMatch ? ownerMatch[1] : "";
        const lenMatch = block.match(/"simpleText":"([0-9]+:[0-9:]+)"/);
        const durationSec = lenMatch ? parseYouTubeDurationSeconds(lenMatch[1]) : 0;
        if (fakeOrTrailerRegex.test(vTitle) || fakeOrTrailerRegex.test(ownerName)) continue;
        const minDurationSec = type === "movie" ? 1200 : 600;
        if (durationSec < minDurationSec) continue;
        if (titleTokens.length > 0) {
          const lowerVTitle = vTitle.toLowerCase();
          const matchedTokens = titleTokens.filter((tok) => lowerVTitle.includes(tok));
          if (matchedTokens.length === 0) continue;
        }
        const isTrustedChannel = trustedChannelRegex.test(ownerName) || trustedChannelRegex.test(vTitle);
        let score = 0;
        if (isTrustedChannel) score += 800;
        if (type === "movie") {
          if (durationSec >= 3600) score += 1200;
          else if (durationSec >= 2400) score += 900;
          else if (durationSec >= 1200) score += 500;
        } else {
          if (durationSec >= 1200 && durationSec <= 7200) score += 1100;
          else if (durationSec >= 600) score += 750;
          const epRegex = new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, "i");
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
        }
      }
      if (topCandidates.length > 0) {
        youtubeSearchCache.set(cacheKey, topCandidates[0].id);
        return topCandidates[0].id;
      }
    } catch {
    }
  }
  return "";
}
var VERIFIED_LIVE_MIRRORS = {
  cricket: [
    "https://streams2.sofast.tv/ptnr-yupptv/title-cricketgold/v1/master/611d79b11b77e2f571934fd80ca1413453772ac7/b2048bb8-1686-4432-aa50-647245383e0c/manifest.m3u8",
    "https://cdn.rabta.stream/M-Sports/index.m3u8",
    "https://cdn.pishow.tv/ott/live/1161/master.m3u8"
  ],
  sports: [
    "https://streams2.sofast.tv/ptnr-yupptv/title-cricketgold/v1/master/611d79b11b77e2f571934fd80ca1413453772ac7/b2048bb8-1686-4432-aa50-647245383e0c/manifest.m3u8",
    "https://cdn.rabta.stream/M-Sports/index.m3u8",
    "https://samitaorigin.tangotv.in/KABADDI24X7/SAMITAORIGIN/index.m3u8",
    "https://skynewsau-live-premium.akamaized.net/hls/live/2105307/foxsportsnews/live_1080p.m3u8",
    "https://streams2.sofast.tv/vglive-sk-462904/playlist.m3u8"
  ],
  pk: [
    "https://falak.rst.ae/index.m3u8",
    "https://imob.dunyanews.tv/livehd/ngrp:dunyalivehd_2_all/playlist.m3u8",
    "https://livecdn.live247stream.com/discoverpakistan/web/playlist.m3u8",
    "https://livecdn.live247stream.com/joomusic/tv/playlist.m3u8",
    "http://124.109.47.101/hls/stream1.m3u8"
  ],
  in: [
    "https://amg00877-b4unew-amg00877c2-xiaomi-in-5489.playouts.now.amagi.tv/playlist.m3u8",
    "https://feeds.intoday.in/aajtak/api/aajtakhd/master.m3u8",
    "https://amg00877-b4unew-amg00877c4-xiaomi-in-5473.playouts.now.amagi.tv/playlist.m3u8",
    "https://d2l4ar6y3mrs4k.cloudfront.net/live-streaming/ananda-livetv/master.m3u8",
    "https://7xshreeshyam.akamaized.net/7XPunjabi/index.m3u8"
  ]
};
var cachedIptvDirectory = null;
var inflightIptvSync = null;
function parseM3uPlaylistText(text, country, maxCount = 120) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length && out.length < maxCount; i++) {
    const line = lines[i];
    if (!line.startsWith("#EXTINF:")) continue;
    const rawName = (line.split(",").pop() || "").trim();
    const name = rawName.replace(/\s*\([^)]*\)\s*$/g, "").trim() || rawName;
    const group = (line.match(/group-title="([^"]+)"/) || [])[1] || (country === "PK" ? "Pakistan" : country === "IN" ? "India" : "Sports");
    const logo = (line.match(/tvg-logo="([^"]+)"/) || [])[1] || "";
    const streamUrl = (lines[i + 1] || "").trim();
    if (!name || !/^https?:\/\//i.test(streamUrl)) continue;
    registerIptvHost(streamUrl);
    const slug = `${country.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${out.length}`;
    out.push({ id: `iptv-${slug}`, name, country, group, logo, url: streamUrl });
  }
  return out;
}
async function getIptvOrgDirectory() {
  if (cachedIptvDirectory && Date.now() - cachedIptvDirectory.syncedAt < 60 * 60 * 1e3) {
    return cachedIptvDirectory.entries;
  }
  if (inflightIptvSync) return inflightIptvSync;
  inflightIptvSync = (async () => {
    const sources = [
      { url: "https://iptv-org.github.io/iptv/countries/pk.m3u", country: "PK" },
      { url: "https://iptv-org.github.io/iptv/countries/in.m3u", country: "IN" },
      { url: "https://iptv-org.github.io/iptv/categories/sports.m3u", country: "GLOBAL" }
    ];
    const results = await Promise.allSettled(
      sources.map(async (src) => {
        const res = await fetchWithTimeout(src.url, { headers: { "User-Agent": UPSTREAM_USER_AGENT } }, 4500);
        if (!res.ok) return [];
        const text = await res.text();
        return parseM3uPlaylistText(text, src.country, src.country === "PK" ? 110 : 140);
      })
    );
    const merged = [];
    const seenUrls = /* @__PURE__ */ new Set();
    for (const r of results) {
      if (r.status !== "fulfilled") continue;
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
async function resolveStreamForRequest(params) {
  const { type, imdbId, tmdbId, season, episode, title, category, isLive, liveStreamUrls, server = "vidqueen_auto" } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();
  if (isLive || category === "livetv" || liveStreamUrls && liveStreamUrls.length > 0) {
    const liveCacheKey = `live:v1:${title.toLowerCase().trim()}:${(liveStreamUrls || []).join("|")}`;
    const cachedLive = streamResolveCache.get(liveCacheKey);
    if (cachedLive && Date.now() - cachedLive.timestamp < 2 * 60 * 1e3 && cachedLive.proxiedStreams.length > 0) {
      return cachedLive;
    }
    const candidates = [];
    for (const u of liveStreamUrls || []) {
      if (u && /^https?:\/\//i.test(u) && !candidates.includes(u)) {
        registerIptvHost(u);
        candidates.push(u);
      }
    }
    const directory = await Promise.race([
      getIptvOrgDirectory().catch(() => []),
      new Promise((r) => setTimeout(() => r([]), 1500))
    ]);
    const cleanNeedle = title.toLowerCase().replace(/\b(live|hd|1080p|720p|pakistan|india|tv)\b/g, "").trim();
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
    const mirrorPool = /cricket|psl|ipl|sports|ptv sports|a sports|ten sports|dd sports/.test(lowerTitle) ? VERIFIED_LIVE_MIRRORS.cricket : category === "sports" ? VERIFIED_LIVE_MIRRORS.sports : /hum|ary|geo|green|dunya|lahore|aurlife|fazal|abn urdu|joo|falak|pakistan/.test(lowerTitle) ? VERIFIED_LIVE_MIRRORS.pk : VERIFIED_LIVE_MIRRORS.in;
    for (const u of mirrorPool) {
      registerIptvHost(u);
      if (!candidates.includes(u)) candidates.push(u);
    }
    const checkLiveStream = async (rawUrl) => {
      try {
        registerIptvHost(rawUrl);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3e3);
        const res = await fetch(rawUrl, {
          signal: controller.signal,
          headers: { "User-Agent": UPSTREAM_USER_AGENT }
        });
        if (!res.ok || !res.body) {
          clearTimeout(timer);
          return null;
        }
        const reader = res.body.getReader();
        const { value } = await reader.read();
        reader.cancel().catch(() => {
        });
        clearTimeout(timer);
        const head = value ? Buffer.from(value).toString("utf8").trimStart() : "";
        if (head.startsWith("#EXTM3U")) {
          return `/api/hls-proxy?url=${encodeURIComponent(rawUrl)}`;
        }
      } catch {
      }
      return null;
    };
    const checked = await Promise.all(candidates.slice(0, 8).map(checkLiveStream));
    let proxiedStreams = checked.filter((u) => Boolean(u));
    if (proxiedStreams.length === 0 && mirrorPool.length > 0) {
      proxiedStreams = mirrorPool.slice(0, 2).map((u) => `/api/hls-proxy?url=${encodeURIComponent(u)}`);
    }
    const livePayload = {
      streams: candidates,
      proxiedStreams,
      subtitles: [],
      youtubeId: "",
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
  if (cached && Date.now() - cached.timestamp < 15 * 60 * 1e3 && cached.proxiedStreams.length > 0) {
    return cached;
  }
  let inflight = inflightStreamResolves.get(cacheKey);
  if (!inflight) {
    inflight = (async () => {
      let bestTmdbId = cleanTmdbId;
      let bestImdbId = cleanImdbId;
      let effectiveType = type;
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
        originalLanguage: category === "pakistani" ? { code: "ur", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" } : category === "bollywood" || category === "indian_serial" ? { code: "hi", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" } : category === "anime" ? { code: "ja", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" } : category === "kdrama" ? { code: "ko", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" } : { code: "en", name: "English", nativeName: "English" },
        localizedTitles: {},
        alternateTitles: [],
        releaseYear: void 0
      };
      const todayStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const releaseCheckPromise = !params.comingSoon && bestTmdbId && /^\d{1,9}$/.test(bestTmdbId) ? Promise.race([
        fetchTmdbServerJson(`/${effectiveType}/${bestTmdbId}?language=en-US`).then((relDetails) => {
          const relDate = String(relDetails?.release_date || relDetails?.first_air_date || "").trim();
          const status = String(relDetails?.status || "").toLowerCase();
          if (/^\d{4}-\d{2}-\d{2}$/.test(relDate) && relDate > todayStr || /planned|in production|post production|upcoming/.test(status)) {
            return { isComingSoon: true, relDate };
          }
          return { isComingSoon: false, relDate };
        }).catch(() => ({ isComingSoon: false, relDate: "" })),
        new Promise(
          (r) => setTimeout(() => r({ isComingSoon: false, relDate: "" }), 1200)
        )
      ]) : Promise.resolve({ isComingSoon: Boolean(params.comingSoon), relDate: "" });
      const tmdbLangPromise = bestTmdbId ? Promise.race([
        getTmdbLanguageInfo(effectiveType, bestTmdbId).catch(() => fallbackLangInfo),
        new Promise((r) => setTimeout(() => r(fallbackLangInfo), 1100))
      ]) : Promise.resolve(fallbackLangInfo);
      const airStatusPromise = bestTmdbId && effectiveType === "tv" ? Promise.race([
        checkTmdbEpisodeAirStatus(effectiveType, bestTmdbId, season, episode).catch(() => ({
          isUnaired: false,
          airDate: void 0
        })),
        new Promise(
          (r) => setTimeout(() => r({ isUnaired: false }), 1100)
        )
      ]) : Promise.resolve({ isUnaired: false, airDate: void 0 });
      const [releaseProbe, tmdbLangInfo, airStatus, extractResult, openSubTracks, fastCastleDubs] = await Promise.all([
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
        bestImdbId ? Promise.race([
          fetchOpenSubtitlesTracks(effectiveType, bestImdbId, season, episode),
          new Promise((r) => setTimeout(() => r([]), 1500))
        ]) : Promise.resolve([]),
        Promise.race([
          extractCastleTvDubTracks({
            title,
            type: effectiveType,
            season,
            episode,
            originalLanguageCode: fallbackLangInfo.originalLanguage.code,
            category
          }).catch(() => []),
          new Promise((r) => setTimeout(() => r([]), 1200))
        ])
      ]);
      if (releaseProbe.isComingSoon && extractResult.streams.length === 0 && fastCastleDubs.length === 0) {
        const officialTrailerKey = (bestTmdbId ? await fetchOfficialTmdbYouTubeId(effectiveType, bestTmdbId) : "") || (params.trailerKey && /^[\w-]{11}$/.test(params.trailerKey) ? params.trailerKey : "");
        const dateLabel = releaseProbe.relDate ? ` (${releaseProbe.relDate})` : "";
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
          unavailableReason: `Coming Soon${dateLabel} \u2014 Watch the Official Trailer until premiere.`,
          timestamp: Date.now()
        };
      }
      if (airStatus.isUnaired && !extractResult.unavailableReason) {
        extractResult.unavailableReason = airStatus.airDate ? `Season ${season} Episode ${episode} has not aired yet (scheduled ${airStatus.airDate}).` : `Season ${season} Episode ${episode} has not aired yet.`;
      }
      const mergedSubtitles = [];
      const seenSubLangs = /* @__PURE__ */ new Set();
      for (const track of [...extractResult.tracks, ...openSubTracks]) {
        const key = track.label.toLowerCase();
        if (seenSubLangs.has(key)) continue;
        seenSubLangs.add(key);
        mergedSubtitles.push(track);
      }
      if (extractResult.unavailableReason) {
        let ytId = "";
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
      const verifyCandidateStream = async (rawUrl, explicitSource) => {
        if (!rawUrl || isPreviewOrShortClipUrl(rawUrl)) return null;
        if (upstreamHostHealth.isCoolingDown(rawUrl)) return null;
        try {
          if (/\.mp4(\?|$)/i.test(rawUrl)) {
            const t02 = Date.now();
            const headRes = await fetchWithTimeout(
              rawUrl,
              { method: "HEAD", redirect: "follow", headers: getUpstreamStreamHeaders(rawUrl) },
              4200
            );
            const ttfbMs2 = Date.now() - t02;
            if (headRes.ok) {
              upstreamHostHealth.markSuccess(rawUrl);
              return {
                proxiedUrl: `/api/mp4-proxy?url=${encodeURIComponent(rawUrl)}`,
                rawUrl,
                maxHeight: inferHeightFromStreamUrl(rawUrl) || 1080,
                ttfbMs: ttfbMs2,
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
                  method: "GET",
                  redirect: "follow",
                  headers: { ...getUpstreamStreamHeaders(rawUrl), Range: "bytes=0-1" }
                },
                3200
              );
              const rangeTtfb = Date.now() - t1;
              rangeRes.body?.cancel().catch(() => {
              });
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
          const needsHostToken = !isVidSparkCdnUrl(rawUrl) && rawUrl.includes("__TOKEN__");
          const token = needsHostToken ? await getStreamHostToken(rawUrl) : "";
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
            const contentType = (res.headers.get("content-type") || "").toLowerCase();
            if (contentType.includes("video/mp4")) {
              res.body?.cancel().catch(() => {
              });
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
            if (text.trimStart().startsWith("#EXTM3U")) {
              const stats = sumM3u8DurationSeconds(text);
              let finalDurationSec = stats.durationSec;
              let finalHasEndlist = stats.hasEndlist;
              let rawChildForProbe = "";
              let rawChildUrlForProbe = "";
              if (!stats.isMaster) {
                if (!isVodDurationValid(effectiveType, category, stats.durationSec, stats.hasEndlist)) {
                  return null;
                }
              } else {
                const topVar = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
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
                      if (childText.trimStart().startsWith("#EXTM3U")) {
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
                  }
                }
              }
              const probeM3u8Text = stats.isMaster ? rawChildForProbe : text;
              const probeBaseUrl = stats.isMaster ? rawChildUrlForProbe : stamped;
              if (probeM3u8Text && probeBaseUrl && /(?:tiktokcdn\.com|ngcloud\.app|planetaryodyssey\.xyz)/i.test(`${probeBaseUrl}
${probeM3u8Text}`)) {
                const segLines = probeM3u8Text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(0, 3);
                const probeResults = await Promise.all(
                  segLines.map(async (segLine) => {
                    try {
                      const segUrl = new URL(segLine, probeBaseUrl).href;
                      const probeRes = await fetchWithTimeout(
                        segUrl,
                        { headers: { ...getUpstreamStreamHeaders(segUrl), Range: "bytes=0-511" } },
                        2200
                      );
                      if (!probeRes.ok && probeRes.status !== 206) return true;
                      const rangeHeader = probeRes.headers.get("content-range") || "";
                      const totalMatch = rangeHeader.match(/\/(\d+)\s*$/);
                      const knownTotal = totalMatch ? Number(totalMatch[1]) : void 0;
                      const probeBuf = Buffer.from(await probeRes.arrayBuffer());
                      return isPoisonedDummySegment(probeBuf, probeRes.headers.get("content-type") || "", knownTotal);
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
      const verifiedResults = await new Promise(
        (resolve) => {
          if (verifyCandidates.length === 0) {
            resolve([]);
            return;
          }
          const slots = new Array(
            verifyCandidates.length
          ).fill(null);
          let settled = false;
          let remaining = verifyCandidates.length;
          let hasVerified = false;
          let graceTimer = null;
          const hardTimer = setTimeout(() => finish(), 4500);
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(hardTimer);
            if (graceTimer) clearTimeout(graceTimer);
            resolve(
              slots.filter((r) => Boolean(r))
            );
          };
          const onSettled = (idx, res) => {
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
            const task = pre ? (() => {
              if (/^https?:\/\//i.test(pre.proxiedUrl)) {
                const isMp4 = /\.mp4(\?|$)/i.test(pre.proxiedUrl);
                return Promise.resolve({
                  ...pre,
                  proxiedUrl: `${isMp4 ? "/api/mp4-proxy" : "/api/hls-proxy"}?url=${encodeURIComponent(pre.proxiedUrl)}`
                });
              }
              return Promise.resolve(pre);
            })() : verifyCandidateStream(rawUrl, extractResult.sourceTags?.[rawUrl]);
            void task.then((res) => onSettled(idx, res)).catch(() => onSettled(idx, null));
          });
        }
      );
      const verifiedCandidates = verifiedResults.map(
        ({ rewritten: _rw, rawM3u8: _rm, ...rest }) => rest
      );
      const extraVerifiedForAudio = [...verifiedResults];
      const singleResHlsVariants = getDistinctHlsVariants(
        verifiedResults.filter((r) => Boolean(r.rawM3u8) && !r.rawM3u8.includes("#EXT-X-STREAM-INF") && r.maxHeight > 0).map((r) => ({
          height: r.maxHeight,
          width: Math.round(r.maxHeight * 16 / 9),
          bandwidth: r.maxHeight >= 2160 ? 145e5 : r.maxHeight >= 1080 ? 52e5 : r.maxHeight * 3500,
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
      const rescuedDubTracks = [];
      if (!extractResult.unavailableReason && fastCastleDubs.length > 0) {
        const origLang = tmdbLangInfo.originalLanguage.code;
        const matchingCastleStreams = [
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl) && (dt.isOriginal || dt.lang === origLang)),
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl) && dt.lang === "en"),
          ...fastCastleDubs.filter((dt) => Boolean(dt.streamUrl))
        ].map((dt) => dt.streamUrl);
        for (const cu of Array.from(new Set(matchingCastleStreams)).slice(0, 4)) {
          if (!verifiedCandidates.some((c) => c.proxiedUrl === cu)) {
            const inferredHeight = inferHeightFromStreamUrl(cu) || 720;
            verifiedCandidates.push({
              rawUrl: cu,
              proxiedUrl: cu,
              sourceTag: "castletv",
              maxHeight: inferredHeight,
              ttfbMs: 320,
              durationSec: 3600,
              hasEndlist: true,
              isMultiVariant: cu.startsWith("/api/hls-master")
            });
          }
        }
      }
      if (verifiedCandidates.length === 0 && !extractResult.unavailableReason) {
        const rescueUrls = [];
        const [vjejResp, castleRescueTracks, dmRescue, archRescue, vidsrcRescue] = await Promise.all([
          bestTmdbId && /^\d{1,9}$/.test(bestTmdbId) ? Promise.race([
            fetchVidSparkSource(effectiveType, bestTmdbId, season, episode, "vjej"),
            new Promise((r) => setTimeout(() => r(null), 2600))
          ]) : Promise.resolve(null),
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
            }).catch(() => []),
            new Promise((r) => setTimeout(() => r([]), 2800))
          ]),
          Promise.race([
            extractDailymotionHlsStreams({ title, type: effectiveType, episode, category }).catch(() => []),
            new Promise((r) => setTimeout(() => r([]), 3200))
          ]),
          Promise.race([
            extractArchiveOrgMp4Streams({ title, type: effectiveType, alternateTitles: tmdbLangInfo.alternateTitles }).catch(() => []),
            new Promise((r) => setTimeout(() => r([]), 2800))
          ]),
          Date.now() >= vidsrcOutageUntil && (bestTmdbId || bestImdbId) ? Promise.race([
            extractDecryptedVidSrcStreams(effectiveType, bestTmdbId || bestImdbId, season, episode).catch(() => ({
              streams: [],
              backdrop: void 0
            })),
            new Promise((r) => setTimeout(() => r({ streams: [] }), 2600))
          ]) : Promise.resolve({ streams: [], backdrop: void 0 })
        ]);
        for (const src of vjejResp?.sources || []) {
          if (typeof src?.url === "string" && /^https?:\/\//i.test(src.url) && !src.url.includes("/dash-mpd")) {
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
        const rescueVerifiedRaw = rescueSlice.length > 0 ? await new Promise((resolve) => {
          const slots = new Array(rescueSlice.length).fill(null);
          let settled = false;
          let remaining = rescueSlice.length;
          let graceTimer = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(hardTimer);
            if (graceTimer) clearTimeout(graceTimer);
            resolve(slots);
          };
          const hardTimer = setTimeout(finish, 3800);
          rescueSlice.forEach((u, idx) => {
            void verifyCandidateStream(u).then((res) => {
              slots[idx] = res;
              remaining -= 1;
              if (remaining <= 0) {
                finish();
                return;
              }
              if (res && !graceTimer) {
                graceTimer = setTimeout(finish, 500);
              }
            }).catch(() => {
              remaining -= 1;
              if (remaining <= 0) finish();
            });
          });
        }) : [];
        const rescueVerified = rescueVerifiedRaw.map((item, idx) => item ? { ...item, origIdx: idx } : null).filter((r) => Boolean(r));
        for (const item of rescueVerified) {
          extraVerifiedForAudio.push(item);
          verifiedResults.push(item);
          const { rewritten: _rw, rawM3u8: _rm, ...cand } = item;
          verifiedCandidates.push(cand);
        }
        const rescueSingleVariants = getDistinctHlsVariants(
          rescueVerified.filter((r) => Boolean(r.rawM3u8) && !r.rawM3u8.includes("#EXT-X-STREAM-INF") && r.maxHeight > 0).map((r) => ({
            height: r.maxHeight,
            width: Math.round(r.maxHeight * 16 / 9),
            bandwidth: r.maxHeight >= 2160 ? 145e5 : r.maxHeight >= 1080 ? 52e5 : r.maxHeight * 3500,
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
            ...castleRescueTracks.filter((t) => t.isOriginal && t.streamUrl).map((t) => t.streamUrl),
            ...castleRescueTracks.filter((t) => !t.isOriginal && t.lang === "en" && t.streamUrl).map((t) => t.streamUrl),
            ...castleRescueTracks.filter((t) => !t.isOriginal && t.lang === "hi" && t.streamUrl).map((t) => t.streamUrl),
            ...castleRescueTracks.map((t) => t.streamUrl).filter((u) => Boolean(u))
          ];
          for (const cu of orderedCastleUrls) {
            if (!verifiedCandidates.some((c) => c.proxiedUrl === cu)) {
              const inferredHeight = inferHeightFromStreamUrl(cu) || 720;
              verifiedCandidates.push({
                rawUrl: cu,
                proxiedUrl: cu,
                sourceTag: "castletv",
                maxHeight: inferredHeight,
                ttfbMs: 320,
                durationSec: 3600,
                hasEndlist: true,
                isMultiVariant: cu.startsWith("/api/hls-master")
              });
            }
          }
        }
      }
      const variantHeightsByUrl = {};
      for (const vr of verifiedResults) {
        const heights = [];
        if (vr.rawM3u8) {
          for (const line of vr.rawM3u8.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("#EXT-X-STREAM-INF")) continue;
            const resMatch = trimmed.match(/RESOLUTION=\s*\d+x(\d+)/i);
            const nameMatch = trimmed.match(/NAME="([^"]+)"/i);
            let h = resMatch ? Number(resMatch[1]) : 0;
            if (!h && nameMatch) {
              if (/4k|2160/i.test(nameMatch[1])) h = 2160;
              else {
                const nh = Number(nameMatch[1].replace(/[^\d]/g, ""));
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
        if (cand.proxiedUrl.startsWith("/api/hls-master")) {
          try {
            const parsedMaster = new URL(cand.proxiedUrl, "http://local");
            const vParam = parsedMaster.searchParams.get("v");
            if (vParam) {
              const arr = JSON.parse(Buffer.from(vParam, "base64url").toString("utf8"));
              if (Array.isArray(arr)) {
                variantHeightsByUrl[cand.proxiedUrl] = arr.map((v) => Number(v?.height) || 0).filter((h) => h > 0);
              }
            }
          } catch {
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
      const initialDubTracks = [];
      const seenDubIds = /* @__PURE__ */ new Set();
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
            label: `${ar.languageName} \xB7 ${ar.label}`,
            sourceType: "hls-audio",
            streamUrl: vr.proxiedUrl,
            audioTrackIndex: ar.index,
            mirrorIndex: mirrorIdx,
            isOriginal: ar.isOriginal,
            provider: "Embedded HLS Audio"
          });
        }
      });
      for (const dt of [...extractResult.dubTracks || [], ...rescuedDubTracks, ...fastCastleDubs]) {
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
      const extractInnerUrl = (u) => {
        try {
          return new URL(u, "http://local").searchParams.get("url") || u;
        } catch {
          return u;
        }
      };
      const primaryInner = proxiedStreams[0] ? extractInnerUrl(proxiedStreams[0]) : "";
      const primaryAlreadyTagged = Boolean(
        proxiedStreams[0] && initialDubTracks.some(
          (d) => d.streamUrl === proxiedStreams[0] || d.streamUrl && primaryInner && extractInnerUrl(d.streamUrl) === primaryInner
        )
      );
      if (proxiedStreams.length > 0 && !primaryAlreadyTagged) {
        if (tmdbLangInfo.originalLanguage.code === "en") {
          initialDubTracks.unshift({
            id: "orig:en:0",
            lang: "en",
            languageName: "English",
            nativeName: "English",
            label: "English (Original Audio)",
            sourceType: "provider-stream",
            streamUrl: proxiedStreams[0],
            isOriginal: true,
            provider: "Primary Stream"
          });
        } else {
          initialDubTracks.push({
            id: "stream:en:primary",
            lang: "en",
            languageName: "English",
            nativeName: "English",
            label: "English Dub / Stream",
            sourceType: "provider-stream",
            streamUrl: proxiedStreams[0],
            isOriginal: false,
            provider: "Primary Stream"
          });
        }
      }
      const dubCacheKey = `dubs:v4:${effectiveType}:${bestTmdbId || title.toLowerCase().trim()}:${season}:${episode}:${title.toLowerCase().trim()}`;
      const cachedDubs = dubCatalogCache.get(dubCacheKey);
      if (cachedDubs && Date.now() - cachedDubs.timestamp < 30 * 60 * 1e3) {
        for (const dt of cachedDubs.dubTracks) {
          if (!seenDubIds.has(dt.id)) {
            seenDubIds.add(dt.id);
            initialDubTracks.push(dt);
          }
        }
      }
      const primaryWarmTarget = primaryRewritten || verifiedResults.find((r) => Boolean(r.rewritten))?.rewritten;
      const backupWarmTarget = verifiedResults.find(
        (r) => Boolean(r.rewritten) && r.rewritten !== primaryWarmTarget
      )?.rewritten;
      if (primaryWarmTarget) {
        void prewarmFirstVariantAndSegment(primaryWarmTarget, { isBackup: false }).catch(() => {
        }).finally(() => {
          if (backupWarmTarget) {
            void prewarmFirstVariantAndSegment(backupWarmTarget, { isBackup: true }).catch(() => {
            });
          }
        });
      } else if (backupWarmTarget) {
        void prewarmFirstVariantAndSegment(backupWarmTarget, { isBackup: true }).catch(() => {
        });
      }
      let resolvedYoutubeId = "";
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
            const dateLabel = releaseProbe.relDate ? ` (${releaseProbe.relDate})` : "";
            effectiveUnavailableReason = `Coming Soon${dateLabel} \u2014 Watch the Official Trailer until premiere.`;
          } else {
            effectiveUnavailableReason = resolvedYoutubeId ? "Theatrical / Studio Exclusive \u2014 Playing Official Studio HD Presentation." : "Theatrical Release \u2014 Streaming rights are currently exclusive to theaters.";
          }
        }
      }
      const payload = {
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
      if (proxiedStreams.length > 0 || resolvedYoutubeId && (releaseProbe.isComingSoon || airStatus.isUnaired)) {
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
  app.disable("x-powered-by");
  app.disable("trust proxy");
  app.use(compression());
  const opaqueNodeId = process.env.NODE_ID && /^[a-zA-Z0-9-]{1,32}$/.test(process.env.NODE_ID) ? process.env.NODE_ID : "node-alpha";
  const ipSalt = process.env.RATE_LIMIT_SALT || randomBytes(16).toString("hex");
  const rateBuckets = /* @__PURE__ */ new Map();
  const inflightReadRequests = /* @__PURE__ */ new Map();
  app.use((req, res, next) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Accept-Encoding");
    const playbackPaths = [
      "/api/hls-proxy",
      "/api/hls-master",
      "/api/mp4-proxy",
      "/api/resolve-stream",
      "/api/prewarm-stream",
      "/api/subtitle-proxy"
    ];
    if (req.path === "/health" || !req.path.startsWith("/api/") || req.path === "/api/img" || playbackPaths.includes(req.path)) {
      next();
      return;
    }
    const rawIp = req.ip || req.socket.remoteAddress || "unknown";
    const hashedIp = createHash("sha256").update(`${ipSalt}:${rawIp}`).digest("hex");
    const now = Date.now();
    const bucket = rateBuckets.get(hashedIp);
    if (!bucket || now - bucket.windowStarted >= 6e4) {
      if (rateBuckets.size >= 1e4) {
        const oldest = rateBuckets.keys().next().value;
        if (oldest) rateBuckets.delete(oldest);
      }
      rateBuckets.set(hashedIp, { windowStarted: now, count: 1 });
    } else {
      bucket.count += 1;
      if (bucket.count > 240) {
        res.setHeader("Retry-After", "60");
        res.status(429).json({ error: "Too many requests" });
        return;
      }
    }
    next();
  });
  const healthHandler = (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ status: "ok", node: opaqueNodeId, ts: Date.now() });
  };
  app.get("/health", healthHandler);
  app.head("/health", healthHandler);
  app.options("/health", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    res.status(204).end();
  });
  const loadRemoteConfigSnapshot = () => {
    const publicPath = path.join(__dirname, "public", "remote-config.json");
    let snapshot = {};
    try {
      snapshot = JSON.parse(fs.readFileSync(publicPath, "utf8"));
    } catch {
    }
    const origin = process.env.PUBLIC_ORIGIN || "";
    const primaryApi = process.env.PRIMARY_API || origin;
    const primaryWeb = process.env.PRIMARY_WEB || origin;
    const backupApis = (process.env.BACKUP_APIS || "").split(",").map((value) => value.trim()).filter(Boolean);
    const backupWebs = (process.env.BACKUP_WEBS || "").split(",").map((value) => value.trim()).filter(Boolean);
    const configMirrors = (process.env.CONFIG_MIRRORS || "").split(",").map((value) => value.trim()).filter(Boolean);
    return {
      version: String(snapshot.version || "1"),
      primary_web: primaryWeb,
      backup_webs: backupWebs.length ? backupWebs : snapshot.backup_webs || [],
      primary_api: primaryApi,
      backup_apis: backupApis.length ? backupApis : snapshot.backup_apis || [],
      config_mirrors: configMirrors.length ? configMirrors : snapshot.config_mirrors || ["/remote-config.json", "/api/remote-config"],
      timeout_ms: 3e3,
      cache_ttl_seconds: Number(snapshot.cache_ttl_seconds) || 300,
      force_redirect_web: snapshot.force_redirect_web === true,
      maintenance_notice: typeof snapshot.maintenance_notice === "string" ? snapshot.maintenance_notice : null
    };
  };
  const coalesceInflight = (key, producer) => {
    const existing = inflightReadRequests.get(key);
    if (existing) return existing;
    const promise = producer();
    inflightReadRequests.set(key, promise);
    void promise.finally(() => inflightReadRequests.delete(key));
    return promise;
  };
  const serveRemoteConfig = async (req, res) => {
    const body = await coalesceInflight("remote-config", async () => ({
      status: 200,
      body: loadRemoteConfigSnapshot(),
      headers: {}
    }));
    const configBody = body.body;
    const serialized = JSON.stringify(configBody);
    const etag = `"${createHash("sha256").update(serialized).digest("base64url").slice(0, 24)}"`;
    res.setHeader("Cache-Control", `public, max-age=${configBody.cache_ttl_seconds}, stale-while-revalidate=60`);
    res.setHeader("ETag", etag);
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.status(body.status).json(configBody);
  };
  app.get("/remote-config.json", serveRemoteConfig);
  app.get("/api/remote-config", serveRemoteConfig);
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
  });
  const sendCachedJson = (req, res, body, cacheControl) => {
    const serialized = JSON.stringify(body);
    const etag = `"${createHash("sha256").update(serialized).digest("base64url").slice(0, 24)}"`;
    res.setHeader("Cache-Control", cacheControl);
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.status(200).json(body);
  };
  app.get("/api/hls.min.js", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    if (hlsMinJsBuffer) {
      res.send(hlsMinJsBuffer);
      return;
    }
    res.status(404).send("// hls.min.js not found");
  });
  app.get("/api/vast-proxy", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || !isPublicHttpUrl(rawUrl)) {
      res.status(400).json({ error: "Valid VAST URL required." });
      return;
    }
    try {
      const clientUa = String(req.headers["user-agent"] || "");
      const safeUa = clientUa && !/HeadlessChrome|Playwright|curl|wget/i.test(clientUa) ? clientUa : UPSTREAM_USER_AGENT;
      const upstreamRes = await fetchWithTimeout(
        rawUrl,
        {
          headers: {
            "User-Agent": safeUa,
            Accept: "application/xml, text/xml, */*;q=0.8",
            Referer: "https://stardusty.net/",
            Origin: "https://stardusty.net"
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
      res.setHeader("Content-Type", "text/xml; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache");
      res.send(xmlText);
    } catch {
      res.status(504).end();
    }
  });
  app.get("/api/trailer", async (req, res) => {
    const rawType = req.query.type === "tv" ? "tv" : req.query.type === "movie" ? "movie" : null;
    const rawId = Number(req.query.id);
    const title = String(req.query.title || "").trim();
    const imdbId = String(req.query.imdbId || "").trim();
    if (!rawType && !title) {
      res.status(400).json({ error: "A valid title type and TMDB ID or title are required." });
      return;
    }
    let type = rawType || "movie";
    let id = Number.isSafeInteger(rawId) && rawId > 0 && rawId < 9e7 ? rawId : 0;
    if (!id && (title || imdbId)) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId,
        tmdbId: ""
      }).catch(() => ({ tmdbId: "", imdbId, resolvedType: type }));
      const resolvedNum = Number(canonical.tmdbId);
      if (Number.isSafeInteger(resolvedNum) && resolvedNum > 0 && resolvedNum < 9e7) {
        id = resolvedNum;
        type = canonical.resolvedType || type;
      }
    }
    if (!id) {
      res.status(404).json({ error: "No official trailer is available for this title." });
      return;
    }
    const cacheKey = `${type}:${id}`;
    const cached = trailerLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      sendCachedJson(req, res, { key: cached.key }, "public, max-age=86400, stale-while-revalidate=21600");
      return;
    }
    const key = await fetchOfficialTmdbYouTubeId(type, String(id));
    if (!key) {
      res.status(404).json({ error: "No official trailer is available for this title." });
      return;
    }
    trailerLookupCache.set(cacheKey, {
      key,
      expiresAt: Date.now() + 24 * 60 * 60 * 1e3
    });
    sendCachedJson(req, res, { key }, "public, max-age=86400, stale-while-revalidate=21600");
  });
  app.get("/api/media-details", async (req, res) => {
    const rawType = req.query.type === "tv" ? "tv" : "movie";
    const rawId = Number(req.query.id);
    const title = String(req.query.title || "").trim();
    const imdbId = String(req.query.imdbId || "").trim();
    let type = rawType;
    let tmdbId = Number.isSafeInteger(rawId) && rawId > 0 && rawId < 9e7 ? rawId : 0;
    if (!tmdbId && (title || imdbId)) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId,
        tmdbId: ""
      }).catch(() => ({ tmdbId: "", imdbId, resolvedType: type }));
      const num = Number(canonical.tmdbId);
      if (Number.isSafeInteger(num) && num > 0 && num < 9e7) {
        tmdbId = num;
        type = canonical.resolvedType || type;
      }
    }
    if (!tmdbId) {
      res.status(404).json({ error: "Title details unavailable." });
      return;
    }
    const data = await fetchTmdbServerJson(
      `/${type}/${tmdbId}?language=en-US&append_to_response=credits,videos,external_ids`
    );
    if (!data) {
      res.status(503).json({ error: "Metadata temporarily unavailable." });
      return;
    }
    const overview = typeof data.overview === "string" && data.overview.trim().length > 0 ? data.overview.trim() : "";
    const runtimeMinutes = Number(data.runtime || (Array.isArray(data.episode_run_time) ? data.episode_run_time[0] : 0)) || 0;
    const runtime = type === "movie" ? runtimeMinutes >= 60 ? `${Math.floor(runtimeMinutes / 60)}h ${runtimeMinutes % 60}m` : runtimeMinutes > 0 ? `${runtimeMinutes}m` : void 0 : data.number_of_seasons ? `${data.number_of_seasons} ${data.number_of_seasons === 1 ? "Season" : "Seasons"}` : void 0;
    const cast = Array.isArray(data.credits?.cast) ? data.credits.cast.slice(0, 6).map((c) => String(c?.name || "")).filter(Boolean) : void 0;
    const crewDirEntry = Array.isArray(data.credits?.crew) ? data.credits.crew.find((c) => c?.job === "Director") : void 0;
    const creatorEntry = Array.isArray(data.created_by) ? data.created_by[0] : void 0;
    const seenCreditNames = /* @__PURE__ */ new Set();
    const creditProfiles = [];
    const leadEntry = crewDirEntry || creatorEntry;
    if (leadEntry?.name) {
      const leadName = String(leadEntry.name).trim();
      seenCreditNames.add(leadName.toLowerCase());
      creditProfiles.push({
        name: leadName,
        role: crewDirEntry ? "Director" : "Creator",
        profile_path: typeof leadEntry.profile_path === "string" ? leadEntry.profile_path : null
      });
    }
    if (Array.isArray(data.credits?.cast)) {
      for (const c of data.credits.cast.slice(0, 12)) {
        const name = String(c?.name || "").trim();
        if (!name || seenCreditNames.has(name.toLowerCase())) continue;
        seenCreditNames.add(name.toLowerCase());
        creditProfiles.push({
          name,
          role: String(c?.character || "").trim() || "Cast",
          profile_path: typeof c?.profile_path === "string" ? c.profile_path : null
        });
      }
    }
    const ytVideos = Array.isArray(data.videos?.results) ? data.videos.results.filter((v) => v?.site === "YouTube" && /^[\w-]{11}$/.test(String(v?.key || ""))) : [];
    const trailerKey = ytVideos.find((v) => v.type === "Trailer" && v.official)?.key || ytVideos.find((v) => v.type === "Trailer")?.key || ytVideos.find((v) => v.type === "Teaser")?.key || void 0;
    sendCachedJson(
      req,
      res,
      {
        tmdbId,
        imdbId: data.external_ids?.imdb_id || data.imdb_id || imdbId || "",
        overview,
        runtime,
        releaseDate: data.release_date || data.first_air_date || "",
        status: data.status || "",
        cast,
        creditProfiles,
        director: crewDirEntry?.name || creatorEntry?.name || void 0,
        trailerKey
      },
      "public, max-age=21600, stale-while-revalidate=86400"
    );
  });
  app.get("/api/title-logo", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : req.query.type === "movie" ? "movie" : null;
    const id = Number(req.query.id);
    if (!type || !Number.isSafeInteger(id) || id <= 0 || id >= 9e7) {
      res.status(400).json({ error: "A valid title type and TMDB ID are required." });
      return;
    }
    const cacheKey = `${type}:${id}`;
    const cached = titleLogoCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      sendCachedJson(req, res, { logo_path: cached.path }, "public, max-age=86400, stale-while-revalidate=21600");
      return;
    }
    const response = await fetchTmdbServerJson(`/${type}/${id}/images?include_image_language=en,null`);
    if (!response) {
      res.status(503).json({ error: "Title artwork is temporarily unavailable." });
      return;
    }
    const logos = Array.isArray(response.logos) ? response.logos.filter(
      (logo) => typeof logo?.file_path === "string" && /^\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(logo.file_path) && (logo.iso_639_1 === "en" || logo.iso_639_1 === null)
    ) : [];
    logos.sort((left, right) => {
      const languageRank = (language) => language === "en" ? 0 : 1;
      return languageRank(left.iso_639_1) - languageRank(right.iso_639_1) || (Number(right.vote_average) || 0) - (Number(left.vote_average) || 0) || (Number(right.width) || 0) - (Number(left.width) || 0);
    });
    const logoPath = logos[0]?.file_path ?? null;
    titleLogoCache.set(cacheKey, {
      path: logoPath,
      expiresAt: Date.now() + 6 * 60 * 60 * 1e3
    });
    sendCachedJson(req, res, { logo_path: logoPath }, "public, max-age=86400, stale-while-revalidate=21600");
  });
  app.get("/api/catalog/updates", async (req, res) => {
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=21600");
    if (catalogUpdatesSnapshot && Date.now() - catalogUpdatesSnapshot.syncedAt < CATALOG_SYNC_INTERVAL_MS) {
      sendCachedJson(req, res, catalogUpdatesSnapshot, "public, max-age=300, stale-while-revalidate=21600");
      return;
    }
    if (catalogUpdatesSnapshot) {
      res.setHeader("X-Catalog-Cache", "stale");
      sendCachedJson(req, res, catalogUpdatesSnapshot, "public, max-age=300, stale-while-revalidate=21600");
      void refreshCatalogUpdates().catch((error) => {
        console.warn("[catalog-sync] Refresh failed; keeping the last snapshot.", error);
      });
      return;
    }
    try {
      sendCachedJson(req, res, await refreshCatalogUpdates(), "public, max-age=300, stale-while-revalidate=21600");
    } catch (error) {
      console.warn("[catalog-sync] Initial refresh fallback engaged.", error);
      sendCachedJson(req, res, catalogUpdatesSnapshot || getFallbackCatalogUpdates(), "public, max-age=300, stale-while-revalidate=21600");
    }
  });
  const MAX_CONCURRENT_IMG_FETCHES = 16;
  const metahubTmdbLookupCache = /* @__PURE__ */ new Map();
  const metahubTmdbInflight = /* @__PURE__ */ new Map();
  let activeImgFetches = 0;
  const imgFetchWaiters = [];
  const acquireImgSlot = async () => {
    if (activeImgFetches < MAX_CONCURRENT_IMG_FETCHES) {
      activeImgFetches++;
      return;
    }
    await new Promise((resolve) => imgFetchWaiters.push(resolve));
    activeImgFetches++;
  };
  const releaseImgSlot = () => {
    activeImgFetches = Math.max(0, activeImgFetches - 1);
    const next = imgFetchWaiters.shift();
    if (next) next();
  };
  app.get("/api/img", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || !isPublicHttpUrl(rawUrl)) {
      res.status(400).end();
      return;
    }
    const targetUrl = rawUrl;
    res.setHeader("Access-Control-Allow-Origin", "*");
    const cached = imageBufferCache.get(targetUrl);
    if (cached && Date.now() - cached.timestamp < 6 * 60 * 60 * 1e3) {
      res.setHeader("Content-Type", cached.contentType);
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      res.send(cached.buffer);
      return;
    }
    const missedAt = imageMissCache.get(targetUrl);
    if (missedAt && Date.now() - missedAt < 30 * 60 * 1e3) {
      res.status(404).end();
      return;
    }
    const fetchImageCandidate = async (candidateUrl, timeoutMs = 2600) => {
      await acquireImgSlot();
      try {
        const r = await fetchWithTimeout(
          candidateUrl,
          {
            headers: {
              "User-Agent": UPSTREAM_USER_AGENT,
              Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
            }
          },
          timeoutMs
        );
        if (r.status === 404 || r.status === 410) return { buf: Buffer.alloc(0), ct: "", notFound: true };
        if (!r.ok) return null;
        const ct = r.headers.get("content-type") || "image/jpeg";
        if (!ct.startsWith("image/")) return null;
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
    const effectiveTargetUrl = isMetahubUrl ? targetUrl.replace(
      /(https?:\/\/images\.metahub\.space\/[^/]+\/)(?:small|medium)\//i,
      "$1large/"
    ) : /(?:i\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(targetUrl) ? targetUrl.replace(
      /\/(?:hqdefault|mqdefault|sddefault|default)\.(jpg|webp)(\?.*)?$/i,
      "/maxresdefault.$1$2"
    ) : targetUrl;
    let pending = inflightImageRequests.get(targetUrl);
    if (!pending) {
      pending = (async () => {
        let primaryNotFound = false;
        let resCandidate = null;
        if (!isMetahubUrl) {
          const primaryPromise = fetchImageCandidate(effectiveTargetUrl, 4500).then((attempt) => {
            if (attempt?.notFound) primaryNotFound = true;
            if (attempt && !attempt.notFound) return attempt;
            throw new Error("Primary miss");
          });
          const hedgeMirrorPromise = new Promise((resolve, reject) => {
            const t = setTimeout(async () => {
              if (primaryNotFound) {
                reject(new Error("Primary 404"));
                return;
              }
              const attempt = await fetchImageCandidate(
                `https://wsrv.nl/?url=${encodeURIComponent(effectiveTargetUrl)}`,
                3200
              );
              if (attempt && !attempt.notFound) resolve(attempt);
              else reject(new Error("Hedge miss"));
            }, 1350);
            primaryPromise.then(() => clearTimeout(t)).catch(() => {
            });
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
          for (const ytSize of ["sddefault", "hqdefault"]) {
            const ytFallback = effectiveTargetUrl.replace(/\/maxresdefault\.(jpg|webp)/i, `/${ytSize}.$1`);
            if (ytFallback !== effectiveTargetUrl) {
              const attempt = await fetchImageCandidate(ytFallback, 3e3);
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
            if (!tmdbMeta || Date.now() - tmdbMeta.timestamp > 30 * 60 * 1e3) {
              let lookupPromise = metahubTmdbInflight.get(imdbCode);
              if (!lookupPromise) {
                lookupPromise = Promise.race([
                  fetchTmdbServerJson(`/find/${encodeURIComponent(imdbCode)}?external_source=imdb_id`).then(
                    (findData) => {
                      const hit = findData?.movie_results?.[0] || findData?.tv_results?.[0];
                      return {
                        backdropPath: typeof hit?.backdrop_path === "string" ? hit.backdrop_path : "",
                        posterPath: typeof hit?.poster_path === "string" ? hit.poster_path : ""
                      };
                    }
                  ),
                  new Promise((resolve) => setTimeout(() => resolve(null), 1e3))
                ]).catch(() => null).finally(() => {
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
              const tmdbArtUrl = artKind === "background" && tmdbMeta.backdropPath ? `https://image.tmdb.org/t/p/original${tmdbMeta.backdropPath}` : tmdbMeta.posterPath ? `https://image.tmdb.org/t/p/original${tmdbMeta.posterPath}` : tmdbMeta.backdropPath ? `https://image.tmdb.org/t/p/original${tmdbMeta.backdropPath}` : "";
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
            if (imageMissCache.size > 2e3) imageMissCache.clear();
            imageMissCache.set(targetUrl, Date.now());
          }
          return null;
        }
        if (!resCandidate && !primaryNotFound) {
          const mirrorAttempt = await fetchImageCandidate(
            `https://images.weserv.nl/?url=${encodeURIComponent(effectiveTargetUrl)}`,
            3e3
          );
          if (mirrorAttempt && !mirrorAttempt.notFound) {
            resCandidate = mirrorAttempt;
          }
        }
        if (!resCandidate && /image\.tmdb\.org\/t\/p\/(original|w1280|w780)\//i.test(effectiveTargetUrl)) {
          const stepDowns = effectiveTargetUrl.includes("/t/p/original/") ? ["w1280", "w780", "w500"] : effectiveTargetUrl.includes("/t/p/w1280/") ? ["w780", "w500"] : ["w500"];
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
        if (primaryNotFound) {
          if (imageMissCache.size > 2e3) imageMissCache.clear();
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
      res.setHeader("Content-Type", result.ct);
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      res.send(result.buf);
      return;
    }
    res.status(404).end();
  });
  app.get("/api/hls-master", (req, res) => {
    const encoded = String(req.query.v || "").trim();
    const apidRaw = Number(req.query.apid);
    const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
    const strictHd = req.query.strictHd === "1";
    const apidSuffix = apid > 0 ? `&apid=${apid}` : "";
    const strictHdSuffix = strictHd ? "&strictHd=1" : "";
    if (!encoded) {
      res.status(400).send("Missing variants payload");
      return;
    }
    try {
      const jsonStr = Buffer.from(encoded, "base64url").toString("utf8");
      const parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        res.status(400).send("Invalid variants");
        return;
      }
      const lines = ["#EXTM3U", "#EXT-X-VERSION:3"];
      const validRaw = [...parsed].filter((v) => v && typeof v.url === "string" && isPublicHttpUrl(v.url) && Number(v.height) > 0).map((v) => ({
        url: String(v.url),
        height: Math.round(Number(v.height)),
        width: Math.round(Number(v.width) || Math.round(Number(v.height) * 16 / 9)),
        bandwidth: Math.round(Number(v.bandwidth) || Number(v.height) * 3500)
      }));
      const sorted = strictHd ? filterAndSortMasterVariants(validRaw, 1080) : [...validRaw].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
      if (sorted.length === 0) {
        res.status(400).send("No valid stream variants");
        return;
      }
      for (const v of sorted) {
        const label = v.height >= 2160 ? "4K" : `${v.height}p`;
        registerIptvHost(v.url);
        lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${v.width}x${v.height},NAME="${label}"`);
        lines.push(`/api/hls-proxy?url=${encodeURIComponent(v.url)}${apidSuffix}${strictHdSuffix}`);
      }
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.send(lines.join("\n") + "\n");
    } catch {
      res.status(400).send("Malformed master playlist payload");
    }
  });
  const setMobileProxyCorsHeaders = (res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  };
  app.options(["/api/hls-proxy", "/api/mp4-proxy", "/api/hls-master"], (_req, res) => {
    setMobileProxyCorsHeaders(res);
    res.setHeader("Access-Control-Max-Age", "86400");
    res.status(204).end();
  });
  const fetchUpstreamHlsBuffered = async (targetUrl, apid, strictHd, cacheKey) => {
    const reqHeaders = getUpstreamStreamHeaders(targetUrl);
    const isVidSparkUrl = isVidSparkCdnUrl(targetUrl);
    const looksLikeM3u8ByUrl = targetUrl.includes(".m3u8") || /\/proxy(?:\/|\?|$)/i.test(targetUrl);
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
          { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
          timeoutMs
        );
      }
    }
    if (!upstream.ok && upstream.status !== 206) {
      upstreamHostHealth.markFailure(currentTargetUrl);
      return { kind: "error", status: upstream.status, message: `Upstream error ${upstream.status}` };
    }
    upstreamHostHealth.markSuccess(currentTargetUrl);
    const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
    const rawBuf = Buffer.from(await upstream.arrayBuffer());
    const headText = rawBuf.subarray(0, 64).toString("utf8").trimStart();
    if (headText.startsWith("#EXTM3U")) {
      const rawStr = rawBuf.toString("utf8");
      const rewritten = rewriteAndPrioritizeM3u8(rawStr, currentTargetUrl, apid, strictHd);
      const ttlMs = resolveM3u8CacheTtlMs(rawStr);
      const isLive = ttlMs <= 5e3;
      cacheM3u8Playlist(cacheKey, rewritten, ttlMs);
      return { kind: "m3u8", content: rewritten, ttlMs, isLive };
    }
    let cleanSegment = unwrapTsSegmentIfNeeded(rawBuf);
    if (apid > 0) {
      let folderPids;
      try {
        folderPids = knownAudioPidsByOriginPath.get(new URL(".", currentTargetUrl).href);
      } catch {
        folderPids = void 0;
      }
      cleanSegment = filterTsAudioPid(cleanSegment, apid, folderPids);
    }
    if (cleanSegment.byteLength === 0) {
      return { kind: "error", status: 502, message: "Empty upstream segment" };
    }
    if (isPoisonedDummySegment(cleanSegment, contentType)) {
      upstreamHostHealth.markFailure(currentTargetUrl);
      return { kind: "error", status: 502, message: "Invalid decoy media segment" };
    }
    const detectedMime = detectHlsSegmentMimeType(cleanSegment, currentTargetUrl, contentType);
    cacheSegmentBuffer(cacheKey, cleanSegment, detectedMime);
    return { kind: "segment", buffer: cleanSegment, contentType: detectedMime };
  };
  const scheduleSegmentReadAhead = (servedCacheKey) => {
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
      ).catch(() => ({ kind: "error", status: 502, message: "Prefetch miss" })).finally(() => {
        activePrefetchCount = Math.max(0, activePrefetchCount - 1);
        inflightHlsRequests.delete(next.cacheKey);
      });
      inflightHlsRequests.set(next.cacheKey, prefetchPromise);
    }
  };
  app.get("/api/hls-proxy", async (req, res) => {
    const targetUrl = String(req.query.url || "");
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send("Invalid URL");
      return;
    }
    const apidRaw = Number(req.query.apid);
    const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
    const strictHd = req.query.strictHd === "1";
    const cacheKey = `${targetUrl}${apid > 0 ? `|apid=${apid}` : ""}${strictHd ? "|strictHd=1" : ""}`;
    setMobileProxyCorsHeaders(res);
    const cachedM3u8 = m3u8PlaylistCache.get(cacheKey);
    if (cachedM3u8 && Date.now() - cachedM3u8.timestamp < cachedM3u8.ttlMs) {
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        cachedM3u8.ttlMs <= 5e3 ? "no-cache, no-store, must-revalidate" : "public, max-age=60"
      );
      res.send(cachedM3u8.content);
      return;
    }
    if (!req.headers.range) {
      const cachedSeg = getSegmentFromCacheLru(cacheKey);
      if (cachedSeg) {
        res.setHeader("Content-Type", cachedSeg.contentType || "video/mp2t");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Content-Length", String(cachedSeg.buffer.byteLength));
        res.setHeader("Cache-Control", "public, max-age=7200, immutable");
        res.send(cachedSeg.buffer);
        scheduleSegmentReadAhead(cacheKey);
        return;
      }
    }
    try {
      const isVidSparkUrl = isVidSparkCdnUrl(targetUrl);
      const looksLikeM3u8ByUrl = targetUrl.includes(".m3u8") || /\/proxy(?:\/|\?|$)/i.test(targetUrl);
      if (req.headers.range && !looksLikeM3u8ByUrl && apid === 0 && !isVidSparkUrl) {
        const reqHeaders = getUpstreamStreamHeaders(targetUrl);
        reqHeaders["Range"] = String(req.headers.range);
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
        const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
        const upstreamLenHeader = Number(upstream.headers.get("content-length") || 0);
        if (upstream.status === 206 || Boolean(upstream.headers.get("content-range"))) {
          res.status(206);
        }
        res.setHeader("Content-Type", detectHlsSegmentMimeType(Buffer.alloc(0), targetUrl, contentType));
        res.setHeader("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
        const contentRange = upstream.headers.get("content-range");
        if (contentRange) res.setHeader("Content-Range", contentRange);
        res.setHeader("Cache-Control", "public, max-age=7200, immutable");
        if (upstreamLenHeader > 0) res.setHeader("Content-Length", String(upstreamLenHeader));
        if (upstream.body) {
          const nodeStream = Readable.fromWeb(upstream.body);
          nodeStream.pipe(res);
          req.on("close", () => {
            nodeStream.destroy();
          });
          return;
        }
        res.send(Buffer.from(await upstream.arrayBuffer()));
        return;
      }
      let inflight = inflightHlsRequests.get(cacheKey);
      if (!inflight) {
        const fetchWithTransientRetry = async () => {
          const retryDelaysMs = [150, 400];
          let lastResult = null;
          for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
            try {
              const out = await fetchUpstreamHlsBuffered(targetUrl, apid, strictHd, cacheKey);
              if (out.kind !== "error" || out.status !== 502 && out.status !== 503 && out.status !== 504 && out.status !== 429 || attempt === retryDelaysMs.length) {
                return out;
              }
              lastResult = out;
            } catch {
              if (attempt === retryDelaysMs.length) {
                return { kind: "error", status: 502, message: "Stream proxy error" };
              }
            }
            await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
          }
          return lastResult || { kind: "error", status: 502, message: "Stream proxy error" };
        };
        inflight = fetchWithTransientRetry().finally(() => {
          inflightHlsRequests.delete(cacheKey);
        });
        inflightHlsRequests.set(cacheKey, inflight);
      }
      const resolved = await inflight;
      if (resolved.kind === "error") {
        res.status(resolved.status).send(resolved.message);
        return;
      }
      if (resolved.kind === "m3u8") {
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
        res.setHeader(
          "Cache-Control",
          resolved.isLive ? "no-cache, no-store, must-revalidate" : "public, max-age=60"
        );
        res.send(resolved.content);
        return;
      }
      res.setHeader("Content-Type", resolved.contentType);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Length", String(resolved.buffer.byteLength));
      res.setHeader("Cache-Control", "public, max-age=7200, immutable");
      res.send(resolved.buffer);
      scheduleSegmentReadAhead(cacheKey);
    } catch {
      upstreamHostHealth.markFailure(targetUrl);
      if (!res.headersSent) {
        res.status(502).send("Stream proxy error");
      }
    }
  });
  app.get("/api/mp4-proxy", async (req, res) => {
    const targetUrl = String(req.query.url || "");
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send("Invalid URL");
      return;
    }
    setMobileProxyCorsHeaders(res);
    try {
      const headers = {
        "User-Agent": UPSTREAM_USER_AGENT
      };
      if (req.headers.range) {
        headers["Range"] = String(req.headers.range);
      }
      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers, redirect: "follow" },
        15e3
      );
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream MP4 error ${upstream.status}`);
        return;
      }
      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader("Content-Type", upstream.headers.get("content-type") || "video/mp4");
      res.setHeader("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
      const contentLen = upstream.headers.get("content-length");
      if (contentLen) res.setHeader("Content-Length", contentLen);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) res.setHeader("Content-Range", contentRange);
      res.setHeader("Cache-Control", "public, max-age=3600");
      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body);
        nodeStream.pipe(res);
        req.on("close", () => {
          nodeStream.destroy();
        });
        return;
      }
      res.end();
    } catch {
      if (!res.headersSent) {
        res.status(502).send("MP4 proxy error");
      }
    }
  });
  app.get("/api/subtitles.vtt", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "text/vtt; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send("WEBVTT\n\n");
  });
  app.get("/api/subtitles", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const tmdbId = String(req.query.tmdbId || "").trim();
    const imdbId = String(req.query.imdbId || "").trim();
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const cacheKey = `${type}:${tmdbId}:${imdbId}:${season}:${episode}`;
    const cached = subtitleCatalogCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 30 * 60 * 1e3) {
      res.json({ subtitles: cached.tracks });
      return;
    }
    try {
      let cleanImdb = /^tt\d{6,10}$/.test(imdbId) ? imdbId : "";
      const cleanTmdb = /^\d{1,9}$/.test(tmdbId) ? tmdbId : "";
      if (!cleanImdb && cleanTmdb) {
        const ext = await fetchTmdbServerJson(`/${type}/${cleanTmdb}/external_ids`);
        if (ext?.imdb_id && /^tt\d{6,10}$/.test(String(ext.imdb_id))) {
          cleanImdb = String(ext.imdb_id);
        }
      }
      const wyzieApiKey = String(process.env.WYZIE_API_KEY || "").trim();
      const fetchWyzieTracks = async () => {
        if (!wyzieApiKey || !cleanImdb && !cleanTmdb) return [];
        try {
          const params = new URLSearchParams({
            key: wyzieApiKey,
            id: cleanImdb || cleanTmdb,
            format: "vtt"
          });
          if (type === "tv") {
            params.set("season", String(season));
            params.set("episode", String(episode));
          }
          const wRes = await fetchWithTimeout(
            `https://sub.wyzie.io/search?${params.toString()}`,
            { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
            3200
          );
          if (!wRes.ok) return [];
          const rows = await wRes.json();
          if (!Array.isArray(rows)) return [];
          const tracks = [];
          const seenLang = /* @__PURE__ */ new Set();
          for (const row of rows) {
            if (!row?.url || !/^https?:\/\//i.test(row.url)) continue;
            const code = normalizeSubtitleLangCode(row.language || row.display || "en");
            if (seenLang.has(code)) continue;
            seenLang.add(code);
            tracks.push({
              label: String(row.display || row.language || "English").trim(),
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
        cleanTmdb ? fetchVidSparkSource(type, cleanTmdb, season, episode, "p9fx") : Promise.resolve(null),
        cleanTmdb ? extractMoviesApiStreams(type, cleanTmdb, season, episode) : Promise.resolve({ streams: [], tracks: [] }),
        cleanImdb ? fetchOpenSubtitlesTracks(type, cleanImdb, season, episode) : Promise.resolve([]),
        fetchWyzieTracks()
      ]);
      const merged = [];
      const seen = /* @__PURE__ */ new Set();
      const pushUnique = (t) => {
        const key = `${t.lang.toLowerCase()}::${t.label.toLowerCase()}`;
        if (!t.url || seen.has(key)) return;
        seen.add(key);
        merged.push(t);
      };
      for (const s of p9fxRes?.sources || []) {
        for (const t of s.tracks || []) {
          if (!t?.file || !/^https?:\/\//i.test(t.file)) continue;
          const label = String(t.label || "English").trim();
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
      if (merged.length > 0) {
        subtitleCatalogCache.set(cacheKey, { tracks: merged, timestamp: Date.now() });
        res.setHeader("Cache-Control", "public, max-age=1800");
      } else {
        res.setHeader("Cache-Control", "no-store");
      }
      res.json({ subtitles: merged });
    } catch {
      res.json({ subtitles: [] });
    }
  });
  app.get("/api/subtitle-proxy", async (req, res) => {
    const targetUrl = String(req.query.url || "").trim();
    if (!targetUrl || !isPublicHttpUrl(targetUrl)) {
      res.status(400).send("Invalid subtitle URL");
      return;
    }
    try {
      const subHeaders = { "User-Agent": UPSTREAM_USER_AGENT };
      if (targetUrl.includes("moviesapi.to")) {
        subHeaders.Origin = MOVIESAPI_ORIGIN;
        subHeaders.Referer = `${MOVIESAPI_ORIGIN}/`;
      } else if (targetUrl.includes("vidspark.to")) {
        subHeaders.Origin = VIDSPARK_ORIGIN;
        subHeaders.Referer = `${VIDSPARK_ORIGIN}/`;
      }
      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers: subHeaders },
        6e3
      );
      if (!upstream.ok) {
        res.status(upstream.status).send("WEBVTT\n\n");
        return;
      }
      let text = (await upstream.text()).replace(/^\uFEFF/, "");
      if (!text.trimStart().startsWith("WEBVTT")) {
        text = "WEBVTT\n\n" + text.replace(/\r\n/g, "\n").replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
      }
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", "text/vtt; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(text);
    } catch {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", "text/vtt; charset=utf-8");
      res.send("WEBVTT\n\n");
    }
  });
  app.get("/api/dub-languages", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const imdbId = String(req.query.imdbId || "");
    const tmdbId = String(req.query.tmdbId || "");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || "").trim();
    const category = String(req.query.category || "");
    const preferredLang = String(req.query.preferredLang || "").trim().toLowerCase();
    const priorityLang = String(req.query.priorityLang || "").trim().toLowerCase();
    const isLive = req.query.isLive === "1" || category === "livetv";
    const existingProxiedStreams = String(req.query.existingStreams || "").split("|").map((s) => s.trim()).filter(Boolean);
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
        preferredLang: preferredLang || void 0,
        priorityLang: priorityLang || void 0
      });
      res.setHeader("Cache-Control", "public, max-age=1800");
      res.json({
        ...result,
        dubTracks: deduplicateDubTracks(result.dubTracks || [])
      });
    } catch {
      res.json({ dubTracks: [] });
    }
  });
  app.get("/api/resolve-dub", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const imdbId = String(req.query.imdbId || "");
    const tmdbId = String(req.query.tmdbId || "");
    const title = String(req.query.title || "Featured Stream");
    const category = String(req.query.category || "");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const audioLang = String(req.query.audioLang || "hi").toLowerCase();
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
      const matchingStreams = uniqueDubs.map((d) => d.streamUrl).filter((u) => Boolean(u));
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
  app.get("/api/resolve-youtube", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const title = String(req.query.title || "Featured Stream");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const category = String(req.query.category || "");
    const tmdbId = String(req.query.tmdbId || "");
    const trailerKey = String(req.query.trailerKey || "Way9Dexny3w");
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
  app.get("/api/prewarm-stream", (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const imdbId = String(req.query.imdbId || "");
    const tmdbId = String(req.query.tmdbId || "");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || "").trim();
    const category = String(req.query.category || "");
    const server = String(req.query.server || "vidqueen_auto");
    if (!title && !tmdbId && !imdbId) {
      res.status(400).json({ warmed: false });
      return;
    }
    const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
    const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();
    const cacheKey = `v12:${type}:${streamKeyId}:${season}:${episode}:${title}`;
    const alreadyCached = streamResolveCache.get(cacheKey);
    if (alreadyCached && Date.now() - alreadyCached.timestamp < 15 * 60 * 1e3 && alreadyCached.proxiedStreams.length > 0) {
      res.status(200).json({ warmed: true, cached: true });
      return;
    }
    void resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title: title || "Stream",
      category,
      trailerKey: "Way9Dexny3w",
      server
    }).catch(() => {
    });
    res.status(202).json({ warmed: true, cached: false });
  });
  const VERIFY_4K_TTL_MS = 6 * 60 * 60 * 1e3;
  const verify4KCache = /* @__PURE__ */ new Map();
  const extractMaxHeightFromResolved = (resolved) => {
    let maxHeight = 0;
    const qSources = resolved.qualitySources || {};
    const hasEntry = (val) => typeof val === "string" && val.length > 0 || Array.isArray(val) && val.length > 0;
    if (hasEntry(qSources["4K"]) || hasEntry(qSources["2160p"]) || hasEntry(qSources["2160"])) {
      maxHeight = Math.max(maxHeight, 2160);
    }
    if (hasEntry(qSources["1080p"]) || hasEntry(qSources["1080"])) {
      maxHeight = Math.max(maxHeight, 1080);
    }
    if (hasEntry(qSources["720p"]) || hasEntry(qSources["720"])) {
      maxHeight = Math.max(maxHeight, 720);
    }
    if (hasEntry(qSources["480p"]) || hasEntry(qSources["480"])) {
      maxHeight = Math.max(maxHeight, 480);
    }
    if (Array.isArray(qSources["availableHeights"])) {
      for (const h of qSources["availableHeights"]) {
        if (typeof h === "number" && h > maxHeight) maxHeight = h;
      }
    }
    if (Array.isArray(resolved.verifiedCandidates)) {
      for (const c of resolved.verifiedCandidates) {
        if (c && typeof c.maxHeight === "number" && c.maxHeight > maxHeight) {
          maxHeight = c.maxHeight;
        }
      }
    }
    return maxHeight;
  };
  app.get("/api/resolve-stream", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const imdbId = String(req.query.imdbId || "");
    const tmdbId = String(req.query.tmdbId || "");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || "Featured Stream");
    const category = String(req.query.category || "");
    const trailerKey = String(req.query.trailerKey || "Way9Dexny3w");
    const server = String(req.query.server || "vidqueen_auto");
    const isLive = req.query.isLive === "1" || category === "livetv";
    const comingSoon = req.query.comingSoon === "1";
    const liveStreamUrls = String(req.query.streamUrls || "").split("|").map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u));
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
        requireYoutube: server === "official_cinema" || req.query.requireYoutube === "1",
        isLive,
        comingSoon,
        liveStreamUrls,
        server
      });
      const rankedCandidates = resolved.verifiedCandidates && resolved.verifiedCandidates.length > 0 ? rankVidQueenCandidates(resolved.verifiedCandidates, server) : null;
      let orderedStreams = rankedCandidates ? rankedCandidates.map((c) => c.proxiedUrl) : [...resolved.proxiedStreams];
      let responseDubTracks = [...resolved.dubTracks || []];
      const requestedLang = String(req.query.preferredLang || "").trim().toLowerCase() || (server === "vidhindi" ? "hi" : "");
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
              new Promise(
                (resolve) => setTimeout(() => resolve({ dubTracks: [] }), 3600)
              )
            ]);
            const langTrack = targetedDubs.dubTracks.find((d) => d.lang === requestedLang && d.streamUrl);
            if (langTrack?.streamUrl) {
              orderedStreams = [langTrack.streamUrl, ...orderedStreams.filter((u) => u !== langTrack.streamUrl)];
              responseDubTracks = [langTrack, ...responseDubTracks.filter((d) => d.id !== langTrack.id)];
            }
          } catch {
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
            has4K: mh >= 2e3,
            expiresAt: Date.now() + VERIFY_4K_TTL_MS
          });
        }
      }
      res.setHeader(
        "Cache-Control",
        orderedStreams.length > 0 ? "private, max-age=60" : "no-store"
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
        youtubeId: trailerKey && /^[\w-]{11}$/.test(trailerKey) ? trailerKey : "Way9Dexny3w",
        title,
        isLive,
        timestamp: Date.now()
      });
    }
  });
  app.get("/api/verified-4k", (_req, res) => {
    const now = Date.now();
    const results = {};
    for (const [key, entry] of verify4KCache.entries()) {
      if (entry.expiresAt > now) {
        results[key] = { maxHeight: entry.maxHeight, has4K: entry.has4K };
      }
    }
    return res.json({ results });
  });
  app.get("/api/verify-4k", async (req, res) => {
    const rawItems = String(req.query.items || "").split(",").map((s) => s.trim()).filter((s) => /^(movie|tv):\d{1,9}$/.test(s)).slice(0, 6);
    if (rawItems.length === 0) {
      return res.json({ results: {} });
    }
    const now = Date.now();
    const results = {};
    const toProbe = [];
    for (const key of rawItems) {
      const cached = verify4KCache.get(key);
      if (cached && cached.expiresAt > now) {
        results[key] = { maxHeight: cached.maxHeight, has4K: cached.has4K };
      } else {
        toProbe.push(key);
      }
    }
    for (let i = 0; i < toProbe.length; i += 2) {
      const chunk = toProbe.slice(i, i + 2);
      await Promise.all(
        chunk.map(async (key) => {
          const [typeRaw, idStr] = key.split(":");
          const type = typeRaw === "tv" ? "tv" : "movie";
          try {
            const resolved = await Promise.race([
              resolveStreamForRequest({
                type,
                imdbId: "",
                tmdbId: idStr,
                season: 1,
                episode: 1,
                title: key,
                category: "",
                trailerKey: "",
                requireYoutube: false,
                isLive: false,
                comingSoon: false,
                liveStreamUrls: [],
                server: "vidqueen_auto"
              }),
              new Promise((r) => setTimeout(() => r(null), 7500))
            ]);
            if (!resolved) return;
            const maxHeight = extractMaxHeightFromResolved(resolved);
            if (maxHeight > 0) {
              const entry = {
                maxHeight,
                has4K: maxHeight >= 2e3,
                expiresAt: now + VERIFY_4K_TTL_MS
              };
              verify4KCache.set(key, entry);
              results[key] = { maxHeight: entry.maxHeight, has4K: entry.has4K };
            }
          } catch {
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
  const DATA_DIR = path.join(__dirname, "data");
  const WATCH_PARTY_FILE = path.join(DATA_DIR, "watch-party-rooms.json");
  const REPORTS_FILE = path.join(DATA_DIR, "reports.json");
  const REFERRALS_FILE = path.join(DATA_DIR, "referrals.json");
  const ensureDataDir = () => {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch {
    }
  };
  const WATCH_PARTY_TTL_MS = 12 * 60 * 60 * 1e3;
  const WATCH_PARTY_MAX_ROOMS = 400;
  const WATCH_PARTY_MAX_MESSAGES = 200;
  const WATCH_PARTY_TYPING_TTL_MS = 4500;
  const watchPartyRooms = /* @__PURE__ */ new Map();
  const getActiveTypers = (room) => {
    const now = Date.now();
    const active = [];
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
    }
  };
  try {
    if (fs.existsSync(WATCH_PARTY_FILE)) {
      const saved = JSON.parse(fs.readFileSync(WATCH_PARTY_FILE, "utf8"));
      const now = Date.now();
      if (Array.isArray(saved)) {
        for (const raw of saved) {
          if (!raw?.code || now - Number(raw.updatedAt || 0) > WATCH_PARTY_TTL_MS) continue;
          watchPartyRooms.set(String(raw.code), {
            code: String(raw.code),
            hostId: String(raw.hostId || ""),
            hostOnlyControl: typeof raw.hostOnlyControl === "boolean" ? raw.hostOnlyControl : true,
            createdAt: Number(raw.createdAt || now),
            updatedAt: Number(raw.updatedAt || now),
            media: raw.media || null,
            isPlaying: Boolean(raw.isPlaying),
            currentTime: Number(raw.currentTime || 0),
            playbackUpdatedAt: Number(raw.playbackUpdatedAt || now),
            members: new Map(Array.isArray(raw.members) ? raw.members : []),
            messages: Array.isArray(raw.messages) ? raw.messages : [],
            typingUsers: /* @__PURE__ */ new Map(),
            clients: /* @__PURE__ */ new Set()
          });
        }
      }
    }
  } catch {
  }
  const makePartyCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return watchPartyRooms.has(code) ? makePartyCode() : code;
  };
  const normalizePartyCode = (raw) => String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const sanitizePartyName = (raw) => {
    const clean = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return clean || "Guest";
  };
  const serializePartyRoom = (room) => {
    const now = Date.now();
    for (const [mid, member] of room.members.entries()) {
      if (now - member.lastSeen > 15 * 6e4 && mid !== room.hostId) {
        room.members.delete(mid);
      }
    }
    const elapsedSec = room.isPlaying ? Math.max(0, (now - room.playbackUpdatedAt) / 1e3) : 0;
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
  const broadcastPartyEvent = (room, eventName, payload) => {
    const serialized = `event: ${eventName}
data: ${JSON.stringify(payload)}

`;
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
      const oldest = Array.from(watchPartyRooms.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt).slice(0, 60);
      for (const [code] of oldest) {
        watchPartyRooms.delete(code);
      }
    }
  };
  app.use("/api/watch-party", express.json({ limit: "1.5mb" }));
  app.post("/api/watch-party/create", (req, res) => {
    pruneWatchPartyRooms();
    const hostId = String(req.body?.userId || `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 48);
    const hostName = sanitizePartyName(req.body?.userName);
    const mediaRaw = req.body?.media;
    const media = mediaRaw && typeof mediaRaw === "object" && mediaRaw.title ? {
      id: String(mediaRaw.id || mediaRaw.tmdbId || "").slice(0, 64),
      tmdbId: Number.isFinite(Number(mediaRaw.tmdbId)) ? Number(mediaRaw.tmdbId) : void 0,
      imdbId: typeof mediaRaw.imdbId === "string" ? mediaRaw.imdbId.slice(0, 24) : void 0,
      media_type: mediaRaw.media_type === "tv" ? "tv" : "movie",
      title: String(mediaRaw.title).slice(0, 140),
      poster_path: typeof mediaRaw.poster_path === "string" ? mediaRaw.poster_path.slice(0, 400) : void 0,
      backdrop_path: typeof mediaRaw.backdrop_path === "string" ? mediaRaw.backdrop_path.slice(0, 400) : void 0,
      season: Number.isFinite(Number(mediaRaw.season)) ? Math.max(1, Number(mediaRaw.season)) : 1,
      episode: Number.isFinite(Number(mediaRaw.episode)) ? Math.max(1, Number(mediaRaw.episode)) : 1
    } : null;
    const code = makePartyCode();
    const now = Date.now();
    const room = {
      code,
      hostId,
      hostOnlyControl: typeof req.body?.hostOnlyControl === "boolean" ? req.body.hostOnlyControl : true,
      createdAt: now,
      updatedAt: now,
      media,
      isPlaying: false,
      currentTime: Math.max(0, Number(req.body?.currentTime) || 0),
      playbackUpdatedAt: now,
      members: /* @__PURE__ */ new Map([[hostId, { id: hostId, name: hostName, isHost: true, lastSeen: now }]]),
      messages: [
        {
          id: `sys-${now}`,
          senderId: "system",
          senderName: "Watch Party",
          text: `${hostName} created room ${code}`,
          createdAt: now,
          system: true
        }
      ],
      typingUsers: /* @__PURE__ */ new Map(),
      clients: /* @__PURE__ */ new Set()
    };
    watchPartyRooms.set(code, room);
    persistWatchPartyRooms();
    return res.status(201).json(serializePartyRoom(room));
  });
  app.get("/api/watch-party/:code", (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: "Watch Party room not found or expired." });
    }
    return res.json(serializePartyRoom(room));
  });
  app.get("/api/watch-party/:code/events", (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: "Watch Party room not found or expired." });
    }
    const userId = String(req.query.userId || "").slice(0, 48);
    const userName = sanitizePartyName(req.query.userName);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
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
        const joinMsg = {
          id: `sys-join-${userId}-${now}`,
          senderId: "system",
          senderName: "Watch Party",
          text: `${userName} joined the room`,
          createdAt: now,
          system: true
        };
        room.messages.push(joinMsg);
        if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) room.messages.shift();
        broadcastPartyEvent(room, "chat", joinMsg);
      }
    }
    room.clients.add(res);
    room.updatedAt = now;
    res.write(`event: state
data: ${JSON.stringify(serializePartyRoom(room))}

`);
    broadcastPartyEvent(room, "presence", {
      members: serializePartyRoom(room).members
    });
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
        if (userId && room.members.has(userId)) {
          const m = room.members.get(userId);
          m.lastSeen = Date.now();
        }
      } catch {
        clearInterval(keepAlive);
      }
    }, 2e4);
    req.on("close", () => {
      clearInterval(keepAlive);
      room.clients.delete(res);
      if (userId && room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, "typing", {
          typers: getActiveTypers(room)
        });
      }
      room.updatedAt = Date.now();
    });
  });
  app.post("/api/watch-party/:code/action", (req, res) => {
    const code = normalizePartyCode(req.params.code);
    const room = watchPartyRooms.get(code);
    if (!room) {
      return res.status(404).json({ error: "Watch Party room not found or expired." });
    }
    const type = String(req.body?.type || "");
    const userId = String(req.body?.userId || "").slice(0, 48);
    const userName = sanitizePartyName(req.body?.userName);
    const now = Date.now();
    room.updatedAt = now;
    if (userId && type !== "leave") {
      room.members.set(userId, {
        id: userId,
        name: userName,
        isHost: userId === room.hostId,
        lastSeen: now
      });
    }
    const isHostUser = Boolean(userId && userId === room.hostId);
    if ((type === "play" || type === "pause" || type === "seek" || type === "media" || type === "sync") && room.hostOnlyControl && !isHostUser) {
      return res.status(403).json({ error: "Host-only playback control is active." });
    }
    if (type === "typing") {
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
        broadcastPartyEvent(room, "typing", {
          typers: getActiveTypers(room)
        });
      }
      return res.json(serializePartyRoom(room));
    }
    if (type === "host-lock") {
      if (!isHostUser) {
        return res.status(403).json({ error: "Only the room host can change playback permissions." });
      }
      const nextLock = typeof req.body?.hostOnlyControl === "boolean" ? req.body.hostOnlyControl : !room.hostOnlyControl;
      if (nextLock !== room.hostOnlyControl) {
        room.hostOnlyControl = nextLock;
        const lockMsg = {
          id: `sys-lock-${now}-${Math.random().toString(36).slice(2, 5)}`,
          senderId: "system",
          senderName: "Watch Party",
          text: nextLock ? `${userName} enabled Host-only playback control` : `${userName} allowed everyone to control playback`,
          createdAt: now,
          system: true
        };
        room.messages.push(lockMsg);
        if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
          room.messages.shift();
        }
        broadcastPartyEvent(room, "chat", lockMsg);
        broadcastPartyEvent(room, "state", serializePartyRoom(room));
      }
    } else if (type === "play" || type === "pause" || type === "seek") {
      const nextTime = Number(req.body?.currentTime);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        room.currentTime = Number(nextTime.toFixed(2));
      }
      if (type === "play") room.isPlaying = true;
      if (type === "pause") room.isPlaying = false;
      room.playbackUpdatedAt = now;
      broadcastPartyEvent(room, "playback", {
        type,
        senderId: userId,
        senderName: userName,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime,
        playbackUpdatedAt: now
      });
    } else if (type === "media" && req.body?.media && typeof req.body.media === "object") {
      const m = req.body.media;
      if (m.title) {
        room.media = {
          id: String(m.id || m.tmdbId || "").slice(0, 64),
          tmdbId: Number.isFinite(Number(m.tmdbId)) ? Number(m.tmdbId) : void 0,
          imdbId: typeof m.imdbId === "string" ? m.imdbId.slice(0, 24) : void 0,
          media_type: m.media_type === "tv" ? "tv" : "movie",
          title: String(m.title).slice(0, 140),
          poster_path: typeof m.poster_path === "string" ? m.poster_path.slice(0, 400) : void 0,
          backdrop_path: typeof m.backdrop_path === "string" ? m.backdrop_path.slice(0, 400) : void 0,
          season: Number.isFinite(Number(m.season)) ? Math.max(1, Number(m.season)) : 1,
          episode: Number.isFinite(Number(m.episode)) ? Math.max(1, Number(m.episode)) : 1
        };
        room.currentTime = 0;
        room.isPlaying = false;
        room.playbackUpdatedAt = now;
        broadcastPartyEvent(room, "media", {
          senderId: userId,
          senderName: userName,
          media: room.media
        });
      }
    } else if (type === "chat" || type === "voice") {
      if (userId && room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, "typing", {
          typers: getActiveTypers(room)
        });
      }
      const msgId = String(req.body?.messageId || `msg-${now}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 64);
      if (type === "voice") {
        const audioDataUrl = typeof req.body?.audioDataUrl === "string" ? req.body.audioDataUrl.trim() : "";
        if (audioDataUrl.length > 95e4) {
          res.status(413).json({ error: "Voice clip is too large. Please keep it under 25 seconds." });
          return;
        }
        const isValidAudio = audioDataUrl.length >= 40 && audioDataUrl.length <= 95e4 && /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*;base64,[A-Za-z0-9+/=]+$/i.test(audioDataUrl);
        if (!isValidAudio) {
          res.status(400).json({ error: "Invalid or unsupported audio format for voice message." });
          return;
        }
        if (!room.messages.some((existing) => existing.id === msgId)) {
          const rawDur = Number(req.body?.audioDurationSec);
          const audioDurationSec = Number.isFinite(rawDur) ? Math.min(60, Math.max(0.5, Number(rawDur.toFixed(1)))) : 2;
          const msg = {
            id: msgId,
            senderId: userId || "anon",
            senderName: userName,
            text: "Voice message",
            kind: "voice",
            audioDataUrl,
            audioDurationSec,
            createdAt: now
          };
          room.messages.push(msg);
          if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
            room.messages.shift();
          }
          broadcastPartyEvent(room, "chat", msg);
        }
      } else {
        const text = String(req.body?.text || "").trim().slice(0, 280);
        if (text && !room.messages.some((existing) => existing.id === msgId)) {
          const msg = {
            id: msgId,
            senderId: userId || "anon",
            senderName: userName,
            text,
            kind: "text",
            createdAt: now
          };
          room.messages.push(msg);
          if (room.messages.length > WATCH_PARTY_MAX_MESSAGES) {
            room.messages.shift();
          }
          broadcastPartyEvent(room, "chat", msg);
        }
      }
    } else if (type === "leave" && userId) {
      room.members.delete(userId);
      if (room.typingUsers.delete(userId)) {
        broadcastPartyEvent(room, "typing", {
          typers: getActiveTypers(room)
        });
      }
      broadcastPartyEvent(room, "presence", {
        members: serializePartyRoom(room).members
      });
    } else if (type === "join") {
      broadcastPartyEvent(room, "presence", {
        members: serializePartyRoom(room).members
      });
    } else if (type === "sync" && req.body?.currentTime !== void 0) {
      const nextTime = Number(req.body.currentTime);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        room.currentTime = Number(nextTime.toFixed(2));
        room.playbackUpdatedAt = now;
      }
      if (typeof req.body?.isPlaying === "boolean") {
        room.isPlaying = req.body.isPlaying;
      }
      broadcastPartyEvent(room, "playback", {
        type: "seek",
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
  const buildTelegramReportMessage = (entry) => {
    const mediaLabel = entry.title ? `${entry.title}${entry.mediaType === "tv" && entry.season && entry.episode ? ` (S${entry.season}E${entry.episode})` : ""}` : "General App";
    return [
      `Stardusty Bug Report [${entry.ticketId}]`,
      `Category: ${entry.category}`,
      `Title: ${mediaLabel}`,
      `Details: ${entry.details}`,
      entry.contact ? `User Contact: ${entry.contact}` : null,
      entry.pageUrl ? `Page: ${entry.pageUrl}` : null
    ].filter(Boolean).join("\n");
  };
  app.use("/api/reports", express.json({ limit: "32kb" }));
  app.post("/api/reports", async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const details = String(body.details || "").trim().slice(0, 800);
    if (!details) {
      return res.status(400).json({ error: "Please include issue details." });
    }
    const ticketId = `RPT-${randomBytes(3).toString("hex").toUpperCase()}`;
    const entry = {
      ticketId,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      category: String(body.category || "General").slice(0, 80),
      details,
      contact: String(body.contact || "").slice(0, 120),
      title: String(body.title || "").slice(0, 160),
      mediaType: String(body.mediaType || "").slice(0, 16),
      season: Number(body.season) || void 0,
      episode: Number(body.episode) || void 0,
      pageUrl: String(body.pageUrl || "").slice(0, 300),
      userAgent: String(body.userAgent || "").slice(0, 220)
    };
    console.log(`[Stardusty Problem Report] ${ticketId} | ${entry.category} | ${entry.title || "App"} | ${entry.details}`);
    try {
      ensureDataDir();
      let list = [];
      if (fs.existsSync(REPORTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REPORTS_FILE, "utf8"));
        if (Array.isArray(parsed)) list = parsed;
      }
      list.unshift(entry);
      if (list.length > 500) list.length = 500;
      fs.writeFileSync(REPORTS_FILE, JSON.stringify(list, null, 2));
    } catch {
    }
    const telegramText = buildTelegramReportMessage(entry);
    const telegramChannelBase = (process.env.VITE_TELEGRAM_URL || "https://t.me/StarDustyMovies").replace(/\/+$/, "");
    const telegramDirectUrl = `${telegramChannelBase}?text=${encodeURIComponent(telegramText)}`;
    let telegramDelivered = false;
    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const chatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
    if (botToken && chatId) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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
  app.get("/api/reports", (_req, res) => {
    try {
      if (fs.existsSync(REPORTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REPORTS_FILE, "utf8"));
        if (Array.isArray(parsed)) {
          return res.json({ count: parsed.length, reports: parsed.slice(0, 50) });
        }
      }
    } catch {
    }
    return res.json({ count: 0, reports: [] });
  });
  const MAX_REFERRAL_DAYS = 10;
  const POINTS_PER_REFERRAL = 100;
  const readReferralsMap = () => {
    try {
      if (fs.existsSync(REFERRALS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REFERRALS_FILE, "utf8"));
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
    }
    return {};
  };
  const writeReferralsMap = (map) => {
    try {
      ensureDataDir();
      fs.writeFileSync(REFERRALS_FILE, JSON.stringify(map, null, 2));
    } catch {
    }
  };
  const normRef = (raw) => String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  app.use("/api/referrals", express.json({ limit: "16kb" }));
  app.get("/api/referrals/:code", (req, res) => {
    const code = normRef(req.params.code);
    if (code.length < 5) return res.status(400).json({ error: "Invalid code." });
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
  app.post("/api/referrals/redeem", (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const myCode = normRef(body.myCode);
    const friendCode = normRef(body.friendCode);
    if (myCode.length < 5 || friendCode.length < 5) {
      return res.status(400).json({ error: "Please enter a valid invite code." });
    }
    if (myCode === friendCode) {
      return res.status(400).json({ error: "You cannot redeem your own invite code." });
    }
    const map = readReferralsMap();
    const now = Date.now();
    const me = map[myCode] || {
      code: myCode,
      points: 0,
      invitesCount: 0,
      rewardDaysEarned: 0,
      redeemedFriendCode: null,
      updatedAt: now
    };
    if (me.redeemedFriendCode) {
      return res.status(409).json({ error: "This account has already redeemed an invite code." });
    }
    const friend = map[friendCode] || {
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
  const skipTimesCache = /* @__PURE__ */ new Map();
  app.get("/api/skip-times", async (req, res) => {
    const title = String(req.query.title || "").trim();
    const rawImdb = String(req.query.imdbId || "").trim();
    const rawTmdb = String(req.query.tmdbId || "").trim();
    const season = Math.max(1, Number(req.query.season) || 1);
    const ep = Math.max(1, Number(req.query.episode) || 1);
    const isAnime = req.query.isAnime === "1" || req.query.isAnime === "true";
    const cleanImdb = /^tt\d{6,10}$/.test(rawImdb) ? rawImdb : "";
    const cleanTmdb = /^\d{1,9}$/.test(rawTmdb) ? rawTmdb : "";
    if (!title && !cleanImdb && !cleanTmdb) {
      return res.json({ intro: null, outro: null });
    }
    const cacheKey = `${isAnime ? "anime" : "tv"}:${cleanTmdb || cleanImdb || title.toLowerCase()}:s${season}e${ep}`;
    const cached = skipTimesCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1e3) {
      return res.json(cached.data);
    }
    const validSeg = (s, e) => {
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
          { signal: AbortSignal.timeout(4e3) }
        );
        if (malRes.ok) {
          const malJson = await malRes.json();
          const malId = malJson?.data?.[0]?.mal_id;
          if (malId) {
            const skipRes = await fetch(
              `https://api.aniskip.com/v2/skip-times/${malId}/${ep}?types[]=op&types[]=ed&episodeLength=0`,
              { signal: AbortSignal.timeout(4e3) }
            );
            if (skipRes.ok) {
              const skipJson = await skipRes.json();
              const op = skipJson?.results?.find((r) => r.skipType === "op")?.interval;
              const ed = skipJson?.results?.find((r) => r.skipType === "ed")?.interval;
              const data2 = {
                intro: op ? validSeg(op.startTime, op.endTime) : null,
                outro: ed ? validSeg(ed.startTime, ed.endTime) : null,
                source: "aniskip"
              };
              skipTimesCache.set(cacheKey, { at: Date.now(), data: data2 });
              return res.json(data2);
            }
          }
        }
      }
      const [introDbRes, theIntroDbRes] = await Promise.all([
        cleanImdb ? fetchWithTimeout(
          `https://api.introdb.app/intro?imdb_id=${encodeURIComponent(cleanImdb)}&season=${season}&episode=${ep}`,
          { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
          2800
        ).then((r) => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        cleanTmdb ? fetchWithTimeout(
          `https://api.theintrodb.org/v1/media?tmdb_id=${encodeURIComponent(cleanTmdb)}&season=${season}&episode=${ep}`,
          { headers: { "User-Agent": UPSTREAM_USER_AGENT } },
          2800
        ).then((r) => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null)
      ]);
      const introFromIntroDb = introDbRes && typeof introDbRes === "object" ? validSeg(
        introDbRes.start_sec ?? introDbRes.start,
        introDbRes.end_sec ?? introDbRes.end
      ) : null;
      const tidbIntro = theIntroDbRes?.intro?.[0];
      const tidbOutro = theIntroDbRes?.outro?.[0];
      const introFromTidb = tidbIntro && Number.isFinite(tidbIntro.start_ms) && Number.isFinite(tidbIntro.end_ms) ? validSeg(Number(tidbIntro.start_ms) / 1e3, Number(tidbIntro.end_ms) / 1e3) : null;
      const outroFromTidb = tidbOutro && Number.isFinite(tidbOutro.start_ms) && Number.isFinite(tidbOutro.end_ms) ? validSeg(Number(tidbOutro.start_ms) / 1e3, Number(tidbOutro.end_ms) / 1e3) : null;
      const data = {
        intro: introFromIntroDb || introFromTidb || null,
        outro: outroFromTidb || null,
        source: introFromIntroDb ? "introdb" : introFromTidb || outroFromTidb ? "theintrodb" : null
      };
      skipTimesCache.set(cacheKey, { at: Date.now(), data });
      return res.json(data);
    } catch {
      return res.json({ intro: null, outro: null });
    }
  });
  app.get("/api/embed", async (req, res) => {
    const type = req.query.type === "tv" ? "tv" : "movie";
    const imdbId = String(req.query.imdbId || "");
    const tmdbId = String(req.query.tmdbId || "");
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || "Stream");
    const category = String(req.query.category || "");
    const server = String(req.query.server || "vidqueen_auto");
    const backdrop = String(req.query.backdrop || "");
    const sanitized = sanitizeIds(imdbId, tmdbId);
    let cleanTmdbId = sanitized.cleanTmdbId;
    let cleanImdbId = sanitized.cleanImdbId;
    if (!cleanTmdbId && (cleanImdbId || title !== "Stream")) {
      const canonical = await resolveCanonicalIds({
        title,
        type,
        imdbId: cleanImdbId,
        tmdbId: cleanTmdbId
      }).catch(() => ({ tmdbId: cleanTmdbId, imdbId: cleanImdbId, resolvedType: type }));
      cleanTmdbId = canonical.tmdbId || cleanTmdbId;
      cleanImdbId = canonical.imdbId || cleanImdbId;
    }
    const cleanId = cleanTmdbId || cleanImdbId || "693134";
    const cacheKey = `v12:${type}:${cleanTmdbId || cleanImdbId || title.toLowerCase().trim()}:${season}:${episode}:${title}`;
    const cachedResolved = streamResolveCache.get(cacheKey);
    const orderedStreams = cachedResolved ? [...cachedResolved.proxiedStreams] : [];
    const initialSubtitles = cachedResolved?.subtitles || [];
    const rawBackdrop = cachedResolved?.backdrop || backdrop || FALLBACK_CINEMA_IMAGE_URL;
    const proxiedBackdrop = rawBackdrop && /^https?:\/\//i.test(rawBackdrop) ? `/api/img?url=${encodeURIComponent(rawBackdrop)}` : rawBackdrop;
    const secondaryServers = /* @__PURE__ */ new Set(["mahalala", "awsply", "stremfx", "citadel", "vidhindi", "vidpro", "vidsrc_cc", "multiembed"]);
    const tertiaryServers = /* @__PURE__ */ new Set(["multibill", "castvid", "vixo", "vidfk", "vidmv", "vidbo", "autoembed", "videmt"]);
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
      title: type === "tv" ? `${title} \u2014 S${season}:E${episode}` : title,
      backdrop: proxiedBackdrop
    }).replace(/</g, "\\u003c");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/[<>&"]/g, "")}</title>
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
    <div id="loading-backdrop" style="${proxiedBackdrop ? `background-image:url('${proxiedBackdrop.replace(/'/g, "\\'")}');` : ""}">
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
    <button id="unmute-pill" class="hidden">\u{1F50A} Tap to Unmute Sound</button>
    <div id="transport-overlay" class="show-briefly">
      <button id="btn-rewind-10" class="transport-btn" title="Rewind 10 seconds">\u21BA -10s</button>
      <button id="btn-play-pause" class="transport-btn primary" title="Play / Pause">\u23F8 Pause</button>
      <button id="btn-forward-10" class="transport-btn" title="Forward 10 seconds">+10s \u21BB</button>
    </div>
    <div id="top-right-controls">
      <div id="mode-switch" style="display:flex;gap:6px;"></div>
    </div>
    <video id="hls-video" controls autoplay playsinline preload="auto" crossorigin="anonymous" poster="${proxiedBackdrop ? proxiedBackdrop.replace(/"/g, "&quot;") : ""}"></video>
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
          btnPlayPause.textContent = video.paused ? '\u25B6 Play' : '\u23F8 Pause';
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
        setStatus(delta > 0 ? '\u21BB +' + delta + 's' : '\u21BA ' + delta + 's', label + ' \xB7 ' + CFG.title, true);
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
  app.all(["/api/live-channels", "/api/channel-art"], (_req, res) => {
    res.sendStatus(404);
  });
  app.all("/api/auto-deploy", (req, res) => {
    const authKey = String(req.query.key || req.headers["x-deploy-key"] || "");
    const expectedKey = process.env.DEPLOY_KEY || "stardusty_auto_deploy_2026";
    if (authKey !== expectedKey) {
      return res.status(401).json({ error: "Unauthorized: Invalid deploy key" });
    }
    res.json({ ok: true, message: "Auto-deployment started in background" });
    const deployProc = spawn("sh", ["-c", "git pull && npm run build && pm2 restart flix"], {
      cwd: path.resolve(__dirname),
      detached: true,
      stdio: "ignore"
    });
    deployProc.unref();
  });
  app.get("/robots.txt", (req, res) => {
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const proto = forwardedProto || req.protocol || "https";
    const host = String(req.get("host") || "stardusty.app");
    const origin = `${proto}://${host}`;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(buildRobotsTxt(origin));
  });
  app.get("/sitemap.xml", (req, res) => {
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const proto = forwardedProto || req.protocol || "https";
    const host = String(req.get("host") || "stardusty.net");
    const origin = `${proto}://${host}`;
    const dynamicEntries = [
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
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=1800");
    res.send(buildSitemapXml(origin, dynamicEntries, void 0, DEFAULT_SEO_CATEGORY_PATHS));
  });
  const isProd = process.env.NODE_ENV === "production" || fs.existsSync(path.join(__dirname, "dist"));
  if (!isProd) {
    const viteModule = await import("vite");
    const createViteServer = typeof viteModule.createServer === "function" ? viteModule.createServer : viteModule.default?.createServer || viteModule.default;
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, "dist");
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), { maxAge: "1y", immutable: true })
    );
    app.use(
      express.static(distPath, {
        etag: true,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === "index.html" || base === "sw.js" || base === "manifest.webmanifest") {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
          } else if (/\.(png|jpg|jpeg|webp|avif|svg|ico|woff2?|mp4|webm)$/i.test(filePath)) {
            res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
          }
        }
      })
    );
    app.get("*", (req, res) => {
      if (req.path.startsWith("/assets/") || /\.(?:js|mjs|cjs|css|map|wasm|json)$/i.test(req.path)) {
        res.status(404).setHeader("Cache-Control", "no-store").type("text/plain").send("Asset not found");
        return;
      }
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }
  void refreshCatalogUpdates().catch((error) => {
    console.warn("[catalog-sync] Initial refresh failed; the API will retry on demand.", error);
  });
  const catalogSyncTimer = setInterval(() => {
    void refreshCatalogUpdates().catch((error) => {
      console.warn("[catalog-sync] Scheduled refresh failed; keeping the last snapshot.", error);
    });
  }, CATALOG_SYNC_INTERVAL_MS);
  catalogSyncTimer.unref();
  const startupWarmupQueue = [
    { type: "movie", imdbId: "tt15239678", tmdbId: "693134", title: "Dune: Part Two", category: "movie" },
    { type: "movie", imdbId: "tt1187043", tmdbId: "20453", title: "3 Idiots", category: "bollywood" },
    { type: "movie", imdbId: "tt6263850", tmdbId: "533535", title: "Deadpool & Wolverine", category: "movie" },
    { type: "movie", imdbId: "tt0137523", tmdbId: "550", title: "Fight Club", category: "movie" },
    { type: "tv", imdbId: "tt1190634", tmdbId: "76479", title: "The Boys", category: "tv" },
    { type: "movie", imdbId: "tt8178634", tmdbId: "579974", title: "RRR (Rise Roar Revolt)", category: "bollywood" }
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
        trailerKey: "Way9Dexny3w"
      }).catch(() => {
      });
      await new Promise((r) => setTimeout(r, 1200));
    }
  })();
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}
startServer();
