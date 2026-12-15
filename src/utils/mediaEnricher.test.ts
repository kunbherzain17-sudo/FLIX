import test from 'node:test';
import assert from 'node:assert/strict';
import { getOptimizedImageUrl, getResponsiveSrcSet } from './mediaEnricher';

test('getOptimizedImageUrl upgrades low-res TMDB, Metahub, Kitsu, TVMaze, Amazon, and YouTube thumbnails to crisp HD/4K', () => {
  const tmdbDefaultOriginal = getOptimizedImageUrl('https://image.tmdb.org/t/p/w300/abc.jpg');
  assert.equal(
    decodeURIComponent(new URL(tmdbDefaultOriginal, 'http://localhost').searchParams.get('url') || ''),
    'https://image.tmdb.org/t/p/original/abc.jpg'
  );

  const tmdbProxied = getOptimizedImageUrl('https://image.tmdb.org/t/p/w300/abc.jpg', 'w780');
  assert.equal(
    decodeURIComponent(new URL(tmdbProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://image.tmdb.org/t/p/w780/abc.jpg'
  );

  const metahubProxied = getOptimizedImageUrl('https://images.metahub.space/poster/small/tt1234567/img', 'w780');
  assert.equal(
    decodeURIComponent(new URL(metahubProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://images.metahub.space/poster/large/tt1234567/img'
  );

  const ytProxied = getOptimizedImageUrl('https://i.ytimg.com/vi/abc123/hqdefault.jpg', 'w1280');
  assert.equal(
    decodeURIComponent(new URL(ytProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://i.ytimg.com/vi/abc123/maxresdefault.jpg'
  );

  const kitsuProxied = getOptimizedImageUrl('https://media.kitsu.io/anime/poster_images/1/small.jpg');
  assert.equal(
    decodeURIComponent(new URL(kitsuProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://media.kitsu.io/anime/poster_images/1/original.jpg'
  );

  const tvmazeProxied = getOptimizedImageUrl('https://static.tvmaze.com/uploads/images/medium_portrait/1/2.jpg');
  assert.equal(
    decodeURIComponent(new URL(tvmazeProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://static.tvmaze.com/uploads/images/original_portrait/1/2.jpg'
  );

  const amazonProxied = getOptimizedImageUrl('https://m.media-amazon.com/images/M/abc._V1_SX300_.jpg');
  assert.equal(
    decodeURIComponent(new URL(amazonProxied, 'http://localhost').searchParams.get('url') || ''),
    'https://m.media-amazon.com/images/M/abc._V1_.jpg'
  );
});

test('getResponsiveSrcSet omits blurry sub-780px candidates on cards and emits 4K 3840w on backdrops and hero images', () => {
  const posterSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/w500/poster.jpg', 'poster');
  assert.ok(posterSrcSet);
  assert.equal(/\b185w\b/.test(posterSrcSet), false);
  assert.equal(/\b342w\b/.test(posterSrcSet), false);
  assert.equal(/\b500w\b/.test(posterSrcSet), false);
  assert.equal(/\b780w\b/.test(posterSrcSet), true);
  assert.equal(/\b1500w\b/.test(posterSrcSet), true);

  const backdropSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/w780/card.jpg', 'backdrop');
  assert.ok(backdropSrcSet);
  assert.equal(/\b780w\b/.test(backdropSrcSet), false);
  assert.equal(/\b1280w\b/.test(backdropSrcSet), true);
  assert.equal(/\b3840w\b/.test(backdropSrcSet), true);
  assert.equal(backdropSrcSet.includes('%2Foriginal%2F'), true);

  const heroSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/original/hero.jpg', 'hero');
  assert.ok(heroSrcSet);
  assert.equal(/\b500w\b/.test(heroSrcSet), false);
  assert.equal(/\b1280w\b/.test(heroSrcSet), true);
  assert.equal(/\b3840w\b/.test(heroSrcSet), true);

  const cardSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/w780/card.jpg', 'card');
  assert.ok(cardSrcSet);
  assert.equal(/\b300w\b/.test(cardSrcSet), true);
  assert.equal(/\b500w\b/.test(cardSrcSet), true);
  assert.equal(/\b780w\b/.test(cardSrcSet), true);
  assert.equal(/\b3840w\b/.test(cardSrcSet), false);
});
