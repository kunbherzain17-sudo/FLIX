import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalVodM3u8ForBlob,
  buildOfflineMediaItem,
  detectOfflineVideoMime,
  getAvailableDownloadQualityOptions,
  OfflineDownloadRecord
} from './offlineLibrary';

test('detectOfflineVideoMime detects MPEG-TS sync byte 0x47 even if declared as video/mp4', () => {
  const tsHeader = new Uint8Array(200);
  tsHeader[0] = 0x47;
  tsHeader[188] = 0x47;
  assert.equal(detectOfflineVideoMime(tsHeader, 'video/mp4'), 'video/mp2t');
});

test('detectOfflineVideoMime detects ISO BMFF ftyp box as video/mp4', () => {
  const mp4Header = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
  assert.equal(detectOfflineVideoMime(mp4Header, 'video/mp2t'), 'video/mp4');
});

test('buildLocalVodM3u8ForBlob emits valid VOD playlist referencing the offline blob URL', () => {
  const m3u8 = buildLocalVodM3u8ForBlob('blob:http://localhost:3000/abc-123', 1420);
  assert.match(m3u8, /^#EXTM3U/m);
  assert.match(m3u8, /#EXT-X-PLAYLIST-TYPE:VOD/);
  assert.match(m3u8, /#EXTINF:1420\.0,/);
  assert.match(m3u8, /^blob:http:\/\/localhost:3000\/abc-123$/m);
  assert.match(m3u8, /#EXT-X-ENDLIST/);
});

test('buildOfflineMediaItem locks offline flags and detected MIME on returned MediaItem', () => {
  const record: OfflineDownloadRecord = {
    key: 'movie:550',
    mediaId: 550,
    tmdbId: 550,
    imdbId: 'tt0137523',
    media_type: 'movie',
    title: 'Fight Club',
    poster_path: '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
    backdrop_path: '/hZkgoQYus5vegHoetLkCJzb17zJ.jpg',
    overview: 'Test',
    genres: ['Drama'],
    vote_average: 8.4,
    qualityLabel: '1080p Full HD',
    targetHeight: 1080,
    filename: 'Fight-Club-Stardusty.ts',
    mime: 'video/mp2t',
    sizeBytes: 1200000,
    durationSec: 8340,
    percent: 100,
    phase: 'done',
    message: 'Saved offline',
    status: 'ready',
    createdAt: 1,
    updatedAt: 1
  };
  const media = buildOfflineMediaItem(record, 'blob:http://localhost:3000/offline-1', 'video/mp2t', 8340);
  assert.equal(media.isOffline, true);
  assert.equal(media.offlineMime, 'video/mp2t');
  assert.equal(media.offlineDurationSec, 8340);
  assert.equal(media.video_url, 'blob:http://localhost:3000/offline-1');
});

test('buildLocalVodM3u8ForBlob emits multi-segment #EXT-X-BYTERANGE playlist for instant offline seeking', () => {
  const m3u8 = buildLocalVodM3u8ForBlob('blob:http://localhost:3000/seg-blob', 24, [
    { offset: 0, length: 1200, duration: 0, isInit: true },
    { offset: 1200, length: 50000, duration: 6.0 },
    { offset: 51200, length: 48000, duration: 6.0 },
    { offset: 99200, length: 51000, duration: 6.0 }
  ]);
  assert.match(m3u8, /#EXT-X-VERSION:4/);
  assert.match(m3u8, /#EXT-X-MAP:URI="blob:http:\/\/localhost:3000\/seg-blob",BYTERANGE="1200@0"/);
  assert.match(m3u8, /#EXT-X-BYTERANGE:50000@1200/);
  assert.match(m3u8, /#EXT-X-BYTERANGE:51000@99200/);
  assert.match(m3u8, /#EXT-X-ENDLIST/);
});

test('getAvailableDownloadQualityOptions never exposes fake 4K or 1080p for 720p-only streams', () => {
  const dune720 = getAvailableDownloadQualityOptions({
    levelHeights: [720, 480]
  });
  assert.deepEqual(dune720.map((o) => o.id), ['720p', '480p']);

  const solo1080 = getAvailableDownloadQualityOptions({
    levelHeights: [1080, 720, 480, 360]
  });
  assert.deepEqual(solo1080.map((o) => o.id), ['1080p', '720p', '480p']);

  const real4k = getAvailableDownloadQualityOptions({
    qualitySources: { '4K': ['/proxy/4k.m3u8'], '1080p': ['/proxy/1080.m3u8'] },
    levelHeights: [2160, 1080, 720, 480]
  });
  assert.deepEqual(real4k.map((o) => o.id), ['2160p', '1080p', '720p', '480p']);

  assert.deepEqual(getAvailableDownloadQualityOptions({}), []);
});

