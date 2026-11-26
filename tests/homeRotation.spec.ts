import { test, expect } from '@playwright/test';
import { dailyShuffle, getDailySeed } from '../src/utils/dailyRotation';
import { getResponsiveSrcSet, resolveLiveArtworkForMedia } from '../src/utils/mediaEnricher';
import { MediaItem } from '../src/types/media';
import {
  areSearchTitlesEquivalent,
  getSearchTitleRelevance,
  rankSearchResults
} from '../src/utils/mediaSearch';

test('daily curation stays stable for a day and changes on the next', () => {
  const candidates = Array.from({ length: 60 }, (_, index) => index);
  const todaySeed = getDailySeed(new Date(2026, 10, 22));
  const nextDaySeed = getDailySeed(new Date(2026, 10, 23));
  const todayPicks = dailyShuffle(candidates, todaySeed, 'top-10').slice(0, 10);

  expect(todayPicks).toEqual(dailyShuffle(candidates, todaySeed, 'top-10').slice(0, 10));
  expect(todayPicks).not.toEqual(dailyShuffle(candidates, nextDaySeed, 'top-10').slice(0, 10));
  expect(new Set(todayPicks).size).toBe(10);
});

test('search title relevance prioritizes exact and whole-word matches', () => {
  expect(getSearchTitleRelevance('Titan', 'titan')).toBeGreaterThan(
    getSearchTitleRelevance('Attack on Titan', 'titan')
  );
  expect(getSearchTitleRelevance('Attack on Titan', 'titan')).toBeGreaterThan(
    getSearchTitleRelevance('Titanic', 'titan')
  );

  const results = rankSearchResults(
    [
      { title: 'The Dark Knight', vote_count: 10000, vote_average: 9 },
      { title: 'Dark', vote_count: 100, vote_average: 7 },
      { title: 'Dark Matter', vote_count: 500, vote_average: 8 }
    ],
    'dark'
  );
  expect(results[0].title).toBe('Dark');
  expect(areSearchTitlesEquivalent('Qué pasó con Jackie?', 'Que paso con Jackie')).toBe(true);
  expect(areSearchTitlesEquivalent('Jackeline Cach', 'Qué pasó con Jackie')).toBe(false);
});

test('poster srcsets use width candidates suited to modern responsive image loading', () => {
  const srcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/w500/poster.jpg', 'poster');

  expect(srcSet).toContain('185w');
  expect(srcSet).toContain('342w');
  expect(srcSet).toContain('500w');
  expect(srcSet).toContain('780w');
  expect(srcSet).not.toContain('1x');
});

test('hero srcsets include smaller and high-resolution responsive candidates', () => {
  const srcSet = getResponsiveSrcSet('https://image.tmdb.org/t/p/original/backdrop.jpg', 'hero');

  expect(srcSet).toContain('500w');
  expect(srcSet).toContain('780w');
  expect(srcSet).toContain('1280w');
  expect(srcSet).toContain('1920w');
});

test('artwork lookup ignores unrelated titles and returns no misleading fallback', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        results: [
          { name: 'Jackeline Cach', poster_path: '/unrelated.jpg' },
          { name: 'Qué pasó con Jackie?', poster_path: '/matching.jpg' }
        ]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const makeMedia = (tmdbId: number, title: string): MediaItem => ({
    id: `tt${tmdbId}`,
    tmdbId,
    imdbId: '',
    title,
    overview: '',
    backdrop_path: '',
    poster_path: '',
    media_type: 'tv',
    vote_average: 0,
    vote_count: 0,
    genres: [],
    age_rating: '',
    match_score: 0
  });

  try {
    const matchingArtwork = await resolveLiveArtworkForMedia(
      makeMedia(95000123, 'Qué pasó con Jackie?')
    );
    const unrelatedArtwork = await resolveLiveArtworkForMedia(
      makeMedia(95000124, 'A different series')
    );

    expect(matchingArtwork.poster).toContain('/matching.jpg');
    expect(matchingArtwork.poster).not.toContain('/unrelated.jpg');
    expect(unrelatedArtwork).toEqual({});
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('hero carousel advances automatically and can be paused', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-22T12:00:00') });
  await page.goto('/');

  const pauseButton = page.getByTestId('hero-autoplay-toggle');
  await expect(pauseButton).toBeVisible();
  const getFeaturedTitle = () =>
    page.locator('.flix-hero-title').evaluate((heading) => {
      const logo = heading.querySelector('img');
      return logo?.getAttribute('alt') || heading.textContent?.trim() || '';
    });
  const initialTitle = await getFeaturedTitle();

  await page.clock.fastForward(7500);
  await expect.poll(getFeaturedTitle).not.toBe(initialTitle);

  await pauseButton.click();
  await expect(pauseButton).toHaveAttribute('aria-label', 'Resume featured titles');
  const pausedTitle = await getFeaturedTitle();
  await page.clock.fastForward(15000);
  expect(await getFeaturedTitle()).toBe(pausedTitle);
});

test('search and profile controls sit close together in the header', async ({ page }) => {
  await page.goto('/');

  const search = page.getByRole('button', { name: 'Search titles' });
  const profile = page.getByRole('button', { name: 'Account profile' });
  await expect(search).toBeVisible();
  await expect(profile).toBeVisible();

  const gap = await page.evaluate(() => {
    const searchButton = document.querySelector('[aria-label="Search titles"]');
    const profileButton = document.querySelector('[aria-label="Account profile"]');
    if (!searchButton || !profileButton) throw new Error('Header controls are missing.');
    return profileButton.getBoundingClientRect().left - searchButton.getBoundingClientRect().right;
  });
  expect(gap).toBeLessThanOrEqual(10);
});
