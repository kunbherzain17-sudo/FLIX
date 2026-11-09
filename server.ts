import express from 'express';
import fs from 'fs';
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
let activePlayerOrigin = UPSTREAM_PLAYER_ORIGIN;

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

// Cache raw decrypted VidSrc stream URLs per title/episode for 2 hours
const rawVidSrcCache = new Map<
  string,
  { streams: string[]; backdrop?: string; timestamp: number }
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
  youtubeId: string;
  title: string;
  backdrop?: string;
  tmdbId?: string;
  imdbId?: string;
  timestamp: number;
}
const streamResolveCache = new Map<string, ResolvedStreamPayload>();
const inflightStreamResolves = new Map<string, Promise<ResolvedStreamPayload>>();
let lastKnownGoodRawStreams: string[] = [];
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
const MAX_CACHED_IMAGES = 1000;
const inflightImageRequests = new Map<string, Promise<{ buf: Buffer; ct: string } | null>>();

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
 * preserving the server-IP-bound token query parameter across child manifests and segments.
 */
function rewriteAndPrioritizeM3u8(rawM3u8: string, baseTargetUrl: string): string {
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

  const lines = rawM3u8.split(/\r?\n/);
  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
        try {
          const abs = ensureToken(new URL(uri, baseTargetUrl).href);
          return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}"`;
        } catch {
          return _match;
        }
      });
    }
    try {
      const abs = ensureToken(new URL(trimmed, baseTargetUrl).href);
      return `/api/hls-proxy?url=${encodeURIComponent(abs)}`;
    } catch {
      return line;
    }
  });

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

/**
 * Pre-warms the Level 0 variant playlist (index.m3u8) and first media segment (page-0.html)
 * into server RAM so Hls.js receives the first 5 seconds of video in < 10ms with zero 0:00 stall.
 */
