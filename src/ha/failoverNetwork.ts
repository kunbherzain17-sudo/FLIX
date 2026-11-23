import {
  endpointRegistry,
  getApiCandidates,
  normalizeOrigin,
} from './endpointRegistry';
import { invalidateDeadNode } from './remoteConfigManager';
import type { SessionHandoff } from './types';

const FAILOVER_STATUS = new Set([451, 502, 503, 504]);
const BINARY_STREAM_PATHS = [
  '/api/hls-proxy',
  '/api/hls-master',
  '/api/mp4-proxy',
  '/api/subtitle-proxy',
  '/api/img',
];
const HEAVY_EXTRACTION_PATHS = [
  '/api/resolve-stream',
  '/api/dub-languages',
  '/api/resolve-dub',
];

export interface HaRequestInit extends RequestInit {
  timeoutMs?: number;
}

const nativeFetch: typeof fetch =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : fetch;

function buildTimeoutSignal(timeoutMs: number, callerSignal?: AbortSignal | null): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

async function ensureNodeResponsiveForExtraction(
  candidateUrl: string,
  baseTimeoutMs: number,
  callerSignal?: AbortSignal | null
): Promise<boolean> {
  const origin = normalizeOrigin(candidateUrl);
  if (!origin) return true;
  const existing = endpointRegistry
    .getAllHealthSnapshots()
    .find((snap) => snap.origin === origin);
  if (existing?.healthy && Date.now() - existing.lastCheckedAt < 20_000) {
    return true;
  }

  const probeTimeout = Math.min(2000, baseTimeoutMs);
  const { signal, cleanup } = buildTimeoutSignal(probeTimeout, callerSignal);
  const startedAt = Date.now();
  try {
    const res = await nativeFetch(`${origin}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (FAILOVER_STATUS.has(res.status) || !res.ok) {
      invalidateDeadNode(origin);
      return false;
    }
    endpointRegistry.markNodeHealthy(origin, Date.now() - startedAt);
    return true;
  } catch (error) {
    if (callerSignal?.aborted) throw error;
    invalidateDeadNode(origin);
    return false;
  } finally {
    cleanup();
  }
}

export async function haFetch(input: RequestInfo | URL, init: HaRequestInit = {}): Promise<Response> {
  const requestUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.href
      : input.url;

  const { timeoutMs: overrideTimeoutMs, ...fetchInit } = init;
  const extractedPath = endpointRegistry.extractPath(requestUrl);
  if (BINARY_STREAM_PATHS.some((path) => extractedPath.startsWith(path))) {
    return nativeFetch(input, fetchInit);
  }

  const isAppApi = endpointRegistry.isAppApiUrl(requestUrl);
  const candidates = isAppApi
    ? getApiCandidates(extractedPath)
    : [requestUrl];

  const baseTimeoutMs = endpointRegistry.getTimeoutMs();
  const isHeavyExtraction = HEAVY_EXTRACTION_PATHS.some((path) => extractedPath.startsWith(path));
  let lastError: unknown;

  for (const candidate of candidates) {
    if (fetchInit.signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }

    if (isHeavyExtraction && candidates.length > 1) {
      const alive = await ensureNodeResponsiveForExtraction(candidate, baseTimeoutMs, fetchInit.signal);
      if (!alive) {
        lastError = new Error(`Mirror ${candidate} failed pre-flight health check`);
        continue;
      }
    }

    const requestTimeoutMs =
      typeof overrideTimeoutMs === 'number' && overrideTimeoutMs > 0
        ? overrideTimeoutMs
        : isHeavyExtraction
        ? Math.max(baseTimeoutMs, 11_000)
        : baseTimeoutMs;

    const { signal, cleanup } = buildTimeoutSignal(requestTimeoutMs, fetchInit.signal);
    const startedAt = Date.now();
    try {
      const response = await nativeFetch(candidate, { ...fetchInit, signal });
      if (FAILOVER_STATUS.has(response.status)) {
        invalidateDeadNode(candidate);
        lastError = new Error(`Mirror ${candidate} responded with HTTP ${response.status}`);
        continue;
      }

      const healthyOrigin = normalizeOrigin(candidate);
      if (healthyOrigin) {
        endpointRegistry.markNodeHealthy(healthyOrigin, Date.now() - startedAt);
        if (isAppApi) {
          endpointRegistry.setActiveApiBase(healthyOrigin);
        }
      }
      return response;
    } catch (error) {
      if (fetchInit.signal?.aborted) {
        throw error;
      }
      lastError = error;
      invalidateDeadNode(candidate);
    } finally {
      cleanup();
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured API mirrors are unavailable');
}

export async function haFetchJson<T = unknown>(
  input: RequestInfo | URL,
  init: HaRequestInit = {}
): Promise<T> {
  const response = await haFetch(input, init);
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

export function installGlobalFetchFailover(): void {
  if (typeof window === 'undefined') return;
  const currentFetch = window.fetch as typeof fetch & { __flixHa?: boolean };
  if (currentFetch?.__flixHa) return;

  const ownDescriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
  if (ownDescriptor && ownDescriptor.configurable === false) {
    return;
  }

  const haFetchImpl = (input: RequestInfo | URL, init?: RequestInit) => haFetch(input, init);
  Object.defineProperty(haFetchImpl, '__flixHa', { value: true });

  try {
    Object.defineProperty(window, 'fetch', {
      value: haFetchImpl,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    // Host environment locks window.fetch as non-configurable; callers using haFetch/haFetchJson still fail over cleanly.
  }
}

export function captureSessionHandoff(): SessionHandoff {
  const safeParseArray = (raw: string | null): unknown[] => {
    try {
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const watchlist = safeParseArray(localStorage.getItem('netflix_clone_watchlist'))
    .filter((id): id is number | string => typeof id === 'number' || typeof id === 'string')
    .slice(0, 500);

  return {
    activeTab: sessionStorage.getItem('flix_active_tab') || 'home',
    searchQuery: sessionStorage.getItem('flix_search_query') || '',
    watchlist,
    watchHistory: safeParseArray(localStorage.getItem('flix_watch_history')),
    trailerHistory: safeParseArray(localStorage.getItem('flix_trailer_history')),
    playbackHistory: safeParseArray(sessionStorage.getItem('flix_playback_history')),
    route: window.location.pathname + window.location.search + window.location.hash,
    capturedAt: Date.now(),
  };
}

export function restoreSessionHandoffIfPresent(): SessionHandoff | null {
  if (typeof window === 'undefined') return null;
  try {
    let raw = sessionStorage.getItem('flix_session_handoff');
    // Support cross-origin web mirror handoff via hash param if present
    if (!raw && window.location.hash.includes('handoff=')) {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const encoded = hashParams.get('handoff');
      if (encoded) {
        raw = decodeURIComponent(encoded);
        hashParams.delete('handoff');
        const cleanedHash = hashParams.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${cleanedHash ? `#${cleanedHash}` : ''}`
        );
      }
    }
    if (!raw) return null;

    const handoff = JSON.parse(raw) as SessionHandoff;
    if (typeof handoff.activeTab === 'string') {
      sessionStorage.setItem('flix_active_tab', handoff.activeTab);
    }
    if (typeof handoff.searchQuery === 'string') {
      sessionStorage.setItem('flix_search_query', handoff.searchQuery);
    }
    if (Array.isArray(handoff.watchlist)) {
      localStorage.setItem('netflix_clone_watchlist', JSON.stringify(handoff.watchlist));
    }
    if (Array.isArray(handoff.watchHistory)) {
      localStorage.setItem('flix_watch_history', JSON.stringify(handoff.watchHistory));
    }
    if (Array.isArray(handoff.trailerHistory)) {
      localStorage.setItem('flix_trailer_history', JSON.stringify(handoff.trailerHistory));
    }
    if (Array.isArray(handoff.playbackHistory)) {
      sessionStorage.setItem('flix_playback_history', JSON.stringify(handoff.playbackHistory));
    }
    sessionStorage.removeItem('flix_session_handoff');
    return handoff;
  } catch {
    return null;
  }
}

export function performSafeWebRedirect(webBase: string): void {
  if (typeof window === 'undefined' || !webBase) return;
  const safeOrigin = normalizeOrigin(webBase);
  if (!safeOrigin || !endpointRegistry.isAllowedWebRedirectOrigin(safeOrigin)) return;
  if (safeOrigin === window.location.origin) return;

  const handoff = captureSessionHandoff();
  try {
    sessionStorage.setItem('flix_session_handoff', JSON.stringify(handoff));
  } catch {
    // Ignore storage error
  }
  const target = new URL(handoff.route || '/', safeOrigin);
  window.location.replace(target.toString());
}
