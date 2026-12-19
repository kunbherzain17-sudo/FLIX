import type { MediaItem } from '../types/media';
import {
  hasExplicit4KBadge,
  isConfirmed4K,
  isConfirmedNon4K,
} from './fourKRegistry';

const NON_HOLLYWOOD_CATEGORIES = new Set([
  'bollywood',
  'pakistani',
  'anime',
  'kdrama',
  'indian_serial',
  'sports',
  'livetv',
]);

const NON_HOLLYWOOD_GENRES = new Set([
  'bollywood',
  'pakistani',
  'pakistani drama',
  'k-drama',
  'kdrama',
  'anime',
  'indian serial',
  'indian drama',
  'sports',
  'sport',
  'live tv',
  'livetv',
]);

const ALLOWED_HERO_COUNTRIES = new Set(['US', 'GB', 'UK', 'CA', 'AU', 'NZ', 'IE']);

export function isHollywoodHeroCandidate(item: MediaItem): boolean {
  if (!item || item.isLive || item.catalogStatus === 'coming-soon') {
    return false;
  }

  const backdrop = String(item.backdrop_path || '').trim();
  if (!backdrop || backdrop.includes('images.unsplash.com')) {
    return false;
  }

  const category = String(item.category || '').trim().toLowerCase();
  if (category && NON_HOLLYWOOD_CATEGORIES.has(category)) {
    return false;
  }

  if (
    Array.isArray(item.genres) &&
    item.genres.some((genre) => NON_HOLLYWOOD_GENRES.has(String(genre || '').trim().toLowerCase()))
  ) {
    return false;
  }

  const country = String(item.channelCountry || '').trim().toUpperCase();
  if (country && !ALLOWED_HERO_COUNTRIES.has(country)) {
    return false;
  }

  const origLang = String(item.original_language || '').trim().toLowerCase();
  if (origLang && origLang !== 'en') {
    return false;
  }

  if (
    Array.isArray(item.recommendationMarkets) &&
    item.recommendationMarkets.length > 0 &&
    origLang !== 'en' &&
    !item.recommendationMarkets.includes('GLOBAL') &&
    !item.recommendationMarkets.includes('US')
  ) {
    return false;
  }

  return true;
}

function getHeroPopularityScore(item: MediaItem): number {
  const yearMatch = String(item.release_date || item.first_air_date || '').match(/(?:19|20)\d{2}/);
  const year = yearMatch ? Number(yearMatch[0]) : 0;
  const recencyBonus = year >= 2025 ? 240 : year >= 2023 ? 160 : year >= 2020 ? 80 : year > 0 && year < 2015 ? -180 : 0;
  const distinctBackdropBonus =
    item.backdrop_path && item.poster_path && item.backdrop_path !== item.poster_path ? 90 : 0;
  const base = item.popularity || item.vote_average * Math.log10((item.vote_count || 0) + 10);
  return base + recencyBonus + distinctBackdropBonus;
}

function hasValidBackdrop(item: MediaItem): boolean {
  const backdrop = String(item.backdrop_path || '').trim();
  return Boolean(backdrop && !backdrop.includes('images.unsplash.com'));
}

