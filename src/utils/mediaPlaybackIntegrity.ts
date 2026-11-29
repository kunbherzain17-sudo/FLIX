export interface HlsVariant {
  height: number;
  width: number;
  bandwidth: number;
  url: string;
}

function normalizeIdentityText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchesTitleTokens(candidate: string, titleVariants: string[]): boolean {
  const candidateWords = new Set(normalizeIdentityText(candidate).split(/\s+/).filter(Boolean));
  return titleVariants.some((title) => {
    const words = normalizeIdentityText(title).split(/\s+/).filter((word) => word.length > 1);
    return words.length > 0 && words.every((word) => candidateWords.has(word));
  });
}

export function hasExactEpisodeLabel(candidate: string, season: number, episode: number): boolean {
  const normalized = normalizeIdentityText(candidate);
  const seasonEpisodePairs = Array.from(
    normalized.matchAll(/\b(?:s|season)\s*0*(\d+)\s*(?:e|ep|episode)\s*0*(\d+)\b/g)
  ).map((match) => ({ season: Number(match[1]), episode: Number(match[2]) }));
  if (seasonEpisodePairs.length > 0) {
    return seasonEpisodePairs.some((pair) => pair.season === season && pair.episode === episode);
  }

  const episodeNumbers = Array.from(
    normalized.matchAll(/\b(?:episode|ep)\s*#?\s*0*(\d+)\b/g)
  ).map((match) => Number(match[1]));
  const seasonNumbers = Array.from(normalized.matchAll(/\bseason\s*0*(\d+)\b/g)).map((match) =>
    Number(match[1])
  );
  return (
    episodeNumbers.includes(episode) &&
    (seasonNumbers.length === 0 || seasonNumbers.includes(season))
  );
}

export function containsExactYear(candidate: string, year: string | undefined): boolean {
  if (!year || !/^\d{4}$/.test(year)) return false;
  return new RegExp(`\\b${year}\\b`).test(candidate);
}

export function getDistinctHlsVariants(variants: HlsVariant[]): HlsVariant[] {
  const byHeight = new Map<number, HlsVariant>();
  const seenUrls = new Set<string>();
  for (const variant of variants) {
    if (
      !variant.url ||
      !/^https?:\/\//i.test(variant.url) ||
      !Number.isFinite(variant.height) ||
      variant.height <= 0 ||
      seenUrls.has(variant.url)
    ) {
      continue;
    }
    if (!byHeight.has(variant.height)) {
      byHeight.set(variant.height, variant);
      seenUrls.add(variant.url);
    }
  }
  return Array.from(byHeight.values()).sort((a, b) => b.height - a.height);
}
