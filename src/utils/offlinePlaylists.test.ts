import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMultiPartBaseTitle,
  groupOfflineDownloadsIntoPlaylists
} from './offlinePlaylists';
import type { OfflineDownloadRecord } from './offlineLibrary';

function makeRecord(overrides: Partial<OfflineDownloadRecord>): OfflineDownloadRecord {
  return {
    key: overrides.key ?? 'movie:1',
    mediaId: overrides.mediaId ?? 1,
    tmdbId: overrides.tmdbId ?? 1,
    imdbId: overrides.imdbId ?? 'tt0000001',
    media_type: overrides.media_type ?? 'movie',
    title: overrides.title ?? 'Sample',
    poster_path: overrides.poster_path ?? '/p.jpg',
    backdrop_path: overrides.backdrop_path ?? '/b.jpg',
    overview: '',
    genres: ['Action'],
    vote_average: 8,
    qualityLabel: '1080p Full HD',
    targetHeight: 1080,
    filename: 'file.mp4',
    mime: 'video/mp4',
    sizeBytes: 100 * 1024 * 1024,
    percent: 100,
    phase: 'done',
    message: 'Ready',
    status: 'ready',
    createdAt: overrides.createdAt ?? 100,
    updatedAt: overrides.updatedAt ?? 100,
    ...overrides
  };
}

test('extractMultiPartBaseTitle recognizes common multi-part movie naming patterns', () => {
  assert.equal(extractMultiPartBaseTitle('Dune: Part One'), 'Dune');
  assert.equal(extractMultiPartBaseTitle('Dune: Part Two'), 'Dune');
  assert.equal(extractMultiPartBaseTitle('Kill Bill: Vol. 1'), 'Kill Bill');
  assert.equal(extractMultiPartBaseTitle('Kill Bill: Vol. 2'), 'Kill Bill');
  assert.equal(extractMultiPartBaseTitle('John Wick: Chapter 4'), 'John Wick');
  assert.equal(extractMultiPartBaseTitle('Wicked - Part II'), 'Wicked');
  assert.equal(extractMultiPartBaseTitle('Interstellar'), null);
});

test('groupOfflineDownloadsIntoPlaylists groups multi-episode TV shows sorted by season and episode', () => {
  const e3 = makeRecord({ key: 'tv:100:s1:e3', tmdbId: 100, mediaId: 100, media_type: 'tv', title: 'Severance', season: 1, episode: 3 });
  const e1 = makeRecord({ key: 'tv:100:s1:e1', tmdbId: 100, mediaId: 100, media_type: 'tv', title: 'Severance', season: 1, episode: 1 });
  const e2 = makeRecord({ key: 'tv:100:s2:e1', tmdbId: 100, mediaId: 100, media_type: 'tv', title: 'Severance', season: 2, episode: 1 });
  const singleEp = makeRecord({ key: 'tv:200:s1:e1', tmdbId: 200, mediaId: 200, media_type: 'tv', title: 'Solo Show', season: 1, episode: 1 });

  const grouped = groupOfflineDownloadsIntoPlaylists([e3, e1, e2, singleEp]);
  assert.equal(grouped.playlists.length, 1);
  assert.equal(grouped.playlists[0].kind, 'tv');
  assert.equal(grouped.playlists[0].title, 'Severance');
  assert.deepEqual(
    grouped.playlists[0].items.map((i) => `S${i.season}E${i.episode}`),
    ['S1E1', 'S1E3', 'S2E1']
  );
  assert.equal(grouped.standalone.length, 1);
  assert.equal(grouped.standalone[0].title, 'Solo Show');
});

test('groupOfflineDownloadsIntoPlaylists groups multi-part movies and leaves solo films standalone', () => {
  const dune2 = makeRecord({ key: 'movie:693134', tmdbId: 693134, title: 'Dune: Part Two', sizeBytes: 250 });
  const dune1 = makeRecord({ key: 'movie:438631', tmdbId: 438631, title: 'Dune: Part One', sizeBytes: 200 });
  const solo = makeRecord({ key: 'movie:157336', tmdbId: 157336, title: 'Interstellar', sizeBytes: 300 });

  const grouped = groupOfflineDownloadsIntoPlaylists([dune2, solo, dune1]);
  assert.equal(grouped.playlists.length, 1);
  assert.equal(grouped.playlists[0].kind, 'movie_collection');
  assert.equal(grouped.playlists[0].title, 'Dune');
  assert.equal(grouped.playlists[0].totalSizeBytes, 450);
  assert.deepEqual(
    grouped.playlists[0].items.map((i) => i.title),
    ['Dune: Part One', 'Dune: Part Two']
  );
  assert.equal(grouped.standalone.length, 1);
  assert.equal(grouped.standalone[0].title, 'Interstellar');
});
