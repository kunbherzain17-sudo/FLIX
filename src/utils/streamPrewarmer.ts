import { MediaItem } from '../types/media';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { QualitySourceMap } from './vidqueenEngine';
import { recordResolvedMediaResolution } from './catalogRules';

export interface CachedResolvePayload {
  streams?: string[];
  proxiedStreams?: string[];
  qualitySources?: QualitySourceMap;
  subtitles?: Array<{ label: string; lang: string; url: string }>;
  dubTracks?: Array<Record<string, unknown>>;
  unavailableReason?: string;
  maxHeight?: number;
  has4K?: boolean;
  timestamp: number;
}

const prewarmedKeys = new Set<string>();
const clientResolveCache = new Map<string, { payload: CachedResolvePayload; cachedAt: number }>();
const MAX_CLIENT_CACHE_ENTRIES = 24;
const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;

function isValidRealId(imdbId?: string, tmdbId?: number): { cleanImdb: string; cleanTmdb: string } {
  const cleanImdb =
    imdbId &&
    /^tt\d{6,10}$/.test(imdbId) &&
    imdbId !== `tt${tmdbId}` &&
    !/^tt9\d{7,}$/.test(imdbId)
      ? String(imdbId)
      : '';
  const cleanTmdb =
    tmdbId && Number.isSafeInteger(tmdbId) && tmdbId > 0 && tmdbId < 90000000
      ? String(tmdbId)
      : '';
  return { cleanImdb, cleanTmdb };
}

export function buildStreamCacheKey(
  media: Pick<MediaItem, 'media_type' | 'tmdbId' | 'imdbId' | 'title'>,
  season = 1,
  episode = 1,
  server = 'vidqueen_auto'
): string {
  const type = media.media_type === 'tv' ? 'tv' : 'movie';
  const { cleanImdb, cleanTmdb } = isValidRealId(media.imdbId, media.tmdbId);
  const idPart = cleanTmdb || cleanImdb || media.title.toLowerCase().trim();
  return `${type}:${idPart}:${season}:${episode}:${server}`;
}

export function getCachedResolvedStream(cacheKey: string): CachedResolvePayload | null {
  const entry = clientResolveCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CLIENT_CACHE_TTL_MS) {
    clientResolveCache.delete(cacheKey);
    return null;
  }
  return entry.payload;
}

/**
 * Looks up any fresh cached resolve payload for the same movie/episode across
 * all candidate server keys (since the backend returns the full ranked mirror pool
 * for every server query). Eliminates cold cache misses when DetailModal warmed
 * `vidqueen_auto` but the player's health ranker picked another server first.
 */
export function findAnyCachedResolvedStreamForEpisode(
  media: Pick<MediaItem, 'media_type' | 'tmdbId' | 'imdbId' | 'title'>,
  season = 1,
  episode = 1,
  preferredServers: readonly string[] = []
): { serverId: string; payload: CachedResolvePayload } | null {
  for (const srv of preferredServers) {
    const hit = getCachedResolvedStream(buildStreamCacheKey(media, season, episode, srv));
    if (hit) return { serverId: srv, payload: hit };
  }
  const type = media.media_type === 'tv' ? 'tv' : 'movie';
  const { cleanImdb, cleanTmdb } = isValidRealId(media.imdbId, media.tmdbId);
  const idPart = cleanTmdb || cleanImdb || media.title.toLowerCase().trim();
  const prefix = `${type}:${idPart}:${season}:${episode}:`;
  for (const [key, entry] of clientResolveCache.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (Date.now() - entry.cachedAt > CLIENT_CACHE_TTL_MS) {
      clientResolveCache.delete(key);
      continue;
    }
    const serverId = key.slice(prefix.length) || 'vidqueen_auto';
    return { serverId, payload: entry.payload };
  }
  return null;
}

export function setCachedResolvedStream(cacheKey: string, payload: CachedResolvePayload): void {
  if (!payload || !Array.isArray(payload.proxiedStreams) || payload.proxiedStreams.length === 0) {
    return;
  }
  if (clientResolveCache.has(cacheKey)) {
    clientResolveCache.delete(cacheKey);
  }
  while (clientResolveCache.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldest = clientResolveCache.keys().next().value;
    if (!oldest) break;
    clientResolveCache.delete(oldest);
  }
  clientResolveCache.set(cacheKey, { payload, cachedAt: Date.now() });
}

const inflightClientResolves = new Map<string, Promise<CachedResolvePayload | null>>();
const primedBrowserUrls = new Set<string>();

export function buildEpisodeCoalesceKey(
  media: Pick<MediaItem, 'media_type' | 'tmdbId' | 'imdbId' | 'title'>,
  season = 1,
  episode = 1
): string {
  const type = media.media_type === 'tv' ? 'tv' : 'movie';
  const { cleanImdb, cleanTmdb } = isValidRealId(media.imdbId, media.tmdbId);
  const idPart = cleanTmdb || cleanImdb || media.title.toLowerCase().trim();
  return `${type}:${idPart}:${season}:${episode}`;
}

/**
 * Coalesces concurrent /api/resolve-stream calls for the same movie/episode on the
 * client so clicking Play while DetailModal is still resolving joins the exact same
 * in-flight promise instead of aborting and starting a slower duplicate request.
 */
export function resolveStreamCoalesced(
  episodeKey: string,
  starter: () => Promise<CachedResolvePayload | null>
): Promise<CachedResolvePayload | null> {
  const existing = inflightClientResolves.get(episodeKey);
  if (existing) return existing;

  const task = Promise.resolve()
    .then(() => starter())
    .finally(() => {
      if (inflightClientResolves.get(episodeKey) === task) {
        inflightClientResolves.delete(episodeKey);
      }
    });
  inflightClientResolves.set(episodeKey, task);
  return task;
}

