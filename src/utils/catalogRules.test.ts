import test from 'node:test';
import assert from 'node:assert/strict';
import { MediaItem } from '../types/media';
import {
  build4KCatalogItems,
  buildDailyTop10,
  buildLegitPakistanTrending,
  buildModernPopularMovies,
  buildNewAndPopularItems,
  buildNewIn4KItems,
  buildNewReleasesItems,
  buildSearchTrendingItems,
  ensureCleanSynopsis,
  isAnimeMediaItem,
  isComingSoonMedia,
  matchesOttPlatform,
  sortOttShowcaseItems
} from './catalogRules';
import { buildTabHeroCandidates } from './heroFilter';
import { dailyShuffle } from './dailyRotation';
import {
  recordVerifiedStreamResolution,
  resetFourKRegistry
} from './fourKRegistry';

function makeItem(overrides: Partial<MediaItem>): MediaItem {
  return {
    id: overrides.id ?? Math.floor(Math.random() * 100000),
    tmdbId: overrides.tmdbId ?? 100,
    imdbId: overrides.imdbId ?? 'tt1234567',
    title: overrides.title ?? 'Sample Title',
    overview: overrides.overview ?? 'A compelling cinematic story built for streaming audiences.',
    backdrop_path: overrides.backdrop_path ?? '/back.jpg',
    poster_path: overrides.poster_path ?? '/post.jpg',
    media_type: overrides.media_type ?? 'movie',
    release_date: overrides.release_date ?? '2025-02-10',
    vote_average: overrides.vote_average ?? 8.0,
    vote_count: overrides.vote_count ?? 2500,
    popularity: overrides.popularity ?? 150,
    genres: overrides.genres ?? ['Action', 'Sci-Fi'],
    age_rating: '16+',
    match_score: overrides.match_score ?? 96,
    ...overrides
  };
}

test('isComingSoonMedia flags unreleased future titles and coming-soon catalog status', () => {
  const doomsday = makeItem({
    title: 'Avengers: Doomsday',
    release_date: '2026-12-18',
    catalogStatus: undefined
  });
  const flagged = makeItem({
    title: 'Upcoming Film',
    release_date: '2025-01-01',
    catalogStatus: 'coming-soon'
  });
  const released = makeItem({
    title: 'Dune: Part Two',
    release_date: '2024-03-01',
    catalogStatus: undefined
  });

  assert.equal(isComingSoonMedia(doomsday, '2026-05-01'), true);
  assert.equal(isComingSoonMedia(flagged, '2026-05-01'), true);
  assert.equal(isComingSoonMedia(released, '2026-05-01'), false);
});

test('ensureCleanSynopsis replaces placeholder synopses and keeps real descriptions', () => {
  const replaced = ensureCleanSynopsis('No synopsis available.', {
    title: 'Kabhi Main Kabhi Tum',
    media_type: 'tv',
    category: 'pakistani',
    genres: ['Romance', 'Drama'],
    year: 2024,
    original_language: 'ur'
  });
  assert.ok(!/no synopsis available/i.test(replaced));
  assert.ok(replaced.includes('Kabhi Main Kabhi Tum'));

  const kept = ensureCleanSynopsis(
    'Paul Atreides unites with the Fremen across Arrakis.',
    { title: 'Dune: Part Two', media_type: 'movie' }
  );
  assert.equal(kept, 'Paul Atreides unites with the Fremen across Arrakis.');
});

test('buildDailyTop10 ranks live daily trending & modern hits ahead of old 1990s classics', () => {
  const oldClassic = makeItem({
    id: 1,
    title: '1994 Classic',
    release_date: '1994-09-10',
    vote_average: 8.9,
    vote_count: 30000,
    match_score: 99
  });
  const todayHit = makeItem({
    id: 2,
    title: 'Live Daily Hit',
    release_date: '2026-03-01',
    trendingRank: 1,
    popularity: 950,
    vote_average: 7.9,
    vote_count: 1800,
    match_score: 95
  });
  const unreleased = makeItem({
    id: 3,
    title: 'Avengers: Doomsday',
    release_date: '2026-12-18',
    catalogStatus: 'coming-soon',
    trendingRank: 2
  });

  const top10 = buildDailyTop10([oldClassic, todayHit, unreleased], 'GLOBAL', '2026-05-01');
  assert.equal(top10.length, 1);
  assert.equal(top10[0].title, 'Live Daily Hit');
});

