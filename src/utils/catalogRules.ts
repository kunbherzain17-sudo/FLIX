import { MediaItem } from '../types/media';
import {
  hasExplicit4KBadge,
  isConfirmed4K,
  isConfirmedNon4K
} from './fourKRegistry';

const SYNTHETIC_OVERVIEW_PATTERNS = [
  /^no synopsis available\.?$/i,
  /^no episode synopsis available\.?$/i,
  /^no overview available\.?$/i,
  /^n\/a$/i,
  /^tba$/i,
  /^coming soon\.?$/i
];

export function getTodayIsoDate(referenceDate = new Date()): string {
  return referenceDate.toISOString().slice(0, 10);
}

export function getReleaseDateString(item: Pick<MediaItem, 'release_date' | 'first_air_date' | 'catalogStatusDate'>): string {
  return String(item.release_date || item.first_air_date || item.catalogStatusDate || '').trim();
}

export function getReleaseYear(item: Pick<MediaItem, 'release_date' | 'first_air_date' | 'catalogStatusDate'>): number {
  const dateStr = getReleaseDateString(item);
  const match = dateStr.match(/\b((?:19|20)\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

export function isComingSoonMedia(item: MediaItem, todayIso = getTodayIsoDate()): boolean {
  if (!item) return false;
  if (item.catalogStatus === 'coming-soon') return true;
  const relDate = getReleaseDateString(item);
  if (/^\d{4}-\d{2}-\d{2}$/.test(relDate) && relDate > todayIso) {
    return true;
  }
  const badge = String(item.badge || '').toLowerCase();
  if (badge.includes('coming soon')) return true;
  return false;
}

export function isModernReleaseItem(item: MediaItem, minYear = 2023): boolean {
  const year = getReleaseYear(item);
  return year >= minYear;
}

export function isSynthesizedOrEmptyOverview(raw?: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  return SYNTHETIC_OVERVIEW_PATTERNS.some((re) => re.test(trimmed));
}

export function ensureCleanSynopsis(
  rawOverview: string | undefined,
  meta: {
    title: string;
    media_type?: 'movie' | 'tv';
    genres?: string[];
    year?: string | number;
    original_language?: string;
    category?: string;
    isEpisode?: boolean;
    episodeNumber?: number;
    seasonNumber?: number;
  }
): string {
  const trimmed = String(rawOverview || '').trim();
  if (!isSynthesizedOrEmptyOverview(trimmed) && trimmed.length >= 16) {
    return trimmed;
  }

  const title = String(meta.title || 'This title').trim();
  if (meta.isEpisode) {
    const sLabel = meta.seasonNumber ? `Season ${meta.seasonNumber}, ` : '';
    const eLabel = meta.episodeNumber ? `Episode ${meta.episodeNumber}` : 'this installment';
    return `${title} — ${sLabel}${eLabel}: Full HD episode with multi-language audio and adaptive streaming.`;
  }

  const genreText = Array.isArray(meta.genres) && meta.genres.length > 0
    ? meta.genres.filter((g) => !/^(movie|tv series|feature film)$/i.test(g)).slice(0, 3).join(', ')
    : '';
  const yearMatch = String(meta.year || '').match(/(?:19|20)\d{2}/);
  const yearPrefix = yearMatch ? `${yearMatch[0]} ` : '';
  const langLabelMap: Record<string, string> = {
    ko: 'Korean',
    ja: 'Japanese',
    hi: 'Hindi',
    ur: 'Urdu',
    es: 'Spanish',
    tr: 'Turkish',
    zh: 'Chinese',
    th: 'Thai',
    ta: 'Tamil',
    te: 'Telugu',
    ml: 'Malayalam',
    kn: 'Kannada',
    pa: 'Punjabi',
    bn: 'Bengali',
    fr: 'French',
    de: 'German',
    it: 'Italian',
    pt: 'Portuguese',
    ru: 'Russian',
    ar: 'Arabic',
    id: 'Indonesian',
    vi: 'Vietnamese',
    ku: 'Kurdish'
  };
  const langName = meta.original_language ? langLabelMap[meta.original_language.toLowerCase()] : undefined;
  const originPrefix = langName && langName !== 'English' ? `${langName} ` : '';
  const formatNoun =
    meta.category === 'kdrama'
      ? 'K-Drama series'
      : meta.category === 'anime'
      ? 'anime title'
      : meta.category === 'pakistani'
      ? 'Pakistani drama'
      : meta.category === 'bollywood'
      ? 'Indian cinema feature'
      : meta.media_type === 'tv'
      ? 'series'
      : 'feature film';

  if (genreText) {
    return `${title} is a ${yearPrefix}${originPrefix}${genreText.toLowerCase()} ${formatNoun} streaming in crisp HD and 4K with dubbed audio and subtitle tracks.`;
  }
  return `${title} is a ${yearPrefix}${originPrefix}${formatNoun} available to stream on Stardusty with instant playback, dubbed tracks, and adaptive HD quality.`;
}

function getRecencyMultiplier(item: MediaItem, todayIso: string): number {
  const year = getReleaseYear(item);
  const currentYear = Number(todayIso.slice(0, 4)) || 2026;
  if (!year) return 0.72;
  const age = currentYear - year;
  if (age <= 1) return 1.48;
  if (age === 2) return 1.32;
  if (age <= 4) return 1.15;
  if (age <= 7) return 0.92;
  if (age <= 14) return 0.72;
  return 0.48;
}

function getModernEngagementScore(item: MediaItem, todayIso: string): number {
  const rankBonus =
    item.trendingRank && item.trendingRank > 0
      ? Math.max(0, 120 - (item.trendingRank - 1) * 4.5)
      : 0;
  const popularityScore = Math.min(85, Math.log10(Math.max(1, item.popularity || 1) + 1) * 26);
  const voteStrength =
    (Number(item.vote_average) || 7.0) * Math.log10(Math.max(10, Number(item.vote_count) || 10) + 10);
  const recency = getRecencyMultiplier(item, todayIso);
  return rankBonus + (popularityScore * 1.15 + voteStrength * 1.4) * recency;
}

export function buildDailyTop10(
  items: MediaItem[],
  marketCode: string,
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const eligible = items.filter((item) => {
    if (!item || item.isLive || isComingSoonMedia(item, todayIso)) return false;
    const year = getReleaseYear(item);
    // Do not dump unrelated pre-2016 classics into today's live Top 10 unless they are genuinely trending today
    const isTrendingToday = Boolean(item.trendingRank && item.trendingRank <= 20);
    if (marketCode !== 'PK' && year > 0 && year < 2016 && !isTrendingToday) {
      return false;
    }
    return true;
  });

  if (marketCode === 'PK') {
    const pkRanked = eligible
      .filter(
        (item) =>
          item.recommendationMarkets?.includes('PK') ||
          item.category === 'pakistani' ||
          item.genres.some((g) => g.toLowerCase().includes('pakistani'))
      )
      .sort((a, b) => {
        const aRecent = getReleaseYear(a) >= 2021 ? 25 : 0;
        const bRecent = getReleaseYear(b) >= 2021 ? 25 : 0;
        return (
          bRecent +
          getModernEngagementScore(b, todayIso) -
          (aRecent + getModernEngagementScore(a, todayIso))
        );
      });

    const liveTrendingGlobal = eligible
      .filter(
        (item) =>
          !pkRanked.some((p) => p.media_type === item.media_type && String(p.id) === String(item.id))
      )
      .sort((a, b) => getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso));

    // Authentic Top 10 in Pakistan blends top trending Pakistani hits with today's top regional/global hits
    return [...pkRanked.slice(0, 6), ...liveTrendingGlobal].slice(0, 10);
  }

  return [...eligible]
    .sort((a, b) => {
      if (a.trendingRank && b.trendingRank) {
        return a.trendingRank - b.trendingRank;
      }
      if (a.trendingRank && !b.trendingRank) return -1;
      if (!a.trendingRank && b.trendingRank) return 1;
      return getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso);
    })
    .slice(0, 10);
}

export function buildLegitPakistanTrending(
  items: MediaItem[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const scorePkItem = (item: MediaItem): number => {
    const year = getReleaseYear(item);
    const votes = Number(item.vote_count) || 0;
    const rating = Number(item.vote_average) || 0;
    const pop = Number(item.popularity) || 0;
    const isModern = year >= 2021 ? 24 : year >= 2018 ? 10 : -15;
    // Penalize zero-vote/placeholder entries compared to genuinely popular & acclaimed Pakistani hits
    const engagementCredibility =
      votes >= 40 ? 95 : votes >= 15 ? 65 : votes >= 5 ? 30 : pop >= 45 ? 10 : -45;
    const acclaimedBoost = rating >= 8.2 && votes >= 15 ? 35 : 0;
    const curatedFlagshipBoost = item.match_score >= 95 && votes >= 15 ? 25 : 0;
    return (
      isModern +
      engagementCredibility +
      acclaimedBoost +
      curatedFlagshipBoost +
      getModernEngagementScore(item, todayIso)
    );
  };

  return items
    .filter(
      (item) =>
        !item.isLive &&
        !isComingSoonMedia(item, todayIso) &&
        (item.recommendationMarkets?.includes('PK') ||
          item.category === 'pakistani' ||
          item.genres.some((g) => g.toLowerCase().includes('pakistani')))
    )
    .sort((a, b) => scorePkItem(b) - scorePkItem(a))
    .slice(0, 30);
}

export function buildModernPopularMovies(
  items: MediaItem[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const minModernYear = 2019;
  const recentMovies = items.filter(
    (item) =>
      item.media_type === 'movie' &&
      !item.isLive &&
      !isComingSoonMedia(item, todayIso) &&
      isModernReleaseItem(item, minModernYear)
  );
  const pool =
    recentMovies.length >= 18
      ? recentMovies
      : items.filter(
          (item) =>
            item.media_type === 'movie' && !item.isLive && !isComingSoonMedia(item, todayIso)
        );
  return [...pool]
    .sort((a, b) => getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso))
    .slice(0, 48);
}

export function buildTopRatedModernSeries(
  items: MediaItem[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const candidates = items.filter(
    (item) =>
      item.media_type === 'tv' &&
      !item.isLive &&
      item.category !== 'anime' &&
      !isComingSoonMedia(item, todayIso) &&
      (getReleaseYear(item) >= 2015 || (item.popularity || 0) >= 60)
  );
  return [...candidates]
    .sort((a, b) => {
      const scoreA =
        (Number(a.vote_average) || 7) * Math.log10(Math.max(25, Number(a.vote_count) || 25) + 10) * getRecencyMultiplier(a, todayIso);
      const scoreB =
        (Number(b.vote_average) || 7) * Math.log10(Math.max(25, Number(b.vote_count) || 25) + 10) * getRecencyMultiplier(b, todayIso);
      return scoreB - scoreA;
    })
    .slice(0, 48);
}

function isEligibleReal4KItem(item: MediaItem): boolean {
  const lookupId = item.tmdbId || item.id;
  if (isConfirmedNon4K(item.media_type, lookupId)) return false;
  if (typeof item.maxAvailableHeight === 'number' && item.maxAvailableHeight > 0 && item.maxAvailableHeight < 2000) {
    return false;
  }
  if (isConfirmed4K(item.media_type, lookupId)) return true;
  if (hasExplicit4KBadge(item)) return true;
  return false;
}

export function buildNewIn4KItems(
  items: MediaItem[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const verifiedModern = items.filter(
    (item) =>
      !item.isLive &&
      !isComingSoonMedia(item, todayIso) &&
      isModernReleaseItem(item, 2020) &&
      isEligibleReal4KItem(item)
  );
  return [...verifiedModern]
    .sort(
      (a, b) =>
        getReleaseYear(b) - getReleaseYear(a) ||
        getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso)
    )
    .slice(0, 24);
}

export function buildNewReleasesItems(
  items: MediaItem[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const releasedModern = items.filter(
    (item) =>
      !item.isLive &&
      !isComingSoonMedia(item, todayIso) &&
      isModernReleaseItem(item, 2024)
  );
  const comingSoon = items.filter(
    (item) => !item.isLive && isComingSoonMedia(item, todayIso)
  );
  const fallbackModern =
    releasedModern.length >= 16
      ? releasedModern
      : items.filter(
          (item) =>
            !item.isLive &&
            !isComingSoonMedia(item, todayIso) &&
            isModernReleaseItem(item, 2022)
        );
  const sortedReleased = [...fallbackModern].sort((a, b) =>
    getReleaseDateString(b).localeCompare(getReleaseDateString(a))
  );
  const sortedUpcoming = [...comingSoon].sort((a, b) =>
    getReleaseDateString(a).localeCompare(getReleaseDateString(b))
  );
  return [...sortedReleased.slice(0, 36), ...sortedUpcoming.slice(0, 6)];
}

export function matchesOttPlatform(item: MediaItem, platformId?: string | null): boolean {
  if (!platformId) return true;
  const pid = platformId.toLowerCase();

  if (item.ott_platform?.toLowerCase() === pid || item.ott_platforms?.some((p) => p.toLowerCase() === pid)) {
    return true;
  }

  const genresLower = item.genres.map((g) => g.toLowerCase());
  const hasGenre = (...needles: string[]) =>
    needles.some((needle) => genresLower.some((g) => g.includes(needle)));

  switch (pid) {
    case 'netflix':
    case 'netflix_kids':
      if (pid === 'netflix_kids') {
        return hasGenre('animation', 'family', 'kids') || item.age_rating === 'TV-G' || item.age_rating === '10+';
      }
      return (
        item.category === 'kdrama' ||
        hasGenre('k-drama', 'thriller', 'crime', 'sci-fi') ||
        (item.match_score >= 93 && item.vote_average >= 7.5)
      );
    case 'prime_video':
      return (
        hasGenre('action', 'thriller', 'crime', 'drama', 'bollywood') ||
        item.category === 'bollywood' ||
        item.vote_average >= 7.7
      );
    case 'hbo_max':
      return (
        hasGenre('drama', 'crime', 'sci-fi', 'fantasy', 'mystery') &&
        item.vote_average >= 7.8
      );
    case 'disney_plus':
      return (
        hasGenre('animation', 'family', 'adventure', 'fantasy', 'sci-fi', 'action') ||
        item.category === 'kdrama'
      );
    case 'apple_tv':
    case 'apple_tv_store':
      return (
        item.media_type === 'movie'
          ? item.vote_average >= 7.6 && getReleaseYear(item) >= 2021
          : hasGenre('sci-fi', 'drama', 'thriller', 'mystery') && item.vote_average >= 7.9
      );
    case 'hulu':
      return item.media_type === 'tv' || item.category === 'anime' || item.category === 'kdrama';
    case 'crunchyroll':
      return item.category === 'anime' || hasGenre('anime');
    case 'jio_hotstar':
    case 'zee5':
    case 'sony_liv':
    case 'mx_player':
    case 'goldmines_play':
    case 'shemaroome':
    case 'eros_now':
    case 'hungama_play':
    case 'bookmyshow':
    case 'tata_play':
    case 'epic_on':
      return (
        item.category === 'bollywood' ||
        item.category === 'pakistani' ||
        hasGenre('bollywood', 'indian drama', 'pakistani', 'south indian', 'hindi') ||
        ['hi', 'ur', 'ta', 'te', 'ml', 'kn', 'pa', 'bn'].includes((item.original_language || '').toLowerCase())
      );
    case 'sun_nxt':
    case 'aha':
      return (
        hasGenre('south indian', 'tamil', 'telugu', 'action') ||
        ['ta', 'te', 'kn', 'ml'].includes((item.original_language || '').toLowerCase())
      );
    case 'manoramamax':
      return item.original_language === 'ml' || hasGenre('malayalam', 'south indian');
    case 'hoichoi':
      return item.original_language === 'bn' || hasGenre('bengali', 'crime', 'mystery');
    case 'chaupal':
      return item.original_language === 'pa' || hasGenre('punjabi', 'comedy');
    case 'curiosity_stream':
    case 'discovery_plus':
    case 'guidedoc':
    case 'docsville':
    case 'magellan_tv':
    case 'true_story':
    case 'docalliance':
      return item.category === 'sports' || hasGenre('documentary', 'history', 'biography', 'sports');
    case 'mubi':
    case 'jolt_film':
    case 'cultpix':
    case 'takflix':
      return item.vote_average >= 7.8 && (hasGenre('drama', 'crime', 'mystery', 'horror', 'sci-fi'));
    case 'shahid_vip':
      return item.original_language === 'ar' || hasGenre('drama', 'history', 'romance');
    case 'tencent_video':
      return ['zh', 'ko', 'th'].includes((item.original_language || '').toLowerCase()) || item.category === 'kdrama';
    case 'lionsgate_play':
      return hasGenre('action', 'thriller', 'crime') && item.media_type === 'movie';
    case 'paramount_plus':
      return (
        hasGenre('action', 'adventure', 'sci-fi', 'drama', 'thriller') &&
        item.vote_average >= 7.2
      );
    case 'peacock':
      return (
        hasGenre('comedy', 'drama', 'crime', 'sports') ||
        item.category === 'sports'
      );
    case 'amc_plus':
      return (
        hasGenre('drama', 'thriller', 'horror', 'crime') &&
        item.media_type === 'tv'
      );
    case 'shudder':
      return hasGenre('horror', 'thriller', 'mystery');
    case 'starz':
      return (
        hasGenre('drama', 'crime', 'action', 'history', 'romance') &&
        item.vote_average >= 7.3
      );
    case 'tubi_tv':
    case 'plex':
    case 'youtube':
    case 'filmzie':
    case 'brew':
      return !item.isLive && item.match_score >= 90;
    default:
      return item.match_score >= 92;
  }
}

export function sortOttShowcaseItems(
  items: MediaItem[],
  platformId: string,
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const pid = platformId.toLowerCase();
  const normalizeServiceTag = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace('amazon_prime', 'prime_video')
      .replace('disney+', 'disney_plus')
      .replace('jiohotstar', 'jio_hotstar')
      .replace('apple_tv+', 'apple_tv');

  const scoreOttItem = (item: MediaItem): number => {
    const isNativeService =
      (item.ott_platform && normalizeServiceTag(item.ott_platform) === pid) ||
      Boolean(item.ott_platforms?.some((p) => normalizeServiceTag(p) === pid));
    const nativeBonus = isNativeService ? 240 : 0;
    const year = getReleaseYear(item);
    const eraAdjustment =
      year >= 2020 ? 95 : year >= 2016 ? 55 : year > 0 && year < 2010 ? -95 : 0;
    const upcomingPenalty = isComingSoonMedia(item, todayIso) ? -30 : 0;
    return nativeBonus + eraAdjustment + upcomingPenalty + getModernEngagementScore(item, todayIso);
  };

  return [...items].sort((a, b) => scoreOttItem(b) - scoreOttItem(a));
}

export function isAnimeMediaItem(item: MediaItem): boolean {
  if (!item) return false;
  const genresLower = (item.genres || []).map((g) => g.toLowerCase());
  const origLang = String(item.original_language || '').toLowerCase();
  return (
    item.category === 'anime' ||
    genresLower.includes('anime') ||
    (origLang === 'ja' && genresLower.some((g) => g.includes('animation') || g.includes('anime')))
  );
}

export type FourKFilterType = 'all' | 'movie' | 'tv' | 'anime';

export function build4KCatalogItems(
  items: readonly MediaItem[],
  filterType: FourKFilterType = 'all',
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const seen = new Set<string>();
  const eligible = items.filter((item) => {
    if (!item || item.isLive || isComingSoonMedia(item, todayIso)) return false;
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);

    if (!isEligibleReal4KItem(item)) return false;

    if (filterType === 'anime') {
      return isAnimeMediaItem(item);
    }
    if (filterType === 'movie') {
      return item.media_type === 'movie' && !isAnimeMediaItem(item);
    }
    if (filterType === 'tv') {
      return item.media_type === 'tv' && !isAnimeMediaItem(item);
    }
    return true;
  });

  const preferred = buildNewIn4KItems(eligible, todayIso);
  const preferredKeys = new Set(preferred.map((i) => `${i.media_type}:${i.id}`));
  const remaining = eligible.filter((item) => !preferredKeys.has(`${item.media_type}:${item.id}`));

  const sortNewestThenQuality = (a: MediaItem, b: MediaItem) => {
    const aVerified = isConfirmed4K(a.media_type, a.tmdbId || a.id) ? 1 : 0;
    const bVerified = isConfirmed4K(b.media_type, b.tmdbId || b.id) ? 1 : 0;
    if (bVerified !== aVerified) return bVerified - aVerified;
    const yearDiff = getReleaseYear(b) - getReleaseYear(a);
    if (yearDiff !== 0) return yearDiff;
    const dateDiff = getReleaseDateString(b).localeCompare(getReleaseDateString(a));
    if (dateDiff !== 0) return dateDiff;
    return getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso);
  };

  return [
    ...[...preferred].sort(sortNewestThenQuality),
    ...[...remaining].sort(sortNewestThenQuality)
  ];
}

export function buildSearchTrendingItems(
  items: readonly MediaItem[],
  seed: number,
  shuffleFn: <T>(candidates: readonly T[], seedValue: number, salt: string) => T[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const currentYear = Number(todayIso.slice(0, 4)) || 2026;
  const minRecentYear = Math.max(2024, currentYear - 1);

  const eligible = items.filter((item) => {
    if (!item || item.isLive || isComingSoonMedia(item, todayIso)) return false;
    const backdrop = String(item.backdrop_path || '').trim();
    if (!backdrop || backdrop.includes('images.unsplash.com')) return false;
    return true;
  });

  const recent2025Plus = eligible.filter((item) => getReleaseYear(item) >= minRecentYear);
  const pool =
    recent2025Plus.length >= 16
      ? recent2025Plus
      : eligible.filter((item) => getReleaseYear(item) >= 2024);
  const effectivePool = pool.length >= 12 ? pool : eligible;

  const ranked = [...effectivePool].sort((a, b) => {
    const yearA = getReleaseYear(a);
    const yearB = getReleaseYear(b);
    const tierA = yearA >= currentYear ? 2 : yearA >= currentYear - 1 ? 1 : 0;
    const tierB = yearB >= currentYear ? 2 : yearB >= currentYear - 1 ? 1 : 0;
    if (tierB !== tierA) return tierB - tierA;
    const rankA = a.trendingRank ?? 9999;
    const rankB = b.trendingRank ?? 9999;
    if (rankA !== rankB) return rankA - rankB;
    return getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso);
  });

  const topWindow = ranked.slice(0, 28);
  const restWindow = ranked.slice(28, 48);
  return [...shuffleFn(topWindow, seed, 'search-trending-recent'), ...restWindow].slice(0, 20);
}

export function buildNewAndPopularItems(
  items: readonly MediaItem[],
  seed: number,
  shuffleFn: <T>(candidates: readonly T[], seedValue: number, salt: string) => T[],
  todayIso = getTodayIsoDate()
): MediaItem[] {
  const currentYear = Number(todayIso.slice(0, 4)) || 2026;
  const modern = items.filter(
    (item) =>
      item &&
      !item.isLive &&
      !isComingSoonMedia(item, todayIso) &&
      (getReleaseYear(item) >= currentYear - 1 || item.catalogStatus === 'new-episode')
  );
  const source = modern.length >= 24
    ? modern
    : items.filter((item) => item && !item.isLive && !isComingSoonMedia(item, todayIso) && getReleaseYear(item) >= 2023);

  const ranked = [...source].sort(
    (a, b) =>
      getReleaseYear(b) - getReleaseYear(a) ||
      getModernEngagementScore(b, todayIso) - getModernEngagementScore(a, todayIso)
  );
  return [
    ...shuffleFn(ranked.slice(0, 24), seed, 'new-and-popular-top'),
    ...ranked.slice(24)
  ];
}

export function recordResolvedMediaResolution(media: MediaItem, maxHeight: number): void {
  if (!media || !maxHeight || maxHeight <= 0) return;
  const mType = media.media_type === 'tv' ? 'tv' : 'movie';
  const id = media.tmdbId || media.id;
  if (!id) return;
  try {
    const { recordVerifiedStreamResolution } = require('./fourKRegistry');
    recordVerifiedStreamResolution(mType, id, maxHeight);
  } catch {
    // fallback if require fails
  }
}


