import { MediaItem } from '../types/media';

export function normalizeMediaIdentityTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function getMediaTitleYearKey(item: MediaItem): string {
  const title = normalizeMediaIdentityTitle(item.title);
  if (!title) return '';
  const date = item.release_date || item.first_air_date || '';
  const year = /^(\d{4})/.exec(date)?.[1] || '';
  return `${item.media_type}|${title}|${year}`;
}

export function hasRealTmdbId(item: MediaItem): boolean {
  return item.tmdbId > 0 && item.tmdbId < 90000000;
}

export function hasGenuineImdbId(item: MediaItem): boolean {
  const id = item.imdbId?.trim();
  return Boolean(
    id &&
      /^tt\d{6,10}$/.test(id) &&
      id !== `tt${item.tmdbId}` &&
      !/^tt9\d{7,}$/.test(id)
  );
}

export function hasConflictingTrustedMediaIds(left: MediaItem, right: MediaItem): boolean {
  return (
    (hasRealTmdbId(left) && hasRealTmdbId(right) && left.tmdbId !== right.tmdbId) ||
    (hasGenuineImdbId(left) &&
      hasGenuineImdbId(right) &&
      left.imdbId.trim() !== right.imdbId.trim())
  );
}

export function hasSameTrustedMediaId(left: MediaItem, right: MediaItem): boolean {
  if (hasConflictingTrustedMediaIds(left, right)) return false;
  return (
    (hasRealTmdbId(left) && hasRealTmdbId(right) && left.tmdbId === right.tmdbId) ||
    (hasGenuineImdbId(left) &&
      hasGenuineImdbId(right) &&
      left.imdbId.trim() === right.imdbId.trim())
  );
}

export function canMergeMediaByTitle(existing: MediaItem, incoming: MediaItem): boolean {
  const existingKey = getMediaTitleYearKey(existing);
  if (!existingKey || existingKey !== getMediaTitleYearKey(incoming)) {
    return false;
  }
  if (hasConflictingTrustedMediaIds(existing, incoming)) return false;
  return !(
    existing.original_language &&
    incoming.original_language &&
    existing.original_language !== incoming.original_language
  );
}
