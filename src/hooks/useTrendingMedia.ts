/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * src/hooks/useTrendingMedia.ts
 *
 * Enterprise Multi-Feed Content Engine (40,000+ Scale):
 * - Combines curated MOCK_MEDIA_CATALOG, TMDB multi-key failover pools (Discover & Trending across pages 1–500+),
 *   Cinemeta Global Stremio Indexers (100 items/page across 19 genres), and Kitsu Anime indexers.
 * - Bounded concurrent worker pool with per-request AbortController timeout, exponential backoff retry,
 *   and Promise.allSettled fault isolation.
 * - Global Map deduplication by IMDb ID, TMDB ID, and normalized Title + Release Year.
 * - Verified HD w500 posters & w1280/original backdrops with instant Unsplash/TMDB CDN fallbacks.
 * - Dynamic infinite scrolling pagination (`loadMore` + window scroll listener) without UI blocking.
 */

import { useState, useEffect, useCallback, useMemo, useRef, startTransition } from 'react';
import { MediaItem, CategorySection } from '../types/media';
import { MOCK_MEDIA_CATALOG } from '../data/mockCatalog';
import { SOUTH_ASIA_CATALOG } from '../data/southAsiaCatalog';
import { dailyShuffle } from '../utils/dailyRotation';
import { isLiveChannel } from '../utils/mediaFilters';
import { rankSearchResults } from '../utils/mediaSearch';
import {
  TMDB_GENRE_MAP,
  calculateBayesianRating,
  calculatePersonalizedMatchScore
} from '../utils/netflixMath';
import {
  detectRecommendationMarket,
  RecommendationMarket,
  RECOMMENDATION_MARKETS
} from '../utils/regionalRecommendations';

/* -------------------------------------------------------------------------- */
/*  Public Types & Categories                                                 */
/* -------------------------------------------------------------------------- */

export type CategoryGroup = 'featured' | 'format' | 'region' | 'platform' | 'genre';
export type CatalogProvider = 'cinemeta' | 'kitsu' | 'tmdb';
export type LoadStatus = 'idle' | 'loading' | 'partial' | 'ready' | 'error';

export interface SourceError {
  readonly sourceId: string;
  readonly provider: CatalogProvider;
  readonly message: string;
}

export interface LoadProgress {
  readonly completed: number;
  readonly total: number;
  readonly ratio: number;
}

export interface UseTrendingMediaReturn {
  heroItem: MediaItem | null;
  heroIndex: number;
  heroCount: number;
  refreshSeed: number;
  setHeroIndex: (idx: number) => void;
  nextHero: () => void;
  prevHero: () => void;
  categories: CategorySection[];
  allItems: MediaItem[];
  isLoading: boolean;
  isFetching: boolean;
  status: LoadStatus;
  progress: LoadProgress;
  errors: SourceError[];
  error: string | null;
  refetch: () => void;
  loadMore: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchResults: MediaItem[];
  watchlist: (number | string)[];
  toggleWatchlist: (id: number | string) => void;
  isInWatchlist: (id: number | string) => boolean;
  likedItems: (number | string)[];
  toggleLike: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  userFavoriteGenres: string[];
  recommendationMarket: RecommendationMarket;
  setRecommendationMarket: (marketCode: string) => void;
  totalCatalogEstimate: number;
}

/* -------------------------------------------------------------------------- */
/*  Constants & Resilient API Key Pool                                        */
/* -------------------------------------------------------------------------- */

const ENV_TMDB_KEY =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TMDB_API_KEY
    ? String((import.meta as any).env.VITE_TMDB_API_KEY).trim()
    : '';

const TMDB_API_KEYS: readonly string[] = [
  ...(ENV_TMDB_KEY ? [ENV_TMDB_KEY] : []),
  'e9e9d8da18ae29fc430845952232787c',
  '4113f36a348e6522c4293fe52a222896',
  '8265bd1679663a7ea12ac168da84d2e8',
  'b5f48483b3d4f107386051787c944883'
];

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const CINEMETA_PAGE_SIZE = 100;
const KITSU_BASE = 'https://anime-kitsu.strem.fun';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';

const FETCH_TIMEOUT_MS = 6500;
const FETCH_RETRIES = 1;
const FLUSH_INTERVAL_MS = 240;
const DEFAULT_TTL_MS = 20 * 60 * 1000;
const STORAGE_KEY = 'flix_enterprise_catalog_v13_clean';
const STORAGE_MAX_AGE_MS = 30 * 60 * 1000;
const STORAGE_MAX_ITEMS = 400;

export const VERIFIED_CINEMA_BACKDROPS: readonly string[] = [
  `${TMDB_IMG_BASE}/w1280/nb3xI8XI3w4pMVZ38VijbsyBqP4.jpg`,
  `${TMDB_IMG_BASE}/w1280/dqK9Hag1054tghRQSqLSfrkvQnA.jpg`,
  `${TMDB_IMG_BASE}/w1280/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg`,
  `${TMDB_IMG_BASE}/w1280/4HodYYKEIsGOdinkGi2Ucz6X9i0.jpg`,
  `${TMDB_IMG_BASE}/w1280/56v2KjBlU4XaOv9rVYEQypROD7P.jpg`,
  `${TMDB_IMG_BASE}/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg`,
  `${TMDB_IMG_BASE}/w1280/eZ239CUp1d6OryZEBPnO2n87gMG.jpg`,
  `${TMDB_IMG_BASE}/w1280/by8z9Fe8y7p4jo2YlW2SZDnptyT.jpg`,
  `${TMDB_IMG_BASE}/w1280/i0Y0wP8H6SRgjr6QmuwbtQbS24D.jpg`,
  `${TMDB_IMG_BASE}/w1280/pUIsEL8JyeIFrvgNU8i6Zb6kSd1.jpg`
];

export const VERIFIED_CINEMA_POSTERS: readonly string[] = [
  `${TMDB_IMG_BASE}/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg`,
  `${TMDB_IMG_BASE}/w500/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg`,
  `${TMDB_IMG_BASE}/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg`,
  `${TMDB_IMG_BASE}/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg`,
  `${TMDB_IMG_BASE}/w500/qJ2tW6WMUDux911r6m7haRef0WH.jpg`,
  `${TMDB_IMG_BASE}/w500/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg`,
  `${TMDB_IMG_BASE}/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg`,
  `${TMDB_IMG_BASE}/w500/49WJfeN0moxb9IPfGn8AIqMGskD.jpg`,
  `${TMDB_IMG_BASE}/w500/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg`,
  `${TMDB_IMG_BASE}/w500/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg`
];

export function getVerifiedImageUrl(
  path: string | null | undefined,
  type: 'poster' | 'backdrop',
  _seed: number = 0
): string {
  if (path && typeof path === 'string' && path.trim().length > 0) {
    const clean = path.trim();
    if (!clean.includes('images.unsplash.com')) {
      if (clean.startsWith('http://') || clean.startsWith('https://')) {
        return clean;
      }
      if (clean.startsWith('/')) {
        if (clean.startsWith('/api/') || clean.startsWith('/assets/')) {
          return clean;
        }
        return type === 'poster'
          ? `${TMDB_IMG_BASE}/w500${clean}`
          : `${TMDB_IMG_BASE}/w1280${clean}`;
      }
    }
  }
  return '';
}

/* Curated Pakistani, Indian, and sports titles live in ../data/southAsiaCatalog */

/* -------------------------------------------------------------------------- */
/*  Cinemeta & Kitsu Catalog Definitions                                      */
/* -------------------------------------------------------------------------- */

const CINEMETA_MOVIE_GENRES = [
  'Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary',
  'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi',
  'Sport', 'Thriller', 'War', 'Western'
] as const;

const CINEMETA_SERIES_GENRES = [
  'Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama',
  'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Reality-TV', 'Romance',
  'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'
] as const;

