import test from 'node:test';
import assert from 'node:assert/strict';
import { isHollywoodHeroCandidate, selectHollywoodHeroCandidates } from './heroFilter';
import type { MediaItem } from '../types/media';

function makeItem(overrides: Partial<MediaItem>): MediaItem {
  return {
    id: 1,
    tmdbId: 1,
    imdbId: 'tt0000001',
    title: 'Sample Hollywood Film',
    overview: 'Sample overview',
    backdrop_path: 'https://image.tmdb.org/t/p/original/sample.jpg',
    poster_path: 'https://image.tmdb.org/t/p/w780/sample.jpg',
    media_type: 'movie',
    vote_average: 8.2,
    vote_count: 5000,
    genres: ['Action', 'Sci-Fi'],
    age_rating: 'PG-13',
    match_score: 98,
    original_language: 'en',
    ...overrides
  };
}

test('accepts English Hollywood titles and curated Hollywood catalog items', () => {
  assert.equal(isHollywoodHeroCandidate(makeItem({ title: 'Dune: Part Two' })), true);
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ original_language: undefined, category: 'movie' })),
    true
  );
});

test('excludes Bollywood, Pakistani, Anime, K-Drama, Sports, Live TV, and non-English items', () => {
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Jawan', category: 'bollywood', original_language: 'hi' })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Tere Bin', category: 'pakistani', original_language: 'ur' })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Solo Leveling', category: 'anime', original_language: 'ja' })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Squid Game', category: 'kdrama', original_language: 'ko' })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'ID Market Film', original_language: 'id', recommendationMarkets: ['ID'] })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Coming Soon', catalogStatus: 'coming-soon' })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Live Broadcast', isLive: true })),
    false
  );
  assert.equal(
    isHollywoodHeroCandidate(makeItem({ title: 'Unsplash Fallback', backdrop_path: 'https://images.unsplash.com/photo-1' })),
    false
  );
});

test('selectHollywoodHeroCandidates strictly returns up to 5 Hollywood titles even when mixed with regional items', () => {
  const catalog: MediaItem[] = [
    makeItem({ id: 10, title: 'ID Market Film', original_language: 'id', recommendationMarkets: ['ID'], popularity: 9999 }),
    makeItem({ id: 11, title: 'RRR', category: 'bollywood', genres: ['Action', 'Bollywood'], original_language: 'te', popularity: 9500 }),
    makeItem({ id: 12, title: 'Attack on Titan', category: 'anime', original_language: 'ja', popularity: 9200 }),
    makeItem({ id: 1, title: 'Dune: Part Two', popularity: 500 }),
    makeItem({ id: 2, title: 'Interstellar', popularity: 480 }),
    makeItem({ id: 3, title: 'Oppenheimer', popularity: 470 }),
    makeItem({ id: 4, title: 'Inception', popularity: 460 }),
    makeItem({ id: 5, title: 'The Dark Knight', popularity: 450 }),
    makeItem({ id: 6, title: 'Gladiator II', popularity: 440 })
  ];

  const selected = selectHollywoodHeroCandidates(catalog, 20261205, (arr) => [...arr], 5);
  assert.equal(selected.length, 5);
  assert.equal(selected.every((item) => isHollywoodHeroCandidate(item)), true);
  assert.equal(selected.some((item) => item.title === 'ID Market Film' || item.title === 'RRR'), false);
});
