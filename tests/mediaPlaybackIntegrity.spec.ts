import { expect, test } from '@playwright/test';
import {
  containsExactYear,
  getDistinctHlsVariants,
  hasExactEpisodeLabel,
  matchesTitleTokens
} from '../src/utils/mediaPlaybackIntegrity';

test('matches episode sources by all meaningful title words', () => {
  expect(matchesTitleTokens('The Last of Us S02E04 1080p', ['The Last of Us'])).toBe(true);
  expect(matchesTitleTokens('The Last of Us Part II', ['The Last of Us'])).toBe(true);
  expect(matchesTitleTokens('Last Man Standing', ['The Last of Us'])).toBe(false);
});

test('requires the requested episode and season label', () => {
  expect(hasExactEpisodeLabel('Show S02E04 1080p', 2, 4)).toBe(true);
  expect(hasExactEpisodeLabel('Show Season 2 Episode 4', 2, 4)).toBe(true);
  expect(hasExactEpisodeLabel('Show S02E05', 2, 4)).toBe(false);
  expect(hasExactEpisodeLabel('Show Season 3 Episode 4', 2, 4)).toBe(false);
});

test('matches years as complete values', () => {
  expect(containsExactYear('A film (2024)', '2024')).toBe(true);
  expect(containsExactYear('A film released in 20240', '2024')).toBe(false);
});

test('keeps one valid HLS variant per rendition height', () => {
  const variants = getDistinctHlsVariants([
    { height: 720, width: 1280, bandwidth: 2_000_000, url: 'https://cdn.test/720.m3u8' },
    { height: 1080, width: 1920, bandwidth: 4_000_000, url: 'https://cdn.test/1080.m3u8' },
    { height: 720, width: 1280, bandwidth: 2_500_000, url: 'https://cdn.test/720-alt.m3u8' },
    { height: 480, width: 854, bandwidth: 1_000_000, url: 'https://cdn.test/1080.m3u8' },
    { height: 0, width: 0, bandwidth: 0, url: 'https://cdn.test/invalid.m3u8' }
  ]);

  expect(variants.map(({ height }) => height)).toEqual([1080, 720]);
});