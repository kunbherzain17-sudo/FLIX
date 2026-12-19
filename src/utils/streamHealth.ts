/**
 * Tracks live streaming server reliability and response latency so dead or
 * consistently failing sources are automatically deprioritized while healthy
 * fast sources bubble to the top without breaking fixed server ID exports.
 */

const STORAGE_KEY = 'stardusty_stream_health_v1';
const FAILURE_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const MAX_STORED_SERVERS = 64;

export interface ServerHealthEntry {
  successes: number;
  failures: number;
  consecutiveFailures: number;
  avgLatencyMs: number;
  lastSuccessAt: number;
  lastFailureAt: number;
  lastHeight?: number;
}

export type ServerHealthStatus = 'verified' | 'fast' | 'degraded' | 'offline' | 'unknown';

type HealthStore = Record<string, ServerHealthEntry>;

let memoryCache: HealthStore | null = null;

function readStore(): HealthStore {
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
      memoryCache = parsed as HealthStore;
      return memoryCache;
    }
  } catch {
    // ignore corrupt storage
  }
  memoryCache = {};
  return memoryCache;
}

function writeStore(store: HealthStore): void {
  memoryCache = store;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_STORED_SERVERS) {
      const sorted = keys.sort((a, b) => {
        const aTime = Math.max(store[a].lastSuccessAt, store[a].lastFailureAt);
        const bTime = Math.max(store[b].lastSuccessAt, store[b].lastFailureAt);
        return bTime - aTime;
      });
      const trimmed: HealthStore = {};
      sorted.slice(0, MAX_STORED_SERVERS).forEach((k) => {
        trimmed[k] = store[k];
      });
      memoryCache = trimmed;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryCache));
  } catch {
    // ignore quota errors
  }
}

export function resetServerHealth(): void {
  memoryCache = {};
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function recordServerOutcome(
  serverId: string,
  outcome: {
    ok: boolean;
    latencyMs?: number;
    maxHeight?: number;
    now?: number;
  },
): ServerHealthEntry {
  const key = serverId.trim().toLowerCase();
  const store = readStore();
  const now = outcome.now ?? Date.now();
  const prev: ServerHealthEntry = store[key] || {
    successes: 0,
    failures: 0,
    consecutiveFailures: 0,
    avgLatencyMs: 0,
    lastSuccessAt: 0,
    lastFailureAt: 0,
  };

  if (outcome.ok) {
    const latency =
      typeof outcome.latencyMs === 'number' && Number.isFinite(outcome.latencyMs) && outcome.latencyMs > 0
        ? Math.min(outcome.latencyMs, 30000)
        : prev.avgLatencyMs;
    const nextAvg =
      prev.successes > 0 && prev.avgLatencyMs > 0 && latency > 0
        ? Math.round(prev.avgLatencyMs * 0.65 + latency * 0.35)
        : Math.round(latency);
    const next: ServerHealthEntry = {
      ...prev,
      successes: prev.successes + 1,
      consecutiveFailures: 0,
      avgLatencyMs: nextAvg,
      lastSuccessAt: now,
      lastHeight:
        typeof outcome.maxHeight === 'number' && outcome.maxHeight > 0
          ? Math.max(prev.lastHeight || 0, outcome.maxHeight)
          : prev.lastHeight,
    };
    store[key] = next;
    writeStore(store);
    return next;
  }

  const next: ServerHealthEntry = {
    ...prev,
    failures: prev.failures + 1,
    consecutiveFailures: prev.consecutiveFailures + 1,
    lastFailureAt: now,
  };
  store[key] = next;
  writeStore(store);
  return next;
}

export function getServerHealth(serverId: string): ServerHealthEntry | null {
  const key = serverId.trim().toLowerCase();
  return readStore()[key] || null;
}

export function shouldSkipServerInAutoFailover(
  serverId: string,
  now: number = Date.now(),
): boolean {
  const entry = getServerHealth(serverId);
  if (!entry) return false;
  if (entry.consecutiveFailures < 2) return false;
  return now - entry.lastFailureAt < FAILURE_COOLDOWN_MS;
}

export function getServerHealthStatus(
  serverId: string,
  now: number = Date.now(),
): ServerHealthStatus {
  const entry = getServerHealth(serverId);
  if (!entry) return 'unknown';

  if (entry.consecutiveFailures >= 2 && now - entry.lastFailureAt < FAILURE_COOLDOWN_MS) {
    return 'offline';
  }
  if (entry.consecutiveFailures >= 1 && entry.failures > entry.successes) {
    return 'degraded';
  }
  if (entry.successes >= 1 && entry.avgLatencyMs > 0 && entry.avgLatencyMs <= 2200) {
    return 'fast';
  }
  if (entry.successes >= 1) {
    return 'verified';
  }
  return 'unknown';
}

export function getServerHealthScore(
  serverId: string,
  baseRank: number,
  now: number = Date.now(),
): number {
  const entry = getServerHealth(serverId);
  // Start with a negative penalty proportional to original curated rank
  let score = -baseRank * 4;
  if (!entry) return score;

  const status = getServerHealthStatus(serverId, now);
  if (status === 'offline') score -= 500;
  else if (status === 'degraded') score -= 180;
  else if (status === 'fast') score += 120;
  else if (status === 'verified') score += 70;

  if (entry.lastHeight && entry.lastHeight >= 2160) score += 28;
  else if (entry.lastHeight && entry.lastHeight >= 1080) score += 16;

  if (entry.avgLatencyMs > 0) {
    score -= Math.min(40, Math.round(entry.avgLatencyMs / 250));
  }

  return score;
}

export function sortServersByHealth<T extends { id: string }>(
  servers: readonly T[],
  now: number = Date.now(),
): T[] {
  return servers
    .map((server, idx) => ({
      server,
      idx,
      score: getServerHealthScore(server.id, idx, now),
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((entry) => entry.server);
}

export function formatServerHealthBadge(
  serverId: string,
  now: number = Date.now(),
): { status: ServerHealthStatus; label: string } | null {
  const status = getServerHealthStatus(serverId, now);
  if (status === 'fast') return { status, label: 'Fast' };
  if (status === 'verified') return { status, label: 'Verified' };
  if (status === 'degraded') return { status, label: 'Slow' };
  if (status === 'offline') return { status, label: 'Unstable' };
  return null;
}