export function selectHollywoodHeroCandidates(
  items: readonly MediaItem[],
  seed: number,
  shuffleFn: <T>(candidates: readonly T[], seedValue: number, salt: string) => T[],
  limit = 5
): MediaItem[] {
  const uniqueMap = new Map<string, MediaItem>();
  for (const item of items) {
    if (!isHollywoodHeroCandidate(item)) continue;
    const key = `${item.media_type}:${item.id}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, item);
    }
  }

  const eligible = Array.from(uniqueMap.values()).sort(
    (left, right) =>
      getHeroPopularityScore(right) - getHeroPopularityScore(left) ||
      right.match_score - left.match_score
  );

  if (eligible.length === 0) return [];

  const premierPool = eligible.filter((item) => item.match_score >= 94).slice(0, 20);
  const basePool = premierPool.length >= limit ? premierPool : eligible.slice(0, 20);
  return shuffleFn(basePool, seed, 'featured-hollywood').slice(0, limit);
}

export function buildTabHeroCandidates(
  tab: string,
  viewItems: readonly MediaItem[],
  homeHeroCandidates: readonly MediaItem[],
  seed: number,
  shuffleFn: <T>(candidates: readonly T[], seedValue: number, salt: string) => T[],
  limit = 5
): MediaItem[] {
  if (tab === 'home') {
    return [...homeHeroCandidates];
  }

  const eligible = viewItems.filter(
    (item) => item && !item.isLive && item.catalogStatus !== 'coming-soon' && hasValidBackdrop(item)
  );

  const pickShuffled = (
    candidates: MediaItem[],
    salt: string,
    preferDistinctBackdrop = true
  ): MediaItem[] => {
    const deduped: MediaItem[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      const key = `${item.media_type}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }
    const ordered = [...deduped].sort((a, b) => {
      if (preferDistinctBackdrop) {
        const aDistinct = a.backdrop_path !== a.poster_path ? 1 : 0;
        const bDistinct = b.backdrop_path !== b.poster_path ? 1 : 0;
        if (bDistinct !== aDistinct) return bDistinct - aDistinct;
      }
      return getHeroPopularityScore(b) - getHeroPopularityScore(a);
    });
    const topSlice = ordered.slice(0, 16);
    const picked = shuffleFn(topSlice, seed, salt).slice(0, limit);
    return picked.length > 0 ? picked : [...homeHeroCandidates];
  };

  const isAnime = (i: MediaItem) =>
    i.category === 'anime' ||
    i.genres.includes('Anime') ||
    (i.original_language === 'ja' && i.genres.some((g) => g.toLowerCase().includes('animation')));

  if (tab === 'movies') {
    const pool = eligible.filter((i) => i.media_type === 'movie' && !isAnime(i));
    const hollywood = pool.filter(isHollywoodHeroCandidate);
    return pickShuffled(hollywood.length >= limit ? hollywood : pool, 'hero-movies');
  }

  if (tab === 'tv') {
    const pool = eligible.filter(
      (i) =>
        i.media_type === 'tv' &&
        !isAnime(i) &&
        !i.genres.some((g) => /^(reality|kids)$/i.test(g))
    );
    const hollywood = pool.filter(isHollywoodHeroCandidate);
    return pickShuffled(hollywood.length >= limit ? hollywood : pool, 'hero-tv');
  }

  if (tab === '4k') {
    const pool = eligible.filter((i) => {
      const lookupId = i.tmdbId || i.id;
      if (isConfirmedNon4K(i.media_type, lookupId)) return false;
      if (typeof i.maxAvailableHeight === 'number' && i.maxAvailableHeight > 0 && i.maxAvailableHeight < 2000) {
        return false;
      }
      return isConfirmed4K(i.media_type, lookupId) || hasExplicit4KBadge(i);
    });
    return pickShuffled(pool.length > 0 ? pool : eligible, 'hero-4k');
  }

  if (tab === 'bollywood') {
    const pool = eligible.filter(
      (i) =>
        i.category === 'bollywood' ||
        i.genres.some((g) => ['Bollywood', 'Indian Drama', 'South Indian', 'Punjabi'].includes(g))
    );
    return pickShuffled(pool, 'hero-bollywood');
  }

  if (tab === 'pakistani') {
    const pool = eligible.filter(
      (i) =>
        i.category === 'pakistani' ||
        i.genres.some((g) => g.toLowerCase().includes('pakistani')) ||
        i.original_language === 'ur'
    );
    return pickShuffled(pool, 'hero-pakistani', false);
  }

  if (tab === 'sports') {
    const pool = eligible.filter(
      (i) =>
        i.category === 'sports' ||
        i.genres.some((g) => ['Sports', 'Sport', 'Cricket', 'Football', 'MMA'].includes(g))
    );
    return pickShuffled(pool, 'hero-sports');
  }

  if (tab === 'anime') {
    const pool = eligible.filter(isAnime);
    return pickShuffled(pool, 'hero-anime');
  }

  if (tab === 'kdrama') {
    const scripted = eligible.filter(
      (i) =>
        (i.category === 'kdrama' || i.genres.includes('K-Drama') || i.original_language === 'ko') &&
        !i.genres.includes('Reality')
    );
    const pool =
      scripted.length > 0
        ? scripted
        : eligible.filter((i) => i.category === 'kdrama' || i.genres.includes('K-Drama'));
    return pickShuffled(pool, 'hero-kdrama');
  }

  if (tab === 'popular') {
    const recent = eligible.filter((i) => {
      const yr = Number(String(i.release_date || i.first_air_date || '').slice(0, 4)) || 0;
      return yr >= 2025 || i.catalogStatus === 'new-episode';
    });
    return pickShuffled(recent.length >= limit ? recent : eligible, 'hero-popular');
  }

  return [...homeHeroCandidates];
}

