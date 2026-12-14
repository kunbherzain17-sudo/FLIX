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
  Heart,
  Flame,
  Trophy,
  Film,
  Sparkles,
  ChevronDown,
  ArrowUpRight,
  Download,
  X
} from 'lucide-react';
import { dailyShuffle } from './utils/dailyRotation';
import { isLiveChannel } from './utils/mediaFilters';
import { API_PATHS, endpointRegistry } from './ha/endpointRegistry';
import { haFetch } from './ha/failoverNetwork';
import { RECOMMENDATION_MARKETS } from './utils/regionalRecommendations';
import {
  StudioMetadata,
  buildBrowseStudioShelf,
  getStudioItems
} from './utils/browseByStudio';
import {
  addRecentSearchTerm,
  filterAndSortSearchItems,
  normalizeRecentSearches,
  SearchSortMode
} from './utils/searchDiscovery';

import VideoPlayerModal from './components/VideoPlayerModal';
import { DetailModal } from './components/DetailModal';
import { TrailerModal } from './components/TrailerModal';
import { OttModal } from './components/OttModal';
import { ShareModal } from './components/ShareModal';
import { ShareMediaOptions } from './utils/mediaSharing';
import { BrowseByStudioRow } from './components/BrowseByStudioRow';
import { FilterDropdownPill } from './components/FilterDropdownPill';
import { SearchExperience } from './components/SearchExperience';
import { Footer } from './components/Footer';
import { DownloadsView } from './components/DownloadsView';
import { ServiceBrandLogo } from './components/ServiceBrandLogo';
import {
  SettingsModal,
  loadStardustySettings,
  StardustySettings
} from './components/SettingsModal';
import { getOptimizedImageUrl } from './utils/mediaEnricher';
import { cacheImageUrlForInstantLoad } from './utils/hyperSmooth';
import { SmartGrowthPrompts } from './components/SmartGrowthPrompts';
import { getDynamicSeoMetadata } from './utils/seoHelpers';
import { notifyNewReleases } from './utils/pushNotifications';
import {
  OfflineDownloadRecord,
  subscribeOfflineState,
  cancelBackgroundDownload
} from './utils/offlineLibrary';
import {
  getContinueWatchingEntries,
  readWatchProgressMap,
  WATCH_PROGRESS_EVENT,
  WatchProgressRecord
} from './utils/watchProgress';
import {
  buildDailyTop10,
  buildLegitPakistanTrending,
  buildModernPopularMovies,
  buildNewIn4KItems,
  buildNewReleasesItems,
  buildTopRatedModernSeries,
  isComingSoonMedia,
  matchesOttPlatform,
  sortOttShowcaseItems
} from './utils/catalogRules';

const CLEAN_CATALOG_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Fantasy',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
  'Family'
] as const;

