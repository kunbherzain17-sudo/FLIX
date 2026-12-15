import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPreviewOrShortClipUrl,
  sumM3u8DurationSeconds,
  isVodDurationValid,
  filterAndSortMasterVariants,
  resolveTrackLangSafely,
  rankVidQueenCandidates,
  computeAutoQualityFloor,
  inferHeightFromStreamUrl,
  buildQualitySourceOptions,
  prioritizeBestQualityStreams,
  resolveStreamHeightHint,
  UpstreamHostHealthTracker
} from './vidqueenEngine';

test('rejects 10-minute index_preview clips by URL and playlist EXTINF duration', () => {
  assert.equal(isPreviewOrShortClipUrl('https://img1.fcxmb.com/abc/480/index_preview_266.m3u8'), true);
  assert.equal(isPreviewOrShortClipUrl('/api/hls-proxy?url=' + encodeURIComponent('https://img1.hscow.com/x/480/index_preview_287.m3u8')), true);
  assert.equal(isPreviewOrShortClipUrl('https://planetaryodyssey.xyz/7x/0e351c/index.m3u8'), false);

  const previewPlaylist = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    ...Array.from({ length: 100 }, (_, i) => `#EXTINF:6.02,\nseg_${i}.ts`),
    '#EXT-X-ENDLIST'
  ].join('\n');
  const parsedPreview = sumM3u8DurationSeconds(previewPlaylist);
  assert.equal(parsedPreview.isMaster, false);
  assert.equal(parsedPreview.hasEndlist, true);
  assert.ok(parsedPreview.durationSec >= 600 && parsedPreview.durationSec <= 605);
  assert.equal(isVodDurationValid('movie', undefined, parsedPreview.durationSec, parsedPreview.hasEndlist), false);

  const fullMoviePlaylist = [
    '#EXTM3U',
    ...Array.from({ length: 1000 }, (_, i) => `#EXTINF:10.267,\nseg_${i}.ts`),
    '#EXT-X-ENDLIST'
  ].join('\n');
  const parsedFull = sumM3u8DurationSeconds(fullMoviePlaylist);
  assert.equal(isVodDurationValid('movie', undefined, parsedFull.durationSec, parsedFull.hasEndlist), true);
});

test('never drops to 720p/480p when 1080p or 4K exists in master variants', () => {
  const mixed = [
    { height: 480, bandwidth: 1200000, url: 'https://cdn.example/480.m3u8' },
    { height: 720, bandwidth: 2800000, url: 'https://cdn.example/720.m3u8' },
    { height: 1080, bandwidth: 5500000, url: 'https://cdn.example/1080.m3u8' },
    { height: 2160, bandwidth: 14000000, url: 'https://cdn.example/2160.m3u8' }
  ];
  const filtered = filterAndSortMasterVariants(mixed, 1080);
  assert.deepEqual(filtered.map((v) => v.height), [2160, 1080]);

  const only720And480 = [
    { height: 480, bandwidth: 1200000, url: 'https://cdn.example/480.m3u8' },
    { height: 720, bandwidth: 2800000, url: 'https://cdn.example/720.m3u8' }
  ];
  const fallback720 = filterAndSortMasterVariants(only720And480, 1080);
  assert.deepEqual(fallback720.map((v) => v.height), [720]);
});

test('VidQueen Auto always selects highest resolution (4K/1080p) and lowest TTFB stream first', () => {
  const candidates = [
    {
      rawUrl: 'https://img1.fcxmb.com/720/index.m3u8',
      proxiedUrl: '/api/hls-proxy?url=720',
      sourceTag: 'vidrock_lyra',
      maxHeight: 720,
      ttfbMs: 90,
      durationSec: 6400,
      hasEndlist: true
    },
    {
      rawUrl: 'https://planetaryodyssey.xyz/1080/index.m3u8',
      proxiedUrl: '/api/hls-proxy?url=1080-slow',
      sourceTag: 'vidrock_nova',
      maxHeight: 1080,
      ttfbMs: 650,
      durationSec: 10267,
      hasEndlist: true
    },
    {
      rawUrl: 'https://cdn.ngcloud.app/4k/index.m3u8',
      proxiedUrl: '/api/hls-proxy?url=2160-fast',
      sourceTag: 'vidrock_astra',
      maxHeight: 2160,
      ttfbMs: 180,
      durationSec: 10267,
      hasEndlist: true
    }
  ];

  const autoRanked = rankVidQueenCandidates(candidates, 'vidqueen_auto');
  assert.equal(autoRanked[0].proxiedUrl, '/api/hls-proxy?url=2160-fast');
  assert.equal(autoRanked[1].proxiedUrl, '/api/hls-proxy?url=1080-slow');
  assert.equal(autoRanked[2].proxiedUrl, '/api/hls-proxy?url=720');

  // Even on specific servers like nitro, 4K must still outrank an affinity 1080p mirror
  const nitroRanked = rankVidQueenCandidates(candidates, 'nitro');
  assert.equal(nitroRanked[0].proxiedUrl, '/api/hls-proxy?url=2160-fast');
  assert.equal(nitroRanked[1].proxiedUrl, '/api/hls-proxy?url=1080-slow');
  assert.equal(nitroRanked[2].proxiedUrl, '/api/hls-proxy?url=720');
});

