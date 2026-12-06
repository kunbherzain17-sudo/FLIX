import test from 'node:test';
import assert from 'node:assert/strict';
import { getShareableMediaUrl, parseMediaDeepLink, getSocialShareLinks } from './mediaSharing';
import { MediaItem } from '../types/media';

const mockMovie: MediaItem = {
  id: 872585,
  tmdbId: 872585,
  imdbId: 'tt15398776',
  title: 'Oppenheimer',
  overview: 'The story of J. Robert Oppenheimer.',
  backdrop_path: '/b.jpg',
  poster_path: '/p.jpg',
  media_type: 'movie',
  vote_average: 8.9,
  vote_count: 9000,
  genres: ['Drama', 'History'],
  age_rating: 'R',
  match_score: 98
};

const mockSeries: MediaItem = {
  id: 76479,
  tmdbId: 76479,
  imdbId: 'tt1190634',
  title: 'The Boys',
  overview: 'A group of vigilantes set out to take down corrupt superheroes.',
  backdrop_path: '/b.jpg',
  poster_path: '/p.jpg',
  media_type: 'tv',
  vote_average: 8.5,
  vote_count: 8500,
  genres: ['Action', 'Sci-Fi'],
  age_rating: 'TV-MA',
  match_score: 96
};

test('getShareableMediaUrl constructs clean watch link for movies', () => {
  const url = getShareableMediaUrl(mockMovie);
  assert.ok(url.includes('watch=872585'));
});

test('getShareableMediaUrl encodes season and episode for series', () => {
  const url = getShareableMediaUrl(mockSeries, { season: 3, episode: 4 });
  assert.ok(url.includes('watch=76479'));
  assert.ok(url.includes('s=3'));
  assert.ok(url.includes('e=4'));
});

test('parseMediaDeepLink extracts mediaId, season, and episode correctly', () => {
  const link = '?watch=76479&s=2&e=5';
  const parsed = parseMediaDeepLink(link);
  assert.equal(parsed.mediaId, '76479');
  assert.equal(parsed.season, 2);
  assert.equal(parsed.episode, 5);
});

test('parseMediaDeepLink handles movies without season/episode', () => {
  const link = '?watch=872585';
  const parsed = parseMediaDeepLink(link);
  assert.equal(parsed.mediaId, '872585');
  assert.equal(parsed.season, null);
  assert.equal(parsed.episode, null);
});

test('parseMediaDeepLink handles empty or invalid query strings gracefully', () => {
  const parsed = parseMediaDeepLink('');
  assert.equal(parsed.mediaId, null);
  assert.equal(parsed.season, null);
  assert.equal(parsed.episode, null);
});

test('getSocialShareLinks generates direct links for all social apps', () => {
  const { shareUrl, title, text, links } = getSocialShareLinks(mockMovie);
  assert.ok(shareUrl.includes('watch=872585'));
  assert.ok(title.includes('Oppenheimer'));
  assert.ok(text.includes('Oppenheimer'));

  const appIds = links.map((l) => l.id);
  assert.ok(appIds.includes('whatsapp'));
  assert.ok(appIds.includes('telegram'));
  assert.ok(appIds.includes('twitter'));
  assert.ok(appIds.includes('facebook'));
  assert.ok(appIds.includes('reddit'));
  assert.ok(appIds.includes('email'));

  const wa = links.find((l) => l.id === 'whatsapp');
  assert.ok(wa?.url.startsWith('https://api.whatsapp.com/send?text='));

  const tg = links.find((l) => l.id === 'telegram');
  assert.ok(tg?.url.startsWith('https://t.me/share/url?'));

  const tw = links.find((l) => l.id === 'twitter');
  assert.ok(tw?.url.startsWith('https://twitter.com/intent/tweet?'));
});

test('getSocialShareLinks correctly includes season and episode details for TV series', () => {
  const { title, text, links } = getSocialShareLinks(mockSeries, { season: 2, episode: 6 });
  assert.ok(title.includes('Season 2, Episode 6'));
  assert.ok(text.includes('Season 2, Episode 6'));
  const wa = links.find((l) => l.id === 'whatsapp');
  assert.ok(wa?.url.includes(encodeURIComponent('Season 2, Episode 6')));
});
