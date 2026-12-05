import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrowseStudioShelf,
  getStudioItems,
  getStudioMetadataById
} from './browseByStudio';
import { MediaItem } from '../types/media';

function makeMedia(partial: Partial<MediaItem> & { id: number; title: string }): MediaItem {
  return {
    tmdbId: partial.id,
    imdbId: `tt${partial.id}`,
    overview: 'Test',
    backdrop_path: `/studio-b-${partial.id}.jpg`,
    poster_path: `/studio-p-${partial.id}.jpg`,
    media_type: 'movie',
    vote_average: 8.0,
    vote_count: 1000,
    genres: ['Drama'],
    age_rating: 'PG-13',
    match_score: 94,
    ...partial
  };
}

test('getStudioItems ranks direct signature titles ahead of broad genre matches', () => {
  const marvel = getStudioMetadataById('marvel');
  assert.ok(marvel);

  const catalog: MediaItem[] = [
    makeMedia({ id: 1, title: 'Generic Action Flick', genres: ['Action'], vote_count: 5000 }),
    makeMedia({ id: 2, title: 'Avengers: Endgame', genres: ['Action', 'Sci-Fi'], vote_count: 1200 })
  ];

  const results = getStudioItems(catalog, marvel);
  assert.equal(results[0]?.title, 'Avengers: Endgame');
});

test('buildBrowseStudioShelf selects distinct non-duplicate artwork across studios', () => {
  const catalog: MediaItem[] = [
    makeMedia({ id: 10, title: 'Spider-Man: Across the Spider-Verse', genres: ['Animation', 'Action'] }),
    makeMedia({ id: 11, title: 'Everything Everywhere All at Once', genres: ['Sci-Fi', 'Drama'] }),
    makeMedia({ id: 12, title: 'Toy Story', genres: ['Animation', 'Family'] }),
    makeMedia({ id: 13, title: 'Spirited Away', category: 'anime', genres: ['Anime', 'Fantasy'] }),
    makeMedia({ id: 14, title: 'Dune: Part Two', genres: ['Sci-Fi', 'Adventure'] }),
    makeMedia({ id: 15, title: 'RRR (Rise Roar Revolt)', category: 'bollywood', genres: ['Bollywood', 'Action'] }),
    makeMedia({ id: 16, title: 'The Last of Us', media_type: 'tv', genres: ['Drama'] }),
    makeMedia({ id: 17, title: 'Veer-Zaara', category: 'bollywood', genres: ['Bollywood', 'Romance'] }),
    makeMedia({ id: 18, title: 'Breaking Bad', media_type: 'tv', genres: ['Crime', 'Drama'] }),
    makeMedia({ id: 19, title: 'The Batman', genres: ['Crime', 'Action'] })
  ];

  const shelf = buildBrowseStudioShelf(catalog);
  assert.equal(shelf.length, 10);
  const pickedIds = shelf.map((entry) => entry.thumbnailItem?.id);
  assert.equal(new Set(pickedIds).size, pickedIds.length);
});

test('Pixar avoids false-positive substring matches on live-action talk shows', () => {
  const pixar = getStudioMetadataById('pixar');
  assert.ok(pixar);

  const catalog: MediaItem[] = [
    makeMedia({ id: 20, title: 'The Tonight Show Starring Johnny Carson', media_type: 'tv', genres: ['Comedy', 'Talk'], popularity: 9999 }),
    makeMedia({ id: 21, title: 'Supernatural', media_type: 'tv', genres: ['Drama', 'Mystery'], popularity: 8000 }),
    makeMedia({ id: 22, title: 'Inside Out 2', media_type: 'movie', genres: ['Animation', 'Family'], popularity: 500 })
  ];

  const pixarEntry = buildBrowseStudioShelf(catalog).find((e) => e.studio.id === 'pixar');
  assert.equal(pixarEntry?.thumbnailItem?.title, 'Inside Out 2');
});
