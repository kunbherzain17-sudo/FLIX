export const SHARE_UNLOCK_STORAGE_KEY = 'stardusty_share_unlock_v1';
export const SHARE_UNLOCK_EVENT = 'stardusty:share-unlock-changed';
export const REQUIRED_SHARES_FOR_UNLOCK = 3;
export const FOUR_K_PASS_DURATION_MS = 24 * 60 * 60 * 1000;

export type ShareChannel =
  | 'whatsapp'
  | 'telegram'
  | 'twitter'
  | 'facebook'
  | 'reddit'
  | 'email'
  | 'native';

export interface ShareUnlockHistoryEntry {
  channel: ShareChannel;
  targetKey?: string;
  timestamp: number;
}

export interface ShareUnlockState {
  shareCount: number;
  unlocked1080Lifetime: boolean;
  pass4KExpiresAt: number | null;
  lastSharedAt: number | null;
  history: ShareUnlockHistoryEntry[];
}

const DEFAULT_SHARE_UNLOCK_STATE: ShareUnlockState = {
  shareCount: 0,
  unlocked1080Lifetime: false,
  pass4KExpiresAt: null,
  lastSharedAt: null,
  history: []
};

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

export function getShareUnlockState(storage?: Storage, now: number = Date.now()): ShareUnlockState {
  const store = getSafeStorage(storage);
  if (!store) return { ...DEFAULT_SHARE_UNLOCK_STATE };

  try {
    const raw = store.getItem(SHARE_UNLOCK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHARE_UNLOCK_STATE };
    const parsed = JSON.parse(raw) as Partial<ShareUnlockState>;
    const shareCount =
      typeof parsed.shareCount === 'number' && Number.isFinite(parsed.shareCount)
        ? Math.max(0, Math.floor(parsed.shareCount))
        : 0;
    const unlocked1080Lifetime =
      Boolean(parsed.unlocked1080Lifetime) || shareCount >= REQUIRED_SHARES_FOR_UNLOCK;
    const pass4KExpiresAt =
      typeof parsed.pass4KExpiresAt === 'number' && Number.isFinite(parsed.pass4KExpiresAt)
        ? parsed.pass4KExpiresAt
        : null;
    const lastSharedAt =
      typeof parsed.lastSharedAt === 'number' && Number.isFinite(parsed.lastSharedAt)
        ? parsed.lastSharedAt
        : null;
    const history = Array.isArray(parsed.history) ? parsed.history.slice(-20) : [];

    void now;
    return {
      shareCount,
      unlocked1080Lifetime,
      pass4KExpiresAt,
      lastSharedAt,
      history
    };
  } catch {
    return { ...DEFAULT_SHARE_UNLOCK_STATE };
  }
}

export function recordFriendShare(
  channel: ShareChannel,
  targetKey?: string,
  storage?: Storage,
  now: number = Date.now()
): ShareUnlockState {
  const current = getShareUnlockState(storage, now);
  const nextCount = current.shareCount + 1;
  const unlocked1080Lifetime =
    current.unlocked1080Lifetime || nextCount >= REQUIRED_SHARES_FOR_UNLOCK;

  let nextPass4KExpiresAt = current.pass4KExpiresAt;
  if (nextCount >= REQUIRED_SHARES_FOR_UNLOCK) {
    if (!nextPass4KExpiresAt || nextPass4KExpiresAt <= now) {
      nextPass4KExpiresAt = now + FOUR_K_PASS_DURATION_MS;
    }
  }

  const nextState: ShareUnlockState = {
    shareCount: nextCount,
    unlocked1080Lifetime,
    pass4KExpiresAt: nextPass4KExpiresAt,
    lastSharedAt: now,
    history: [
      ...current.history,
      {
        channel,
        ...(targetKey ? { targetKey } : {}),
        timestamp: now
      }
    ].slice(-20)
  };

  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(SHARE_UNLOCK_STORAGE_KEY, JSON.stringify(nextState));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(SHARE_UNLOCK_EVENT, { detail: nextState }));
      }
    } catch {
      // Ignore storage error
    }
  }

  return nextState;
}

export function is1080pUnlocked(state: ShareUnlockState): boolean {
  return Boolean(state.unlocked1080Lifetime || state.shareCount >= REQUIRED_SHARES_FOR_UNLOCK);
}

export function is4KUnlocked(state: ShareUnlockState, now: number = Date.now()): boolean {
  return Boolean(
    state.shareCount >= REQUIRED_SHARES_FOR_UNLOCK &&
      typeof state.pass4KExpiresAt === 'number' &&
      state.pass4KExpiresAt > now
  );
}

export function getRemaining4KPassMs(state: ShareUnlockState, now: number = Date.now()): number {
  if (!is4KUnlocked(state, now) || !state.pass4KExpiresAt) return 0;
  return Math.max(0, state.pass4KExpiresAt - now);
}

export function formatRemainingPassTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${minutes}m`;
}

export function getRemainingSharesNeeded(state: ShareUnlockState): number {
  return Math.max(0, REQUIRED_SHARES_FOR_UNLOCK - state.shareCount);
}

export function isQualityHeightLocked(
  height: number | null,
  state: ShareUnlockState,
  now: number = Date.now()
): boolean {
  if (height === null || height <= 720) return false;
  if (height >= 2160) return !is4KUnlocked(state, now);
  if (height >= 1080) return !is1080pUnlocked(state);
  return false;
}
