import test from 'node:test';
import assert from 'node:assert/strict';
import { MOCK_MEDIA_CATALOG } from '../data/mockCatalog';
import { CURATED_GENRES_CATALOG } from '../data/curatedGenresCatalog';
import {
  buildHomeCategoryRows,
  buildMovieCategoryRows,
  buildSeriesCategoryRows
} from './catalogCategories';
import { buildDailyTop10 } from './catalogRules';

const MERGED_CATALOG = (() => {
  const seen = new Set<string>();
  return [...MOCK_MEDIA_CATALOG, ...CURATED_GENRES_CATALOG].filter((item) => {
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
})();

test('Home rows strictly use Top 10 Today with no country suffix and omit forbidden rows', () => {
  const rows = buildHomeCategoryRows(MERGED_CATALOG, 'AE');
  const titles = rows.map((r) => r.title);
  const ids = rows.map((r) => r.id);

  assert.ok(titles.includes('Top 10 Today'), 'Expected Top 10 Today row');
  assert.ok(!titles.some((t) => /in\s+(uae|us|uk|pakistan|global)/i.test(t)), 'No country suffix allowed in Top 10 or Popular rows');
  assert.ok(!ids.includes('regional_recommendations'), 'regional_recommendations must not appear');
  assert.ok(!titles.includes('Popular movies'), 'Popular movies must be replaced');
  assert.ok(!titles.includes('Top rated series'), 'Top rated series must be removed');
  assert.ok(titles.includes('Popular on Apple TV+'), 'Popular on Apple TV+ must be present');

  const expectedHomeRows = [
    'Revenge stories',
    'Heist movies',
    'Spy thrillers',
    'Psychological thrillers',
    'Space adventures',
    'Time travel',
    'Cyberpunk',
    'Romantic series',
    'Dark romance',
    'Survival horror',
    'Dark comedy',
    'Adventure movies & series',
    'Mystery movies & series',
    'Detective stories',
    'War movies & series',
    'Historical drama',
    'Teen drama',
    'Teen romance',
    'Spanish series'
  ];

  assert.ok(!titles.includes('French cinema'), 'French cinema must be removed');
  assert.ok(!titles.includes('Christmas classics'), 'Christmas classics must be removed');

  for (const expectedTitle of expectedHomeRows) {
    const row = rows.find((r) => r.title === expectedTitle);
    assert.ok(row && row.items.length > 0, `Expected non-empty home row: ${expectedTitle}`);
  }
});

test('Movies page includes all requested cinema genre shelves', () => {
  const top10 = buildDailyTop10(
    MERGED_CATALOG.filter((m) => m.media_type === 'movie'),
    'GLOBAL'
  );
  const rows = buildMovieCategoryRows(MERGED_CATALOG, top10);
  const titles = rows.map((r) => r.title);

  for (const genreTitle of [
    'Animation',
    'Romance',
    'Crime',
    'Mystery',
    'Documentary',
    'War',
    'Western',
    'Horror'
  ]) {
    const row = rows.find((r) => r.title === genreTitle);
    assert.ok(row && row.items.length > 0, `Expected non-empty Movies row: ${genreTitle} (got: ${titles.join(', ')})`);
  }
});

test('Series page includes all requested TV shelves', () => {
  const top10 = buildDailyTop10(
    MERGED_CATALOG.filter((m) => m.media_type === 'tv'),
    'GLOBAL'
  );
  const rows = buildSeriesCategoryRows(MERGED_CATALOG, top10);
  const titles = rows.map((r) => r.title);

  for (const genreTitle of [
    'Reality',
    'Animation',
    'Family',
    'Documentary',
    'Kids',
    'War & Politics'
  ]) {
    const row = rows.find((r) => r.title === genreTitle);
    assert.ok(row && row.items.length > 0, `Expected non-empty Series row: ${genreTitle} (got: ${titles.join(', ')})`);
  }
});
