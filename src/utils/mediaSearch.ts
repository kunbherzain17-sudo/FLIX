import { MediaItem } from '../types/media';

export function normalizeSearchText(value: string): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function areSearchTitlesEquivalent(left: string, right: string): boolean {
  const normalizedLeft = normalizeSearchText(left);
  const normalizedRight = normalizeSearchText(right);
  return normalizedLeft.length > 0 && normalizedLeft === normalizedRight;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const current = Math.min(
        row[j] + 1,        // deletion
        prev + 1,          // insertion
        row[j - 1] + cost  // substitution
      );
      row[j - 1] = prev;
      prev = current;
    }
    row[b.length] = prev;
  }
  return row[b.length];
}

export function isFuzzyWordMatch(targetWord: string, queryWord: string): boolean {
  if (!targetWord || !queryWord) return false;
  if (targetWord === queryWord) return true;
  if (targetWord.startsWith(queryWord)) return true;

  // Prefix match for 3+ letters
  if (queryWord.length >= 3 && targetWord.startsWith(queryWord)) return true;

  // Typo tolerance: 1 edit for 4-6 chars, 2 edits for 7+ chars
  if (queryWord.length >= 4 && Math.abs(targetWord.length - queryWord.length) <= 2) {
    const dist = levenshteinDistance(targetWord, queryWord);
    const maxAllowed = queryWord.length >= 7 ? 2 : 1;
    if (dist <= maxAllowed) return true;
  }

  return false;
}

function expandTitleNumerals(text: string): string {
  return text
    .replace(/\bpart\s+two\b/g, '2')
    .replace(/\bpart\s+three\b/g, '3')
    .replace(/\bpart\s+four\b/g, '4')
    .replace(/\bpart\s+one\b/g, '1')
    .replace(/\bchapter\s+two\b/g, '2')
    .replace(/\bchapter\s+three\b/g, '3')
    .replace(/\bchapter\s+four\b/g, '4')
    .replace(/\bchapter\s+one\b/g, '1')
    .replace(/\bii\b/g, '2')
    .replace(/\biii\b/g, '3')
    .replace(/\biv\b/g, '4')
    .replace(/\bv\b/g, '5');
}

export function getSearchTitleRelevance(title: string, query: string): number {
  const normalizedTitle = normalizeSearchText(title);
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedTitle || !normalizedQuery) return 0;

  // Exact match
  if (normalizedTitle === normalizedQuery) return 1000;

  // Title starts with query
  if (normalizedTitle.startsWith(`${normalizedQuery} `)) return 900;

  // Query as whole word inside title
  if (` ${normalizedTitle} `.includes(` ${normalizedQuery} `)) return 800;

  // Query as continuous substring
  if (normalizedTitle.includes(normalizedQuery)) return 700;

  // Numeral expansion comparison (e.g. "Dune: Part Two" with "dune 2")
  const numTitle = expandTitleNumerals(normalizedTitle);
  const numQuery = expandTitleNumerals(normalizedQuery);
  if (numTitle === numQuery) return 920;
  if (` ${numTitle} `.includes(` ${numQuery} `)) return 780;
  if (numTitle.includes(numQuery)) return 680;

  // Acronym match: e.g. "kgf" matching "k g f"
  const collapsedTitleWords = normalizedTitle
    .split(/\s+/)
    .map((w) => w[0])
    .join('');
  if (collapsedTitleWords.startsWith(normalizedQuery.replace(/\s+/g, ''))) return 750;
  const rawCollapsedTitle = normalizedTitle.replace(/\s+/g, '');
  const rawCollapsedQuery = normalizedQuery.replace(/\s+/g, '');
  if (rawCollapsedTitle.includes(rawCollapsedQuery)) return 720;

  // Word token containment
  const titleWords = new Set(normalizedTitle.split(/\s+/));
  const queryWords = normalizedQuery.split(/\s+/);
  if (queryWords.every((word) => titleWords.has(word))) return 600;

  // Fuzzy match on title words
  const titleWordArray = Array.from(titleWords);
  const matchedWords = queryWords.filter((qw) =>
    titleWordArray.some((tw) => isFuzzyWordMatch(tw, qw))
  );

  if (matchedWords.length === queryWords.length) {
    return 520;
  }
  if (matchedWords.length > 0 && matchedWords.length >= Math.ceil(queryWords.length / 2)) {
    return 300 + matchedWords.length * 50;
  }

  return 0;
}

