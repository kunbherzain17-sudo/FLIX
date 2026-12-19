import { MediaItem } from '../types/media';
import {
  buildDailyTop10,
  buildNewIn4KItems,
  buildNewReleasesItems,
  isComingSoonMedia,
  matchesOttPlatform,
  sortOttShowcaseItems
} from './catalogRules';

export interface CatalogRow {
  id: string;
  title: string;
  subtitle?: string;
  isTop10?: boolean;
  items: MediaItem[];
}

function getPopularityRank(item: MediaItem): number {
  return item.popularity || item.vote_average * Math.log10((item.vote_count || 0) + 10);
}

function getTextBlob(item: MediaItem): string {
  return `${item.title} ${item.overview || ''} ${(item.genres || []).join(' ')} ${item.badge || ''}`.toLowerCase();
}

function hasAnyGenre(item: MediaItem, ...targets: string[]): boolean {
  const genresLower = (item.genres || []).map((g) => g.toLowerCase());
  return targets.some((target) => {
    const t = target.toLowerCase();
    return genresLower.some((g) => g === t || g.includes(t));
  });
}

function matchesRegex(item: MediaItem, regex: RegExp): boolean {
  return regex.test(getTextBlob(item));
}

type ShuffleFn = <T>(candidates: readonly T[], seedValue: number, salt: string) => T[];

function selectRowItems(
  pool: MediaItem[],
  primaryFilter: (item: MediaItem) => boolean,
  fallbackFilter?: (item: MediaItem) => boolean,
  limit = 28,
  shuffle?: { seed: number; fn: ShuffleFn; salt: string }
): MediaItem[] {
  const seen = new Set<string>();
  const primary: MediaItem[] = [];
  const secondary: MediaItem[] = [];

  for (const item of pool) {
    if (!item || item.isLive || isComingSoonMedia(item)) continue;
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) continue;
    if (primaryFilter(item)) {
      seen.add(key);
      primary.push(item);
    } else if (fallbackFilter && fallbackFilter(item)) {
      seen.add(key);
      secondary.push(item);
    }
  }

  primary.sort((a, b) => getPopularityRank(b) - getPopularityRank(a));
  secondary.sort((a, b) => getPopularityRank(b) - getPopularityRank(a));
  const combined = [...primary, ...secondary];
  if (!shuffle) {
    return combined.slice(0, limit);
  }
  const topWindow = combined.slice(0, Math.min(18, combined.length));
  const restWindow = combined.slice(topWindow.length);
  return [...shuffle.fn(topWindow, shuffle.seed, shuffle.salt), ...restWindow].slice(0, limit);
}

