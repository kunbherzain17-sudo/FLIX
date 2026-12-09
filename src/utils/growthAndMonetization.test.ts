import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUR_K_PASS_DURATION_MS,
  formatRemainingPassTime,
  getRemaining4KPassMs,
  getRemainingSharesNeeded,
  getShareUnlockState,
  is1080pUnlocked,
  is4KUnlocked,
  isQualityHeightLocked,
  recordFriendShare
} from './growthAndMonetization';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    }
  };
}

test('1080p and 4K stay locked until 3 friend shares are recorded', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  let state = getShareUnlockState(storage, baseNow);
  assert.equal(state.shareCount, 0);
  assert.equal(is1080pUnlocked(state), false);
  assert.equal(is4KUnlocked(state, baseNow), false);
  assert.equal(isQualityHeightLocked(720, state, baseNow), false);
  assert.equal(isQualityHeightLocked(null, state, baseNow), false);
  assert.equal(isQualityHeightLocked(1080, state, baseNow), true);
  assert.equal(isQualityHeightLocked(2160, state, baseNow), true);
  assert.equal(getRemainingSharesNeeded(state), 3);

  state = recordFriendShare('whatsapp', 'movie:1', storage, baseNow + 100);
  state = recordFriendShare('telegram', 'movie:1', storage, baseNow + 200);
  assert.equal(state.shareCount, 2);
  assert.equal(is1080pUnlocked(state), false);
  assert.equal(is4KUnlocked(state, baseNow + 200), false);
  assert.equal(getRemainingSharesNeeded(state), 1);

  // 3rd real share unlocks 1080p Lifetime + 24h 4K Pass
  const thirdTime = baseNow + 300;
  state = recordFriendShare('whatsapp', 'movie:1', storage, thirdTime);
  assert.equal(state.shareCount, 3);
  assert.equal(getRemainingSharesNeeded(state), 0);
  assert.equal(is1080pUnlocked(state), true);
  assert.equal(is4KUnlocked(state, thirdTime), true);
  assert.equal(isQualityHeightLocked(1080, state, thirdTime), false);
  assert.equal(isQualityHeightLocked(2160, state, thirdTime), false);
  assert.equal(state.pass4KExpiresAt, thirdTime + FOUR_K_PASS_DURATION_MS);
  assert.equal(getRemaining4KPassMs(state, thirdTime), FOUR_K_PASS_DURATION_MS);
});

test('24h 4K pass expires while 1080p remains unlocked for lifetime, and renews on fresh share', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  recordFriendShare('whatsapp', 'tv:1', storage, t0);
  recordFriendShare('telegram', 'tv:1', storage, t0 + 10);
  const unlocked = recordFriendShare('whatsapp', 'tv:1', storage, t0 + 20);

  const after25Hours = t0 + 20 + FOUR_K_PASS_DURATION_MS + 3_600_000;
  assert.equal(is1080pUnlocked(unlocked), true);
  assert.equal(is4KUnlocked(unlocked, after25Hours), false);
  assert.equal(isQualityHeightLocked(1080, unlocked, after25Hours), false);
  assert.equal(isQualityHeightLocked(2160, unlocked, after25Hours), true);

  // Sharing again after expiry renews the 24h 4K pass
  const renewed = recordFriendShare('telegram', 'tv:1', storage, after25Hours);
  assert.equal(is4KUnlocked(renewed, after25Hours), true);
  assert.equal(renewed.pass4KExpiresAt, after25Hours + FOUR_K_PASS_DURATION_MS);
  assert.equal(formatRemainingPassTime(90 * 60000), '1h 30m');
});
