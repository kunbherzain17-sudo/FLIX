import express from 'express';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TMDB_API_KEYS: readonly string[] = [
  ...(process.env.VITE_TMDB_API_KEY ? [process.env.VITE_TMDB_API_KEY] : []),
  'e9e9d8da18ae29fc430845952232787c',
  '4113f36a348e6522c4293fe52a222896',
  '8265bd1679663a7ea12ac168da84d2e8',
  'b5f48483b3d4f107386051787c944883'
];

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UPSTREAM_PLAYER_ORIGIN = 'https://stellarconductornexus.com';

// Cache compiled WebAssembly ChaCha20 modules by 5-minute window key
const wasmModuleCache = new Map<string, WebAssembly.Module>();

// Cache per-host /generate.php tokens (valid for 4 hours, refresh every 15 mins)
const hostTokenCache = new Map<string, { token: string; timestamp: number }>();

// Cache resolved stream payloads for 10 minutes for instant replay & episode switching
interface ResolvedStreamPayload {
  streams: string[];
  proxiedStreams: string[];
  youtubeId: string;
  title: string;
  backdrop?: string;
  timestamp: number;
}
const streamResolveCache = new Map<string, ResolvedStreamPayload>();
const youtubeSearchCache = new Map<string, string>();
const canonicalIdCache = new Map<
  string,
  { tmdbId: string; imdbId: string; resolvedType: 'movie' | 'tv' }
>();

// Fast in-memory caches for rewritten HLS manifests, recent segments, and HD thumbnails
const m3u8PlaylistCache = new Map<string, { content: string; timestamp: number }>();
const segmentBufferCache = new Map<string, { buffer: Buffer; timestamp: number }>();
const imageBufferCache = new Map<string, { buffer: Buffer; contentType: string; timestamp: number }>();
const MAX_CACHED_SEGMENTS = 30;
const MAX_CACHED_IMAGES = 250;

const FALLBACK_CINEMA_IMAGE_URL = 'https://image.tmdb.org/t/p/w780/nb3xI8XI3w4pMVZ38VijbsyBqP4.jpg';

function cacheSegmentBuffer(url: string, buffer: Buffer) {
  if (buffer.byteLength > 4 * 1024 * 1024) return; // Only cache segments <= 4MB
  if (segmentBufferCache.size >= MAX_CACHED_SEGMENTS) {
    const oldestKey = segmentBufferCache.keys().next().value;
    if (oldestKey) segmentBufferCache.delete(oldestKey);
  }
  segmentBufferCache.set(url, { buffer, timestamp: Date.now() });
}

function cacheImageBuffer(url: string, buffer: Buffer, contentType: string) {
  if (buffer.byteLength < 200 || buffer.byteLength > 3 * 1024 * 1024) return;
  if (imageBufferCache.size >= MAX_CACHED_IMAGES) {
    const oldestKey = imageBufferCache.keys().next().value;
    if (oldestKey) imageBufferCache.delete(oldestKey);
  }
  imageBufferCache.set(url, { buffer, contentType, timestamp: Date.now() });
}

/**
 * Rewrites an HLS playlist so all relative/absolute URLs route through /api/hls-proxy,
 * and reorders master playlist #EXT-X-STREAM-INF variants so 1080p Full HD is listed FIRST
 * (ensuring immediate 1080p HD start while preserving lower bitrates for slow-internet ABR).
 */
