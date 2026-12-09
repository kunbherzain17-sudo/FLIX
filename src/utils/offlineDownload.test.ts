import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMediaSegmentsFromM3u8,
  pickBestVariantFromMasterM3u8,
  resolvePlaylistUrl,
  sanitizeDownloadFilename
} from './offlineDownload';

test('sanitizeDownloadFilename strips unsafe characters and adds season/episode tag', () => {
  assert.equal(
    sanitizeDownloadFilename('Dune: Part Two?', undefined, undefined, 'mp4'),
    'Dune-Part-Two-Stardusty.mp4'
  );
  assert.equal(
    sanitizeDownloadFilename('The Boys', 2, 5, 'ts'),
    'The-Boys-S02E05-Stardusty.ts'
  );
});

test('pickBestVariantFromMasterM3u8 picks highest resolution stream', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720',
    '720/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=4500000,RESOLUTION=1920x1080',
    '1080/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=3840x2160',
    '2160/index.m3u8'
  ].join('\n');

  const best = pickBestVariantFromMasterM3u8(master, 'https://cdn.example.com/vod/master.m3u8');
  assert.equal(best, 'https://cdn.example.com/vod/2160/index.m3u8');
});

test('parseMediaSegmentsFromM3u8 resolves relative and init-map URLs', () => {
  const media = [
    '#EXTM3U',
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXTINF:6.0,',
    'seg-1.m4s',
    '#EXTINF:6.0,',
    '/abs/seg-2.m4s',
    '#EXT-X-ENDLIST'
  ].join('\n');

  const segments = parseMediaSegmentsFromM3u8(media, 'https://cdn.example.com/vod/1080/index.m3u8');
  assert.deepEqual(segments, [
    'https://cdn.example.com/vod/1080/init.mp4',
    'https://cdn.example.com/vod/1080/seg-1.m4s',
    'https://cdn.example.com/abs/seg-2.m4s'
  ]);
  assert.equal(
    resolvePlaylistUrl('http://localhost:3000/api/hls-proxy?url=x', '/api/hls-proxy?url=y'),
    'http://localhost:3000/api/hls-proxy?url=y'
  );
});
