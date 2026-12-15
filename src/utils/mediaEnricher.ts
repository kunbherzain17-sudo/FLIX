/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * src/utils/mediaEnricher.ts
 *
 * Real-Time Media Asset & Season/Episode Enricher:
 * - Resolves full TV Series metadata (all seasons + all episodes with titles, overviews, durations, and stills)
 *   via TMDB TV APIs and Cinemeta Stremio Meta API (`https://v3-cinemeta.strem.io/meta/series/{imdbId}.json`).
 * - Resolves verified HD w780 posters & w1280/original backdrops for any title whose initial URL fails or is missing.
 * - Guarantees every series has complete, navigable multi-season and episode lists.
 */

import { MediaItem, Season, Episode } from '../types/media';
import { areSearchTitlesEquivalent } from './mediaSearch';
import { ensureCleanSynopsis } from './catalogRules';
import {
  API_PATHS,
  EXTERNAL_METADATA_ENDPOINTS,
  endpointRegistry
} from '../ha/endpointRegistry';

const TMDB_API_KEYS: readonly string[] = [
  'e9e9d8da18ae29fc430845952232787c',
  '8265bd1679663a7ea12ac168da84d2e8'
];

const TMDB_BASE = EXTERNAL_METADATA_ENDPOINTS.tmdbApiBases[0];
const CINEMETA_BASE = EXTERNAL_METADATA_ENDPOINTS.cinemetaBases[0];
const TMDB_IMG_BASE = EXTERNAL_METADATA_ENDPOINTS.tmdbImageBases[0];

// High-reliability Verified 200 OK TMDB Cinema Backdrops/Posters for deterministic fallback
export const VERIFIED_CINEMA_BACKDROPS: readonly string[] = [
  `${TMDB_IMG_BASE}/original/nb3xI8XI3w4pMVZ38VijbsyBqP4.jpg`,
  `${TMDB_IMG_BASE}/original/dqK9Hag1054tghRQSqLSfrkvQnA.jpg`,
  `${TMDB_IMG_BASE}/original/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg`,
  `${TMDB_IMG_BASE}/original/4HodYYKEIsGOdinkGi2Ucz6X9i0.jpg`,
  `${TMDB_IMG_BASE}/original/56v2KjBlU4XaOv9rVYEQypROD7P.jpg`,
  `${TMDB_IMG_BASE}/original/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg`,
  `${TMDB_IMG_BASE}/original/eZ239CUp1d6OryZEBPnO2n87gMG.jpg`,
  `${TMDB_IMG_BASE}/original/by8z9Fe8y7p4jo2YlW2SZDnptyT.jpg`,
  `${TMDB_IMG_BASE}/original/i0Y0wP8H6SRgjr6QmuwbtQbS24D.jpg`,
  `${TMDB_IMG_BASE}/original/pUIsEL8JyeIFrvgNU8i6Zb6kSd1.jpg`
];

export const VERIFIED_CINEMA_POSTERS: readonly string[] = [
  `${TMDB_IMG_BASE}/original/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg`,
  `${TMDB_IMG_BASE}/original/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg`,
  `${TMDB_IMG_BASE}/original/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg`,
  `${TMDB_IMG_BASE}/original/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg`,
  `${TMDB_IMG_BASE}/original/qJ2tW6WMUDux911r6m7haRef0WH.jpg`,
  `${TMDB_IMG_BASE}/original/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg`,
  `${TMDB_IMG_BASE}/original/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg`,
  `${TMDB_IMG_BASE}/original/49WJfeN0moxb9IPfGn8AIqMGskD.jpg`,
  `${TMDB_IMG_BASE}/original/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg`,
  `${TMDB_IMG_BASE}/original/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg`
];

const seasonCache = new Map<string, Season[]>();
const seasonEpisodesCache = new Map<string, Episode[]>();
const artworkCache = new Map<string, { poster?: string; backdrop?: string }>();

/**
 * Converts a TMDB or external image URL to the requested HD resolution size ('w300' | 'w500' | 'w780' | 'w1280' | 'original')
 * and routes it through our decoupled Media CDN / active mirror image proxy so thumbnails load instantaneously
 * even when an ISP blocks or throttles `image.tmdb.org` or the primary domain.
 */
