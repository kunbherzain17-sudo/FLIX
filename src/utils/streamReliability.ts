import {
  getServerHealthScore,
  shouldSkipServerInAutoFailover,
  sortServersByHealth
} from './streamHealth';

export const STREAM_RELIABILITY_CONFIG = {
  /** Sustained waiting/stall duration (ms) before hot-swapping to backup mirror/server */
  sustainedStallSwapMs: 3800,
  /** Maximum automatic stall-triggered swaps per episode before deferring to normal recovery */
  maxStallHotSwapsPerEpisode: 3,
  /** Parallel probe race timeout (ms) when warming/selecting the fastest healthy server */
  probeRaceTimeoutMs: 4500,
  /** Timeout for background /api/subtitles fallback lookup */
  subtitleFallbackTimeoutMs: 6500
} as const;

/**
 * Ranks candidate server IDs using live health telemetry (latency, failures, 4K/1080p)
 * while preserving original curated priority when servers have no history yet.
 */
export function rankServersByHealth<T extends string>(
  candidates: readonly T[],
  preferredServer?: T | null,
  now: number = Date.now()
): T[] {
  const unique = Array.from(new Set(candidates));
  const sortedObjects = sortServersByHealth(
    unique.map((id) => ({ id })),
    now
  );
  const ranked = sortedObjects.map((item) => item.id as T);

  if (!preferredServer || !ranked.includes(preferredServer)) {
    return ranked;
  }

  // Only keep the preferred server pinned first if it isn't actively cooling down/offline
  if (!shouldSkipServerInAutoFailover(preferredServer, now)) {
    return [preferredServer, ...ranked.filter((id) => id !== preferredServer)];
  }
  return ranked;
}

/**
 * Picks the single best initial server to start playback on, preferring a healthy
 * preferred server or falling back to the top health-ranked server.
 */
export function pickInitialServer<T extends string>(
  candidates: readonly T[],
  preferredServer?: T | null,
  now: number = Date.now()
): T {
  const ranked = rankServersByHealth(candidates, preferredServer, now);
  return ranked[0] ?? (candidates[0] as T);
}

/**
 * Selects the next best server for automatic failover, strictly prioritizing
 * non-cooling-down servers ordered by live health score.
 */
export function pickNextHealthyFailoverServer<T extends string>(
  candidates: readonly T[],
  triedServers: ReadonlySet<string>,
  now: number = Date.now()
): T | null {
  const untouched = candidates.filter((srv) => !triedServers.has(srv));
  if (untouched.length === 0) return null;

  const healthyFirst = untouched.filter((srv) => !shouldSkipServerInAutoFailover(srv, now));
  const pool = healthyFirst.length > 0 ? healthyFirst : untouched;

  return pool
    .map((srv, idx) => ({
      srv,
      idx,
      score: getServerHealthScore(srv, idx, now)
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))[0]
    .srv;
}

/**
 * Picks the single best hot-backup server to pre-warm silently in the background
 * once the primary server begins resolving or playing.
 */
export function pickHotBackupServer<T extends string>(
  candidates: readonly T[],
  activeServer: T,
  triedServers: ReadonlySet<string> = new Set(),
  now: number = Date.now()
): T | null {
  const blocked = new Set<string>(triedServers);
  blocked.add(activeServer);
  return pickNextHealthyFailoverServer(candidates, blocked, now);
}

/**
 * Races multiple async mirror/server probes concurrently and resolves with the
 * first truthy healthy result. Losers are aborted via the provided callback.
 */
export async function raceFirstHealthyProbe<T>(
  tasks: ReadonlyArray<(signal: AbortSignal) => Promise<T | null | undefined>>,
  options?: { timeoutMs?: number }
): Promise<T | null> {
  if (tasks.length === 0) return null;
  const timeoutMs = options?.timeoutMs ?? STREAM_RELIABILITY_CONFIG.probeRaceTimeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = tasks.length;

    const finish = (winner: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (winner !== null && winner !== undefined) {
        controller.abort();
      }
      resolve(winner);
    };

    controller.signal.addEventListener(
      'abort',
      () => {
        if (!settled) finish(null);
      },
      { once: true }
    );

    tasks.forEach((run) => {
      Promise.resolve()
        .then(() => run(controller.signal))
        .then((result) => {
          if (settled) return;
          if (result !== null && result !== undefined) {
            finish(result);
            return;
          }
          remaining -= 1;
          if (remaining <= 0) finish(null);
        })
        .catch(() => {
          if (settled) return;
          remaining -= 1;
          if (remaining <= 0) finish(null);
        });
    });
  });
}

/**
 * Decides whether the player should automatically query /api/subtitles in the
 * background when a mirror returns zero subtitle tracks.
 */
export function shouldAutoTriggerSubtitleFallback(params: {
  embeddedOrServerTrackCount: number;
  preferredSubtitleLang: string | null;
  alreadyAttemptedForKey: boolean;
  isLiveMedia: boolean;
  isOfflineMedia: boolean;
  hasIdentifier: boolean;
}): boolean {
  if (
    params.isLiveMedia ||
    params.isOfflineMedia ||
    !params.hasIdentifier ||
    params.alreadyAttemptedForKey
  ) {
    return false;
  }
  if (params.embeddedOrServerTrackCount > 0) {
    return false;
  }
  // Respect an explicit sticky "Off" preference unless user manually toggles CC later
  if (params.preferredSubtitleLang === 'off') {
    return false;
  }
  return true;
}

