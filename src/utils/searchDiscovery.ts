import { MediaItem } from '../types/media';
import { getSearchTitleRelevance, evaluateItemSearch } from './mediaSearch';

export type SearchSortMode = 'relevance' | 'top_rated' | 'newest' | 'popular';

export type SearchTypeFilter =
  | 'all'
  | 'movie'
  | 'tv'
  | 'sports'
  | 'anime'
  | 'kdrama'
  | 'bollywood'
  | 'pakistani';

export const SWEETFOX_SEARCH_GENRES: ReadonlyArray<string> = [
  'Any genre',
  'Action',
  'Comedy',
  'Drama',
  'Horror',
  'Sci-Fi',
  'Romance',
  'Crime',
  'Animation',
  'Fantasy',
  'Thriller',
  'Mystery',
  'Documentary'
];

export interface SearchFilterOptions {
  query?: string;
  typeFilter?: SearchTypeFilter;
  genreFilter?: string;
  sort?: SearchSortMode;
}

export function normalizeRecentSearches(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 50);
    const lower = trimmed.toLowerCase();
    if (!trimmed || seen.has(lower)) continue;
    seen.add(lower);
    valid.push(trimmed);
    if (valid.length >= 10) break;
  }

  return valid;
}

export function addRecentSearchTerm(existing: readonly string[], term: string): string[] {
  const trimmed = term.trim().slice(0, 50);
  if (!trimmed) return [...existing];
  const lower = trimmed.toLowerCase();
  const filtered = existing.filter((item) => item.toLowerCase() !== lower);
  return [trimmed, ...filtered].slice(0, 8);
}

function getSearchPopularity(item: MediaItem): number {
  return item.popularity || item.vote_average * Math.log10((item.vote_count || 1) + 10);
}

export function filterAndSortSearchItems(
  items: readonly MediaItem[],
  options: SearchFilterOptions
): MediaItem[] {
  const { query = '', typeFilter = 'all', genreFilter = 'Any genre', sort = 'relevance' } = options;
  const cleanQuery = query.trim().toLowerCase();

  let results = items.filter((item) => {
    if (item.isLive) return false;
    if (!cleanQuery && item.catalogStatus === 'coming-soon') return false;

    // Type filter
    if (typeFilter === 'movie' && item.media_type !== 'movie') return false;
    if (typeFilter === 'tv' && item.media_type !== 'tv') return false;
    if (typeFilter === 'sports' && item.category !== 'sports' && !item.genres.includes('Sports')) return false;
    if (typeFilter === 'anime' && item.category !== 'anime' && !item.genres.includes('Anime')) return false;
    if (typeFilter === 'kdrama' && item.category !== 'kdrama' && !item.genres.includes('K-Drama')) return false;
    if (typeFilter === 'bollywood' && item.category !== 'bollywood' && !item.genres.some((g) => ['Bollywood', 'Indian Drama', 'South Indian'].includes(g))) return false;
    if (typeFilter === 'pakistani' && item.category !== 'pakistani' && item.channelCountry !== 'PK') return false;

    // Genre filter
    if (genreFilter && genreFilter !== 'Any genre') {
      const hasGenre = item.genres.some((g) => g.toLowerCase() === genreFilter.toLowerCase());
      if (!hasGenre) return false;
    }

    // Query match with fuzzy multi-field evaluation
    if (cleanQuery) {
      const evaluation = evaluateItemSearch(item, cleanQuery);
      return evaluation.matches;
    }

    return true;
  });

  // Sort
  if (sort === 'relevance' && cleanQuery) {
    results = [...results].sort((a, b) => {
      const scoreA = evaluateItemSearch(a, cleanQuery).score;
      const scoreB = evaluateItemSearch(b, cleanQuery).score;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return getSearchPopularity(b) - getSearchPopularity(a);
    });
  } else if (sort === 'top_rated') {
    results = [...results].sort((a, b) => b.vote_average - a.vote_average || b.vote_count - a.vote_count);
  } else if (sort === 'newest') {
    results = [...results].sort((a, b) => {
      const dateA = a.release_date || a.first_air_date || '';
      const dateB = b.release_date || b.first_air_date || '';
      return dateB.localeCompare(dateA);
    });
  } else {
    // 'popular' or default
    results = [...results].sort((a, b) => getSearchPopularity(b) - getSearchPopularity(a));
  }

  return results;
}