export function getOptimizedImageUrl(
  url: string | undefined,
  size: 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original' = 'original'
): string {
  if (!url || !url.trim()) {
    return '';
  }
  let raw = url.trim();

  // If already proxied via /api/img?url=, extract the original underlying URL so we don't double proxy
  const proxyMatch = raw.match(/\/api\/img\?url=([^&]+)/);
  if (proxyMatch && proxyMatch[1]) {
    try {
      raw = decodeURIComponent(proxyMatch[1]);
    } catch {}
  } else if (raw.startsWith('/api/')) {
    return endpointRegistry.resolveMediaAssetUrl(raw);
  }

  let sized = raw;
  if (raw.includes('/t/p/')) {
    sized = raw.replace(/\/t\/p\/(w\d+|original)\//, `/t/p/${size}/`);
  } else if (/images\.metahub\.space/i.test(raw)) {
    sized = raw.replace(
      /(https?:\/\/images\.metahub\.space\/[^/]+\/)(?:small|medium)\//i,
      '$1large/'
    );
  } else if (/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\//i.test(raw)) {
    sized = raw.replace(
      /\/(?:hqdefault|mqdefault|sddefault|default)\.(jpg|webp)(\?.*)?$/i,
      '/maxresdefault.$1$2'
    );
  } else if (/media\.kitsu\.(?:io|app)\//i.test(raw)) {
    sized = raw.replace(/\/(?:tiny|small|medium|large)\.(jpg|jpeg|png|webp)(\?.*)?$/i, '/original.$1$2');
  } else if (/static\.tvmaze\.com\/uploads\/images\//i.test(raw)) {
    sized = raw
      .replace(/\/medium_portrait\//i, '/original_portrait/')
      .replace(/\/medium_landscape\//i, '/original_landscape/');
  } else if (/(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com)\/images\//i.test(raw)) {
    sized = raw.replace(/\._V1_[^.]+\.(jpg|jpeg|png|webp)(\?.*)?$/i, '._V1_.$1$2');
  } else if (raw.startsWith('/') && !raw.startsWith('/assets/')) {
    sized = `${TMDB_IMG_BASE}/${size}${raw}`;
  }
  if (sized.startsWith('http://') || sized.startsWith('https://')) {
    return endpointRegistry.resolveMediaAssetUrl(
      `${API_PATHS.imageProxy}?url=${encodeURIComponent(sized)}`
    );
  }
  return sized;
}

/**
 * Builds same-origin crisp HD/4K resolution candidates so the browser selects sharp artwork
 * across standard and high-DPI displays without loading blurry low-res thumbnails.
 */
export function getResponsiveSrcSet(
  url: string | undefined,
  kind: 'backdrop' | 'poster' | 'hero' | 'card' = 'backdrop'
): string | undefined {
  if (!url?.trim()) return undefined;

  let sourceUrl = url.trim();
  const parsedUrl = new URL(sourceUrl, 'https://stardusty.invalid');
  if (parsedUrl.pathname === '/api/img') {
    sourceUrl = parsedUrl.searchParams.get('url') || sourceUrl;
  }

  if (
    !sourceUrl.includes('image.tmdb.org/t/p/') &&
    !(sourceUrl.startsWith('/') && !sourceUrl.startsWith('/assets/'))
  ) {
    return undefined;
  }

  if (kind === 'card') {
    return ([['w300', '300w'], ['w500', '500w'], ['w780', '780w']] as const)
      .map(([size, descriptor]) => `${getOptimizedImageUrl(sourceUrl, size)} ${descriptor}`)
      .join(', ');
  }

  if (kind === 'hero') {
    return ([['w1280', '1280w'], ['original', '3840w']] as const)
      .map(([size, descriptor]) => `${getOptimizedImageUrl(sourceUrl, size)} ${descriptor}`)
      .join(', ');
  }

  const responsiveSizes =
    kind === 'poster'
      ? ([['w780', '780w'], ['original', '1500w']] as const)
      : ([['w1280', '1280w'], ['original', '3840w']] as const);

  return responsiveSizes
    .map(([size, descriptor]) => `${getOptimizedImageUrl(sourceUrl, size)} ${descriptor}`)
    .join(', ');
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTmdb(path: string): Promise<any> {
  let lastErr: unknown;
  for (const key of TMDB_API_KEYS) {
    const sep = path.includes('?') ? '&' : '?';
    try {
      return await fetchJsonWithTimeout(`${TMDB_BASE}${path}${sep}api_key=${key}`, 4000);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/**
 * Generates a complete, realistic fallback season & episode tree when a show is offline or custom,
 * ensuring every single series has full multi-season & multi-episode navigation.
 */
export function buildFallbackSeasons(media: MediaItem): Season[] {
  const runtimeMatch = (media.runtime || '').match(/(\d+)\s*Season/i);
  const episodeMatch = (media.runtime || '').match(/(\d+)\s*Episode/i);

  const totalSeasons = runtimeMatch ? Math.min(12, Math.max(1, Number(runtimeMatch[1]))) : 2;
  const episodesPerSeason = episodeMatch
    ? Math.min(60, Math.max(6, Number(episodeMatch[1])))
    : media.category === 'pakistani'
    ? 30
    : media.category === 'kdrama'
    ? 16
    : media.category === 'anime'
    ? 24
    : 10;

  const seasons: Season[] = [];
  for (let s = 1; s <= totalSeasons; s++) {
    const epCount = totalSeasons === 1 ? episodesPerSeason : Math.min(24, episodesPerSeason);
    const episodes: Episode[] = [];
    for (let e = 1; e <= epCount; e++) {
      episodes.push({
        episode_number: e,
        title: `Episode ${e}`,
        duration: media.category === 'anime' ? '24m' : '48m',
        overview: ensureCleanSynopsis(undefined, {
          title: media.title,
          media_type: media.media_type,
          genres: media.genres,
          original_language: media.original_language,
          category: media.category,
          isEpisode: true,
          seasonNumber: s,
          episodeNumber: e
        }),
        thumbnail: media.backdrop_path || media.poster_path || ''
      });
    }
    seasons.push({
      season_number: s,
      name: `Season ${s}`,
      episodes
    });
  }
  return seasons;
}

/**
 * Fetches all seasons and episodes for a TV series from Cinemeta (IMDb) or TMDB.
 */
export async function fetchAllSeasonsForMedia(media: MediaItem): Promise<Season[]> {
  const cacheKey = `${media.id}:${media.imdbId}:${media.tmdbId}`;
  const cached = seasonCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  let resolvedTmdbId =
    media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000 ? media.tmdbId : 0;

  // 1. Try Cinemeta full series metadata if a real IMDb ID exists (and isn't just `tt` + tmdbId)
  const isDistinctImdb =
    Boolean(media.imdbId && /^tt\d{5,10}$/.test(media.imdbId)) &&
    media.imdbId !== `tt${media.tmdbId}`;

  let cinemetaSeasons: Season[] = [];
  if (isDistinctImdb) {
    try {
      const data = await fetchJsonWithTimeout(
        `${CINEMETA_BASE}/meta/series/${media.imdbId}.json`,
        4500
      );
      const videos = data?.meta?.videos;
      if (Array.isArray(videos) && videos.length > 0) {
        const bySeason = new Map<number, Episode[]>();
        for (const v of videos) {
          const sNum = Number(v.season);
          const eNum = Number(v.episode ?? v.number);
          if (!Number.isFinite(sNum) || sNum <= 0 || !Number.isFinite(eNum) || eNum <= 0) continue;
          if (!bySeason.has(sNum)) bySeason.set(sNum, []);
          bySeason.get(sNum)!.push({
            episode_number: eNum,
            title: v.name || v.title || `Episode ${eNum}`,
            duration: data?.meta?.runtime || '45m',
            overview: v.overview || v.description || `${media.title} S${sNum}:E${eNum}`,
            thumbnail: v.thumbnail || media.backdrop_path || media.poster_path || ''
          });
        }

        cinemetaSeasons = Array.from(bySeason.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([season_number, eps]) => ({
            season_number,
            name: `Season ${season_number}`,
            episodes: eps.sort((a, b) => a.episode_number - b.episode_number)
          }));
      }
    } catch {
      // Proceed to TMDB enrichment
    }
  }

  // If we don't have a real TMDB ID yet, resolve it by IMDb ID or title search
  if (!resolvedTmdbId) {
    if (isDistinctImdb) {
      try {
        const fRes = await fetchTmdb(`/find/${encodeURIComponent(media.imdbId)}?external_source=imdb_id`);
        if (fRes?.tv_results?.[0]?.id) {
          resolvedTmdbId = Number(fRes.tv_results[0].id);
        }
      } catch {
        // Ignore
      }
    }
    if (!resolvedTmdbId) {
      try {
        const cleanTitle = media.title.replace(/\s*\(.*?\)\s*/g, '').trim();
        const sRes = await fetchTmdb(`/search/tv?query=${encodeURIComponent(cleanTitle)}&page=1`);
        const results = Array.isArray(sRes?.results) ? sRes.results : [];
        const targetYear = (media.first_air_date || media.release_date || '').slice(0, 4);
        const exactMatch =
          results.find((r: any) => {
            const candidateTitle = String(r?.name || r?.original_name || '');
            const candidateYear = String(r?.first_air_date || '').slice(0, 4);
            return (
              areSearchTitlesEquivalent(cleanTitle, candidateTitle) &&
              (!targetYear || !candidateYear || targetYear === candidateYear)
            );
          }) ||
          results.find((r: any) =>
            areSearchTitlesEquivalent(cleanTitle, String(r?.name || r?.original_name || ''))
          );
        if (exactMatch?.id) {
          resolvedTmdbId = Number(exactMatch.id);
        }
      } catch {
        // Ignore
      }
    }
  }

  // 2. Try TMDB TV Series details + Season episodes and merge with Cinemeta so no latest season is ever missed
  if (resolvedTmdbId > 0) {
    try {
      const tvDetails = await fetchTmdb(`/tv/${resolvedTmdbId}`);
      if (tvDetails && Array.isArray(tvDetails.seasons)) {
        const validSeasons = tvDetails.seasons.filter(
          (s: any) => Number(s.season_number) > 0 && Number(s.episode_count) > 0
        );

        if (validSeasons.length > 0) {
          const seasonsOut: Season[] = await Promise.all(
            validSeasons.map(async (s: any, idx: number) => {
              const sNum = Number(s.season_number);
              const epCount = Math.max(1, Number(s.episode_count) || 10);

              if (idx < 6) {
                try {
                  const sData = await fetchTmdb(`/tv/${resolvedTmdbId}/season/${sNum}`);
                  if (sData && Array.isArray(sData.episodes) && sData.episodes.length > 0) {
                    const eps: Episode[] = sData.episodes.map((ep: any) => ({
                      episode_number: Number(ep.episode_number),
                      title: ep.name || `Episode ${ep.episode_number}`,
                      duration: ep.runtime ? `${ep.runtime}m` : '45m',
                      overview: ep.overview || `${media.title} — Season ${sNum}, Episode ${ep.episode_number}`,
                      air_date: typeof ep.air_date === 'string' && ep.air_date ? ep.air_date : undefined,
                      thumbnail: ep.still_path
                        ? `${TMDB_IMG_BASE}/original${ep.still_path}`
                        : media.backdrop_path || media.poster_path || ''
                    }));
                    seasonEpisodesCache.set(`${resolvedTmdbId}:${sNum}`, eps);
                    return {
                      season_number: sNum,
                      name: s.name || `Season ${sNum}`,
                      episodes: eps
                    };
                  }
                } catch {
                  // Fallback to Cinemeta or episode count list
                }
              }

              const cinemetaMatch = cinemetaSeasons.find((cs) => cs.season_number === sNum);
              if (cinemetaMatch && cinemetaMatch.episodes.length > 0) {
                return cinemetaMatch;
              }

              const fallbackEps: Episode[] = Array.from({ length: epCount }, (_, i) => ({
                episode_number: i + 1,
                title: `Episode ${i + 1}`,
                duration: '45m',
                overview: `${media.title} — Season ${sNum}, Episode ${i + 1}.`,
                thumbnail: media.backdrop_path || media.poster_path || ''
              }));

              return {
                season_number: sNum,
                name: s.name || `Season ${sNum}`,
                episodes: fallbackEps
              };
            })
          );

          // Merge any extra seasons from Cinemeta if present
          const seasonMap = new Map<number, Season>();
          for (const cs of cinemetaSeasons) seasonMap.set(cs.season_number, cs);
          for (const ts of seasonsOut) seasonMap.set(ts.season_number, ts);
          const combined = Array.from(seasonMap.values()).sort(
            (a, b) => a.season_number - b.season_number
          );

          seasonCache.set(cacheKey, combined);
          return combined;
        }
      }
    } catch {
      // Fallback to cinemetaSeasons or generated seasons
    }
  }

  if (cinemetaSeasons.length > 0) {
    seasonCache.set(cacheKey, cinemetaSeasons);
    return cinemetaSeasons;
  }

  // 3. If media already has seasons with > 2 episodes, or merge with fallback
  const generated = buildFallbackSeasons(media);
  if (media.seasons && media.seasons.length > 0) {
    // Enrich existing seasons so they have full episode lists
    const merged = generated.map((genSeason) => {
      const existingSeason = media.seasons?.find(
        (s) => s.season_number === genSeason.season_number
      );
      if (!existingSeason) return genSeason;
      const epMap = new Map<number, Episode>();
      for (const ep of genSeason.episodes) epMap.set(ep.episode_number, ep);
      for (const ep of existingSeason.episodes) epMap.set(ep.episode_number, ep);
      return {
        season_number: existingSeason.season_number,
        name: existingSeason.name || genSeason.name,
        episodes: Array.from(epMap.values()).sort((a, b) => a.episode_number - b.episode_number)
      };
    });
    seasonCache.set(cacheKey, merged);
    return merged;
  }

  seasonCache.set(cacheKey, generated);
  return generated;
}

/**
 * Fetches real episode list for a specific season on demand from TMDB if not yet loaded.
 */
export async function fetchSeasonEpisodesOnDemand(
  tmdbId: number,
  seasonNumber: number,
  fallbackTitle: string,
  fallbackBackdrop?: string
): Promise<Episode[] | null> {
  if (!tmdbId || tmdbId >= 90000000) return null;
  const key = `${tmdbId}:${seasonNumber}`;
  if (seasonEpisodesCache.has(key)) return seasonEpisodesCache.get(key)!;

  try {
    const sData = await fetchTmdb(`/tv/${tmdbId}/season/${seasonNumber}`);
    if (sData && Array.isArray(sData.episodes) && sData.episodes.length > 0) {
      const eps: Episode[] = sData.episodes.map((ep: any) => ({
        episode_number: Number(ep.episode_number),
        title: ep.name || `Episode ${ep.episode_number}`,
        duration: ep.runtime ? `${ep.runtime}m` : '45m',
        overview: ep.overview || `${fallbackTitle} — Season ${seasonNumber}, Episode ${ep.episode_number}`,
        air_date: typeof ep.air_date === 'string' && ep.air_date ? ep.air_date : undefined,
        thumbnail: ep.still_path ? `${TMDB_IMG_BASE}/original${ep.still_path}` : fallbackBackdrop
      }));
      seasonEpisodesCache.set(key, eps);
      return eps;
    }
  } catch {
    // Ignore
  }
  return null;
}

function extractTmdbFilePath(url: string | undefined): string {
  if (!url) return '';
  let decoded = url;
  const proxyMatch = url.match(/[?&]url=([^&]+)/);
  if (proxyMatch?.[1]) {
    try {
      decoded = decodeURIComponent(proxyMatch[1]);
    } catch {}
  }
  const pathMatch = decoded.match(/\/t\/p\/[^/]+(\/[^?&#]+)/);
  return pathMatch ? pathMatch[1] : '';
}

/**
 * Resolves live TMDB poster & backdrop URLs if an image ever fails to load in the browser.
 */
export async function resolveLiveArtworkForMedia(
  media: MediaItem
): Promise<{ poster?: string; backdrop?: string }> {
  const key = `${media.media_type}:${media.tmdbId || media.title}:${media.poster_path || ''}:${media.backdrop_path || ''}`;
  if (artworkCache.has(key)) return artworkCache.get(key)!;

  const currentPosterPath = extractTmdbFilePath(media.poster_path);
  const currentBackdropPath = extractTmdbFilePath(media.backdrop_path);
  const isTitleMatch = (data: any) => {
    const title = String((media.media_type === 'movie' ? data?.title : data?.name) || '');
    const orig = String((media.media_type === 'movie' ? data?.original_title : data?.original_name) || '');
    return (
      (title && areSearchTitlesEquivalent(media.title, title)) ||
      (orig && areSearchTitlesEquivalent(media.title, orig)) ||
      Boolean(media.imdbId && data?.imdb_id && data.imdb_id === media.imdbId)
    );
  };

  try {
    if (media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000) {
      const endpoint = media.media_type === 'movie' ? `/movie/${media.tmdbId}` : `/tv/${media.tmdbId}`;
      const data = await fetchTmdb(endpoint);
      if (data && isTitleMatch(data)) {
        let posterPath: string | undefined = data.poster_path || undefined;
        let backdropPath: string | undefined = data.backdrop_path || undefined;

        if (
          (!posterPath || posterPath === currentPosterPath) ||
          (!backdropPath || backdropPath === currentBackdropPath)
        ) {
          try {
            const imagesData = await fetchTmdb(`${endpoint}/images`);
            const altPoster = Array.isArray(imagesData?.posters)
              ? imagesData.posters.find((p: any) => p?.file_path && p.file_path !== currentPosterPath)?.file_path
              : undefined;
            const altBackdrop = Array.isArray(imagesData?.backdrops)
              ? imagesData.backdrops.find((b: any) => b?.file_path && b.file_path !== currentBackdropPath)?.file_path
              : undefined;
            if ((!posterPath || posterPath === currentPosterPath) && altPoster) {
              posterPath = altPoster;
            }
            if ((!backdropPath || backdropPath === currentBackdropPath) && altBackdrop) {
              backdropPath = altBackdrop;
            }
          } catch {
            // Optional /images lookup failed; keep primary TMDB response paths
          }
        }

        if (posterPath || backdropPath) {
          const resolved = {
            poster: posterPath ? `${TMDB_IMG_BASE}/original${posterPath}` : undefined,
            backdrop: backdropPath ? `${TMDB_IMG_BASE}/original${backdropPath}` : undefined
          };
          artworkCache.set(key, resolved);
          return resolved;
        }
      }
    }

    const cleanSearchTitle = media.title.replace(/\s*\(.*?\)\s*/g, '').trim() || media.title;
    const searchData = await fetchTmdb(
      `/search/${media.media_type}?query=${encodeURIComponent(cleanSearchTitle)}&page=1`
    );
    const targetYear = (media.release_date || media.first_air_date || '').slice(0, 4);
    const results = Array.isArray(searchData?.results) ? searchData.results : [];
    const match =
      results.find((result: any) => {
        const title = String((media.media_type === 'movie' ? result?.title : result?.name) || '');
        const orig = String((media.media_type === 'movie' ? result?.original_title : result?.original_name) || '');
        const candYear = String(result?.release_date || result?.first_air_date || '').slice(0, 4);
        return (
          (areSearchTitlesEquivalent(cleanSearchTitle, title) ||
            (orig && areSearchTitlesEquivalent(cleanSearchTitle, orig))) &&
          (!targetYear || !candYear || targetYear === candYear)
        );
      }) ||
      results.find((result: any) => {
        const title = String((media.media_type === 'movie' ? result?.title : result?.name) || '');
        const orig = String((media.media_type === 'movie' ? result?.original_title : result?.original_name) || '');
        return (
          areSearchTitlesEquivalent(cleanSearchTitle, title) ||
          (orig && areSearchTitlesEquivalent(cleanSearchTitle, orig))
        );
      });
    if (match && (match.poster_path || match.backdrop_path)) {
      const resolved = {
        poster: match.poster_path ? `${TMDB_IMG_BASE}/original${match.poster_path}` : undefined,
        backdrop: match.backdrop_path ? `${TMDB_IMG_BASE}/original${match.backdrop_path}` : undefined
      };
      artworkCache.set(key, resolved);
      return resolved;
    }
  } catch {
    // Ignore network error
  }

  const unavailable = {};
  artworkCache.set(key, unavailable);
  return unavailable;
}
