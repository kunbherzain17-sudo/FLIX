/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useTrendingMedia } from './hooks/useTrendingMedia';
import { Navbar, NavTab } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { MediaRow } from './components/MediaRow';
import { MediaCard } from './components/MediaCard';
import { PersonalizedMediaRow } from './components/PersonalizedMediaRow';
import { getOttPlatformById, OTT_PLATFORMS } from './data/ottPlatforms';
import { Toast, ToastMessage } from './components/Toast';
import { MediaItem } from './types/media';
import {
  Search,
  Heart,
  Flame,
  Trophy,
  Film,
  Sparkles,
  Clapperboard,
  ChevronDown,
  ChevronRight,
  ArrowUpRight
} from 'lucide-react';
import { dailyShuffle } from './utils/dailyRotation';
import { isLiveChannel } from './utils/mediaFilters';
import { getSearchTitleRelevance, rankSearchResults } from './utils/mediaSearch';
import { API_PATHS, endpointRegistry } from './ha/endpointRegistry';
import { haFetch } from './ha/failoverNetwork';
import { RECOMMENDATION_MARKETS } from './utils/regionalRecommendations';

import VideoPlayerModal from './components/VideoPlayerModal';
import { DetailModal } from './components/DetailModal';
import { TrailerModal } from './components/TrailerModal';
import { OttModal } from './components/OttModal';
import { Footer } from './components/Footer';
import {
  SettingsModal,
  loadStardustySettings,
  StardustySettings
} from './components/SettingsModal';

const SWEETFOX_STUDIOS = [
  { id: 'marvel', name: 'Marvel Studios', badge: 'MARVEL', searchQuery: 'Action' },
  { id: 'a24', name: 'A24', badge: 'A24', searchQuery: 'Drama' },
  { id: 'pixar', name: 'Pixar', badge: 'PIXAR', searchQuery: 'Animation' },
  { id: 'ghibli', name: 'Studio Ghibli', badge: 'GHIBLI', searchQuery: 'Anime' },
  { id: 'warner', name: 'Warner Bros.', badge: 'WB', searchQuery: 'Sci-Fi' },
  { id: 'dharma', name: 'Dharma Productions', badge: 'DHARMA', searchQuery: 'Bollywood' },
  { id: 'hbo', name: 'HBO', badge: 'HBO', searchQuery: 'Thriller' },
  { id: 'yrf', name: 'Yash Raj Films', badge: 'YRF', searchQuery: 'Hindi' },
  { id: 'sony', name: 'Sony Pictures', badge: 'SONY', searchQuery: 'Adventure' },
  { id: 'dc', name: 'DC Studios', badge: 'DC', searchQuery: 'Crime' }
] as const;

const ModalLoadingFallback = () => (
  <div
    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90"
    role="status"
    aria-label="Loading"
  >
    <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-[#e50914]" />
  </div>
);

const ALPHABET = ['ALL', '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

function getMediaKey(item: MediaItem): string {
  return `${item.media_type}:${item.id}`;
}

function getPopularityRank(item: MediaItem): number {
  return item.popularity || item.vote_average * Math.log10(item.vote_count + 10);
}

function readMediaHistory(storageKey: string): MediaItem[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (item): item is MediaItem =>
        item !== null &&
        typeof item === 'object' &&
        (typeof item.id === 'number' || typeof item.id === 'string') &&
        typeof item.title === 'string' &&
        typeof item.tmdbId === 'number' &&
        (item.media_type === 'movie' || item.media_type === 'tv') &&
        typeof item.poster_path === 'string' &&
        typeof item.backdrop_path === 'string' &&
        Array.isArray(item.genres) &&
        !isLiveChannel(item)
    ).slice(0, 50);
  } catch {
    return [];
  }
}

function makeHistorySnapshot(item: MediaItem): MediaItem {
  return {
    id: item.id,
    tmdbId: item.tmdbId,
    imdbId: item.imdbId,
    title: item.title,
    overview: item.overview,
    backdrop_path: item.backdrop_path,
    poster_path: item.poster_path,
    media_type: item.media_type,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    genres: item.genres,
    runtime: item.runtime,
    age_rating: item.age_rating,
    match_score: item.match_score,
    badge: item.badge,
    category: item.category,
    trailer_key: item.trailer_key,
    catalogStatus: item.catalogStatus,
    catalogStatusDate: item.catalogStatusDate,
    catalogNote: item.catalogNote,
    seasons: item.seasons,
    isLive: item.isLive,
    liveStreamUrls: item.liveStreamUrls,
    channelCountry: item.channelCountry,
    channelGroup: item.channelGroup
  };
}

