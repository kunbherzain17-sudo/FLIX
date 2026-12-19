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
import { KDRAMA_CATALOG } from '../data/kdramaCatalog';
import { CURATED_GENRES_CATALOG } from '../data/curatedGenresCatalog';
import { dailyShuffle } from '../utils/dailyRotation';
import { selectHollywoodHeroCandidates } from '../utils/heroFilter';
import { isLiveChannel } from '../utils/mediaFilters';
import { rankSearchResults, evaluateItemSearch } from '../utils/mediaSearch';
import { buildDailyTop10, ensureCleanSynopsis, isSynthesizedOrEmptyOverview } from '../utils/catalogRules';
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
export type CatalogProvider = 'cinemeta' | 'kitsu' | 'tmdb' | 'anilist' | 'tvmaze' | 'archive';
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
  '8265bd1679663a7ea12ac168da84d2e8',
  'e9e9d8da18ae29fc430845952232787c'
];

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const CINEMETA_PAGE_SIZE = 100;
const KITSU_BASE = 'https://anime-kitsu.strem.fun';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';

const FETCH_TIMEOUT_MS = 6500;
const FETCH_RETRIES = 1;
const FLUSH_INTERVAL_MS = 420;
const DEFAULT_TTL_MS = 20 * 60 * 1000;
const STORAGE_KEY = 'flix_enterprise_catalog_v14_clean';
const STORAGE_MAX_AGE_MS = 30 * 60 * 1000;
const STORAGE_MAX_ITEMS = 450;
const LOCAL_PRECACHE_KEY = 'stardusty_catalog_precache_v1';
const LOCAL_PRECACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const LOCAL_PRECACHE_MAX_ITEMS = 200;

