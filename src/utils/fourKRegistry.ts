/**
 * Persistent registry of verified stream max resolutions (per media_type:tmdbId)
 * so the 4K section and cards never advertise fake 4K for 720p/1080p-only titles.
 */

const STORAGE_KEY = 'stardusty_4k_registry_v1';
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_ENTRIES = 500;

export interface VerifiedResolutionEntry {
  maxHeight: number;
  has4K: boolean;
  checkedAt: number;
}

type RegistryStore = Record<string, VerifiedResolutionEntry>;

let memoryCache: RegistryStore | null = null;

function readStore(): RegistryStore {
  if (memoryCache) return memoryCache;
  if (typeof window === 'undefined' || !window.localStorage) {
    memoryCache = {};
    return memoryCache;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memoryCache = {};
      return memoryCache;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      memoryCache = parsed as RegistryStore;
      return memoryCache;
    }
  } catch {
    // ignore corrupt cache
  }
  memoryCache = {};
  return memoryCache;
}

function writeStore(store: RegistryStore): void {
  memoryCache = store;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_ENTRIES) {
      const sorted = keys.sort((a, b) => store[b].checkedAt - store[a].checkedAt);
      const trimmed: RegistryStore = {};
      sorted.slice(0, MAX_ENTRIES).forEach((k) => {
        trimmed[k] = store[k];
      });
      memoryCache = trimmed;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryCache));
  } catch {
    // ignore quota errors
  }
}

export function makeMediaResolutionKey(
  mediaType: 'movie' | 'tv',
  id: number | string,
): string {
  return `${mediaType}:${String(id).trim()}`;
}

export function getVerifiedResolution(
  mediaType: 'movie' | 'tv',
  id: number | string,
  now: number = Date.now(),
): VerifiedResolutionEntry | null {
  const key = makeMediaResolutionKey(mediaType, id);
  const entry = readStore()[key];
  if (!entry) return null;
  if (now - entry.checkedAt > TTL_MS) return null;
  return entry;
}

export function recordVerifiedStreamResolution(
  mediaType: 'movie' | 'tv',
  id: number | string,
  maxHeight: number,
  now: number = Date.now(),
): VerifiedResolutionEntry | null {
  if (!Number.isFinite(maxHeight) || maxHeight <= 0) return null;
  const rounded = Math.round(maxHeight);
  const store = readStore();
  const key = makeMediaResolutionKey(mediaType, id);
  const entry: VerifiedResolutionEntry = {
    maxHeight: rounded,
    has4K: rounded >= 2000,
    checkedAt: now,
  };
  store[key] = entry;
  writeStore(store);
  return entry;
}

export function recordBatchVerifiedResolutions(
  results: Record<string, { maxHeight: number; has4K: boolean }>,
  now: number = Date.now(),
): number {
  const store = readStore();
  let updated = 0;
  for (const [key, val] of Object.entries(results)) {
    if (!val || typeof val.maxHeight !== 'number' || !Number.isFinite(val.maxHeight)) continue;
    // Allow storing 0 only if no entry exists? Skip 0 so transient probe failures don't poison cache
    if (val.maxHeight <= 0) continue;
    store[key] = {
      maxHeight: Math.round(val.maxHeight),
      has4K: Boolean(val.has4K) || val.maxHeight >= 2000,
      checkedAt: now,
    };
    updated += 1;
  }
  if (updated > 0) writeStore(store);
  return updated;
}

export function resetFourKRegistry(): void {
  memoryCache = {};
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function isConfirmed4K(
  mediaType: 'movie' | 'tv',
  id: number | string,
  now: number = Date.now(),
): boolean {
  const entry = getVerifiedResolution(mediaType, id, now);
  return Boolean(entry?.has4K);
}

export function isConfirmedNon4K(
  mediaType: 'movie' | 'tv',
  id: number | string,
  now: number = Date.now(),
): boolean {
  const entry = getVerifiedResolution(mediaType, id, now);
  return Boolean(entry && entry.maxHeight > 0 && !entry.has4K);
}

export function hasExplicit4KBadge(item: {
  verified4K?: boolean;
  maxAvailableHeight?: number;
  badge?: string;
  quality_badges?: string[];
}): boolean {
  if (item.verified4K === true) return true;
  if (typeof item.maxAvailableHeight === 'number' && item.maxAvailableHeight >= 2000) {
    return true;
  }
  if (item.badge && /\b(4k|2160p|uhd)\b/i.test(String(item.badge))) {
    return true;
  }
  if (
    Array.isArray(item.quality_badges) &&
    item.quality_badges.some((b) => /\b(4k|2160p|uhd)\b/i.test(String(b)))
  ) {
    return true;
  }
  return false;
}
