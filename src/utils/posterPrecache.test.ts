import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectRowPosterUrls,
  isPosterReady,
  markPosterReady,
  normalizePosterCacheKey,
  pickCardVariantSize,
  resetPosterPrecacheForTest,
  shouldUseMobilePortraitPoster
} from './posterPrecache';

test('markPosterReady and isPosterReady track and unify responsive TMDB sizes', () => {
  resetPosterPrecacheForTest();
  const w500 = '/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw500%2Fabc.jpg';
  const w780 = '/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw780%2Fabc.jpg';
  const w300 = '/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw300%2Fabc.jpg';

  assert.equal(isPosterReady(w500), false);
  markPosterReady(w780);
  assert.equal(isPosterReady(w780), true);
  assert.equal(isPosterReady(w500), true);
  assert.equal(isPosterReady(w300), true);
  assert.equal(normalizePosterCacheKey(w500), normalizePosterCacheKey(w780));
  assert.equal(isPosterReady(''), false);
  assert.equal(isPosterReady(null), false);
});

test('markPosterReady enforces bounded LRU capacity without evicting typical catalogs', () => {
  resetPosterPrecacheForTest();
  for (let i = 0; i < 4050; i++) {
    markPosterReady(`/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw500%2Fimg${i}.jpg`);
  }
  assert.equal(isPosterReady('/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw500%2Fimg0.jpg'), false);
  assert.equal(isPosterReady('/api/img?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw500%2Fimg4049.jpg'), true);
});

test('pickCardVariantSize matches responsive srcSet widths for mobile and desktop DPR', () => {
  assert.equal(pickCardVariantSize(390, 1, 'row'), 'w300');
  assert.equal(pickCardVariantSize(390, 2, 'row'), 'w780');
  assert.equal(pickCardVariantSize(1440, 1, 'row'), 'w500');
  assert.equal(pickCardVariantSize(1440, 2, 'row'), 'w780');
});

test('collectRowPosterUrls deduplicates across sizes and respects row limit', () => {
  const sample = [
    { backdrop_path: '/a.jpg', poster_path: '/pa.jpg' },
    { backdrop_path: '/a.jpg', poster_path: '/pa.jpg' },
    { backdrop_path: null, poster_path: '/b.jpg' },
    { backdrop_path: '/c.jpg', poster_path: null }
  ];
  const urls = collectRowPosterUrls(sample, 3, 'w500');
  assert.equal(urls.length, 2);
  assert.match(urls[0], /\/api\/img\?url=/);
  assert.match(urls[0], /w500.*a\.jpg/);
  assert.match(urls[1], /w500.*b\.jpg/);

  const portraitUrls = collectRowPosterUrls(sample, 3, 'w500', true);
  assert.equal(portraitUrls.length, 2);
  assert.match(portraitUrls[0], /w500.*pa\.jpg/);
  assert.match(portraitUrls[1], /w500.*b\.jpg/);
});

test('shouldUseMobilePortraitPoster preserves 16:9 for Continue Watching and Live TV', () => {
  assert.equal(shouldUseMobilePortraitPoster({}), true);
  assert.equal(shouldUseMobilePortraitPoster({ progressPercent: 0, isLive: false }), true);
  assert.equal(shouldUseMobilePortraitPoster({ progressPercent: 42 }), false);
  assert.equal(shouldUseMobilePortraitPoster({ isLive: true }), false);
});
