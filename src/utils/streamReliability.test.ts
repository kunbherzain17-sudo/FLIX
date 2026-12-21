import test from 'node:test';
import assert from 'node:assert/strict';
import { recordServerOutcome, resetServerHealth } from './streamHealth';
import {
  mergeFallbackSubtitles,
  pickHotBackupServer,
  pickInitialServer,
  pickNextHealthyFailoverServer,
  raceFirstHealthyProbe,
  raceHedgedStreamResolvers,
  rankServersByHealth,
  shouldAutoTriggerSubtitleFallback,
  shouldSwapOnSustainedStall
} from './streamReliability';

test('rankServersByHealth and pickInitialServer avoid offline servers and prioritize fast ones', () => {
  resetServerHealth();
  const candidates = ['nitro', 'vidqueen_auto', 'vidgold', 'vidbolt'] as const;

  // Fail nitro twice so it cools down as offline
  recordServerOutcome('nitro', { ok: false });
  recordServerOutcome('nitro', { ok: false });
  // Mark vidgold fast 1080p
  recordServerOutcome('vidgold', { ok: true, latencyMs: 420, maxHeight: 1080 });

  const ranked = rankServersByHealth(candidates, 'nitro');
  assert.equal(ranked[0], 'vidgold');
  assert.equal(ranked[ranked.length - 1], 'nitro');
  assert.equal(pickInitialServer(candidates, 'nitro'), 'vidgold');

  resetServerHealth();
});

test('pickNextHealthyFailoverServer and pickHotBackupServer pick the healthiest untouched mirror', () => {
  resetServerHealth();
  const candidates = ['vidqueen_auto', 'vidgold', 'vidmario', 'vidbolt'] as const;
  recordServerOutcome('vidgold', { ok: false });
  recordServerOutcome('vidgold', { ok: false });
  recordServerOutcome('vidbolt', { ok: true, latencyMs: 380, maxHeight: 1080 });

  const next = pickNextHealthyFailoverServer(candidates, new Set(['vidqueen_auto']));
  assert.equal(next, 'vidbolt');

  const backup = pickHotBackupServer(candidates, 'vidqueen_auto');
  assert.equal(backup, 'vidbolt');

  assert.equal(
    pickNextHealthyFailoverServer(candidates, new Set(candidates)),
    null
  );
  resetServerHealth();
});

test('raceFirstHealthyProbe resolves immediately with first non-null winner and cancels losers', async () => {
  let loserAborted = false;
  const winner = await raceFirstHealthyProbe(
    [
      async () => {
        await new Promise((r) => setTimeout(r, 15));
        return null;
      },
      async () => {
        await new Promise((r) => setTimeout(r, 35));
        return 'fast-mirror';
      },
      async (signal) => {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 400);
          signal.addEventListener('abort', () => {
            loserAborted = true;
            clearTimeout(t);
            resolve();
          });
        });
        return 'slow-mirror';
      }
    ],
    { timeoutMs: 500 }
  );
  assert.equal(winner, 'fast-mirror');
  assert.equal(loserAborted, true);

  const none = await raceFirstHealthyProbe([async () => null], { timeoutMs: 200 });
  assert.equal(none, null);
});

test('shouldAutoTriggerSubtitleFallback respects empty tracks, sticky Off, live/offline, and dedupe flags', () => {
  const base = {
    embeddedOrServerTrackCount: 0,
    preferredSubtitleLang: null as string | null,
    alreadyAttemptedForKey: false,
    isLiveMedia: false,
    isOfflineMedia: false,
    hasIdentifier: true
  };
  assert.equal(shouldAutoTriggerSubtitleFallback(base), true);
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, preferredSubtitleLang: 'en' }),
    true
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, preferredSubtitleLang: 'off' }),
    false
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, embeddedOrServerTrackCount: 2 }),
    false
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, alreadyAttemptedForKey: true }),
    false
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, isLiveMedia: true }),
    false
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, isOfflineMedia: true }),
    false
  );
  assert.equal(
    shouldAutoTriggerSubtitleFallback({ ...base, hasIdentifier: false }),
    false
  );
});

test('shouldSwapOnSustainedStall guards paused, ads, offline, threshold, and max swaps', () => {
  const base = {
    stallElapsedMs: 4200,
    swapsDoneForEpisode: 0,
    isPaused: false,
    isAdActive: false,
    isLiveMedia: false,
    isOfflineMedia: false
  };
  assert.equal(shouldSwapOnSustainedStall(base), true);
  assert.equal(shouldSwapOnSustainedStall({ ...base, stallElapsedMs: 2000 }), false);
  assert.equal(shouldSwapOnSustainedStall({ ...base, swapsDoneForEpisode: 3 }), false);
  assert.equal(shouldSwapOnSustainedStall({ ...base, isPaused: true }), false);
  assert.equal(shouldSwapOnSustainedStall({ ...base, isAdActive: true }), false);
  assert.equal(shouldSwapOnSustainedStall({ ...base, isOfflineMedia: true }), false);
});

test('mergeFallbackSubtitles deduplicates tracks while preserving custom uploads', () => {
  const merged = mergeFallbackSubtitles(
    [{ label: 'English', lang: 'en', url: '/custom.vtt', isCustomUpload: true }],
    [
      { label: 'English', lang: 'en', url: '/api/subtitle-proxy?url=dup' },
      { label: 'Hindi', lang: 'hi', url: '/api/subtitle-proxy?url=hi' }
    ]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].url, '/custom.vtt');
  assert.equal(merged[1].lang, 'hi');
});

test('raceHedgedStreamResolvers beats a slow primary with a fast hedge and delivers late winners for hot caching', async () => {
  const lateCached: string[] = [];
  const winner = await raceHedgedStreamResolvers<{ streams: string[] }>({
    primary: {
      serverId: 'vidqueen_auto',
      run: async () => {
        await new Promise((r) => setTimeout(r, 120));
        return { streams: ['https://cdn/slow.m3u8'] };
      }
    },
    hedges: [
      {
        serverId: 'vidbolt',
        run: async () => {
          await new Promise((r) => setTimeout(r, 10));
          return { streams: ['https://cdn/fast.m3u8'] };
        }
      },
      {
        serverId: 'vidmario',
        run: async () => {
          await new Promise((r) => setTimeout(r, 60));
          return { streams: [] };
        }
      }
    ],
    isPlayable: (p) => p.streams.length > 0,
    hedgeDelayMs: 25,
    maxTotalMs: 500,
    onLateResult: (serverId) => lateCached.push(serverId)
  });

  assert.equal(winner?.serverId, 'vidbolt');
  assert.equal(winner?.hedged, true);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(lateCached, ['vidqueen_auto']);
});

test('raceHedgedStreamResolvers immediately triggers hedges when primary fails or returns empty', async () => {
  const startedAt = Date.now();
  const winner = await raceHedgedStreamResolvers<{ streams: string[] }>({
    primary: {
      serverId: 'vidqueen_auto',
      run: async () => ({ streams: [] })
    },
    hedges: [
      {
        serverId: 'nitro',
        run: async () => ({ streams: ['https://cdn/nitro.m3u8'] })
      }
    ],
    isPlayable: (p) => p.streams.length > 0,
    hedgeDelayMs: 400,
    maxTotalMs: 600
  });
  assert.equal(winner?.serverId, 'nitro');
  assert.ok(Date.now() - startedAt < 250);
});