export function getInflightClientResolve(episodeKey: string): Promise<CachedResolvePayload | null> | null {
  return inflightClientResolves.get(episodeKey) ?? null;
}

/**
 * Silently primes the browser HTTP cache with the first HLS master/variant playlist
 * and segment #0 so clicking Play or Next Episode decodes from local cache in ~2–15ms.
 */
export function primeBrowserMediaCache(proxiedStreamUrl: string | null | undefined): void {
  if (!proxiedStreamUrl || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  if (!proxiedStreamUrl.includes('/api/hls-master') && !proxiedStreamUrl.includes('/api/hls-proxy')) return;
  const resolvedUrl = endpointRegistry.resolveMediaAssetUrl(proxiedStreamUrl);
  if (primedBrowserUrls.has(resolvedUrl)) return;
  if (primedBrowserUrls.size > 40) primedBrowserUrls.clear();
  primedBrowserUrls.add(resolvedUrl);

  const primePlaylist = async (playlistUrl: string, depth: number): Promise<void> => {
    if (depth > 2) return;
    const res = await fetch(playlistUrl, {
      method: 'GET',
      priority: 'low'
    } as RequestInit);
    if (!res.ok) return;
    const text = await res.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (lines.length === 0) return;

    const firstAbsolute = endpointRegistry.resolveMediaAssetUrl(lines[0]);
    if (text.includes('#EXT-X-STREAM-INF')) {
      await primePlaylist(firstAbsolute, depth + 1);
      return;
    }
    // Warm segment #0 directly into browser HTTP cache (Cache-Control: immutable)
    if (!primedBrowserUrls.has(firstAbsolute)) {
      primedBrowserUrls.add(firstAbsolute);
      void fetch(firstAbsolute, { method: 'GET', priority: 'low' } as RequestInit)
        .then((r) => r.arrayBuffer().catch(() => null))
        .catch(() => {});
    }
  };

  void primePlaylist(resolvedUrl, 0).catch(() => {});
}

export function prewarmStardustyAssets(): void {
  if (typeof window === 'undefined') return;
  try {
    const criticalImages = [
      '/assets/stardusty_mark_clean.png',
      '/pwa-192x192.png'
    ];
    criticalImages.forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  } catch {
    // ignore
  }
}

export function prewarmMediaStream(
  media: MediaItem | null | undefined,
  season = 1,
  episode = 1,
  server = 'vidqueen_auto'
): void {
  if (!media || media.isLive || media.category === 'livetv') return;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;

  const dedupeKey = buildStreamCacheKey(media, season, episode, server);
  if (prewarmedKeys.has(dedupeKey)) return;
  if (prewarmedKeys.size > 80) prewarmedKeys.clear();
  prewarmedKeys.add(dedupeKey);

  const { cleanImdb, cleanTmdb } = isValidRealId(media.imdbId, media.tmdbId);
  const params = new URLSearchParams({
    type: media.media_type === 'tv' ? 'tv' : 'movie',
    imdbId: cleanImdb,
    tmdbId: cleanTmdb,
    season: String(Math.max(1, season)),
    episode: String(Math.max(1, episode)),
    title: media.title,
    category: media.category || '',
    server
  });

  const url = endpointRegistry.resolveApiUrl(`${API_PATHS.prewarmStream}?${params.toString()}`);
  try {
    void fetch(url, {
      method: 'GET',
      priority: 'low',
      keepalive: false
    } as RequestInit)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { maxHeight?: number } | null) => {
        if (data && typeof data.maxHeight === 'number' && data.maxHeight > 0) {
          recordResolvedMediaResolution(media, data.maxHeight);
        }
      })
      .catch(() => {});
  } catch {
    // Best-effort silent background prewarm
  }
}

const backupPrefetchInFlight = new Set<string>();

/**
 * Silently resolves a backup server directly into clientResolveCache so when a
 * primary mirror fails or stalls, failover swaps in ~0ms without waiting on
 * another /api/resolve-stream round-trip.
 */
export function prefetchBackupStreamToClientCache(
  media: MediaItem | null | undefined,
  season: number,
  episode: number,
  backupServer: string,
  signal?: AbortSignal
): void {
  if (!media || media.isLive || media.isOffline || media.category === 'livetv') return;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;

  const cacheKey = buildStreamCacheKey(media, season, episode, backupServer);
  if (getCachedResolvedStream(cacheKey) || backupPrefetchInFlight.has(cacheKey)) return;
  if (backupPrefetchInFlight.size > 40) backupPrefetchInFlight.clear();
  backupPrefetchInFlight.add(cacheKey);

  const { cleanImdb, cleanTmdb } = isValidRealId(media.imdbId, media.tmdbId);
  const params = new URLSearchParams({
    type: media.media_type === 'tv' ? 'tv' : 'movie',
    imdbId: cleanImdb,
    tmdbId: cleanTmdb,
    season: String(Math.max(1, season)),
    episode: String(Math.max(1, episode)),
    title: media.title,
    category: media.category || '',
    server: backupServer
  });

  const url = endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${params.toString()}`);
  void fetch(url, {
    method: 'GET',
    priority: 'low',
    signal
  } as RequestInit)
    .then((res) => (res.ok ? res.json() : null))
    .then((payload: CachedResolvePayload | null) => {
      if (payload && Array.isArray(payload.proxiedStreams) && payload.proxiedStreams.length > 0) {
        setCachedResolvedStream(cacheKey, payload);
        primeBrowserMediaCache(payload.proxiedStreams[0]);
      }
    })
    .catch(() => {
      // silent best-effort backup prefetch
    })
    .finally(() => {
      backupPrefetchInFlight.delete(cacheKey);
    });
}

