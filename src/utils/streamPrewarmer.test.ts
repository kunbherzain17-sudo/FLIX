import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEpisodeCoalesceKey,
  buildStreamCacheKey,
  findAnyCachedResolvedStreamForEpisode,
  getInflightClientResolve,
  resolveStreamCoalesced,
  setCachedResolvedStream
} from './streamPrewarmer';

test('findAnyCachedResolvedStreamForEpisode hits cached DetailModal payload across server keys', () => {
  const media = {
    media_type: 'tv' as const,
    tmdbId: 991234,
    imdbId: 'tt9912345',
    title: 'Cache Hit Test Show'
  };
  const key = buildStreamCacheKey(media, 1, 1, 'vidqueen_auto');
  setCachedResolvedStream(key, {
    proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fexample.com%2Fmaster.m3u8'],
    timestamp: Date.now()
  });

  const hit = findAnyCachedResolvedStreamForEpisode(media, 1, 1, ['vidbolt', 'nitro']);
  assert.ok(hit, 'Expected cross-server episode cache hit');
  assert.equal(hit.serverId, 'vidqueen_auto');
  assert.equal(
    hit.payload.proxiedStreams?.[0],
    '/api/hls-proxy?url=https%3A%2F%2Fexample.com%2Fmaster.m3u8'
  );
});

test('findAnyCachedResolvedStreamForEpisode misses for a different episode number', () => {
  const media = {
    media_type: 'tv' as const,
    tmdbId: 991235,
    imdbId: 'tt9912346',
    title: 'Episode Isolation Show'
  };
  setCachedResolvedStream(buildStreamCacheKey(media, 1, 1, 'vidqueen_auto'), {
    proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fexample.com%2Fep1.m3u8'],
    timestamp: Date.now()
  });

  const miss = findAnyCachedResolvedStreamForEpisode(media, 1, 2, ['vidqueen_auto', 'vidbolt']);
  assert.equal(miss, null);
});

test('resolveStreamCoalesced shares one in-flight promise across DetailModal and player and cleans up after settling', async () => {
  const key = buildEpisodeCoalesceKey({
    media_type: 'tv',
    tmdbId: 991236,
    imdbId: 'tt9912347',
    title: 'Coalesce Test Show'
  }, 1, 3);
  let startCount = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });

  const p1 = resolveStreamCoalesced(key, async () => {
    startCount += 1;
    await gate;
    return { proxiedStreams: ['/api/hls-proxy?url=ok'], timestamp: Date.now() };
  });
  const p2 = getInflightClientResolve(key);
  const p3 = resolveStreamCoalesced(key, async () => {
    startCount += 1;
    return null;
  });

  assert.equal(p1, p2);
  assert.equal(p1, p3);
  release();
  const [r1, r3] = await Promise.all([p1, p3]);
  assert.equal(startCount, 1);
  assert.equal(r1?.proxiedStreams?.[0], '/api/hls-proxy?url=ok');
  assert.equal(r3?.proxiedStreams?.[0], '/api/hls-proxy?url=ok');
  assert.equal(getInflightClientResolve(key), null);
});
