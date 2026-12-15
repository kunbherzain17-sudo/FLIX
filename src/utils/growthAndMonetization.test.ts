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

test('1080p and 4K are always unlocked for all users without share gates', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  let state = getShareUnlockState(storage, baseNow);
  assert.equal(is1080pUnlocked(state), true);
  assert.equal(is4KUnlocked(state, baseNow), true);
  assert.equal(isQualityHeightLocked(720, state, baseNow), false);
  assert.equal(isQualityHeightLocked(null, state, baseNow), false);
  assert.equal(isQualityHeightLocked(1080, state, baseNow), false);
  assert.equal(isQualityHeightLocked(2160, state, baseNow), false);
  assert.equal(getRemainingSharesNeeded(state), 0);

  state = recordFriendShare('whatsapp', 'movie:1', storage, baseNow + 100);
  assert.equal(is1080pUnlocked(state), true);
  assert.equal(is4KUnlocked(state, baseNow + 100), true);
  assert.equal(getRemainingSharesNeeded(state), 0);
  assert.equal(formatRemainingPassTime(90 * 60000), '1h 30m');
});
