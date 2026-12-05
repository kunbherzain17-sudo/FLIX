import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDistinctHlsVariants,
  inferHlsLevelHeight,
  pickBestInitialHlsLevel
} from './mediaPlaybackIntegrity';

test('getDistinctHlsVariants preserves real verified resolutions without inventing fake 1080p/4K levels', () => {
  const variants = getDistinctHlsVariants([
    { height: 720, width: 1280, bandwidth: 2800000, url: 'https://cdn.test/720.m3u8' },
    { height: 480, width: 854, bandwidth: 1200000, url: 'https://cdn.test/480.m3u8' },
    { height: 720, width: 1280, bandwidth: 2400000, url: 'https://cdn.test/720-duplicate.m3u8' }
  ]);
  assert.deepEqual(
    variants.map((v) => v.height),
    [720, 480]
  );
});

test('pickBestInitialHlsLevel always chooses the highest-resolution HD/4K variant on startup', () => {
  const levels = [
    { height: 480, bitrate: 1200000, name: '480p' },
    { height: 720, bitrate: 2800000, name: '720p' },
    { height: 1080, bitrate: 5200000, name: '1080p' },
    { height: 2160, bitrate: 14500000, name: '4K' }
  ];
  assert.equal(pickBestInitialHlsLevel(levels), 3);

  const attrsOnly = [
    { attrs: { RESOLUTION: '1280x720' }, bitrate: 2500000 },
    { attrs: { RESOLUTION: '1920x1080' }, bitrate: 5500000 }
  ];
  assert.equal(inferHlsLevelHeight(attrsOnly[1]), 1080);
  assert.equal(pickBestInitialHlsLevel(attrsOnly), 1);
});