/**
 * Decides whether a sustained buffering stall should trigger a hot swap to the
 * next mirror or warmed backup server.
 */
export function shouldSwapOnSustainedStall(params: {
  stallElapsedMs: number;
  swapsDoneForEpisode: number;
  isPaused: boolean;
  isAdActive: boolean;
  isLiveMedia: boolean;
  isOfflineMedia: boolean;
  thresholdMs?: number;
  maxSwaps?: number;
}): boolean {
  if (params.isPaused || params.isAdActive || params.isOfflineMedia) {
    return false;
  }
  const threshold = params.thresholdMs ?? STREAM_RELIABILITY_CONFIG.sustainedStallSwapMs;
  const maxSwaps = params.maxSwaps ?? STREAM_RELIABILITY_CONFIG.maxStallHotSwapsPerEpisode;
  if (params.swapsDoneForEpisode >= maxSwaps) {
    return false;
  }
  return params.stallElapsedMs >= threshold;
}

/**
 * Deduplicates newly discovered fallback subtitles against any existing tracks
 * (keeping custom user uploads untouched).
 */
export function mergeFallbackSubtitles<T extends { label: string; lang: string; url: string; isCustomUpload?: boolean }>(
  existing: readonly T[],
  incoming: readonly T[]
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of existing) {
    const key = `${item.lang.toLowerCase()}::${item.label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  for (const item of incoming) {
    if (!item?.url) continue;
    const key = `${item.lang.toLowerCase()}::${item.label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

export interface HedgedRaceCandidate<T> {
  serverId: string;
  run: (signal: AbortSignal) => Promise<T | null | undefined>;
}

export interface HedgedRaceResult<T> {
  serverId: string;
  payload: T;
  latencyMs: number;
  hedged: boolean;
}

/**
 * Starts primary immediately. If it hasn't delivered a playable result within
 * `hedgeDelayMs`, launches backup candidates concurrently and resolves immediately
 * with the first valid winner. Slower finishers can still persist via `onLateResult`.
 */
export async function raceHedgedStreamResolvers<T>(params: {
  primary: HedgedRaceCandidate<T>;
  hedges: ReadonlyArray<HedgedRaceCandidate<T>>;
  isPlayable: (payload: T) => boolean;
  hedgeDelayMs?: number;
  maxTotalMs?: number;
  onLateResult?: (serverId: string, payload: T) => void;
}): Promise<HedgedRaceResult<T> | null> {
  const {
    primary,
    hedges,
    isPlayable,
    hedgeDelayMs = 650,
    maxTotalMs = 8500,
    onLateResult
  } = params;

  const startedAt = Date.now();
  const abortController = new AbortController();
  let settled = false;
  let hedgeStarted = false;
  let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | null = null;

  const totalCandidates = 1 + hedges.length;
  let launchedCount = 0;
  let finishedCount = 0;

  return new Promise<HedgedRaceResult<T> | null>((resolve) => {
    const clearTimers = () => {
      if (hedgeTimer !== null) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      if (totalTimer !== null) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
    };

    const finishWinner = (serverId: string, payload: T, wasHedged: boolean) => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve({
        serverId,
        payload,
        latencyMs: Date.now() - startedAt,
        hedged: wasHedged
      });
    };

    const finishNull = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      abortController.abort();
      resolve(null);
    };

    const launch = (candidate: HedgedRaceCandidate<T>, isHedge: boolean) => {
      launchedCount += 1;
      Promise.resolve()
        .then(() => candidate.run(abortController.signal))
        .then((payload) => {
          finishedCount += 1;
          const valid = payload !== null && payload !== undefined && isPlayable(payload);
          if (valid) {
            if (!settled) {
              finishWinner(candidate.serverId, payload, isHedge);
            } else {
              onLateResult?.(candidate.serverId, payload);
            }
            return;
          }
          // If primary returned empty/unplayable quickly, launch hedges immediately
          if (!settled && !isHedge && !hedgeStarted && hedges.length > 0) {
            startHedges();
            return;
          }
          if (!settled && finishedCount >= launchedCount && (hedgeStarted || hedges.length === 0)) {
            finishNull();
          }
        })
        .catch(() => {
          finishedCount += 1;
          if (!settled && !isHedge && !hedgeStarted && hedges.length > 0) {
            startHedges();
            return;
          }
          if (!settled && finishedCount >= totalCandidates) {
            finishNull();
          } else if (!settled && finishedCount >= launchedCount && (hedgeStarted || hedges.length === 0)) {
            finishNull();
          }
        });
    };

    const startHedges = () => {
      if (settled || hedgeStarted || hedges.length === 0) return;
      hedgeStarted = true;
      if (hedgeTimer !== null) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      hedges.forEach((h) => launch(h, true));
    };

    totalTimer = setTimeout(() => {
      finishNull();
    }, maxTotalMs);

    if (hedges.length > 0) {
      hedgeTimer = setTimeout(startHedges, hedgeDelayMs);
    }

    launch(primary, false);
  });
}

