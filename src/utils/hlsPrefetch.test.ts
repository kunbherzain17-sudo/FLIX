import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSegmentReadAheadMap,
  resolveHlsUpstreamTimeoutMs,
  resolveM3u8CacheTtlMs
} from './hlsPrefetch';

describe('hlsPrefetch helpers', () => {
  it('builds ordered read-ahead targets for VOD media playlists', () => {
    const m3u8 = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXTINF:4.0,',
      '/api/hls-proxy?url=' + encodeURIComponent('https://cdn.example.com/seg0.ts'),
      '#EXTINF:4.0,',
      '/api/hls-proxy?url=' + encodeURIComponent('https://cdn.example.com/seg1.ts'),
      '#EXTINF:4.0,',
      '/api/hls-proxy?url=' + encodeURIComponent('https://cdn.example.com/seg2.ts') + '&apid=257',
      '#EXTINF:4.0,',
      '/api/hls-proxy?url=' + encodeURIComponent('https://cdn.example.com/seg3.ts') + '&strictHd=1',
      '#EXT-X-ENDLIST'
    ].join('\n');

    const map = buildSegmentReadAheadMap(m3u8, 2);
    const after0 = map.get('https://cdn.example.com/seg0.ts');
    assert.ok(after0);
    assert.equal(after0.length, 2);
    assert.equal(after0[0].cacheKey, 'https://cdn.example.com/seg1.ts');
    assert.equal(after0[1].cacheKey, 'https://cdn.example.com/seg2.ts|apid=257');
    assert.equal(after0[1].apid, 257);

    const after2 = map.get('https://cdn.example.com/seg2.ts|apid=257');
    assert.ok(after2);
    assert.equal(after2.length, 1);
    assert.equal(after2[0].strictHd, true);
    assert.equal(map.get('https://cdn.example.com/seg3.ts|strictHd=1'), undefined);
  });

  it('skips master playlists and live sliding playlists', () => {
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\n/api/hls-proxy?url=https%3A%2F%2Fcdn.example.com%2F1080.m3u8';
    assert.equal(buildSegmentReadAheadMap(master, 2).size, 0);

    const live = '#EXTM3U\n#EXTINF:4.0,\n/api/hls-proxy?url=https%3A%2F%2Fcdn.example.com%2Flive1.ts';
    assert.equal(buildSegmentReadAheadMap(live, 2).size, 0);
  });

  it('applies tighter playlist timeout and 15-minute VOD playlist cache TTL', () => {
    assert.equal(resolveHlsUpstreamTimeoutMs(true), 6500);
    assert.equal(resolveHlsUpstreamTimeoutMs(false), 9000);
    assert.equal(resolveM3u8CacheTtlMs('#EXTM3U\n#EXTINF:4.0,\nseg.ts'), 1500);
    assert.equal(resolveM3u8CacheTtlMs('#EXTM3U\n#EXTINF:4.0,\nseg.ts\n#EXT-X-ENDLIST'), 15 * 60 * 1000);
  });
});