export default function App() {
  const {
    heroItem,
    heroIndex,
    heroCount,
    refreshSeed,
    setHeroIndex,
    nextHero,
    prevHero,
    categories,
    allItems,
    isFetching,
    loadMore,
    searchQuery,
    setSearchQuery,
    searchResults,
    watchlist,
    toggleWatchlist,
    isInWatchlist,
    isLiked,
    toggleLike,
    recommendationMarket,
    setRecommendationMarket
  } = useTrendingMedia();

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const saved = sessionStorage.getItem('flix_active_tab');
    return (saved === 'livetv' ? 'home' : saved || 'home') as NavTab;
  });
  const [selectedMediaForPlay, setSelectedMediaForPlay] = useState<MediaItem | null>(null);
  const [selectedMediaForDetail, setSelectedMediaForDetail] = useState<MediaItem | null>(null);
  const [selectedTrailer, setSelectedTrailer] = useState<{ media: MediaItem; key: string } | null>(null);
  const [watchHistory, setWatchHistory] = useState<MediaItem[]>(() => readMediaHistory('flix_watch_history'));
  const [trailerHistory, setTrailerHistory] = useState<MediaItem[]>(() => readMediaHistory('flix_trailer_history'));
  const [selectedGenreFilter, setSelectedGenreFilter] = useState<string>('All');
  const [subHubFilter, setSubHubFilter] = useState<string>('All');
  const [selectedLetterFilter, setSelectedLetterFilter] = useState<string>('ALL');
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('all');
  const [browseSort, setBrowseSort] = useState<'popular' | 'newest' | 'recent'>('popular');
  const [searchTypeFilter, setSearchTypeFilter] = useState<'all' | 'movie' | 'tv' | 'sports' | 'anime' | 'kdrama' | 'bollywood' | 'pakistani'>('all');
  const [isOttModalOpen, setIsOttModalOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [ambienceGlow, setAmbienceGlow] = useState<boolean>(
    () => loadStardustySettings().ambienceGlow
  );
  const [selectedOttPlatformId, setSelectedOttPlatformId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [visibleGridCount, setVisibleGridCount] = useState<number>(48);
  const [isHeroAutoAdvancePaused, setIsHeroAutoAdvancePaused] = useState(
    () =>
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
      !loadStardustySettings().heroAutoAdvance
  );
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const allItemsRef = useRef<MediaItem[]>(allItems);
  allItemsRef.current = allItems;

  useEffect(() => {
    const handleSettingsChange = (event: Event) => {
      const detail = (event as CustomEvent<StardustySettings>).detail;
      if (!detail) return;
      setAmbienceGlow(detail.ambienceGlow);
      setIsHeroAutoAdvancePaused(!detail.heroAutoAdvance);
    };
    window.addEventListener('stardusty:settings-changed', handleSettingsChange);
    return () => window.removeEventListener('stardusty:settings-changed', handleSettingsChange);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem('flix_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    try {
      sessionStorage.setItem('flix_search_query', searchQuery);
    } catch {}
  }, [searchQuery]);

  const addToast = useCallback((msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => {
    const newToast: ToastMessage = {
      id: `${Date.now()}-${Math.random()}`,
      ...msg
    };
    setToasts((prev) => [...prev.slice(-3), newToast]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
    }, 4000);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('flix_watch_history', JSON.stringify(watchHistory));
    } catch {
      addToast({ title: 'History could not be saved', description: 'Browser storage is unavailable.', type: 'warning' });
    }
  }, [watchHistory, addToast]);

  useEffect(() => {
    try {
      localStorage.setItem('flix_trailer_history', JSON.stringify(trailerHistory));
    } catch {
      addToast({ title: 'Trailer history could not be saved', description: 'Browser storage is unavailable.', type: 'warning' });
    }
  }, [trailerHistory, addToast]);

  const handlePlayMedia = useCallback((item: MediaItem) => {
    const key = getMediaKey(item);
    const snapshot = makeHistorySnapshot(item);
    setWatchHistory((previous) =>
      [snapshot, ...previous.filter((entry) => getMediaKey(entry) !== key)].slice(0, 50)
    );
    setSelectedMediaForPlay(item);
  }, []);

  const handleWatchTrailer = useCallback(async (item: MediaItem) => {
    try {
      const response = await haFetch(
        endpointRegistry.resolveApiUrl(
          `${API_PATHS.trailer}?type=${encodeURIComponent(item.media_type)}&id=${encodeURIComponent(String(item.tmdbId))}`
        )
      );
      if (!response.ok) {
        const message = response.status === 404
          ? 'No official trailer is available for this title.'
          : 'Trailer information is temporarily unavailable.';
        throw new Error(message);
      }
      const data: unknown = await response.json();
      if (
        !data ||
        typeof data !== 'object' ||
        !('key' in data) ||
        typeof data.key !== 'string' ||
        !/^[\w-]{11}$/.test(data.key)
      ) {
        throw new Error('The trailer response was invalid.');
      }
      setSelectedMediaForDetail(null);
      setSelectedTrailer({ media: item, key: data.key });
    } catch (error) {
      addToast({
        title: 'Trailer unavailable',
        description: error instanceof Error ? error.message : 'Please try again later.',
        type: 'warning'
      });
    }
  }, [addToast]);

  const handleTrailerViewed = useCallback((item: MediaItem) => {
    const key = getMediaKey(item);
    const snapshot = makeHistorySnapshot(item);
    setTrailerHistory((previous) =>
      [snapshot, ...previous.filter((entry) => getMediaKey(entry) !== key)].slice(0, 50)
    );
  }, []);

  const handleWatchlistToggle = useCallback((id: number | string) => {
    toggleWatchlist(id);
    const item = allItemsRef.current.find((i) => i.id === id || i.tmdbId === id);
    addToast({
      title: 'My List Updated',
      description: item ? item.title : undefined,
      type: 'success'
    });
  }, [toggleWatchlist, addToast]);

  const handleLikeToggle = useCallback((id: number | string) => {
    toggleLike(id);
    const item = allItemsRef.current.find((i) => i.id === id || i.tmdbId === id);
    addToast({
      title: 'Rating Updated',
      description: item ? item.title : undefined,
      type: 'info'
    });
  }, [toggleLike, addToast]);

  const viewItems = useMemo(
    () => dailyShuffle(allItems.filter((item) => !isLiveChannel(item)), refreshSeed, 'catalog-refresh'),
    [allItems, refreshSeed]
  );
  const visibleCategories = categories;
  const historyItems = useMemo(() => {
    const itemsByKey = new Map(viewItems.map((item) => [getMediaKey(item), item]));
    return watchHistory
      .map((item) => itemsByKey.get(getMediaKey(item)) || item);
  }, [viewItems, watchHistory]);
  const trailerItems = useMemo(() => {
    const itemsByKey = new Map(viewItems.map((item) => [getMediaKey(item), item]));
    return trailerHistory
      .map((item) => itemsByKey.get(getMediaKey(item)) || item);
  }, [viewItems, trailerHistory]);
  const myListItems = useMemo(
    () => viewItems.filter((item) => isInWatchlist(item.id) || isInWatchlist(item.tmdbId)),
    [viewItems, isInWatchlist]
  );

  // Genre options for filtering
  const allGenres = useMemo(() => {
    const set = new Set<string>();
    viewItems.forEach((item) => item.genres.forEach((g) => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [viewItems]);
  const availableYears = useMemo(() => {
    const mediaType = activeTab === 'tv' ? 'tv' : activeTab === 'movies' ? 'movie' : null;
    return Array.from(
      new Set(
        viewItems
          .filter((item) => !mediaType || item.media_type === mediaType)
          .map((item) => item.release_date?.slice(0, 4) || item.first_air_date?.slice(0, 4))
          .filter((year): year is string => Boolean(year))
      )
    ).sort((a, b) => b.localeCompare(a));
  }, [viewItems, activeTab]);

  // Filtered items based on activeTab, letter filter, and genre filter
  const tabFilteredItems = useMemo(() => {
    let result = viewItems.filter((item) => activeTab === 'mylist' || item.catalogStatus !== 'coming-soon');

    if (activeTab === 'tv') {
      result = result.filter((item) => item.media_type === 'tv' && item.category !== 'anime' && !item.isLive);
    } else if (activeTab === 'movies') {
      result = result.filter((item) => item.media_type === 'movie' && item.category !== 'anime' && !item.isLive);
    } else if (activeTab === 'bollywood') {
      result = result.filter(
        (item) =>
          item.category === 'bollywood' ||
          item.genres.some((g) => ['Bollywood', 'Indian Drama', 'South Indian', 'Punjabi'].includes(g))
      );
      if (subHubFilter === 'Indian Dramas & Serials') {
        result = result.filter((item) => item.media_type === 'tv' && !item.isLive);
      } else if (subHubFilter === 'Hindi Movies') {
        result = result.filter(
          (item) =>
            item.media_type === 'movie' &&
            !item.genres.includes('South Indian') &&
            !item.genres.includes('Punjabi')
        );
      } else if (subHubFilter === 'South Indian') {
        result = result.filter((item) => item.genres.includes('South Indian'));
      } else if (subHubFilter === 'Punjabi & Regional') {
        result = result.filter(
          (item) =>
            item.genres.includes('Punjabi') ||
            ['pa', 'bn', 'mr', 'kn'].includes(item.original_language || '')
        );
      }
    } else if (activeTab === 'sports') {
      result = result.filter(
        (item) =>
          item.category === 'sports' ||
          item.genres.some((g) => ['Sports', 'Cricket', 'Kabaddi', 'Football', 'Hockey', 'MMA'].includes(g))
      );
      if (subHubFilter === 'Cricket Movies & Series') {
        result = result.filter((item) => item.genres.includes('Cricket') && !item.isLive);
      } else if (subHubFilter === 'Kabaddi & Football') {
        result = result.filter((item) =>
          item.genres.some((g) => ['Kabaddi', 'Football', 'Hockey', 'MMA', 'Motorsport'].includes(g))
        );
      } else if (subHubFilter === 'Docs & Biopics') {
        result = result.filter((item) => !item.isLive);
      }
    } else if (activeTab === 'anime') {
      result = result.filter((item) => item.category === 'anime' || item.genres.includes('Anime') || item.genres.includes('Animation'));
    } else if (activeTab === 'kdrama') {
      result = result.filter((item) => item.category === 'kdrama' || item.genres.includes('K-Drama'));
    } else if (activeTab === 'pakistani') {
      result = result.filter(
        (item) =>
          item.category === 'pakistani' ||
          item.genres.some((g) => g.toLowerCase().includes('pakistani')) ||
          item.channelCountry === 'PK'
      );
      if (subHubFilter === 'Dramas & Serials') {
        result = result.filter((item) => item.media_type === 'tv' && !item.isLive);
      } else if (subHubFilter === 'Lollywood Movies') {
        result = result.filter((item) => item.media_type === 'movie');
      }
    } else if (activeTab === 'popular') {
      result = result.filter((item) => item.match_score >= 96);
    } else if (activeTab === 'mylist') {
      result = result.filter((item) => isInWatchlist(item.id) || isInWatchlist(item.tmdbId));
    } else if (activeTab === 'atoz') {
      result = [...result].sort((a, b) => a.title.localeCompare(b.title));
    }

    // A-Z letter filtering
    if (activeTab === 'atoz' && selectedLetterFilter !== 'ALL') {
      if (selectedLetterFilter === '#') {
        result = result.filter((item) => /^[0-9]/.test(item.title));
      } else {
        result = result.filter((item) => item.title.toUpperCase().startsWith(selectedLetterFilter));
      }
    }

    // Genre filtering
    if (selectedGenreFilter !== 'All') {
      result = result.filter((item) => item.genres.includes(selectedGenreFilter));
    }

    // OTT Platform filtering
    if (selectedOttPlatformId) {
      const pid = selectedOttPlatformId.toLowerCase();
      result = result.filter((item) => {
        if (item.ott_platform === pid || item.ott_platforms?.includes(pid)) return true;
        if (pid === 'crunchyroll' && (item.category === 'anime' || item.genres.includes('Anime'))) return true;
        if ((pid === 'zee5' || pid === 'sony_liv' || pid === 'jio_hotstar' || pid === 'goldmines_play' || pid === 'shemaroome') && (item.category === 'bollywood' || item.genres.includes('Bollywood') || item.category === 'pakistani')) return true;
        if ((pid === 'curiosity_stream' || pid === 'discovery_plus' || pid === 'guidedoc' || pid === 'docsville' || pid === 'magellan_tv') && (item.category === 'sports' || item.genres.includes('Documentary'))) return true;
        if (pid === 'netflix' || pid === 'prime_video' || pid === 'apple_tv') return item.match_score >= 94;
        return true;
      });
    }

    if (selectedYearFilter !== 'all') {
      result = result.filter(
        (item) =>
          (item.release_date || item.first_air_date || '').slice(0, 4) === selectedYearFilter
      );
    }

    if (activeTab === 'movies' || activeTab === 'tv') {
      const releaseDate = (item: MediaItem) =>
        Date.parse(item.release_date || item.first_air_date || '') || 0;
      if (browseSort === 'newest') {
        result = [...result].sort((a, b) => releaseDate(b) - releaseDate(a));
      } else if (browseSort === 'recent') {
        result = [...result].sort(
          (a, b) =>
            Number(Boolean(b.catalogStatus)) - Number(Boolean(a.catalogStatus)) ||
            releaseDate(b) - releaseDate(a)
        );
      }
    }

    return result;
  }, [
    viewItems,
    activeTab,
    selectedGenreFilter,
    subHubFilter,
    selectedLetterFilter,
    selectedYearFilter,
    browseSort,
    isInWatchlist,
    selectedOttPlatformId
  ]);

  const selectedOttPlatform = useMemo(() => {
    return getOttPlatformById(selectedOttPlatformId || undefined);
  }, [selectedOttPlatformId]);

  // Tab specific hero item
  const currentTabHero = useMemo(() => {
    if (activeTab === 'bollywood') {
      return viewItems.find((i) => i.category === 'bollywood' && !i.isLive && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'sports') {
      return viewItems.find((i) => i.category === 'sports' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'anime') {
      return viewItems.find((i) => i.category === 'anime' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'kdrama') {
      return viewItems.find((i) => i.category === 'kdrama' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'pakistani') {
      return viewItems.find((i) => i.category === 'pakistani' && !i.isLive && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'tv') {
      return viewItems.find((i) => i.media_type === 'tv' && !i.isLive && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'movies') {
      return viewItems.find((i) => i.media_type === 'movie' && i.backdrop_path) || heroItem;
    }
    return heroItem;
  }, [activeTab, viewItems, heroItem]);

  // Recommendations for modal
  const modalSimilarItems = useMemo(() => {
    if (!selectedMediaForDetail) return [];
    return viewItems
      .filter(
        (i) =>
          i.id !== selectedMediaForDetail.id &&
          i.genres.some((g) => selectedMediaForDetail.genres.includes(g))
      )
      .slice(0, 6);
  }, [selectedMediaForDetail, viewItems]);

  // Filtered search results
  const filteredSearchResults = useMemo(() => {
    let results = searchResults;
    if (searchTypeFilter === 'movie') {
      results = results.filter((item) => item.media_type === 'movie');
    } else if (searchTypeFilter === 'tv') {
      results = results.filter((item) => item.media_type === 'tv' && !item.isLive);
    } else if (searchTypeFilter === 'sports') {
      results = results.filter(
        (i) => i.category === 'sports' || i.genres.some((g) => ['Sports', 'Cricket', 'Kabaddi', 'Football'].includes(g))
      );
    } else if (searchTypeFilter === 'anime') {
      results = results.filter((i) =>
        i.genres.some((g) => g.toLowerCase().includes('anime') || g.toLowerCase().includes('animation'))
      );
    } else if (searchTypeFilter === 'kdrama') {
      results = results.filter((i) =>
        i.genres.some((g) => g.toLowerCase().includes('drama') || g.toLowerCase().includes('k-drama'))
      );
    } else if (searchTypeFilter === 'bollywood') {
      results = results.filter(
        (i) =>
          i.genres.some((g) => ['bollywood', 'indian drama', 'south indian', 'punjabi'].includes(g.toLowerCase())) ||
          i.category === 'bollywood'
      );
    } else if (searchTypeFilter === 'pakistani') {
      results = results.filter(
        (i) =>
          i.genres.some((g) => g.toLowerCase().includes('pakistani')) ||
          i.category === 'pakistani' ||
          i.channelCountry === 'PK'
      );
    }
    return rankSearchResults(results, searchQuery);
  }, [searchResults, searchTypeFilter, searchQuery]);
  const bestSearchMatch = filteredSearchResults[0] || null;
  const additionalSearchResults = filteredSearchResults.slice(1);

  const homeCategories = useMemo(() => {
    const top10 = visibleCategories.find((category) => category.id === 'top_10');
    const isEligibleForTop10 = (item: MediaItem) =>
      !item.isLive && item.catalogStatus !== 'coming-soon';
    const marketItems = viewItems
      .filter(
        (item) =>
          recommendationMarket.code !== 'GLOBAL' &&
          isEligibleForTop10(item) &&
          item.recommendationMarkets?.includes(recommendationMarket.code)
      )
      .sort((left, right) => getPopularityRank(right) - getPopularityRank(left));
    const marketItemKeys = new Set(marketItems.map(getMediaKey));
    const globalTop10Items = viewItems
      .filter(
        (item) =>
          isEligibleForTop10(item) &&
          !marketItemKeys.has(getMediaKey(item)) &&
          (recommendationMarket.code === 'GLOBAL' ||
            ((!item.recommendationMarkets?.length ||
              item.recommendationMarkets.includes(recommendationMarket.code)) &&
              (recommendationMarket.code === 'PK' ||
                (item.category !== 'pakistani' && item.channelCountry !== 'PK'))))
      )
      .sort(
        (left, right) =>
          recommendationMarket.code === 'GLOBAL'
            ? right.vote_average * right.match_score - left.vote_average * left.match_score
            : getPopularityRank(right) - getPopularityRank(left)
      )
      .slice(0, 60);
    const top10Pool =
      recommendationMarket.code === 'GLOBAL'
        ? globalTop10Items
        : [...marketItems, ...globalTop10Items].slice(0, 60);
    const popularMovies = viewItems
      .filter((item) => item.media_type === 'movie' && !item.isLive && item.catalogStatus !== 'coming-soon')
      .sort(
        (left, right) =>
          right.vote_average * Math.log10(right.vote_count + 10) -
          left.vote_average * Math.log10(left.vote_count + 10)
      )
      .slice(0, 60);
    const topRatedSeries = viewItems
      .filter(
        (item) =>
          item.media_type === 'tv' &&
          !item.isLive &&
          item.category !== 'anime' &&
          item.catalogStatus !== 'coming-soon'
      )
      .sort(
        (left, right) =>
          right.vote_average * Math.log10(right.vote_count + 10) -
          left.vote_average * Math.log10(left.vote_count + 10)
      )
      .slice(0, 60);
    const regionalItems = viewItems
      .filter(
        (item) =>
          item.recommendationMarkets?.includes(recommendationMarket.code) &&
          !item.isLive &&
          item.catalogStatus !== 'coming-soon'
      )
      .sort(
        (left, right) =>
          right.vote_average * Math.log10(right.vote_count + 10) -
          left.vote_average * Math.log10(left.vote_count + 10)
      )
      .slice(0, 60);
    const today = new Date().toISOString().slice(0, 10);
    const newReleases = viewItems
      .filter((item) => {
        if (item.isLive) return false;
        if (item.catalogStatus === 'coming-soon') return true;
        const releaseDate = item.release_date || item.first_air_date || '';
        return Boolean(releaseDate) && releaseDate <= today;
      })
      .sort((left, right) =>
        (right.release_date || right.first_air_date || '').localeCompare(
          left.release_date || left.first_air_date || ''
        )
      )
      .slice(0, 60);
    const pinnedCatalogUpdates = newReleases
      .filter(
        (item) => item.catalogStatus === 'coming-soon' || item.catalogStatus === 'new-episode'
      )
      .sort(
        (left, right) =>
          (right.catalogStatus === 'coming-soon' ? 1 : 0) -
            (left.catalogStatus === 'coming-soon' ? 1 : 0) ||
          (right.catalogStatusDate || '').localeCompare(left.catalogStatusDate || '')
      );
    const pinnedCatalogKeys = new Set(
      pinnedCatalogUpdates.map((item) => `${item.media_type}:${item.id}`)
    );
    const rotatingNewReleases = dailyShuffle(
      newReleases.filter((item) => !pinnedCatalogKeys.has(`${item.media_type}:${item.id}`)),
      refreshSeed,
      'new-releases'
    );
    return [
      ...(top10
        ? [{
            ...top10,
            title:
              recommendationMarket.code === 'GLOBAL'
                ? 'Top 10 today'
                : `Top 10 in ${recommendationMarket.name} today`,
            items:
              recommendationMarket.code === 'GLOBAL'
                ? dailyShuffle(top10Pool, refreshSeed, 'top-10')
                    .slice(0, 10)
                    .sort(
                      (left, right) =>
                        right.vote_average * right.match_score -
                        left.vote_average * left.match_score
                    )
                : top10Pool.slice(0, 10)
          }]
        : []),
      ...(regionalItems.length > 0
        ? [{
            id: 'regional_recommendations',
            title: `Popular in ${recommendationMarket.name}`,
            subtitle: 'Stories from your region, ranked by popularity',
            items: regionalItems
          }]
        : []),
      {
        id: 'popular_movies',
        title: 'Popular movies',
        items: dailyShuffle(popularMovies, refreshSeed, 'popular-movies')
      },
      {
        id: 'top_rated_series',
        title: 'Top rated series',
        items: dailyShuffle(topRatedSeries, refreshSeed, 'top-rated-series')
      },
      {
        id: 'new_releases',
        title: 'New releases',
        items: [...pinnedCatalogUpdates, ...rotatingNewReleases]
      }
    ];
  }, [refreshSeed, visibleCategories, viewItems, recommendationMarket]);

  const recommendationSeed = useMemo(() => {
    if (watchHistory[0]) return watchHistory[0];
    const seedCandidates = viewItems
      .filter((item) => !item.isLive && item.catalogStatus !== 'coming-soon')
      .sort(
        (left, right) =>
          right.match_score - left.match_score ||
          right.vote_average - left.vote_average
      )
      .slice(0, 30);
    return dailyShuffle(seedCandidates, refreshSeed, 'recommendation-seed')[0] || null;
  }, [refreshSeed, viewItems, watchHistory]);
  const recommendationItems = useMemo(() => {
    if (!recommendationSeed) return [];
    return viewItems
      .filter(
        (item) =>
          getMediaKey(item) !== getMediaKey(recommendationSeed) &&
          item.catalogStatus !== 'coming-soon'
      )
      .map((item) => ({
        item,
        overlap: item.genres.filter((genre) => recommendationSeed.genres.includes(genre)).length
      }))
      .sort(
        (left, right) =>
          right.overlap - left.overlap ||
          right.item.match_score - left.item.match_score ||
          right.item.vote_average - left.item.vote_average
      )
      .slice(0, 30)
      .map(({ item }) => item);
  }, [viewItems, recommendationSeed]);

  const dailyRecommendationItems = useMemo(
    () => dailyShuffle(recommendationItems, refreshSeed, 'personalized').slice(0, 12),
    [refreshSeed, recommendationItems]
  );

  const catalogUpdateItems = useMemo(
    () =>
      viewItems.filter(
        (item) => item.catalogStatus === 'new-episode' || item.catalogStatus === 'coming-soon'
      ),
    [viewItems]
  );

  const newIn4KItems = useMemo(
    () =>
      viewItems
        .filter(
          (item) =>
            !item.isLive &&
            item.catalogStatus !== 'coming-soon' &&
            item.vote_average >= 7.7
        )
        .slice(0, 24),
    [viewItems]
  );

  // Lock background page scroll when any modal is active
  useEffect(() => {
    const isModalOpen = Boolean(
      selectedMediaForPlay || selectedMediaForDetail || selectedTrailer
    );
    if (!isModalOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
    };
  }, [selectedMediaForPlay, selectedMediaForDetail, selectedTrailer]);

  useEffect(() => {
    if (
      activeTab !== 'home' ||
      searchQuery.trim() ||
      heroCount < 2 ||
      isHeroAutoAdvancePaused ||
      selectedMediaForPlay ||
      selectedMediaForDetail ||
      selectedTrailer
    ) {
      return;
    }

    const intervalId = window.setInterval(() => {
      if (!document.hidden) nextHero();
    }, 7500);
    return () => window.clearInterval(intervalId);
  }, [
    activeTab,
    heroCount,
    heroIndex,
    isHeroAutoAdvancePaused,
    nextHero,
    searchQuery,
    selectedMediaForDetail,
    selectedMediaForPlay,
    selectedTrailer
  ]);

  // Reset progressive grid count when switching tabs or filters
  useEffect(() => {
    setVisibleGridCount(48);
  }, [
    activeTab,
    selectedGenreFilter,
    subHubFilter,
    selectedLetterFilter,
    selectedYearFilter,
    browseSort,
    searchQuery,
    searchTypeFilter
  ]);

  useEffect(() => {
    if (searchQuery.trim() && window.scrollY > 0) {
      window.scrollTo(0, 0);
    }
  }, [searchQuery, searchTypeFilter]);

  // Automatic bottom sentinel IntersectionObserver for seamless infinite scroll
  useEffect(() => {
    if (activeTab === 'home') return;

    const sentinel = bottomSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;

        if (visibleGridCount < tabFilteredItems.length) {
          setVisibleGridCount((prev) => Math.min(tabFilteredItems.length, prev + 40));
        } else {
          loadMore();
          setVisibleGridCount((prev) => prev + 40);
        }
      },
      { rootMargin: '900px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeTab,
    visibleGridCount,
    tabFilteredItems.length,
    loadMore
  ]);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setSearchQuery('');
    setSearchTypeFilter('all');
    setSelectedGenreFilter('All');
    setSubHubFilter('All');
    setSelectedLetterFilter('ALL');
    setSelectedYearFilter('all');
    setBrowseSort('popular');
    window.scrollTo(0, 0);
  }, []);

  return (
    <div
      className={`nova-theme min-h-screen w-full overflow-x-hidden bg-black pb-16 text-white font-sans selection:bg-[#E50914] selection:text-white flex flex-col md:pb-0 ${
        ambienceGlow ? 'flix-ambience-on' : ''
      }`}
    >
      {/* Shared SweetFox Top 10 carved top-left corner clipPath */}
      <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
        <defs>
          <clipPath id="stardusty-top10-notch" clipPathUnits="objectBoundingBox">
            <path d="M 0.1655 0 H 1 V 1 H 0 V 0.2625 A 0.0352 0.0625 0 0 1 0.0352 0.2000 H 0.0951 A 0.0352 0.0625 0 0 0 0.1303 0.1375 V 0.0625 A 0.0352 0.0625 0 0 1 0.1655 0 Z" />
          </clipPath>
        </defs>
      </svg>

      {/* Unified Floating Pill Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        searchQuery={searchQuery}
        onSearchChange={(query) => {
          setSearchQuery(query);
          setSearchTypeFilter('all');
        }}
        watchlistCount={watchlist.length}
        onPlayMedia={handlePlayMedia}
        onShowDetails={setSelectedMediaForDetail}
        recentItems={catalogUpdateItems}
        onOpenOttModal={() => setIsOttModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        selectedOttPlatform={selectedOttPlatform?.name || null}
      />

      {/* Active OTT Filter Banner */}
      {selectedOttPlatform && (
        <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 animate-fade-in">
          <div className="bg-[#181818] border border-white/15 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-2xl">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center font-black text-white text-sm shadow-md shrink-0 uppercase"
                style={{ backgroundColor: selectedOttPlatform.bgColor }}
              >
                {selectedOttPlatform.logoText.slice(0, 4)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-white">
                    Showing catalog for {selectedOttPlatform.name}
                  </h2>
                  <span className="text-[10px] bg-white/5 border border-white/10 text-[#d0d4df] font-semibold px-2 py-0.5 rounded-full">
                    Catalog filter
                  </span>
                </div>
                <p className="text-xs text-neutral-400 truncate mt-0.5">
                  {selectedOttPlatform.tagline}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setIsOttModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-200 transition-colors cursor-pointer"
              >
                Switch Provider
              </button>
              <button
                onClick={() => setSelectedOttPlatformId(null)}
                className="px-3 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#b81d24] text-xs font-bold text-white transition-colors cursor-pointer"
              >
                Clear Filter (✕)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Streaming View */}
      <main className="flix-content flex-1 pb-16">
        {/* If Active Search Query: Show Live Multi-Search Grid */}
        {searchQuery.trim() ? (
          <div className="flix-page-gutter flix-search-page pt-28 sm:pt-32">
            <div className="flix-page-heading pb-8 border-b border-[#801d37]/30 space-y-5 text-center">
              <div className="space-y-2">
                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#f8f4f5]">
                  Search Results for "{searchQuery}"
                </h1>
                <p className="text-xs sm:text-sm text-[#b69da5]">
                  {searchResults.length} {searchResults.length === 1 ? 'result' : 'results'} across movies, series, anime &amp; dramas
                </p>
              </div>

              {/* SweetFox centered rounded-full search bar */}
              <div className="mx-auto flex h-13 max-w-2xl items-center gap-3 rounded-full border border-[#801d37]/60 bg-[#120409]/90 px-5 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl focus-within:border-[#d78a9e]">
                <Search className="h-4 w-4 text-[#d78a9e] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Films, series, anime, or dramas..."
                  aria-label="Filter search results"
                  className="w-full bg-transparent text-sm text-[#f8f4f5] placeholder-[#8d727b] focus:outline-none"
                />
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSearchTypeFilter('all');
                  }}
                  className="rounded-full bg-[#2a0a15] px-3.5 py-1 text-xs font-semibold text-[#e2d4d9] hover:bg-[#4a1022] hover:text-white cursor-pointer shrink-0 transition-colors"
                >
                  Clear Search
                </button>
              </div>

              {/* Search Category Filter Pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                {[
                  { id: 'all', label: 'All Results' },
                  { id: 'sports', label: 'Cricket & Sports' },
                  { id: 'pakistani', label: 'Pakistani Dramas' },
                  { id: 'bollywood', label: 'Bollywood & Indian' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'tv', label: 'Series' },
                  { id: 'anime', label: 'Anime' },
                  { id: 'kdrama', label: 'Asian & K-Drama' }
                ].map((pill) => (
                  <button
                    key={pill.id}
                    onClick={() => setSearchTypeFilter(pill.id as any)}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 border ${
                      searchTypeFilter === pill.id
                        ? 'border-[#d78a9e]/40 bg-[#68172e] text-white font-bold shadow'
                        : 'border-[#801d37]/35 bg-[#120409] text-[#e2d4d9] hover:text-white hover:bg-[#2a0a15]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {bestSearchMatch ? (
              <>
                <section
                  data-testid="search-best-match"
                  aria-label="Best search match"
                  className="mt-6 flex flex-col gap-5 rounded-2xl border border-[#801d37]/50 bg-gradient-to-r from-[#1c070f]/95 to-[#0d0307]/95 p-5 sm:flex-row sm:items-center sm:gap-6"
                >
                  <div className="w-full shrink-0 sm:w-72">
                    <MediaCard
                      media={bestSearchMatch}
                      layout="grid"
                      eager
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isWatchlisted={isInWatchlist(bestSearchMatch.id)}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked(bestSearchMatch.id)}
                      onToggleLike={handleLikeToggle}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col items-start justify-center gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d78a9e]">
                      {getSearchTitleRelevance(bestSearchMatch.title, searchQuery) >= 800
                        ? 'Exact title match'
                        : 'Best match'}
                    </p>
                    <h2 className="text-2xl font-bold text-[#f8f4f5] sm:text-3xl">
                      {bestSearchMatch.title}
                    </h2>
                    <p className="text-xs font-semibold text-[#c8bdc2]">
                      {bestSearchMatch.media_type === 'tv' ? 'Series' : 'Movie'}
                      {' · '}
                      {(bestSearchMatch.release_date || bestSearchMatch.first_air_date || '').slice(0, 4) || 'Year unknown'}
                      {' · '}
                      ★ {bestSearchMatch.vote_average.toFixed(1)}
                    </p>
                    <p className="line-clamp-3 max-w-3xl text-sm leading-6 text-[#c8c2c7]">
                      {bestSearchMatch.overview || 'Open the title for more details.'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => handlePlayMedia(bestSearchMatch)}
                        className="rounded-full bg-[#861e3b] px-6 py-2 text-sm font-bold text-white transition-colors hover:bg-[#a02a48] cursor-pointer"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedMediaForDetail(bestSearchMatch)}
                        className="rounded-full border border-[#801d37]/50 bg-white/10 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/20 cursor-pointer"
                      >
                        More info
                      </button>
                    </div>
                  </div>
                </section>

                {additionalSearchResults.length > 0 && (
                  <section className="pt-6">
                    <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#b3b3b3]">
                      More results
                    </h2>
                    <div className="flix-grid grid gap-3 sm:gap-4 lg:gap-5">
                      {additionalSearchResults.slice(0, visibleGridCount - 1).map((item) => (
                        <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                          <MediaCard
                            media={item}
                            layout="grid"
                            onPlay={handlePlayMedia}
                            onMoreInfo={setSelectedMediaForDetail}
                            isWatchlisted={isInWatchlist(item.id)}
                            onToggleWatchlist={handleWatchlistToggle}
                            isLiked={isLiked(item.id)}
                            onToggleLike={handleLikeToggle}
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <div className="py-20 text-center space-y-4">
                <p className="text-[#808080] text-sm">
                  No matching titles found in "{searchTypeFilter}" for "{searchQuery}".
                </p>
                <button
                  onClick={() => setSearchTypeFilter('all')}
                  className="px-4 py-2 bg-[#801d37] hover:bg-[#a02a48] text-white text-xs rounded-md cursor-pointer"
                >
                  Show All Results
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'myflix' ? (
          <div className="max-w-[1600px] mx-auto flix-myflix-page pt-28 sm:pt-32 xl:pt-24 pb-16">
            <div className="flix-page-heading pb-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#d7cbd0]">
                <span className="flix-kicker-mark">S</span>
                <span>Your activity</span>
              </div>
              <h1 className="flix-display text-3xl sm:text-5xl font-normal text-white mt-2">My Stardusty</h1>
              <p className="text-sm text-[#b3b3b3] mt-1">
                Your viewing activity and saved titles stay on this device.
              </p>
            </div>
            {[
              {
                title: 'Continue Watching',
                subtitle: 'Titles you started',
                items: historyItems.slice(0, 12)
              },
              {
                title: 'My List',
                subtitle: 'Saved for later',
                items: myListItems
              },
              {
                title: 'Trailers You’ve Watched',
                subtitle: 'Official trailers opened from Stardusty',
                items: trailerItems
              },
              {
                title: 'Watch It Again',
                subtitle: 'Recently played titles',
                items: historyItems
              }
            ].map((section, idx) => (
              <section key={section.title} className="mb-6">
                {section.items.length > 0 ? (
                  <MediaRow
                    title={section.title}
                    subtitle={section.subtitle}
                    items={section.items}
                    eager={idx < 2}
                    onPlay={handlePlayMedia}
                    onMoreInfo={setSelectedMediaForDetail}
                    isInWatchlist={isInWatchlist}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked}
                    onToggleLike={handleLikeToggle}
                  />
                ) : (
                  <div className="flix-empty-section">
                    <h2 className="text-base sm:text-lg font-bold text-[#e5e5e5]">{section.title}</h2>
                    <p className="text-xs text-[#808080] mt-0.5">{section.subtitle}</p>
                    <p className="text-sm text-[#b3b3b3] mt-3 rounded-[4px] border border-white/10 bg-[#181818] px-4 py-5">
                      {section.title === 'My List'
                        ? 'Add a title to My List and it will appear here.'
                        : section.title === 'Trailers You’ve Watched'
                          ? 'Watch an official trailer from a title’s details to see it here.'
                          : 'Play a title and it will appear here.'}
                    </p>
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : activeTab === 'mylist' ? (
          /* My Watchlist Tab View */
          <div className="flix-page-gutter flix-mylist-page pt-28 sm:pt-32 xl:pt-24">
            <div className="flix-page-heading pb-6 border-b border-white/10">
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-3">
                <Heart className="w-6 h-6 text-[#E50914] fill-current" />
                <span>My List</span>
              </h1>
              <p className="text-xs sm:text-sm text-[#b3b3b3] mt-1">
                Your saved movies and series ({tabFilteredItems.length} titles)
              </p>
            </div>

            {tabFilteredItems.length > 0 ? (
              <div className="flix-grid grid gap-3 sm:gap-4 lg:gap-5 pt-6">
                {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                  <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                    <MediaCard
                      media={item}
                      layout="grid"
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isWatchlisted={isInWatchlist(item.id)}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked(item.id)}
                      onToggleLike={handleLikeToggle}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-24 text-center max-w-md mx-auto space-y-4">
                <div className="w-16 h-16 rounded-full bg-[#181818] border border-white/10 flex items-center justify-center mx-auto text-[#808080]">
                  <Heart className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-white">Your list is currently empty</h3>
                <p className="text-xs text-[#b3b3b3]">
                  Add movies, series, anime, Bollywood, and dramas to your list to easily watch them later.
                </p>
                <button
                  onClick={() => setActiveTab('home')}
                  className="px-6 py-2.5 bg-[#E50914] hover:bg-[#b81d24] text-white font-bold text-xs rounded-[4px] transition-colors shadow-lg cursor-pointer"
                >
                  Browse Popular Titles
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'atoz' ? (
          /* A to Z Complete Catalog Explorer */
          <div className="flix-page-gutter flix-atoz-page pt-28 sm:pt-32 xl:pt-24">
            <div className="flix-page-heading pb-4 border-b border-white/10 space-y-3">
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-2">
                <Film className="w-6 h-6 text-[#E50914]" />
                <span>A to Z Complete Catalog Explorer</span>
              </h1>
              <p className="text-xs sm:text-sm text-[#b3b3b3]">
                Browse titles alphabetically ({tabFilteredItems.length} shown)
              </p>

              {/* Alphabet Letter Filter */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2 font-mono text-xs">
                <span className="text-[#808080] text-xs font-sans mr-1 shrink-0">Letter:</span>
                {ALPHABET.map((char) => (
                  <button
                    key={char}
                    onClick={() => setSelectedLetterFilter(char)}
                    data-testid={`atoz-letter-${char}`}
                    className={`w-7 h-7 rounded-[4px] flex items-center justify-center font-bold transition-colors cursor-pointer shrink-0 ${
                      selectedLetterFilter === char
                        ? 'bg-[#E50914] text-white shadow-md'
                        : 'bg-[#222222] text-[#b3b3b3] hover:text-white hover:bg-[#333333]'
                    }`}
                  >
                    {char}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid of titles */}
            <div className="flix-grid grid gap-3 sm:gap-4 lg:gap-5 pt-6">
              {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                  <MediaCard
                    media={item}
                    layout="grid"
                    onPlay={handlePlayMedia}
                    onMoreInfo={setSelectedMediaForDetail}
                    isWatchlisted={isInWatchlist(item.id)}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked(item.id)}
                    onToggleLike={handleLikeToggle}
                  />
                </div>
              ))}
            </div>

            <div ref={bottomSentinelRef} className="pt-8 flex flex-col items-center justify-center gap-2">
              {(visibleGridCount < tabFilteredItems.length || isFetching) && (
                <button
                  onClick={() => {
                    if (visibleGridCount < tabFilteredItems.length) {
                      setVisibleGridCount((prev) => prev + 40);
                    } else {
                      loadMore();
                    }
                  }}
                  className="px-6 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#333333] border border-white/15 text-xs font-semibold text-[#e5e5e5] hover:text-white transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E50914]" />
                  <span>
                    {isFetching
                      ? `Updating catalog · ${allItems.length.toLocaleString()} titles ready...`
                      : `Next Page (${Math.min(visibleGridCount, tabFilteredItems.length)} of ${tabFilteredItems.length.toLocaleString()})`}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Standard Streaming View (Home, TV Shows, Movies, Bollywood, Sports, Anime, Asian & K-Drama, Popular) */
          <div>
            {/* Cinematic Hero Banner */}
            {(activeTab === 'home' ||
              (activeTab !== 'movies' && activeTab !== 'tv' && activeTab !== 'nextpage')) && (
              <HeroBanner
                media={currentTabHero}
                onPlay={handlePlayMedia}
                onMoreInfo={setSelectedMediaForDetail}
                onNext={nextHero}
                onPrev={prevHero}
                heroIndex={heroIndex}
                heroCount={heroCount}
                onSelectHeroIndex={setHeroIndex}
                showCarouselIndicators={activeTab === 'home'}
                isAutoAdvancePaused={isHeroAutoAdvancePaused}
                onToggleAutoAdvance={() =>
                  setIsHeroAutoAdvancePaused((paused) => !paused)
                }
                isWatchlisted={currentTabHero ? isInWatchlist(currentTabHero.id) : false}
                onToggleWatchlist={handleWatchlistToggle}
              />
            )}

            {/* Sub-header Filter Strip for Category Views */}
            {activeTab !== 'home' &&
              activeTab !== 'movies' &&
              activeTab !== 'tv' &&
              activeTab !== 'nextpage' && (
              <div className="flix-page-gutter pt-6 pb-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl sm:text-3xl font-extrabold text-[#f8f4f5] tracking-tight flex items-center gap-2">
                      {activeTab === 'bollywood' && 'Bollywood & Hindi Cinema'}
                      {activeTab === 'sports' && (
                        <>
                          <Trophy className="w-5 h-5 text-[#d78a9e]" />
                          <span>Sports & Championship Documentaries</span>
                        </>
                      )}
                      {activeTab === 'anime' && (
                        <>
                          <Flame className="w-5 h-5 text-[#d78a9e]" />
                          <span>Anime Catalog</span>
                        </>
                      )}
                      {activeTab === 'kdrama' && 'Asian & K-Drama'}
                      {activeTab === 'pakistani' && 'Pakistani Drama Serials & Cinema'}
                      {activeTab === 'popular' && 'New & Popular'}
                    </h2>
                  </div>

                  {/* Genre Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {allGenres.slice(0, 8).map((genre) => (
                      <button
                        key={genre}
                        onClick={() => setSelectedGenreFilter(genre)}
                        className={`text-xs px-3.5 py-2 rounded-full whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                          selectedGenreFilter === genre
                            ? 'border-[#d78a9e]/45 bg-[#68172e] text-white font-bold'
                            : 'border-[#801d37]/40 bg-[#100409] text-[#e2d4d9] hover:border-[#d78a9e] hover:text-white'
                        }`}
                      >
                        {genre === 'All' ? 'All genres' : genre}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Regional category filters */}
                {(activeTab === 'pakistani' ||
                  activeTab === 'bollywood' ||
                  activeTab === 'sports') && (
                  <div
                    role="tablist"
                    aria-label="Category sub-filters"
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
                  >
                    {(activeTab === 'pakistani'
                      ? [
                          { id: 'All', label: 'All Pakistani' },
                          { id: 'Dramas & Serials', label: 'Dramas & Serials' },
                          { id: 'Lollywood Movies', label: 'Lollywood Movies' }
                        ]
                      : activeTab === 'bollywood'
                      ? [
                          { id: 'All', label: 'All Indian' },
                          { id: 'Indian Dramas & Serials', label: 'Indian Dramas & Serials' },
                          { id: 'Hindi Movies', label: 'Hindi Movies' },
                          { id: 'South Indian', label: 'South Indian' },
                          { id: 'Punjabi & Regional', label: 'Punjabi & Regional' }
                        ]
                      : [
                          { id: 'All', label: 'All Sports' },
                          { id: 'Cricket Movies & Series', label: 'Cricket Movies & Series' },
                          { id: 'Kabaddi & Football', label: 'Kabaddi & Football' },
                          { id: 'Docs & Biopics', label: 'Docs & Biopics' }
                        ]
                    ).map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        role="tab"
                        aria-selected={subHubFilter === chip.id}
                        onClick={() => setSubHubFilter(chip.id)}
                        className={`text-xs px-4 py-1.5 rounded-full whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                          subHubFilter === chip.id
                            ? 'border-[#d78a9e]/45 bg-[#68172e] text-white font-bold'
                            : 'border-[#801d37]/40 bg-[#100409] text-[#e2d4d9] hover:text-white hover:border-[#d78a9e]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Category Rows / Filtered Grid */}
            <div className={activeTab === 'home' ? 'flix-home-feed relative z-20' : 'relative z-20'}>
              {activeTab === 'home' ? (
                <>
                  {homeCategories.map((category, idx) => (
                    <React.Fragment key={category.id}>
                      <MediaRow
                        title={category.title}
                        subtitle={category.subtitle}
                        items={category.items}
                        isTop10={category.isTop10}
                        eager={idx === 0}
                        onSeeAll={
                          category.id === 'popular_movies'
                            ? () => setActiveTab('movies')
                            : category.id === 'top_rated_series'
                              ? () => setActiveTab('tv')
                              : category.id === 'new_releases'
                                ? () => setActiveTab('popular')
                                : undefined
                        }
                        onPlay={handlePlayMedia}
                        onMoreInfo={setSelectedMediaForDetail}
                        isInWatchlist={isInWatchlist}
                        onToggleWatchlist={handleWatchlistToggle}
                        isLiked={isLiked}
                        onToggleLike={handleLikeToggle}
                      />
                      {idx === 0 && (
                        <div className="flix-page-gutter mt-4 mb-2 flex items-center justify-between gap-4">
                          <div className="hidden sm:block w-36" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => {
                              const target = document.getElementById('flix-home-shelves-start');
                              target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            aria-label="Scroll to shelves"
                            className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-[#801d37]/55 bg-[#120409]/85 text-[#f8f4f5] backdrop-blur-xl transition-all hover:bg-[#3a0c1a] hover:border-[#d78a9e] cursor-pointer shadow-lg"
                          >
                            <ChevronDown className="h-5 w-5" />
                          </button>
                          <div className="flex items-center justify-end gap-2 shrink-0">
                            <label htmlFor="flix-recommendation-market" className="text-xs text-[#b69da5]">
                              Recommendations for
                            </label>
                            <select
                              id="flix-recommendation-market"
                              aria-label="Recommendation region"
                              value={recommendationMarket.code}
                              onChange={(event) => setRecommendationMarket(event.target.value)}
                              className="max-w-[145px] rounded-full border border-[#801d37]/45 bg-[#120409] px-3 py-1.5 text-xs text-[#f8f4f5] outline-none focus-visible:border-[#d78a9e] sm:max-w-none cursor-pointer"
                            >
                              {RECOMMENDATION_MARKETS.map((market) => (
                                <option key={market.code} value={market.code}>
                                  {market.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                      {idx === 0 && (
                        <div id="flix-home-shelves-start" className="scroll-mt-24">
                          {recommendationSeed && recommendationItems.length > 0 && (
                            <PersonalizedMediaRow
                              seed={recommendationSeed}
                              title={watchHistory.length > 0 ? 'Because you watched' : 'Recommended for you'}
                              items={dailyRecommendationItems}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                            />
                          )}
                        </div>
                      )}
                      {idx === 1 && (
                        <section className="flix-service-row mt-11">
                          <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
                            <h2 className="flix-row-title truncate text-[#f8f4f5]">Browse by service</h2>
                            <button
                              type="button"
                              onClick={() => setIsOttModalOpen(true)}
                              className="flix-see-all cursor-pointer"
                            >
                              View all <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flix-row-track flex items-stretch gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1">
                            {OTT_PLATFORMS.slice(0, 10).map((platform) => {
                              const isSelected = selectedOttPlatformId === platform.id;
                              return (
                                <button
                                  key={platform.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedOttPlatformId(platform.id);
                                    addToast({
                                      title: `Selected ${platform.name}`,
                                      description: `Catalog filtered for ${platform.name} titles.`,
                                      type: 'success'
                                    });
                                  }}
                                  className={`group relative flex-none w-[220px] sm:w-[250px] aspect-[16/10] rounded-2xl border p-4 flex flex-col justify-between text-left transition-all cursor-pointer overflow-hidden ${
                                    isSelected
                                      ? 'border-[#d78a9e] bg-[#3a0c1a] shadow-[0_0_24px_rgba(128,29,55,0.4)]'
                                      : 'border-[#801d37]/35 bg-[#100409] hover:border-[#d78a9e]/70 hover:bg-[#210812]'
                                  }`}
                                >
                                  <div className="flex flex-1 items-center justify-center">
                                    <span
                                      className="inline-flex h-12 min-w-[3.25rem] items-center justify-center rounded-xl px-3 font-black tracking-tight shadow-md transition-transform group-hover:scale-105"
                                      style={{ backgroundColor: platform.bgColor, color: platform.textColor }}
                                    >
                                      {platform.logoText}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between text-xs font-semibold text-[#e2d4d9] group-hover:text-white">
                                    <span className="truncate">{platform.name}</span>
                                    <ArrowUpRight className="h-3.5 w-3.5 text-[#8d727b] group-hover:text-[#d78a9e] shrink-0" />
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </section>
                      )}
                      {idx === 2 && (
                        <>
                          {newIn4KItems.length > 0 && (
                            <MediaRow
                              title="New in 4K"
                              items={newIn4KItems}
                              sectionClassName="flix-extra-row"
                              onSeeAll={() => setActiveTab('movies')}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                            />
                          )}
                          <section className="flix-studio-row mt-11">
                            <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
                              <h2 className="flix-row-title truncate text-[#f8f4f5]">Browse by studio</h2>
                            </div>
                            <div className="flix-row-track flex items-stretch gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1">
                              {SWEETFOX_STUDIOS.map((studio) => (
                                <button
                                  key={studio.id}
                                  type="button"
                                  onClick={() => {
                                    setSearchQuery(studio.searchQuery);
                                    setSearchTypeFilter('all');
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="group relative flex-none w-[220px] sm:w-[250px] aspect-[16/10] rounded-2xl border border-[#801d37]/35 bg-[#100409] p-4 flex flex-col justify-between text-left transition-all cursor-pointer overflow-hidden hover:border-[#d78a9e]/70 hover:bg-[#210812]"
                                >
                                  <div className="flex flex-1 items-center justify-center">
                                    <span className="inline-flex items-center justify-center rounded-xl border border-[#801d37]/45 bg-[#1b060d] px-4 py-2 text-lg font-black tracking-tight text-[#f8f4f5] shadow-md transition-transform group-hover:scale-105">
                                      {studio.badge}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between text-xs font-semibold text-[#e2d4d9] group-hover:text-white">
                                    <span className="truncate">{studio.name}</span>
                                    <ArrowUpRight className="h-3.5 w-3.5 text-[#8d727b] group-hover:text-[#d78a9e] shrink-0" />
                                  </div>
                                </button>
                              ))}
                            </div>
                          </section>
                        </>
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('nextpage')}
                      className="inline-flex items-center gap-2 rounded-full border border-[#801d37]/50 bg-[#16060b] px-7 py-3 text-sm font-semibold text-[#f8f4f5] transition-colors hover:bg-[#3a0c1a] hover:text-white cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4 text-[#d78a9e]" />
                      Next Page
                    </button>
                  </div>
                </>
              ) : activeTab === 'movies' || activeTab === 'tv' || activeTab === 'nextpage' ? (
                <section className="flix-page-gutter pb-12 pt-28 sm:pt-32">
                  <div className="flix-catalog-header mb-8">
                    <div className="flix-catalog-heading">
                      <h1 className="flix-display text-[#f8f4f5]">
                        {activeTab === 'nextpage'
                          ? 'Next Page'
                          : activeTab === 'movies'
                            ? 'Movies'
                            : 'Series'}
                      </h1>
                      {activeTab !== 'nextpage' && (
                        <p className="flix-catalog-count">
                          {tabFilteredItems.length.toLocaleString()} titles to explore
                        </p>
                      )}
                    </div>
                    {activeTab !== 'nextpage' && (
                      <div
                        role="tablist"
                        aria-label="Sort titles"
                        className="flix-sort-controls inline-flex h-10 items-center rounded-full border border-[#801d37]/45 bg-[#100409] p-1"
                      >
                        {[
                          { id: 'popular', label: 'Popular' },
                          { id: 'newest', label: 'Newest' },
                          { id: 'recent', label: 'Recently Added' }
                        ].map((sort) => (
                          <button
                            key={sort.id}
                            type="button"
                            role="tab"
                            aria-selected={browseSort === sort.id}
                            onClick={() => setBrowseSort(sort.id as typeof browseSort)}
                            className={`h-full rounded-full px-3 text-xs font-semibold transition-colors sm:px-5 cursor-pointer ${
                              browseSort === sort.id
                                ? 'bg-[#68172e] text-white'
                                : 'text-[#b69da5] hover:text-white'
                            }`}
                          >
                            {sort.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flix-genre-filters" aria-label="Filter by genre">
                      {allGenres.map((genre) => (
                        <button
                          key={genre}
                          type="button"
                          aria-pressed={selectedGenreFilter === genre}
                          onClick={() => setSelectedGenreFilter(genre)}
                          className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            selectedGenreFilter === genre
                              ? 'border-[#d78a9e]/45 bg-[#68172e] text-white'
                              : 'border-[#801d37]/40 bg-[#100409] text-[#e2d4d9] hover:border-[#d78a9e] hover:text-white'
                          }`}
                        >
                          {genre === 'All' ? 'All genres' : genre}
                        </button>
                      ))}
                    </div>

                    <label className="flix-year-filter flex h-10 items-center gap-2 rounded-full border border-[#801d37]/45 bg-[#100409] px-4 text-sm text-[#b69da5]">
                      <span>Year</span>
                      <select
                        aria-label="Year"
                        value={selectedYearFilter}
                        onChange={(event) => setSelectedYearFilter(event.target.value)}
                        className="bg-transparent text-sm font-semibold text-white outline-none cursor-pointer"
                      >
                        <option value="all">All years</option>
                        {availableYears.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {tabFilteredItems.length > 0 ? (
                    <div className="flix-grid grid gap-x-5 gap-y-8">
                      {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                        <MediaCard
                          key={`${item.media_type}:${item.id}`}
                          media={item}
                          layout="grid"
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isWatchlisted={isInWatchlist(item.id)}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked(item.id)}
                          onToggleLike={handleLikeToggle}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-white/10 bg-[#10131c] px-5 py-10 text-center text-sm text-[#a2a7b5]">
                      No titles match these filters.
                    </p>
                  )}
                </section>
              ) : (
                <div className="flix-page-gutter pt-4">
                  <div className="flix-grid grid gap-x-[18px] gap-y-7">
                    {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                      <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                        <MediaCard
                          media={item}
                          layout="grid"
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isWatchlisted={isInWatchlist(item.id)}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked(item.id)}
                          onToggleLike={handleLikeToggle}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Infinite Multi-Feed Ingestion / Load More Trigger */}
              {activeTab !== 'home' && (
                <div
                  ref={bottomSentinelRef}
                  className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 pt-8 flex flex-col items-center justify-center gap-2"
                >
                  <button
                    onClick={() => {
                      if (visibleGridCount < tabFilteredItems.length) {
                        setVisibleGridCount((prev) => Math.min(tabFilteredItems.length, prev + 40));
                      } else {
                        loadMore();
                        setVisibleGridCount((prev) => prev + 40);
                      }
                    }}
                    disabled={isFetching && visibleGridCount >= tabFilteredItems.length}
                    className="px-6 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#333333] border border-white/15 text-xs font-semibold text-[#e5e5e5] hover:text-white transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E50914]" />
                    <span>
                      {isFetching
                        ? `Updating catalog · ${allItems.length.toLocaleString()} titles ready...`
                        : `Next Page (${Math.min(visibleGridCount, tabFilteredItems.length)} of ${tabFilteredItems.length.toLocaleString()})`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Global Video Streaming Modal Overlay */}
      {selectedMediaForPlay && (
        <React.Suspense fallback={<ModalLoadingFallback />}>
          <VideoPlayerModal
            media={selectedMediaForPlay}
            onClose={() => setSelectedMediaForPlay(null)}
            onNotify={addToast}
          />
        </React.Suspense>
      )}

      {/* Media Detail & More Info Modal */}
      {selectedMediaForDetail && (
        <React.Suspense fallback={<ModalLoadingFallback />}>
          <DetailModal
            media={selectedMediaForDetail}
            onClose={() => setSelectedMediaForDetail(null)}
            onPlay={handlePlayMedia}
            onWatchTrailer={handleWatchTrailer}
            isWatchlisted={isInWatchlist(selectedMediaForDetail.id)}
            onToggleWatchlist={handleWatchlistToggle}
            isLiked={isLiked(selectedMediaForDetail.id)}
            onToggleLike={handleLikeToggle}
            similarItems={modalSimilarItems}
            onSelectSimilar={setSelectedMediaForDetail}
            onNotify={addToast}
          />
        </React.Suspense>
      )}

      {selectedTrailer && (
        <React.Suspense fallback={<ModalLoadingFallback />}>
          <TrailerModal
            media={selectedTrailer.media}
            trailerKey={selectedTrailer.key}
            onClose={() => setSelectedTrailer(null)}
            onViewed={handleTrailerViewed}
          />
        </React.Suspense>
      )}

      {/* 45+ OTT Platforms Browser Modal matching User Screenshots 1-4 */}
      {isOttModalOpen && (
        <React.Suspense fallback={<ModalLoadingFallback />}>
          <OttModal
            isOpen={isOttModalOpen}
            onClose={() => setIsOttModalOpen(false)}
            selectedPlatformId={selectedOttPlatformId}
            onSelectPlatform={(platformId) => {
              setSelectedOttPlatformId(platformId);
              if (platformId) {
                const p = getOttPlatformById(platformId);
                if (p) {
                  addToast({
                    title: `Selected ${p.name}`,
                    description: `Catalog filtered for ${p.name} titles.`,
                    type: 'success'
                  });
                }
              }
            }}
          />
        </React.Suspense>
      )}

      {isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onSyncHeroPaused={setIsHeroAutoAdvancePaused}
        />
      )}

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      <Footer
        onSelectTab={handleSelectTab}
        onOpenOttModal={() => setIsOttModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />
    </div>
  );
}