const ModalLoadingFallback = () => (
  <div
    className="fixed inset-0 z-[200] flex items-center justify-center bg-[#070707]/90"
    role="status"
    aria-label="Loading"
  >
    <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white" />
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
    try {
      const urlTab = new URLSearchParams(window.location.search).get('tab');
      const allowedTabs = new Set<string>([
        'home', 'tv', 'movies', '4k', 'bollywood', 'sports', 'anime',
        'kdrama', 'pakistani', 'atoz', 'popular', 'nextpage', 'downloads', 'mylist', 'myflix'
      ]);
      if (urlTab && allowedTabs.has(urlTab)) return urlTab as NavTab;
    } catch {
      // ignore URL parse issues
    }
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
  const [discoverTypeFilter, setDiscoverTypeFilter] = useState<'all' | 'movie' | 'tv'>('all');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isSearchInputVisible, setIsSearchInputVisible] = useState<boolean>(false);
  const [searchSort, setSearchSort] = useState<SearchSortMode>('relevance');
  const [searchGenreFilter, setSearchGenreFilter] = useState<string>('Any genre');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('flix_recent_searches') || '[]');
      return normalizeRecentSearches(saved);
    } catch {
      return [];
    }
  });
  const [searchTypeFilter, setSearchTypeFilter] = useState<'all' | 'movie' | 'tv' | 'sports' | 'anime' | 'kdrama' | 'bollywood' | 'pakistani'>('all');
  const [selectedStudio, setSelectedStudio] = useState<StudioMetadata | null>(null);
  const [isOttModalOpen, setIsOttModalOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [ambienceGlow, setAmbienceGlow] = useState<boolean>(
    () => loadStardustySettings().ambienceGlow
  );
  const [watchProgressMap, setWatchProgressMap] = useState<Record<string, WatchProgressRecord>>(
    () => readWatchProgressMap()
  );
  const [offlineRecords, setOfflineRecords] = useState<OfflineDownloadRecord[]>([]);
  const [selectedOttPlatformId, setSelectedOttPlatformId] = useState<string | null>(null);
  const [ottTypeFilter, setOttTypeFilter] = useState<'all' | 'movie' | 'tv'>('all');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [visibleGridCount, setVisibleGridCount] = useState<number>(60);
  const [isTop10Collapsed, setIsTop10Collapsed] = useState<boolean>(false);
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
    return subscribeOfflineState(setOfflineRecords);
  }, []);

  useEffect(() => {
    const syncProgress = () => {
      setWatchProgressMap(readWatchProgressMap());
    };
    window.addEventListener(WATCH_PROGRESS_EVENT, syncProgress);
    window.addEventListener('storage', syncProgress);
    return () => {
      window.removeEventListener(WATCH_PROGRESS_EVENT, syncProgress);
      window.removeEventListener('storage', syncProgress);
    };
  }, []);

  useEffect(() => {
    const handleSettingsChange = (event: Event) => {
      const detail = (event as CustomEvent<StardustySettings>).detail;
      if (!detail) return;
      setAmbienceGlow(detail.ambienceGlow);
      setIsHeroAutoAdvancePaused(!detail.heroAutoAdvance);
    };
    window.addEventListener('stardusty:settings-changed', handleSettingsChange);
    return () => {
      window.removeEventListener('stardusty:settings-changed', handleSettingsChange);
    };
  }, []);

  // Dynamic SEO title, description, OpenGraph, and canonical URL per active route/title
  useEffect(() => {
    const activeTitle = selectedMediaForPlay?.title || selectedMediaForDetail?.title || null;
    const seo = getDynamicSeoMetadata(activeTab, searchQuery, activeTitle);
    document.title = seo.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', seo.description);
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', seo.title);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', seo.description);
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    if (canonicalEl && typeof window !== 'undefined') {
      canonicalEl.setAttribute('href', `${window.location.origin}${seo.canonicalPath}`);
    }
  }, [activeTab, searchQuery, selectedMediaForPlay?.title, selectedMediaForDetail?.title]);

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
    const isTransientServerNotice = /^(Auto-switching|Connecting|Switched to |Direct VidQueen)/i.test(msg.title);
    const newToast: ToastMessage = {
      id: `${Date.now()}-${Math.random()}`,
      ...msg
    };
    setToasts((prev) => {
      if (isTransientServerNotice) {
        const withoutOldServerToasts = prev.filter(
          (t) => !/^(Auto-switching|Connecting|Switched to |Direct VidQueen)/i.test(t.title)
        );
        return [...withoutOldServerToasts.slice(-2), newToast];
      }
      return [...prev.slice(-2), newToast];
    });
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
    }, isTransientServerNotice ? 2200 : 3800);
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
      localStorage.setItem('flix_recent_searches', JSON.stringify(recentSearches));
    } catch {}
  }, [recentSearches]);

  const handleWatchTrailer = useCallback(async (item: MediaItem) => {
    try {
      const trailerParams = new URLSearchParams({
        type: item.media_type,
        id: String(item.tmdbId || ''),
        title: item.title,
        imdbId: item.imdbId || ''
      });
      const response = await haFetch(
        endpointRegistry.resolveApiUrl(`${API_PATHS.trailer}?${trailerParams.toString()}`)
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

  const handlePlayMedia = useCallback((item: MediaItem) => {
    if (isComingSoonMedia(item)) {
      addToast({
        title: 'Coming Soon · Official Trailer',
        description: `${item.title} releases ${item.catalogStatusDate || item.release_date || item.first_air_date || 'soon'}. Opening official trailer.`,
        type: 'info'
      });
      void handleWatchTrailer(item);
      return;
    }
    const key = getMediaKey(item);
    const snapshot = makeHistorySnapshot(item);
    setWatchHistory((previous) =>
      [snapshot, ...previous.filter((entry) => getMediaKey(entry) !== key)].slice(0, 50)
    );
    setSelectedMediaForPlay(item);
  }, [addToast, handleWatchTrailer]);

  const [shareTarget, setShareTarget] = useState<{ media: MediaItem; options?: ShareMediaOptions } | null>(null);
  const handleOpenShare = useCallback((item: MediaItem, options?: ShareMediaOptions) => {
    setShareTarget({ media: item, options });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const watchParam = params.get('watch');
    if (watchParam && allItems.length > 0) {
      let targetItem: MediaItem | undefined;
      if (watchParam.includes(':')) {
        const [type, idStr] = watchParam.split(':');
        targetItem = allItems.find((i) => i.media_type === type && String(i.id) === idStr);
      } else {
        targetItem = allItems.find((i) => String(i.id) === watchParam || String(i.tmdbId) === watchParam);
      }
      if (targetItem) {
        handlePlayMedia(targetItem);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  }, [allItems, handlePlayMedia]);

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
  const continueWatchingItems = useMemo(() => {
    void watchProgressMap;
    const entries = getContinueWatchingEntries();
    if (entries.length === 0) return [];
    const itemsByKey = new Map<string, MediaItem>();
    for (const item of watchHistory) {
      itemsByKey.set(getMediaKey(item), item);
    }
    for (const item of viewItems) {
      itemsByKey.set(getMediaKey(item), item);
    }
    const resolved: MediaItem[] = [];
    for (const entry of entries) {
      const base = itemsByKey.get(entry.key) || entry.mediaSnapshot;
      if (!base) continue;
      resolved.push(
        base.media_type === 'tv' && entry.season && entry.episode
          ? { ...base, initialSeason: entry.season, initialEpisode: entry.episode }
          : base
      );
      if (resolved.length >= 20) break;
    }
    return resolved;
  }, [watchProgressMap, viewItems, watchHistory]);
  const trailerItems = useMemo(() => {
    const itemsByKey = new Map(viewItems.map((item) => [getMediaKey(item), item]));
    return trailerHistory
      .map((item) => itemsByKey.get(getMediaKey(item)) || item);
  }, [viewItems, trailerHistory]);
  const myListItems = useMemo(
    () => viewItems.filter((item) => isInWatchlist(item.id) || isInWatchlist(item.tmdbId)),
    [viewItems, isInWatchlist]
  );

  // Core cinema/TV genre options without obscure micro-tags
  const allGenres = useMemo(() => {
    const present = new Set<string>();
    viewItems.forEach((item) => item.genres.forEach((g) => present.add(g)));
    const curated = CLEAN_CATALOG_GENRES.filter((genre) => present.has(genre));
    if (curated.length > 0) {
      return ['All', ...curated];
    }
    return ['All', ...Array.from(present).sort().slice(0, 14)];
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
    } else if (activeTab === '4k') {
      const preferred4K = buildNewIn4KItems(result);
      const preferredKeys = new Set(preferred4K.map(getMediaKey));
      const extra4K = result.filter(
        (item) =>
          !preferredKeys.has(getMediaKey(item)) &&
          !item.isLive &&
          (item.badge === '4K UHD' || item.match_score >= 94 || item.vote_average >= 7.6)
      );
      result = [...preferred4K, ...extra4K];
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
      result = result.filter((item) => matchesOttPlatform(item, selectedOttPlatformId));
    }

    if (selectedYearFilter !== 'all') {
      result = result.filter(
        (item) =>
          (item.release_date || item.first_air_date || '').slice(0, 4) === selectedYearFilter
      );
    }

    if (activeTab === 'nextpage' && discoverTypeFilter !== 'all') {
      result = result.filter((item) => item.media_type === discoverTypeFilter);
    }

    if (activeTab === 'movies' || activeTab === 'tv' || activeTab === '4k' || activeTab === 'nextpage') {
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
    discoverTypeFilter,
    isInWatchlist,
    selectedOttPlatformId
  ]);

  const selectedOttPlatform = useMemo(() => {
    return getOttPlatformById(selectedOttPlatformId || undefined);
  }, [selectedOttPlatformId]);

  const ottShowcaseItems = useMemo(() => {
    if (!selectedOttPlatformId) return [];
    const filtered = viewItems.filter((item) => {
      if (item.isLive) return false;
      if (!matchesOttPlatform(item, selectedOttPlatformId)) return false;
      if (ottTypeFilter !== 'all' && item.media_type !== ottTypeFilter) return false;
      return true;
    });
    return sortOttShowcaseItems(filtered, selectedOttPlatformId);
  }, [viewItems, selectedOttPlatformId, ottTypeFilter]);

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
      return (
        viewItems.find(
          (i) =>
            i.category === 'kdrama' &&
            i.backdrop_path &&
            !i.genres.includes('Reality') &&
            (i.match_score >= 95 || i.vote_average >= 8.1)
        ) ||
        viewItems.find((i) => i.category === 'kdrama' && i.backdrop_path && !i.genres.includes('Reality')) ||
        viewItems.find((i) => i.category === 'kdrama' && i.backdrop_path) ||
        heroItem
      );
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

  // Recommendations for modal & watch sidebar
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

  const playerSimilarItems = useMemo(() => {
    if (!selectedMediaForPlay) return [];
    const targetGenres = selectedMediaForPlay.genres || [];
    const matched = viewItems.filter(
      (i) =>
        getMediaKey(i) !== getMediaKey(selectedMediaForPlay) &&
        !i.isLive &&
        !isComingSoonMedia(i) &&
        i.genres.some((g) => targetGenres.includes(g))
    );
    if (matched.length >= 10) return matched.slice(0, 12);
    const seenKeys = new Set(matched.map(getMediaKey));
    const extras = viewItems.filter(
      (i) =>
        getMediaKey(i) !== getMediaKey(selectedMediaForPlay) &&
        !seenKeys.has(getMediaKey(i)) &&
        !i.isLive &&
        !isComingSoonMedia(i) &&
        i.media_type === selectedMediaForPlay.media_type
    );
    return [...matched, ...extras].slice(0, 12);
  }, [selectedMediaForPlay, viewItems]);

  // Filtered search results (supporting live query + clean genre/type/sort filters)
  const filteredSearchResults = useMemo(() => {
    const sourceItems = searchQuery.trim()
      ? searchResults
      : viewItems.filter((item) => !item.isLive && item.catalogStatus !== 'coming-soon');
    return filterAndSortSearchItems(sourceItems, {
      query: searchQuery,
      typeFilter: searchTypeFilter,
      genreFilter: searchGenreFilter,
      sort: searchSort
    });
  }, [searchResults, viewItems, searchQuery, searchTypeFilter, searchGenreFilter, searchSort]);

  const browseStudioShelf = useMemo(
    () => buildBrowseStudioShelf(viewItems),
    [viewItems]
  );

  const searchTrendingItems = useMemo(
    () =>
      viewItems
        .filter((item) => !item.isLive && item.catalogStatus !== 'coming-soon' && item.backdrop_path)
        .sort((a, b) => getPopularityRank(b) - getPopularityRank(a))
        .slice(0, 16),
    [viewItems]
  );

  const studioFilteredItems = useMemo(() => {
    if (!selectedStudio) return [];
    return getStudioItems(viewItems, selectedStudio);
  }, [viewItems, selectedStudio]);

  const homeCategories = useMemo(() => {
    const top10Meta = visibleCategories.find((category) => category.id === 'top_10');
    const top10Items = buildDailyTop10(viewItems, recommendationMarket.code);
    const regionalItems =
      recommendationMarket.code === 'PK'
        ? buildLegitPakistanTrending(viewItems)
        : viewItems
            .filter(
              (item) =>
                item.recommendationMarkets?.includes(recommendationMarket.code) &&
                !item.isLive &&
                !isComingSoonMedia(item)
            )
            .sort((left, right) => getPopularityRank(right) - getPopularityRank(left))
            .slice(0, 48);
    const popularMovies = buildModernPopularMovies(viewItems);
    const topRatedSeries = buildTopRatedModernSeries(viewItems);
    const newReleases = buildNewReleasesItems(viewItems);
    const newIn4K = buildNewIn4KItems(viewItems);
    const newEpisodes = viewItems.filter((item) => item.catalogStatus === 'new-episode' && !item.isLive);
    const christmasClassics = viewItems.filter((item) => item.genres.some((g) => g === 'Family' || g === 'Fantasy')).slice(0, 32);
    const hiddenGems = viewItems.filter((item) => item.vote_average >= 7.0 && item.vote_count < 600 && !item.isLive).slice(0, 32);
    const criticallyAcclaimed = viewItems.filter((item) => item.vote_average >= 8.0 && !item.isLive).slice(0, 32);
    const actionSeries = viewItems.filter((item) => item.media_type === 'tv' && item.genres.includes('Action') && !item.isLive).slice(0, 32);
    const sciFiSeries = viewItems.filter((item) => item.media_type === 'tv' && item.genres.includes('Sci-Fi') && !item.isLive).slice(0, 32);
    const romanticMovies = viewItems.filter((item) => item.media_type === 'movie' && item.genres.includes('Romance') && !item.isLive).slice(0, 32);
    const horrorMovies = viewItems.filter((item) => item.media_type === 'movie' && item.genres.includes('Horror') && !item.isLive).slice(0, 32);
    const comedyMovies = viewItems.filter((item) => item.media_type === 'movie' && item.genres.includes('Comedy') && !item.isLive).slice(0, 32);
    const animeMovies = viewItems.filter((item) => item.category === 'anime' || item.genres.includes('Anime')).slice(0, 32);
    const koreanDramas = viewItems.filter((item) => item.category === 'kdrama' || item.genres.includes('K-Drama')).slice(0, 32);

    return [
      ...(top10Items.length > 0
        ? [{
            id: 'top_10',
            isTop10: true,
            subtitle: top10Meta?.subtitle || 'Ranked by live daily charts',
            title:
              recommendationMarket.code === 'GLOBAL'
                ? 'Top 10 Today'
                : `Top 10 in ${recommendationMarket.name} today`,
            items: top10Items
          }]
        : []),
      ...(regionalItems.length > 0
        ? [{
            id: 'regional_recommendations',
            title: `Popular in ${recommendationMarket.name}`,
            subtitle:
              recommendationMarket.code === 'PK'
                ? 'Trending Pakistani dramas, blockbusters & regional favorites'
                : 'Stories from your region, ranked by popularity',
            items: regionalItems
          }]
        : []),
      ...(christmasClassics.length > 0
        ? [{ id: 'christmas_classics', title: 'Christmas classics', items: christmasClassics }]
        : []),
      {
        id: 'new_releases',
        title: 'New this week',
        items: newReleases
      },
      ...(newIn4K.length > 0
        ? [{ id: 'new_in_4k', title: 'New in 4K', items: newIn4K }]
        : []),
      ...(newEpisodes.length > 0
        ? [{ id: 'new_episodes', title: 'New episodes', items: newEpisodes }]
        : []),
      {
        id: 'popular_movies',
        title: 'Popular movies',
        items: popularMovies
      },
      {
        id: 'top_rated_series',
        title: 'Top rated series',
        items: topRatedSeries
      },
      ...(hiddenGems.length > 0
        ? [{ id: 'hidden_gems', title: 'Hidden gems', items: hiddenGems }]
        : []),
      ...(criticallyAcclaimed.length > 0
        ? [{ id: 'critically_acclaimed', title: 'Critically acclaimed', items: criticallyAcclaimed }]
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
      ...(animeMovies.length > 0
        ? [{ id: 'anime_movies', title: 'Anime Movies', items: animeMovies }]
        : []),
      ...(koreanDramas.length > 0
        ? [{ id: 'korean_dramas', title: 'Korean Dramas', items: koreanDramas }]
        : [])
    ];
  }, [visibleCategories, viewItems, recommendationMarket]);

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

  // Trigger real OS notifications when new movies, series, episodes, anime, or K-Dramas arrive
  useEffect(() => {
    const releaseCandidates = [
      ...catalogUpdateItems.filter((item) => item.catalogStatus === 'new-episode'),
      ...viewItems.filter((item) => item.category === 'kdrama' || item.category === 'anime').slice(0, 4)
    ];
    if (releaseCandidates.length > 0) {
      void notifyNewReleases(releaseCandidates);
    }
  }, [catalogUpdateItems, viewItems]);

  const activeBackgroundDownloads = useMemo(
    () => offlineRecords.filter((r) => r.status === 'downloading'),
    [offlineRecords]
  );
  const readyDownloadsCount = useMemo(
    () => offlineRecords.filter((r) => r.status === 'ready').length,
    [offlineRecords]
  );

  const newIn4KItems = useMemo(
    () => buildNewIn4KItems(viewItems),
    [viewItems]
  );

  // Idle-prewarm first-fold hero & primary shelf artwork for instant visual pop
  useEffect(() => {
    if (viewItems.length === 0) return;
    const warmQueue: string[] = [];
    if (heroItem) {
      const heroUrl = getOptimizedImageUrl(heroItem.backdrop_path || heroItem.poster_path, 'original');
      if (heroUrl) warmQueue.push(heroUrl);
    }
    for (const item of [...newIn4KItems.slice(0, 6), ...viewItems.slice(0, 8)]) {
      const url = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w1280');
      if (url && !warmQueue.includes(url)) warmQueue.push(url);
      if (warmQueue.length >= 14) break;
    }
    const runWarm = () => {
      for (const u of warmQueue) cacheImageUrlForInstantLoad(u);
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = window.requestIdleCallback(runWarm, { timeout: 1200 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = globalThis.setTimeout(runWarm, 250);
    return () => globalThis.clearTimeout(timer);
  }, [heroItem, newIn4KItems, viewItems]);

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
    setVisibleGridCount(60);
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
    setSelectedMediaForPlay(null);
    setSelectedMediaForDetail(null);
    setActiveTab(tab);
    setSearchQuery('');
    setSearchTypeFilter('all');
    setSelectedGenreFilter('All');
    setSubHubFilter('All');
    setSelectedLetterFilter('ALL');
    setSelectedYearFilter('all');
    setBrowseSort('popular');
    setDiscoverTypeFilter('all');
    setSelectedStudio(null);
    setSelectedOttPlatformId(null);
    setOttTypeFilter('all');
    setIsSearchOpen(false);
    window.scrollTo(0, 0);
  }, [setSearchQuery]);

  const handleOpenSearch = useCallback(() => {
    setSelectedMediaForPlay(null);
    setSelectedMediaForDetail(null);
    setIsSearchOpen(true);
    setIsSearchInputVisible(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCloseSearch = useCallback(() => {
    setIsSearchOpen(false);
    setIsSearchInputVisible(false);
    setSearchQuery('');
  }, [setSearchQuery]);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    setSearchTypeFilter('all');
    setSearchGenreFilter('Any genre');
    setSearchSort('relevance');
    setIsSearchOpen(false);
  }, [setSearchQuery]);

  const handleSelectStudio = useCallback((studio: StudioMetadata) => {
    setSelectedOttPlatformId(null);
    setOttTypeFilter('all');
    setSelectedStudio(studio);
    setActiveTab('home');
    setIsSearchOpen(false);
    setSearchQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setSearchQuery]);

  const hasHomeTop10 = useMemo(
    () => homeCategories.some((category) => category.isTop10 && category.items.length > 0),
    [homeCategories]
  );

  const moviesTop10Items = useMemo(
    () =>
      buildDailyTop10(
        viewItems.filter((item) => item.media_type === 'movie' && !item.isLive && !isComingSoonMedia(item)),
        recommendationMarket.code
      ),
    [viewItems, recommendationMarket.code]
  );

  const seriesTop10Items = useMemo(
    () =>
      buildDailyTop10(
        viewItems.filter((item) => item.media_type === 'tv' && !item.isLive && !isComingSoonMedia(item)),
        recommendationMarket.code
      ),
    [viewItems, recommendationMarket.code]
  );

  const moviesCategories = useMemo(() => {
    const movieItems = viewItems.filter(
      (item) => item.media_type === 'movie' && !item.isLive && !isComingSoonMedia(item)
    );
    const top10 = moviesTop10Items;
    const trending = movieItems
      .slice()
      .sort((a, b) => getPopularityRank(b) - getPopularityRank(a))
      .slice(0, 32);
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
    const action = movieItems
      .filter((item) => item.genres.some((g) => g === 'Action' || g === 'Adventure'))
      .slice(0, 32);
    const comedy = movieItems
      .filter((item) => item.genres.some((g) => g === 'Comedy' || g === 'Family' || g === 'Animation'))
      .slice(0, 32);
    const sciFi = movieItems
      .filter((item) => item.genres.some((g) => g === 'Sci-Fi' || g === 'Thriller' || g === 'Mystery'))
      .slice(0, 32);

    return [
      ...(top10.length > 0
        ? [{
            id: 'top_10_movies',
            isTop10: true,
            title: 'Top 10 movies today',
            items: top10
          }]
        : []),
      { id: 'movies_trending', title: 'Trending this week', items: trending },
      { id: 'movies_cinemas', title: 'In cinemas', items: inCinemas },
      { id: 'movies_top_rated', title: 'Top rated', items: topRated },
      { id: 'movies_action', title: 'Action & Adventure', items: action },
      { id: 'movies_comedy', title: 'Comedy & Family', items: comedy },
      { id: 'movies_scifi', title: 'Sci-Fi & Thriller', items: sciFi }
    ];
  }, [viewItems, moviesTop10Items]);

  const seriesCategories = useMemo(() => {
    const tvItems = viewItems.filter(
      (item) => item.media_type === 'tv' && !item.isLive && !isComingSoonMedia(item)
    );
    const top10 = seriesTop10Items;
    const trending = tvItems
      .slice()
      .sort((a, b) => getPopularityRank(b) - getPopularityRank(a))
      .slice(0, 32);
    const topRated = tvItems
      .filter((item) => item.vote_average >= 7.2)
      .sort((a, b) => b.vote_average - a.vote_average)
      .slice(0, 32);
    const drama = tvItems
      .filter((item) => item.genres.some((g) => g === 'Drama' || g === 'Mystery'))
      .slice(0, 32);
    const comedy = tvItems
      .filter((item) => item.genres.some((g) => g === 'Comedy' || g === 'Animation'))
      .slice(0, 32);
    const sciFi = tvItems
      .filter((item) => item.genres.some((g) => g === 'Sci-Fi' || g === 'Fantasy'))
      .slice(0, 32);
    const action = tvItems
      .filter((item) => item.genres.some((g) => g === 'Action' || g === 'Adventure'))
      .slice(0, 32);

    return [
      ...(top10.length > 0
        ? [{
            id: 'top_10_series',
            isTop10: true,
            title: 'Top 10 series today',
            items: top10
          }]
        : []),
      { id: 'series_trending', title: 'Trending this week', items: trending },
      { id: 'series_top_rated', title: 'Top rated series', items: topRated },
      { id: 'series_drama', title: 'Drama & Mystery', items: drama },
      { id: 'series_comedy', title: 'Comedy & Animation', items: comedy },
      { id: 'series_scifi', title: 'Sci-Fi & Fantasy', items: sciFi },
      { id: 'series_action', title: 'Action & Adventure', items: action }
    ];
  }, [viewItems, seriesTop10Items]);

  return (
    <div
      className={`nova-theme min-h-screen w-full overflow-x-hidden bg-[#070707] text-white font-sans selection:bg-white selection:text-[#080808] flex flex-col ${
        ambienceGlow ? 'flix-ambience-on' : ''
      }`}
    >
      {/* Shared SweetFox Top 10 notch clipPath */}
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
        isSearchOpen={isSearchOpen || Boolean(searchQuery.trim())}
        onOpenSearch={handleOpenSearch}
        onCloseSearch={handleCloseSearch}
        watchlistCount={watchlist.length}
        downloadsCount={readyDownloadsCount}
        onPlayMedia={(item) => {
          setSelectedMediaForDetail(null);
          handlePlayMedia(item);
        }}
        onShowDetails={(item) => {
          setSelectedMediaForPlay(null);
          setSelectedMediaForDetail(item);
        }}
        recentItems={catalogUpdateItems}
        onOpenOttModal={() => {
          setSelectedMediaForPlay(null);
          setSelectedMediaForDetail(null);
          setIsOttModalOpen(true);
        }}
        onOpenSettings={() => {
          setSelectedMediaForPlay(null);
          setSelectedMediaForDetail(null);
          setIsSettingsOpen(true);
        }}
        selectedOttPlatform={selectedOttPlatform?.name || null}
      />

      {/* Main Streaming View */}
      <main className="flix-content flex-1 pb-16">
        {/* SweetFox 1:1 Search Experience */}
        {isSearchOpen || searchQuery.trim() ? (
          <SearchExperience
            searchQuery={searchQuery}
            onSearchChange={(q) => {
              setSearchQuery(q);
              setIsSearchOpen(true);
            }}
            isSearchInputVisible={isSearchInputVisible}
            onRequestShowInput={() => setIsSearchInputVisible(true)}
            onSubmitSearch={() => {
              if (searchQuery.trim()) {
                setRecentSearches((prev) => addRecentSearchTerm(prev, searchQuery));
              }
              setIsSearchInputVisible(false);
            }}
            onClearSearch={handleClearSearch}
            typeFilter={searchTypeFilter}
            onTypeFilterChange={(t) => setSearchTypeFilter(t)}
            sortMode={searchSort}
            onSortModeChange={setSearchSort}
            genreFilter={searchGenreFilter}
            onGenreFilterChange={setSearchGenreFilter}
            recentSearches={recentSearches}
            onSelectRecentSearch={(term) => {
              setSearchQuery(term);
              setIsSearchOpen(true);
              setIsSearchInputVisible(true);
            }}
            onClearRecentSearches={() => setRecentSearches([])}
            filteredResults={filteredSearchResults}
            totalRawCount={searchResults.length}
            trendingItems={searchTrendingItems}
            visibleGridCount={visibleGridCount}
            onPlay={(item) => {
              if (searchQuery.trim()) {
                setRecentSearches((prev) => addRecentSearchTerm(prev, searchQuery));
              }
              handlePlayMedia(item);
            }}
            onMoreInfo={(item) => {
              if (searchQuery.trim()) {
                setRecentSearches((prev) => addRecentSearchTerm(prev, searchQuery));
              }
              setSelectedMediaForDetail(item);
            }}
            isInWatchlist={isInWatchlist}
            onToggleWatchlist={handleWatchlistToggle}
            isLiked={isLiked}
            onToggleLike={handleLikeToggle}
            onShare={handleOpenShare}
          />
        ) : selectedStudio && activeTab === 'home' ? (
          <section className="flix-page-gutter pt-28 sm:pt-32 pb-16">
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
              <div className="flex items-center gap-3.5 min-w-0">
                <span
                  className="inline-flex h-12 min-w-[3.5rem] shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-[#141418] px-3.5 text-sm font-black tracking-tight text-white shadow-lg"
                >
                  {selectedStudio.badge}
                </span>
                <div className="min-w-0">
                  <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                    {selectedStudio.name}
                  </h1>
                  <p className="text-xs sm:text-sm text-white/55 mt-0.5">
                    {studioFilteredItems.length.toLocaleString()} {studioFilteredItems.length === 1 ? 'title' : 'titles'} available
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudio(null)}
                className="rounded-full border border-white/15 bg-[#151518] px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                Clear Studio Filter
              </button>
            </div>
            <div className="flix-grid grid gap-x-[18px] gap-y-7">
              {studioFilteredItems.slice(0, visibleGridCount).map((item, idx) => (
                <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                  <MediaCard
                    media={item}
                    layout="grid"
                    eager={idx < 12}
                    onPlay={handlePlayMedia}
                    onMoreInfo={setSelectedMediaForDetail}
                    isWatchlisted={isInWatchlist(item.id)}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked(item.id)}
                    onToggleLike={handleLikeToggle}
                    onShare={handleOpenShare}
                  />
                </div>
              ))}
            </div>
          </section>
        ) : selectedOttPlatform && activeTab === 'home' ? (
          <section
            data-testid="ott-showcase-view"
            className="flix-page-gutter pt-32 sm:pt-36 lg:pt-28 pb-16"
          >
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
              <div className="flex items-center gap-4 min-w-0">
                <ServiceBrandLogo platform={selectedOttPlatform} size="md" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                      {selectedOttPlatform.name}
                    </h1>
                    <span className="text-[11px] bg-white/10 border border-white/15 text-white/90 font-semibold px-2.5 py-0.5 rounded-full">
                      {ottShowcaseItems.length.toLocaleString()}{' '}
                      {ottShowcaseItems.length === 1 ? 'title' : 'titles'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-white/55 mt-1">
                    {selectedOttPlatform.tagline}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="tablist"
                  aria-label="Filter service titles"
                  className="inline-flex h-9 items-center rounded-full border border-white/12 bg-[#151518] p-0.5"
                >
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'movie', label: 'Movies' },
                    { id: 'tv', label: 'Series' }
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      role="tab"
                      aria-selected={ottTypeFilter === chip.id}
                      onClick={() => setOttTypeFilter(chip.id as typeof ottTypeFilter)}
                      className={`h-full rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                        ottTypeFilter === chip.id
                          ? 'bg-white text-[#0b0b0d] font-bold shadow-sm'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setIsOttModalOpen(true)}
                  className="rounded-full border border-white/15 bg-[#151518] px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
                >
                  Switch Service
                </button>
                <button
                  type="button"
                  data-testid="clear-ott-showcase"
                  onClick={() => {
                    setSelectedOttPlatformId(null);
                    setOttTypeFilter('all');
                  }}
                  className="rounded-full bg-white hover:bg-[#e8e8ea] px-4 py-2 text-xs font-bold text-[#0b0b0d] transition-colors cursor-pointer shadow-sm"
                >
                  Clear Service
                </button>
              </div>
            </div>
            {ottShowcaseItems.length > 0 ? (
              <div className="flix-grid grid gap-x-[18px] gap-y-7">
                {ottShowcaseItems.slice(0, visibleGridCount).map((item, idx) => (
                  <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                    <MediaCard
                      media={item}
                      layout="grid"
                      eager={idx < 12}
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isWatchlisted={isInWatchlist(item.id)}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked(item.id)}
                      onToggleLike={handleLikeToggle}
                      onShare={handleOpenShare}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-white/10 bg-[#141418] px-5 py-10 text-center text-sm text-white/55">
                No titles found for {selectedOttPlatform.name} with this filter.
              </p>
            )}
          </section>
        ) : activeTab === 'downloads' ? (
          <DownloadsView
            onPlayMedia={handlePlayMedia}
            onSelectTab={handleSelectTab}
            onNotify={addToast}
          />
        ) : activeTab === 'myflix' ? (
          <div className="max-w-[1600px] mx-auto flix-myflix-page pt-28 sm:pt-32 xl:pt-24 pb-16">
            <div className="flix-page-gutter flix-page-heading pb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-white/75">
                  <span className="inline-grid h-5 w-5 place-items-center rounded bg-white text-[11px] font-black text-[#0b0b0d]">S</span>
                  <span>Your activity</span>
                </div>
                <h1 className="flix-display text-3xl sm:text-5xl font-extrabold text-white mt-2">My Stardusty</h1>
                <p className="text-sm text-white/55 mt-1">
                  Your viewing activity, saved titles, and offline downloads stay on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectTab('downloads')}
                className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#151518] px-4 py-2 text-xs font-bold text-white hover:bg-white/15 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-white/80" />
                <span>Offline Downloads ({readyDownloadsCount})</span>
              </button>
            </div>
            {[
              {
                title: 'Continue Watching',
                subtitle: 'Resume where you left off',
                items: continueWatchingItems.length > 0 ? continueWatchingItems : historyItems.slice(0, 12)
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
                    progressMap={watchProgressMap}
                    eager={idx < 2}
                    onPlay={handlePlayMedia}
                    onMoreInfo={setSelectedMediaForDetail}
                    isInWatchlist={isInWatchlist}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked}
                    onToggleLike={handleLikeToggle}
                    onShare={handleOpenShare}
                  />
                ) : (
                  <div className="flix-page-gutter flix-empty-section">
                    <h2 className="text-base sm:text-lg font-bold text-white">{section.title}</h2>
                    <p className="text-xs text-white/50 mt-0.5">{section.subtitle}</p>
                    <p className="text-sm text-white/65 mt-3 rounded-xl border border-white/10 bg-[#141418] px-4 py-5">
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
                <Heart className="w-6 h-6 text-white fill-current" />
                <span>My List</span>
              </h1>
              <p className="text-xs sm:text-sm text-white/55 mt-1">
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
                <div className="w-16 h-16 rounded-full bg-[#151518] border border-white/12 flex items-center justify-center mx-auto text-white/75">
                  <Heart className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-white">Your list is currently empty</h3>
                <p className="text-xs text-white/55">
                  Add movies, series, anime, Bollywood, and dramas to your list to easily watch them later.
                </p>
                <button
                  onClick={() => setActiveTab('home')}
                  className="px-6 py-2.5 bg-white hover:bg-[#e8e8ea] text-[#0b0b0d] font-bold text-xs rounded-full transition-all cursor-pointer"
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
                <Film className="w-6 h-6 text-white/80" />
                <span>A to Z Complete Catalog Explorer</span>
              </h1>
              <p className="text-xs sm:text-sm text-white/55">
                Browse titles alphabetically ({tabFilteredItems.length} shown)
              </p>

              {/* Alphabet Letter Filter */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2 font-mono text-xs">
                <span className="text-white/55 text-xs font-sans mr-1 shrink-0">Letter:</span>
                {ALPHABET.map((char) => (
                  <button
                    key={char}
                    onClick={() => setSelectedLetterFilter(char)}
                    data-testid={`atoz-letter-${char}`}
                    className={`w-7 h-7 rounded-[6px] flex items-center justify-center font-bold transition-colors cursor-pointer shrink-0 ${
                      selectedLetterFilter === char
                        ? 'bg-white text-[#0b0b0d]'
                        : 'bg-[#151518] text-white/60 hover:text-white hover:bg-[#222229]'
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
                  className="px-6 py-2.5 rounded-full bg-[#151518] hover:bg-[#202026] border border-white/14 hover:border-white/30 text-xs font-semibold text-white transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-white/80" />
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
            {/* Cinematic Hero Banner (shown on Home, Movies, Series, and Category Hubs — hidden on 4K & Discover) */}
            {activeTab !== 'nextpage' && activeTab !== '4k' && (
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
              activeTab !== '4k' &&
              activeTab !== 'nextpage' && (
              <div className="flix-page-gutter pt-6 pb-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2">
                      {activeTab === 'bollywood' && 'Bollywood & Hindi Cinema'}
                      {activeTab === 'sports' && (
                        <>
                          <Trophy className="w-5 h-5 text-white/80" />
                          <span>Sports & Championship Documentaries</span>
                        </>
                      )}
                      {activeTab === 'anime' && (
                        <>
                          <Flame className="w-5 h-5 text-white/80" />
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
                        className={`text-xs px-3.5 py-2 rounded-full whitespace-nowrap transition-all cursor-pointer shrink-0 border ${
                          selectedGenreFilter === genre
                            ? 'border-white bg-white text-[#0b0b0d] font-bold'
                            : 'border-white/12 bg-[#151518] text-white/80 hover:border-white/30 hover:text-white'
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
                        className={`text-xs px-4 py-1.5 rounded-full whitespace-nowrap transition-all cursor-pointer shrink-0 border ${
                          subHubFilter === chip.id
                            ? 'border-white bg-white text-[#0b0b0d] font-bold'
                            : 'border-white/12 bg-[#151518] text-white/80 hover:text-white hover:border-white/30'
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
            <div
              className={
                activeTab === 'home'
                  ? `flix-home-feed relative z-20${hasHomeTop10 ? ' has-top10-hero' : ''}${
                      hasHomeTop10 && isTop10Collapsed ? ' is-top10-collapsed' : ''
                    }`
                  : (activeTab === 'movies' && moviesTop10Items.length > 0) ||
                      (activeTab === 'tv' && seriesTop10Items.length > 0)
                    ? `flix-home-feed relative z-20 has-top10-hero${
                        isTop10Collapsed ? ' is-top10-collapsed' : ''
                      }`
                    : 'relative z-20'
              }
            >
              {activeTab === 'home' ? (
                <>
                  {homeCategories.map((category, idx) => (
                    <React.Fragment key={category.id}>
                      {category.isTop10 ? (
                        <div className="relative">
                          <div
                            className={
                              isTop10Collapsed
                                ? 'max-h-0 overflow-hidden opacity-0 pointer-events-none transition-all duration-300'
                                : 'transition-all duration-300'
                            }
                          >
                            <MediaRow
                              title={category.title}
                              subtitle={category.subtitle}
                              items={category.items}
                              isTop10
                              eager={idx === 0}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                              onShare={handleOpenShare}
                            />
                          </div>
                          <div className="kh-toggle-wrap flex justify-center mt-2">
                            <button
                              type="button"
                              onClick={() => setIsTop10Collapsed((c) => !c)}
                              aria-label={isTop10Collapsed ? 'Show Top 10 row' : 'Hide Top 10 row'}
                              aria-expanded={!isTop10Collapsed}
                              className="kh-toggle"
                            >
                              <ChevronDown
                                className={`h-5 w-5 transition-transform duration-300 ${
                                  isTop10Collapsed ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <MediaRow
                          title={category.title}
                          subtitle={category.subtitle}
                          items={category.items}
                          isTop10={false}
                          eager={idx === 0}
                          onSeeAll={
                            category.id === 'popular_movies'
                              ? () => setActiveTab('movies')
                              : category.id === 'top_rated_series'
                                ? () => setActiveTab('tv')
                                : category.id === 'asian_drama'
                                  ? () => setActiveTab('kdrama')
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
                          onShare={handleOpenShare}
                        />
                      )}

                      {idx === 0 && (
                        <div id="flix-home-shelves-start" className="scroll-mt-24">
                          {continueWatchingItems.length > 0 && (
                            <MediaRow
                              title="Continue Watching"
                              subtitle="Resume right where you left off"
                              sectionTestId="continue-watching-row"
                              items={continueWatchingItems}
                              progressMap={watchProgressMap}
                              eager
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                              onShare={handleOpenShare}
                            />
                          )}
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
                              onShare={handleOpenShare}
                            />
                          )}
                        </div>
                      )}
                      {idx === 1 && (
                        <section className="flix-service-row mt-11" data-testid="browse-by-service-section">
                          <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
                            <h2 className="flix-row-title truncate text-white">Browse by OTT Platforms</h2>
                            <button
                              type="button"
                              onClick={() => setIsOttModalOpen(true)}
                              className="flix-see-all cursor-pointer"
                            >
                              View all
                            </button>
                          </div>
                          <div className="flix-row-track flex items-stretch overflow-x-auto overscroll-x-contain no-scrollbar py-1">
                            {OTT_PLATFORMS.slice(0, 10).map((platform) => {
                              const isSelected = selectedOttPlatformId === platform.id;
                              return (
                                <button
                                  key={platform.id}
                                  type="button"
                                  data-testid={`service-tile-${platform.id}`}
                                  onClick={() => {
                                    setSelectedStudio(null);
                                    setActiveTab('home');
                                    setOttTypeFilter('all');
                                    setSelectedOttPlatformId(platform.id);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className={`group relative flex-none w-[220px] sm:w-[252px] aspect-[16/10] rounded-2xl border p-4 flex flex-col justify-between text-left transition-all cursor-pointer overflow-hidden ${
                                    isSelected
                                      ? 'border-white/75 bg-[#1c1c22]'
                                      : 'border-white/10 bg-[#141418] hover:border-white/30 hover:bg-[#1a1a20]'
                                  }`}
                                >
                                  <div className="flex flex-1 items-center justify-center">
                                    <ServiceBrandLogo
                                      platform={platform}
                                      size="md"
                                      className="transition-transform duration-200 group-hover:scale-105"
                                    />
                                  </div>
                                  <div className="flex items-center justify-between text-xs font-semibold text-white/80 group-hover:text-white">
                                    <span className="truncate">{platform.name}</span>
                                    <ArrowUpRight className="h-3.5 w-3.5 text-white/60 group-hover:text-white shrink-0" />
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
                              show4KBadges
                              sectionClassName="flix-extra-row"
                              onSeeAll={() => handleSelectTab('4k')}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                            />
                          )}
                        </>
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex items-center justify-center px-4 mt-10">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('nextpage')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#151518] px-7 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.65)] cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4 text-white/80" />
                      Discover
                    </button>
                  </div>
                </>
              ) : activeTab === 'movies' ? (
                <>
                  {moviesCategories.map((category, idx) => (
                    <React.Fragment key={category.id}>
                      {category.isTop10 ? (
                        <div className="relative">
                          <div
                            className={
                              isTop10Collapsed
                                ? 'max-h-0 overflow-hidden opacity-0 pointer-events-none transition-all duration-300'
                                : 'transition-all duration-300'
                            }
                          >
                            <MediaRow
                              title={category.title}
                              items={category.items}
                              isTop10
                              eager={idx === 0}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                              onShare={handleOpenShare}
                            />
                          </div>
                          <div className="kh-toggle-wrap flex justify-center mt-2">
                            <button
                              type="button"
                              onClick={() => setIsTop10Collapsed((c) => !c)}
                              aria-label={isTop10Collapsed ? 'Show Top 10 row' : 'Hide Top 10 row'}
                              aria-expanded={!isTop10Collapsed}
                              className="kh-toggle"
                            >
                              <ChevronDown
                                className={`h-5 w-5 transition-transform duration-300 ${
                                  isTop10Collapsed ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <MediaRow
                          title={category.title}
                          items={category.items}
                          isTop10={false}
                          eager={idx === 1}
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isInWatchlist={isInWatchlist}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked}
                          onToggleLike={handleLikeToggle}
                          onShare={handleOpenShare}
                        />
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex items-center justify-center px-4 mt-10">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('4k')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#151518] px-7 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.65)] cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4 text-white/80" />
                      Explore 4K
                    </button>
                  </div>
                </>
              ) : activeTab === 'tv' ? (
                <>
                  {seriesCategories.map((category, idx) => (
                    <React.Fragment key={category.id}>
                      {category.isTop10 ? (
                        <div className="relative">
                          <div
                            className={
                              isTop10Collapsed
                                ? 'max-h-0 overflow-hidden opacity-0 pointer-events-none transition-all duration-300'
                                : 'transition-all duration-300'
                            }
                          >
                            <MediaRow
                              title={category.title}
                              items={category.items}
                              isTop10
                              eager={idx === 0}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                              onShare={handleOpenShare}
                            />
                          </div>
                          <div className="kh-toggle-wrap flex justify-center mt-2">
                            <button
                              type="button"
                              onClick={() => setIsTop10Collapsed((c) => !c)}
                              aria-label={isTop10Collapsed ? 'Show Top 10 row' : 'Hide Top 10 row'}
                              aria-expanded={!isTop10Collapsed}
                              className="kh-toggle"
                            >
                              <ChevronDown
                                className={`h-5 w-5 transition-transform duration-300 ${
                                  isTop10Collapsed ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <MediaRow
                          title={category.title}
                          items={category.items}
                          isTop10={false}
                          eager={idx === 1}
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isInWatchlist={isInWatchlist}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked}
                          onToggleLike={handleLikeToggle}
                          onShare={handleOpenShare}
                        />
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex items-center justify-center px-4 mt-10">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('4k')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#151518] px-7 py-3 text-sm font-semibold text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.65)] cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4 text-white/80" />
                      Explore 4K
                    </button>
                  </div>
                </>
              ) : activeTab === '4k' || activeTab === 'nextpage' ? (
                <section className="flix-page-gutter pb-12 pt-28 sm:pt-32">
                  <div className="flix-catalog-header mb-8">
                    <div className="flix-catalog-heading">
                      <h1 className="flix-display text-white">
                        {activeTab === 'nextpage' ? 'Discover' : '4K'}
                      </h1>
                      {activeTab !== 'nextpage' && (
                        <p className="flix-catalog-count">
                          {tabFilteredItems.length.toLocaleString()} titles to explore
                        </p>
                      )}
                    </div>
                    {activeTab === 'nextpage' ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <FilterDropdownPill
                          label="Sort"
                          value={browseSort}
                          options={[
                            { value: 'popular', label: 'Popular' },
                            { value: 'newest', label: 'Newest' },
                            { value: 'recent', label: 'Recently Added' }
                          ]}
                          onChange={(v) => setBrowseSort(v as typeof browseSort)}
                        />
                        <FilterDropdownPill
                          label="Type"
                          value={discoverTypeFilter}
                          options={[
                            { value: 'all', label: 'All types' },
                            { value: 'movie', label: 'Movies' },
                            { value: 'tv', label: 'Series' }
                          ]}
                          onChange={(v) => setDiscoverTypeFilter(v as typeof discoverTypeFilter)}
                        />
                        <FilterDropdownPill
                          label="Genre"
                          value={selectedGenreFilter}
                          options={allGenres.map((g) => ({
                            value: g,
                            label: g === 'All' ? 'All genres' : g
                          }))}
                          onChange={setSelectedGenreFilter}
                        />
                        <FilterDropdownPill
                          label="Year"
                          value={selectedYearFilter}
                          options={[
                            { value: 'all', label: 'All years' },
                            ...availableYears.map((y) => ({ value: y, label: y }))
                          ]}
                          onChange={setSelectedYearFilter}
                        />
                      </div>
                    ) : (
                      <>
                        <div
                          role="tablist"
                          aria-label="Sort titles"
                          className="flix-sort-controls inline-flex h-10 items-center rounded-full border border-white/12 bg-[#151518] p-1"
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
                                  ? 'bg-white text-[#0b0b0d] font-bold shadow-sm'
                                  : 'text-white/75 hover:text-white'
                              }`}
                            >
                              {sort.label}
                            </button>
                          ))}
                        </div>

                        <div
                          id={activeTab === '4k' ? 'uhd-chips' : undefined}
                          className="flix-genre-filters"
                          aria-label="Filter by genre"
                        >
                          {allGenres.map((genre) => (
                            <button
                              key={genre}
                              type="button"
                              aria-pressed={selectedGenreFilter === genre}
                              onClick={() => setSelectedGenreFilter(genre)}
                              className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                                selectedGenreFilter === genre
                                  ? 'border-white bg-white text-[#0b0b0d] font-bold'
                                  : 'border-white/12 bg-[#151518] text-white/80 hover:border-white/30 hover:text-white'
                              }`}
                            >
                              {genre === 'All' ? 'All genres' : genre}
                            </button>
                          ))}
                        </div>

                        <label className="flix-year-filter flex h-10 items-center gap-2 rounded-full border border-white/12 bg-[#151518] px-4 text-sm text-white/65">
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
                      </>
                    )}
                  </div>

                  {tabFilteredItems.length > 0 ? (
                    <div
                      id={activeTab === '4k' ? 'uhd-grid' : undefined}
                      className="flix-grid grid gap-x-5 gap-y-8"
                    >
                      {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                        <MediaCard
                          key={`${item.media_type}:${item.id}`}
                          media={item}
                          layout="grid"
                          show4KBadge={false}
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
                    <p className="rounded-2xl border border-white/10 bg-[#141418] px-5 py-10 text-center text-sm text-white/55">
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
                    className="px-6 py-2.5 rounded-full bg-[#151518] hover:bg-[#202026] border border-white/14 hover:border-white/30 text-xs font-semibold text-white transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-md"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-white/80" />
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
            onWatchTrailer={handleWatchTrailer}
            onNotify={addToast}
            similarItems={playerSimilarItems}
            onSelectMedia={handlePlayMedia}
            isWatchlisted={isInWatchlist(selectedMediaForPlay.id)}
            onToggleWatchlist={handleWatchlistToggle}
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
            onShare={handleOpenShare}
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
              setSelectedStudio(null);
              setActiveTab('home');
              setOttTypeFilter('all');
              setSelectedOttPlatformId(platformId);
              if (platformId) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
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

      {/* Direct App Sharing Modal */}
      {shareTarget && (
        <ShareModal
          media={shareTarget.media}
          isOpen={Boolean(shareTarget)}
          onClose={() => setShareTarget(null)}
          options={shareTarget.options}
        />
      )}

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {/* Smart PWA Install Banner & Web Push Release Alerts Prompt */}
      <SmartGrowthPrompts />

      {/* Floating Global Background Download Pill (persists when navigating away from player) */}
      {activeBackgroundDownloads.length > 0 && !selectedMediaForPlay && (
        <div
          data-testid="global-download-pill"
          className="fixed bottom-4 left-3 z-40 max-w-xs sm:max-w-sm rounded-2xl border border-white/15 bg-[#121216]/96 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.8)] animate-fade-in"
        >
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectTab('downloads')}
              className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/10 text-white">
                <Download className="h-4 w-4 animate-bounce" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white truncate">
                  {activeBackgroundDownloads[0].title}
                </p>
                <p className="text-[11px] text-white/55 truncate">
                  {activeBackgroundDownloads[0].qualityLabel} · {activeBackgroundDownloads[0].percent}%
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => cancelBackgroundDownload(activeBackgroundDownloads[0].key)}
              aria-label={`Cancel download for ${activeBackgroundDownloads[0].title}`}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/55 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#ff8a3d] transition-all duration-300"
              style={{ width: `${activeBackgroundDownloads[0].percent}%` }}
            />
          </div>
        </div>
      )}

      <Footer
        onSelectTab={handleSelectTab}
        onOpenOttModal={() => setIsOttModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />
    </div>
  );
}