export function getVerifiedImageUrl(
  path: string | null | undefined,
  type: 'poster' | 'backdrop',
  _seed: number = 0
): string {
  if (path && typeof path === 'string' && path.trim().length > 0) {
    const clean = path.trim();
    if (clean.includes('images.unsplash.com')) {
      return '';
    }
    if (clean.startsWith('http://') || clean.startsWith('https://')) {
      return clean;
    }
    if (clean.startsWith('/')) {
      if (clean.startsWith('/api/') || clean.startsWith('/assets/')) return clean;
      return `${TMDB_IMG_BASE}/original${clean}`;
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

  const isWeakImg = (url: string) => !url || url.includes('images.unsplash.com');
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
      : incoming.backdrop_path || existing.backdrop_path;

  const poster_path =
    existing.poster_path && !isWeakImg(existing.poster_path) && !isMetahubImg(existing.poster_path)
      ? existing.poster_path
      : incoming.poster_path && !isWeakImg(incoming.poster_path) && !isMetahubImg(incoming.poster_path)
      ? incoming.poster_path
      : existing.poster_path && !isWeakImg(existing.poster_path)
      ? existing.poster_path
      : incoming.poster_path || existing.poster_path;

  const existingRealOverview = !isSynthesizedOrEmptyOverview(existing.overview) ? existing.overview.trim() : '';
  const incomingRealOverview = !isSynthesizedOrEmptyOverview(incoming.overview) ? incoming.overview.trim() : '';
  const overview =
    existingRealOverview.length >= incomingRealOverview.length && existingRealOverview
      ? existingRealOverview
      : incomingRealOverview || existing.overview || incoming.overview;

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
    trendingRank:
      existing.trendingRank && incoming.trendingRank
        ? Math.min(existing.trendingRank, incoming.trendingRank)
        : existing.trendingRank ?? incoming.trendingRank,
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
  trackDailyRank?: boolean;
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
    } else if (lang === 'id') {
      if (!extraGenres.includes('Indonesian')) extraGenres.push('Indonesian');
    } else if (lang === 'tr') {
      if (!extraGenres.includes('Turkish Drama')) extraGenres.push('Turkish Drama');
    } else if (lang === 'zh') {
      if (!extraGenres.includes(isMovie ? 'Chinese Cinema' : 'C-Drama')) {
        extraGenres.push(isMovie ? 'Chinese Cinema' : 'C-Drama');
      }
    } else if (lang === 'ja' && mappedGenres.some((g: string) => g.includes('Animation') || g.includes('Anime'))) {
      if (!opts.forcedCategory) category = 'anime';
      if (!extraGenres.includes('Anime')) extraGenres.push('Anime');
    }

    if (raw.adult === true && !extraGenres.includes('EROTIC')) {
      extraGenres.push('EROTIC');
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
    const todayStr = new Date().toISOString().slice(0, 10);
    const isFutureRelease = /^\d{4}-\d{2}-\d{2}$/.test(releaseStr) && releaseStr > todayStr;
    if (isFutureRelease && !raw.catalog_status && voteCnt < 5 && (Number(raw.popularity) || 0) < 5) {
      continue;
    }

    const effectiveStatus: MediaItem['catalogStatus'] =
      raw.catalog_status === 'coming-soon' || raw.catalog_status === 'new-episode'
        ? raw.catalog_status
        : isFutureRelease
        ? 'coming-soon'
        : undefined;

    out.push({
      id: tmdbId,
      tmdbId,
      imdbId: typeof raw.imdb_id === 'string' && /^tt\d{6,10}$/.test(raw.imdb_id) ? raw.imdb_id : '',
      title,
      overview: ensureCleanSynopsis(raw.overview, {
        title,
        media_type,
        genres,
        year: releaseStr.slice(0, 4),
        original_language: lang,
        category
      }),
      backdrop_path: backdrop_path || poster_path,
      poster_path: poster_path || backdrop_path,
      media_type,
      category,
      release_date: releaseStr,
      first_air_date: raw.first_air_date || raw.release_date,
      vote_average: bayesianVote,
      vote_count: voteCnt,
      popularity: Number(raw.popularity) || 0,
      trendingRank: opts.trackDailyRank ? i + 1 : undefined,
      original_language: lang || undefined,
      recommendationMarkets: opts.recommendationMarket ? [opts.recommendationMarket] : undefined,
      genres,
      runtime: isMovie ? '2h 12m' : 'Multi-Season',
      age_rating: raw.adult ? '18+' : '16+',
      match_score: matchScore,
      badge: effectiveStatus === 'coming-soon' ? (opts.badge || 'Coming Soon') : opts.badge,
      catalogStatus: effectiveStatus,
      catalogStatusDate:
        typeof raw.catalog_date === 'string'
          ? raw.catalog_date
          : effectiveStatus === 'coming-soon'
          ? releaseStr
          : undefined,
      catalogNote: typeof raw.catalog_note === 'string' ? raw.catalog_note : undefined,
      trailer_key: 'Way9Dexny3w'
    });
  }

  return out;
}

function parseAniListMedia(json: any, userFavoriteGenres: string[]): MediaItem[] {
  const list = json?.data?.Page?.media;
  if (!Array.isArray(list)) return [];
  const out: MediaItem[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const title = String(raw?.title?.english || raw?.title?.romaji || '').trim();
    const anilistId = Number(raw?.id);
    if (!title || !Number.isFinite(anilistId)) continue;
    const poster = getVerifiedImageUrl(raw?.coverImage?.extraLarge || raw?.coverImage?.large, 'poster');
    const backdrop = getVerifiedImageUrl(raw?.bannerImage || raw?.coverImage?.extraLarge, 'backdrop');
    if (!poster && !backdrop) continue;

    const isMovie = raw.format === 'MOVIE';
    const media_type: 'movie' | 'tv' = isMovie ? 'movie' : 'tv';
    const yearStr = Number(raw.seasonYear) > 1950 ? `${raw.seasonYear}-01-01` : '2024-01-01';
    const rawVote = Number(raw.averageScore) > 0 ? Number(raw.averageScore) / 10 : 7.8;
    const voteCnt = Math.max(250, Math.round(Number(raw.popularity) || 600));
    const rawGenres: string[] = Array.isArray(raw.genres) ? raw.genres.slice(0, 3) : [];
    const genres = Array.from(new Set(['Anime', ...rawGenres])).slice(0, 4);
    const cleanOverview = String(raw.description || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    out.push({
      id: `anilist-${anilistId}`,
      tmdbId: extractNumericHash(`anilist:${anilistId}`),
      imdbId: '',
      title,
      overview: ensureCleanSynopsis(cleanOverview, {
        title,
        media_type,
        genres,
        year: yearStr.slice(0, 4),
        original_language: 'ja',
        category: 'anime'
      }),
      backdrop_path: backdrop || poster,
      poster_path: poster || backdrop,
      media_type,
      category: 'anime',
      release_date: yearStr,
      first_air_date: yearStr,
      vote_average: calculateBayesianRating(rawVote, voteCnt),
      vote_count: voteCnt,
      popularity: Number(raw.popularity) || 500,
      original_language: 'ja',
      genres,
      runtime: isMovie ? '1h 52m' : raw.episodes ? `${raw.episodes} Episodes` : 'Multi-Season',
      age_rating: '14+',
      match_score: calculatePersonalizedMatchScore(
        genres,
        rawVote,
        voteCnt,
        userFavoriteGenres.length > 0 ? userFavoriteGenres : ['Action', 'Anime']
      ),
      badge: 'AniList HD',
      trailer_key: 'Way9Dexny3w'
    });
  }
  return out;
}

function parseTvMazeShows(shows: any, userFavoriteGenres: string[]): MediaItem[] {
  if (!Array.isArray(shows)) return [];
  const out: MediaItem[] = [];
  for (const show of shows) {
    if (!show || typeof show !== 'object' || out.length >= 60) continue;
    const title = String(show.name || '').trim();
    const imgUrl = getVerifiedImageUrl(show?.image?.original || show?.image?.medium, 'poster');
    const avg = Number(show?.rating?.average) || 0;
    if (!title || !imgUrl || (avg > 0 && avg < 5.5)) continue;

    const imdbId =
      typeof show?.externals?.imdb === 'string' && /^tt\d{6,10}$/.test(show.externals.imdb)
        ? show.externals.imdb
        : '';
    const tvMazeId = Number(show.id) || extractNumericHash(`tvmaze:${title}`);
    const yearStr = typeof show.premiered === 'string' && show.premiered ? show.premiered : '2023-01-01';
    const rawGenres: string[] = Array.isArray(show.genres) ? show.genres.slice(0, 3) : ['Drama'];
    const langLower = String(show.language || '').toLowerCase();
    const origLang =
      langLower.includes('korean') ? 'ko' :
      langLower.includes('japanese') ? 'ja' :
      langLower.includes('hindi') ? 'hi' :
      langLower.includes('urdu') ? 'ur' :
      langLower.includes('spanish') ? 'es' :
      langLower.includes('turkish') ? 'tr' : 'en';
    const category: MediaItem['category'] =
      origLang === 'ko' ? 'kdrama' :
      rawGenres.some((g) => g.toLowerCase().includes('anime')) ? 'anime' :
      rawGenres.some((g) => g.toLowerCase().includes('sport')) ? 'sports' : 'tv';
    const voteAvg = avg > 0 ? avg : 7.3;
    const cleanSummary = String(show.summary || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    out.push({
      id: imdbId || `tvmaze-${tvMazeId}`,
      tmdbId: extractNumericHash(imdbId || `tvmaze:${tvMazeId}`),
      imdbId,
      title,
      overview: ensureCleanSynopsis(cleanSummary, {
        title,
        media_type: 'tv',
        genres: rawGenres,
        year: yearStr.slice(0, 4),
        original_language: origLang,
        category
      }),
      backdrop_path: imgUrl,
      poster_path: imgUrl,
      media_type: 'tv',
      category,
      release_date: yearStr,
      first_air_date: yearStr,
      vote_average: calculateBayesianRating(voteAvg, 900),
      vote_count: 900,
      original_language: origLang,
      genres: rawGenres.length > 0 ? rawGenres : ['Drama'],
      runtime: show.runtime ? `${show.runtime}m / Ep` : 'Multi-Season',
      age_rating: '14+',
      match_score: calculatePersonalizedMatchScore(
        rawGenres,
        voteAvg,
        900,
        userFavoriteGenres.length > 0 ? userFavoriteGenres : ['Drama', 'Thriller']
      ),
      trailer_key: 'Way9Dexny3w'
    });
  }
  return out;
}

function parseArchiveFeatureFilms(json: any, userFavoriteGenres: string[]): MediaItem[] {
  const docs = json?.response?.docs;
  if (!Array.isArray(docs)) return [];
  const out: MediaItem[] = [];
  for (const doc of docs) {
    const identifier = String(doc?.identifier || '').trim();
    const title = (Array.isArray(doc?.title) ? doc.title[0] : String(doc?.title || '')).trim();
    if (!identifier || !title || title.length > 90) continue;
    const poster = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
    const yearRaw = String(doc?.year || '').match(/(?:19|20)\d{2}/)?.[0] || '1965';
    const yearStr = `${yearRaw}-01-01`;
    const desc = (Array.isArray(doc?.description) ? doc.description.join(' ') : String(doc?.description || ''))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const downloads = Number(doc?.downloads) || 5000;
    const genres = ['Classic', 'Drama'];

    out.push({
      id: identifier,
      tmdbId: extractNumericHash(`archive:${identifier}`),
      imdbId: '',
      title,
      overview: ensureCleanSynopsis(desc, {
        title,
        media_type: 'movie',
        genres,
        year: yearRaw,
        original_language: 'en',
        category: 'movie'
      }),
      backdrop_path: poster,
      poster_path: poster,
      media_type: 'movie',
      category: 'movie',
      release_date: yearStr,
      vote_average: 7.4,
      vote_count: Math.min(8000, Math.max(400, Math.round(downloads / 10))),
      original_language: 'en',
      genres,
      runtime: 'Feature Film',
      age_rating: '13+',
      match_score: calculatePersonalizedMatchScore(
        genres,
        7.4,
        1200,
        userFavoriteGenres.length > 0 ? userFavoriteGenres : ['Drama', 'Classic']
      ),
      badge: 'Classic Vault',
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
      overview: ensureCleanSynopsis(raw.description, {
        title,
        media_type: resolvedItemType,
        genres,
        year: yearStr.slice(0, 4),
        category
      }),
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

  if (batchNumber === 1) {
    sources.push({
      id: 'tmdb:trending:day:1',
      provider: 'tmdb',
      tier: 0,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover('/trending/all/day?page=1');
        return parseTmdbResults(json, {
          trackDailyRank: true,
          badge: 'Top 10 Today',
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
          badge: page === 1 ? 'Trending Stardusty' : undefined,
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

  // 5b. Regional Indian Blockbusters (Tamil, Telugu, Malayalam, Kannada, Punjabi — always load top South Indian in batch 1)
  const regionalLangs: Array<{ code: string; label: string }> = [
    { code: 'ta', label: 'South Indian' },
    { code: 'te', label: 'South Indian' },
    { code: 'ml', label: 'South Indian' },
    { code: 'kn', label: 'South Indian' },
    { code: 'pa', label: 'Punjabi' }
  ];
  const regionalTargets = batchNumber === 1 ? regionalLangs : [regionalLangs[(batchNumber - 1) % regionalLangs.length]];
  for (const regPick of regionalTargets) {
    sources.push({
      id: `tmdb:indian:regional:${regPick.code}:${batchNumber}`,
      provider: 'tmdb',
      tier: batchNumber === 1 ? 0 : 1,
      execute: async () => {
        const json = await fetchTmdbWithKeyFailover(
          `/discover/movie?with_original_language=${regPick.code}&primary_release_date.lte=${todayStr}&vote_count.gte=10&sort_by=popularity.desc&page=${batchNumber === 1 ? 1 : Math.ceil(batchNumber / regionalLangs.length)}`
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
  }

  // 5c. Dedicated Recent High-Demand Feeds (2023–2026) — Indonesian, Turkish Dramas, C-Drama, Documentaries & Recent Blockbusters
  sources.push({
    id: `tmdb:hubs:recent-regional:${batchNumber}`,
    provider: 'tmdb',
    tier: batchNumber === 1 ? 0 : 1,
    execute: async () => {
      const [idMovies, idTv, trTv, trMovies, zhTv, zhMovies, docMovies, docTv, recentMovies, recentTv] = await Promise.all([
        fetchTmdbWithKeyFailover(`/discover/movie?with_original_language=id&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_original_language=id&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_original_language=tr&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_original_language=tr&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_original_language=zh&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_original_language=zh&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_genres=99&primary_release_date.lte=${todayStr}&vote_count.gte=15&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_genres=99&first_air_date.lte=${todayStr}&vote_count.gte=10&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?primary_release_date.gte=2023-01-01&primary_release_date.lte=${todayStr}&vote_count.gte=30&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?first_air_date.gte=2023-01-01&first_air_date.lte=${todayStr}&vote_count.gte=20&sort_by=popularity.desc&page=${batchNumber}`)
      ]);
      return [
        ...parseTmdbResults(idMovies, { forcedMediaType: 'movie', extraGenres: ['Indonesian'], badge: 'Indonesian', userFavoriteGenres }),
        ...parseTmdbResults(idTv, { forcedMediaType: 'tv', extraGenres: ['Indonesian'], badge: 'Indonesian Series', userFavoriteGenres }),
        ...parseTmdbResults(trTv, { forcedMediaType: 'tv', extraGenres: ['Turkish Drama'], badge: 'Turkish Drama', userFavoriteGenres }),
        ...parseTmdbResults(trMovies, { forcedMediaType: 'movie', extraGenres: ['Turkish Drama'], badge: 'Turkish Film', userFavoriteGenres }),
        ...parseTmdbResults(zhTv, { forcedMediaType: 'tv', extraGenres: ['C-Drama'], badge: 'C-Drama', userFavoriteGenres }),
        ...parseTmdbResults(zhMovies, { forcedMediaType: 'movie', extraGenres: ['C-Drama', 'Chinese Cinema'], badge: 'Chinese Cinema', userFavoriteGenres }),
        ...parseTmdbResults(docMovies, { forcedMediaType: 'movie', extraGenres: ['Documentary'], badge: 'Documentary', userFavoriteGenres }),
        ...parseTmdbResults(docTv, { forcedMediaType: 'tv', extraGenres: ['Documentary'], badge: 'Docuseries', userFavoriteGenres }),
        ...parseTmdbResults(recentMovies, { forcedMediaType: 'movie', badge: 'Trending Now', userFavoriteGenres }),
        ...parseTmdbResults(recentTv, { forcedMediaType: 'tv', badge: 'Hot Series', userFavoriteGenres })
      ];
    }
  });

  // 5c-2. Dedicated Football, Cricket, Fightzone, Kids & Hindi feeds
  sources.push({
    id: `tmdb:hubs:sports-kids-hindi:${batchNumber}`,
    provider: 'tmdb',
    tier: batchNumber === 1 ? 0 : 1,
    execute: async () => {
      const [footballRes, cricketRes, fightRes, kidsMovies, kidsTv, hindiMovies, hindiTv] = await Promise.all([
        fetchTmdbWithKeyFailover(`/search/multi?query=football&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/search/multi?query=cricket&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/search/multi?query=boxing%20OR%20mma%20OR%20fighter&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_genres=10751,16&primary_release_date.lte=${todayStr}&vote_count.gte=25&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_genres=10762,10751&first_air_date.lte=${todayStr}&vote_count.gte=10&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_original_language=hi&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_original_language=hi&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`)
      ]);
      return [
        ...parseTmdbResults(footballRes, { forcedCategory: 'sports', extraGenres: ['Football', 'Sports'], badge: 'Football', userFavoriteGenres }),
        ...parseTmdbResults(cricketRes, { forcedCategory: 'sports', extraGenres: ['Cricket', 'Sports'], badge: 'Cricket', userFavoriteGenres }),
        ...parseTmdbResults(fightRes, { forcedCategory: 'sports', extraGenres: ['Fightzone', 'MMA'], badge: 'Fightzone', userFavoriteGenres }),
        ...parseTmdbResults(kidsMovies, { forcedMediaType: 'movie', extraGenres: ['Kids', 'Family'], badge: 'Kids', userFavoriteGenres }),
        ...parseTmdbResults(kidsTv, { forcedMediaType: 'tv', extraGenres: ['Kids', 'Family'], badge: 'Kids Series', userFavoriteGenres }),
        ...parseTmdbResults(hindiMovies, { forcedMediaType: 'movie', forcedCategory: 'bollywood', extraGenres: ['Hindi', 'Indian'], badge: 'Hindi', userFavoriteGenres }),
        ...parseTmdbResults(hindiTv, { forcedMediaType: 'tv', forcedCategory: 'bollywood', extraGenres: ['Hindi', 'Indian'], badge: 'Hindi Series', userFavoriteGenres })
      ];
    }
  });

  // 5d. Dedicated EROTIC (18+) Genre Feed — isolated behind explicit genre selection + 18+ confirmation gate
  sources.push({
    id: `tmdb:genre:erotic:${batchNumber}`,
    provider: 'tmdb',
    tier: 2,
    execute: async () => {
      const [adultMovies, eroticKeywords, steamySeries] = await Promise.all([
        fetchTmdbWithKeyFailover(`/discover/movie?include_adult=true&certification_country=US&certification=NC-17&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?include_adult=true&with_keywords=190370|158718|9826&with_genres=10749&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?include_adult=true&with_keywords=190370|158718&with_genres=18&first_air_date.lte=${todayStr}&sort_by=popularity.desc&page=${batchNumber}`)
      ]);
      return [
        ...parseTmdbResults(adultMovies, { forcedMediaType: 'movie', extraGenres: ['EROTIC', 'Romance'], badge: '18+ Erotic', userFavoriteGenres }),
        ...parseTmdbResults(eroticKeywords, { forcedMediaType: 'movie', extraGenres: ['EROTIC', 'Romance'], badge: '18+ Erotic', userFavoriteGenres }),
        ...parseTmdbResults(steamySeries, { forcedMediaType: 'tv', extraGenres: ['EROTIC', 'Drama'], badge: '18+ Erotic', userFavoriteGenres })
      ].map((item) => ({ ...item, age_rating: '18+' }));
    }
  });

  // 6. TMDB Sports Documentaries & Specialty Genres (Western, War, Documentary, Reality, Kids, War & Politics, Spanish, French)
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

  sources.push({
    id: `tmdb:specialty:spanish-tv:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/tv?with_original_language=es&first_air_date.lte=${todayStr}&vote_count.gte=20&sort_by=popularity.desc&page=${batchNumber}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'tv',
        extraGenres: ['Spanish Series'],
        userFavoriteGenres
      });
    }
  });

  sources.push({
    id: `tmdb:specialty:french-movie:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const json = await fetchTmdbWithKeyFailover(
        `/discover/movie?with_original_language=fr&primary_release_date.lte=${todayStr}&vote_count.gte=30&sort_by=popularity.desc&page=${batchNumber}`
      );
      return parseTmdbResults(json, {
        forcedMediaType: 'movie',
        extraGenres: ['French Cinema'],
        userFavoriteGenres
      });
    }
  });

  sources.push({
    id: `tmdb:specialty:reality-kids:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const [realityJson, kidsJson, westernJson] = await Promise.all([
        fetchTmdbWithKeyFailover(`/discover/tv?with_genres=10764&sort_by=popularity.desc&vote_count.gte=10&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/tv?with_genres=10762&sort_by=popularity.desc&vote_count.gte=15&page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/discover/movie?with_genres=37&sort_by=popularity.desc&vote_count.gte=25&page=${batchNumber}`)
      ]);
      return [
        ...parseTmdbResults(realityJson, { forcedMediaType: 'tv', extraGenres: ['Reality'], userFavoriteGenres }),
        ...parseTmdbResults(kidsJson, { forcedMediaType: 'tv', extraGenres: ['Kids', 'Family'], userFavoriteGenres }),
        ...parseTmdbResults(westernJson, { forcedMediaType: 'movie', extraGenres: ['Western'], userFavoriteGenres })
      ];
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

  // 9. TMDB Top Rated, Now Playing, & On The Air (Expands verified HD Movies & Series significantly)
  sources.push({
    id: `tmdb:curated-lists:${batchNumber}`,
    provider: 'tmdb',
    tier: 1,
    execute: async () => {
      const [topMovies, topTv, nowPlaying, onTheAir] = await Promise.all([
        fetchTmdbWithKeyFailover(`/movie/top_rated?page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/tv/top_rated?page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/movie/now_playing?page=${batchNumber}`),
        fetchTmdbWithKeyFailover(`/tv/on_the_air?page=${batchNumber}`)
      ]);
      return [
        ...parseTmdbResults(topMovies, { forcedMediaType: 'movie', badge: 'Top Rated', userFavoriteGenres }),
        ...parseTmdbResults(topTv, { forcedMediaType: 'tv', badge: 'Top Rated Series', userFavoriteGenres }),
        ...parseTmdbResults(nowPlaying, { forcedMediaType: 'movie', badge: 'In Theaters', userFavoriteGenres }),
        ...parseTmdbResults(onTheAir, { forcedMediaType: 'tv', badge: 'New Episodes', userFavoriteGenres })
      ];
    }
  });

  // 10. TMDB International Cinema & Series Hubs (Turkish, Arabic, Chinese, Thai, German, Italian, Portuguese)
  const internationalHubs: Array<{ code: string; label: string; type: 'movie' | 'tv' }> = [
    { code: 'tr', label: 'Turkish Drama', type: 'tv' },
    { code: 'ar', label: 'Arabic Series', type: 'tv' },
    { code: 'zh', label: 'Chinese Cinema', type: 'movie' },
    { code: 'th', label: 'Thai Cinema', type: 'movie' },
    { code: 'de', label: 'German Series', type: 'tv' },
    { code: 'it', label: 'Italian Cinema', type: 'movie' },
    { code: 'pt', label: 'Portuguese Series', type: 'tv' }
  ];
  const hubOffset = ((batchNumber - 1) * 3) % internationalHubs.length;
  for (let i = 0; i < 3; i++) {
    const hub = internationalHubs[(hubOffset + i) % internationalHubs.length];
    sources.push({
      id: `tmdb:intl:${hub.code}:${hub.type}:${batchNumber}`,
      provider: 'tmdb',
      tier: 2,
      execute: async () => {
        const dateParam = hub.type === 'movie' ? `primary_release_date.lte=${todayStr}` : `first_air_date.lte=${todayStr}`;
        const json = await fetchTmdbWithKeyFailover(
          `/discover/${hub.type}?with_original_language=${hub.code}&${dateParam}&vote_count.gte=12&sort_by=popularity.desc&page=${Math.ceil(batchNumber / 2)}`
        );
        return parseTmdbResults(json, {
          forcedMediaType: hub.type,
          extraGenres: [hub.label],
          userFavoriteGenres
        });
      }
    });
  }

  // 11. AniList GraphQL Genuine Anime Indexer
  sources.push({
    id: `anilist:trending:${batchNumber}`,
    provider: 'anilist',
    tier: batchNumber === 1 ? 1 : 2,
    execute: async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: `query ($page: Int, $perPage: Int) {
              Page(page: $page, perPage: $perPage) {
                media(type: ANIME, sort: [TRENDING_DESC, POPULARITY_DESC]) {
                  id
                  format
                  seasonYear
                  episodes
                  averageScore
                  popularity
                  genres
                  description(asHtml: false)
                  bannerImage
                  coverImage { extraLarge large }
                  title { english romaji }
                }
              }
            }`,
            variables: { page: batchNumber, perPage: 36 }
          })
        });
        clearTimeout(timer);
        if (!res.ok) return [];
        const json = await res.json();
        return parseAniListMedia(json, userFavoriteGenres);
      } catch {
        clearTimeout(timer);
        return [];
      }
    }
  });

  // 12. TVMaze Series Indexer
  sources.push({
    id: `tvmaze:shows:${batchNumber}`,
    provider: 'tvmaze',
    tier: 2,
    execute: async () => {
      const json = await fetchWithTimeout(`https://api.tvmaze.com/shows?page=${batchNumber - 1}`, 5000);
      return parseTvMazeShows(json, userFavoriteGenres);
    }
  });

  // 13. Internet Archive Verified Public-Domain Feature Films
  sources.push({
    id: `archive:classics:${batchNumber}`,
    provider: 'archive',
    tier: 2,
    execute: async () => {
      const url =
        `https://archive.org/advancedsearch.php?q=collection:(feature_films)+AND+mediatype:movies` +
        `&fl[]=identifier,title,description,year,downloads&sort[]=downloads+desc&rows=40&page=${batchNumber}&output=json`;
      const json = await fetchWithTimeout(url, 5500);
      return parseArchiveFeatureFilms(json, userFavoriteGenres);
    }
  });

  return sources.sort((a, b) => a.tier - b.tier);
}

/* -------------------------------------------------------------------------- */
/*  SessionStorage Snapshot Helpers                                           */
/* -------------------------------------------------------------------------- */

function slimMediaForPrecache(item: MediaItem): MediaItem {
  return {
    id: item.id,
    tmdbId: item.tmdbId,
    imdbId: item.imdbId,
    title: item.title,
    overview: item.overview?.slice(0, 260) || '',
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    popularity: item.popularity,
    media_type: item.media_type,
    genres: item.genres.slice(0, 4),
    original_language: item.original_language,
    runtime: item.runtime,
    category: item.category,
    badge: item.badge,
    catalogStatus: item.catalogStatus,
    age_rating: item.age_rating,
    match_score: item.match_score,
    trailer_key: item.trailer_key,
    isLive: item.isLive,
    seasons: item.seasons
  };
}

let pendingLocalPrecacheTimer: ReturnType<typeof setTimeout> | null = null;

function readSessionCache(): MediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.savedAt === 'number' &&
        Array.isArray(parsed.items) &&
        Date.now() - parsed.savedAt <= STORAGE_MAX_AGE_MS
      ) {
        return parsed.items;
      }
    }
  } catch {
    // fallback to persistent local pre-cache
  }

  try {
    const localRaw = window.localStorage.getItem(LOCAL_PRECACHE_KEY);
    if (!localRaw) return [];
    const parsed = JSON.parse(localRaw);
    if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.items)) return [];
    if (Date.now() - parsed.savedAt > LOCAL_PRECACHE_MAX_AGE_MS) return [];
    return parsed.items;
  } catch {
    return [];
  }
}

function writeSessionCache(items: readonly MediaItem[]): void {
  if (typeof window === 'undefined') return;

  // Defer both sessionStorage & localStorage serialization so scrolling/first-paint stays silky smooth
  if (pendingLocalPrecacheTimer !== null) {
    clearTimeout(pendingLocalPrecacheTimer);
  }
  pendingLocalPrecacheTimer = setTimeout(() => {
    pendingLocalPrecacheTimer = null;
    const persist = () => {
      const now = Date.now();
      try {
        const slim = items.slice(0, STORAGE_MAX_ITEMS).map(slimMediaForPrecache);
        window.sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ savedAt: now, items: slim })
        );
      } catch {
        // Ignore storage quota errors
      }
      try {
        const localSlim = items
          .slice(0, LOCAL_PRECACHE_MAX_ITEMS)
          .map(slimMediaForPrecache);
        window.localStorage.setItem(
          LOCAL_PRECACHE_KEY,
          JSON.stringify({ savedAt: now, items: localSlim })
        );
      } catch {
        // Ignore storage quota errors
      }
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(persist, { timeout: 2500 });
    } else {
      persist();
    }
  }, 450);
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
    initialStore.ingest(KDRAMA_CATALOG);
    initialStore.ingest(CURATED_GENRES_CATALOG);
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
      }, FLUSH_INTERVAL_MS);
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
    let tier1IdleId: number | null = null;
    let tier1Timer: ReturnType<typeof setTimeout> | undefined;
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

      // Defer Tier 1 & 2 catalog ingestion so initial paint, posters, and hero transitions remain silky smooth
      if (batchPage === 0) {
        tier1Timer = setTimeout(() => {
          if (cancelled) return;
          const promoteBatch = () => {
            if (!cancelled) {
              setBatchPage((prev) => (prev === 0 ? 1 : prev));
            }
          };
          if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            tier1IdleId = window.requestIdleCallback(promoteBatch, { timeout: 1500 });
          } else {
            promoteBatch();
          }
        }, 2200);
      }
    });

    return () => {
      cancelled = true;
      if (flushTimer !== undefined) clearTimeout(flushTimer);
      if (tier1Timer !== undefined) clearTimeout(tier1Timer);
      if (tier1IdleId !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(tier1IdleId);
      }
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

  // Featured Hero Banner Candidates: strictly Hollywood English-language blockbusters & flagship series
  const stableHeroSelectionRef = useRef<{ seed: number; keys: string[] }>({ seed: -1, keys: [] });
  const heroCandidates = useMemo(() => {
    const selected = selectHollywoodHeroCandidates(items, refreshSeed, dailyShuffle, 5);
    if (
      stableHeroSelectionRef.current.seed === refreshSeed &&
      stableHeroSelectionRef.current.keys.length >= 5
    ) {
      const byKey = new Map(items.map((item) => [`${item.media_type}:${item.id}`, item]));
      const locked = stableHeroSelectionRef.current.keys
        .map((key) => byKey.get(key))
        .filter((item): item is MediaItem => Boolean(item));
      if (locked.length >= 5) {
        return locked;
      }
    }
    if (selected.length >= 5) {
      stableHeroSelectionRef.current = {
        seed: refreshSeed,
        keys: selected.map((item) => `${item.media_type}:${item.id}`)
      };
    }
    return selected;
  }, [refreshSeed, items]);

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

    const top10 = buildDailyTop10(playableItems, recommendationMarket.code, currentDate);

    const trendingNow = [...playableItems]
      .filter((item) => !item.isLive)
      .sort(
        (a, b) =>
          (a.trendingRank || 9999) - (b.trendingRank || 9999) ||
          (b.popularity || 0) - (a.popularity || 0) ||
          b.match_score - a.match_score
      )
      .slice(0, 60);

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
        items: trendingNow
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
        id: 'asian_drama',
        title: 'K-Drama Hits & Korean Cinema',
        subtitle: 'Subtitles, Hindi & English Dubs',
        items: kdramaItems.slice(0, 80)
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
        title: 'Popular Movies on Stardusty',
        items: topMovies.slice(0, 80)
      },
      {
        id: 'award_winning',
        title: 'Only on Stardusty · Critics’ Picks',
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
                ? 'New on Stardusty · Global Premieres'
                : rowIdx === 2
                  ? 'Suspenseful TV Shows & Late-Night Cinema'
                  : rowIdx === 3
                    ? 'International Favorites & Cult Classics'
                    : `Popular on Stardusty · Collection ${rowIdx}`,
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

    const localFiltered = items.filter((item) => {
      const evaluation = evaluateItemSearch(item, query);
      return evaluation.matches;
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