test('K-Drama language attribution never mislabels an English server as Korean', () => {
  // English label from provider must NOT be overwritten by a single-PID kor header
  const engServerWithKorHeader = resolveTrackLangSafely({
    rawLang: 'English',
    tsPidLang: 'kor',
    tsPidCount: 1,
    originalLanguageCode: 'ko'
  });
  assert.equal(engServerWithKorHeader.code, 'en');
  assert.equal(engServerWithKorHeader.isOriginal, false);

  // Blank rawLang on an unverified server must NOT silently assume Korean Original
  const unknownServerOnKdrama = resolveTrackLangSafely({
    rawLang: '',
    tsPidLang: 'und',
    tsPidCount: 1,
    originalLanguageCode: 'ko'
  });
  assert.equal(unknownServerOnKdrama.code, 'und');
  assert.equal(unknownServerOnKdrama.isOriginal, false);

  // Multi-PID muxed stream PID=258 labeled kor IS Korean Original
  const multiPidKorean = resolveTrackLangSafely({
    rawLang: 'Multi',
    tsPidLang: 'kor',
    tsPidCount: 3,
    originalLanguageCode: 'ko'
  });
  assert.equal(multiPidKorean.code, 'ko');
  assert.equal(multiPidKorean.isOriginal, true);
});

test('computeAutoQualityFloor starts at highest >= 1080p level and locks ABR floor >= 1080p', () => {
  const levels = [
    { height: 480, bitrate: 1_000_000 },
    { height: 720, bitrate: 2_500_000 },
    { height: 1080, bitrate: 5_000_000 },
    { height: 2160, bitrate: 14_000_000 }
  ];
  const bounds = computeAutoQualityFloor(levels);
  assert.equal(bounds.startLevel, 3);
  assert.equal(bounds.minAutoLevel, 2);
});

test('inferHeightFromStreamUrl and buildQualitySourceOptions accurately expose 4K, 1080p, 720p without faking 1080p', () => {
  assert.equal(inferHeightFromStreamUrl('/api/hls-proxy?url=https%3A%2F%2Fimg1.hscow.com%2Fhls%2Fabc%2F720%2Findex_287.m3u8'), 720);
  const encodedMaster = Buffer.from(
    JSON.stringify([{ height: 1080, url: 'https://a/1080.m3u8' }, { height: 2160, url: 'https://a/4k.m3u8' }]),
    'utf8'
  ).toString('base64url');
  assert.equal(inferHeightFromStreamUrl(`/api/hls-master?v=${encodedMaster}`), 2160);

  const candidates = [
    {
      rawUrl: 'https://img1.hscow.com/hls/abc/720/index.m3u8',
      proxiedUrl: '/api/hls-proxy?url=720',
      sourceTag: 'castletv',
      maxHeight: 720,
      ttfbMs: 120,
      durationSec: 5000,
      hasEndlist: true
    },
    {
      rawUrl: 'https://planetaryodyssey.xyz/movie/master.m3u8',
      proxiedUrl: '/api/hls-proxy?url=master',
      sourceTag: 'vidrock_nova',
      maxHeight: 1080,
      ttfbMs: 280,
      durationSec: 7200,
      hasEndlist: true,
      isMultiVariant: true
    },
    {
      rawUrl: 'https://cdn.example/4k/master.m3u8',
      proxiedUrl: '/api/hls-proxy?url=4k',
      sourceTag: 'vidgold',
      maxHeight: 2160,
      ttfbMs: 310,
      durationSec: 7200,
      hasEndlist: true
    }
  ];
  const qMap = buildQualitySourceOptions(candidates, {
    '/api/hls-proxy?url=master': [1080, 720]
  });
  assert.equal(qMap.auto, '/api/hls-proxy?url=4k');
  assert.equal(qMap['2160'], '/api/hls-proxy?url=4k');
  assert.equal(qMap['1080'], '/api/hls-proxy?url=master');
  assert.equal(qMap['720'], '/api/hls-proxy?url=720');
  assert.deepEqual(qMap.availableHeights, [2160, 1080, 720]);

  // Prioritize highest-quality mirror even when lower-res mirror appeared first or had a preferredUrl
  const reordered = prioritizeBestQualityStreams(
    ['/api/hls-proxy?url=720', '/api/hls-proxy?url=master', '/api/hls-proxy?url=4k'],
    qMap,
    '/api/hls-proxy?url=720'
  );
  assert.equal(reordered[0], '/api/hls-proxy?url=4k');
  assert.equal(reordered[1], '/api/hls-proxy?url=master');
  assert.equal(reordered[2], '/api/hls-proxy?url=720');
  assert.equal(resolveStreamHeightHint('/api/hls-proxy?url=4k', qMap), 2160);
});

test('UpstreamHostHealthTracker isolates failing CDN hosts briefly and resets on success', () => {
  const tracker = new UpstreamHostHealthTracker(2, 60_000);
  const urlA = 'https://cdn-dead.example/stream/master.m3u8';
  const urlB = 'https://cdn-dead.example/other/seg.ts';

  assert.equal(tracker.isCoolingDown(urlA, 1000), false);
  assert.equal(tracker.markFailure(urlA, 1000), false);
  assert.equal(tracker.isCoolingDown(urlB, 1100), false);
  assert.equal(tracker.markFailure(urlB, 1200), true);
  assert.equal(tracker.isCoolingDown(urlA, 2000), true);
  assert.equal(tracker.isCoolingDown(urlA, 62_000), false);

  tracker.markFailure(urlA, 70_000);
  tracker.markFailure(urlA, 70_100);
  assert.equal(tracker.isCoolingDown(urlA, 71_000), true);
  tracker.markSuccess(urlA);
  assert.equal(tracker.isCoolingDown(urlA, 71_100), false);

  assert.equal(
    resolveTrackLangSafely({ rawLang: 'Farsi', tsPidLang: 'und', tsPidCount: 1, originalLanguageCode: 'en' }).code,
    'fa'
  );
  assert.equal(
    resolveTrackLangSafely({ rawLang: 'Tagalog', tsPidLang: 'und', tsPidCount: 1, originalLanguageCode: 'en' }).code,
    'tl'
  );
});