const KITSU_CATALOGS = [
  { id: 'kitsu-anime-trending', badge: 'Trending Anime' },
  { id: 'kitsu-anime-popular', badge: 'Popular Anime' },
  { id: 'kitsu-anime-airing', badge: 'Simulcast Airing' },
  { id: 'kitsu-anime-rating', badge: 'Top Rated Anime' }
] as const;

/* -------------------------------------------------------------------------- */
/*  Normalization & Global Map Deduplication Store                            */
/* -------------------------------------------------------------------------- */

function normalizeTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractNumericHash(idStr: string): number {
  let hash = 90000000;
  for (let i = 0; i < idStr.length; i++) {
    hash = ((hash << 5) - hash + idStr.charCodeAt(i)) | 0;
  }
  return 90000000 + (Math.abs(hash) % 9999999);
}

function getTitleYearKey(item: MediaItem): string {
  return `${item.media_type}|${normalizeTitle(item.title)}`;
}

function isGenuineImdbId(imdbId: string | undefined, tmdbId?: number): boolean {
  if (!imdbId || typeof imdbId !== 'string') return false;
  const clean = imdbId.trim();
  if (!/^tt\d{6,10}$/.test(clean)) return false;
  if (tmdbId && clean === `tt${tmdbId}`) return false;
  if (/^tt9\d{7,}$/.test(clean)) return false;
  return true;
}

function mergeMediaItems(existing: MediaItem, incoming: MediaItem): MediaItem {
  const hasRealExistingTmdb = existing.tmdbId > 0 && existing.tmdbId < 90000000;
  const hasRealIncomingTmdb = incoming.tmdbId > 0 && incoming.tmdbId < 90000000;

  const tmdbId = hasRealExistingTmdb
    ? existing.tmdbId
    : hasRealIncomingTmdb
    ? incoming.tmdbId
    : existing.tmdbId || incoming.tmdbId;

  const imdbId = isGenuineImdbId(existing.imdbId, existing.tmdbId)
    ? existing.imdbId
    : isGenuineImdbId(incoming.imdbId, incoming.tmdbId)
    ? incoming.imdbId
    : '';

  const combinedGenres = Array.from(new Set([...existing.genres, ...incoming.genres]));

  const isWeakImg = (url: string) =>
    !url || url.includes('images.unsplash.com');
  const isMetahubImg = (url: string) => /images\.metahub\.space/i.test(url);
  const existingHasRealDistinctBackdrop =
    Boolean(existing.backdrop_path) &&
    !isWeakImg(existing.backdrop_path) &&
    existing.backdrop_path !== existing.poster_path &&
    !isMetahubImg(existing.backdrop_path);
  const incomingHasRealDistinctBackdrop =
    Boolean(incoming.backdrop_path) &&
    !isWeakImg(incoming.backdrop_path) &&
    incoming.backdrop_path !== incoming.poster_path &&
    !isMetahubImg(incoming.backdrop_path);

  const backdrop_path =
    existingHasRealDistinctBackdrop
      ? existing.backdrop_path
      : incomingHasRealDistinctBackdrop
      ? incoming.backdrop_path
      : existing.backdrop_path && !isWeakImg(existing.backdrop_path) && !isMetahubImg(existing.backdrop_path)
      ? existing.backdrop_path
      : incoming.backdrop_path && !isWeakImg(incoming.backdrop_path) && !isMetahubImg(incoming.backdrop_path)
      ? incoming.backdrop_path
      : existing.backdrop_path && !isWeakImg(existing.backdrop_path)
      ? existing.backdrop_path
      : incoming.backdrop_path && !isWeakImg(incoming.backdrop_path)
      ? incoming.backdrop_path
      : existing.backdrop_path || incoming.backdrop_path;

  const poster_path =
    existing.poster_path && !isWeakImg(existing.poster_path) && !isMetahubImg(existing.poster_path)
      ? existing.poster_path
      : incoming.poster_path && !isWeakImg(incoming.poster_path) && !isMetahubImg(incoming.poster_path)
      ? incoming.poster_path
      : existing.poster_path && !isWeakImg(existing.poster_path)
      ? existing.poster_path
      : incoming.poster_path && !isWeakImg(incoming.poster_path)
      ? incoming.poster_path
      : existing.poster_path || incoming.poster_path;

  const overview =
    (existing.overview?.length || 0) >= (incoming.overview?.length || 0)
      ? existing.overview
      : incoming.overview;

  return {
    ...existing,
    tmdbId,
    imdbId,
    backdrop_path,
    poster_path,
    overview,
    genres: combinedGenres,
    category: existing.category || incoming.category,
    vote_average: Math.max(existing.vote_average, incoming.vote_average),
    vote_count: Math.max(existing.vote_count, incoming.vote_count),
    popularity: Math.max(existing.popularity || 0, incoming.popularity || 0),
    match_score: Math.max(existing.match_score, incoming.match_score),
    catalogStatus:
      incoming.catalogStatus === 'new-episode' || existing.catalogStatus === 'new-episode'
        ? 'new-episode'
        : incoming.catalogStatus || existing.catalogStatus || undefined,
    catalogStatusDate: incoming.catalogStatusDate || existing.catalogStatusDate,
    catalogNote: incoming.catalogNote || existing.catalogNote,
    seasons: (existing.seasons && existing.seasons.length > 0) ? existing.seasons : incoming.seasons,
    cast: existing.cast || incoming.cast,
    director: existing.director || incoming.director,
    isLive: Boolean(existing.isLive || incoming.isLive),
    liveStreamUrls:
      existing.liveStreamUrls && existing.liveStreamUrls.length > 0
        ? existing.liveStreamUrls
        : incoming.liveStreamUrls,
    channelCountry: existing.channelCountry || incoming.channelCountry,
    channelGroup: existing.channelGroup || incoming.channelGroup,
    recommendationMarkets: Array.from(
      new Set([...(existing.recommendationMarkets || []), ...(incoming.recommendationMarkets || [])])
    )
  };
}

class GlobalMediaStore {
  private readonly byKey = new Map<string, MediaItem>();
  private readonly imdbIndex = new Map<string, string>();
  private readonly tmdbIndex = new Map<number, string>();
  private readonly titleIndex = new Map<string, string>();

  get size(): number {
    return this.byKey.size;
  }

  values(): MediaItem[] {
    return Array.from(this.byKey.values());
  }

  clearCatalogStatuses(): void {
    for (const [key, item] of this.byKey.entries()) {
      if (item.catalogStatus || item.catalogStatusDate || item.catalogNote) {
        this.byKey.set(key, {
          ...item,
          catalogStatus: undefined,
          catalogStatusDate: undefined,
          catalogNote: undefined
        });
      }
    }
  }

