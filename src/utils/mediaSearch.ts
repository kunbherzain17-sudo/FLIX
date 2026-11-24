function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function areSearchTitlesEquivalent(left: string, right: string): boolean {
  const normalizedLeft = normalizeSearchText(left);
  return normalizedLeft.length > 0 && normalizedLeft === normalizeSearchText(right);
}

export function getSearchTitleRelevance(title: string, query: string): number {
  const normalizedTitle = normalizeSearchText(title);
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedTitle || !normalizedQuery) return 0;

  if (normalizedTitle === normalizedQuery) return 1000;
  if (normalizedTitle.startsWith(`${normalizedQuery} `)) return 900;
  if (` ${normalizedTitle} `.includes(` ${normalizedQuery} `)) return 800;
  if (normalizedTitle.includes(normalizedQuery)) return 700;

  const titleWords = new Set(normalizedTitle.split(/\s+/));
  const queryWords = normalizedQuery.split(/\s+/);
  return queryWords.every((word) => titleWords.has(word)) ? 600 : 0;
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