test('buildLegitPakistanTrending prioritizes authentic Pakistani serials and films', () => {
  const kmkt = makeItem({
    id: 260875,
    title: 'Kabhi Main Kabhi Tum',
    media_type: 'tv',
    category: 'pakistani',
    release_date: '2024-07-02',
    original_language: 'ur',
    genres: ['Pakistani Drama', 'Romance'],
    recommendationMarkets: ['PK']
  });
  const hollywood = makeItem({
    id: 500,
    title: 'Random Hollywood Film',
    category: 'movie',
    release_date: '2025-01-01'
  });

  const pkList = buildLegitPakistanTrending([hollywood, kmkt], '2026-05-01');
  assert.equal(pkList.length, 1);
  assert.equal(pkList[0].title, 'Kabhi Main Kabhi Tum');
});

test('buildModernPopularMovies, buildNewIn4KItems, and buildNewReleasesItems exclude old 1990s titles and fake 4K titles', () => {
  resetFourKRegistry();
  const movie1994 = makeItem({ id: 10, tmdbId: 10, title: 'Old 1994', release_date: '1994-05-01', vote_average: 8.8 });
  const movie2025 = makeItem({ id: 11, tmdbId: 11, title: 'Modern 2025 Hit', release_date: '2025-07-10', vote_average: 8.1, badge: '4K UHD' });
  const movie2024Non4K = makeItem({ id: 12, tmdbId: 12, title: 'Modern 2024 720p Only', release_date: '2024-04-12', vote_average: 8.9, badge: '4K UHD' });
  const movieNoBadge = makeItem({ id: 13, tmdbId: 13, title: 'Unverified High Rated', release_date: '2025-09-01', vote_average: 9.0, match_score: 99 });
  recordVerifiedStreamResolution('movie', 12, 720);

  const pool = [
    movie1994,
    movie2025,
    movie2024Non4K,
    movieNoBadge,
    ...Array.from({ length: 18 }, (_, i) =>
      makeItem({ id: 100 + i, tmdbId: 100 + i, title: `Modern ${i}`, release_date: '2024-06-01', vote_average: 7.8 })
    )
  ];

  const pop = buildModernPopularMovies(pool, '2026-05-01');
  assert.ok(!pop.some((m) => m.title === 'Old 1994'));

  const fourK = buildNewIn4KItems(pool, '2026-05-01');
  assert.ok(!fourK.some((m) => m.title === 'Old 1994'));
  assert.ok(!fourK.some((m) => m.title === 'Modern 2024 720p Only'));
  assert.ok(!fourK.some((m) => m.title === 'Unverified High Rated'));
  assert.equal(fourK[0].title, 'Modern 2025 Hit');

  const releases = buildNewReleasesItems(pool, '2026-05-01');
  assert.ok(!releases.some((m) => m.title === 'Old 1994'));
});

test('matchesOttPlatform accurately separates services instead of returning true everywhere', () => {
  const animeItem = makeItem({ title: 'Solo Leveling', category: 'anime', genres: ['Anime', 'Action'] });
  const bollywoodItem = makeItem({ title: '12th Fail', category: 'bollywood', genres: ['Bollywood', 'Drama'], original_language: 'hi' });

  assert.equal(matchesOttPlatform(animeItem, 'crunchyroll'), true);
  assert.equal(matchesOttPlatform(bollywoodItem, 'crunchyroll'), false);
  assert.equal(matchesOttPlatform(bollywoodItem, 'zee5'), true);
  assert.equal(matchesOttPlatform(animeItem, 'zee5'), false);
});

test('sortOttShowcaseItems elevates native platform Originals & modern hits above legacy network reruns', () => {
  const legacyProc = makeItem({
    id: 1,
    title: 'Law & Order: Special Victims Unit',
    media_type: 'tv',
    release_date: '1999-09-20',
    popularity: 920,
    vote_average: 7.9,
    vote_count: 3800,
    genres: ['Crime', 'Drama']
  });
  const squidGame = makeItem({
    id: 93405,
    title: 'Squid Game',
    media_type: 'tv',
    category: 'kdrama',
    release_date: '2021-09-17',
    popularity: 780,
    vote_average: 8.1,
    vote_count: 14500,
    ott_platform: 'Netflix',
    ott_platforms: ['Netflix'],
    genres: ['K-Drama', 'Thriller']
  });

  const sorted = sortOttShowcaseItems([legacyProc, squidGame], 'netflix', '2026-05-01');
  assert.equal(sorted[0].title, 'Squid Game');
});