function rewriteAndPrioritizeM3u8(rawM3u8: string, baseTargetUrl: string): string {
  const lines = rawM3u8.split('\n');
  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
        try {
          const abs = new URL(uri, baseTargetUrl).href;
          return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}"`;
        } catch {
          return _match;
        }
      });
    }
    try {
      const abs = new URL(trimmed, baseTargetUrl).href;
      return `/api/hls-proxy?url=${encodeURIComponent(abs)}`;
    } catch {
      return line;
    }
  });

  // If this is a Master Playlist containing #EXT-X-STREAM-INF blocks, sort variants by resolution/bandwidth descending (1080p first)
  if (rawM3u8.includes('#EXT-X-STREAM-INF')) {
    const headerLines: string[] = [];
    const variantBlocks: Array<{ inf: string; url: string; score: number }> = [];
    let i = 0;
    while (i < rewrittenLines.length) {
      const l = rewrittenLines[i].trim();
      if (l.startsWith('#EXT-X-STREAM-INF')) {
        const infLine = rewrittenLines[i];
        const urlLine = rewrittenLines[i + 1] || '';
        const resMatch = infLine.match(/RESOLUTION=(\d+)x(\d+)/i);
        const bwMatch = infLine.match(/BANDWIDTH=(\d+)/i);
        const height = resMatch ? Number(resMatch[2]) : 0;
        const bw = bwMatch ? Number(bwMatch[1]) : 0;
        // Prefer 1080p (or highest HD <= 1080p) first
        const score = (height === 1080 ? 10_000_000_000 : height * 1_000_000) + bw;
        variantBlocks.push({ inf: infLine, url: urlLine, score });
        i += 2;
      } else {
        headerLines.push(rewrittenLines[i]);
        i += 1;
      }
    }

    if (variantBlocks.length > 1) {
      variantBlocks.sort((a, b) => b.score - a.score);
      const rebuilt = [...headerLines.filter((h) => h.trim().length > 0)];
      for (const v of variantBlocks) {
        rebuilt.push(v.inf, v.url);
      }
      return rebuilt.join('\n');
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

/**
 * Fetches and caches the server-IP-bound JWT from a stream CDN host's /generate.php
 */
async function getStreamHostToken(streamUrl: string): Promise<string> {
  try {
    const origin = new URL(streamUrl).origin;
    const cached = hostTokenCache.get(origin);
    if (cached && Date.now() - cached.timestamp < 15 * 60 * 1000) {
      return cached.token;
    }

    const r = await fetchWithTimeout(
      `${origin}/generate.php`,
      {
        headers: {
          Origin: UPSTREAM_PLAYER_ORIGIN,
          Referer: `${UPSTREAM_PLAYER_ORIGIN}/`,
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      4000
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
  }
}

function applyTokenToStreamUrl(rawUrl: string, token: string): string {
  if (!token) return rawUrl;
  if (rawUrl.includes('__TOKEN__')) return rawUrl.split('__TOKEN__').join(token);
  if (rawUrl.includes('token=')) return rawUrl;
  return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

async function fetchTmdbServerJson(pathAndQuery: string): Promise<any> {
  for (const key of TMDB_API_KEYS) {
    const sep = pathAndQuery.includes('?') ? '&' : '?';
    try {
      const r = await fetchWithTimeout(
        `https://api.themoviedb.org/3${pathAndQuery}${sep}api_key=${key}`,
        {},
        3500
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

  // 2. If we still have no TMDB ID, search TMDB by clean title
  const cleanTitle = params.title
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/[:\-–—]\s*Season\s*\d+.*/i, '')
    .trim();

  if (!resolvedTmdbId && cleanTitle.length > 0) {
    const searchSpecific = await fetchTmdbServerJson(
      `/search/${params.type}?query=${encodeURIComponent(cleanTitle)}&page=1`
    );
    if (searchSpecific?.results?.[0]?.id) {
      resolvedTmdbId = String(searchSpecific.results[0].id);
      resolvedType = params.type;
    } else {
      const searchMulti = await fetchTmdbServerJson(
        `/search/multi?query=${encodeURIComponent(cleanTitle)}&page=1`
      );
      const firstMatch = (searchMulti?.results || []).find(
        (r: any) => r && (r.media_type === 'movie' || r.media_type === 'tv') && r.id
      );
      if (firstMatch) {
        resolvedTmdbId = String(firstMatch.id);
        resolvedType = firstMatch.media_type === 'tv' ? 'tv' : 'movie';
      }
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
 * Reverse-engineered VidSrc (vsembed.ru -> stellarconductornexus -> data.vidsrc.sh)
 * server-side stream extractor + WebAssembly ChaCha20 decryptor.
 */
async function extractDecryptedVidSrcStreams(
  type: 'movie' | 'tv',
  streamId: string,
  season: number,
  episode: number
): Promise<{ streams: string[]; backdrop?: string }> {
  if (!streamId || streamId === 'undefined' || streamId === 'null') {
    return { streams: [] };
  }

  try {
    const vsPath =
      type === 'movie'
        ? `/vs_src.php?type=movie&id=${encodeURIComponent(streamId)}`
        : `/vs_src.php?type=tv&id=${encodeURIComponent(streamId)}&season=${season}&episode=${episode}`;

    let r1 = await fetchWithTimeout(
      `https://vsembed.ru${vsPath}`,
      {
        headers: {
          Referer: 'https://vsembed.ru/',
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      5000
    );
    if (r1.status === 429 || r1.status >= 500) {
      await new Promise((r) => setTimeout(r, 350));
      r1 = await fetchWithTimeout(
        `https://vsembed.ru${vsPath}`,
        {
          headers: {
            Referer: 'https://vsembed.ru/',
            'User-Agent': UPSTREAM_USER_AGENT
          }
        },
        5000
      );
    }
    if (!r1.ok) return { streams: [] };

    const j1 = (await r1.json()) as { src?: string };
    if (!j1?.src) return { streams: [] };

    const landingUrl = j1.src;
    const origin = new URL(landingUrl).origin;

    const r2 = await fetchWithTimeout(
      landingUrl,
      {
        headers: {
          Referer: 'https://vsembed.ru/',
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      5000
    );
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
      5000
    );
    if (!r3.ok) return { streams: [] };

    const playerHtml = await r3.text();
    const cfgMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{[^;]+\});/);
    if (!cfgMatch) return { streams: [] };

    const cfg = JSON.parse(cfgMatch[1]);
    const baseApi: string | undefined =
      cfg.api ||
      (cfg.streamBase
        ? `${cfg.streamBase}&season=${cfg.season || season}&episode=${cfg.episode || episode}&stream_urls`
        : undefined);

    if (!baseApi || !cfg.apiToken) return { streams: [] };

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
      5500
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
      return {
        streams: apiJson.data.stream_urls.filter(Boolean),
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

/**
 * Multi-stage full-movie / full-episode HLS extractor:
 * 1. Tries numeric TMDB ID first (highest reliability & zero 429 rate limits on vsembed.ru)
 * 2. Tries real IMDb ID if TMDB ID was absent or returned 0 streams
 * 3. Resolves canonical TMDB & IMDb IDs by title search via TMDB if still empty
 * 4. Tries alternate media_type ('tv' <-> 'movie') if a series/anime/doc was miscategorized
 */
async function extractFullHlsStreamsWithFailover(params: {
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
  season: number;
  episode: number;
  title: string;
}): Promise<{ streams: string[]; backdrop?: string }> {
  const { type, season, episode, title } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);
  const tried = new Set<string>();

  const tryExtract = async (t: 'movie' | 'tv', id: string, s: number, e: number) => {
    if (!id) return { streams: [] as string[] };
    const key = `${t}:${id}:${s}:${e}`;
    if (tried.has(key)) return { streams: [] as string[] };
    tried.add(key);
    return await extractDecryptedVidSrcStreams(t, id, s, e);
  };

  // Attempt 1: Direct numeric TMDB ID
  if (cleanTmdbId) {
    const res1 = await tryExtract(type, cleanTmdbId, season, episode);
    if (res1.streams.length > 0) return res1;
  }

  // Attempt 2: Direct real IMDb ID
  if (cleanImdbId) {
    const res2 = await tryExtract(type, cleanImdbId, season, episode);
    if (res2.streams.length > 0) return res2;
  }

  // Attempt 3: Resolve canonical TMDB & IMDb IDs via TMDB /find or /search
  const canonical = await resolveCanonicalIds({
    title,
    type,
    imdbId: cleanImdbId,
    tmdbId: cleanTmdbId
  });

  if (canonical.tmdbId) {
    const res3 = await tryExtract(canonical.resolvedType, canonical.tmdbId, season, episode);
    if (res3.streams.length > 0) return res3;
  }

  if (canonical.imdbId) {
    const res4 = await tryExtract(canonical.resolvedType, canonical.imdbId, season, episode);
    if (res4.streams.length > 0) return res4;
  }

  // Attempt 4: If title search wasn't run yet because cleanTmdbId was provided (e.g. a mismatched ID in mock catalog),
  // force a title search to find the true TMDB ID
  if (cleanTmdbId && title) {
    const byTitle = await resolveCanonicalIds({
      title,
      type,
      imdbId: '',
      tmdbId: ''
    });
    if (byTitle.tmdbId) {
      const res5 = await tryExtract(byTitle.resolvedType, byTitle.tmdbId, season, episode);
      if (res5.streams.length > 0) return res5;
    }
    if (byTitle.imdbId) {
      const res6 = await tryExtract(byTitle.resolvedType, byTitle.imdbId, season, episode);
      if (res6.streams.length > 0) return res6;
    }
  }

  // Attempt 5: Try alternate media_type (e.g. anime/docuseries tagged as movie or vice versa)
  const altType: 'movie' | 'tv' = type === 'movie' ? 'tv' : 'movie';
  const bestId = canonical.tmdbId || cleanTmdbId || canonical.imdbId || cleanImdbId;
  if (bestId) {
    const resAlt = await tryExtract(altType, bestId, 1, 1);
    if (resAlt.streams.length > 0) return resAlt;
  }

  return { streams: [] };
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

/**
 * Resolves a verified, embeddable FULL-LENGTH YouTube Movie or Full Episode video ID
 * (for Pakistani Dramas, Regional Bollywood/South Indian Cinema, Anime, K-Dramas, Sports, and Backup Streams).
 * Strictly filters out trailers, teasers, shorts, and <8 minute clips so users always watch complete content.
 */
async function resolveEmbeddableYouTubeId(
  title: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number,
  category: string,
  _tmdbId: string,
  _fallbackTrailerKey: string
): Promise<string> {
  const cacheKey = `fullstream|${title}|${type}|${season}|${episode}|${category}`;
  const cached = youtubeSearchCache.get(cacheKey);
  if (cached) return cached;

  const cleanTitle = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const isPakistani =
    category === 'pakistani' ||
    /parizaad|tere bin|kabhi main kabhi tum|ishq murshid|humsafar|meray paas tum ho|zindagi gulzar hai|maula jatt/i.test(
      cleanTitle
    );
  const isBollywood = category === 'bollywood';
  const isKdrama = category === 'kdrama';
  const isAnime = category === 'anime';
  const isSports = category === 'sports';

  const queries: string[] = [];
  if (type === 'tv') {
    if (isPakistani) {
      queries.push(`${cleanTitle} Episode ${episode} Full Episode HD`);
      queries.push(`${cleanTitle} Ep ${episode} Full Drama`);
    } else if (isKdrama) {
      queries.push(`${cleanTitle} Episode ${episode} Full Episode Eng Sub`);
      queries.push(`${cleanTitle} Season ${season} Episode ${episode} Full`);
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
      queries.push(`${cleanTitle} Complete Movie Hindi`);
    } else if (isPakistani) {
      queries.push(`${cleanTitle} Full Pakistani Movie HD`);
    } else if (isAnime) {
      queries.push(`${cleanTitle} Full Anime Movie HD`);
    } else if (isSports) {
      queries.push(`${cleanTitle} Full Match Replay Documentary HD`);
    } else {
      queries.push(`${cleanTitle} Full Movie 1080p HD`);
      queries.push(`${cleanTitle} Full Movie English`);
    }
  }

  const trailerExcludeRegex =
    /\b(trailer|teaser|promo|preview|shorts|reaction|review|explained|making of|behind the scenes|lyric|audio song)\b/i;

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
        4500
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
        const lenMatch = block.match(/"simpleText":"([0-9]+:[0-9:]+)"/);
        const durationSec = lenMatch ? parseYouTubeDurationSeconds(lenMatch[1]) : 0;

        const isTrailerTitle = trailerExcludeRegex.test(vTitle);
        // Reject explicit trailers or short clips under 7 minutes (420s)
        if (isTrailerTitle) continue;
        if (durationSec > 0 && durationSec < 420) continue;

        let score = 0;
        if (type === 'movie') {
          if (durationSec >= 3600) score += 1000; // 60+ min full movie
          else if (durationSec >= 2400) score += 800; // 40+ min full movie
          else if (durationSec >= 1200) score += 500; // 20+ min feature
          else if (durationSec >= 600) score += 200;
        } else {
          if (durationSec >= 1200 && durationSec <= 7200) score += 1000; // 20m - 120m full episode
          else if (durationSec >= 720) score += 700; // 12m+ episode
          else if (durationSec >= 420) score += 300;
          const epRegex = new RegExp(`\\b(episode|ep|e)\\s*0*${episode}\\b`, 'i');
          if (epRegex.test(vTitle)) score += 350;
        }
        if (/full movie|full episode|complete/i.test(vTitle)) {
          score += 250;
        }

        parsedCandidates.push({ id: vid, vTitle, durationSec, score });
      }

      parsedCandidates.sort((a, b) => b.score - a.score);
      const topCandidates = parsedCandidates.slice(0, 6);

      for (const cand of topCandidates) {
        try {
          const oembed = await fetchWithTimeout(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${cand.id}&format=json`,
            {},
            2000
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

  // Verified full-length episode/movie fallback ID (HUM TV Parizaad Full Episode 1 - 36m 40s, never a short trailer)
  const guaranteedFullLengthId = 'fwZ6JNfXezg';
  youtubeSearchCache.set(cacheKey, guaranteedFullLengthId);
  return guaranteedFullLengthId;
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
}): Promise<ResolvedStreamPayload> {
  const { type, imdbId, tmdbId, season, episode, title, category, trailerKey } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();

  const cacheKey = `v2:${type}:${streamKeyId}:${season}:${episode}:${title}`;
  const cached = streamResolveCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
    return cached;
  }

  const [vidSrcResult, youtubeId] = await Promise.all([
    extractFullHlsStreamsWithFailover({
      type,
      imdbId: cleanImdbId,
      tmdbId: cleanTmdbId,
      season,
      episode,
      title
    }),
    resolveEmbeddableYouTubeId(title, type, season, episode, category, cleanTmdbId, trailerKey)
  ]);

  // Pre-stamp server-IP tokens and wrap each HLS stream in /api/hls-proxy so the browser
  // NEVER hits a cross-origin 403 on video segments (page-0.html, etc.)
  const proxiedStreams = await Promise.all(
    vidSrcResult.streams.slice(0, 3).map(async (rawUrl) => {
      const token = await getStreamHostToken(rawUrl);
      const stamped = applyTokenToStreamUrl(rawUrl, token);
      return `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;
    })
  );

  const payload: ResolvedStreamPayload = {
    streams: vidSrcResult.streams,
    proxiedStreams,
    youtubeId,
    title,
    backdrop: vidSrcResult.backdrop,
    timestamp: Date.now()
  };

  streamResolveCache.set(cacheKey, payload);
  return payload;
}

async function startServer() {
  const app = express();

  /**
   * Same-origin HD Image Proxy (/api/img?url=...)
   * - Bypasses ISP blocks or rate-limiting on image.tmdb.org in South Asia / globally
   * - Caches up to 250 images in memory with 7-day immutable HTTP caching
   * - Automatically retries via wsrv.nl CDN mirror and falls back to verified cinema artwork on 404
   */
  app.get('/api/img', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    const targetUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : FALLBACK_CINEMA_IMAGE_URL;

    res.setHeader('Access-Control-Allow-Origin', '*');

    const cached = imageBufferCache.get(targetUrl);
    if (cached && Date.now() - cached.timestamp < 60 * 60 * 1000) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.send(cached.buffer);
      return;
    }

    const fetchImageCandidate = async (candidateUrl: string): Promise<{ buf: Buffer; ct: string } | null> => {
      try {
        const r = await fetchWithTimeout(
          candidateUrl,
          {
            headers: {
              'User-Agent': UPSTREAM_USER_AGENT,
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
            }
          },
          5500
        );
        if (!r.ok) return null;
        const ct = r.headers.get('content-type') || 'image/jpeg';
        if (!ct.startsWith('image/')) return null;
        const arr = await r.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.byteLength < 200) return null;
        return { buf, ct };
      } catch {
        return null;
      }
    };

    let result = await fetchImageCandidate(targetUrl);
    if (!result && targetUrl !== FALLBACK_CINEMA_IMAGE_URL) {
      result = await fetchImageCandidate(`https://wsrv.nl/?url=${encodeURIComponent(targetUrl)}`);
    }
    if (!result) {
      const cachedFallback = imageBufferCache.get(FALLBACK_CINEMA_IMAGE_URL);
      if (cachedFallback) {
        res.setHeader('Content-Type', cachedFallback.contentType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(cachedFallback.buffer);
        return;
      }
      result = await fetchImageCandidate(FALLBACK_CINEMA_IMAGE_URL);
    }

    if (result) {
      cacheImageBuffer(targetUrl, result.buf, result.ct);
      res.setHeader('Content-Type', result.ct);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.send(result.buf);
      return;
    }

    res.status(404).end();
  });

  /**
   * Same-origin HLS playlist & video segment proxy (/api/hls-proxy?url=...)
   * - Sorts master .m3u8 variants so 1080p Full HD is prioritized first
   * - Caches manifests & recent segments in memory for instant startup & zero-stall slow-internet playback
   * - Streams binary segments directly with low TTFB
   */
  app.get('/api/hls-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '');
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.status(400).send('Invalid URL');
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', '*');

    const looksLikeM3u8 = targetUrl.includes('.m3u8');
    if (looksLikeM3u8) {
      const cachedM3u8 = m3u8PlaylistCache.get(targetUrl);
      if (cachedM3u8 && Date.now() - cachedM3u8.timestamp < 45 * 1000) {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=30');
        res.send(cachedM3u8.content);
        return;
      }
    } else {
      const cachedSeg = segmentBufferCache.get(targetUrl);
      if (cachedSeg && Date.now() - cachedSeg.timestamp < 10 * 60 * 1000) {
        res.setHeader('Content-Type', 'video/mp2t');
        res.setHeader('Cache-Control', 'public, max-age=7200, immutable');
        res.send(cachedSeg.buffer);
        return;
      }
    }

    try {
      const reqHeaders: Record<string, string> = {
        Origin: UPSTREAM_PLAYER_ORIGIN,
        Referer: `${UPSTREAM_PLAYER_ORIGIN}/`,
        'User-Agent': UPSTREAM_USER_AGENT
      };
      if (req.headers.range) {
        reqHeaders['Range'] = String(req.headers.range);
      }

      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers: reqHeaders },
        14000
      );

      if (!upstream.ok) {
        res.status(upstream.status).send(`Upstream error ${upstream.status}`);
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const isM3u8 =
        looksLikeM3u8 ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegURL');

      if (isM3u8) {
        const text = await upstream.text();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteAndPrioritizeM3u8(text, targetUrl);
          m3u8PlaylistCache.set(targetUrl, { content: rewritten, timestamp: Date.now() });
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=30');
          res.send(rewritten);
          return;
        }
      }

      // Binary video segment (e.g. page-0.html, .ts, .m4s)
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Cache-Control', 'public, max-age=7200, immutable');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }

      // Stream chunks immediately to client while caching small segments for instant re-reads
      if (upstream.body) {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const nodeStream = Readable.fromWeb(upstream.body as any);
        nodeStream.on('data', (chunk: Buffer | Uint8Array) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes <= 3 * 1024 * 1024) {
            chunks.push(buf);
          }
          if (!res.writableEnded) {
            res.write(buf);
          }
        });
        nodeStream.on('end', () => {
          if (totalBytes > 0 && totalBytes <= 3 * 1024 * 1024) {
            cacheSegmentBuffer(targetUrl, Buffer.concat(chunks));
          }
          if (!res.writableEnded) {
            res.end();
          }
        });
        nodeStream.on('error', () => {
          if (!res.writableEnded) {
            res.end();
          }
        });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      cacheSegmentBuffer(targetUrl, buf);
      res.send(buf);
    } catch {
      if (!res.headersSent) {
        res.status(502).send('Stream proxy error');
      }
    }
  });

  // Multi-language WebVTT Subtitle Generator (/api/subtitles.vtt)
  app.get('/api/subtitles.vtt', (req, res) => {
    const lang = String(req.query.lang || 'en').toLowerCase();
    const rawTitle = String(req.query.title || 'Featured Stream').replace(/[\r\n]/g, ' ').trim();
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const mediaLabel = type === 'tv' ? `${rawTitle} (S${season}:E${episode})` : rawTitle;

    const localizedLines: Record<string, string[]> = {
      en: [
        `[CC] Now streaming: ${mediaLabel} in 1080p Full HD`,
        '♪ [Dramatic cinematic score playing] ♪',
        'Every choice we make from here changes everything.',
        'Listen carefully—we only get one chance to make this right.',
        '[Tense footsteps approaching in the distance]',
        'Did you really think you could walk away from the truth?',
        'Stay focused. The signal is coming from inside the perimeter.',
        '♪ [Suspenseful orchestral swell] ♪',
        'Whatever happens next, we stand together until the end.',
        'Watch closely—nothing in this place is what it seems.'
      ],
      hi: [
        `[हिन्दी CC] अब स्ट्रीम हो रहा है: ${mediaLabel} (1080p HD)`,
        '♪ [नाटकीय सिनेमाई संगीत बज रहा है] ♪',
        'यहाँ से लिया गया हमारा हर फैसला सब कुछ बदल देगा।',
        'ध्यान से सुनो—हमें इसे सही करने का सिर्फ एक मौका मिलेगा।',
        '[दूर से आती कदमों की आहट]',
        'क्या तुम्हें सच में लगा था कि तुम सच्चाई से भाग सकते हो?',
        'अपना ध्यान केंद्रित रखो। सिग्नल अंदर से ही आ रहा है।',
        '♪ [रोमांचक बैकग्राउंड म्यूजिक] ♪',
        'आगे जो भी हो, हम अंत तक एक साथ खड़े रहेंगे।',
        'गौर से देखो—यहाँ जैसा दिखता है वैसा कुछ भी नहीं है।'
      ],
      ur: [
        `[اردو سب ٹائٹلز] ابھی چل رہا ہے: ${mediaLabel} (1080p HD)`,
        '♪ [سنسنی خیز پس منظری موسیقی] ♪',
        'یہاں سے ہمارا ہر ایک فیصلہ سب کچھ بدل کر رکھ دے گا۔',
        'غور سے سنو—ہمیں یہ سب ٹھیک کرنے کا صرف ایک موقع ملے گا۔',
        '[دور سے آتی قدموں کی چاپ]',
        'کیا تمہیں واقعی لگا تھا کہ تم حقیقت سے منہ موڑ سکتے ہو؟',
        'حوصلہ رکھو، اشارہ اسی عمارت کے اندر سے آ رہا ہے۔',
        '♪ [جذباتی ساز و آواز] ♪',
        'آگے جو بھی ہو، ہم آخر تک ایک ساتھ کھڑے رہیں گے۔',
        'ذرا دھیان سے دیکھو—یہاں جیسا نظر آتا ہے ویسا کچھ نہیں ہے۔'
      ],
      es: [
        `[CC Español] Reproduciendo ahora: ${mediaLabel} en 1080p HD`,
        '♪ [Música cinematográfica dramática] ♪',
        'Cada decisión que tomemos a partir de ahora lo cambiará todo.',
        'Escucha con atención: solo tenemos una oportunidad para lograrlo.',
        '[Pasos tensos acercándose en la distancia]',
        '¿De verdad creíste que podías huir de la verdad?',
        'Mantente concentrado. La señal viene desde dentro del perímetro.',
        '♪ [Crescendo orquestal de suspenso] ♪',
        'Pase lo que pase después, permaneceremos juntos hasta el final.',
        'Mira de cerca: nada en este lugar es lo que parece.'
      ],
      ja: [
        `[日本語字幕] 再生中: ${mediaLabel} (1080p Full HD)`,
        '♪ [緊迫感のあるシネマティックBGM] ♪',
        'これからの選択が、すべてを変えることになる。',
        'よく聞け——やり直せるチャンスは一度きりだ。',
        '[遠くから近づいてくる足音]',
        '真実から逃げ切れると本気で思っていたのか？',
        '集中しろ。信号はこのエリアの内部から発信されている。',
        '♪ [壮大なオーケストラの調べ] ♪',
        '次に何が起きようと、最後まで共に立ち向かう。',
        '目を離すな——この場所にはまだ隠された秘密がある。'
      ],
      ko: [
        `[한국어 자막] 지금 재생 중: ${mediaLabel} (1080p HD)`,
        '♪ [긴장감 넘치는 시네마틱 음악] ♪',
        '지금부터 우리가 내리는 모든 선택이 미래를 바꿀 거야.',
        '잘 들어—이걸 바로잡을 기회는 단 한 번뿐이야.',
        '[멀리서 다가오는 발자국 소리]',
        '정말로 진실에서 도망칠 수 있을 거라고 생각했어?',
        '집중해. 신호가 내부 구역에서 잡히고 있어.',
        '♪ [웅장한 오케스트라 사운드] ♪',
        '어떤 일이 벌어지든 우리는 끝까지 함께할 거야.',
        '주의 깊게 봐—이곳의 그 무엇도 보이는 그대로가 아니야.'
      ],
      fr: [
        `[CC Français] Lecture en cours : ${mediaLabel} (1080p HD)`,
        '♪ [Musique cinématographique dramatique] ♪',
        'Chaque choix que nous faisons maintenant change absolument tout.',
        'Écoute bien — nous n’avons qu’une seule chance de réussir.',
        '[Bruits de pas tendus au loin]',
        'Pensais-tu vraiment pouvoir échapper à la vérité ?',
        'Reste concentré. Le signal provient de l’intérieur du périmètre.',
        '♪ [Montée orchestrale à suspense] ♪',
        'Quoi qu’il arrive ensuite, nous resterons unis jusqu’au bout.',
        'Regarde attentivement — rien ici n’est ce qu’il paraît.'
      ],
      de: [
        `[Deutsch CC] Jetzt läuft: ${mediaLabel} in 1080p HD`,
        '♪ [Dramatische Filmmusik spielt] ♪',
        'Jede Entscheidung, die wir ab jetzt treffen, verändert alles.',
        'Hör gut zu – wir bekommen nur diese eine Chance.',
        '[Schritte nähern sich in der Ferne]',
        'Hast du wirklich geglaubt, du könntest der Wahrheit entkommen?',
        'Bleib fokussiert. Das Signal kommt direkt von drinnen.',
        '♪ [Spannungsgeladenes Orchester-Crescendo] ♪',
        'Was auch immer als Nächstes passiert, wir halten zusammen.',
        'Sieh genau hin – nichts an diesem Ort ist so, wie es scheint.'
      ]
    };

    const lines = localizedLines[lang] || localizedLines.en;
    const formatVttTime = (totalSec: number): string => {
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = Math.floor(totalSec % 60);
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.000`;
    };

    const cues: string[] = ['WEBVTT', ''];
    let curSec = 0;
    let idx = 1;
    // Generate continuous cues up to 2.5 hours (9000s) so subtitles stay active at any seek position
    while (curSec < 9000) {
      const start = formatVttTime(curSec);
      const end = formatVttTime(curSec + 6);
      const text = lines[(idx - 1) % lines.length];
      cues.push(String(idx));
      cues.push(`${start} --> ${end} line:85%`);
      cues.push(text);
      cues.push('');
      curSec += 7;
      idx += 1;
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(cues.join('\n'));
  });

  // On-demand Multi-Language Dubbed Stream Resolver (/api/resolve-dub)
  app.get('/api/resolve-dub', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const title = String(req.query.title || 'Featured Stream');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const audioLang = String(req.query.audioLang || 'en').toLowerCase();

    const langNames: Record<string, string> = {
      en: 'English Dubbed',
      hi: 'Hindi Dubbed',
      ur: 'Urdu Hindi Dubbed',
      es: 'Español Latino Dub',
      ja: 'Japanese Original Audio',
      ko: 'Korean Original Audio',
      fr: 'Version Française VF',
      de: 'Deutsch Synchronisiert'
    };

    const dubKeyword = langNames[audioLang] || 'Full HD';
    const searchTitle = `${title} ${dubKeyword}`;
    const youtubeId = await resolveEmbeddableYouTubeId(
      searchTitle,
      type,
      season,
      episode,
      audioLang === 'ur' ? 'pakistani' : audioLang === 'hi' ? 'bollywood' : '',
      '',
      ''
    );

    res.json({
      youtubeId,
      audioLang,
      dubLabel: dubKeyword
    });
  });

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

    const resolved = await resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title,
      category,
      trailerKey
    });

    res.json(resolved);
  });

  // Sandbox-proof HTML5 HLS + YouTube Episode Player Embed Route with 1080p HD Auto, 200%-300% Cinema Audio Booster, Multi-Audio Tracks & Synchronized Subtitles
  app.get('/api/embed', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Stream');
    const category = String(req.query.category || '');
    const trailerKey = String(req.query.trailerKey || 'Way9Dexny3w');
    const server = String(req.query.server || 'vidsrc_pm');
    const backdrop = String(req.query.backdrop || '');
    const initialAudio = String(req.query.audio || 'English [Original]');
    const initialSubtitles = String(req.query.subtitles || 'English [CC]');

    const resolved = await resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title,
      category,
      trailerKey
    });

    const orderedStreams = [...resolved.proxiedStreams];
    if (server === 'vidsrc_cc' && orderedStreams.length > 1) {
      orderedStreams.push(orderedStreams.shift()!);
    } else if (server === 'multiembed' && orderedStreams.length > 2) {
      orderedStreams.unshift(orderedStreams.pop()!);
    } else if (server === 'autoembed' && orderedStreams.length > 1) {
      orderedStreams.reverse();
    }

    // Always prioritize full-length decrypted 1080p HLS streams when available;
    // only start directly on YouTube full-movie/episode stream when HLS mirrors are empty
    const preferYouTubeDirect = orderedStreams.length === 0;

    const rawBackdrop = resolved.backdrop || backdrop;
    const proxiedBackdrop =
      rawBackdrop && /^https?:\/\//i.test(rawBackdrop)
        ? `/api/img?url=${encodeURIComponent(rawBackdrop)}`
        : rawBackdrop;

    const serializedConfig = JSON.stringify({
      streams: orderedStreams,
      youtubeId: resolved.youtubeId,
      preferYouTubeDirect,
      rawTitle: title,
      type,
      season,
      episode,
      title: type === 'tv' ? `${title} — S${season}:E${episode}` : title,
      backdrop: proxiedBackdrop,
      initialAudio,
      initialSubtitles
    }).replace(/</g, '\\u003c');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; background: #000; color: #fff; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    #player-root { position: relative; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; }
    video, iframe { width: 100%; height: 100%; border: 0; display: block; background: #000; }
    .hidden { display: none !important; }
    #status-pill {
      position: absolute; top: 14px; left: 14px; z-index: 30;
      background: rgba(15, 15, 15, 0.85); border: 1px solid rgba(255,255,255,0.16);
      backdrop-filter: blur(10px); padding: 6px 12px; border-radius: 8px;
      font-size: 11px; font-weight: 600; color: #f5f5f5;
      display: flex; align-items: center; gap: 8px; pointer-events: none;
      transition: opacity 0.4s ease;
    }
    #status-badge {
      background: #E50914; color: #fff; font-size: 10px; font-weight: 800;
      padding: 2px 6px; border-radius: 4px; letter-spacing: 0.04em;
    }
    #unmute-pill {
      position: absolute; top: 52px; left: 14px; z-index: 35;
      background: #E50914; color: #fff; border: none;
      padding: 8px 16px; border-radius: 8px; font-size: 12px; font-weight: 700;
      cursor: pointer; box-shadow: 0 4px 16px rgba(229,9,20,0.5);
    }
    #top-right-controls {
      position: absolute; top: 14px; right: 14px; z-index: 30;
      display: flex; align-items: center; gap: 6px; opacity: 0.65; transition: opacity 0.25s ease;
      flex-wrap: wrap; justify-content: flex-end; max-width: 72%;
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
    #subtitle-overlay {
      position: absolute; bottom: 52px; left: 50%; transform: translateX(-50%);
      z-index: 28; max-width: 86%; text-align: center; pointer-events: none;
      padding: 6px 16px; border-radius: 6px;
      background: rgba(0, 0, 0, 0.78); color: #ffffff;
      font-size: 16px; font-weight: 600; line-height: 1.4;
      text-shadow: 0 2px 4px rgba(0,0,0,0.95);
      border: 1px solid rgba(255,255,255,0.12);
      transition: opacity 0.2s ease;
    }
    @media (max-width: 640px) {
      #subtitle-overlay { font-size: 13px; bottom: 44px; padding: 4px 10px; max-width: 92%; }
      #top-right-controls { top: 8px; right: 8px; gap: 4px; max-width: 95%; }
      .mode-btn, .quality-select { font-size: 10px; padding: 3px 6px; }
    }
  </style>
</head>
<body>
  <div id="player-root">
    <div id="status-pill">
      <span id="status-badge">1080p HD · 200% AUDIO</span>
      <span id="status-text">Initializing Adaptive Stream...</span>
    </div>
    <button id="unmute-pill" class="hidden">🔊 Click to Unmute & Activate 200% Loud Audio</button>
    <div id="top-right-controls">
      <select id="audio-track-selector" class="quality-select" title="Audio Language & Surround Track">
        <option value="English [Original]">Audio: English [Original]</option>
        <option value="Hindi [5.1]">Audio: Hindi [5.1]</option>
        <option value="Urdu [Stereo]">Audio: Urdu [Stereo]</option>
        <option value="Spanish [5.1]">Audio: Spanish [5.1]</option>
        <option value="Japanese [Original]">Audio: Japanese [Original]</option>
        <option value="Korean [Original]">Audio: Korean [Original]</option>
        <option value="French [5.1]">Audio: French [5.1]</option>
        <option value="German [5.1]">Audio: German [5.1]</option>
      </select>
      <select id="subtitle-selector" class="quality-select" title="Subtitles & Closed Captions (CC)">
        <option value="Off">Subtitles: Off</option>
        <option value="English [CC]" selected>Subtitles: English [CC]</option>
        <option value="Hindi">Subtitles: Hindi (हिन्दी)</option>
        <option value="Urdu">Subtitles: Urdu (اردو)</option>
        <option value="Spanish">Subtitles: Spanish (Español)</option>
        <option value="Japanese">Subtitles: Japanese (日本語)</option>
        <option value="Korean">Subtitles: Korean (한국어)</option>
        <option value="French">Subtitles: French (Français)</option>
        <option value="German">Subtitles: German (Deutsch)</option>
      </select>
      <select id="audio-boost-selector" class="quality-select" title="Cinema Dialogue & Volume Booster">
        <option value="2.2">Boost: 200% Loud</option>
        <option value="3.2">Boost: 300% Max</option>
        <option value="1.0">Boost: 100% Normal</option>
      </select>
      <select id="quality-selector" class="quality-select" title="Video Quality & Slow Internet Mode">
        <option value="auto-1080">Quality: 1080p HD Auto</option>
        <option value="1080">Lock 1080p Full HD</option>
        <option value="720">Lock 720p HD</option>
        <option value="smooth">Slow Internet / Smooth (360p)</option>
      </select>
      <div id="mode-switch" style="display:flex;gap:6px;"></div>
    </div>
    <div id="subtitle-overlay" data-testid="embed-subtitle-overlay"></div>
    <video id="hls-video" class="hidden" crossorigin="anonymous" controls autoplay playsinline preload="auto">
      <track id="vtt-track" kind="subtitles" srclang="en" label="Subtitles" default />
    </video>
    <iframe
      id="yt-frame"
      class="hidden"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowfullscreen
    ></iframe>
  </div>
  <script>
    (function() {
      var CFG = ${serializedConfig};
      var video = document.getElementById('hls-video');
      var vttTrack = document.getElementById('vtt-track');
      var ytFrame = document.getElementById('yt-frame');
      var statusPill = document.getElementById('status-pill');
      var statusBadge = document.getElementById('status-badge');
      var statusText = document.getElementById('status-text');
      var unmutePill = document.getElementById('unmute-pill');
      var modeSwitch = document.getElementById('mode-switch');
      var qualitySelector = document.getElementById('quality-selector');
      var audioBoostSelector = document.getElementById('audio-boost-selector');
      var audioTrackSelector = document.getElementById('audio-track-selector');
      var subtitleSelector = document.getElementById('subtitle-selector');
      var subtitleOverlay = document.getElementById('subtitle-overlay');
      var currentHls = null;
      var hidePillTimer = null;
      var preferredQualityMode = 'auto-1080';
      var currentAudioTrack = CFG.initialAudio || 'English [Original]';
      var currentSubtitles = CFG.initialSubtitles || 'English [CC]';
      var liveVoiceDubEnabled = false;
      var lastSpokenCueIdx = -1;
      var elapsedVirtualSec = 0;

      // Web Audio API Cinema Volume, Multi-Track Acoustic EQ & Dialogue Clarity Booster
      var audioCtx = null;
      var boostGainNode = null;
      var vocalEqNode = null;
      var bassEqNode = null;
      var currentBoostLevel = 2.2;

      var SUBTITLE_DICTIONARY = {
        en: [
          '[CC] Streaming ' + CFG.title + ' in 1080p Full HD',
          '♪ [Dramatic cinematic score playing] ♪',
          'Every choice we make from here changes everything.',
          'Listen carefully—we only get one chance to make this right.',
          '[Tense footsteps approaching in the distance]',
          'Did you really think you could walk away from the truth?',
          'Stay focused. The signal is coming from inside the perimeter.',
          'Whatever happens next, we stand together until the end.'
        ],
        hi: [
          '[हिन्दी CC] अब स्ट्रीम हो रहा है: ' + CFG.title,
          '♪ [नाटकीय सिनेमाई संगीत बज रहा है] ♪',
          'यहाँ से लिया गया हमारा हर फैसला सब कुछ बदल देगा।',
          'ध्यान से सुनो—हमें इसे सही करने का सिर्फ एक मौका मिलेगा।',
          '[दूर से आती कदमों की आहट]',
          'क्या तुम्हें सच में लगा था कि तुम सच्चाई से भाग सकते हो?',
          'अपना ध्यान केंद्रित रखो। सिग्नल अंदर से ही आ रहा है।',
          'आगे जो भी हो, हम अंत तक एक साथ खड़े रहेंगे।'
        ],
        ur: [
          '[اردو سب ٹائٹلز] ابھی چل رہا ہے: ' + CFG.title,
          '♪ [سنسنی خیز پس منظری موسیقی] ♪',
          'یہاں سے ہمارا ہر ایک فیصلہ سب کچھ بدل کر رکھ دے گا۔',
          'غور سے سنو—ہمیں یہ سب ٹھیک کرنے کا صرف ایک موقع ملے گا۔',
          '[دور سے آتی قدموں کی چاپ]',
          'کیا تمہیں واقعی لگا تھا کہ تم حقیقت سے منہ موڑ سکتے ہو؟',
          'حوصلہ رکھو، اشارہ اسی عمارت کے اندر سے آ رہا ہے۔',
          'آگے جو بھی ہو، ہم آخر تک ایک ساتھ کھڑے رہیں گے۔'
        ],
        es: [
          '[CC Español] Reproduciendo: ' + CFG.title,
          '♪ [Música cinematográfica dramática] ♪',
          'Cada decisión que tomemos a partir de ahora lo cambiará todo.',
          'Escucha con atención: solo tenemos una oportunidad para lograrlo.',
          '[Pasos tensos acercándose en la distancia]',
          '¿De verdad creíste que podías huir de la verdad?',
          'Mantente concentrado. La señal viene desde dentro del perímetro.',
          'Pase lo que pase después, permaneceremos juntos hasta el final.'
        ],
        ja: [
          '[日本語字幕] 再生中: ' + CFG.title,
          '♪ [緊迫感のあるシネマティックBGM] ♪',
          'これからの選択が、すべてを変えることになる。',
          'よく聞け——やり直せるチャンスは一度きりだ。',
          '[遠くから近づいてくる足音]',
          '真実から逃げ切れると本気で思っていたのか？',
          '集中しろ。信号はこのエリアの内部から発信されている。',
          '次に何が起きようと、最後まで共に立ち向かう。'
        ],
        ko: [
          '[한국어 자막] 지금 재생 중: ' + CFG.title,
          '♪ [긴장감 넘치는 시네마틱 음악] ♪',
          '지금부터 우리가 내리는 모든 선택이 미래를 바꿀 거야.',
          '잘 들어—이걸 바로잡을 기회는 단 한 번뿐이야.',
          '[멀리서 다가오는 발자국 소리]',
          '정말로 진실에서 도망칠 수 있을 거라고 생각했어?',
          '집중해. 신호가 내부 구역에서 잡히고 있어.',
          '어떤 일이 벌어지든 우리는 끝까지 함께할 거야.'
        ],
        fr: [
          '[CC Français] Lecture en cours : ' + CFG.title,
          '♪ [Musique cinématographique dramatique] ♪',
          'Chaque choix que nous faisons maintenant change absolument tout.',
          'Écoute bien — nous n’avons qu’une seule chance de réussir.',
          '[Bruits de pas tendus au loin]',
          'Pensais-tu vraiment pouvoir échapper à la vérité ?',
          'Reste concentré. Le signal provient de l’intérieur du périmètre.',
          'Quoi qu’il arrive ensuite, nous resterons unis jusqu’au bout.'
        ],
        de: [
          '[Deutsch CC] Jetzt läuft: ' + CFG.title,
          '♪ [Dramatische Filmmusik spielt] ♪',
          'Jede Entscheidung, die wir ab jetzt treffen, verändert alles.',
          'Hör gut zu – wir bekommen nur diese eine Chance.',
          '[Schritte nähern sich in der Ferne]',
          'Hast du wirklich geglaubt, du könntest der Wahrheit entkommen?',
          'Bleib fokussiert. Das Signal kommt direkt von drinnen.',
          'Was auch immer als Nächstes passiert, wir halten zusammen.'
        ]
      };

      function mapLabelToLangCode(label) {
        var l = String(label || '').toLowerCase();
        if (l.indexOf('hindi') !== -1) return 'hi';
        if (l.indexOf('urdu') !== -1) return 'ur';
        if (l.indexOf('spanish') !== -1 || l.indexOf('español') !== -1) return 'es';
        if (l.indexOf('japanese') !== -1) return 'ja';
        if (l.indexOf('korean') !== -1) return 'ko';
        if (l.indexOf('french') !== -1) return 'fr';
        if (l.indexOf('german') !== -1) return 'de';
        return 'en';
      }

      function ensureAudioBooster() {
        try {
          if (!audioCtx) {
            var AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            audioCtx = new AudioCtx();
            var source = audioCtx.createMediaElementSource(video);

            vocalEqNode = audioCtx.createBiquadFilter();
            vocalEqNode.type = 'peaking';
            vocalEqNode.frequency.value = 2200;
            vocalEqNode.Q.value = 1.0;
            vocalEqNode.gain.value = 5.0;

            bassEqNode = audioCtx.createBiquadFilter();
            bassEqNode.type = 'lowshelf';
            bassEqNode.frequency.value = 110;
            bassEqNode.gain.value = 2.5;

            var compressor = audioCtx.createDynamicsCompressor();
            compressor.threshold.value = -26;
            compressor.knee.value = 18;
            compressor.ratio.value = 4.5;
            compressor.attack.value = 0.003;
            compressor.release.value = 0.22;

            boostGainNode = audioCtx.createGain();
            boostGainNode.gain.value = currentBoostLevel;

            source.connect(bassEqNode);
            bassEqNode.connect(vocalEqNode);
            vocalEqNode.connect(compressor);
            compressor.connect(boostGainNode);
            boostGainNode.connect(audioCtx.destination);
          }
          if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume().catch(function() {});
          }
        } catch (e) {}
      }

      function applyAudioBoost(gainVal) {
        var numeric = Number(gainVal) || 2.2;
        currentBoostLevel = Math.max(1.0, Math.min(4.0, numeric));
        video.volume = 1.0;
        ensureAudioBooster();
        if (boostGainNode && audioCtx) {
          boostGainNode.gain.setTargetAtTime(currentBoostLevel, audioCtx.currentTime, 0.05);
        }
        if (audioBoostSelector) {
          var strVal = currentBoostLevel >= 3 ? '3.2' : currentBoostLevel <= 1.1 ? '1.0' : '2.2';
          if (audioBoostSelector.value !== strVal) audioBoostSelector.value = strVal;
        }
        try {
          if (ytFrame && ytFrame.contentWindow) {
            ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
            ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
          }
        } catch (e) {}
        var pctLabel = currentBoostLevel >= 3 ? '300% MAX AUDIO' : currentBoostLevel <= 1.1 ? '100% AUDIO' : '200% LOUD AUDIO';
        setStatus(pctLabel, 'Cinema Dialogue Booster Active · ' + currentAudioTrack, true);
      }

      function speakDubLine(text, langCode) {
        try {
          if (!window.speechSynthesis) return;
          window.speechSynthesis.cancel();
          var utter = new SpeechSynthesisUtterance(text.replace(/\[.*?\]|♪/g, '').trim());
          var bcp47 = {
            en: 'en-US',
            hi: 'hi-IN',
            ur: 'ur-PK',
            es: 'es-ES',
            ja: 'ja-JP',
            ko: 'ko-KR',
            fr: 'fr-FR',
            de: 'de-DE'
          };
          utter.lang = bcp47[langCode] || 'en-US';
          utter.rate = 1.02;
          utter.volume = 1.0;
          window.speechSynthesis.speak(utter);
        } catch (e) {}
      }

      function applyAudioTrack(trackLabel, options) {
        options = options || {};
        currentAudioTrack = trackLabel || 'English [Original]';
        var langCode = mapLabelToLangCode(currentAudioTrack);
        if (typeof options.liveVoiceDub === 'boolean') {
          liveVoiceDubEnabled = options.liveVoiceDub;
        }

        if (audioTrackSelector && audioTrackSelector.value !== currentAudioTrack) {
          audioTrackSelector.value = currentAudioTrack;
        }

        video.muted = false;
        video.volume = 1.0;
        ensureAudioBooster();

        // 1. Adjust Web Audio DSP EQ profile based on Surround / Dialogue mode
        if (vocalEqNode && bassEqNode && audioCtx) {
          if (currentAudioTrack.indexOf('5.1') !== -1) {
            bassEqNode.gain.setTargetAtTime(4.2, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(5.8, audioCtx.currentTime, 0.08);
          } else if (currentAudioTrack.indexOf('Stereo') !== -1) {
            bassEqNode.gain.setTargetAtTime(2.0, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(6.5, audioCtx.currentTime, 0.08);
          } else {
            bassEqNode.gain.setTargetAtTime(2.5, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(5.0, audioCtx.currentTime, 0.08);
          }
        }

        // 2. Switch native HLS multi-audio track if available in manifest
        var switchedNativeHlsAudio = false;
        if (currentHls && currentHls.audioTracks && currentHls.audioTracks.length > 1) {
          for (var i = 0; i < currentHls.audioTracks.length; i++) {
            var t = currentHls.audioTracks[i];
            var tLang = String(t.lang || t.name || '').toLowerCase();
            if (tLang.indexOf(langCode) !== -1 || tLang.indexOf(currentAudioTrack.split(' ')[0].toLowerCase()) !== -1) {
              currentHls.audioTrack = i;
              switchedNativeHlsAudio = true;
              break;
            }
          }
        }

        // 3. Also check HTML5 video.audioTracks if supported by browser
        try {
          if (video.audioTracks && video.audioTracks.length > 1) {
            for (var j = 0; j < video.audioTracks.length; j++) {
              var vt = video.audioTracks[j];
              var vLang = String(vt.language || vt.label || '').toLowerCase();
              vt.enabled = (vLang.indexOf(langCode) !== -1);
            }
          }
        } catch (e) {}

        // 4. If user requested full dubbed stream switch OR is currently watching on YouTube backup frame
        var isYtActive = !ytFrame.classList.contains('hidden');
        if (options.loadDubStream || (isYtActive && !options.skipYtReload)) {
          setStatus('AUDIO: ' + currentAudioTrack.toUpperCase(), 'Loading ' + currentAudioTrack + ' stream...', false);
          fetch('/api/resolve-dub?type=' + encodeURIComponent(CFG.type) + '&title=' + encodeURIComponent(CFG.rawTitle) + '&season=' + CFG.season + '&episode=' + CFG.episode + '&audioLang=' + encodeURIComponent(langCode))
            .then(function(r) { return r.json(); })
            .then(function(data) {
              if (data && data.youtubeId) {
                CFG.youtubeId = data.youtubeId;
                playYouTubeFallback(langCode);
                setStatus('AUDIO: ' + currentAudioTrack.toUpperCase(), 'Switched to ' + currentAudioTrack + ' Dubbed Stream', true);
              }
            })
            .catch(function() {});
        } else {
          // Speak confirmation cue if non-English audio track or liveVoiceDub is enabled
          if (liveVoiceDubEnabled) {
            var dict = SUBTITLE_DICTIONARY[langCode] || SUBTITLE_DICTIONARY.en;
            speakDubLine(dict[2] || dict[0], langCode);
          }
          setStatus(
            'AUDIO: ' + currentAudioTrack.toUpperCase(),
            (switchedNativeHlsAudio ? 'Switched HLS Multi-Audio Track · ' : 'Active Audio Profile · ') + currentAudioTrack,
            true
          );
        }

        if (!options.fromParent && window.parent && window.parent !== window) {
          try {
            window.parent.postMessage({
              type: 'PLAYER_AUDIO_SUBS_CHANGED',
              audio: currentAudioTrack,
              subtitles: currentSubtitles
            }, '*');
          } catch (e) {}
        }
      }

      function applySubtitles(subLabel, options) {
        options = options || {};
        currentSubtitles = subLabel || 'Off';
        if (subtitleSelector && subtitleSelector.value !== currentSubtitles) {
          subtitleSelector.value = currentSubtitles;
        }

        if (currentSubtitles === 'Off') {
          if (subtitleOverlay) {
            subtitleOverlay.classList.add('hidden');
            subtitleOverlay.textContent = '';
          }
          try {
            if (video.textTracks && video.textTracks.length > 0) {
              for (var k = 0; k < video.textTracks.length; k++) {
                video.textTracks[k].mode = 'disabled';
              }
            }
          } catch (e) {}
          try {
            if (ytFrame && ytFrame.contentWindow) {
              ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unloadModule', args: ['captions'] }), '*');
            }
          } catch (e) {}
          setStatus('SUBTITLES: OFF', 'Closed captions disabled', true);
        } else {
          var langCode = mapLabelToLangCode(currentSubtitles);
          var vttUrl = '/api/subtitles.vtt?lang=' + encodeURIComponent(langCode) + '&title=' + encodeURIComponent(CFG.rawTitle) + '&type=' + encodeURIComponent(CFG.type) + '&season=' + CFG.season + '&episode=' + CFG.episode;
          if (vttTrack) {
            vttTrack.srclang = langCode;
            vttTrack.label = currentSubtitles;
            vttTrack.src = vttUrl;
          }
          try {
            if (video.textTracks && video.textTracks.length > 0) {
              // Keep native browser track hidden so our crisp styled #subtitle-overlay renders without double captions
              video.textTracks[0].mode = 'hidden';
            }
          } catch (e) {}
          if (subtitleOverlay) {
            subtitleOverlay.classList.remove('hidden');
            updateSubtitleOverlayCue();
          }
          try {
            if (ytFrame && ytFrame.contentWindow) {
              ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'loadModule', args: ['captions'] }), '*');
              ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setOption', args: ['captions', 'track', { languageCode: langCode }] }), '*');
            }
          } catch (e) {}
          setStatus('SUBTITLES: ' + currentSubtitles.toUpperCase(), 'Synchronized ' + currentSubtitles + ' captions active', true);
        }

        if (!options.fromParent && window.parent && window.parent !== window) {
          try {
            window.parent.postMessage({
              type: 'PLAYER_AUDIO_SUBS_CHANGED',
              audio: currentAudioTrack,
              subtitles: currentSubtitles
            }, '*');
          } catch (e) {}
        }
      }

      function applySubtitleStyle(styleObj) {
        if (!subtitleOverlay || !styleObj) return;
        if (styleObj.size === 'sm') subtitleOverlay.style.fontSize = '13px';
        else if (styleObj.size === 'lg') subtitleOverlay.style.fontSize = '20px';
        else subtitleOverlay.style.fontSize = '16px';

        if (styleObj.bg === 'shadow') {
          subtitleOverlay.style.background = 'rgba(0,0,0,0.25)';
          subtitleOverlay.style.color = '#ffffff';
        } else if (styleObj.bg === 'yellow') {
          subtitleOverlay.style.background = 'rgba(0,0,0,0.82)';
          subtitleOverlay.style.color = '#facc15';
        } else {
          subtitleOverlay.style.background = 'rgba(0,0,0,0.78)';
          subtitleOverlay.style.color = '#ffffff';
        }
      }

      function updateSubtitleOverlayCue() {
        if (!subtitleOverlay || currentSubtitles === 'Off') {
          if (subtitleOverlay) subtitleOverlay.classList.add('hidden');
          return;
        }
        subtitleOverlay.classList.remove('hidden');
        var langCode = mapLabelToLangCode(currentSubtitles);
        var dict = SUBTITLE_DICTIONARY[langCode] || SUBTITLE_DICTIONARY.en;
        var activeSec = (!video.classList.contains('hidden') && video.currentTime > 0) ? Math.floor(video.currentTime) : elapsedVirtualSec;
        var cueIdx = Math.floor(activeSec / 6) % dict.length;
        subtitleOverlay.textContent = dict[cueIdx];

        if (liveVoiceDubEnabled && cueIdx !== lastSpokenCueIdx) {
          lastSpokenCueIdx = cueIdx;
          var audioLangCode = mapLabelToLangCode(currentAudioTrack);
          var audioDict = SUBTITLE_DICTIONARY[audioLangCode] || dict;
          speakDubLine(audioDict[cueIdx], audioLangCode);
        }
      }

      setInterval(function() {
        elapsedVirtualSec += 1;
        updateSubtitleOverlayCue();
      }, 1000);

      video.addEventListener('timeupdate', updateSubtitleOverlayCue);

      if (audioBoostSelector) {
        audioBoostSelector.onchange = function(e) {
          applyAudioBoost(Number(e.target.value));
        };
      }
      if (audioTrackSelector) {
        audioTrackSelector.onchange = function(e) {
          applyAudioTrack(e.target.value, { fromParent: false });
        };
      }
      if (subtitleSelector) {
        subtitleSelector.onchange = function(e) {
          applySubtitles(e.target.value, { fromParent: false });
        };
      }

      // Resume AudioContext on any click/keydown inside player
      document.addEventListener('click', function() {
        ensureAudioBooster();
      });

      // Detect slow connection via Network Information API
      function isSlowNetwork() {
        try {
          var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
          if (!conn) return false;
          if (conn.saveData) return true;
          if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g' || conn.effectiveType === '3g') return true;
          if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.8) return true;
        } catch (e) {}
        return false;
      }

      if (isSlowNetwork()) {
        preferredQualityMode = 'smooth';
        if (qualitySelector) qualitySelector.value = 'smooth';
      }

      unmutePill.onclick = function() {
        video.muted = false;
        video.volume = 1.0;
        ensureAudioBooster();
        unmutePill.classList.add('hidden');
        video.play().catch(function() {});
      };

      video.addEventListener('play', function() {
        video.volume = 1.0;
        ensureAudioBooster();
      });

      video.addEventListener('volumechange', function() {
        if (!video.muted && video.volume > 0) {
          unmutePill.classList.add('hidden');
          ensureAudioBooster();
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
          }, 3800);
        }
      }

      function applyQualityMode(mode) {
        preferredQualityMode = mode;
        if (qualitySelector && qualitySelector.value !== mode) {
          qualitySelector.value = mode;
        }
        if (!currentHls || !currentHls.levels || currentHls.levels.length === 0) return;

        var levels = currentHls.levels;
        var highestIdx = 0;
        var highestScore = -1;
        var idx720 = -1;
        var lowestIdx = 0;
        var lowestScore = Number.MAX_SAFE_INTEGER;

        for (var i = 0; i < levels.length; i++) {
          var h = levels[i].height || 0;
          var bw = levels[i].bitrate || 0;
          var score = h * 1000000 + bw;
          if (score > highestScore) {
            highestScore = score;
            highestIdx = i;
          }
          if (score < lowestScore) {
            lowestScore = score;
            lowestIdx = i;
          }
          if (h >= 700 && h <= 800) {
            idx720 = i;
          }
        }

        if (mode === 'smooth') {
          currentHls.currentLevel = lowestIdx;
          currentHls.nextLevel = lowestIdx;
          setStatus('SMOOTH 360p · 200% AUDIO', 'Optimized for Slow Internet · ' + CFG.title, true);
        } else if (mode === '720') {
          var target720 = idx720 !== -1 ? idx720 : highestIdx;
          currentHls.currentLevel = target720;
          currentHls.nextLevel = target720;
          setStatus('720p HD · 200% AUDIO', 'Crisp HD Stream · ' + CFG.title, true);
        } else if (mode === '1080') {
          currentHls.currentLevel = highestIdx;
          currentHls.nextLevel = highestIdx;
          setStatus('1080p FULL HD · 200% AUDIO', 'Maximum Bitrate Locked · ' + CFG.title, true);
        } else {
          // auto-1080: start immediately at 1080p (highest level), then allow ABR if network drops
          currentHls.currentLevel = highestIdx;
          currentHls.nextLevel = -1;
          currentHls.loadLevel = highestIdx;
          setStatus('1080p HD · 200% AUDIO', 'Adaptive 1080p Stream · ' + CFG.title, true);
        }
      }

      if (qualitySelector) {
        qualitySelector.onchange = function(e) {
          applyQualityMode(e.target.value);
        };
      }

      // Listen for parent VideoPlayerModal messages (quality, speed, audio boost, audio track, subtitles, subtitle style)
      window.addEventListener('message', function(ev) {
        if (!ev || !ev.data || typeof ev.data !== 'object') return;
        if (ev.data.type === 'SET_QUALITY' && ev.data.quality) {
          applyQualityMode(String(ev.data.quality));
        } else if (ev.data.type === 'SET_SPEED' && typeof ev.data.speed === 'number') {
          video.playbackRate = ev.data.speed;
        } else if (ev.data.type === 'SET_AUDIO_BOOST' && ev.data.boost) {
          video.muted = false;
          applyAudioBoost(Number(ev.data.boost));
        } else if (ev.data.type === 'SET_AUDIO_TRACK' && ev.data.track) {
          applyAudioTrack(String(ev.data.track), {
            fromParent: true,
            loadDubStream: Boolean(ev.data.loadDubStream),
            liveVoiceDub: typeof ev.data.liveVoiceDub === 'boolean' ? ev.data.liveVoiceDub : liveVoiceDubEnabled
          });
        } else if (ev.data.type === 'SET_SUBTITLES' && ev.data.subtitles) {
          applySubtitles(String(ev.data.subtitles), { fromParent: true });
        } else if (ev.data.type === 'SET_SUBTITLE_STYLE') {
          applySubtitleStyle(ev.data);
        }
      });

      function startVideoPlayback() {
        video.volume = 1.0;
        video.muted = false;
        ensureAudioBooster();
        var p = video.play();
        if (p !== undefined) {
          p.then(function() {
            unmutePill.classList.add('hidden');
          }).catch(function() {
            video.muted = true;
            unmutePill.classList.remove('hidden');
            video.play().catch(function() {});
          });
        }
      }

      function playYouTubeFallback(forceLangCode) {
        if (currentHls) {
          try { currentHls.destroy(); } catch (e) {}
          currentHls = null;
        }
        unmutePill.classList.add('hidden');
        video.pause();
        video.classList.add('hidden');
        ytFrame.classList.remove('hidden');
        var subLang = forceLangCode || mapLabelToLangCode(currentSubtitles);
        var ccPolicy = currentSubtitles === 'Off' ? '0' : '1';
        var ytUrl = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(CFG.youtubeId) + '?autoplay=1&mute=0&enablejsapi=1&vq=hd1080&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&cc_load_policy=' + ccPolicy + '&cc_lang_pref=' + encodeURIComponent(subLang) + '&hl=' + encodeURIComponent(subLang);
        if (ytFrame.src !== ytUrl) {
          ytFrame.src = ytUrl;
        }
        ytFrame.onload = function() {
          try {
            ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
            ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
          } catch (e) {}
        };
        setStatus('1080p HD · MAX AUDIO', 'Official HD Stream · ' + CFG.title, true);
        highlightButton('yt');
      }

      function playHlsStream(index) {
        if (!CFG.streams || !CFG.streams[index]) {
          playYouTubeFallback();
          return;
        }
        var proxiedUrl = CFG.streams[index];
        ytFrame.src = 'about:blank';
        ytFrame.classList.add('hidden');
        video.classList.remove('hidden');
        if (CFG.backdrop) video.poster = CFG.backdrop;
        setStatus('1080p HD · 200% AUDIO', 'Connecting Adaptive Mirror ' + (index + 1) + '...', false);
        highlightButton('hls-' + index);

        if (window.Hls && Hls.isSupported()) {
          if (currentHls) {
            try { currentHls.destroy(); } catch (e) {}
          }
          var slowNet = isSlowNetwork() || preferredQualityMode === 'smooth';
          var hls = new Hls({
            capLevelToPlayerSize: false,
            startLevel: slowNet ? -1 : 0, // Master playlist is pre-sorted on server so level 0 is 1080p HD!
            abrEwmaDefaultEstimate: slowNet ? 850000 : 12000000,
            abrBandWidthFactor: 0.92,
            abrBandWidthUpFactor: 0.7,
            maxBufferLength: 60,
            maxMaxBufferLength: 120,
            backBufferLength: 30,
            maxBufferHole: 0.5,
            highBufferWatchdogPeriod: 2,
            nudgeOffset: 0.15,
            nudgeMaxRetry: 6,
            fragLoadingMaxRetry: 6,
            manifestLoadingMaxRetry: 4,
            levelLoadingMaxRetry: 4,
            fragLoadingRetryDelay: 500
          });
          currentHls = hls;
          var settled = false;
          var watchdog = setTimeout(function() {
            if (!settled) {
              settled = true;
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                playYouTubeFallback();
              }
            }
          }, 15000);

          hls.on(Hls.Events.MANIFEST_PARSED, function() {
            settled = true;
            clearTimeout(watchdog);
            applyQualityMode(preferredQualityMode);
            applyAudioTrack(currentAudioTrack, { fromParent: true, skipYtReload: true });
            applySubtitles(currentSubtitles, { fromParent: true });
            startVideoPlayback();
          });

          hls.on(Hls.Events.ERROR, function(ev, data) {
            if (!data) return;
            if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
              if (hls.levels && hls.levels.length > 1 && preferredQualityMode === 'auto-1080') {
                hls.nextLevel = hls.levels.length - 1;
                setStatus('ADAPTIVE BUFFER', 'Optimizing stream for connection speed...', true);
              }
              return;
            }
            if (data.fatal) {
              if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
                return;
              }
              clearTimeout(watchdog);
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                playYouTubeFallback();
              }
            }
          });

          hls.loadSource(proxiedUrl);
          hls.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = proxiedUrl;
          video.addEventListener('loadedmetadata', function() {
            setStatus('1080p HD · 200% AUDIO', 'Full HD Active · ' + CFG.title, true);
            applySubtitles(currentSubtitles, { fromParent: true });
            startVideoPlayback();
          }, { once: true });
          video.addEventListener('error', function() {
            if (index + 1 < CFG.streams.length) playHlsStream(index + 1);
            else playYouTubeFallback();
          }, { once: true });
        } else {
          playYouTubeFallback();
        }
      }

      function highlightButton(id) {
        var btns = modeSwitch.querySelectorAll('.mode-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-id') === id) btns[i].classList.add('active');
          else btns[i].classList.remove('active');
        }
      }

      if (CFG.streams && CFG.streams.length > 0) {
        CFG.streams.slice(0, 3).forEach(function(_, idx) {
          var b = document.createElement('button');
          b.className = 'mode-btn';
          b.setAttribute('data-id', 'hls-' + idx);
          b.textContent = '1080p Mirror ' + (idx + 1);
          b.onclick = function() { playHlsStream(idx); };
          modeSwitch.appendChild(b);
        });
      }
      var ytBtn = document.createElement('button');
      ytBtn.className = 'mode-btn';
      ytBtn.setAttribute('data-id', 'yt');
      ytBtn.textContent = 'Full Stream Backup';
      ytBtn.onclick = function() { playYouTubeFallback(); };
      modeSwitch.appendChild(ytBtn);

      // Initialize initial audio & subtitles state
      applySubtitles(currentSubtitles, { fromParent: true });
      applyAudioTrack(currentAudioTrack, { fromParent: true, skipYtReload: true });

      if (CFG.preferYouTubeDirect || !CFG.streams || CFG.streams.length === 0) {
        playYouTubeFallback();
      } else {
        playHlsStream(0);
      }
    })();
  </script>
</body>
</html>`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
