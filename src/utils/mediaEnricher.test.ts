import test from 'node:test';
import assert from 'node:assert/strict';
import { getOptimizedImageUrl, getResponsiveSrcSet } from './mediaEnricher';

test('getOptimizedImageUrl upgrades low-res TMDB, Metahub, and YouTube thumbnails to crisp HD/4K', () => {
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
});

test('getResponsiveSrcSet omits blurry sub-780px candidates on cards and hero images', () => {
  const posterSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/w500/poster.jpg', 'poster');
  assert.ok(posterSrcSet);
  assert.equal(/\b185w\b/.test(posterSrcSet), false);
  assert.equal(/\b342w\b/.test(posterSrcSet), false);
  assert.equal(/\b500w\b/.test(posterSrcSet), false);
  assert.equal(/\b780w\b/.test(posterSrcSet), true);
  assert.equal(/\b1500w\b/.test(posterSrcSet), true);

  const heroSrcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/original/hero.jpg', 'hero');
  assert.ok(heroSrcSet);
  assert.equal(/\b500w\b/.test(heroSrcSet), false);
  assert.equal(/\b1280w\b/.test(heroSrcSet), true);
  assert.equal(/\b3840w\b/.test(heroSrcSet), true);
});
