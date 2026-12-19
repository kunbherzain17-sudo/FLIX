import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReferralInviteUrl,
  computeCanRedeemFriendCode,
  normalizeReferralCode,
  parseReferralCodeFromSearch
} from './referrals';

test('referral code parsing, normalization, and invite URL builder work cleanly', () => {
  assert.equal(normalizeReferralCode('sd-8k 4m9q'), 'SD8K4M9Q');
  assert.equal(parseReferralCodeFromSearch('?ref=sd8k4m9q'), 'SD8K4M9Q');
  assert.equal(parseReferralCodeFromSearch('?tab=home'), null);
  assert.equal(buildReferralInviteUrl('https://stardusty.net/', 'SD8K4M9Q'), 'https://stardusty.net/?ref=SD8K4M9Q');
});

test('computeCanRedeemFriendCode blocks self-referral and duplicate redemption', () => {
  const state = {
    code: 'SD111111',
    points: 0,
    invitesCount: 0,
    rewardDaysEarned: 0,
    maxRewardDays: 10,
    redeemedFriendCode: null
  };
  assert.equal(computeCanRedeemFriendCode(state, 'SD111111').ok, false);
  assert.equal(computeCanRedeemFriendCode(state, 'SD222222').ok, true);
  assert.equal(
    computeCanRedeemFriendCode({ ...state, redeemedFriendCode: 'SD222222' }, 'SD333333').ok,
    false
  );
});
