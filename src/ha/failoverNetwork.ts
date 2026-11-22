import { getApiCandidates, invalidateApiNode } from './endpointRegistry';
import { invalidateDeadNode } from './remoteConfigManager';
import type { SessionHandoff } from './types';

const FAILOVER_STATUS = new Set([451, 502, 503, 504]);
const STREAM_PATHS = ['/api/hls-proxy', '/api/hls-master', '/api/mp4-proxy', '/api/resolve-stream', '/api/subtitle-proxy'];
const nativeFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

export async function haFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (STREAM_PATHS.some((path) => requestUrl.includes(path))) {
    return nativeFetch(input, init);
  }

  const isRelativeApi = requestUrl.startsWith('/api/') || requestUrl.startsWith('/remote-config.json');
  const candidates = isRelativeApi
    ? getApiCandidates(requestUrl)
    : [requestUrl];

  let lastError: unknown;
  for (const candidate of candidates) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await nativeFetch(candidate, { ...init, signal: controller.signal });
      if (FAILOVER_STATUS.has(response.status)) {
        invalidateDeadNode(candidate);
        invalidateApiNode(candidate);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      invalidateDeadNode(candidate);
      invalidateApiNode(candidate);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('All configured API mirrors are unavailable');
}

export async function haFetchJson<T = unknown>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
  const response = await haFetch(input, init);
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return await response.json() as T;
}

export function installGlobalFetchFailover(): void {
  if (typeof window === 'undefined' || (window.fetch as { __flixHa?: boolean }).__flixHa) return;
  const nativeFetch = window.fetch.bind(window);
  const haFetchImpl = (input: RequestInfo | URL, init?: RequestInit) => haFetch(input, init);
  Object.defineProperty(haFetchImpl, '__flixHa', { value: true });
  window.fetch = haFetchImpl;
  void nativeFetch;
}

export function captureSessionHandoff(): SessionHandoff {
  const watchlist = JSON.parse(localStorage.getItem('netflix_clone_watchlist') || '[]');
  return {
    activeTab: sessionStorage.getItem('flix_active_tab') || 'home',
    searchQuery: sessionStorage.getItem('flix_search_query') || '',
    watchlist: Array.isArray(watchlist) ? watchlist.slice(0, 500) : [],
    watchHistory: JSON.parse(localStorage.getItem('flix_watch_history') || '[]'),
    trailerHistory: JSON.parse(localStorage.getItem('flix_trailer_history') || '[]'),
    playbackHistory: JSON.parse(sessionStorage.getItem('flix_playback_history') || '[]'),
    route: window.location.pathname + window.location.search + window.location.hash,
    capturedAt: Date.now(),
  };
}

export function restoreSessionHandoffIfPresent(): SessionHandoff | null {
  try {
    const raw = sessionStorage.getItem('flix_session_handoff');
    if (!raw) return null;
    const handoff = JSON.parse(raw) as SessionHandoff;
    if (Array.isArray(handoff.watchlist)) localStorage.setItem('netflix_clone_watchlist', JSON.stringify(handoff.watchlist));
    if (Array.isArray(handoff.watchHistory)) localStorage.setItem('flix_watch_history', JSON.stringify(handoff.watchHistory));
    if (Array.isArray(handoff.trailerHistory)) localStorage.setItem('flix_trailer_history', JSON.stringify(handoff.trailerHistory));
    sessionStorage.removeItem('flix_session_handoff');
    return handoff;
  } catch {
    return null;
  }
}

export function performSafeWebRedirect(webBase: string): void {
  if (!webBase) return;
  const handoff = captureSessionHandoff();
  sessionStorage.setItem('flix_session_handoff', JSON.stringify(handoff));
  const target = new URL(handoff.route, webBase);
  if (target.origin === window.location.origin) return;
  window.location.replace(target.toString());
}
