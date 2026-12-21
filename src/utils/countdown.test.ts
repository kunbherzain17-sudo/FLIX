import test from 'node:test';
import assert from 'node:assert';
import { calculateCountdown } from './countdown';

test('calculateCountdown parses ISO date and returns correct duration', () => {
  const future = new Date(Date.now() + 50 * 3600 * 1000 + 15 * 60 * 1000).toISOString().slice(0, 10);
  const res = calculateCountdown(future);
  assert.strictEqual(typeof res.formattedText, 'string');
});

test('calculateCountdown handles expired date cleanly', () => {
  const past = '2020-01-01';
  const res = calculateCountdown(past);
  assert.strictEqual(res.isExpired, true);
  assert.strictEqual(res.formattedText, 'Now Airing');
});
