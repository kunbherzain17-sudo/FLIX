import { MediaItem } from '../types/media';

export interface StudioMetadata {
  id: string;
  name: string;
  badge: string;
  accentColor: string;
  matchKeywords: ReadonlyArray<string>;
  matchGenres?: ReadonlyArray<string>;
  matchCategories?: ReadonlyArray<string>;
  mediaTypeFilter?: 'movie' | 'tv';
  preferredThumbnailGenres?: ReadonlyArray<string>;
  preferredThumbnailCategories?: ReadonlyArray<string>;
}

export interface BrowseStudioShelfItem {
  studio: StudioMetadata;
  count: number;
  thumbnailItem: MediaItem | null;
  fallbackItem: MediaItem | null;
}

export const SWEETFOX_STUDIOS: ReadonlyArray<StudioMetadata> = [
  {
    id: 'marvel',
    name: 'Marvel Studios',
    badge: 'MARVEL',
    accentColor: '#e23636',
    matchKeywords: ['avengers', 'spider-man', 'deadpool', 'iron man', 'thor', 'captain america', 'guardians of the galaxy', 'doctor strange', 'black panther', 'loki', 'x-men', 'fantastic four', 'thunderbolts', 'venom', 'ant-man', 'wandavision', 'daredevil'],
    matchGenres: ['Action', 'Sci-Fi', 'Adventure'],
    preferredThumbnailGenres: ['Action', 'Adventure', 'Sci-Fi']
  },
  {
    id: 'a24',
    name: 'A24',
    badge: 'A24',
    accentColor: '#d78a9e',
    matchKeywords: ['everything everywhere', 'past lives', 'midsommar', 'hereditary', 'moonlight', 'lady bird', 'uncut gems', 'the whale', 'civil war', 'ex machina', 'the lighthouse', 'zone of interest', 'marty supreme', 'talk to me', 'pearl', 'beef'],
    matchGenres: ['Drama', 'Horror', 'Thriller'],
    preferredThumbnailGenres: ['Drama', 'Horror', 'Thriller']
  },
  {
    id: 'pixar',
    name: 'Pixar',
    badge: 'PIXAR',
    accentColor: '#38bdf8',
    matchKeywords: ['toy story', 'inside out', 'coco', 'wall-e', 'soul', 'incredibles', 'finding nemo', 'finding dory', 'ratatouille', 'monsters, inc', 'monsters university', 'elemental', 'luca', 'turning red', 'onward', 'cars', 'brave'],
    matchGenres: ['Animation', 'Family'],
    preferredThumbnailGenres: ['Animation', 'Family']
  },
  {
    id: 'ghibli',
    name: 'Studio Ghibli',
    badge: 'GHIBLI',
    accentColor: '#34d399',
    matchKeywords: ['spirited away', 'princess mononoke', 'my neighbor totoro', 'howl\'s moving castle', 'porco rosso', 'kiki\'s delivery service', 'nausicaa', 'ponyo', 'the boy and the heron', 'grave of the fireflies', 'the wind rises', 'castle in the sky', 'arrietty', 'whisper of the heart'],
    matchCategories: ['anime'],
    matchGenres: ['Anime', 'Animation', 'Fantasy'],
    preferredThumbnailGenres: ['Anime', 'Animation'],
    preferredThumbnailCategories: ['anime']
  },
  {
    id: 'warner',
    name: 'Warner Bros.',
    badge: 'WB',
    accentColor: '#60a5fa',
    matchKeywords: ['dune', 'inception', 'interstellar', 'oppenheimer', 'harry potter', 'the matrix', 'barbie', 'godzilla', 'lord of the rings', 'the hobbit', 'furiosa', 'beetlejuice', 'wonka', 'tenet', 'sinners', 'mickey 17'],
    matchGenres: ['Sci-Fi', 'Adventure'],
    preferredThumbnailGenres: ['Sci-Fi', 'Adventure', 'Fantasy']
  },
  {
    id: 'dharma',
    name: 'Dharma Productions',
    badge: 'DHARMA',
    accentColor: '#f59e0b',
    matchKeywords: ['rrr', 'yeh jawaani hai deewani', 'kabhi khushi kabhie gham', 'kuch kuch hota hai', 'kal ho naa ho', 'shershaah', 'brahmastra', 'rocky aur rani', 'raazi', 'student of the year', 'kesari', 'dhadak', 'badrinath ki dulhania', 'good newwz'],
    matchCategories: ['bollywood'],
    matchGenres: ['Bollywood', 'Romance', 'Drama'],
    preferredThumbnailCategories: ['bollywood'],
    preferredThumbnailGenres: ['Bollywood', 'Hindi']
  },
  {
    id: 'hbo',
    name: 'HBO',
    badge: 'HBO',
    accentColor: '#a78bfa',
    matchKeywords: ['game of thrones', 'house of the dragon', 'the last of us', 'succession', 'chernobyl', 'the sopranos', 'the wire', 'true detective', 'euphoria', 'the white lotus', 'the penguin', 'the pitt', 'silicon valley', 'barry', 'band of brothers'],
    mediaTypeFilter: 'tv',
    matchGenres: ['Drama', 'Crime', 'Thriller'],
    preferredThumbnailGenres: ['Drama', 'Crime', 'Fantasy']
  },
  {
    id: 'yrf',
    name: 'Yash Raj Films',
    badge: 'YRF',
    accentColor: '#ef4444',
    matchKeywords: ['pathaan', 'war 2', 'ek tha tiger', 'tiger zinda hai', 'tiger 3', 'veer-zaara', 'dilwale dulhania', 'sultan', 'dhoom', 'chak de', 'mardaani', 'jawan', 'dangal', 'baahubali'],
    matchCategories: ['bollywood'],
    matchGenres: ['Bollywood', 'Hindi', 'Action'],
    preferredThumbnailCategories: ['bollywood'],
    preferredThumbnailGenres: ['Bollywood', 'Hindi']
  },
  {
    id: 'sony',
    name: 'Sony Pictures',
    badge: 'SONY',
    accentColor: '#f43f5e',
    matchKeywords: ['breaking bad', 'better call saul', 'spider-verse', 'into the spider-verse', 'across the spider-verse', 'uncharted', 'jumanji', 'bad boys', 'men in black', 'ghostbusters', 'social network', 'baby driver', 'cobra kai', 'the boys'],
    matchGenres: ['Action', 'Crime', 'Comedy'],
    preferredThumbnailGenres: ['Action', 'Crime', 'Drama']
  },
  {
    id: 'dc',
    name: 'DC Studios',
    badge: 'DC',
    accentColor: '#3b82f6',
    matchKeywords: ['batman', 'dark knight', 'joker', 'superman', 'man of steel', 'aquaman', 'wonder woman', 'the flash', 'suicide squad', 'peacemaker', 'the penguin', 'justice league', 'watchmen', 'shazam', 'blue beetle'],
    matchGenres: ['Crime', 'Action', 'Thriller'],
    preferredThumbnailGenres: ['Action', 'Crime', 'Sci-Fi']
  }
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeywordWordBoundary(title: string, keyword: string): boolean {
  const regex = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(keyword)}(?:$|[^a-z0-9])`, 'i');
  return regex.test(title);
}

function matchesPreferredThumbnailProfile(item: MediaItem, studio: StudioMetadata): boolean {
  const hasCategoryPref = Boolean(studio.preferredThumbnailCategories?.length);
  const hasGenrePref = Boolean(studio.preferredThumbnailGenres?.length);
  if (!hasCategoryPref && !hasGenrePref) return true;

  const categoryMatch = Boolean(
    studio.preferredThumbnailCategories?.some((cat) => item.category === cat)
  );
  const genreMatch = Boolean(
    studio.preferredThumbnailGenres?.some((genre) => item.genres.includes(genre))
  );
  return categoryMatch || genreMatch;
}

function getItemScore(item: MediaItem): number {
  return item.popularity || item.vote_average * Math.log10(item.vote_count + 10);
}

export function getStudioMetadataById(studioId?: string | null): StudioMetadata | null {
  if (!studioId) return null;
  return SWEETFOX_STUDIOS.find((studio) => studio.id === studioId) || null;
}

export function matchesStudio(item: MediaItem, studio: StudioMetadata): boolean {
  if (item.isLive || item.catalogStatus === 'coming-soon') return false;
  if (studio.mediaTypeFilter && item.media_type !== studio.mediaTypeFilter) return false;

  if (studio.matchKeywords.some((kw) => matchesKeywordWordBoundary(item.title, kw))) {
    return true;
  }
  if (studio.matchCategories?.some((cat) => item.category === cat)) {
    return true;
  }
  if (studio.matchGenres?.some((genre) => item.genres.includes(genre))) {
    return true;
  }
  return false;
}

export function getStudioItems(items: readonly MediaItem[], studio: StudioMetadata): MediaItem[] {
  const rankItem = (item: MediaItem): number => {
    const keywordMatch = studio.matchKeywords.some((kw) =>
      matchesKeywordWordBoundary(item.title, kw)
    );
    const profileMatch = matchesPreferredThumbnailProfile(item, studio);
    if (keywordMatch && profileMatch) return 4;
    if (keywordMatch) return 3;
    if (studio.matchCategories?.some((cat) => item.category === cat)) return 2;
    if (profileMatch) return 1;
    return 0;
  };

  return items
    .filter((item) => matchesStudio(item, studio))
    .sort((a, b) => {
      const rankDiff = rankItem(b) - rankItem(a);
      if (rankDiff !== 0) return rankDiff;
      return getItemScore(b) - getItemScore(a);
    });
}

export function buildBrowseStudioShelf(items: readonly MediaItem[]): BrowseStudioShelfItem[] {
  const candidatesByStudio = SWEETFOX_STUDIOS.map((studio) => {
    const matching = getStudioItems(items, studio);
    const withArtwork = matching.filter((item) => Boolean(item.backdrop_path || item.poster_path));
    return { studio, matching, withArtwork };
  }).filter((entry) => entry.matching.length > 0 && entry.withArtwork.length > 0);

  const usedThumbnailKeys = new Set<string>();
  const pickedByStudioId = new Map<
    string,
    { thumbnailItem: MediaItem | null; fallbackItem: MediaItem | null }
  >();

  // Assign scarcest direct matches first so every studio card receives distinct flagship artwork
  const byScarcity = [...candidatesByStudio].sort(
    (a, b) => a.withArtwork.length - b.withArtwork.length
  );

  for (const entry of byScarcity) {
    const preferredPool = entry.withArtwork.filter((item) =>
      matchesPreferredThumbnailProfile(item, entry.studio)
    );
    const searchOrder = [...preferredPool, ...entry.withArtwork];

    const uniquePick =
      searchOrder.find((item) => {
        const key = `${item.media_type}:${item.id}`;
        return Boolean(item.backdrop_path) && !usedThumbnailKeys.has(key);
      }) ||
      searchOrder.find((item) => !usedThumbnailKeys.has(`${item.media_type}:${item.id}`)) ||
      entry.withArtwork[0] ||
      null;

    if (uniquePick) {
      usedThumbnailKeys.add(`${uniquePick.media_type}:${uniquePick.id}`);
    }

    const fallbackItem =
      searchOrder.find((item) => !uniquePick || item.id !== uniquePick.id) || null;

    pickedByStudioId.set(entry.studio.id, { thumbnailItem: uniquePick, fallbackItem });
  }

  return candidatesByStudio.map(({ studio, matching }) => {
    const picked = pickedByStudioId.get(studio.id) || { thumbnailItem: null, fallbackItem: null };
    return {
      studio,
      count: matching.length,
      thumbnailItem: picked.thumbnailItem,
      fallbackItem: picked.fallbackItem
    };
  });
}