export function buildHomeCategoryRows(
  viewItems: MediaItem[],
  marketCode = 'GLOBAL',
  shuffleSeed?: number,
  shuffleFn?: ShuffleFn
): CatalogRow[] {
  const cleanPool = viewItems.filter(
    (item) =>
      !item.isLive &&
      !isComingSoonMedia(item) &&
      !item.genres.some((g) => g.toUpperCase() === 'EROTIC')
  );
  const top10Items = buildDailyTop10(cleanPool, marketCode);
  const newReleases = buildNewReleasesItems(cleanPool);
  const newIn4K = buildNewIn4KItems(cleanPool);
  const makeShuffle = (salt: string) =>
    shuffleSeed !== undefined && shuffleFn
      ? { seed: shuffleSeed, fn: shuffleFn, salt }
      : undefined;
  const newEpisodes = selectRowItems(
    cleanPool,
    (item) => item.media_type === 'tv' && item.catalogStatus === 'new-episode',
    (item) => item.media_type === 'tv' && (item.first_air_date || '') >= '2024',
    28,
    makeShuffle('new-episodes')
  );

  const popularAppleTvBase = sortOttShowcaseItems(
    cleanPool.filter((item) => matchesOttPlatform(item, 'apple_tv')),
    'apple_tv'
  ).slice(0, 28);
  const popularAppleTv =
    shuffleSeed !== undefined && shuffleFn
      ? [
          ...shuffleFn(popularAppleTvBase.slice(0, 14), shuffleSeed, 'popular-apple-tv'),
          ...popularAppleTvBase.slice(14)
        ]
      : popularAppleTvBase;

  const pickHome = (
    salt: string,
    primaryFilter: (item: MediaItem) => boolean,
    fallbackFilter?: (item: MediaItem) => boolean
  ) => selectRowItems(cleanPool, primaryFilter, fallbackFilter, 28, makeShuffle(salt));

  const hiddenGems = pickHome(
    'hidden-gems',
    (item) => item.vote_average >= 7.0 && (item.vote_count ?? 0) > 0 && (item.vote_count ?? 0) < 900,
    (item) => item.vote_average >= 7.4 && (item.popularity ?? 0) < 80
  );

  const criticallyAcclaimed = pickHome(
    'critically-acclaimed',
    (item) => item.vote_average >= 8.0 && (item.vote_count || 0) >= 250,
    (item) => item.vote_average >= 7.8
  );

  const familyNight = pickHome(
    'family-night',
    (item) => hasAnyGenre(item, 'Family', 'Kids') || (hasAnyGenre(item, 'Animation') && item.age_rating !== 'TV-MA'),
    (item) => hasAnyGenre(item, 'Adventure', 'Comedy')
  );

  const actionSeries = pickHome(
    'action-series',
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Action'),
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Adventure', 'Crime')
  );

  const sciFiSeries = pickHome(
    'scifi-series',
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Sci-Fi', 'Sci-Fi & Fantasy'),
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Mystery', 'Thriller')
  );

  const romanticMovies = pickHome(
    'romantic-movies',
    (item) => item.media_type === 'movie' && hasAnyGenre(item, 'Romance')
  );

  const horrorMovies = pickHome(
    'horror-movies',
    (item) => item.media_type === 'movie' && hasAnyGenre(item, 'Horror')
  );

  const comedyMovies = pickHome(
    'comedy-movies',
    (item) => item.media_type === 'movie' && hasAnyGenre(item, 'Comedy')
  );

  const animeItems = pickHome(
    'anime-home',
    (item) => item.category === 'anime' || hasAnyGenre(item, 'Anime', 'Animation')
  );


  const revengeStories = pickHome(
    'revenge-stories',
    (item) => matchesRegex(item, /\b(revenge|vengeance|avenge|retribution|payback|vendetta|betray)\b/i),
    (item) => hasAnyGenre(item, 'Crime', 'Thriller') && hasAnyGenre(item, 'Action', 'Drama')
  );

  const heistMovies = pickHome(
    'heist-movies',
    (item) =>
      item.media_type === 'movie' &&
      matchesRegex(item, /\b(heist|robbery|robber|thief|thieves|vault|con|crew|steal|ocean's|italian job|heat|town)\b/i),
    (item) => item.media_type === 'movie' && hasAnyGenre(item, 'Crime') && hasAnyGenre(item, 'Thriller', 'Action')
  );

  const spyThrillers = pickHome(
    'spy-thrillers',
    (item) => matchesRegex(item, /\b(spy|espionage|cia|mi6|mossad|agent|undercover|intelligence|bourne|bond|mission: impossible|tinker|kingsman)\b/i),
    (item) => hasAnyGenre(item, 'Thriller', 'Action') && hasAnyGenre(item, 'Mystery', 'Crime')
  );

  const psychologicalThrillers = pickHome(
    'psychological-thrillers',
    (item) => matchesRegex(item, /\b(psycholog|mind|paranoi|trauma|obsession|manipulat|delusion|memory|hallucinat|shutter|black swan|gone girl|prisoners|se7en|severance)\b/i),
    (item) => hasAnyGenre(item, 'Thriller') && hasAnyGenre(item, 'Mystery', 'Drama')
  );

  const spaceAdventures = pickHome(
    'space-adventures',
    (item) => matchesRegex(item, /\b(space|galaxy|planet|orbit|astronaut|starship|mars|moon|cosmos|interstellar|dune|star wars|guardians|expanse|alien|apollo)\b/i),
    (item) => hasAnyGenre(item, 'Sci-Fi') && hasAnyGenre(item, 'Adventure', 'Action')
  );

  const timeTravel = pickHome(
    'time-travel',
    (item) => matchesRegex(item, /\b(time travel|time loop|timeline|future|past|century|back to the future|looper|tenet|predestination|dark|edge of tomorrow|12 monkeys|groundhog|primer)\b/i),
    (item) => hasAnyGenre(item, 'Sci-Fi') && hasAnyGenre(item, 'Mystery', 'Drama')
  );

  const cyberpunk = pickHome(
    'cyberpunk',
    (item) => matchesRegex(item, /\b(cyberpunk|cyber|android|cyborg|neon|virtual|matrix|blade runner|ghost in the shell|edgerunners|akira|altered carbon|dystop|hack|ai\b)\b/i),
    (item) => hasAnyGenre(item, 'Sci-Fi') && hasAnyGenre(item, 'Action', 'Thriller')
  );

  const romanticSeries = pickHome(
    'romantic-series',
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Romance'),
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Drama') && matchesRegex(item, /\b(love|heart|couple|affair|bridgerton|romance|marri)\b/i)
  );

  const darkRomance = pickHome(
    'dark-romance',
    (item) =>
      (hasAnyGenre(item, 'Romance') && hasAnyGenre(item, 'Thriller', 'Mystery', 'Horror', 'Crime')) ||
      matchesRegex(item, /\b(obsession|forbidden|affair|seduc|passion|you\b|fifty shades|eyes wide shut|twilight|saltburn|bridgerton|rebecca)\b/i),
    (item) => hasAnyGenre(item, 'Romance') && hasAnyGenre(item, 'Drama')
  );

  const survivalHorror = pickHome(
    'survival-horror',
    (item) =>
      hasAnyGenre(item, 'Horror') &&
      matchesRegex(item, /\b(surviv|apocalypse|infected|zombie|quarantine|trapped|island|alien|last of us|quiet place|descent|thing|hereditary|alien)\b/i),
    (item) => hasAnyGenre(item, 'Horror')
  );

  const darkComedy = pickHome(
    'dark-comedy',
    (item) =>
      hasAnyGenre(item, 'Comedy') &&
      (hasAnyGenre(item, 'Crime', 'Thriller', 'Horror', 'Mystery') ||
        matchesRegex(item, /\b(dark comedy|satire|murder|fargo|white lotus|succession|barry|parasite|banshees|knives out|fleabag|wednesday)\b/i)),
    (item) => hasAnyGenre(item, 'Comedy') && hasAnyGenre(item, 'Drama')
  );

  const adventureCollection = pickHome(
    'adventure-collection',
    (item) => hasAnyGenre(item, 'Adventure')
  );

  const mysteryCollection = pickHome(
    'mystery-collection',
    (item) => hasAnyGenre(item, 'Mystery')
  );

  const detectiveStories = pickHome(
    'detective-stories',
    (item) => matchesRegex(item, /\b(detective|investigat|sherlock|inspector|sleuth|murder|whodunit|fbi|homicide|private eye|zodiac|true detective|knives out|mare|luther|mindhunter)\b/i),
    (item) => hasAnyGenre(item, 'Crime') && hasAnyGenre(item, 'Mystery')
  );

  const warCollection = pickHome(
    'war-collection',
    (item) => hasAnyGenre(item, 'War', 'War & Politics') || matchesRegex(item, /\b(war\b|soldier|battle|army|military|platoon|trench|dunkirk|1917|band of brothers|oppenheimer)\b/i)
  );

  const historicalDrama = pickHome(
    'historical-drama',
    (item) => hasAnyGenre(item, 'History') || (hasAnyGenre(item, 'Drama') && matchesRegex(item, /\b(king|queen|empire|century|historic|crown|gladiator|viking|rome|tudor|shogun|chernobyl)\b/i)),
    (item) => hasAnyGenre(item, 'Drama') && hasAnyGenre(item, 'War')
  );

  const teenDrama = pickHome(
    'teen-drama',
    (item) => matchesRegex(item, /\b(high school|teen|teenager|college|campus|coming-of-age|youth|euphoria|stranger things|sex education|heartstopper|outer banks|wednesday|ginny|elite)\b/i),
    (item) => item.media_type === 'tv' && hasAnyGenre(item, 'Drama') && ['TV-14', 'PG-13'].includes(item.age_rating)
  );

  const teenRomance = pickHome(
    'teen-romance',
    (item) =>
      (hasAnyGenre(item, 'Romance') && matchesRegex(item, /\b(teen|high school|summer|crush|first love|youth|college|all the boys|heartstopper|summer i turned|kissing booth|culpa)\b/i)) ||
      matchesRegex(item, /\b(teen romance|high school love|first love|heartstopper|all the boys)\b/i),
    (item) => hasAnyGenre(item, 'Romance') && hasAnyGenre(item, 'Comedy', 'Drama')
  );

  const spanishSeries = pickHome(
    'spanish-series',
    (item) =>
      item.media_type === 'tv' &&
      (item.original_language === 'es' || hasAnyGenre(item, 'Spanish Series')),
    (item) => item.original_language === 'es'
  );

  const koreanDramas = pickHome(
    'kdrama-home',
    (item) => item.category === 'kdrama' || hasAnyGenre(item, 'K-Drama') || item.original_language === 'ko'
  );

  const southIndian = pickHome(
    'south-indian-home',
    (item) =>
      ['ta', 'te', 'ml', 'kn'].includes((item.original_language || '').toLowerCase()) ||
      hasAnyGenre(item, 'South Indian', 'Tamil', 'Telugu', 'Malayalam', 'Kannada')
  );

  const indonesian = pickHome(
    'indonesian-home',
    (item) =>
      (item.original_language || '').toLowerCase() === 'id' ||
      hasAnyGenre(item, 'Indonesian')
  );

  const turkishDramas = pickHome(
    'turkish-dramas-home',
    (item) =>
      (item.original_language || '').toLowerCase() === 'tr' ||
      hasAnyGenre(item, 'Turkish Drama', 'Turkish')
  );

  const cDramas = pickHome(
    'c-drama-home',
    (item) =>
      (item.original_language || '').toLowerCase() === 'zh' ||
      hasAnyGenre(item, 'C-Drama', 'Chinese Drama', 'Chinese Cinema')
  );

  const documentaries = pickHome(
    'documentaries-home',
    (item) => hasAnyGenre(item, 'Documentary', 'Documentaries')
  );

  const football = pickHome(
    'football-home',
    (item) =>
      hasAnyGenre(item, 'Football', 'Soccer') ||
      matchesRegex(item, /\b(football|soccer|fifa|champions league|premier league|world cup|messi|ronaldo|ted lasso|sunderland|wrexham|uefa)\b/i),
    (item) => hasAnyGenre(item, 'Sports', 'Sport')
  );

  const cricket = pickHome(
    'cricket-home',
    (item) =>
      hasAnyGenre(item, 'Cricket') ||
      matchesRegex(item, /\b(cricket|ipl|world cup|test match|dhoni|kohli|sachin|lagaan|jersey|83\b|ms dhoni|bcci|wicket|stadium)\b/i)
  );

  const kids = pickHome(
    'kids-home',
    (item) =>
      hasAnyGenre(item, 'Kids', 'Kids & Family', 'Family') ||
      (hasAnyGenre(item, 'Animation') && ['G', 'PG', 'TV-G', 'TV-Y', 'TV-Y7', '10+'].includes(item.age_rating))
  );

  const indian = pickHome(
    'indian-home',
    (item) =>
      item.category === 'bollywood' ||
      hasAnyGenre(item, 'Bollywood', 'Indian', 'Indian Drama', 'South Indian', 'Punjabi') ||
      ['hi', 'ta', 'te', 'ml', 'kn', 'pa', 'bn', 'mr'].includes((item.original_language || '').toLowerCase())
  );

  const hindi = pickHome(
    'hindi-home',
    (item) =>
      (item.original_language || '').toLowerCase() === 'hi' ||
      hasAnyGenre(item, 'Hindi', 'Bollywood')
  );

  const fightzone = pickHome(
    'fightzone-home',
    (item) =>
      hasAnyGenre(item, 'Fightzone', 'MMA', 'Boxing', 'Wrestling', 'Martial Arts') ||
      matchesRegex(item, /\b(ufc|mma|boxing|boxer|wwe|wrestling|fighter|knockout|creed|rocky|john wick|raid|ip man|martial arts|muay thai|kickbox|karate|baki|kengan|fight club)\b/i)
  );

  const rows: CatalogRow[] = [
    ...(top10Items.length > 0
      ? [{ id: 'top_10', isTop10: true, title: 'Top 10 Today', items: top10Items }]
      : []),
    { id: 'new_releases', title: 'New this week', items: newReleases },
    ...(popularAppleTv.length > 0
      ? [{ id: 'popular_apple_tv', title: 'Popular on Apple TV+', items: popularAppleTv }]
      : []),
    ...(newIn4K.length > 0
      ? [{ id: 'new_in_4k', title: 'New in 4K', items: newIn4K }]
      : []),
    ...(newEpisodes.length > 0
      ? [{ id: 'new_episodes', title: 'New episodes', items: newEpisodes }]
      : []),
    ...(indian.length > 0
      ? [{ id: 'indian', title: 'Indian', items: indian }]
      : []),
    ...(hindi.length > 0
      ? [{ id: 'hindi', title: 'Hindi', items: hindi }]
      : []),
    ...(southIndian.length > 0
      ? [{ id: 'south_indian', title: 'South Indian', items: southIndian }]
      : []),
    ...(football.length > 0
      ? [{ id: 'football', title: 'Football', items: football }]
      : []),
    ...(cricket.length > 0
      ? [{ id: 'cricket', title: 'Cricket', items: cricket }]
      : []),
    ...(fightzone.length > 0
      ? [{ id: 'fightzone', title: 'Fightzone', items: fightzone }]
      : []),
    ...(kids.length > 0
      ? [{ id: 'kids', title: 'Kids', items: kids }]
      : []),
    ...(indonesian.length > 0
      ? [{ id: 'indonesian', title: 'Indonesian', items: indonesian }]
      : []),
    ...(turkishDramas.length > 0
      ? [{ id: 'turkish_dramas', title: 'Turkish Dramas', items: turkishDramas }]
      : []),
    ...(cDramas.length > 0
      ? [{ id: 'c_drama', title: 'C-Drama', items: cDramas }]
      : []),
    ...(koreanDramas.length > 0
      ? [{ id: 'korean_dramas', title: 'Korean Dramas', items: koreanDramas }]
      : []),
    ...(documentaries.length > 0
      ? [{ id: 'documentaries', title: 'Documentaries', items: documentaries }]
      : []),
    ...(revengeStories.length > 0
      ? [{ id: 'revenge_stories', title: 'Revenge stories', items: revengeStories }]
      : []),
    ...(heistMovies.length > 0
      ? [{ id: 'heist_movies', title: 'Heist movies', items: heistMovies }]
      : []),
    ...(spyThrillers.length > 0
      ? [{ id: 'spy_thrillers', title: 'Spy thrillers', items: spyThrillers }]
      : []),
    ...(psychologicalThrillers.length > 0
      ? [{ id: 'psychological_thrillers', title: 'Psychological thrillers', items: psychologicalThrillers }]
      : []),
    ...(spaceAdventures.length > 0
      ? [{ id: 'space_adventures', title: 'Space adventures', items: spaceAdventures }]
      : []),
    ...(timeTravel.length > 0
      ? [{ id: 'time_travel', title: 'Time travel', items: timeTravel }]
      : []),
    ...(cyberpunk.length > 0
      ? [{ id: 'cyberpunk', title: 'Cyberpunk', items: cyberpunk }]
      : []),
    ...(hiddenGems.length > 0
      ? [{ id: 'hidden_gems', title: 'Hidden gems', items: hiddenGems }]
      : []),
    ...(criticallyAcclaimed.length > 0
      ? [{ id: 'critically_acclaimed', title: 'Critically acclaimed', items: criticallyAcclaimed }]
      : []),
    ...(romanticSeries.length > 0
      ? [{ id: 'romantic_series', title: 'Romantic series', items: romanticSeries }]
      : []),
    ...(darkRomance.length > 0
      ? [{ id: 'dark_romance', title: 'Dark romance', items: darkRomance }]
      : []),
    ...(survivalHorror.length > 0
      ? [{ id: 'survival_horror', title: 'Survival horror', items: survivalHorror }]
      : []),
    ...(darkComedy.length > 0
      ? [{ id: 'dark_comedy', title: 'Dark comedy', items: darkComedy }]
      : []),
    ...(familyNight.length > 0
      ? [{ id: 'family_night', title: 'Family night', items: familyNight }]
      : []),
    ...(adventureCollection.length > 0
      ? [{ id: 'adventure_collection', title: 'Adventure movies & series', items: adventureCollection }]
      : []),
    ...(mysteryCollection.length > 0
      ? [{ id: 'mystery_collection', title: 'Mystery movies & series', items: mysteryCollection }]
      : []),
    ...(detectiveStories.length > 0
      ? [{ id: 'detective_stories', title: 'Detective stories', items: detectiveStories }]
      : []),
    ...(warCollection.length > 0
      ? [{ id: 'war_collection', title: 'War movies & series', items: warCollection }]
      : []),
    ...(historicalDrama.length > 0
      ? [{ id: 'historical_drama', title: 'Historical drama', items: historicalDrama }]
      : []),
    ...(teenDrama.length > 0
      ? [{ id: 'teen_drama', title: 'Teen drama', items: teenDrama }]
      : []),
    ...(teenRomance.length > 0
      ? [{ id: 'teen_romance', title: 'Teen romance', items: teenRomance }]
      : []),
    ...(spanishSeries.length > 0
      ? [{ id: 'spanish_series', title: 'Spanish series', items: spanishSeries }]
      : []),
    ...(actionSeries.length > 0
      ? [{ id: 'action_series', title: 'Action Series', items: actionSeries }]
      : []),
    ...(sciFiSeries.length > 0
      ? [{ id: 'scifi_series', title: 'Sci-Fi Series', items: sciFiSeries }]
      : []),
    ...(romanticMovies.length > 0
      ? [{ id: 'romantic_movies', title: 'Romantic Movies', items: romanticMovies }]
      : []),
    ...(horrorMovies.length > 0
      ? [{ id: 'horror_movies', title: 'Horror Movies', items: horrorMovies }]
      : []),
    ...(comedyMovies.length > 0
      ? [{ id: 'comedy_movies', title: 'Comedy Movies', items: comedyMovies }]
      : []),
    ...(animeItems.length > 0
      ? [{ id: 'anime_movies', title: 'Anime', items: animeItems }]
      : [])
  ];

  return rows.filter((row) => row.items.length > 0);
}

export function buildMovieCategoryRows(
  viewItems: MediaItem[],
  moviesTop10Items: MediaItem[],
  shuffleSeed?: number,
  shuffleFn?: ShuffleFn
): CatalogRow[] {
  const movieItems = viewItems.filter(
    (item) => item.media_type === 'movie' && !item.isLive && !isComingSoonMedia(item)
  );
  const makeShuffle = (salt: string) =>
    shuffleSeed !== undefined && shuffleFn
      ? { seed: shuffleSeed, fn: shuffleFn, salt }
      : undefined;
  const pickMovie = (
    salt: string,
    primaryFilter: (item: MediaItem) => boolean,
    fallbackFilter?: (item: MediaItem) => boolean
  ) => selectRowItems(movieItems, primaryFilter, fallbackFilter, 28, makeShuffle(salt));

  const trendingBase = movieItems
    .slice()
    .sort((a, b) => getPopularityRank(b) - getPopularityRank(a))
    .slice(0, 32);
  const trending =
    shuffleSeed !== undefined && shuffleFn
      ? shuffleFn(trendingBase.slice(0, 16), shuffleSeed, 'movies-trending').concat(trendingBase.slice(16))
      : trendingBase;
  const inCinemas = movieItems
    .filter((item) => {
      const year = item.release_date ? parseInt(item.release_date.slice(0, 4), 10) : 0;
      return year >= 2024;
    })
    .sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''))
    .slice(0, 32);
  const topRated = movieItems
    .filter((item) => item.vote_average >= 7.0 && item.vote_count >= 10)
    .sort((a, b) => b.vote_average - a.vote_average)
    .slice(0, 32);
  const action = pickMovie('movies-action', (item) => hasAnyGenre(item, 'Action', 'Adventure'));
  const comedy = pickMovie('movies-comedy', (item) => hasAnyGenre(item, 'Comedy', 'Family'));
  const sciFi = pickMovie('movies-scifi', (item) => hasAnyGenre(item, 'Sci-Fi', 'Thriller'));
  const animation = pickMovie('movies-animation', (item) => hasAnyGenre(item, 'Animation', 'Anime & Animation', 'Anime'));
  const romance = pickMovie('movies-romance', (item) => hasAnyGenre(item, 'Romance'));
  const crime = pickMovie('movies-crime', (item) => hasAnyGenre(item, 'Crime'));
  const mystery = pickMovie('movies-mystery', (item) => hasAnyGenre(item, 'Mystery'));
  const documentary = pickMovie('movies-documentary', (item) => hasAnyGenre(item, 'Documentary'));
  const war = pickMovie('movies-war', (item) => hasAnyGenre(item, 'War', 'War & Politics'));
  const western = pickMovie('movies-western', (item) => hasAnyGenre(item, 'Western'));
  const horror = pickMovie('movies-horror', (item) => hasAnyGenre(item, 'Horror'));

  const rows: CatalogRow[] = [
    ...(moviesTop10Items.length > 0
      ? [{ id: 'top_10_movies', isTop10: true, title: 'Top 10 movies today', items: moviesTop10Items }]
      : []),
    { id: 'movies_trending', title: 'Trending this week', items: trending },
    { id: 'movies_cinemas', title: 'In cinemas', items: inCinemas },
    { id: 'movies_top_rated', title: 'Top rated', items: topRated },
    { id: 'movies_action', title: 'Action & Adventure', items: action },
    { id: 'movies_animation', title: 'Animation', items: animation },
    { id: 'movies_comedy', title: 'Comedy & Family', items: comedy },
    { id: 'movies_romance', title: 'Romance', items: romance },
    { id: 'movies_crime', title: 'Crime', items: crime },
    { id: 'movies_mystery', title: 'Mystery', items: mystery },
    { id: 'movies_horror', title: 'Horror', items: horror },
    { id: 'movies_scifi', title: 'Sci-Fi & Thriller', items: sciFi },
    { id: 'movies_war', title: 'War', items: war },
    { id: 'movies_western', title: 'Western', items: western },
    { id: 'movies_documentary', title: 'Documentary', items: documentary }
  ];

  return rows.filter((row) => row.items.length > 0);
}

