export const REFERRAL_STATE_STORAGE_KEY = 'stardusty_referral_state_v1';
export const REFERRAL_EVENT = 'stardusty:referral-changed';
export const MAX_REFERRAL_REWARD_DAYS = 10;
export const POINTS_PER_INVITE = 100;

export interface ReferralAccountState {
  myCode: string;
  myDeviceId: string;
  invitesCount: number;
  daysEarned: number;
  points: number;
  redeemedCode: string | null;
  pendingRefCode: string | null;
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

function generateShortCode(prefix = 'SD'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}${out}`;
}

export function normalizeReferralCode(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

export function loadReferralState(storage?: Storage): ReferralAccountState {
  const store = getSafeStorage(storage);
  if (!store) {
    return {
      myCode: generateShortCode(),
      myDeviceId: `usr_${Math.random().toString(36).slice(2, 10)}`,
      invitesCount: 0,
      daysEarned: 0,
      points: 0,
      redeemedCode: null,
      pendingRefCode: null
    };
  }
  try {
    const raw = store.getItem(REFERRAL_STATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReferralAccountState>;
      if (parsed.myCode && parsed.myDeviceId) {
        return {
          myCode: normalizeReferralCode(parsed.myCode),
          myDeviceId: String(parsed.myDeviceId),
          invitesCount: Math.max(0, Number(parsed.invitesCount) || 0),
          daysEarned: Math.min(MAX_REFERRAL_REWARD_DAYS, Math.max(0, Number(parsed.daysEarned) || 0)),
          points: Math.max(0, Number(parsed.points) || 0),
          redeemedCode: parsed.redeemedCode ? normalizeReferralCode(parsed.redeemedCode) : null,
          pendingRefCode: parsed.pendingRefCode ? normalizeReferralCode(parsed.pendingRefCode) : null
        };
      }
    }
  } catch {
    // create fresh account below
  }

  const fresh: ReferralAccountState = {
    myCode: generateShortCode(),
    myDeviceId: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    invitesCount: 0,
    daysEarned: 0,
    points: 0,
    redeemedCode: null,
    pendingRefCode: null
  };
  saveReferralState(fresh, store);
  return fresh;
}

export function saveReferralState(next: ReferralAccountState, storage?: Storage): ReferralAccountState {
  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(REFERRAL_STATE_STORAGE_KEY, JSON.stringify(next));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(REFERRAL_EVENT, { detail: next }));
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function buildReferralInviteUrl(code: string, origin?: string): string {
  const cleanOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://stardusty.net');
  return `${cleanOrigin.replace(/\/+$/, '')}/?ref=${encodeURIComponent(normalizeReferralCode(code))}`;
}

export function capturePendingReferralFromSearch(search: string, storage?: Storage): string | null {
  try {
    const params = new URLSearchParams(search);
    const rawRef = normalizeReferralCode(params.get('ref'));
    if (!rawRef || rawRef.length < 4) return null;
    const state = loadReferralState(storage);
    if (rawRef === state.myCode || state.redeemedCode) return null;
    const next = { ...state, pendingRefCode: rawRef };
    saveReferralState(next, storage);
    return rawRef;
  } catch {
    return null;
  }
}

export function applyServerReferralStats(
  stats: { invitesCount?: number; daysEarned?: number; points?: number },
  storage?: Storage
): ReferralAccountState {
  const current = loadReferralState(storage);
  const invitesCount = Math.max(current.invitesCount, Number(stats.invitesCount) || 0);
  const daysEarned = Math.min(
    MAX_REFERRAL_REWARD_DAYS,
    Math.max(current.daysEarned, Number(stats.daysEarned) || 0)
  );
  const points = Math.max(current.points, Number(stats.points) || invitesCount * POINTS_PER_INVITE);
  return saveReferralState(
    {
      ...current,
      invitesCount,
      daysEarned,
      points
    },
    storage
  );
}
