import { test, expect } from '@playwright/test';
import { dailyShuffle, getDailySeed } from '../src/utils/dailyRotation';

test('daily curation stays stable for a day and changes on the next', () => {
  const candidates = Array.from({ length: 60 }, (_, index) => index);
  const todaySeed = getDailySeed(new Date(2026, 10, 22));
  const nextDaySeed = getDailySeed(new Date(2026, 10, 23));
  const todayPicks = dailyShuffle(candidates, todaySeed, 'top-10').slice(0, 10);

  expect(todayPicks).toEqual(dailyShuffle(candidates, todaySeed, 'top-10').slice(0, 10));
  expect(todayPicks).not.toEqual(dailyShuffle(candidates, nextDaySeed, 'top-10').slice(0, 10));
  expect(new Set(todayPicks).size).toBe(10);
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
