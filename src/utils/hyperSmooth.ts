/**
 * Lightweight Runtime Image Cache Hint
 * Lets the browser HTTP cache & Service Worker handle disk caching without
 * blocking the main thread with redundant localStorage JSON serialization.
 */

const hintedUrls = new Set<string>();
const MAX_HINTED_URLS = 40;

export function initHyperSmoothEngine(): void {
  // Service Worker + native lazy loading handle warming without boot stalls.
}

export function cacheImageUrlForInstantLoad(url: string): void {
  if (!url || typeof window === 'undefined' || hintedUrls.has(url)) return;
  if (hintedUrls.size >= MAX_HINTED_URLS) return;
  hintedUrls.add(url);
}