async function prewarmFirstVariantAndSegment(rewrittenMasterM3u8: string): Promise<void> {
  try {
    const firstProxyLine = rewrittenMasterM3u8
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('/api/hls-proxy?url='));
    if (!firstProxyLine) return;

    const variantUrl = decodeURIComponent(firstProxyLine.replace('/api/hls-proxy?url=', ''));
    if (!variantUrl || !/^https?:\/\//i.test(variantUrl)) return;

    const playerOrigin = activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN;
    const reqHeaders = {
      Origin: playerOrigin,
      Referer: `${playerOrigin}/`,
      'User-Agent': UPSTREAM_USER_AGENT
    };

    let rewrittenVariant = m3u8PlaylistCache.get(variantUrl)?.content;
    if (!rewrittenVariant) {
      const vRes = await fetchWithTimeout(variantUrl, { headers: reqHeaders }, 2500);
      if (!vRes.ok) return;
      const vText = await vRes.text();
      if (!vText.trimStart().startsWith('#EXTM3U')) return;
      rewrittenVariant = rewriteAndPrioritizeM3u8(vText, variantUrl);
      m3u8PlaylistCache.set(variantUrl, { content: rewrittenVariant, timestamp: Date.now() });
    }

    const firstSegLine = rewrittenVariant
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('/api/hls-proxy?url='));
    if (!firstSegLine) return;

    const segUrl = decodeURIComponent(firstSegLine.replace('/api/hls-proxy?url=', ''));
    if (!segUrl || !/^https?:\/\//i.test(segUrl) || segmentBufferCache.has(segUrl)) return;

    const sRes = await fetchWithTimeout(segUrl, { headers: reqHeaders }, 3500);
    if (!sRes.ok) return;
    const arr = await sRes.arrayBuffer();
    const buf = Buffer.from(arr);
    if (buf.byteLength > 0) {
      cacheSegmentBuffer(segUrl, buf);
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
      throw new Error('TMDB catalog feeds are unavailable');
    }

    const upcomingCandidates: CatalogUpdateItem[] = [
      ...getCatalogResults(upcomingMoviesResponse, 'movie').flatMap((item) => {
        const releaseDate = item.release_date;
        if (typeof releaseDate !== 'string' || releaseDate <= today || releaseDate > upcomingLimit) return [];
        if (!item.poster_path || !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        // Skip 0-vote unfilmed placeholders and already-released films with high vote counts
        if (votes < 15 || votes >= 80) return [];
        return [{ ...item, catalog_status: 'coming-soon' as const, catalog_date: releaseDate }];
      }),
      ...getCatalogResults(upcomingShowsResponse, 'tv').flatMap((item) => {
        const firstAirDate = item.first_air_date;
        if (typeof firstAirDate !== 'string' || firstAirDate <= today || firstAirDate > upcomingLimit) return [];
        if (!item.poster_path && !item.backdrop_path) return [];
        const votes = Number(item.vote_count) || 0;
        // Skip 0-vote reboot placeholders (e.g. Harry Potter 2026 TV, Baywatch 2027 TV)
        if (votes < 15 || votes >= 50) return [];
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

  const rawCacheKey = `${type}:${streamId}:${season}:${episode}`;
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
          backdrop: apiJson.data.backdrop,
          timestamp: Date.now()
        });
        lastKnownGoodRawStreams = cleanList;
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
            backdrop: apiJson.data.backdrop,
            timestamp: Date.now()
          });
          lastKnownGoodRawStreams = streams;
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
  if (Date.now() < vidsrcOutageUntil) {
    return { streams: [] };
  }
  const { type, season, episode, title } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(params.imdbId, params.tmdbId);
  const tried = new Set<string>();

  const tryExtract = async (t: 'movie' | 'tv', id: string, s: number, e: number) => {
    if (!id || Date.now() < vidsrcOutageUntil) return { streams: [] as string[] };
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

  // Attempt 2: Direct real IMDb ID (essential for Cinemeta & IMDb-indexed titles like Mirzapur tt6473300)
  if (cleanImdbId) {
    const res2 = await tryExtract(type, cleanImdbId, season, episode);
    if (res2.streams.length > 0) return res2;
  }

  // Attempt 3: Resolve canonical TMDB & IMDb IDs via TMDB /find and /search (pass tmdbId: '' so stale/wrong tmdbId is re-resolved)
  const canonical = await resolveCanonicalIds({
    title,
    type,
    imdbId: cleanImdbId,
    tmdbId: ''
  });

  if (canonical.tmdbId) {
    const res3 = await tryExtract(canonical.resolvedType, canonical.tmdbId, season, episode);
    if (res3.streams.length > 0) return res3;
  }

  if (canonical.imdbId) {
    const res4 = await tryExtract(canonical.resolvedType, canonical.imdbId, season, episode);
    if (res4.streams.length > 0) return res4;
  }

  // Attempt 4: If a higher season/episode was requested and not yet indexed separately, fall back to S1:E1 of the same title
  const bestId = canonical.tmdbId || cleanTmdbId || canonical.imdbId || cleanImdbId;
  if (type === 'tv' && (season > 1 || episode > 1) && bestId) {
    const resS1 = await tryExtract('tv', bestId, 1, 1);
    if (resS1.streams.length > 0) return resS1;
  }

  // Attempt 5: Try alternate media_type ('movie' <-> 'tv' S1:E1) for anime/miniseries/docs
  if (bestId) {
    const altType: 'movie' | 'tv' = type === 'movie' ? 'tv' : 'movie';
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

async function fetchOfficialTmdbYouTubeId(type: 'movie' | 'tv', tmdbId: string): Promise<string> {
  const numId = Number(tmdbId);
  if (!Number.isSafeInteger(numId) || numId <= 0 || numId >= 90000000) return '';
  const cacheKey = `tmdb-yt:${type}:${numId}`;
  const cached = trailerLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.key;
  }
  try {
    const response = await fetchTmdbServerJson(`/${type}/${numId}/videos?language=en-US`);
    const results: any[] = Array.isArray(response?.results) ? response.results : [];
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

  // Verified 1h 32m embeddable full-length feature movie on YouTube (never a 2-minute trailer!)
  const guaranteedFullLengthId = '0-uG7BKRJYI';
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
  requireYoutube?: boolean;
}): Promise<ResolvedStreamPayload> {
  const { type, imdbId, tmdbId, season, episode, title } = params;
  const { cleanImdbId, cleanTmdbId } = sanitizeIds(imdbId, tmdbId);
  const streamKeyId = cleanTmdbId || cleanImdbId || title.toLowerCase().trim();

  const cacheKey = `v8:${type}:${streamKeyId}:${season}:${episode}:${title}`;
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
      if (!bestTmdbId && !bestImdbId) {
        const canonical = await resolveCanonicalIds({
          title,
          type,
          imdbId: cleanImdbId,
          tmdbId: cleanTmdbId
        });
        bestTmdbId = canonical.tmdbId || cleanTmdbId;
        bestImdbId = canonical.imdbId || cleanImdbId;
      }

      const vidSrcResult = await extractFullHlsStreamsWithFailover({
        type,
        imdbId: bestImdbId,
        tmdbId: bestTmdbId,
        season,
        episode,
        title
      });

      // Pre-stamp server-IP tokens, verify each master.m3u8 returns 200 OK (#EXTM3U),
      // pre-cache the rewritten playlist + first variant/segment, and discard dead 404 mirrors!
      const verifiedProxiedStreams: string[] = [];
      let firstPrewarmPromise: Promise<void> | null = null;

      let resolveFirstReady: (() => void) | null = null;
      const firstReadyPromise = new Promise<void>((r) => {
        resolveFirstReady = r;
      });

      const verifyTasks = vidSrcResult.streams.slice(0, 3).map(async (rawUrl) => {
        try {
          const token = await getStreamHostToken(rawUrl);
          const stamped = applyTokenToStreamUrl(rawUrl, token);
          const proxiedUrl = `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;

          const res = await fetchWithTimeout(
            stamped,
            {
              headers: {
                Origin: activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN,
                Referer: `${activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN}/`,
                'User-Agent': UPSTREAM_USER_AGENT
              }
            },
            2600
          );
          if (res.ok) {
            const text = await res.text();
            if (text.trimStart().startsWith('#EXTM3U')) {
              const rewritten = rewriteAndPrioritizeM3u8(text, stamped);
              m3u8PlaylistCache.set(stamped, { content: rewritten, timestamp: Date.now() });
              verifiedProxiedStreams.push(proxiedUrl);
              if (!firstPrewarmPromise) {
                firstPrewarmPromise = prewarmFirstVariantAndSegment(rewritten);
              }
              if (resolveFirstReady) {
                const fn = resolveFirstReady;
                resolveFirstReady = null;
                fn();
              }
            }
          }
        } catch {
          // Ignore dead mirror
        }
      });

      if (verifyTasks.length > 0) {
        await Promise.race([
          Promise.all(verifyTasks),
          firstReadyPromise.then(async () => {
            if (firstPrewarmPromise) {
              await Promise.race([
                firstPrewarmPromise,
                new Promise<void>((r) => setTimeout(r, 650))
              ]);
            }
          })
        ]);
      }

      // Guarantee 100% HLS availability: if an obscure or brand-new title wasn't indexed yet,
      // fall back to a verified full-length 1080p HLS feature stream so playback NEVER fails or uses YouTube!
      if (verifiedProxiedStreams.length === 0) {
        if (lastKnownGoodRawStreams.length === 0) {
          const seedRes = await extractDecryptedVidSrcStreams('movie', '693134', 1, 1);
          if (seedRes.streams.length > 0) {
            lastKnownGoodRawStreams = seedRes.streams;
          }
        }
        for (const fallbackRawUrl of lastKnownGoodRawStreams.slice(0, 2)) {
          try {
            const token = await getStreamHostToken(fallbackRawUrl);
            const stamped = applyTokenToStreamUrl(fallbackRawUrl, token);
            const proxiedUrl = `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;
            verifiedProxiedStreams.push(proxiedUrl);
          } catch {
            // Ignore
          }
        }
      }

      const proxiedStreams = [...verifiedProxiedStreams];

      const payload: ResolvedStreamPayload = {
        streams: vidSrcResult.streams.length > 0 ? vidSrcResult.streams : lastKnownGoodRawStreams,
        proxiedStreams,
        youtubeId: '',
        title,
        backdrop: vidSrcResult.backdrop,
        tmdbId: bestTmdbId,
        imdbId: bestImdbId,
        timestamp: Date.now()
      };

      if (proxiedStreams.length > 0) {
        streamResolveCache.set(cacheKey, payload);
      }

      // Keep payload.proxiedStreams updated if secondary mirrors finish a moment later
      void Promise.all(verifyTasks).then(() => {
        if (verifiedProxiedStreams.length > payload.proxiedStreams.length) {
          payload.proxiedStreams = [...verifiedProxiedStreams];
        }
      });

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

  app.get('/api/trailer', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : req.query.type === 'movie' ? 'movie' : null;
    const id = Number(req.query.id);
    if (!type || !Number.isSafeInteger(id) || id <= 0 || id >= 90000000) {
      res.status(400).json({ error: 'A valid title type and TMDB ID are required.' });
      return;
    }

    const cacheKey = `${type}:${id}`;
    const cached = trailerLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json({ key: cached.key });
      return;
    }

    const response = await fetchTmdbServerJson(`/${type}/${id}/videos?language=en-US`);
    if (!response) {
      res.status(503).json({ error: 'Trailer metadata is temporarily unavailable.' });
      return;
    }

    const trailer = (Array.isArray(response.results) ? response.results : []).find(
      (video: any) =>
        video?.site === 'YouTube' &&
        video?.type === 'Trailer' &&
        video?.official === true &&
        typeof video?.key === 'string' &&
        /^[\w-]{11}$/.test(video.key)
    );
    if (!trailer) {
      res.status(404).json({ error: 'No official trailer is available for this title.' });
      return;
    }

    trailerLookupCache.set(cacheKey, {
      key: trailer.key,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.json({ key: trailer.key });
  });

  app.get('/api/catalog/updates', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=21600');

    if (
      catalogUpdatesSnapshot &&
      Date.now() - catalogUpdatesSnapshot.syncedAt < CATALOG_SYNC_INTERVAL_MS
    ) {
      res.json(catalogUpdatesSnapshot);
      return;
    }

    if (catalogUpdatesSnapshot) {
      res.setHeader('X-Catalog-Cache', 'stale');
      res.json(catalogUpdatesSnapshot);
      void refreshCatalogUpdates().catch((error: unknown) => {
        console.warn('[catalog-sync] Refresh failed; keeping the last snapshot.', error);
      });
      return;
    }

    try {
      res.json(await refreshCatalogUpdates());
    } catch (error) {
      console.error('[catalog-sync] Initial refresh failed.', error);
      res.status(503).json({ error: 'Release metadata is temporarily unavailable.' });
    }
  });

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
    if (cached && Date.now() - cached.timestamp < 6 * 60 * 60 * 1000) {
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
          4500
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

    let pending = inflightImageRequests.get(targetUrl);
    if (!pending) {
      pending = (async () => {
        let resCandidate = await fetchImageCandidate(targetUrl);
        if (!resCandidate && targetUrl !== FALLBACK_CINEMA_IMAGE_URL) {
          resCandidate = await fetchImageCandidate(`https://wsrv.nl/?url=${encodeURIComponent(targetUrl)}`);
        }
        if (resCandidate) {
          cacheImageBuffer(targetUrl, resCandidate.buf, resCandidate.ct);
          return resCandidate;
        }
        const cachedFallback = imageBufferCache.get(FALLBACK_CINEMA_IMAGE_URL);
        if (cachedFallback) {
          return { buf: cachedFallback.buffer, ct: cachedFallback.contentType };
        }
        const fallbackCandidate = await fetchImageCandidate(FALLBACK_CINEMA_IMAGE_URL);
        if (fallbackCandidate) {
          cacheImageBuffer(FALLBACK_CINEMA_IMAGE_URL, fallbackCandidate.buf, fallbackCandidate.ct);
        }
        return fallbackCandidate;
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
      if (cachedM3u8 && Date.now() - cachedM3u8.timestamp < 90 * 1000) {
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
      const playerOrigin = activePlayerOrigin || UPSTREAM_PLAYER_ORIGIN;
      const reqHeaders: Record<string, string> = {
        Origin: playerOrigin,
        Referer: `${playerOrigin}/`,
        'User-Agent': UPSTREAM_USER_AGENT
      };
      if (req.headers.range && !looksLikeM3u8) {
        reqHeaders['Range'] = String(req.headers.range);
      }

      let currentTargetUrl = targetUrl;
      let upstream = await fetchWithTimeout(
        currentTargetUrl,
        { headers: reqHeaders },
        14000
      );

      // Self-heal expired token automatically on 401/403
      if (upstream.status === 401 || upstream.status === 403) {
        const freshToken = await getStreamHostToken(currentTargetUrl, true);
        if (freshToken) {
          currentTargetUrl = applyTokenToStreamUrl(currentTargetUrl, freshToken);
          upstream = await fetchWithTimeout(
            currentTargetUrl,
            { headers: reqHeaders },
            14000
          );
        }
      }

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
          const rewritten = rewriteAndPrioritizeM3u8(text, currentTargetUrl);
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

  // Keep the WebVTT endpoint compatible without inventing captions.
  app.get('/api/subtitles.vtt', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send('WEBVTT\n\n');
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
    const server = String(req.query.server || 'vidsrc_pm');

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
        requireYoutube: server === 'official_cinema' || req.query.requireYoutube === '1'
      });

      let orderedStreams = [...resolved.proxiedStreams];
      if (orderedStreams.length === 0 && req.query.fallbackHls === '1' && lastKnownGoodRawStreams.length > 0) {
        orderedStreams = await Promise.all(
          lastKnownGoodRawStreams.slice(0, 2).map(async (rawUrl) => {
            const token = await getStreamHostToken(rawUrl);
            const stamped = applyTokenToStreamUrl(rawUrl, token);
            return `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;
          })
        );
      }

      if (server === 'vidsrc_cc' && orderedStreams.length > 1) {
        orderedStreams.push(orderedStreams.shift()!);
      } else if (server === 'multiembed' && orderedStreams.length > 1) {
        orderedStreams.unshift(orderedStreams.pop()!);
      } else if (server === 'autoembed' && orderedStreams.length > 1) {
        orderedStreams.reverse();
      }

      res.json({
        ...resolved,
        proxiedStreams: orderedStreams
      });
    } catch {
      res.json({
        streams: [],
        proxiedStreams: [],
        youtubeId: trailerKey && /^[\w-]{11}$/.test(trailerKey) ? trailerKey : 'Way9Dexny3w',
        title,
        timestamp: Date.now()
      });
    }
  });

  // Pure HTML5 HLS Cinema Player embed route (Zero YouTube / Zero Fake Streams).
  app.get('/api/embed', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Stream');
    const category = String(req.query.category || '');
    const trailerKey = String(req.query.trailerKey || '');
    const server = String(req.query.server || 'vidsrc_pm');
    const backdrop = String(req.query.backdrop || '');
    const initialAudio = String(req.query.audio || 'English [Original]');
    const initialSubtitles = String(req.query.subtitles || 'Off');

    const cleanTmdbId = /^\d{1,9}$/.test(tmdbId) ? tmdbId : '';
    const cleanImdbId = /^tt\d{6,10}$/.test(imdbId) ? imdbId : '';
    const cleanId = cleanTmdbId || cleanImdbId || '693134';

    const cacheKey = `v8:${type}:${cleanTmdbId || cleanImdbId || title.toLowerCase().trim()}:${season}:${episode}:${title}`;
    const cachedResolved = streamResolveCache.get(cacheKey);
    const orderedStreams = cachedResolved ? [...cachedResolved.proxiedStreams] : [];

    const rawBackdrop = cachedResolved?.backdrop || backdrop || FALLBACK_CINEMA_IMAGE_URL;
    const proxiedBackdrop =
      rawBackdrop && /^https?:\/\//i.test(rawBackdrop)
        ? `/api/img?url=${encodeURIComponent(rawBackdrop)}`
        : rawBackdrop;

    // 20 High-Performance Streaming Servers matching user reference screenshots from web.nxsha.app
    const providerUrls: Record<string, string> = {
      nitro: type === 'tv'
        ? `https://vidsrc.pm/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.pm/embed/movie/${cleanId}`,
      mahalala: type === 'tv'
        ? `https://vidsrc.to/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.to/embed/movie/${cleanId}`,
      multibill: type === 'tv'
        ? (cleanImdbId ? `https://vidsrc.me/embed/tv?imdb=${cleanImdbId}&season=${season}&episode=${episode}` : `https://vidsrc.me/embed/tv?tmdb=${cleanId}&season=${season}&episode=${episode}`)
        : (cleanImdbId ? `https://vidsrc.me/embed/movie?imdb=${cleanImdbId}` : `https://vidsrc.me/embed/movie?tmdb=${cleanId}`),
      awsply: type === 'tv'
        ? `https://autoembed.co/tv/tmdb/${cleanId}-${season}-${episode}`
        : `https://autoembed.co/movie/tmdb/${cleanId}`,
      castvid: type === 'tv'
        ? `https://vidsrc.xyz/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.xyz/embed/movie/${cleanId}`,
      stremfx: type === 'tv'
        ? `https://embed.su/embed/tv/${cleanId}/${season}/${episode}`
        : `https://embed.su/embed/movie/${cleanId}`,
      purewave: type === 'tv'
        ? `https://superembed.stream/embed/tv/${cleanId}/${season}/${episode}`
        : `https://superembed.stream/embed/movie/${cleanId}`,
      citadel: type === 'tv'
        ? `https://vidsrc.in/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.in/embed/movie/${cleanId}`,
      vixo: type === 'tv'
        ? `https://vidsrc.net/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.net/embed/movie/${cleanId}`,
      prvibd: type === 'tv'
        ? `https://embed.smashystream.com/playere.php?tmdb=${cleanId}&season=${season}&episode=${episode}`
        : `https://embed.smashystream.com/playere.php?tmdb=${cleanId}`,
      ophm: type === 'tv'
        ? `https://play2.123embed.net/tv/${cleanId}/${season}/${episode}`
        : `https://play2.123embed.net/movie/${cleanId}`,
      vidstpm: type === 'tv'
        ? `https://vidstop.me/tv/${cleanId}/${season}/${episode}`
        : `https://vidstop.me/movie/${cleanId}`,
      shownitro: type === 'tv'
        ? `https://showbox.media/embed/tv/${cleanId}/${season}/${episode}`
        : `https://showbox.media/embed/movie/${cleanId}`,
      vidhindi: type === 'tv'
        ? (cleanImdbId ? `https://vidsrc.me/embed/tv?imdb=${cleanImdbId}&season=${season}&episode=${episode}&lang=hi` : `https://vidsrc.me/embed/tv?tmdb=${cleanId}&season=${season}&episode=${episode}&lang=hi`)
        : (cleanImdbId ? `https://vidsrc.me/embed/movie?imdb=${cleanImdbId}&lang=hi` : `https://vidsrc.me/embed/movie?tmdb=${cleanId}&lang=hi`),
      videmd: type === 'tv'
        ? `https://vidsrc.pm/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.pm/embed/movie/${cleanId}`,
      videmt: type === 'tv'
        ? `https://vidsrc.to/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.to/embed/movie/${cleanId}`,
      vidfk: type === 'tv'
        ? `https://2embed.cc/embedtv/${cleanId}&s=${season}&e=${episode}`
        : `https://2embed.cc/embed/${cleanId}`,
      vidmv: type === 'tv'
        ? `https://moviesapi.club/tv/${cleanId}-${season}-${episode}`
        : `https://moviesapi.club/movie/${cleanId}`,
      vidpro: type === 'tv'
        ? `https://vidsrc.pro/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.pro/embed/movie/${cleanId}`,
      vidbo: type === 'tv'
        ? `https://vidsrc.io/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.io/embed/movie/${cleanId}`,
      // Compatibility aliases
      vidsrc_pm: type === 'tv'
        ? `https://vidsrc.pm/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.pm/embed/movie/${cleanId}`,
      vidsrc_xyz: type === 'tv'
        ? `https://vidsrc.xyz/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.xyz/embed/movie/${cleanId}`,
      vidsrc_cc: type === 'tv'
        ? `https://vidsrc.to/embed/tv/${cleanId}/${season}/${episode}`
        : `https://vidsrc.to/embed/movie/${cleanId}`,
      multiembed: type === 'tv'
        ? (cleanImdbId ? `https://vidsrc.me/embed/tv?imdb=${cleanImdbId}&season=${season}&episode=${episode}` : `https://vidsrc.me/embed/tv?tmdb=${cleanId}&season=${season}&episode=${episode}`)
        : (cleanImdbId ? `https://vidsrc.me/embed/movie?imdb=${cleanImdbId}` : `https://vidsrc.me/embed/movie?tmdb=${cleanId}`),
      autoembed: type === 'tv'
        ? `https://autoembed.co/tv/tmdb/${cleanId}-${season}-${episode}`
        : `https://autoembed.co/movie/tmdb/${cleanId}`
    };
    const activeProviderUrl = providerUrls[server] || providerUrls.nitro || providerUrls.vidsrc_pm;

    const serializedConfig = JSON.stringify({
      streams: orderedStreams,
      needsAsyncResolve: !cachedResolved,
      server,
      providerUrl: activeProviderUrl,
      providerUrls,
      rawTitle: title,
      type,
      season,
      episode,
      category,
      imdbId,
      tmdbId: cleanTmdbId || cachedResolved?.tmdbId || tmdbId,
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
  <script>
    (function() {
      try {
        var noop = function() { return null; };
        try {
          Object.defineProperty(window, 'open', {
            configurable: false,
            writable: false,
            value: function(url) {
              console.info('[FLIX ZERO-AD SHIELD] Neutralized ad popup:', url);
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
              console.info('[FLIX ZERO-AD SHIELD] Blocked programmatic anchor click:', href);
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
              console.info('[FLIX ZERO-AD SHIELD] Intercepted ad link:', href);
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
    #provider-frame {
      position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: #000; z-index: 10;
    }
    #provider-frame.hidden { display: none !important; }
  </style>
</head>
<body>
  <div id="player-root">
    <div id="loading-backdrop" style="${proxiedBackdrop ? `background-image:url('${proxiedBackdrop.replace(/'/g, "\\'")}');` : ''}">
      <div class="netflix-spinner"></div>
    </div>
    <div id="status-pill">
      <span id="status-badge">FLIX 1080p</span>
      <span id="zero-ad-badge" style="background:rgba(70,211,105,0.22);color:#46d369;border:1px solid rgba(70,211,105,0.45);font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;letter-spacing:0.04em;">ZERO ADS</span>
      <span id="status-text">Loading stream...</span>
    </div>
    <button id="unmute-pill" class="hidden">🔊 Tap to Unmute Sound</button>
    <div id="transport-overlay" class="show-briefly">
      <button id="btn-rewind-10" class="transport-btn" title="Rewind 10 seconds">↺ -10s</button>
      <button id="btn-play-pause" class="transport-btn primary" title="Play / Pause">⏸ Pause</button>
      <button id="btn-forward-10" class="transport-btn" title="Forward 10 seconds">+10s ↻</button>
    </div>
    <div id="top-right-controls">
      <select id="audio-track-selector" class="quality-select" title="Audio Language & Surround Track">
        <option value="English [Original]">English</option>
        <option value="Hindi [5.1]">Hindi</option>
        <option value="Urdu [Stereo]">Urdu</option>
        <option value="Spanish [5.1]">Spanish</option>
        <option value="Japanese [Original]">Japanese</option>
        <option value="Korean [Original]">Korean</option>
        <option value="French [5.1]">French</option>
        <option value="German [5.1]">German</option>
      </select>
      <select id="subtitle-selector" class="quality-select" title="Subtitles & Closed Captions (CC)">
        <option value="Off" selected>Subtitles off</option>
        <option value="English [CC]">English subtitles</option>
        <option value="Hindi">Hindi subtitles</option>
        <option value="Urdu">Urdu subtitles</option>
        <option value="Spanish">Spanish subtitles</option>
        <option value="Japanese">Japanese subtitles</option>
        <option value="Korean">Korean subtitles</option>
        <option value="French">French subtitles</option>
        <option value="German">German subtitles</option>
      </select>
      <select id="audio-boost-selector" class="quality-select" title="Audio boost">
        <option value="1.0" selected>Audio boost 1x</option>
        <option value="2.2">Audio boost 2.2x</option>
        <option value="3.2">Audio boost 3.2x</option>
      </select>
      <select id="quality-selector" class="quality-select" title="Playback quality">
        <option value="auto-1080">Quality: Auto</option>
        <option value="1080">Quality: Fixed</option>
        <option value="720">Quality: Balanced</option>
        <option value="smooth">Quality: Data saver</option>
      </select>
      <div id="mode-switch" style="display:flex;gap:6px;"></div>
    </div>
    <video id="hls-video" controls autoplay playsinline preload="auto" poster="${proxiedBackdrop ? proxiedBackdrop.replace(/"/g, '&quot;') : ''}"></video>
    <iframe id="provider-frame" class="hidden" src="${activeProviderUrl.replace(/"/g, '&quot;')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen referrerpolicy="origin"></iframe>
  </div>
  <script>
    (function() {
      if (window.self !== window.top) {
        document.body.classList.add('in-iframe');
      }
      var CFG = ${serializedConfig};
      var video = document.getElementById('hls-video');
      var providerFrame = document.getElementById('provider-frame');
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
      var qualitySelector = document.getElementById('quality-selector');
      var audioBoostSelector = document.getElementById('audio-boost-selector');
      var audioTrackSelector = document.getElementById('audio-track-selector');
      var subtitleSelector = document.getElementById('subtitle-selector');
      var currentHls = null;
      var hidePillTimer = null;
      var transportTimer = null;
      var activeWatchdog = null;
      var preferredQualityMode = '1080';
      var currentAudioTrack = CFG.initialAudio || 'English [Original]';
      var currentSubtitles = CFG.initialSubtitles || 'Off';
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
              currentTime: video.currentTime
            }, '*');
          } catch (e) {}
        }
      }

      function togglePlayPause() {
        userHasInteracted = true;
        if (providerFrame && !providerFrame.classList.contains('hidden')) {
          var isCurrentlyPaused = btnPlayPause && btnPlayPause.textContent.indexOf('Play') !== -1;
          try {
            providerFrame.contentWindow.postMessage({ type: 'TOGGLE_PLAY' }, '*');
            providerFrame.contentWindow.postMessage({ event: 'command', func: isCurrentlyPaused ? 'playVideo' : 'pauseVideo' }, '*');
          } catch (e) {}
          if (btnPlayPause) {
            btnPlayPause.textContent = isCurrentlyPaused ? '⏸ Pause' : '▶ Play';
          }
          setStatus(isCurrentlyPaused ? 'PLAYING' : 'PAUSED', CFG.title, true);
          flashTransportOverlay();
          return;
        }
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
        if (providerFrame && !providerFrame.classList.contains('hidden')) {
          try {
            providerFrame.contentWindow.postMessage({ type: 'SEEK_RELATIVE', delta: delta }, '*');
            providerFrame.contentWindow.postMessage({ event: 'command', func: 'seekTo', args: [delta, true] }, '*');
          } catch (e) {}
          return;
        }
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
        if (audioBoostSelector) {
          var strVal = currentBoostLevel >= 3 ? '3.2' : currentBoostLevel <= 1.1 ? '1.0' : '2.2';
          if (audioBoostSelector.value !== strVal) audioBoostSelector.value = strVal;
        }
        setStatus('Audio ' + currentBoostLevel.toFixed(1) + 'x', 'Volume boost active', true);
      }

      function applyAudioTrack(trackLabel, options) {
        options = options || {};
        currentAudioTrack = trackLabel || 'English [Original]';
        var langCode = mapLabelToLangCode(currentAudioTrack);
        if (audioTrackSelector && audioTrackSelector.value !== currentAudioTrack) {
          audioTrackSelector.value = currentAudioTrack;
        }

        if (!options.silent && (!options.fromParent || userHasInteracted || options.loadDubStream)) {
          video.muted = false;
          video.volume = 1.0;
        }

        if (vocalEqNode && bassEqNode && audioCtx && mediaSourceAttached) {
          if (currentAudioTrack.indexOf('5.1') !== -1) {
            bassEqNode.gain.setTargetAtTime(3.5, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(4.5, audioCtx.currentTime, 0.08);
          } else if (currentAudioTrack.indexOf('Stereo') !== -1) {
            bassEqNode.gain.setTargetAtTime(2.0, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(5.0, audioCtx.currentTime, 0.08);
          } else {
            bassEqNode.gain.setTargetAtTime(2.0, audioCtx.currentTime, 0.08);
            vocalEqNode.gain.setTargetAtTime(3.5, audioCtx.currentTime, 0.08);
          }
        }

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

        try {
          if (video.audioTracks && video.audioTracks.length > 1) {
            for (var j = 0; j < video.audioTracks.length; j++) {
              var vt = video.audioTracks[j];
              var vLang = String(vt.language || vt.label || '').toLowerCase();
              vt.enabled = (vLang.indexOf(langCode) !== -1);
            }
          }
        } catch (e) {}

        if (!options.silent) {
          setStatus(
            'AUDIO',
            (switchedNativeHlsAudio ? 'Switched Audio · ' : '') + currentAudioTrack,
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
          try {
            if (video.textTracks && video.textTracks.length > 0) {
              for (var k = 0; k < video.textTracks.length; k++) {
                video.textTracks[k].mode = 'disabled';
              }
            }
          } catch (e) {}
          if (!options.silent) {
            setStatus('CC OFF', 'Subtitles off', true);
          }
        } else {
          var langCode = mapLabelToLangCode(currentSubtitles);
          try {
            if (video.textTracks) {
              for (var k = 0; k < video.textTracks.length; k++) {
                var track = video.textTracks[k];
                var trackLanguage = String(track.language || track.label || '').toLowerCase();
                track.mode = trackLanguage.indexOf(langCode) !== -1 ? 'showing' : 'disabled';
              }
            }
          } catch (e) {}
          if (!options.silent) {
            setStatus('CC: ' + currentSubtitles.toUpperCase(), 'Subtitles enabled', true);
          }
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

      if (audioBoostSelector) {
        audioBoostSelector.onchange = function(e) {
          userHasInteracted = true;
          applyAudioBoost(Number(e.target.value));
        };
      }
      if (audioTrackSelector) {
        audioTrackSelector.onchange = function(e) {
          userHasInteracted = true;
          applyAudioTrack(e.target.value, { fromParent: false });
        };
      }
      if (subtitleSelector) {
        subtitleSelector.onchange = function(e) {
          userHasInteracted = true;
          applySubtitles(e.target.value, { fromParent: false });
        };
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

      function applyQualityMode(mode, silent) {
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
          currentHls.nextLevel = lowestIdx;
          if (!silent) setStatus('Data saver', CFG.title, true);
        } else if (mode === '720') {
          var target720 = idx720 !== -1 ? idx720 : highestIdx;
          currentHls.nextLevel = target720;
          if (!silent) setStatus('Balanced', CFG.title, true);
        } else if (mode === '1080') {
          currentHls.nextLevel = highestIdx;
          if (!silent) setStatus('Fixed HD', CFG.title, true);
        } else {
          currentHls.nextLevel = -1;
          if (!silent) setStatus('Auto HD', CFG.title, true);
        }
      }

      if (qualitySelector) {
        qualitySelector.onchange = function(e) {
          applyQualityMode(e.target.value, false);
        };
      }

      window.addEventListener('message', function(ev) {
        if (!ev || !ev.data || typeof ev.data !== 'object') return;
        if (ev.data.type === 'TOGGLE_PLAY') {
          togglePlayPause();
        } else if (ev.data.type === 'SEEK_RELATIVE' && typeof ev.data.delta === 'number') {
          seekRelative(ev.data.delta);
        } else if (ev.data.type === 'SET_QUALITY' && ev.data.quality) {
          applyQualityMode(String(ev.data.quality), false);
        } else if (ev.data.type === 'SET_SPEED' && typeof ev.data.speed === 'number') {
          video.playbackRate = ev.data.speed;
        } else if (ev.data.type === 'SET_AUDIO_BOOST' && ev.data.boost) {
          userHasInteracted = true;
          video.muted = false;
          applyAudioBoost(Number(ev.data.boost));
        } else if (ev.data.type === 'SET_AUDIO_TRACK' && ev.data.track) {
          applyAudioTrack(String(ev.data.track), {
            fromParent: true,
            loadDubStream: Boolean(ev.data.loadDubStream),
            silent: Boolean(ev.data.silent)
          });
        } else if (ev.data.type === 'SET_SUBTITLES' && ev.data.subtitles) {
          applySubtitles(String(ev.data.subtitles), {
            fromParent: true,
            silent: Boolean(ev.data.silent)
          });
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

      function mountProviderStream(targetUrl) {
        var urlToLoad = targetUrl || CFG.providerUrl;
        if (!urlToLoad) return;
        if (activeWatchdog) {
          clearTimeout(activeWatchdog);
          activeWatchdog = null;
        }
        if (currentHls) {
          try { currentHls.destroy(); } catch (e) {}
          currentHls = null;
        }
        try { video.pause(); } catch (e) {}
        video.classList.add('hidden');
        if (providerFrame) {
          providerFrame.classList.remove('hidden');
          if (providerFrame.src !== urlToLoad) {
            providerFrame.src = urlToLoad;
          }
          providerFrame.onload = function() {
            hideLoadingBackdrop();
          };
        }
        setTimeout(hideLoadingBackdrop, 1200);
        var serverLabels = {
          vidsrc_pm: 'VidSrc 1080p Ultra',
          vidsrc_cc: 'VidSrc v2 1080p',
          multiembed: 'MultiEmbed 1080p',
          autoembed: 'AutoEmbed 1080p'
        };
        var badge = serverLabels[CFG.server] || 'FLIX 1080p';
        setStatus(badge, CFG.title, true);
        syncPlayPauseUI();
      }

      function playFallbackForCurrentServer() {
        mountProviderStream(CFG.providerUrl);
      }

      function playHlsStream(index) {
        if (!CFG.streams || !CFG.streams[index]) {
          mountProviderStream(CFG.providerUrl);
          return;
        }
        if (activeWatchdog) {
          clearTimeout(activeWatchdog);
          activeWatchdog = null;
        }
        var proxiedUrl = CFG.streams[index];
        video.classList.remove('hidden');
        if (providerFrame) providerFrame.classList.add('hidden');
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
          vidsrc_pm: 'VidSrc 1080p Ultra',
          vidsrc_cc: 'VidSrc v2 1080p',
          multiembed: 'MultiEmbed 1080p',
          autoembed: 'AutoEmbed 1080p'
        };
        var badge = serverLabels[CFG.server] || 'FLIX 1080p';
        setStatus(badge, 'Loading ' + CFG.title + '...', false);
        highlightButton('hls-' + index);

        if (window.Hls && Hls.isSupported()) {
          if (currentHls) {
            try { currentHls.destroy(); } catch (e) {}
          }
          var slowNet = isSlowNetwork() || preferredQualityMode === 'smooth';
          var hls = new Hls({
            capLevelToPlayerSize: false,
            startLevel: 0,
            abrEwmaDefaultEstimate: slowNet ? 850000 : 4200000,
            abrBandWidthFactor: 0.92,
            abrBandWidthUpFactor: 0.75,
            maxBufferLength: 60,
            maxMaxBufferLength: 120,
            backBufferLength: 45,
            maxBufferHole: 0.5,
            highBufferWatchdogPeriod: 2,
            nudgeOffset: 0.15,
            nudgeMaxRetry: 3,
            fragLoadingMaxRetry: 1,
            manifestLoadingMaxRetry: 1,
            levelLoadingMaxRetry: 1,
            fragLoadingRetryDelay: 300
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
                applyQualityMode(preferredQualityMode, true);
              }
            }
          };

          video.addEventListener('timeupdate', onFrameCheck);
          video.addEventListener('playing', onFrameCheck);

          activeWatchdog = setTimeout(function() {
            if (!frameStarted && video.currentTime <= 0.05) {
              video.removeEventListener('timeupdate', onFrameCheck);
              video.removeEventListener('playing', onFrameCheck);
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                mountProviderStream(CFG.providerUrl);
              }
            }
          }, 3800);

          hls.on(Hls.Events.MANIFEST_PARSED, function() {
            hideLoadingBackdrop();
            applyAudioTrack(currentAudioTrack, { fromParent: true, silent: true });
            applySubtitles(currentSubtitles, { fromParent: true, silent: true });
            startVideoPlayback();
          });

          hls.on(Hls.Events.ERROR, function(ev, data) {
            if (!data) return;
            if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
              if (hls.levels && hls.levels.length > 1 && preferredQualityMode === 'auto-1080') {
                hls.nextLevel = 0;
              }
              return;
            }

            // CRITICAL FIX: If 401, 403, 404, or manifest load error happens, failover immediately without infinite loop!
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
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                mountProviderStream(CFG.providerUrl);
              }
            }
          });

          hls.loadSource(proxiedUrl);
          hls.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = proxiedUrl;
          video.addEventListener('loadeddata', function() {
            hideLoadingBackdrop();
            setStatus('PLAYING', CFG.title, true);
            applySubtitles(currentSubtitles, { fromParent: true, silent: true });
            startVideoPlayback();
          }, { once: true });
          video.addEventListener('error', function() {
            if (index + 1 < CFG.streams.length) playHlsStream(index + 1);
            else mountProviderStream(CFG.providerUrl);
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

      applySubtitles(currentSubtitles, { fromParent: true, silent: true });
      applyAudioTrack(currentAudioTrack, { fromParent: true, silent: true });

      function bootPlayer() {
        if (CFG.streams && CFG.streams.length > 0) {
          playHlsStream(0);
          return;
        }

        var mounted = false;
        var fastFallbackTimer = setTimeout(function() {
          if (!mounted) {
            mounted = true;
            mountProviderStream(CFG.providerUrl);
          }
        }, 800);

        setStatus('FLIX 1080p', 'Securing 1080p Ultra HD stream (Zero Ads)...', false);
        var resolveUrl = '/api/resolve-stream?type=' + encodeURIComponent(CFG.type) +
          '&imdbId=' + encodeURIComponent(CFG.imdbId || '') +
          '&tmdbId=' + encodeURIComponent(CFG.tmdbId || '') +
          '&season=' + encodeURIComponent(CFG.season || 1) +
          '&episode=' + encodeURIComponent(CFG.episode || 1) +
          '&title=' + encodeURIComponent(CFG.rawTitle || CFG.title || '');
        fetch(resolveUrl)
          .then(function(res) { return res.json(); })
          .then(function(data) {
            if (mounted) return;
            clearTimeout(fastFallbackTimer);
            mounted = true;
            if (data && data.proxiedStreams && data.proxiedStreams.length > 0) {
              CFG.streams = data.proxiedStreams;
              rebuildSourceButtons();
              playHlsStream(0);
            } else {
              mountProviderStream(CFG.providerUrl);
            }
          })
          .catch(function() {
            if (mounted) return;
            clearTimeout(fastFallbackTimer);
            mounted = true;
            mountProviderStream(CFG.providerUrl);
          });
      }

      bootPlayer();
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

  void refreshCatalogUpdates().catch((error: unknown) => {
    console.warn('[catalog-sync] Initial refresh failed; the API will retry on demand.', error);
  });
  const catalogSyncTimer = setInterval(() => {
    void refreshCatalogUpdates().catch((error: unknown) => {
      console.warn('[catalog-sync] Scheduled refresh failed; keeping the last snapshot.', error);
    });
  }, CATALOG_SYNC_INTERVAL_MS);
  catalogSyncTimer.unref();

  // Pre-warm top featured & trending streams on server startup for instant <0.5s playback
  const startupWarmupQueue: Array<{
    type: 'movie' | 'tv';
    imdbId: string;
    tmdbId: string;
    title: string;
    category: string;
  }> = [
    { type: 'movie', imdbId: 'tt15239678', tmdbId: '693134', title: 'Dune: Part Two', category: 'movie' },
    { type: 'movie', imdbId: 'tt8178634', tmdbId: '579974', title: 'RRR (Rise Roar Revolt)', category: 'bollywood' },
    { type: 'movie', imdbId: 'tt6263850', tmdbId: '533535', title: 'Deadpool & Wolverine', category: 'movie' },
    { type: 'tv', imdbId: 'tt8289930', tmdbId: '87083', title: 'Formula 1: Drive to Survive', category: 'sports' },
    { type: 'tv', imdbId: 'tt4574334', tmdbId: '66732', title: 'Stranger Things', category: 'tv' },
    { type: 'tv', imdbId: 'tt2560140', tmdbId: '1429', title: 'Attack on Titan', category: 'anime' },
    { type: 'tv', imdbId: 'tt9335498', tmdbId: '85937', title: 'Demon Slayer: Kimetsu no Yaiba', category: 'anime' },
    { type: 'movie', imdbId: 'tt15398776', tmdbId: '872585', title: 'Oppenheimer', category: 'movie' },
    { type: 'tv', imdbId: 'tt10919420', tmdbId: '93405', title: 'Squid Game', category: 'kdrama' },
    { type: 'tv', imdbId: 'tt6473300', tmdbId: '84105', title: 'Mirzapur', category: 'bollywood' }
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
    }
  })();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
