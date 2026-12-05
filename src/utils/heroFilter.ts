import type { MediaItem } from '../types/media';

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
  return item.popularity || item.vote_average * Math.log10((item.vote_count || 0) + 10);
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

  const premierPool = eligible.filter((item) => item.match_score >= 95).slice(0, 25);
  const basePool = premierPool.length >= limit ? premierPool : eligible.slice(0, 25);
  return shuffleFn(basePool, seed, 'featured-hollywood').slice(0, limit);
}