export function rankSearchResults<T extends {
  title: string;
  vote_count: number;
  vote_average: number;
}>(items: readonly T[], query: string): T[] {
  return [...items].sort(
    (left, right) =>
      getSearchTitleRelevance(right.title, query) -
        getSearchTitleRelevance(left.title, query) ||
      right.vote_count - left.vote_count ||
      right.vote_average - left.vote_average
  );
}

const COMMON_SEARCH_NOISE = new Set([
  'movie',
  'movies',
  'series',
  'film',
  'films',
  'show',
  'shows',
  'episode',
  'episodes',
  'season',
  'seasons',
  'watch',
  'online',
  'stream',
  'full',
  'free',
  'hd',
  '4k'
]);

export interface ItemSearchMatch {
  matches: boolean;
  score: number;
}

export function evaluateItemSearch(item: MediaItem, query: string): ItemSearchMatch {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) {
    return { matches: true, score: 0 };
  }

  const normalizedQuery = normalizeSearchText(query);
  const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) {
    return { matches: true, score: 0 };
  }

  // Meaningful tokens ignoring generic noise words like "movie", "season", "watch"
  const significantTokens = queryTokens.filter(
    (t) => queryTokens.length <= 1 || !COMMON_SEARCH_NOISE.has(t)
  );
  const effectiveTokens = significantTokens.length > 0 ? significantTokens : queryTokens;

  // 1. Direct title relevance
  const titleRelevance = getSearchTitleRelevance(item.title, query);
  if (titleRelevance > 0) {
    return { matches: true, score: titleRelevance };
  }

  // 2. Multi-field haystack construction
  const castList = (item.cast || []).map(normalizeSearchText);
  const director = normalizeSearchText(item.director || '');
  const genres = item.genres.map(normalizeSearchText);
  const overview = normalizeSearchText(item.overview || '');
  const country = normalizeSearchText(item.channelCountry || '');

  // Check Cast (e.g. "Shah Rukh Khan", "Cillian Murphy", "Fawad Khan")
  const castMatched = castList.some((actor) => {
    if (actor.includes(normalizedQuery)) return true;
    const actorWords = actor.split(/\s+/);
    return effectiveTokens.every((token) =>
      actorWords.some((aw) => isFuzzyWordMatch(aw, token))
    );
  });
  if (castMatched) {
    return { matches: true, score: 650 };
  }

  // Check Director (e.g. "Christopher Nolan", "Rajamouli")
  if (director) {
    if (director.includes(normalizedQuery)) {
      return { matches: true, score: 620 };
    }
    const directorWords = director.split(/\s+/);
    const directorMatched = effectiveTokens.every((token) =>
      directorWords.some((dw) => isFuzzyWordMatch(dw, token))
    );
    if (directorMatched) {
      return { matches: true, score: 600 };
    }
  }

  // Check Genres
  if (genres.some((g) => g.includes(normalizedQuery) || effectiveTokens.some((t) => g.includes(t)))) {
    return { matches: true, score: 400 };
  }

  // Check Country (e.g. "Pakistani", "Indian", "Korean")
  if (country && (country.includes(normalizedQuery) || effectiveTokens.some((t) => country.includes(t)))) {
    return { matches: true, score: 380 };
  }

  // Check Overview / Plot
  if (overview && (overview.includes(normalizedQuery) || effectiveTokens.every((t) => overview.includes(t)))) {
    return { matches: true, score: 250 };
  }

  // Check collective token presence across ALL metadata fields
  const allHaystackWords = [
    normalizeSearchText(item.title),
    ...castList,
    director,
    ...genres,
    overview
  ]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);

  const matchedTokensCount = effectiveTokens.filter((token) =>
    allHaystackWords.some((hw) => isFuzzyWordMatch(hw, token))
  ).length;

  if (matchedTokensCount === effectiveTokens.length) {
    return { matches: true, score: 300 };
  }

  return { matches: false, score: 0 };
}
