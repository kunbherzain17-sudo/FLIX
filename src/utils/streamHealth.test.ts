import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatServerHealthBadge,
  getServerHealthStatus,
  recordServerOutcome,
  resetServerHealth,
  shouldSkipServerInAutoFailover,
  sortServersByHealth
} from './streamHealth';

test('streamHealth promotes fast verified servers and deprioritizes failing sources', () => {
  resetServerHealth();
  const t0 = 1_700_000_000_000;

  recordServerOutcome('vidbolt', { ok: true, latencyMs: 650, maxHeight: 2160, now: t0 });
  recordServerOutcome('vidgold', { ok: false, now: t0 });
  recordServerOutcome('vidgold', { ok: false, now: t0 + 1000 });

  assert.equal(getServerHealthStatus('vidbolt', t0 + 2000), 'fast');
  assert.equal(getServerHealthStatus('vidgold', t0 + 2000), 'offline');
  assert.equal(shouldSkipServerInAutoFailover('vidgold', t0 + 2000), true);
  assert.equal(shouldSkipServerInAutoFailover('vidbolt', t0 + 2000), false);
  assert.equal(formatServerHealthBadge('vidbolt', t0 + 2000)?.label, 'Fast');
  assert.equal(formatServerHealthBadge('vidgold', t0 + 2000)?.label, 'Unstable');

  const ordered = sortServersByHealth(
    [{ id: 'vidgold' }, { id: 'vidmario' }, { id: 'vidbolt' }],
    t0 + 2000
  );
  assert.equal(ordered[0].id, 'vidbolt');
  assert.equal(ordered[ordered.length - 1].id, 'vidgold');
});

test('streamHealth expires offline cooldown after 10 minutes', () => {
  resetServerHealth();
  const t0 = 1_700_000_000_000;
  recordServerOutcome('vidrift', { ok: false, now: t0 });
  recordServerOutcome('vidrift', { ok: false, now: t0 + 500 });

  assert.equal(shouldSkipServerInAutoFailover('vidrift', t0 + 60_000), true);
  assert.equal(shouldSkipServerInAutoFailover('vidrift', t0 + 11 * 60_000), false);
});