export function buildSeriesCategoryRows(
  viewItems: MediaItem[],
  seriesTop10Items: MediaItem[],
  shuffleSeed?: number,
  shuffleFn?: ShuffleFn
): CatalogRow[] {
  const tvItems = viewItems.filter(
    (item) => item.media_type === 'tv' && !item.isLive && !isComingSoonMedia(item)
  );
  const makeShuffle = (salt: string) =>
    shuffleSeed !== undefined && shuffleFn
      ? { seed: shuffleSeed, fn: shuffleFn, salt }
      : undefined;
  const pickSeries = (
    salt: string,
    primaryFilter: (item: MediaItem) => boolean,
    fallbackFilter?: (item: MediaItem) => boolean
  ) => selectRowItems(tvItems, primaryFilter, fallbackFilter, 28, makeShuffle(salt));

  const trendingBase = tvItems
    .slice()
    .sort((a, b) => getPopularityRank(b) - getPopularityRank(a))
    .slice(0, 32);
  const trending =
    shuffleSeed !== undefined && shuffleFn
      ? shuffleFn(trendingBase.slice(0, 16), shuffleSeed, 'series-trending').concat(trendingBase.slice(16))
      : trendingBase;
  const airingToday = tvItems
    .filter((item) => item.catalogStatus === 'new-episode' || (item.first_air_date || '') >= '2024')
    .slice(0, 32);
  const topRated = tvItems
    .filter((item) => item.vote_average >= 7.2)
    .sort((a, b) => b.vote_average - a.vote_average)
    .slice(0, 32);
  const drama = pickSeries('series-drama', (item) => hasAnyGenre(item, 'Drama', 'Mystery'));
  const comedy = pickSeries('series-comedy', (item) => hasAnyGenre(item, 'Comedy'));
  const sciFi = pickSeries('series-scifi', (item) => hasAnyGenre(item, 'Sci-Fi', 'Sci-Fi & Fantasy', 'Fantasy'));
  const action = pickSeries('series-action', (item) => hasAnyGenre(item, 'Action', 'Action & Adventure', 'Adventure'));
  const reality = pickSeries('series-reality', (item) => hasAnyGenre(item, 'Reality', 'Reality TV'));
  const animation = pickSeries('series-animation', (item) => hasAnyGenre(item, 'Animation', 'Anime & Animation', 'Anime'));
  const family = pickSeries('series-family', (item) => hasAnyGenre(item, 'Family', 'Kids & Family'));
  const documentary = pickSeries('series-documentary', (item) => hasAnyGenre(item, 'Documentary'));
  const kids = pickSeries(
    'series-kids',
    (item) => hasAnyGenre(item, 'Kids', 'Kids & Family'),
    (item) => hasAnyGenre(item, 'Family', 'Animation') && ['TV-G', 'TV-Y', 'TV-Y7', 'G', 'PG', '10+'].includes(item.age_rating)
  );
  const warAndPolitics = pickSeries(
    'series-war-politics',
    (item) => hasAnyGenre(item, 'War & Politics', 'War') || matchesRegex(item, /\b(politic|president|parliament|senat|war\b|kingdom|diplomat|empire)\b/i),
    (item) => hasAnyGenre(item, 'History', 'Drama')
  );

  const rows: CatalogRow[] = [
    ...(seriesTop10Items.length > 0
      ? [{ id: 'top_10_series', isTop10: true, title: 'Top 10 series today', items: seriesTop10Items }]
      : []),
    { id: 'series_trending', title: 'Trending this week', items: trending },
    ...(airingToday.length > 0
      ? [{ id: 'series_airing', title: 'Airing today', items: airingToday }]
      : []),
    { id: 'series_top_rated', title: 'Top rated', items: topRated },
    { id: 'series_popular', title: 'Popular', items: tvItems.slice(0, 32) },
    { id: 'series_drama', title: 'Drama & Mystery', items: drama },
    { id: 'series_comedy', title: 'Comedy & Animation', items: comedy },
    { id: 'series_scifi', title: 'Sci-Fi & Fantasy', items: sciFi },
    { id: 'series_action', title: 'Action & Adventure', items: action },
    { id: 'series_animation', title: 'Animation', items: animation },
    { id: 'series_family', title: 'Family', items: family },
    { id: 'series_kids', title: 'Kids', items: kids },
    { id: 'series_reality', title: 'Reality', items: reality },
    { id: 'series_documentary', title: 'Documentary', items: documentary },
    { id: 'series_war_politics', title: 'War & Politics', items: warAndPolitics }
  ];

  return rows.filter((row) => row.items.length > 0);
}
