export interface ReferralState {
  code: string;
  points: number;
  invitesCount: number;
  rewardDaysEarned: number;
  maxRewardDays: number;
  redeemedFriendCode?: string | null;
}

export const REFERRAL_STORAGE_KEY = 'stardusty_referral_state_v1';
export const REFERRAL_MAX_REWARD_DAYS = 10;
export const REFERRAL_POINTS_PER_INVITE = 100;

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

export function normalizeReferralCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export function parseReferralCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const code = normalizeReferralCode(params.get('ref') || '');
    return code.length >= 5 ? code : null;
  } catch {
    return null;
  }
}

export function buildReferralInviteUrl(origin: string, code: string): string {
  const clean = normalizeReferralCode(code);
  return `${origin.replace(/\/$/, '')}/?ref=${encodeURIComponent(clean)}`;
}

function generateLocalCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SD';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function loadReferralState(storage?: Storage): ReferralState {
  const store = getStorage(storage);
  if (!store) {
    return {
      code: generateLocalCode(),
      points: 0,
      invitesCount: 0,
      rewardDaysEarned: 0,
      maxRewardDays: REFERRAL_MAX_REWARD_DAYS,
      redeemedFriendCode: null
    };
  }
  try {
    const raw = JSON.parse(store.getItem(REFERRAL_STORAGE_KEY) || 'null') as Partial<ReferralState> | null;
    if (raw && typeof raw.code === 'string' && raw.code.length >= 5) {
      return {
        code: normalizeReferralCode(raw.code),
        points: Math.max(0, Number(raw.points) || 0),
        invitesCount: Math.max(0, Number(raw.invitesCount) || 0),
        rewardDaysEarned: Math.min(REFERRAL_MAX_REWARD_DAYS, Math.max(0, Number(raw.rewardDaysEarned) || 0)),
        maxRewardDays: REFERRAL_MAX_REWARD_DAYS,
        redeemedFriendCode: typeof raw.redeemedFriendCode === 'string' ? raw.redeemedFriendCode : null
      };
    }
  } catch {
    // ignore parse error
  }
  const initial: ReferralState = {
    code: generateLocalCode(),
    points: 0,
    invitesCount: 0,
    rewardDaysEarned: 0,
    maxRewardDays: REFERRAL_MAX_REWARD_DAYS,
    redeemedFriendCode: null
  };
  saveReferralState(initial, store);
  return initial;
}

export function saveReferralState(state: ReferralState, storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function computeCanRedeemFriendCode(
  myState: ReferralState,
  rawFriendCode: string
): { ok: boolean; reason?: string; code?: string } {
  const friendCode = normalizeReferralCode(rawFriendCode);
  if (friendCode.length < 5) {
    return { ok: false, reason: 'Please enter a valid invite code.' };
  }
  if (friendCode === myState.code) {
    return { ok: false, reason: 'You cannot redeem your own invite code.' };
  }
  if (myState.redeemedFriendCode) {
    return { ok: false, reason: 'You already redeemed an invite code on this device.' };
  }
  return { ok: true, code: friendCode };
}

export async function syncReferralWithServer(code: string): Promise<ReferralState | null> {
  const clean = normalizeReferralCode(code);
  if (!clean) return null;
  try {
    const res = await fetch(`/api/referrals/${encodeURIComponent(clean)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ReferralState>;
    const current = loadReferralState();
    const merged: ReferralState = {
      code: current.code,
      points: Math.max(current.points, Number(data.points) || 0),
      invitesCount: Math.max(current.invitesCount, Number(data.invitesCount) || 0),
      rewardDaysEarned: Math.min(
        REFERRAL_MAX_REWARD_DAYS,
        Math.max(current.rewardDaysEarned, Number(data.rewardDaysEarned) || 0)
      ),
      maxRewardDays: REFERRAL_MAX_REWARD_DAYS,
      redeemedFriendCode: current.redeemedFriendCode || data.redeemedFriendCode || null
    };
    saveReferralState(merged);
    return merged;
  } catch {
    return null;
  }
}

export async function redeemFriendReferralCode(
  friendCodeRaw: string
): Promise<{ ok: boolean; message: string; state: ReferralState; grantedDay: boolean }> {
  const current = loadReferralState();
  const check = computeCanRedeemFriendCode(current, friendCodeRaw);
  if (!check.ok || !check.code) {
    return { ok: false, message: check.reason || 'Invalid code.', state: current, grantedDay: false };
  }
  try {
    const res = await fetch('/api/referrals/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ myCode: current.code, friendCode: check.code })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        message: typeof data?.error === 'string' ? data.error : 'Could not redeem invite code.',
        state: current,
        grantedDay: false
      };
    }
    const next: ReferralState = {
      code: current.code,
      points: Math.max(current.points + REFERRAL_POINTS_PER_INVITE, Number(data?.points) || 0),
      invitesCount: Math.max(current.invitesCount, Number(data?.invitesCount) || 0),
      rewardDaysEarned: Math.min(
        REFERRAL_MAX_REWARD_DAYS,
        Math.max(current.rewardDaysEarned + 1, Number(data?.rewardDaysEarned) || 0)
      ),
      maxRewardDays: REFERRAL_MAX_REWARD_DAYS,
      redeemedFriendCode: check.code
    };
    saveReferralState(next);
    return {
      ok: true,
      message: 'Invite redeemed! You and your friend both earned 1 Day Free Ad-Free Premium (+100 pts).',
      state: next,
      grantedDay: true
    };
  } catch {
    return {
      ok: false,
      message: 'Network error while verifying invite code.',
      state: current,
      grantedDay: false
    };
  }
}
