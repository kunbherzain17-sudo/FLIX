import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllWatchProgress,
  computeWatchPercent,
  formatPlaybackClock,
  getContinueWatchingEntries,
  getResumeTimestampForItem,
  getWatchProgress,
  removeWatchProgress,
  saveWatchProgress
} from './watchProgress';
import { MediaItem } from '../types/media';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    }
  };
}

const sampleMovie: MediaItem = {
  id: 693134,
  tmdbId: 693134,
  imdbId: 'tt15239678',
  title: 'Dune: Part Two',
  overview: 'Sci-fi epic.',
  backdrop_path: '/dune-bg.jpg',
  poster_path: '/dune.jpg',
  media_type: 'movie',
  vote_average: 8.3,
  vote_count: 5000,
  genres: ['Sci-Fi'],
  age_rating: '16+',
  match_score: 98
};

const sampleSeries: MediaItem = {
  id: 76479,
  tmdbId: 76479,
  imdbId: 'tt1190634',
  title: 'The Boys',
  overview: 'Series.',
  backdrop_path: '/boys-bg.jpg',
  poster_path: '/boys.jpg',
  media_type: 'tv',
  vote_average: 8.4,
  vote_count: 8000,
  genres: ['Action'],
  age_rating: '18+',
  match_score: 97
};

test('saveWatchProgress persists exact seconds, percentage, and resumes cleanly', () => {
  const storage = createMemoryStorage();
  const saved = saveWatchProgress(
    { item: sampleMovie, currentTime: 184.6, duration: 740 },
    storage,
    1000
  );
  assert.ok(saved);
  assert.equal(saved.currentTime, 184.6);
  assert.equal(saved.percent, 25);
  assert.equal(saved.completed, false);

  assert.equal(getResumeTimestampForItem(sampleMovie, undefined, undefined, storage), 184.6);
  const loaded = getWatchProgress('movie', 693134, storage);
  assert.equal(loaded?.percent, 25);
});

test('TV series resume tracks season & episode and does not cross-apply to other episodes', () => {
  const storage = createMemoryStorage();
  saveWatchProgress(
    { item: sampleSeries, currentTime: 420, duration: 1800, season: 2, episode: 3 },
    storage,
    2000
  );

  assert.equal(getResumeTimestampForItem(sampleSeries, 2, 3, storage), 420);
  assert.equal(getResumeTimestampForItem(sampleSeries, 2, 4, storage), 0);
  assert.equal(getResumeTimestampForItem(sampleSeries, 1, 3, storage), 0);
});

test('Continue Watching excludes completed items and orders by most recent update', () => {
  const storage = createMemoryStorage();
  saveWatchProgress(
    { item: sampleMovie, currentTime: 120, duration: 1000 },
    storage,
    1000
  );
  saveWatchProgress(
    { item: sampleSeries, currentTime: 300, duration: 1200, season: 1, episode: 2 },
    storage,
    2000
  );

  const list = getContinueWatchingEntries(storage);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 76479);
  assert.equal(list[1].id, 693134);

  // Finishing movie removes it from Continue Watching
  saveWatchProgress(
    { item: sampleMovie, currentTime: 980, duration: 1000 },
    storage,
    3000
  );
  const updatedList = getContinueWatchingEntries(storage);
  assert.equal(updatedList.length, 1);
  assert.equal(updatedList[0].id, 76479);

  removeWatchProgress('tv', 76479, storage);
  assert.equal(getContinueWatchingEntries(storage).length, 0);
});

test('clearAllWatchProgress removes all saved entries at once', () => {
  const storage = createMemoryStorage();
  saveWatchProgress(
    { item: sampleMovie, currentTime: 120, duration: 1000 },
    storage,
    1000
  );
  saveWatchProgress(
    { item: sampleSeries, currentTime: 300, duration: 1200, season: 1, episode: 2 },
    storage,
    2000
  );
  assert.equal(getContinueWatchingEntries(storage).length, 2);
  clearAllWatchProgress(storage);
  assert.equal(getContinueWatchingEntries(storage).length, 0);
  assert.equal(getWatchProgress('movie', 693134, storage), null);
});

test('computeWatchPercent and formatPlaybackClock handle bounds cleanly', () => {
  assert.equal(computeWatchPercent(0, 100), 0);
  assert.equal(computeWatchPercent(50, 200), 25);
  assert.equal(computeWatchPercent(300, 200), 100);
  assert.equal(formatPlaybackClock(65), '1:05');
  assert.equal(formatPlaybackClock(3665), '1:01:05');
});
