import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfflineRecordKey,
  pickDownloadUrlForQuality,
  formatDownloadSize,
  buildOfflineMediaItem,
  OfflineDownloadRecord
} from './offlineLibrary';

test('buildOfflineRecordKey uniquely identifies movies and specific TV episodes', () => {
  assert.equal(buildOfflineRecordKey({ id: 550, media_type: 'movie' }), 'movie:550');
  assert.equal(buildOfflineRecordKey({ id: 93405, media_type: 'tv' }, 2, 4), 'tv:93405:s2:e4');
});

test('pickDownloadUrlForQuality selects exact or closest available quality tier', () => {
  const sources = {
    '1080p': ['https://cdn.example/1080.m3u8'],
    '720p': ['https://cdn.example/720.m3u8'],
    '480p': ['https://cdn.example/480.m3u8']
  };

  assert.equal(pickDownloadUrlForQuality(sources, 'https://cdn.example/fallback.m3u8', 720), 'https://cdn.example/720.m3u8');
  assert.equal(pickDownloadUrlForQuality(sources, 'https://cdn.example/fallback.m3u8', 2160), 'https://cdn.example/1080.m3u8');
  assert.equal(pickDownloadUrlForQuality(undefined, 'https://cdn.example/fallback.m3u8', 1080), 'https://cdn.example/fallback.m3u8');
});

test('formatDownloadSize formats MB and GB cleanly', () => {
  assert.equal(formatDownloadSize(512 * 1024), '0.5 MB');
  assert.equal(formatDownloadSize(450 * 1024 * 1024), '450 MB');
  assert.equal(formatDownloadSize(1.5 * 1024 * 1024 * 1024), '1.50 GB');
});

test('buildOfflineMediaItem maps offline record into playable MediaItem with blob URL', () => {
  const rec: OfflineDownloadRecord = {
    key: 'tv:93405:s1:e1',
    mediaId: 93405,
    tmdbId: 93405,
    imdbId: 'tt10919420',
    media_type: 'tv',
    category: 'kdrama',
    title: 'Squid Game',
    poster_path: 'https://image.tmdb.org/t/p/w500/poster.jpg',
    backdrop_path: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
    overview: 'Deadly games',
    genres: ['K-Drama', 'Thriller'],
    vote_average: 8.6,
    season: 1,
    episode: 1,
    qualityLabel: '1080p Full HD',
    targetHeight: 1080,
    filename: 'Squid Game S01E01 1080p.mp4',
    mime: 'video/mp4',
    sizeBytes: 320 * 1024 * 1024,
    percent: 100,
    phase: 'done',
    message: 'Saved offline',
    status: 'ready',
    createdAt: 1000,
    updatedAt: 2000
  };
  const media = buildOfflineMediaItem(rec, 'blob:https://stardusty.net/123');
  assert.equal(media.title, 'Squid Game (S1:E1)');
  assert.equal(media.video_url, 'blob:https://stardusty.net/123');
  assert.equal(media.initialSeason, 1);
  assert.equal(media.initialEpisode, 1);
});
