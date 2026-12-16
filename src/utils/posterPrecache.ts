import { getOptimizedImageUrl, getResponsiveSrcSet } from './mediaEnricher';

const MAX_READY_CACHE = 4000;
const MAX_CONCURRENT_PREWARMS = 8;
const readyPosterUrls = new Set<string>();
const inflightPrewarmUrls = new Set<string>();
const prewarmQueue: Array<{
  url: string;
  srcSet?: string;
  sizes?: string;
}> = [];
const pinnedImagePool = new Map<string, HTMLImageElement>();
let activePrewarms = 0;
let queueScheduled = false;

function getMaxPinnedImages(): number {
  if (typeof window === 'undefined') return 96;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) {
    return 56;
  }
  return window.innerWidth < 768 ? 72 : 144;
}

export function normalizePosterCacheKey(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Unify TMDB /t/p/w300, /t/p/w500, /t/p/w780, /t/p/original for the same artwork file
  // so whichever responsive srcSet candidate loaded marks the poster ready immediately.
  try {
    const parsed = new URL(trimmed, 'https://stardusty.invalid');
    if (parsed.pathname === '/api/img') {
      const inner = parsed.searchParams.get('url');
      if (inner) {
        return inner.replace(/\/t\/p\/(?:w\d+|original)\//, '/t/p/*/');
      }
    }
  } catch {
    // fall through to string normalization
  }

  return trimmed.replace(/\/t\/p\/(?:w\d+|original)\//, '/t/p/*/');
}

function trimReadyCacheIfNeeded() {
  while (readyPosterUrls.size > MAX_READY_CACHE) {
    const oldest = readyPosterUrls.values().next().value;
    if (!oldest) break;
    readyPosterUrls.delete(oldest);
  }
}

function retainPinnedImage(key: string, img: HTMLImageElement) {
  if (!key) return;
  if (pinnedImagePool.has(key)) {
    pinnedImagePool.delete(key);
  }
  pinnedImagePool.set(key, img);
  const limit = getMaxPinnedImages();
  while (pinnedImagePool.size > limit) {
    const oldestKey = pinnedImagePool.keys().next().value;
    if (!oldestKey) break;
    pinnedImagePool.delete(oldestKey);
  }
}

export function markPosterReady(url: string | null | undefined): void {
  if (!url) return;
  const normalized = url.trim();
  if (!normalized) return;

  const keys = [normalized];
  const canonical = normalizePosterCacheKey(normalized);
  if (canonical && canonical !== normalized) {
    keys.push(canonical);
  }

  for (const key of keys) {
    if (readyPosterUrls.has(key)) {
      readyPosterUrls.delete(key);
    }
    readyPosterUrls.add(key);
  }
  trimReadyCacheIfNeeded();
}

export function isPosterReady(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (readyPosterUrls.has(trimmed)) return true;
  const canonical = normalizePosterCacheKey(trimmed);
  return Boolean(canonical && readyPosterUrls.has(canonical));
}

export function pickCardVariantSize(
  viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280,
  devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  layout: 'row' | 'grid' = 'row'
): 'w300' | 'w500' | 'w780' {
  const targetCssWidth =
    layout === 'grid'
      ? viewportWidth >= 1024
        ? 380
        : 280
      : viewportWidth >= 640
        ? 420
        : 280;
  const physicalPx = targetCssWidth * Math.max(1, devicePixelRatio);
  if (physicalPx <= 300) return 'w300';
  if (physicalPx <= 500) return 'w500';
  return 'w780';
}

export function getPreferredCardImageSize(): 'w300' | 'w500' | 'w780' {
  return pickCardVariantSize();
}

export function collectRowPosterUrls(
  items: readonly { backdrop_path?: string | null; poster_path?: string | null }[],
  limit = 24,
  size: 'w300' | 'w500' | 'w780' = getPreferredCardImageSize()
): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const max = Math.max(0, Math.min(items.length, limit));
  for (let i = 0; i < max; i++) {
    const art = items[i]?.backdrop_path || items[i]?.poster_path;
    if (!art) continue;
    const resolved = getOptimizedImageUrl(art, size);
    const key = normalizePosterCacheKey(resolved);
    if (resolved && key && !seen.has(key)) {
      seen.add(key);
      urls.push(resolved);
    }
  }
  return urls;
}

export function pinLoadedPoster(
  url: string | null | undefined,
  srcSet?: string,
  sizes?: string
): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined' || !url) return;
  const trimmed = url.trim();
  const canonical = normalizePosterCacheKey(trimmed);
  if (!canonical) return;

  markPosterReady(trimmed);
  const existing = pinnedImagePool.get(canonical);
  if (existing) {
    retainPinnedImage(canonical, existing);
    return;
  }

  const img = new Image();
  img.decoding = 'sync';
  img.referrerPolicy = 'no-referrer';
  if (sizes) img.sizes = sizes;
  if (srcSet) img.srcset = srcSet;
  img.src = trimmed;
  retainPinnedImage(canonical, img);
}

function flushPrewarmQueue() {
  queueScheduled = false;
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    prewarmQueue.length = 0;
    return;
  }

  while (activePrewarms < MAX_CONCURRENT_PREWARMS && prewarmQueue.length > 0) {
    const entry = prewarmQueue.shift();
    if (!entry) continue;
    const canonical = normalizePosterCacheKey(entry.url);
    if (!entry.url || !canonical || isPosterReady(entry.url) || inflightPrewarmUrls.has(canonical)) {
      continue;
    }

    inflightPrewarmUrls.add(canonical);
    activePrewarms++;

    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    const finish = (ok: boolean) => {
      inflightPrewarmUrls.delete(canonical);
      activePrewarms = Math.max(0, activePrewarms - 1);
      if (ok) {
        markPosterReady(entry.url);
        markPosterReady(img.currentSrc);
        retainPinnedImage(canonical, img);
      }
      if (prewarmQueue.length > 0) {
        flushPrewarmQueue();
      }
    };

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);

    const cardSizes = entry.sizes || '(min-width: 640px) 420px, 280px';
    const cardSrcSet = entry.srcSet || getResponsiveSrcSet(entry.url, 'card');
    if (cardSizes) img.sizes = cardSizes;
    if (cardSrcSet) img.srcset = cardSrcSet;
    img.src = entry.url;
  }
}

function scheduleQueueFlush() {
  if (queueScheduled || typeof window === 'undefined') return;
  queueScheduled = true;
  const idle = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof idle === 'function') {
    idle(flushPrewarmQueue, { timeout: 120 });
  } else {
    globalThis.setTimeout(flushPrewarmQueue, 16);
  }
}

export function precachePosterUrls(urls: readonly string[]): number {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return 0;
  }
  let enqueued = 0;
  for (const raw of urls) {
    const url = typeof raw === 'string' ? raw.trim() : '';
    const canonical = normalizePosterCacheKey(url);
    if (!url || !canonical || isPosterReady(url) || inflightPrewarmUrls.has(canonical)) continue;
    if (!prewarmQueue.some((item) => normalizePosterCacheKey(item.url) === canonical)) {
      prewarmQueue.push({ url });
      enqueued++;
    }
  }
  if (enqueued > 0) {
    scheduleQueueFlush();
  }
  return enqueued;
}

export function getPinnedPosterCountForTest(): number {
  return pinnedImagePool.size;
}

export function resetPosterPrecacheForTest(): void {
  readyPosterUrls.clear();
  inflightPrewarmUrls.clear();
  prewarmQueue.length = 0;
  pinnedImagePool.clear();
  activePrewarms = 0;
  queueScheduled = false;
}
