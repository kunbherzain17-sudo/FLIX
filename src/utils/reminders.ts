import { MediaItem } from '../types/media';

export interface MediaReminder {
  key: string;
  id: number | string;
  tmdbId: number;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path: string;
  backdrop_path: string;
  targetDate?: string;
  expectedStatus: 'coming-soon' | 'new-episode';
  createdAt: number;
  notifiedAt?: number;
}

export const REMINDERS_STORAGE_KEY = 'stardusty_reminders_v1';
export const REMINDERS_EVENT = 'stardusty:reminders-changed';

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

export function buildReminderKey(mediaType: 'movie' | 'tv', id: number | string): string {
  return `${mediaType}:${String(id)}`;
}

export function loadReminders(storage?: Storage): MediaReminder[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(REMINDERS_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is MediaReminder =>
        Boolean(r && typeof r === 'object' && r.key && r.title && (r.media_type === 'movie' || r.media_type === 'tv'))
    );
  } catch {
    return [];
  }
}

export function saveReminders(items: MediaReminder[], storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(items.slice(0, 100)));
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(REMINDERS_EVENT, { detail: items }));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function hasReminder(
  mediaType: 'movie' | 'tv',
  id: number | string,
  storage?: Storage
): boolean {
  const key = buildReminderKey(mediaType, id);
  return loadReminders(storage).some((r) => r.key === key);
}

export function toggleReminder(
  item: MediaItem,
  storage?: Storage,
  now: number = Date.now()
): { added: boolean; reminders: MediaReminder[] } {
  const key = buildReminderKey(item.media_type, item.id);
  const current = loadReminders(storage);
  const exists = current.some((r) => r.key === key);
  if (exists) {
    const next = current.filter((r) => r.key !== key);
    saveReminders(next, storage);
    return { added: false, reminders: next };
  }
  const entry: MediaReminder = {
    key,
    id: item.id,
    tmdbId: item.tmdbId,
    media_type: item.media_type,
    title: item.title,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    targetDate: item.catalogStatusDate || item.release_date || item.first_air_date,
    expectedStatus: item.catalogStatus === 'coming-soon' ? 'coming-soon' : 'new-episode',
    createdAt: now
  };
  const next = [entry, ...current];
  saveReminders(next, storage);
  return { added: true, reminders: next };
}

export function findReleasedReminders(
  reminders: readonly MediaReminder[],
  catalog: readonly MediaItem[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): MediaReminder[] {
  const byKey = new Map<string, MediaItem>();
  for (const item of catalog) {
    byKey.set(buildReminderKey(item.media_type, item.id), item);
  }
  const due: MediaReminder[] = [];
  for (const rem of reminders) {
    if (rem.notifiedAt) continue;
    const matched = byKey.get(rem.key);
    const releaseDate = (rem.targetDate || matched?.release_date || matched?.first_air_date || '').slice(0, 10);
    const isDateReached = Boolean(/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) && releaseDate <= todayIso);
    const isNowLive =
      Boolean(matched) &&
      ((rem.expectedStatus === 'coming-soon' && matched!.catalogStatus !== 'coming-soon') ||
        (rem.expectedStatus === 'new-episode' && matched!.catalogStatus === 'new-episode'));
    if (isDateReached || isNowLive) {
      due.push(rem);
    }
  }
  return due;
}

export function markRemindersNotified(
  keys: readonly string[],
  storage?: Storage,
  now: number = Date.now()
): MediaReminder[] {
  const set = new Set(keys);
  const next = loadReminders(storage).map((r) =>
    set.has(r.key) && !r.notifiedAt ? { ...r, notifiedAt: now } : r
  );
  saveReminders(next, storage);
  return next;
}

export async function requestReminderNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    const result = await Notification.requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}
