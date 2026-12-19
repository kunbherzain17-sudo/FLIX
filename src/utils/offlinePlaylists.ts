import { OfflineDownloadRecord } from './offlineLibrary';

export interface OfflinePlaylistGroup {
  id: string;
  kind: 'tv' | 'movie_collection';
  title: string;
  poster_path: string;
  backdrop_path: string;
  items: OfflineDownloadRecord[];
  totalSizeBytes: number;
  updatedAt: number;
  itemCount: number;
}

export interface OfflineLibraryGrouping {
  playlists: OfflinePlaylistGroup[];
  standalone: OfflineDownloadRecord[];
}

/**
 * Normalizes a movie title to detect multi-part franchises/parts such as:
 * - "Dune: Part One" / "Dune: Part Two"
 * - "Kill Bill: Vol. 1" / "Kill Bill: Vol. 2"
 * - "Spider-Man: Across the Spider-Verse - Part 1"
 * - "Harry Potter and the Deathly Hallows: Part 1"
 * - "John Wick: Chapter 4"
 * - "Wicked - Part II"
 */
export function extractMultiPartBaseTitle(rawTitle: string): string | null {
  const title = String(rawTitle || '').trim();
  if (!title) return null;

  const patterns = [
    // ": Part 1", "- Part Two", "Part II", "Pt. 1"
    /\s*(?:[:\-–—]\s*|\s+)(?:part|pt\.?)\s*(?:\d+|one|two|three|four|five|six|i{1,3}|iv|v|vi)\s*$/i,
    // ": Vol. 1", "Volume Two", "Chapter 3"
    /\s*(?:[:\-–—]\s*|\s+)(?:vol\.?|volume|chapter)\s*(?:\d+|one|two|three|four|five|six|i{1,3}|iv|v|vi)\s*$/i,
    // Trailing " - 1" / ": 2" / " 2" only when separated by punctuation or clear roman numeral
    /\s*[:\-–—]\s*(?:\d+|i{2,3}|iv|v|vi)\s*$/i,
  ];

  for (const regex of patterns) {
    if (regex.test(title)) {
      const base = title.replace(regex, '').trim();
      if (base.length >= 2) {
        return base;
      }
    }
  }
  return null;
}

function normalizeGroupKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractPartOrder(title: string): number {
  const wordMap: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    i: 1,
    ii: 2,
    iii: 3,
    iv: 4,
    v: 5,
    vi: 6,
  };
  const match = title.match(
    /(?:part|pt\.?|vol\.?|volume|chapter|[:\-–—])\s*(\d+|one|two|three|four|five|six|i{1,3}|iv|v|vi)\s*$/i,
  );
  if (!match) return 999;
  const token = match[1].toLowerCase();
  const num = Number(token);
  if (Number.isFinite(num)) return num;
  return wordMap[token] ?? 999;
}

/**
 * Groups offline downloads into clean playlists/folders:
 * - Multiple episodes (2+) of the same TV show -> TV Playlist sorted by season/episode
 * - Multiple parts (2+) of the same movie series/parted film -> Collection Playlist sorted by part order
 * - Single downloads -> standalone cards
 */
export function groupOfflineDownloadsIntoPlaylists(
  records: readonly OfflineDownloadRecord[],
): OfflineLibraryGrouping {
  const tvBuckets = new Map<string, OfflineDownloadRecord[]>();
  const moviePartBuckets = new Map<string, { displayTitle: string; items: OfflineDownloadRecord[] }>();
  const ungroupedMovies: OfflineDownloadRecord[] = [];

  for (const rec of records) {
    if (rec.media_type === 'tv') {
      const key =
        rec.tmdbId && rec.tmdbId > 0
          ? `tv:${rec.tmdbId}`
          : rec.mediaId
            ? `tv:${rec.mediaId}`
            : `tv:${normalizeGroupKey(rec.title)}`;
      const bucket = tvBuckets.get(key) || [];
      bucket.push(rec);
      tvBuckets.set(key, bucket);
      continue;
    }

    const baseTitle = extractMultiPartBaseTitle(rec.title);
    if (baseTitle) {
      const key = `mov:${normalizeGroupKey(baseTitle)}`;
      const bucket = moviePartBuckets.get(key) || { displayTitle: baseTitle, items: [] };
      bucket.items.push(rec);
      moviePartBuckets.set(key, bucket);
    } else {
      ungroupedMovies.push(rec);
    }
  }

  const playlists: OfflinePlaylistGroup[] = [];
  const standalone: OfflineDownloadRecord[] = [...ungroupedMovies];

  for (const [key, items] of tvBuckets.entries()) {
    if (items.length >= 2) {
      const sorted = [...items].sort((a, b) => {
        const sDiff = (a.season || 1) - (b.season || 1);
        if (sDiff !== 0) return sDiff;
        const eDiff = (a.episode || 1) - (b.episode || 1);
        if (eDiff !== 0) return eDiff;
        return a.createdAt - b.createdAt;
      });
      const lead = sorted[0];
      playlists.push({
        id: `playlist:${key}`,
        kind: 'tv',
        title: lead.title,
        poster_path: lead.poster_path,
        backdrop_path: lead.backdrop_path || lead.poster_path,
        items: sorted,
        totalSizeBytes: sorted.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
        updatedAt: Math.max(...sorted.map((item) => item.updatedAt || item.createdAt || 0)),
        itemCount: sorted.length,
      });
    } else {
      standalone.push(...items);
    }
  }

  for (const [key, bucket] of moviePartBuckets.entries()) {
    if (bucket.items.length >= 2) {
      const sorted = [...bucket.items].sort((a, b) => {
        const pDiff = extractPartOrder(a.title) - extractPartOrder(b.title);
        if (pDiff !== 0) return pDiff;
        return (a.release_date || '').localeCompare(b.release_date || '') || a.title.localeCompare(b.title);
      });
      const lead = sorted[0];
      playlists.push({
        id: `playlist:${key}`,
        kind: 'movie_collection',
        title: bucket.displayTitle,
        poster_path: lead.poster_path,
        backdrop_path: lead.backdrop_path || lead.poster_path,
        items: sorted,
        totalSizeBytes: sorted.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
        updatedAt: Math.max(...sorted.map((item) => item.updatedAt || item.createdAt || 0)),
        itemCount: sorted.length,
      });
    } else {
      standalone.push(...bucket.items);
    }
  }

  playlists.sort((a, b) => b.updatedAt - a.updatedAt);
  standalone.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

  return { playlists, standalone };
}