test('buildLegitPakistanTrending ranks acclaimed high-engagement Pakistani hits ahead of zero-vote daily filler', () => {
  const filler = makeItem({
    id: 9991,
    title: 'Zero Vote Serial',
    media_type: 'tv',
    category: 'pakistani',
    release_date: '2026-03-01',
    vote_average: 7.2,
    vote_count: 0,
    popularity: 18,
    match_score: 91,
    recommendationMarkets: ['PK']
  });
  const kmkt = makeItem({
    id: 260875,
    title: 'Kabhi Main Kabhi Tum',
    media_type: 'tv',
    category: 'pakistani',
    release_date: '2024-07-02',
    vote_average: 8.6,
    vote_count: 85,
    popularity: 95,
    match_score: 98,
    recommendationMarkets: ['PK']
  });

  const pkList = buildLegitPakistanTrending([filler, kmkt], '2026-05-01');
  assert.equal(pkList[0].title, 'Kabhi Main Kabhi Tum');
});

test('build4KCatalogItems supports Anime filter separately from Western animated films', () => {
  const animeHit = makeItem({
    id: 501,
    title: 'Solo Leveling',
    media_type: 'tv',
    category: 'anime',
    original_language: 'ja',
    genres: ['Anime', 'Action'],
    badge: '4K UHD',
    release_date: '2025-01-10'
  });
  const pixarFilm = makeItem({
    id: 502,
    title: 'Inside Out 2',
    media_type: 'movie',
    category: 'movie',
    original_language: 'en',
    genres: ['Animation', 'Family'],
    badge: '4K UHD',
    release_date: '2024-06-14'
  });

  assert.equal(isAnimeMediaItem(animeHit), true);
  assert.equal(isAnimeMediaItem(pixarFilm), false);

  const anime4K = build4KCatalogItems([animeHit, pixarFilm], 'anime', '2026-05-01');
  assert.deepEqual(anime4K.map((m) => m.title), ['Solo Leveling']);

  const films4K = build4KCatalogItems([animeHit, pixarFilm], 'movie', '2026-05-01');
  assert.deepEqual(films4K.map((m) => m.title), ['Inside Out 2']);
});

test('buildSearchTrendingItems and buildNewAndPopularItems prioritize 2025-2026 recent launches over decade-old titles', () => {
  const recentPool = Array.from({ length: 18 }, (_, i) =>
    makeItem({
      id: 700 + i,
      title: `Recent 2026 Launch ${i}`,
      release_date: i % 2 === 0 ? '2026-02-15' : '2025-11-20',
      popularity: 300 + i
    })
  );
  const oldTitle = makeItem({
    id: 888,
    title: 'Old 2004 Classic',
    release_date: '2004-03-01',
    popularity: 9999,
    vote_count: 50000
  });

  const trending = buildSearchTrendingItems([oldTitle, ...recentPool], 42, dailyShuffle, '2026-05-01');
  assert.ok(trending.length >= 16);
  assert.ok(!trending.some((m) => m.title === 'Old 2004 Classic'));

  const newPopular = buildNewAndPopularItems([oldTitle, ...recentPool], 42, dailyShuffle, '2026-05-01');
  assert.ok(!newPopular.slice(0, 18).some((m) => m.title === 'Old 2004 Classic'));
});

test('buildTabHeroCandidates isolates category-accurate heroes per tab', () => {
  const hollywood = makeItem({ id: 1, title: 'Hollywood Blockbuster', media_type: 'movie', original_language: 'en' });
  const anime = makeItem({ id: 2, title: 'Jujutsu Kaisen', media_type: 'tv', category: 'anime', original_language: 'ja', genres: ['Anime'] });
  const bollywood = makeItem({ id: 3, title: 'Pathaan', media_type: 'movie', category: 'bollywood', original_language: 'hi', genres: ['Bollywood'] });
  const pakistani = makeItem({ id: 4, title: 'Humsafar', media_type: 'tv', category: 'pakistani', original_language: 'ur', genres: ['Pakistani Drama'] });
  const kdrama = makeItem({ id: 5, title: 'Moving', media_type: 'tv', category: 'kdrama', original_language: 'ko', genres: ['K-Drama'] });
  const sports = makeItem({ id: 6, title: 'Formula Drive', media_type: 'tv', category: 'sports', genres: ['Sports'] });

  const catalog = [hollywood, anime, bollywood, pakistani, kdrama, sports];
  assert.equal(buildTabHeroCandidates('anime', catalog, [hollywood], 1, dailyShuffle)[0].title, 'Jujutsu Kaisen');
  assert.equal(buildTabHeroCandidates('bollywood', catalog, [hollywood], 1, dailyShuffle)[0].title, 'Pathaan');
  assert.equal(buildTabHeroCandidates('pakistani', catalog, [hollywood], 1, dailyShuffle)[0].title, 'Humsafar');
  assert.equal(buildTabHeroCandidates('kdrama', catalog, [hollywood], 1, dailyShuffle)[0].title, 'Moving');
  assert.equal(buildTabHeroCandidates('sports', catalog, [hollywood], 1, dailyShuffle)[0].title, 'Formula Drive');
});
