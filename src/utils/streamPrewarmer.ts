import { MediaItem } from '../types/media';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { QualitySourceMap } from './vidqueenEngine';

export interface CachedResolvePayload {
  streams?: string[];
  proxiedStreams?: string[];
  qualitySources?: QualitySourceMap;
  subtitles?: Array<{ label: string; lang: string; url: string }>;
  dubTracks?: Array<Record<string, unknown>>;
  unavailableReason?: string;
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
    } as RequestInit).catch(() => {});
  } catch {
    // Best-effort silent background prewarm
  }
}
