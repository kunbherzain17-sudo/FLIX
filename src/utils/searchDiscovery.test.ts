import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentSearchTerm,
  normalizeRecentSearches,
  filterAndSortSearchItems
} from './searchDiscovery';
import { MediaItem } from '../types/media';

function makeItem(partial: Partial<MediaItem> & { id: number; title: string }): MediaItem {
  return {
    tmdbId: partial.id,
    imdbId: `tt${partial.id}`,
    overview: 'overview',
    backdrop_path: '/b.jpg',
    poster_path: '/p.jpg',
    media_type: 'movie',
    vote_average: 8.0,
    vote_count: 500,
    genres: ['Action'],
    age_rating: 'PG-13',
    match_score: 95,
    ...partial
  };
}

test('addRecentSearchTerm deduplicates case-insensitively and puts newest first', () => {
  const initial = ['deathnote', 'tmkoc'];
  const updated = addRecentSearchTerm(initial, 'Inception');
  assert.deepEqual(updated, ['Inception', 'deathnote', 'tmkoc']);

  const dupe = addRecentSearchTerm(updated, 'DEATHNOTE');
  assert.deepEqual(dupe, ['DEATHNOTE', 'Inception', 'tmkoc']);
});

test('normalizeRecentSearches handles invalid and excessive inputs', () => {
  assert.deepEqual(normalizeRecentSearches(null), []);
  assert.deepEqual(normalizeRecentSearches(['one', 123, '  two  ', 'one']), ['one', 'two']);
});

test('filterAndSortSearchItems filters by type, genre, and relevance sorting', () => {
  const items: MediaItem[] = [
    makeItem({ id: 1, title: 'Stranger Things', media_type: 'tv', genres: ['Sci-Fi', 'Drama'], vote_average: 8.6 }),
    makeItem({ id: 2, title: 'Doctor Strange', media_type: 'movie', genres: ['Action', 'Fantasy'], vote_average: 7.5 }),
    makeItem({ id: 3, title: 'Strange World', media_type: 'movie', genres: ['Animation', 'Adventure'], vote_average: 6.5 })
  ];

  const moviesOnly = filterAndSortSearchItems(items, { typeFilter: 'movie', query: 'strange' });
  assert.equal(moviesOnly.length, 2);
  assert.ok(moviesOnly.every((i) => i.media_type === 'movie'));

  const scifiOnly = filterAndSortSearchItems(items, { genreFilter: 'Sci-Fi' });
  assert.equal(scifiOnly.length, 1);
  assert.equal(scifiOnly[0].title, 'Stranger Things');

  const relevance = filterAndSortSearchItems(items, { query: 'Doctor Strange' });
  assert.equal(relevance[0].title, 'Doctor Strange');
});

test('filterAndSortSearchItems surfaces coming-soon titles on explicit query while hiding them when query is empty', () => {
  const upcoming = makeItem({
    id: 1003596,
    title: 'Avengers: Doomsday',
    catalogStatus: 'coming-soon',
    release_date: '2026-12-15'
  });
  assert.equal(filterAndSortSearchItems([upcoming], { query: '' }).length, 0);
  const found = filterAndSortSearchItems([upcoming], { query: 'Avengers: Doomsday' });
  assert.equal(found.length, 1);
  assert.equal(found[0].title, 'Avengers: Doomsday');
});
