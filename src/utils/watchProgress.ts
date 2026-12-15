import { MediaItem } from '../types/media';

export const WATCH_PROGRESS_STORAGE_KEY = 'stardusty_watch_progress_v1';
export const WATCH_PROGRESS_EVENT = 'stardusty:watch-progress';

export interface WatchProgressRecord {
  key: string;
  id: number | string;
  tmdbId?: number;
  mediaType: 'movie' | 'tv';
  currentTime: number;
  duration: number;
  percent: number;
  season?: number;
  episode?: number;
  updatedAt: number;
  completed: boolean;
  title?: string;
  poster_path?: string;
  backdrop_path?: string;
  mediaSnapshot?: MediaItem;
}

function getSafeStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getWatchProgressKey(mediaType: 'movie' | 'tv', id: number | string): string {
  return `${mediaType}:${String(id)}`;
}

export function computeWatchPercent(currentTime: number, duration: number): number {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0 || currentTime <= 0) {
    return 0;
  }
  const raw = (currentTime / duration) * 100;
  return Math.max(1, Math.min(100, Math.round(raw)));
}

export function isCompletedProgress(currentTime: number, duration: number): boolean {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) {
    return false;
  }
  const threshold = duration >= 60 ? 0.96 : 0.98;
  return currentTime / duration >= threshold;
}

export function formatPlaybackClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function buildCompactMediaSnapshot(item: MediaItem): MediaItem {
  return {
    id: item.id,
    tmdbId: item.tmdbId,
    imdbId: item.imdbId,
    title: item.title,
    overview: item.overview,
    backdrop_path: item.backdrop_path,
    poster_path: item.poster_path,
    media_type: item.media_type,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    genres: Array.isArray(item.genres) ? item.genres : [],
    runtime: item.runtime,
    age_rating: item.age_rating,
    match_score: item.match_score,
    badge: item.badge,
    category: item.category,
    trailer_key: item.trailer_key
  };
}

export function readWatchProgressMap(storage?: Storage): Record<string, WatchProgressRecord> {
  const store = getSafeStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(WATCH_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, WatchProgressRecord> = {};
    for (const [k, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const rec = value as Partial<WatchProgressRecord>;
      if (
        (rec.mediaType === 'movie' || rec.mediaType === 'tv') &&
        (typeof rec.id === 'number' || typeof rec.id === 'string') &&
        typeof rec.currentTime === 'number' &&
        Number.isFinite(rec.currentTime)
      ) {
        out[k] = {
          key: k,
          id: rec.id,
          tmdbId: typeof rec.tmdbId === 'number' ? rec.tmdbId : undefined,
          mediaType: rec.mediaType,
          currentTime: Math.max(0, rec.currentTime),
          duration: typeof rec.duration === 'number' && Number.isFinite(rec.duration) ? Math.max(0, rec.duration) : 0,
          percent: typeof rec.percent === 'number' && Number.isFinite(rec.percent) ? Math.max(0, Math.min(100, rec.percent)) : 0,
          season: typeof rec.season === 'number' ? rec.season : undefined,
          episode: typeof rec.episode === 'number' ? rec.episode : undefined,
          updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
          completed: Boolean(rec.completed),
          title: typeof rec.title === 'string' ? rec.title : undefined,
          poster_path: typeof rec.poster_path === 'string' ? rec.poster_path : undefined,
          backdrop_path: typeof rec.backdrop_path === 'string' ? rec.backdrop_path : undefined,
          mediaSnapshot: rec.mediaSnapshot
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeWatchProgressMap(map: Record<string, WatchProgressRecord>, storage?: Storage): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    // Keep top 40 most recent entries to stay lean in localStorage
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 40);
    store.setItem(WATCH_PROGRESS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(WATCH_PROGRESS_EVENT));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function saveWatchProgress(
  params: {
    item: MediaItem;
    currentTime: number;
    duration: number;
    season?: number;
    episode?: number;
    completed?: boolean;
  },
  storage?: Storage,
  now: number = Date.now()
): WatchProgressRecord | null {
  const { item, currentTime, duration, season, episode } = params;
  if (!item || item.isLive) return null;

  const safeTime = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const completed =
    typeof params.completed === 'boolean'
      ? params.completed
      : isCompletedProgress(safeTime, safeDuration);

  // Skip negligible 0s opens unless explicitly marked completed or previously recorded
  if (!completed && safeTime < 1) {
    return null;
  }

  const key = getWatchProgressKey(item.media_type, item.id);
  const map = readWatchProgressMap(storage);
  const percent = completed
    ? 100
    : safeDuration > 0
      ? computeWatchPercent(safeTime, safeDuration)
      : Math.max(1, Math.min(95, Math.round(safeTime / 60)));

  const record: WatchProgressRecord = {
    key,
    id: item.id,
    tmdbId: item.tmdbId,
    mediaType: item.media_type,
    currentTime: Math.round(safeTime * 10) / 10,
    duration: Math.round(safeDuration * 10) / 10,
    percent,
    season: item.media_type === 'tv' ? (season ?? 1) : undefined,
    episode: item.media_type === 'tv' ? (episode ?? 1) : undefined,
    updatedAt: now,
    completed,
    title: item.title,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    mediaSnapshot: buildCompactMediaSnapshot(item)
  };

  map[key] = record;
  writeWatchProgressMap(map, storage);
  return record;
}

export function getWatchProgress(
  mediaType: 'movie' | 'tv',
  id: number | string,
  storage?: Storage
): WatchProgressRecord | null {
  const map = readWatchProgressMap(storage);
  return map[getWatchProgressKey(mediaType, id)] || null;
}

export function getResumeTimestampForItem(
  item: Pick<MediaItem, 'media_type' | 'id'>,
  season?: number,
  episode?: number,
  storage?: Storage
): number {
  const record = getWatchProgress(item.media_type, item.id, storage);
  if (!record || record.completed || record.currentTime < 1) return 0;
  if (item.media_type === 'tv') {
    const targetS = season ?? record.season ?? 1;
    const targetE = episode ?? record.episode ?? 1;
    if ((record.season ?? 1) !== targetS || (record.episode ?? 1) !== targetE) {
      return 0;
    }
  }
  return record.currentTime;
}

export function getContinueWatchingEntries(storage?: Storage): WatchProgressRecord[] {
  const map = readWatchProgressMap(storage);
  return Object.values(map)
    .filter((rec) => !rec.completed && rec.currentTime >= 1 && rec.percent < 96)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function removeWatchProgress(
  mediaType: 'movie' | 'tv',
  id: number | string,
  storage?: Storage
): void {
  const map = readWatchProgressMap(storage);
  const key = getWatchProgressKey(mediaType, id);
  if (!(key in map)) return;
  delete map[key];
  writeWatchProgressMap(map, storage);
}

export function clearAllWatchProgress(storage?: Storage): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.removeItem(WATCH_PROGRESS_STORAGE_KEY);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(WATCH_PROGRESS_EVENT));
    }
  } catch {
    // Ignore storage errors
  }
}

