import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSegmentReadAheadMap,
  isPoisonedDummySegment,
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

  it('detects poisoned 1x1 WebP/PNG/HTML stubs without flagging real media or AES keys', () => {
    const webp72 = Buffer.from(
      '524946464000000057454250565038580a00000010000000000000000000414c504802000000000056503820180000003001009d012a0100010001402625a400037000fefd366800',
      'hex'
    );
    assert.equal(isPoisonedDummySegment(webp72, 'video/mp2t'), true);

    const png70 = new Uint8Array(70);
    png70.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(isPoisonedDummySegment(png70, 'image/png'), true);

    // Partial range of a real 186KB PNG-wrapped MPEG-TS segment must NOT be flagged
    const pngRange = new Uint8Array(512);
    pngRange.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(isPoisonedDummySegment(pngRange, 'image/png', 186952), false);

    // Real 16-byte AES-128 key must NOT be flagged
    const aesKey16 = new Uint8Array(16).fill(0xab);
    assert.equal(isPoisonedDummySegment(aesKey16, 'application/octet-stream'), false);

    // Real MPEG-TS segment must NOT be flagged
    const realTs = new Uint8Array(188 * 4);
    realTs[0] = 0x47;
    assert.equal(isPoisonedDummySegment(realTs, 'video/mp2t'), false);

    // Tiny HTML error page must be flagged
    assert.equal(isPoisonedDummySegment(Buffer.from('<html>403</html>'), 'text/html'), true);
  });
});