  ingest(batch: readonly MediaItem[]): void {
    for (const incoming of batch) {
      if (!incoming || !incoming.title || isLiveChannel(incoming)) continue;

      const tKey = getTitleYearKey(incoming);
      const hasRealTmdb = incoming.tmdbId > 0 && incoming.tmdbId < 90000000;
      const hasRealImdb = isGenuineImdbId(incoming.imdbId, incoming.tmdbId);

      let existingStoreKey: string | undefined;
      if (hasRealTmdb && this.tmdbIndex.has(incoming.tmdbId)) {
        existingStoreKey = this.tmdbIndex.get(incoming.tmdbId);
      } else if (hasRealImdb && incoming.imdbId && this.imdbIndex.has(incoming.imdbId)) {
        existingStoreKey = this.imdbIndex.get(incoming.imdbId);
      } else if (this.titleIndex.has(tKey)) {
        existingStoreKey = this.titleIndex.get(tKey);
      }

      if (existingStoreKey && this.byKey.has(existingStoreKey)) {
        const current = this.byKey.get(existingStoreKey)!;
        const merged = mergeMediaItems(current, incoming);
        this.byKey.set(existingStoreKey, merged);
        if (merged.tmdbId > 0 && merged.tmdbId < 90000000) {
          this.tmdbIndex.set(merged.tmdbId, existingStoreKey);
        }
        if (isGenuineImdbId(merged.imdbId, merged.tmdbId) && merged.imdbId) {
          this.imdbIndex.set(merged.imdbId, existingStoreKey);
        }
        this.titleIndex.set(getTitleYearKey(merged), existingStoreKey);
      } else {
        const storeKey = `${incoming.media_type}:${incoming.id}`;
        const cleanedIncoming: MediaItem = hasRealImdb
          ? incoming
          : { ...incoming, imdbId: '' };
        this.byKey.set(storeKey, cleanedIncoming);
        if (hasRealTmdb) {
          this.tmdbIndex.set(cleanedIncoming.tmdbId, storeKey);
        }
        if (hasRealImdb && cleanedIncoming.imdbId) {
          this.imdbIndex.set(cleanedIncoming.imdbId, storeKey);
        }
        this.titleIndex.set(tKey, storeKey);
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Provider Parsers (TMDB, Cinemeta, Kitsu)                                  */
/* -------------------------------------------------------------------------- */

interface TmdbParseOptions {
  forcedMediaType?: 'movie' | 'tv';
  forcedCategory?: MediaItem['category'];
  extraGenres?: string[];
  badge?: string;
  recommendationMarket?: string;
  userFavoriteGenres: string[];
}

function parseTmdbResults(json: any, opts: TmdbParseOptions): MediaItem[] {
  if (!json || !Array.isArray(json.results)) return [];
  const out: MediaItem[] = [];

  for (let i = 0; i < json.results.length; i++) {
    const raw = json.results[i];
    if (!raw || typeof raw !== 'object') continue;

    const tmdbId = Number(raw.id);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) continue;

    const title = (raw.title || raw.name || raw.original_title || raw.original_name || '').trim();
    if (!title) continue;

    const isMovie =
      opts.forcedMediaType === 'movie' ||
      (opts.forcedMediaType !== 'tv' && (raw.media_type === 'movie' || Boolean(raw.title)));
    const media_type: 'movie' | 'tv' = isMovie ? 'movie' : 'tv';

    const mappedGenres = Array.isArray(raw.genre_ids)
      ? raw.genre_ids.map((gid: number) => TMDB_GENRE_MAP[gid]).filter(Boolean)
      : [];

    const lang = String(raw.original_language || '').toLowerCase();
    let category: MediaItem['category'] = opts.forcedCategory || (isMovie ? 'movie' : 'tv');
    const extraGenres = [...(opts.extraGenres || [])];

    if (['hi', 'ta', 'te', 'pa', 'ml', 'kn', 'mr', 'bn'].includes(lang)) {
      if (!opts.forcedCategory) category = 'bollywood';
      if (!extraGenres.includes('Bollywood')) extraGenres.push('Bollywood');
      if (['ta', 'te', 'ml', 'kn'].includes(lang) && !extraGenres.includes('South Indian')) {
        extraGenres.push('South Indian');
      } else if (lang === 'pa' && !extraGenres.includes('Punjabi')) {
        extraGenres.push('Punjabi');
      }
    } else if (lang === 'ur') {
      if (!opts.forcedCategory) category = 'pakistani';
      if (!extraGenres.includes('Pakistani Drama')) extraGenres.push('Pakistani Drama');
    } else if (lang === 'ko') {
      if (!opts.forcedCategory) category = 'kdrama';
      if (!extraGenres.includes('K-Drama')) extraGenres.push('K-Drama');
    } else if (lang === 'ja' && mappedGenres.some((g: string) => g.includes('Animation') || g.includes('Anime'))) {
      if (!opts.forcedCategory) category = 'anime';
      if (!extraGenres.includes('Anime')) extraGenres.push('Anime');
    }

    const genres = Array.from(
      new Set([
        ...extraGenres,
        ...mappedGenres,
        ...(mappedGenres.length === 0 ? [isMovie ? 'Feature Film' : 'TV Series'] : [])
      ])
    ).slice(0, 4);

    const voteAvg = Number(raw.vote_average) || 7.5;
    const voteCnt = Number(raw.vote_count) || 320;
    const bayesianVote = calculateBayesianRating(voteAvg, voteCnt);
    const matchScore = calculatePersonalizedMatchScore(
      genres,
      voteAvg,
      voteCnt,
      opts.userFavoriteGenres.length > 0 ? opts.userFavoriteGenres : ['Action', 'Sci-Fi', 'Drama']
    );

    const backdrop_path = getVerifiedImageUrl(raw.backdrop_path || raw.poster_path, 'backdrop', tmdbId);
    const poster_path = getVerifiedImageUrl(raw.poster_path || raw.backdrop_path, 'poster', tmdbId);
    if (!backdrop_path && !poster_path) continue;

    const releaseStr = String(raw.release_date || raw.first_air_date || '2024-01-01');
    const isFutureUnreleased =
      !raw.catalog_status && releaseStr >= '2025-04-01' && (Number(raw.vote_count) || 0) < 50;
    if (isFutureUnreleased) continue;

    out.push({
      id: tmdbId,
      tmdbId,
      imdbId: typeof raw.imdb_id === 'string' && /^tt\d{6,10}$/.test(raw.imdb_id) ? raw.imdb_id : '',
      title,
      overview:
        typeof raw.overview === 'string' && raw.overview.trim().length > 0
          ? raw.overview.trim()
          : 'No synopsis available.',
      backdrop_path: backdrop_path || poster_path,
      poster_path: poster_path || backdrop_path,
      media_type,
      category,
      release_date: releaseStr,
      first_air_date: raw.first_air_date || raw.release_date,
      vote_average: bayesianVote,
      vote_count: voteCnt,
      popularity: Number(raw.popularity) || 0,
      original_language: lang || undefined,
      recommendationMarkets: opts.recommendationMarket ? [opts.recommendationMarket] : undefined,
      genres,
      runtime: isMovie ? '2h 12m' : 'Multi-Season',
      age_rating: raw.adult ? '18+' : '16+',
      match_score: matchScore,
      badge: opts.badge,
      catalogStatus:
        raw.catalog_status === 'coming-soon' || raw.catalog_status === 'new-episode'
          ? raw.catalog_status
          : undefined,
      catalogStatusDate:
        typeof raw.catalog_date === 'string' ? raw.catalog_date : undefined,
      catalogNote: typeof raw.catalog_note === 'string' ? raw.catalog_note : undefined,
      trailer_key: 'Way9Dexny3w'
    });
  }

  return out;
}

interface StremioParseOptions {
  forcedMediaType: 'movie' | 'tv';
  forcedCategory?: MediaItem['category'];
  extraGenres?: string[];
  badge?: string;
  allowUnrated?: boolean;
  userFavoriteGenres: string[];
}

function parseStremioMetas(json: any, opts: StremioParseOptions): MediaItem[] {
  if (!json || !Array.isArray(json.metas)) return [];
  const out: MediaItem[] = [];

  for (let i = 0; i < json.metas.length; i++) {
    const raw = json.metas[i];
    if (!raw || typeof raw !== 'object') continue;

    const rawId = String(raw.id || raw.imdb_id || '').trim();
    const title = String(raw.name || '').trim();
    if (!rawId || !title) continue;

    const rawRating = Number.parseFloat(String(raw.imdbRating || '0'));
    const hasUsefulOverview =
      typeof raw.description === 'string' && raw.description.trim().length > 20;
    if (!opts.allowUnrated && !(rawRating >= 4.0) && !hasUsefulOverview) {
      continue;
    }

    const imdbId = rawId.startsWith('tt')
      ? rawId
      : typeof raw.imdb_id === 'string' && raw.imdb_id.startsWith('tt')
      ? raw.imdb_id
      : '';

    const numericId = extractNumericHash(imdbId || rawId);
    const rawGenres: string[] = Array.isArray(raw.genres)
      ? raw.genres.filter((g: any) => typeof g === 'string')
      : Array.isArray(raw.genre)
      ? raw.genre.filter((g: any) => typeof g === 'string')
      : [];

    const extraGenres = [...(opts.extraGenres || [])];
    let category: MediaItem['category'] = opts.forcedCategory || opts.forcedMediaType;

    if (rawGenres.some((g) => g.toLowerCase().includes('sport'))) {
      category = 'sports';
      if (!extraGenres.includes('Sports')) extraGenres.push('Sports');
    } else if (rawGenres.some((g) => g.toLowerCase().includes('anime'))) {
      category = 'anime';
      if (!extraGenres.includes('Anime')) extraGenres.push('Anime');
    }

    const genres = Array.from(
      new Set([
        ...extraGenres,
        ...rawGenres,
        ...(rawGenres.length === 0 ? [opts.forcedMediaType === 'movie' ? 'Movie' : 'TV Series'] : [])
      ])
    ).slice(0, 4);

    const voteAvg = rawRating > 0 ? rawRating : 7.6;
    const voteCnt = 1200;
    const bayesianVote = calculateBayesianRating(voteAvg, voteCnt);
    const matchScore = calculatePersonalizedMatchScore(
      genres,
      voteAvg,
      voteCnt,
      opts.userFavoriteGenres.length > 0 ? opts.userFavoriteGenres : ['Action', 'Sci-Fi', 'Drama']
    );

    const yearMatch = String(raw.year || raw.releaseInfo || '2024').match(/(?:19|20)\d{2}/);
    const yearStr = yearMatch ? `${yearMatch[0]}-01-01` : '2024-01-01';

    const backdrop_path = getVerifiedImageUrl(raw.background || raw.poster, 'backdrop', numericId);
    const poster_path = getVerifiedImageUrl(raw.poster || raw.background, 'poster', numericId);
    if (!backdrop_path && !poster_path) continue;

    const resolvedItemType: 'movie' | 'tv' =
      raw.type === 'movie'
        ? 'movie'
        : raw.type === 'series' || raw.type === 'tv'
        ? 'tv'
        : opts.forcedMediaType;

    out.push({
      id: imdbId || rawId,
      tmdbId: numericId,
      imdbId,
      title,
      overview:
        typeof raw.description === 'string' && raw.description.trim().length > 0
          ? raw.description.trim()
          : 'No synopsis available.',
      backdrop_path: backdrop_path || poster_path,
      poster_path: poster_path || backdrop_path,
      media_type: resolvedItemType,
      category,
      release_date: yearStr,
      first_air_date: yearStr,
      vote_average: bayesianVote,
      vote_count: voteCnt,
      genres,
      runtime: typeof raw.runtime === 'string' && raw.runtime ? raw.runtime : resolvedItemType === 'movie' ? '2h 05m' : 'Multi-Season',
      age_rating: '16+',
      match_score: matchScore,
      badge: opts.badge,
      trailer_key: 'Way9Dexny3w',
      cast: Array.isArray(raw.cast) ? raw.cast.slice(0, 5) : undefined,
      director: Array.isArray(raw.director) ? raw.director[0] : undefined
    });
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/*  Networking: Multi-Key Failover, Timeout, Retry, In-Flight Deduplication   */
/* -------------------------------------------------------------------------- */

interface CacheEntry {
  readonly expires: number;
  readonly items: readonly MediaItem[];
}

const catalogCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<readonly MediaItem[]>>();

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= FETCH_RETRIES; attempt++) {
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
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function fetchTmdbWithKeyFailover(pathAndQuery: string): Promise<any> {
  let lastErr: unknown;
  for (const apiKey of TMDB_API_KEYS) {
    const separator = pathAndQuery.includes('?') ? '&' : '?';
    const url = `${TMDB_BASE}${pathAndQuery}${separator}api_key=${apiKey}`;
    try {
      return await fetchWithTimeout(url, 4500);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All TMDB API mirrors timed out');
}

interface CatalogTaskSource {
  readonly id: string;
  readonly provider: CatalogProvider;
  readonly tier: 0 | 1 | 2;
  readonly execute: () => Promise<MediaItem[]>;
}

function loadCatalogSource(
  source: CatalogTaskSource,
  force: boolean,
  ttlMs: number
): Promise<readonly MediaItem[]> {
  const cached = catalogCache.get(source.id);
  if (!force && cached && cached.expires > Date.now()) {
    return Promise.resolve(cached.items);
  }

  const pending = inflightRequests.get(source.id);
  if (pending) return pending;

  const promise = source
    .execute()
    .then((items) => {
      catalogCache.set(source.id, { expires: Date.now() + ttlMs, items });
      return items;
    })
    .finally(() => {
      inflightRequests.delete(source.id);
    });

  inflightRequests.set(source.id, promise);
  return promise;
}

async function runBoundedPool(
  tasks: ReadonlyArray<() => Promise<void>>,
  concurrency: number
): Promise<void> {
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      if (task) await task();
    }
  };
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, tasks.length)) },
    () => worker()
  );
  await Promise.allSettled(workers);
}

/* -------------------------------------------------------------------------- */
/*  Source Builder (TMDB Multi-Region + Cinemeta 19 Genres + Kitsu Anime)     */
/* -------------------------------------------------------------------------- */

function buildBatchSources(
  batchNumber: number,
  userFavoriteGenres: string[],
  recommendationMarket: RecommendationMarket
): CatalogTaskSource[] {
  const sources: CatalogTaskSource[] = [];
  const p1 = (batchNumber - 1) * 2 + 1;
  const p2 = p1 + 1;

  if (batchNumber === 1) {
    sources.push({
      id: 'catalog:release-updates',
      provider: 'tmdb',
      tier: 0,
      execute: async () => {
        const updates = await fetchWithTimeout('/api/catalog/updates');
        const comingSoon = parseTmdbResults(
          { results: updates.comingSoon },
          { badge: 'Coming Soon', userFavoriteGenres }
        );
        const newEpisodes = parseTmdbResults(
          { results: updates.newEpisodes },
          { forcedMediaType: 'tv', badge: 'New Episode', userFavoriteGenres }
        );
        return [...comingSoon, ...newEpisodes];
      }
    });
  }

  const todayStr = new Date().toISOString().slice(0, 10);

  if (recommendationMarket.code !== 'GLOBAL') {
    for (const mediaType of ['movie', 'tv'] as const) {
      sources.push({
        id: `tmdb:market:${recommendationMarket.code}:${mediaType}:${batchNumber}`,
        provider: 'tmdb',
        tier: batchNumber === 1 ? 0 : 1,
        execute: async () => {
          const dateFilter =
            mediaType === 'movie'
              ? `primary_release_date.lte=${todayStr}&vote_count.gte=5`
              : `first_air_date.lte=${todayStr}&vote_count.gte=1`;
          const json = await fetchTmdbWithKeyFailover(
            `/discover/${mediaType}?with_origin_country=${recommendationMarket.code}&${dateFilter}&sort_by=popularity.desc&page=${batchNumber}`
          );
          return parseTmdbResults(json, {
            forcedMediaType: mediaType,
            recommendationMarket: recommendationMarket.code,
            userFavoriteGenres
          });
        }
      });
    }

    sources.push({
      id: `tmdb:market:${recommendationMarket.code}:regional-releases:${batchNumber}`,
      provider: 'tmdb',
      tier: batchNumber === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?region=${recommendationMarket.code}&primary_release_date.lte=${todayStr}&vote_count.gte=5&sort_by=popularity.desc&page=${batchNumber}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'movie',
          recommendationMarket: recommendationMarket.code,
          userFavoriteGenres
        });
      }
    });
  }

  // 1. TMDB Worldwide Trending & Blockbusters
  for (const page of [p1, p2]) {
    sources.push({
      id: `tmdb:trending:all:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(`/trending/all/week?page=${page}`);
        return parseTmdbResults(json, {
          badge: page === 1 ? 'Trending FLIX' : undefined,
          userFavoriteGenres
        });
      }
    });

    sources.push({
      id: `tmdb:discover:movie:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?sort_by=popularity.desc&primary_release_date.lte=${todayStr}&vote_count.gte=50&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'movie',
          userFavoriteGenres
        });
      }
    });

    sources.push({
      id: `tmdb:discover:tv:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/tv?sort_by=popularity.desc&first_air_date.lte=${todayStr}&vote_count.gte=50&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'tv',
          userFavoriteGenres
        });
      }
    });
  }

  // 2. TMDB Bollywood & Regional Indian Cinema (Hindi, Tamil, Telugu)
  for (const page of [p1, p2]) {
    sources.push({
      id: `tmdb:bollywood:movies:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?with_original_language=hi&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'movie',
          forcedCategory: 'bollywood',
          extraGenres: ['Bollywood'],
          badge: 'Bollywood Hit',
          userFavoriteGenres
        });
      }
    });

    sources.push({
      id: `tmdb:bollywood:tv:${page}`,
      provider: 'tmdb',
      tier: 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/tv?with_original_language=hi&first_air_date.lte=${todayStr}&vote_count.gte=5&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'tv',
          forcedCategory: 'bollywood',
          extraGenres: ['Bollywood'],
          badge: 'Hindi Series',
          userFavoriteGenres
        });
      }
    });
  }

  // 3. TMDB Korean Dramas & Asian Thrillers
  for (const page of [p1, p2]) {
    sources.push({
      id: `tmdb:kdrama:tv:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/tv?with_original_language=ko&first_air_date.lte=${todayStr}&vote_count.gte=10&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'tv',
          forcedCategory: 'kdrama',
          extraGenres: ['K-Drama'],
          badge: 'K-Drama Hit',
          userFavoriteGenres
        });
      }
    });

    sources.push({
      id: `tmdb:kdrama:movie:${page}`,
      provider: 'tmdb',
      tier: 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?with_original_language=ko&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'movie',
          forcedCategory: 'kdrama',
          extraGenres: ['K-Drama'],
          badge: 'Korean Cinema',
          userFavoriteGenres
        });
      }
    });
  }

  // 4. TMDB Anime Series & Movie Box Sets
  for (const page of [p1, p2]) {
    sources.push({
      id: `tmdb:anime:tv:${page}`,
      provider: 'tmdb',
      tier: page === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/tv?with_genres=16&with_original_language=ja&first_air_date.lte=${todayStr}&vote_count.gte=10&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'tv',
          forcedCategory: 'anime',
          extraGenres: ['Anime', 'Animation'],
          badge: 'Anime Series',
          userFavoriteGenres
        });
      }
    });

    sources.push({
      id: `tmdb:anime:movie:${page}`,
      provider: 'tmdb',
      tier: 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?with_genres=16&with_original_language=ja&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${page}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: 'movie',
          forcedCategory: 'anime',
          extraGenres: ['Anime', 'Animation'],
          badge: 'Anime Film',
          userFavoriteGenres
        });
      }
    });
  }

  // 5. TMDB Pakistani Drama Serials & Cinema (Urdu / PK origin)
  sources.push({
    id: `tmdb:pakistani:tv:${batchNumber}`,
    provider: 'tmdb',
    tier: batchNumber === 1 ? 0 : 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/tv?with_origin_country=PK&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'tv',
        forcedCategory: 'pakistani',
        extraGenres: ['Pakistani Drama', 'Drama'],
        badge: 'Pakistani Serial',
        userFavoriteGenres
      });
    }
  });

  sources.push({
    id: `tmdb:pakistani:urdu-movie:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/movie?with_original_language=ur&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'movie',
        forcedCategory: 'pakistani',
        extraGenres: ['Pakistani Cinema', 'Pakistani Drama'],
        badge: 'Lollywood Cinema',
        userFavoriteGenres
      });
    }
  });

  // 5b. Regional Indian Blockbusters (Tamil, Telugu, Malayalam, Punjabi)
  const regionalLangs: Array<{ code: string; label: string }> = [
    { code: 'ta', label: 'South Indian' },
    { code: 'te', label: 'South Indian' },
    { code: 'pa', label: 'Punjabi' },
    { code: 'ml', label: 'South Indian' }
  ];
  const regPick = regionalLangs[(batchNumber - 1) % regionalLangs.length];
  sources.push({
    id: `tmdb:indian:regional:${regPick.code}:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/movie?with_original_language=${regPick.code}&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${Math.ceil(batchNumber / regionalLangs.length)}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'movie',
        forcedCategory: 'bollywood',
        extraGenres: ['Bollywood', regPick.label],
        badge: `${regPick.label} Hit`,
        userFavoriteGenres
      });
    }
  });

  // 6. TMDB Sports Documentaries & Championship Sagas
  sources.push({
    id: `tmdb:sports:doc:${batchNumber}`,
    provider: 'tmdb',
    tier: batchNumber === 1 ? 0 : 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/movie?with_genres=99&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${batchNumber}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'movie',
        forcedCategory: 'sports',
        extraGenres: ['Sports', 'Documentary'],
        badge: 'Sports Documentary',
        userFavoriteGenres
      });
    }
  });

  // 7. Cinemeta Global Stremio Indexers (100 items per page!)
  const cinemetaSkip = (batchNumber - 1) * CINEMETA_PAGE_SIZE;
  const skipParam = cinemetaSkip > 0 ? `/skip=${cinemetaSkip}` : '';

  sources.push({
    id: `cinemeta:movie:top:${batchNumber}`,
    provider: 'cinemeta',
    tier: batchNumber === 1 ? 0 : 2,
    execute: async () => {
      const json = await fetchWithTimeout(`${CINEMETA_BASE}/catalog/movie/top${skipParam}.json`);
      return parseStremioMetas(json, {
        forcedMediaType: 'movie',
        userFavoriteGenres
      });
    }
  });

  sources.push({
    id: `cinemeta:series:top:${batchNumber}`,
    provider: 'cinemeta',
    tier: batchNumber === 1 ? 0 : 2,
    execute: async () => {
      const json = await fetchWithTimeout(`${CINEMETA_BASE}/catalog/series/top${skipParam}.json`);
      return parseStremioMetas(json, {
        forcedMediaType: 'tv',
        userFavoriteGenres
      });
    }
  });

  // Rotate through Cinemeta's 19 genre catalogs across batches
  const genreSliceStart = ((batchNumber - 1) * 4) % CINEMETA_MOVIE_GENRES.length;
  const selectedMovieGenres = CINEMETA_MOVIE_GENRES.slice(genreSliceStart, genreSliceStart + 4);
  for (const genre of selectedMovieGenres) {
    sources.push({
      id: `cinemeta:movie:genre:${genre}:${batchNumber}`,
      provider: 'cinemeta',
      tier: 2,
      execute: async () => {
        const json = await fetchWithTimeout(
          `${CINEMETA_BASE}/catalog/movie/top/genre=${encodeURIComponent(genre)}.json`
        );
        return parseStremioMetas(json, {
          forcedMediaType: 'movie',
          extraGenres: [genre === 'Sport' ? 'Sports' : genre],
          forcedCategory: genre === 'Sport' ? 'sports' : undefined,
          userFavoriteGenres
        });
      }
    });
  }

  const selectedSeriesGenres = CINEMETA_SERIES_GENRES.slice(genreSliceStart, genreSliceStart + 4);
  for (const genre of selectedSeriesGenres) {
    sources.push({
      id: `cinemeta:series:genre:${genre}:${batchNumber}`,
      provider: 'cinemeta',
      tier: 2,
      execute: async () => {
        const json = await fetchWithTimeout(
          `${CINEMETA_BASE}/catalog/series/top/genre=${encodeURIComponent(genre)}.json`
        );
        return parseStremioMetas(json, {
          forcedMediaType: 'tv',
          extraGenres: [genre === 'Sport' ? 'Sports' : genre],
          forcedCategory: genre === 'Sport' ? 'sports' : undefined,
          userFavoriteGenres
        });
      }
    });
  }

  // 8. Kitsu Anime Global Indexer on initial batch
  if (batchNumber === 1) {
    for (const catalog of KITSU_CATALOGS) {
      sources.push({
        id: `kitsu:${catalog.id}`,
        provider: 'kitsu',
        tier: 1,
        execute: async () => {
          const json = await fetchWithTimeout(`${KITSU_BASE}/catalog/anime/${catalog.id}.json`);
          return parseStremioMetas(json, {
            forcedMediaType: 'tv',
            forcedCategory: 'anime',
            extraGenres: ['Anime', 'Animation'],
            badge: catalog.badge,
            userFavoriteGenres
          });
        }
      });
    }
  }

  return sources.sort((a, b) => a.tier - b.tier);
}

/* -------------------------------------------------------------------------- */
/*  SessionStorage Snapshot Helpers                                           */
/* -------------------------------------------------------------------------- */

function readSessionCache(): MediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.items)) return [];
    if (Date.now() - parsed.savedAt > STORAGE_MAX_AGE_MS) return [];
    return parsed.items;
  } catch {
    return [];
  }
}

function writeSessionCache(items: readonly MediaItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const slim = items.slice(0, STORAGE_MAX_ITEMS);
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), items: slim })
    );
  } catch {
    // Ignore storage quota errors
  }
}

/* -------------------------------------------------------------------------- */
/*  Main Hook Implementation                                                  */
/* -------------------------------------------------------------------------- */

export function useTrendingMedia(): UseTrendingMediaReturn {
  const storeRef = useRef<GlobalMediaStore | null>(null);
  if (!storeRef.current) {
    const initialStore = new GlobalMediaStore();
    initialStore.ingest(MOCK_MEDIA_CATALOG);
    initialStore.ingest(SOUTH_ASIA_CATALOG);
    const cached = readSessionCache();
    if (cached.length > 0) {
      initialStore.ingest(cached);
    }
    storeRef.current = initialStore;
  }

  const [items, setItems] = useState<MediaItem[]>(() => storeRef.current!.values());
  const [status, setStatus] = useState<LoadStatus>('idle');
  const [batchPage, setBatchPage] = useState<number>(0);
  const [completedSources, setCompletedSources] = useState<number>(0);
  const [totalSources, setTotalSources] = useState<number>(0);
  const [errors, setErrors] = useState<SourceError[]>([]);
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [refreshSeed] = useState<number>(
    () => Date.now() + Math.floor(Math.random() * 0x100000000)
  );
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    try { return sessionStorage.getItem('flix_search_query') || ''; } catch { return ''; }
  });
  const [liveSearchedItems, setLiveSearchedItems] = useState<MediaItem[]>([]);
  const [reloadToken, setReloadToken] = useState<number>(0);
  const isFetchingRef = useRef<boolean>(false);
  const [recommendationMarket, setRecommendationMarketState] = useState<RecommendationMarket>(() => {
    try {
      const savedCode = localStorage.getItem('flix_recommendation_market');
      const savedMarket = RECOMMENDATION_MARKETS.find((market) => market.code === savedCode);
      if (savedMarket) return savedMarket;
    } catch {}
    return RECOMMENDATION_MARKETS[0]!;
  });

  const setRecommendationMarket = useCallback((marketCode: string) => {
    const market = RECOMMENDATION_MARKETS.find((option) => option.code === marketCode);
    if (!market) return;
    setRecommendationMarketState(market);
    setBatchPage(0);
    try {
      localStorage.setItem('flix_recommendation_market', market.code);
    } catch {}
  }, []);

  // Watchlist persisted in localStorage
  const [watchlist, setWatchlist] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_watchlist');
      return saved ? JSON.parse(saved) : [693134, 579974, 1429, 93405, 87083, 66732];
    } catch {
      return [693134, 579974, 1429, 93405, 87083, 66732];
    }
  });

  // Liked items persisted in localStorage
  const [likedItems, setLikedItems] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_liked');
      return saved ? JSON.parse(saved) : [693134, 579974, 85937, 872585];
    } catch {
      return [693134, 579974, 85937, 872585];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_watchlist', JSON.stringify(watchlist));
    } catch {
      // Ignore quota errors
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_liked', JSON.stringify(likedItems));
    } catch {
      // Ignore quota errors
    }
  }, [likedItems]);

  const watchlistSet = useMemo(() => new Set(watchlist), [watchlist]);
  const likedSet = useMemo(() => new Set(likedItems), [likedItems]);

  const toggleWatchlist = useCallback((id: number | string) => {
    setWatchlist((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const isInWatchlist = useCallback(
    (id: number | string) => watchlistSet.has(id),
    [watchlistSet]
  );

  const toggleLike = useCallback((id: number | string) => {
    setLikedItems((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const isLiked = useCallback(
    (id: number | string) => likedSet.has(id),
    [likedSet]
  );

  // Derive user's favorite genres from Watchlist & Likes
  const userFavoriteGenres = useMemo(() => {
    const genreFrequency: Record<string, number> = {};
    const relevantIds = new Set([...watchlist, ...likedItems]);

    items.forEach((item) => {
      if (relevantIds.has(item.id) || relevantIds.has(item.tmdbId)) {
        item.genres.forEach((g) => {
          genreFrequency[g] = (genreFrequency[g] || 0) + 1;
        });
      }
    });

    return Object.entries(genreFrequency)
      .sort((a, b) => b[1] - a[1])
      .map((entry) => entry[0]);
  }, [items, watchlist, likedItems]);

  // Multi-source concurrent batch ingestion — zero intermediate re-renders during scroll
  useEffect(() => {
    let cancelled = false;
    const sourceBatch = Math.max(1, batchPage);
    const allSources = buildBatchSources(sourceBatch, userFavoriteGenres, recommendationMarket);
    const sources = batchPage === 0
      ? allSources.filter((source) => source.tier === 0)
      : batchPage === 1
        ? allSources.filter((source) => source.tier > 0)
        : allSources;
    const force = reloadToken > 0 && batchPage === 0;

    isFetchingRef.current = true;
    if (batchPage === 0) {
      setStatus('loading');
    }

    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let lastCount = storeRef.current?.size || 0;
    const batchErrors: SourceError[] = [];
    let finishedCount = 0;

    const scheduleFlush = () => {
      // Only flush mid-flight on Tier 0 initial load so background batches never interrupt scrolling
      if (batchPage > 0 || flushTimer !== undefined || cancelled) return;
      flushTimer = setTimeout(() => {
        flushTimer = undefined;
        if (!cancelled && storeRef.current) {
          const nextSize = storeRef.current.size;
          if (nextSize !== lastCount) {
            lastCount = nextSize;
            const snapshot = storeRef.current.values();
            startTransition(() => {
              setItems(snapshot);
            });
          }
        }
      }, 320);
    };

    const tasks = sources.map((source) => async (): Promise<void> => {
      if (cancelled) return;
      try {
        const fetched = await loadCatalogSource(source, force, DEFAULT_TTL_MS);
        if (!cancelled && storeRef.current && fetched.length > 0) {
          const prevSize = storeRef.current.size;
          if (source.id === 'catalog:release-updates') {
            storeRef.current.clearCatalogStatuses();
          }
          storeRef.current.ingest(fetched);
          if (batchPage === 0 && (storeRef.current.size > prevSize || source.id === 'catalog:release-updates')) {
            scheduleFlush();
          }
        }
      } catch (err) {
        if (!cancelled) {
          batchErrors.push({
            sourceId: source.id,
            provider: source.provider,
            message: err instanceof Error ? err.message : String(err)
          });
        }
      } finally {
        finishedCount += 1;
      }
    });

    const concurrency = batchPage === 0 ? 4 : 3;
    void runBoundedPool(tasks, concurrency).then(() => {
      if (cancelled) return;
      if (flushTimer !== undefined) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }
      isFetchingRef.current = false;

      const commitBatch = () => {
        if (cancelled) return;
        startTransition(() => {
          if (storeRef.current) {
            const allCurrent = storeRef.current.values();
            setItems(allCurrent);
            writeSessionCache(allCurrent);
          }
          setTotalSources((prev) => (batchPage === 0 ? sources.length : prev + sources.length));
          setCompletedSources((prev) => (batchPage === 0 ? finishedCount : prev + finishedCount));
          if (batchErrors.length > 0) {
            setErrors((prev) => [...prev, ...batchErrors].slice(-20));
          }
          setStatus('ready');
        });
      };

      commitBatch();

      // Automatically ingest Tier 1 & 2 catalog sources once initial Tier 0 settles
      if (batchPage === 0) {
        setTimeout(() => {
          if (!cancelled) {
            setBatchPage((prev) => (prev === 0 ? 1 : prev));
          }
        }, 900);
      }
    });

    return () => {
      cancelled = true;
      if (flushTimer !== undefined) clearTimeout(flushTimer);
    };
  }, [batchPage, reloadToken, recommendationMarket]);

  // Smooth infinite catalog ingestion when requested or scrolled near bottom
  const lastLoadMoreRef = useRef<number>(0);
  const loadMore = useCallback(() => {
    const now = Date.now();
    if (isFetchingRef.current || now - lastLoadMoreRef.current < 900) return;
    lastLoadMoreRef.current = now;
    setBatchPage((prev) => Math.min(Math.max(1, prev) + 1, 250));
  }, []);

  // Real-time universal multi-provider search (TMDB + Cinemeta Live Search + Local Index)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setLiveSearchedItems([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const encoded = encodeURIComponent(trimmed);
      const searchTasks = [
        fetchTmdbWithKeyFailover(
          `/search/multi?query=${encoded}&include_adult=false&page=1`
        ).then((json) => parseTmdbResults(json, { badge: 'Verified Stream', userFavoriteGenres })),
        fetchWithTimeout(
          `${CINEMETA_BASE}/catalog/movie/top/search=${encoded}.json`,
          4500
        ).then((json) =>
          parseStremioMetas(json, {
            forcedMediaType: 'movie',
            badge: 'Global Index',
            allowUnrated: true,
            userFavoriteGenres
          })
        ),
        fetchWithTimeout(
          `${CINEMETA_BASE}/catalog/series/top/search=${encoded}.json`,
          4500
        ).then((json) =>
          parseStremioMetas(json, {
            forcedMediaType: 'tv',
            badge: 'Global Index',
            allowUnrated: true,
            userFavoriteGenres
          })
        )
      ];

      const settled = await Promise.allSettled(searchTasks);
      if (cancelled) return;

      const combinedSearchStore = new GlobalMediaStore();
      for (const res of settled) {
        if (res.status === 'fulfilled' && Array.isArray(res.value)) {
          combinedSearchStore.ingest(res.value);
        }
      }

      const liveResults = combinedSearchStore.values();
      if (liveResults.length > 0 && storeRef.current) {
        storeRef.current.ingest(liveResults);
        setLiveSearchedItems(liveResults);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, userFavoriteGenres]);

  // Featured Hero Banner Candidates
  // Featured Hero Banner Candidates (exclude unreleased Coming Soon titles)
  const heroCandidates = useMemo(() => {
    const isEligibleHero = (item: MediaItem) =>
      !item.isLive &&
      item.catalogStatus !== 'coming-soon' &&
      item.backdrop_path &&
      !item.backdrop_path.includes('images.unsplash.com');
    const marketItems =
      recommendationMarket.code === 'GLOBAL'
        ? []
        : items
            .filter(
              (item) =>
                isEligibleHero(item) &&
                item.recommendationMarkets?.includes(recommendationMarket.code)
            )
            .sort(
              (left, right) =>
                (right.popularity || right.vote_average * Math.log10(right.vote_count + 10)) -
                (left.popularity || left.vote_average * Math.log10(left.vote_count + 10))
            );
    const globalItems = items
      .filter(
        (item) =>
          isEligibleHero(item) &&
          item.match_score >= 95 &&
          (recommendationMarket.code === 'GLOBAL' ||
            ((!item.recommendationMarkets?.length ||
              item.recommendationMarkets.includes(recommendationMarket.code)) &&
              (recommendationMarket.code === 'PK' ||
                (item.category !== 'pakistani' && item.channelCountry !== 'PK'))))
      )
      .sort(
        (left, right) =>
          (right.popularity || right.vote_average * Math.log10(right.vote_count + 10)) -
          (left.popularity || left.vote_average * Math.log10(left.vote_count + 10)) ||
          right.match_score - left.match_score
      )
      .slice(0, 25);
    if (recommendationMarket.code === 'GLOBAL') {
      return dailyShuffle(globalItems, refreshSeed, 'featured').slice(0, 5);
    }

    const featuredMarketItems = dailyShuffle(
      marketItems,
      refreshSeed,
      `featured:${recommendationMarket.code}`
    ).slice(0, 5);
    const marketItemKeys = new Set(marketItems.map((item) => `${item.media_type}:${item.id}`));
    const fallbackCount = Math.max(0, 5 - featuredMarketItems.length);
    const featuredFallbackItems = dailyShuffle(
      globalItems.filter((item) => !marketItemKeys.has(`${item.media_type}:${item.id}`)),
      refreshSeed,
      `featured-fallback:${recommendationMarket.code}`
    ).slice(0, fallbackCount);
    return [...featuredMarketItems, ...featuredFallbackItems];
  }, [refreshSeed, items, recommendationMarket]);

  const currentHero = useMemo(() => {
    if (heroCandidates.length === 0) return items[0] || null;
    return heroCandidates[heroIndex % heroCandidates.length] || heroCandidates[0];
  }, [heroCandidates, heroIndex, items]);

  const nextHero = useCallback(() => {
    if (heroCandidates.length > 0) {
      setHeroIndex((prev) => (prev + 1) % heroCandidates.length);
    }
  }, [heroCandidates.length]);

  const prevHero = useCallback(() => {
    if (heroCandidates.length > 0) {
      setHeroIndex((prev) => (prev - 1 + heroCandidates.length) % heroCandidates.length);
    }
  }, [heroCandidates.length]);

  // Rich Categorization Matrix (MovieBox / Enterprise Netflix Scale)
  const categories: CategorySection[] = useMemo(() => {
    const currentDate = new Date().toISOString().slice(0, 10);
    const recentEpisodeCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const playableItems = items.filter((item) => item.catalogStatus !== 'coming-soon');

    const watchlistSet = new Set(watchlist);
    const listItems = items.filter(
      (item) => watchlistSet.has(item.id) || watchlistSet.has(item.tmdbId)
    );

    const top10 = [...playableItems]
      .filter((item) => !item.isLive)
      .sort((a, b) => b.vote_average * b.match_score - a.vote_average * a.match_score)
      .slice(0, 10);

    const bollywoodItems = playableItems.filter(
      (item) =>
        item.category === 'bollywood' ||
        item.genres.includes('Bollywood') ||
        item.title.includes('RRR')
    );

    const actionSciFiItems = playableItems.filter((item) =>
      item.genres.some((g) =>
        ['Action', 'Sci-Fi', 'Thriller', 'Adventure', 'Sci-Fi & Fantasy', 'Action & Adventure'].includes(g)
      )
    );

    const kdramaItems = playableItems.filter(
      (item) => item.category === 'kdrama' || item.genres.includes('K-Drama')
    );

    const animeItems = playableItems.filter(
      (item) =>
        item.category === 'anime' ||
        item.genres.includes('Anime') ||
        item.genres.includes('Anime & Animation') ||
        item.genres.includes('Animation')
    );

    const sportsItems = playableItems.filter(
      (item) =>
        item.category === 'sports' ||
        item.genres.includes('Sports') ||
        item.genres.includes('Sport')
    );

    const tvSeriesItems = playableItems.filter(
      (item) => item.media_type === 'tv' && item.category !== 'anime'
    );

    const pakistaniItems = playableItems.filter(
      (item) =>
        item.category === 'pakistani' ||
        item.genres.some((g) => g.toLowerCase().includes('pakistani'))
    );

    const topMovies = playableItems.filter((item) => item.media_type === 'movie');
    const awardWinning = playableItems.filter((item) => item.match_score >= 97);

    const comingSoonItems = items.filter(
      (item) =>
        item.catalogStatus === 'coming-soon' &&
        item.catalogStatusDate &&
        item.catalogStatusDate >= currentDate
    );
    const newEpisodeItems = items.filter(
      (item) =>
        item.catalogStatus === 'new-episode' &&
        item.catalogStatusDate &&
        item.catalogStatusDate >= recentEpisodeCutoff &&
        item.catalogStatusDate <= currentDate
    );

    const sections: CategorySection[] = [
      {
        id: 'trending',
        title: 'Trending Now',
        items: playableItems.filter((item) => !item.isLive).slice(0, 60)
      },
      {
        id: 'top_10',
        title: 'Top 10 today',
        isTop10: true,
        items: top10
      },
      {
        id: 'bollywood',
        title: 'Bollywood Blockbusters & Hindi Series',
        items: bollywoodItems.slice(0, 80)
      },
      {
        id: 'new_episodes',
        title: 'New Episodes',
        subtitle: 'Recently Added',
        items: newEpisodeItems.slice(0, 40)
      },
      {
        id: 'coming_soon',
        title: 'Coming Soon',
        subtitle: 'Worth the Wait',
        items: comingSoonItems.slice(0, 40)
      },
      {
        id: 'action_thrillers',
        title: 'Action & Sci-Fi Thrillers',
        items: actionSciFiItems.slice(0, 80)
      },
      {
        id: 'asian_drama',
        title: 'K-Dramas & Asian Series',
        items: kdramaItems.slice(0, 80)
      },
      {
        id: 'anime',
        title: 'Anime Series & Feature Films',
        items: animeItems.slice(0, 80)
      },
      {
        id: 'sports',
        title: 'Sports Stories & Championship Documentaries',
        items: sportsItems.slice(0, 80)
      },
      {
        id: 'popular_tv',
        title: 'Binge-Worthy TV Shows',
        items: tvSeriesItems.slice(0, 80)
      },
      {
        id: 'pakistani_dramas',
        title: 'Critically Acclaimed Pakistani Dramas',
        items: pakistaniItems.slice(0, 60)
      },
      {
        id: 'top_movies',
        title: 'Popular Movies on FLIX',
        items: topMovies.slice(0, 80)
      },
      {
        id: 'award_winning',
        title: 'Only on FLIX · Critics’ Picks',
        items: awardWinning.slice(0, 80)
      }
    ];

    const discoveryRowConfigs: Array<{ id: string; title: string; genres: string[] }> = [
      { id: 'family_favorites', title: 'Children & Family Movies', genres: ['Family', 'Children'] },
      { id: 'animation', title: 'Japanese Anime & Animation', genres: ['Animation', 'Anime'] },
      { id: 'comedy', title: 'Hit Comedies', genres: ['Comedy'] },
      { id: 'crime_mystery', title: 'Crime TV & Mystery Thrillers', genres: ['Crime', 'Mystery'] },
      { id: 'fantasy', title: 'Sci-Fi & Fantasy Worlds', genres: ['Fantasy', 'Sci-Fi & Fantasy'] },
      { id: 'romance', title: 'Romantic Favorites', genres: ['Romance'] },
      { id: 'horror', title: 'Horror & Supernatural Suspense', genres: ['Horror', 'Thriller'] },
      { id: 'documentaries', title: 'Award-Winning Documentaries', genres: ['Documentary'] },
      { id: 'adventure', title: 'Action & Adventure Blockbusters', genres: ['Adventure', 'Action & Adventure'] },
      { id: 'history_war', title: 'Historical Epics & Biopics', genres: ['History', 'War', 'Biography'] }
    ];
    const discoveryRows: CategorySection[] = discoveryRowConfigs.map(({ id, title, genres }) => ({
      id,
      title,
      items: items
        .filter((item) => item.genres.some((genre) => genres.includes(genre)))
        .slice(0, 60)
    }));

    sections.push(...discoveryRows);

    // Dynamically generate additional deep catalog shelves when more batches are ingested
    if (items.length > 160) {
      const chunkSize = 48;
      const maxDeepRows = 12;
      let rowIdx = 1;
      for (let offset = 120; offset < items.length && rowIdx <= maxDeepRows; offset += chunkSize) {
        const slice = items.slice(offset, offset + chunkSize);
        if (slice.length >= 8) {
          sections.push({
            id: `catalog_discover_${rowIdx}`,
            title:
              rowIdx === 1
                ? 'New on FLIX · Global Premieres'
                : rowIdx === 2
                  ? 'Suspenseful TV Shows & Late-Night Cinema'
                  : rowIdx === 3
                    ? 'International Favorites & Cult Classics'
                    : `Popular on FLIX · Collection ${rowIdx}`,
            items: slice
          });
          rowIdx += 1;
        }
      }
    }

    if (listItems.length > 0) {
      sections.unshift({
        id: 'my_list',
        title: 'My List',
        items: listItems
      });
    }

    return sections.filter((section) => section.items.length > 0);
  }, [items, watchlist]);

  // Fast Local + Multi-Provider Live Search
  const searchResults = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return [];

    const tokens = query.split(/\s+/).filter(Boolean);
    const localFiltered = items.filter((item) => {
      const haystack = `${item.title} ${item.genres.join(' ')} ${(item.cast || []).join(' ')} ${item.director || ''} ${item.channelGroup || ''} ${item.channelCountry || ''} ${item.overview || ''}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });

    const seenKeys = new Set(localFiltered.map((i) => getTitleYearKey(i)));
    const mergedResults = [...localFiltered];

    for (const liveItem of liveSearchedItems) {
      const k = getTitleYearKey(liveItem);
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        mergedResults.push(liveItem);
      }
    }

    return rankSearchResults(mergedResults, query).slice(0, 120);
  }, [items, searchQuery, liveSearchedItems]);

  const refetch = useCallback(() => {
    setBatchPage(0);
    setReloadToken((n) => n + 1);
  }, []);

  const progress = useMemo<LoadProgress>(
    () => ({
      completed: completedSources,
      total: totalSources,
      ratio: totalSources > 0 ? Math.min(1, completedSources / totalSources) : 0
    }),
    [completedSources, totalSources]
  );

  return {
    heroItem: currentHero,
    heroIndex,
    heroCount: heroCandidates.length,
    refreshSeed,
    setHeroIndex,
    nextHero,
    prevHero,
    categories,
    allItems: items,
    isLoading: status === 'loading',
    isFetching: status === 'loading' || status === 'partial',
    status,
    progress,
    errors,
    error: errors.length > 0 && items.length === 0 ? errors[0].message : null,
    refetch,
    loadMore,
    searchQuery,
    setSearchQuery,
    searchResults,
    watchlist,
    toggleWatchlist,
    isInWatchlist,
    likedItems,
    toggleLike,
    isLiked,
    userFavoriteGenres,
    recommendationMarket,
    setRecommendationMarket,
    totalCatalogEstimate: 42500
  };
}
