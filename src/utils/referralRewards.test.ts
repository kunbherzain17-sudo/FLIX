import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyServerReferralStats,
  buildReferralInviteUrl,
  capturePendingReferralFromSearch,
  loadReferralState,
  MAX_REFERRAL_REWARD_DAYS
} from './referralRewards';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.get(key) ?? null; }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, value); }
}

test('referralRewards captures ?ref=, generates share URL, and enforces 10-day max cap', () => {
  const storage = new MemoryStorage();
  const state = loadReferralState(storage);
  assert.ok(state.myCode.startsWith('SD'));
  assert.equal(
    buildReferralInviteUrl('SD999K', 'https://stardusty.net'),
    'https://stardusty.net/?ref=SD999K'
  );

  const captured = capturePendingReferralFromSearch('?ref=SDFRIEND1', storage);
  assert.equal(captured, 'SDFRIEND1');
  assert.equal(loadReferralState(storage).pendingRefCode, 'SDFRIEND1');

  // Self referral must be ignored
  assert.equal(capturePendingReferralFromSearch(`?ref=${state.myCode}`, storage), null);

  const capped = applyServerReferralStats({ invitesCount: 14, daysEarned: 14, points: 1400 }, storage);
  assert.equal(capped.daysEarned, MAX_REFERRAL_REWARD_DAYS);
  assert.equal(capped.points, 1400);
});
