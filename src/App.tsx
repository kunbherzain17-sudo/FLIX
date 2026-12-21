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
  ChevronDown,
  Download,
  X,
  Shuffle,
  Wand2
} from 'lucide-react';
import { getActiveBackLayers, getTopmostBackLayer } from './utils/backNavigation';
import { dailyShuffle } from './utils/dailyRotation';
import { isLiveChannel } from './utils/mediaFilters';
import { API_PATHS, endpointRegistry } from './ha/endpointRegistry';
import { haFetch } from './ha/failoverNetwork';
import { RECOMMENDATION_MARKETS } from './utils/regionalRecommendations';
import {
  addRecentSearchTerm,
  filterAndSortSearchItems,
  normalizeRecentSearches,
  SearchSortMode
} from './utils/searchDiscovery';

import { ShareMediaOptions } from './utils/mediaSharing';
import { FilterDropdownPill } from './components/FilterDropdownPill';
import { Footer } from './components/Footer';
import { ServiceBrandLogo } from './components/ServiceBrandLogo';
import { OttPlatformsRow } from './components/OttPlatformsRow';
import { StarfallOverlay } from './components/StarfallOverlay';
import { fetchWatchPartyRoom, parsePartyCodeFromSearch } from './utils/watchParty';
import { loadStardustySettings, StardustySettings } from './utils/stardustySettings';
import { getOptimizedImageUrl } from './utils/mediaEnricher';
import { cacheImageUrlForInstantLoad } from './utils/hyperSmooth';
import {
  collectRowPosterUrls,
  getPreferredCardImageSize,
  precachePosterUrls
} from './utils/posterPrecache';

const loadVideoPlayerModal = () => import('./components/VideoPlayerModal');
const loadDetailModal = () =>
  import('./components/DetailModal').then((m) => ({ default: m.DetailModal }));
const loadTrailerModal = () =>
  import('./components/TrailerModal').then((m) => ({ default: m.TrailerModal }));
const loadOttModal = () =>
  import('./components/OttModal').then((m) => ({ default: m.OttModal }));
const loadShareModal = () =>
  import('./components/ShareModal').then((m) => ({ default: m.ShareModal }));
const loadSearchExperience = () =>
  import('./components/SearchExperience').then((m) => ({ default: m.SearchExperience }));
const loadDownloadsView = () =>
  import('./components/DownloadsView').then((m) => ({ default: m.DownloadsView }));
const loadSettingsModal = () =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }));
const loadProfilesModal = () =>
  import('./components/ProfilesModal').then((m) => ({ default: m.ProfilesModal }));
const loadReportProblemModal = () =>
  import('./components/ReportProblemModal').then((m) => ({ default: m.ReportProblemModal }));
const loadPickOneModal = () =>
  import('./components/PickOneModal').then((m) => ({ default: m.PickOneModal }));
const loadAiMoodCuratorModal = () =>
  import('./components/AiMoodCuratorModal').then((m) => ({ default: m.AiMoodCuratorModal }));
const loadLibraryView = () =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView }));
const loadStatusModal = () =>
  import('./components/StatusModal').then((m) => ({ default: m.StatusModal }));

import { lazyWithRetry } from './utils/lazyWithRetry';

const VideoPlayerModal = lazyWithRetry(loadVideoPlayerModal);
const DetailModal = lazyWithRetry(loadDetailModal);
const TrailerModal = lazyWithRetry(loadTrailerModal);
const OttModal = lazyWithRetry(loadOttModal);
const ShareModal = lazyWithRetry(loadShareModal);
const SearchExperience = lazyWithRetry(loadSearchExperience);
const DownloadsView = lazyWithRetry(loadDownloadsView);
const SettingsModal = lazyWithRetry(loadSettingsModal);
const ProfilesModal = lazyWithRetry(loadProfilesModal);
const ReportProblemModal = lazyWithRetry(loadReportProblemModal);
const PickOneModal = lazyWithRetry(loadPickOneModal);
const AiMoodCuratorModal = lazyWithRetry(loadAiMoodCuratorModal);
const LibraryView = lazyWithRetry(loadLibraryView);
const StatusModal = lazyWithRetry(loadStatusModal);
import { SmartGrowthPrompts } from './components/SmartGrowthPrompts';
import {
  parseReferralCodeFromSearch,
  redeemFriendReferralCode
} from './utils/referrals';
import {
  grantPriorityPass,
  PRIORITY_PASS_DURATION_MS
} from './utils/monetizationEngine';
import {
  findReleasedReminders,
  loadReminders,
  markRemindersNotified
} from './utils/reminders';
import { getActiveProfile, PROFILES_EVENT } from './utils/userProfiles';
import { getDynamicSeoMetadata } from './utils/seoHelpers';
import { notifyNewReleases } from './utils/pushNotifications';
import {
  OfflineDownloadRecord,
  subscribeOfflineState,
  cancelBackgroundDownload
} from './utils/offlineLibrary';
import {
  clearAllWatchProgress,
  formatPlaybackClock,
  getContinueWatchingEntries,
  getWatchProgressKey,
  readWatchProgressMap,
  WATCH_PROGRESS_EVENT,
  WatchProgressRecord
} from './utils/watchProgress';
import {
  build4KCatalogItems,
  buildDailyTop10,
  buildNewAndPopularItems,
  buildNewIn4KItems,
  buildSearchTrendingItems,
  FourKFilterType,
  isAnimeMediaItem,
  isComingSoonMedia,
  matchesOttPlatform,
  sortOttShowcaseItems
} from './utils/catalogRules';
import {
  buildHomeCategoryRows,
  buildMovieCategoryRows,
  buildSeriesCategoryRows
} from './utils/catalogCategories';
import {
  buildTabHeroCandidates,
  selectHollywoodHeroCandidates
} from './utils/heroFilter';
import {
  getVerifiedResolution,
  makeMediaResolutionKey,
  recordBatchVerifiedResolutions
} from './utils/fourKRegistry';

const CLEAN_CATALOG_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
  'War',
  'Western'
] as const;

const ViewLoadingShell = () => <div className="min-h-[85vh] bg-[#070707]" aria-hidden="true" />;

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
    allItems,
    status,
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
  const [uhdTypeFilter, setUhdTypeFilter] = useState<FourKFilterType>('all');
  const [fourKRegistryVersion, setFourKRegistryVersion] = useState<number>(0);
  const [isLoadingMore4K, setIsLoadingMore4K] = useState<boolean>(false);
  const [tabHeroIndex, setTabHeroIndex] = useState<number>(0);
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
  const [isOttModalOpen, setIsOttModalOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isProfilesOpen, setIsProfilesOpen] = useState<boolean>(false);
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [isStatusOpen, setIsStatusOpen] = useState<boolean>(false);
  const [isPickOneOpen, setIsPickOneOpen] = useState<boolean>(false);
  const [isAiMoodOpen, setIsAiMoodOpen] = useState<boolean>(false);
  const [activeProfileIsKids, setActiveProfileIsKids] = useState<boolean>(
    () => Boolean(getActiveProfile().isKids)
  );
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
  const [showAllContinueWatching, setShowAllContinueWatching] = useState<boolean>(false);
  const [isConfirmingClearContinue, setIsConfirmingClearContinue] = useState<boolean>(false);
  const [initialWatchPartyCode, setInitialWatchPartyCode] = useState<string | null>(null);
  const [eroticConfirmed, setEroticConfirmed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('stardusty_erotic_18_ok') === '1';
    } catch {
      return false;
    }
  });
  const [showEroticGate, setShowEroticGate] = useState<boolean>(false);
  const [pendingEroticTab, setPendingEroticTab] = useState<boolean>(false);
  const [isHeroAutoAdvancePaused, setIsHeroAutoAdvancePaused] = useState(
    () =>
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
      !loadStardustySettings().heroAutoAdvance
  );
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const partyAutoJoinCheckedRef = useRef<boolean>(false);
  const referralCheckedRef = useRef<boolean>(false);
  const allItemsRef = useRef<MediaItem[]>(allItems);
  allItemsRef.current = allItems;

  const handleSelectGenreSafe = useCallback(
    (genre: string, switchToDiscover = false) => {
      if (genre === 'EROTIC' && !eroticConfirmed) {
        setPendingEroticTab(switchToDiscover);
        setShowEroticGate(true);
        return;
      }
      if (switchToDiscover) {
        setActiveTab('nextpage');
      }
      setSelectedGenreFilter(genre);
    },
    [eroticConfirmed]
  );

  // Auto-join Watch Party invite URL (?party=CODE)
  useEffect(() => {
    if (partyAutoJoinCheckedRef.current) return;
    if (typeof window === 'undefined') return;
    const code = parsePartyCodeFromSearch(window.location.search);
    if (!code) return;
    partyAutoJoinCheckedRef.current = true;

    let cancelled = false;
    void fetchWatchPartyRoom(code).then((room) => {
      if (cancelled || !room) return;
      setInitialWatchPartyCode(room.code);
      const ref = room.media;
      if (ref) {
        const matched = allItemsRef.current.find(
          (item) =>
            String(item.id) === String(ref.id) ||
            (ref.tmdbId && item.tmdbId === ref.tmdbId && item.media_type === ref.media_type)
        );
        if (matched) {
          setSelectedMediaForPlay(
            ref.media_type === 'tv' && ref.season && ref.episode
              ? { ...matched, initialSeason: ref.season, initialEpisode: ref.episode }
              : matched
          );
          return;
        }
        setSelectedMediaForPlay({
          id: ref.id,
          tmdbId: ref.tmdbId || Number(ref.id) || 0,
          imdbId: ref.imdbId || '',
          title: ref.title,
          overview: 'Joined via Watch Party invite.',
          backdrop_path: ref.backdrop_path || '',
          poster_path: ref.poster_path || '',
          media_type: ref.media_type,
          vote_average: 0,
          vote_count: 0,
          genres: [],
          age_rating: 'PG-13',
          match_score: 0,
          initialSeason: ref.season,
          initialEpisode: ref.episode
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return subscribeOfflineState(setOfflineRecords);
  }, []);

  useEffect(() => {
    const syncProfile = () => {
      setActiveProfileIsKids(Boolean(getActiveProfile().isKids));
    };
    window.addEventListener(PROFILES_EVENT, syncProfile);
    window.addEventListener('storage', syncProfile);
    return () => {
      window.removeEventListener(PROFILES_EVENT, syncProfile);
      window.removeEventListener('storage', syncProfile);
    };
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

  // Auto-redeem friend invite URL (?ref=CODE)
  useEffect(() => {
    if (referralCheckedRef.current || typeof window === 'undefined') return;
    const refCode = parseReferralCodeFromSearch(window.location.search);
    if (!refCode) return;
    referralCheckedRef.current = true;
    void redeemFriendReferralCode(refCode).then((result) => {
      if (result.ok && result.grantedDay) {
        grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'share');
        addToast({
          title: '1 Day Free Premium unlocked',
          description: result.message,
          type: 'success'
        });
      } else if (!result.ok) {
        addToast({
          title: 'Invite code',
          description: result.message,
          type: 'info'
        });
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('ref');
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      } catch {
        // ignore URL replace errors
      }
    });
  }, [addToast]);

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
      return ['All', ...curated, 'EROTIC'];
    }
    return ['All', ...Array.from(present).filter((g) => g !== 'EROTIC').sort().slice(0, 14), 'EROTIC'];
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
    let result = viewItems.filter((item) => {
      if (activeTab !== 'mylist' && item.catalogStatus === 'coming-soon') return false;
      const isErotic = item.genres.some((g) => g.toUpperCase() === 'EROTIC');
      if (isErotic && (activeProfileIsKids || !(selectedGenreFilter === 'EROTIC' && eroticConfirmed))) return false;
      return true;
    });

    if (activeTab === 'tv') {
      result = result.filter((item) => item.media_type === 'tv' && !isAnimeMediaItem(item) && !item.isLive);
    } else if (activeTab === 'movies') {
      result = result.filter((item) => item.media_type === 'movie' && !isAnimeMediaItem(item) && !item.isLive);
    } else if (activeTab === '4k') {
      result = build4KCatalogItems(result, uhdTypeFilter);
    } else if (activeTab === 'bollywood') {
      result = result.filter(
        (item) =>
          item.category === 'bollywood' ||
          item.genres.some((g) => ['Bollywood', 'Indian Drama', 'South Indian', 'Punjabi'].includes(g)) ||
          ['hi', 'pa', 'ta', 'te', 'ml', 'bn', 'mr'].includes((item.original_language || '').toLowerCase())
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
          item.genres.some((g) => ['Sports', 'Sport', 'Cricket', 'Kabaddi', 'Football', 'Hockey', 'MMA'].includes(g))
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
      result = result.filter((item) => isAnimeMediaItem(item));
    } else if (activeTab === 'kdrama') {
      result = result.filter(
        (item) =>
          item.category === 'kdrama' ||
          item.genres.includes('K-Drama') ||
          item.original_language === 'ko'
      );
    } else if (activeTab === 'pakistani') {
      result = result.filter(
        (item) =>
          item.category === 'pakistani' ||
          item.genres.some((g) => g.toLowerCase().includes('pakistani')) ||
          item.original_language === 'ur' ||
          item.channelCountry === 'PK'
      );
      if (subHubFilter === 'Dramas & Serials') {
        result = result.filter((item) => item.media_type === 'tv' && !item.isLive);
      } else if (subHubFilter === 'Lollywood Movies') {
        result = result.filter((item) => item.media_type === 'movie');
      }
    } else if (activeTab === 'popular') {
      result = buildNewAndPopularItems(result, refreshSeed, dailyShuffle);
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

    if (activeTab === 'movies' || activeTab === 'tv' || activeTab === 'nextpage') {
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
    uhdTypeFilter,
    isInWatchlist,
    selectedOttPlatformId,
    refreshSeed,
    fourKRegistryVersion,
    eroticConfirmed,
    activeProfileIsKids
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

  const homeHeroFallbackPool = useMemo(
    () => selectHollywoodHeroCandidates(viewItems, refreshSeed, dailyShuffle, 5),
    [viewItems, refreshSeed]
  );

  // Category-accurate shuffled Hero Carousel per tab
  const activeTabHeroCandidates = useMemo(
    () =>
      buildTabHeroCandidates(
        activeTab,
        viewItems,
        homeHeroFallbackPool.length > 0 ? homeHeroFallbackPool : heroItem ? [heroItem] : [],
        refreshSeed,
        dailyShuffle,
        5
      ),
    [activeTab, viewItems, homeHeroFallbackPool, heroItem, refreshSeed]
  );

  const safeTabHeroIndex =
    activeTabHeroCandidates.length > 0
      ? tabHeroIndex % activeTabHeroCandidates.length
      : 0;
  const currentTabHero =
    activeTab === 'home'
      ? heroItem
      : activeTabHeroCandidates[safeTabHeroIndex] || heroItem;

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

  const searchTrendingItems = useMemo(
    () => buildSearchTrendingItems(viewItems, refreshSeed, dailyShuffle),
    [viewItems, refreshSeed]
  );

  const homeCategories = useMemo(
    () => buildHomeCategoryRows(viewItems, recommendationMarket.code, refreshSeed, dailyShuffle),
    [viewItems, recommendationMarket.code, refreshSeed]
  );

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

  // Trigger curated OS notification (at most 1/day, Netflix-style) once initial catalog settles
  useEffect(() => {
    if (status !== 'ready') return;
    const releaseCandidates = [
      ...catalogUpdateItems.filter((item) => item.catalogStatus === 'new-episode'),
      ...viewItems.filter((item) => item.category === 'kdrama' || item.category === 'anime').slice(0, 4)
    ];
    if (releaseCandidates.length === 0) return;
    const timer = globalThis.setTimeout(() => {
      void notifyNewReleases(releaseCandidates);
    }, 1200);
    return () => globalThis.clearTimeout(timer);
  }, [status, catalogUpdateItems, viewItems]);

  // Check user-set release reminders whenever the catalog becomes ready
  useEffect(() => {
    if (status !== 'ready' || viewItems.length === 0) return;
    const reminders = loadReminders();
    if (reminders.length === 0) return;
    const due = findReleasedReminders(reminders, viewItems);
    if (due.length === 0) return;
    markRemindersNotified(due.map((r) => r.key));
    const first = due[0];
    const extraCount = due.length - 1;
    const title = 'Reminder: Out now';
    const description =
      extraCount > 0
        ? `${first.title} and ${extraCount} more are now available to watch.`
        : `${first.title} is now available to watch on Stardusty.`;
    addToast({ title, description, type: 'success' });
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body: description, tag: `stardusty-rem-${first.key}` });
      } catch {
        // ignore browser notification errors
      }
    }
  }, [status, viewItems, addToast]);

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
    [viewItems, fourKRegistryVersion]
  );

  const verifyMore4KCandidates = useCallback(
    async (maxBatch = 12, signal?: AbortSignal, isUserTriggered = false) => {
      if (isUserTriggered) setIsLoadingMore4K(true);
      try {
        try {
          const warmResp = await haFetch(
            endpointRegistry.resolveApiUrl('/api/verified-4k'),
            { signal, timeoutMs: 3500 }
          );
          if (!signal?.aborted && warmResp.ok) {
            const warmJson = (await warmResp.json()) as {
              results?: Record<string, { maxHeight: number; has4K: boolean }>;
            };
            if (warmJson?.results && recordBatchVerifiedResolutions(warmJson.results) > 0 && !signal?.aborted) {
              setFourKRegistryVersion((v) => v + 1);
            }
          }
        } catch {
          // ignore warm sync failure
        }

        const candidates = viewItems
          .filter((item) => {
            if (item.isLive || isComingSoonMedia(item)) return false;
            const id = item.tmdbId || item.id;
            return /^\d{1,9}$/.test(String(id)) && !getVerifiedResolution(item.media_type, id);
          })
          .sort((a, b) => {
            const aBadge = a.badge && /\b(4k|2160p|uhd)\b/i.test(a.badge) ? 1 : 0;
            const bBadge = b.badge && /\b(4k|2160p|uhd)\b/i.test(b.badge) ? 1 : 0;
            if (bBadge !== aBadge) return bBadge - aBadge;
            const aMovie = a.media_type === 'movie' ? 1 : 0;
            const bMovie = b.media_type === 'movie' ? 1 : 0;
            if (bMovie !== aMovie) return bMovie - aMovie;
            return (b.vote_count || 0) - (a.vote_count || 0);
          })
          .slice(0, maxBatch);

        const batches: typeof candidates[] = [];
        for (let i = 0; i < candidates.length; i += 3) {
          batches.push(candidates.slice(i, i + 3));
        }

        await Promise.all(
          batches.slice(0, 4).map(async (batch) => {
            if (signal?.aborted) return;
            const query = batch
              .map((item) => makeMediaResolutionKey(item.media_type, item.tmdbId || item.id))
              .join(',');
            try {
              const resp = await haFetch(
                endpointRegistry.resolveApiUrl(`/api/verify-4k?items=${encodeURIComponent(query)}`),
                { signal, timeoutMs: 9500 }
              );
              if (signal?.aborted || !resp.ok) return;
              const res = (await resp.json()) as {
                results?: Record<string, { maxHeight: number; has4K: boolean }>;
              };
              if (signal?.aborted || !res?.results) return;
              if (recordBatchVerifiedResolutions(res.results) > 0 && !signal?.aborted) {
                setFourKRegistryVersion((v) => v + 1);
              }
            } catch {
              // ignore transient probe errors
            }
          })
        );
      } finally {
        if (isUserTriggered && !signal?.aborted) setIsLoadingMore4K(false);
      }
    },
    [viewItems]
  );

  // Sync server-verified 4K catalog registry once on mount
  useEffect(() => {
    const controller = new AbortController();
    void haFetch(endpointRegistry.resolveApiUrl('/api/verified-4k'), {
      signal: controller.signal,
      timeoutMs: 3500
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((warmJson: { results?: Record<string, { maxHeight: number; has4K: boolean }> } | null) => {
        if (!controller.signal.aborted && warmJson?.results && recordBatchVerifiedResolutions(warmJson.results) > 0) {
          setFourKRegistryVersion((v) => v + 1);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Verify real 4K stream availability in the background when browsing the 4K tab
  useEffect(() => {
    if (activeTab !== '4k') return;
    const controller = new AbortController();
    void verifyMore4KCandidates(12, controller.signal, false);
    return () => {
      controller.abort();
    };
  }, [activeTab, viewItems.length, verifyMore4KCandidates]);

  // Idle-prefetch all lazy modals & views so opening Detail, Share, Search, or Player feels instant
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const warmChunks = () => {
      void loadDetailModal();
      void loadSearchExperience();
    };
    let idleId: number | null = null;
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
    const schedule = () => {
      if ('requestIdleCallback' in window) {
        idleId = window.requestIdleCallback(warmChunks, { timeout: 3500 });
      } else {
        timer = globalThis.setTimeout(warmChunks, 1800);
      }
    };
    if (document.readyState === 'complete') {
      schedule();
    } else {
      window.addEventListener('load', schedule, { once: true });
    }
    return () => {
      window.removeEventListener('load', schedule);
      if (idleId !== null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
      if (timer !== null) globalThis.clearTimeout(timer);
    };
  }, []);

  // Idle-prewarm first-fold hero & primary shelf artwork for instant visual pop
  useEffect(() => {
    if (viewItems.length === 0) return;
    const warmQueue: string[] = [];
    const cardSize = getPreferredCardImageSize();
    if (heroItem) {
      const heroUrl = getOptimizedImageUrl(heroItem.backdrop_path || heroItem.poster_path, 'original');
      if (heroUrl) warmQueue.push(heroUrl);
    }
    for (const item of [...newIn4KItems.slice(0, 6), ...viewItems.slice(0, 10)]) {
      const url = getOptimizedImageUrl(item.backdrop_path || item.poster_path, cardSize);
      if (url && !warmQueue.includes(url)) warmQueue.push(url);
      if (warmQueue.length >= 16) break;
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
    const currentHeroCount = activeTab === 'home' ? heroCount : activeTabHeroCandidates.length;
    if (
      activeTab === 'nextpage' ||
      activeTab === 'atoz' ||
      activeTab === 'mylist' ||
      activeTab === 'myflix' ||
      activeTab === 'downloads' ||
      activeTab === 'library' ||
      searchQuery.trim() ||
      currentHeroCount < 2 ||
      isHeroAutoAdvancePaused ||
      selectedMediaForPlay ||
      selectedMediaForDetail ||
      selectedTrailer
    ) {
      return;
    }

    const intervalId = window.setInterval(() => {
      if (document.hidden) return;
      if (activeTab === 'home') {
        nextHero();
      } else {
        setTabHeroIndex((prev) => (prev + 1) % activeTabHeroCandidates.length);
      }
    }, 7500);
    return () => window.clearInterval(intervalId);
  }, [
    activeTab,
    activeTabHeroCandidates.length,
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

  useEffect(() => {
    if (activeTab === 'home' || tabFilteredItems.length === 0) return;
    precachePosterUrls(collectRowPosterUrls(tabFilteredItems, 12));
  }, [activeTab, tabFilteredItems]);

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
    setUhdTypeFilter('all');
    setTabHeroIndex(0);
    setSelectedOttPlatformId(null);
    setOttTypeFilter('all');
    setShowAllContinueWatching(false);
    setIsSearchOpen(false);
    window.scrollTo(0, 0);
  }, [setSearchQuery]);

  const handleClearContinueWatching = useCallback(() => {
    clearAllWatchProgress();
    setWatchProgressMap({});
    setIsConfirmingClearContinue(false);
    setShowAllContinueWatching(false);
    addToast({
      title: 'Continue Watching cleared',
      description: 'Resume history removed from this device.',
      type: 'info'
    });
  }, [addToast]);

  const handleOpenSearch = useCallback(() => {
    setSelectedMediaForPlay(null);
    setSelectedMediaForDetail(null);
    setShowAllContinueWatching(false);
    setIsSearchOpen(true);
    setIsSearchInputVisible(true);
    window.scrollTo(0, 0);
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
  }, [setSearchQuery]);

  // Unified browser/hardware Back button handler: closes one active screen/modal at a time
  const backSnapshot = useMemo(
    () => ({
      showEroticGate,
      isConfirmingClearContinue,
      hasShareTarget: Boolean(shareTarget),
      isReportOpen,
      hasPlayer: Boolean(selectedMediaForPlay),
      hasTrailer: Boolean(selectedTrailer),
      hasDetail: Boolean(selectedMediaForDetail),
      isAiMoodOpen,
      isPickOneOpen,
      isProfilesOpen,
      isSettingsOpen,
      isOttModalOpen,
      isSearchOpen: isSearchOpen || Boolean(searchQuery.trim()),
      hasOttPlatformFilter: Boolean(selectedOttPlatformId),
      showAllContinueWatching,
      activeTab
    }),
    [
      showEroticGate,
      isConfirmingClearContinue,
      shareTarget,
      isReportOpen,
      selectedMediaForPlay,
      selectedTrailer,
      selectedMediaForDetail,
      isAiMoodOpen,
      isPickOneOpen,
      isProfilesOpen,
      isSettingsOpen,
      isOttModalOpen,
      isSearchOpen,
      searchQuery,
      selectedOttPlatformId,
      showAllContinueWatching,
      activeTab
    ]
  );

  const backSnapshotRef = useRef(backSnapshot);
  backSnapshotRef.current = backSnapshot;
  const pushedBackDepthRef = useRef<number>(0);
  const suppressNextPopRef = useRef<boolean>(false);

  const closeTopmostLayer = useCallback(() => {
    const top = getTopmostBackLayer(backSnapshotRef.current);
    switch (top) {
      case 'erotic-gate':
        setShowEroticGate(false);
        setPendingEroticTab(false);
        break;
      case 'clear-continue':
        setIsConfirmingClearContinue(false);
        break;
      case 'share':
        setShareTarget(null);
        break;
      case 'report':
        setIsReportOpen(false);
        break;
      case 'player':
        setSelectedMediaForPlay(null);
        setInitialWatchPartyCode(null);
        break;
      case 'trailer':
        setSelectedTrailer(null);
        break;
      case 'detail':
        setSelectedMediaForDetail(null);
        break;
      case 'ai-mood':
        setIsAiMoodOpen(false);
        break;
      case 'pick-one':
        setIsPickOneOpen(false);
        break;
      case 'profiles':
        setIsProfilesOpen(false);
        break;
      case 'settings':
        setIsSettingsOpen(false);
        break;
      case 'ott-modal':
        setIsOttModalOpen(false);
        break;
      case 'search':
        handleCloseSearch();
        break;
      case 'ott-platform':
        setSelectedOttPlatformId(null);
        setOttTypeFilter('all');
        break;
      case 'continue-watching-all':
        setShowAllContinueWatching(false);
        break;
      case 'tab':
        handleSelectTab('home');
        break;
      default:
        break;
    }
  }, [handleCloseSearch, handleSelectTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const layers = getActiveBackLayers(backSnapshot);
    const targetDepth = layers.length;
    if (targetDepth > pushedBackDepthRef.current) {
      while (pushedBackDepthRef.current < targetDepth) {
        pushedBackDepthRef.current += 1;
        window.history.pushState(
          { ...(window.history.state || {}), __stardustyLayer: pushedBackDepthRef.current },
          ''
        );
      }
    } else if (targetDepth === 0 && pushedBackDepthRef.current > 0) {
      pushedBackDepthRef.current = 0;
    } else if (targetDepth < pushedBackDepthRef.current) {
      // Keep the browser history stack intact instead of calling history.go(-delta),
      // which can race on mobile/PWA and accidentally exit the app on the next Back press.
      pushedBackDepthRef.current = targetDepth;
    }
  }, [backSnapshot]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      if (suppressNextPopRef.current) {
        suppressNextPopRef.current = false;
        return;
      }
      const currentLayers = getActiveBackLayers(backSnapshotRef.current);
      if (currentLayers.length <= 0) {
        pushedBackDepthRef.current = 0;
        return;
      }
      const nextDepth = Math.max(0, currentLayers.length - 1);
      pushedBackDepthRef.current = nextDepth;
      closeTopmostLayer();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [closeTopmostLayer]);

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

  const moviesCategories = useMemo(
    () => buildMovieCategoryRows(viewItems, moviesTop10Items, refreshSeed, dailyShuffle),
    [viewItems, moviesTop10Items, refreshSeed]
  );

  const seriesCategories = useMemo(
    () => buildSeriesCategoryRows(viewItems, seriesTop10Items, refreshSeed, dailyShuffle),
    [viewItems, seriesTop10Items, refreshSeed]
  );

  const featuredHomeOttPlatform = OTT_PLATFORMS[0] || null;
  const featuredHomeOttItems = useMemo(() => {
    if (!featuredHomeOttPlatform) return [];
    const matched = viewItems.filter(
      (item) => !item.isLive && !isComingSoonMedia(item) && matchesOttPlatform(item, featuredHomeOttPlatform.id)
    );
    return sortOttShowcaseItems(matched, featuredHomeOttPlatform.id).slice(0, 24);
  }, [viewItems, featuredHomeOttPlatform]);

  useEffect(() => {
    const firstFoldItems =
      activeTab === 'home'
        ? [
            ...continueWatchingItems.slice(0, 6),
            ...(homeCategories[0]?.items.slice(0, 6) || [])
          ]
        : activeTab === 'movies'
          ? moviesCategories[0]?.items.slice(0, 6) || []
          : activeTab === 'tv'
            ? seriesCategories[0]?.items.slice(0, 6) || []
            : [];
    if (firstFoldItems.length === 0) return;
    precachePosterUrls(collectRowPosterUrls(firstFoldItems, 8));
  }, [activeTab, homeCategories, moviesCategories, seriesCategories, continueWatchingItems]);

  return (
    <div
      className={`nova-theme min-h-screen w-full overflow-x-hidden bg-[#070707] text-white font-sans selection:bg-white selection:text-[#080808] flex flex-col ${
        ambienceGlow ? 'flix-ambience-on' : ''
      }`}
    >
      {/* Shared SweetFox Top 10 notch clipPaths (16:9 desktop + 2:3 mobile) */}
      <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
        <defs>
          <clipPath id="stardusty-top10-notch" clipPathUnits="objectBoundingBox">
            <path d="M 0.1655 0 H 1 V 1 H 0 V 0.2625 A 0.0352 0.0625 0 0 1 0.0352 0.2000 H 0.0951 A 0.0352 0.0625 0 0 0 0.1303 0.1375 V 0.0625 A 0.0352 0.0625 0 0 1 0.1655 0 Z" />
          </clipPath>
          <clipPath id="stardusty-top10-notch-portrait" clipPathUnits="objectBoundingBox">
            <path d="M 0.3200 0 H 1 V 1 H 0 V 0.1911 A 0.0667 0.0444 0 0 1 0.0667 0.1467 H 0.1866 A 0.0667 0.0444 0 0 0 0.2533 0.1023 V 0.0444 A 0.0667 0.0444 0 0 1 0.3200 0 Z" />
          </clipPath>
        </defs>
      </svg>

      {/* Ambient Falling Stars Overlay (tied to Ambience setting, default OFF; pauses during playback) */}
      <StarfallOverlay isPaused={!ambienceGlow || Boolean(selectedMediaForPlay)} />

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
        onOpenProfiles={() => setIsProfilesOpen(true)}
        onOpenReport={() => setIsReportOpen(true)}
        onOpenPickOne={() => setIsPickOneOpen(true)}
        selectedOttPlatform={selectedOttPlatform?.name || null}
      />

      {/* Main Streaming View */}
      <main className="flix-content flex-1 pb-16">
        {/* SweetFox 1:1 Search Experience */}
        {isSearchOpen || searchQuery.trim() ? (
          <React.Suspense fallback={<ViewLoadingShell />}>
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
              onSelectTab={handleSelectTab}
              onOpenRandom={() => setIsPickOneOpen(true)}
            />
          </React.Suspense>
        ) : showAllContinueWatching ? (
          <section
            data-testid="continue-watching-all-view"
            className="flix-page-gutter pt-20 sm:pt-32 lg:pt-24 pb-24 sm:pb-16 min-h-[70vh]"
          >
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
              <div>
                <h1 className="flix-display text-2xl sm:text-4xl font-extrabold text-white">
                  Continue Watching
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-white/55">
                  Resume across movies and series.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                {continueWatchingItems.length > 0 && (
                  <button
                    type="button"
                    data-testid="continue-watching-grid-clear"
                    onClick={() => setIsConfirmingClearContinue(true)}
                    className="rounded-full border border-white/15 bg-[#151518] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-red-900/40 hover:border-red-400/35 hover:text-white transition-colors cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
                <button
                  type="button"
                  data-testid="continue-watching-grid-back"
                  onClick={() => setShowAllContinueWatching(false)}
                  className="rounded-full bg-white hover:bg-[#e8e8ea] px-5 py-2 text-xs font-bold text-[#0b0b0d] transition-colors cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>

            {continueWatchingItems.length > 0 ? (
              <div className="flix-grid grid gap-x-[18px] gap-y-7">
                {continueWatchingItems.map((item, idx) => {
                  const progress = watchProgressMap[getWatchProgressKey(item.media_type, item.id)];
                  const showProgress = Boolean(progress && !progress.completed && progress.percent > 0);
                  const resumeLabel = showProgress && progress
                    ? item.media_type === 'tv' && progress.season && progress.episode
                      ? `S${progress.season}:E${progress.episode} · ${formatPlaybackClock(progress.currentTime)}`
                      : formatPlaybackClock(progress.currentTime)
                    : undefined;
                  return (
                    <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                      <MediaCard
                        media={item}
                        layout="grid"
                        eager={idx < 12}
                        progressPercent={showProgress && progress ? progress.percent : undefined}
                        resumeLabel={resumeLabel}
                        onPlay={handlePlayMedia}
                        onMoreInfo={setSelectedMediaForDetail}
                        isWatchlisted={isInWatchlist(item.id)}
                        onToggleWatchlist={handleWatchlistToggle}
                        isLiked={isLiked(item.id)}
                        onToggleLike={handleLikeToggle}
                        onShare={handleOpenShare}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#141418] px-6 py-14 text-center space-y-4 max-w-lg mx-auto">
                <p className="text-sm text-white/70">Nothing in Continue Watching.</p>
                <button
                  type="button"
                  onClick={() => setShowAllContinueWatching(false)}
                  className="rounded-full bg-white hover:bg-[#e8e8ea] px-6 py-2.5 text-xs font-bold text-[#0b0b0d] cursor-pointer"
                >
                  Home
                </button>
              </div>
            )}
          </section>
        ) : selectedOttPlatform && activeTab === 'home' ? (
          <section
            data-testid="ott-showcase-view"
            className="flix-page-gutter pt-20 sm:pt-36 lg:pt-28 pb-24 sm:pb-16"
          >
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
              <div className="flex items-center gap-4 min-w-0">
                <ServiceBrandLogo platform={selectedOttPlatform} size="md" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                      {selectedOttPlatform.name}
                    </h1>
                  </div>
                  <p className="text-xs sm:text-sm text-white/55 mt-1">
                    {selectedOttPlatform.tagline}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="tablist"
                  aria-label="Filter service catalog"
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
                  Switch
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
                  Clear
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
                Nothing found for {selectedOttPlatform.name} with this filter.
              </p>
            )}
          </section>
        ) : activeTab === 'library' ? (
          <React.Suspense fallback={<ViewLoadingShell />}>
            <LibraryView
              onPlayMedia={handlePlayMedia}
              onShowDetails={setSelectedMediaForDetail}
              onSelectTab={handleSelectTab}
              watchlistItems={myListItems}
              onToggleWatchlist={toggleWatchlist}
              onNotify={addToast}
            />
          </React.Suspense>
        ) : activeTab === 'downloads' ? (
          <React.Suspense fallback={<ViewLoadingShell />}>
            <DownloadsView
              onPlayMedia={handlePlayMedia}
              onSelectTab={handleSelectTab}
              onNotify={addToast}
            />
          </React.Suspense>
        ) : activeTab === 'myflix' ? (
          <div className="max-w-[1600px] mx-auto flix-myflix-page pt-20 sm:pt-32 xl:pt-24 pb-24 sm:pb-16">
            <div className="flix-page-gutter flix-page-heading pb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="flix-display text-3xl sm:text-5xl font-extrabold text-white">Activity</h1>
                <p className="text-sm text-white/55 mt-1">
                  Saved items, history, and downloads on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectTab('downloads')}
                className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#151518] px-4 py-2 text-xs font-bold text-white hover:bg-white/15 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-white/80" />
                <span>Downloads ({readyDownloadsCount})</span>
              </button>
            </div>
            {[
              {
                title: 'Continue Watching',
                subtitle: 'In progress',
                items: continueWatchingItems.length > 0 ? continueWatchingItems : historyItems.slice(0, 12)
              },
              {
                title: 'My List',
                subtitle: 'Saved for later',
                items: myListItems
              },
              {
                title: 'Watched Trailers',
                subtitle: 'Recently previewed',
                items: trailerItems
              },
              {
                title: 'History',
                subtitle: 'Recently played',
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
                    onSeeAll={
                      section.title === 'Continue Watching' && continueWatchingItems.length > 0
                        ? () => {
                            setShowAllContinueWatching(true);
                            window.scrollTo(0, 0);
                          }
                        : undefined
                    }
                    onClear={
                      section.title === 'Continue Watching' && continueWatchingItems.length > 0
                        ? () => setIsConfirmingClearContinue(true)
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
                ) : (
                  <div className="flix-page-gutter flix-empty-section">
                    <h2 className="text-base sm:text-lg font-bold text-white">{section.title}</h2>
                    <p className="text-xs text-white/50 mt-0.5">{section.subtitle}</p>
                    <p className="text-sm text-white/65 mt-3 rounded-xl border border-white/10 bg-[#141418] px-4 py-5">
                      {section.title === 'My List'
                        ? 'Save titles to My List to see them here.'
                        : section.title === 'Watched Trailers'
                          ? 'Trailers you play appear here.'
                          : 'Titles you watch appear here.'}
                    </p>
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : activeTab === 'mylist' ? (
          /* My Watchlist Tab View */
          <div className="flix-page-gutter flix-mylist-page pt-20 sm:pt-32 xl:pt-24 pb-24 sm:pb-12">
            <div className="flix-page-heading pb-6 border-b border-white/10">
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-3">
                <Heart className="w-6 h-6 text-white fill-current" />
                <span>My List</span>
              </h1>
              <p className="text-xs sm:text-sm text-white/55 mt-1">
                Saved movies and series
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
                <h3 className="text-lg font-bold text-white">My List is Empty</h3>
                <p className="text-xs text-white/55">
                  Save movies, series, and anime to watch later.
                </p>
                <button
                  onClick={() => setActiveTab('home')}
                  className="px-6 py-2.5 bg-white hover:bg-[#e8e8ea] text-[#0b0b0d] font-bold text-xs rounded-full transition-all cursor-pointer"
                >
                  Explore
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'atoz' ? (
          /* A to Z Complete Catalog Explorer */
          <div className="flix-page-gutter flix-atoz-page pt-20 sm:pt-32 xl:pt-24 pb-24 sm:pb-12">
            <div className="flix-page-heading pb-4 border-b border-white/10 space-y-3">
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-2">
                <Film className="w-6 h-6 text-white/80" />
                <span>A–Z Index</span>
              </h1>
              <p className="text-xs sm:text-sm text-white/55">
                Browse all titles alphabetically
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

            {/* Grid */}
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
                  className="px-6 py-2.5 rounded-full bg-[#151518] hover:bg-[#202026] border border-white/14 hover:border-white/30 text-xs font-semibold text-white transition-all cursor-pointer"
                >
                  {isFetching ? 'Loading more…' : 'Browse all'}
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Standard Streaming View (Home, TV Shows, Movies, Bollywood, Sports, Anime, Asian & K-Drama, Popular) */
          <div>
            {/* Cinematic Hero Banner (shown on Home, Movies, Series, 4K, and Category Hubs — hidden on Discover) */}
            {activeTab !== 'nextpage' && (
              <HeroBanner
                media={currentTabHero}
                onPlay={handlePlayMedia}
                onMoreInfo={setSelectedMediaForDetail}
                onNext={() => {
                  if (activeTab === 'home') {
                    nextHero();
                  } else if (activeTabHeroCandidates.length > 0) {
                    setTabHeroIndex((prev) => (prev + 1) % activeTabHeroCandidates.length);
                  }
                }}
                onPrev={() => {
                  if (activeTab === 'home') {
                    prevHero();
                  } else if (activeTabHeroCandidates.length > 0) {
                    setTabHeroIndex(
                      (prev) => (prev - 1 + activeTabHeroCandidates.length) % activeTabHeroCandidates.length
                    );
                  }
                }}
                heroIndex={activeTab === 'home' ? heroIndex : safeTabHeroIndex}
                heroCount={activeTab === 'home' ? heroCount : activeTabHeroCandidates.length}
                onSelectHeroIndex={(idx) => {
                  if (activeTab === 'home') {
                    setHeroIndex(idx);
                  } else {
                    setTabHeroIndex(idx);
                  }
                }}
                showCarouselIndicators={(activeTab === 'home' ? heroCount : activeTabHeroCandidates.length) > 1}
                isAutoAdvancePaused={
                  isHeroAutoAdvancePaused ||
                  Boolean(selectedMediaForPlay) ||
                  Boolean(selectedMediaForDetail) ||
                  Boolean(selectedTrailer) ||
                  isSettingsOpen ||
                  isOttModalOpen
                }
                onToggleAutoAdvance={() =>
                  setIsHeroAutoAdvancePaused((paused) => !paused)
                }
                isWatchlisted={currentTabHero ? isInWatchlist(currentTabHero.id) : false}
                onToggleWatchlist={handleWatchlistToggle}
                is4KMode={activeTab === '4k'}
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
                      {activeTab === 'bollywood' && 'Hindi Cinema'}
                      {activeTab === 'sports' && (
                        <>
                          <Trophy className="w-5 h-5 text-white/80" />
                          <span>Sports</span>
                        </>
                      )}
                      {activeTab === 'anime' && (
                        <>
                          <Flame className="w-5 h-5 text-white/80" />
                          <span>Anime</span>
                        </>
                      )}
                      {activeTab === 'kdrama' && 'K-Drama'}
                      {activeTab === 'pakistani' && 'Pakistani'}
                      {activeTab === 'popular' && 'New & Popular'}
                    </h2>
                  </div>

                  {/* Genre Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {allGenres
                      .filter((g) => g !== 'EROTIC')
                      .slice(0, 8)
                      .concat(activeProfileIsKids ? [] : ['EROTIC'])
                      .map((genre) => (
                        <button
                          key={genre}
                          data-testid={genre === 'EROTIC' ? 'genre-chip-erotic' : undefined}
                          onClick={() => handleSelectGenreSafe(genre)}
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
                            category.id === 'popular_apple_tv'
                              ? () => {
                                  setActiveTab('home');
                                  setOttTypeFilter('all');
                                  setSelectedOttPlatformId('apple_tv');
                                  window.scrollTo(0, 0);
                                }
                              : category.id === 'new_episodes'
                                ? () => {
                                    handleSelectTab('nextpage');
                                    setDiscoverTypeFilter('tv');
                                  }
                                : category.id === 'new_in_4k'
                                  ? () => handleSelectTab('4k')
                                  : category.id === 'family_night'
                                    ? () => {
                                        handleSelectTab('nextpage');
                                        setSelectedGenreFilter('Family');
                                      }
                                    : category.id === 'new_releases'
                                      ? () => handleSelectTab('popular')
                                      : undefined
                          }
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isInWatchlist={isInWatchlist}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked}
                          onToggleLike={handleLikeToggle}
                          onShare={handleOpenShare}
                          onSelectTab={handleSelectTab}
                        />
                      )}

                      {idx === 0 && (
                        <div id="flix-home-shelves-start" className="scroll-mt-24">
                          {continueWatchingItems.length > 0 && (
                            <MediaRow
                              title="Continue Watching"
                              sectionTestId="continue-watching-row"
                              items={continueWatchingItems}
                              progressMap={watchProgressMap}
                              eager
                              onSeeAll={() => {
                                setShowAllContinueWatching(true);
                                window.scrollTo(0, 0);
                              }}
                              onClear={() => setIsConfirmingClearContinue(true)}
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
                        <>
                          <OttPlatformsRow
                            selectedPlatformId={selectedOttPlatformId}
                            onSelectPlatform={(id) => {
                              setActiveTab('home');
                              setOttTypeFilter('all');
                              setSelectedOttPlatformId(id);
                              window.scrollTo(0, 0);
                            }}
                            onSeeAll={() => setIsOttModalOpen(true)}
                          />
                          {featuredHomeOttPlatform && featuredHomeOttItems.length > 0 && (
                            <MediaRow
                              title={`Popular on ${featuredHomeOttPlatform.name}`}
                              items={featuredHomeOttItems}
                              onSeeAll={() => {
                                setActiveTab('home');
                                setOttTypeFilter('all');
                                setSelectedOttPlatformId(featuredHomeOttPlatform.id);
                                window.scrollTo(0, 0);
                              }}
                              onPlay={handlePlayMedia}
                              onMoreInfo={setSelectedMediaForDetail}
                              isInWatchlist={isInWatchlist}
                              onToggleWatchlist={handleWatchlistToggle}
                              isLiked={isLiked}
                              onToggleLike={handleLikeToggle}
                              onShare={handleOpenShare}
                              onSelectTab={handleSelectTab}
                            />
                          )}
                        </>
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex flex-wrap items-center justify-center gap-2.5 px-4 mt-14 pt-8 border-t border-white/[0.06] max-w-2xl mx-auto">
                    <button
                      type="button"
                      onClick={() => handleSelectTab('nextpage')}
                      className="inline-flex items-center justify-center rounded-full bg-white px-6 py-2.5 text-sm font-bold text-[#0b0b0d] transition-colors hover:bg-[#e8e8ea] cursor-pointer whitespace-nowrap"
                    >
                      Explore All
                    </button>
                    <button
                      type="button"
                      data-testid="home-pick-one-button"
                      onClick={() => setIsPickOneOpen(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-white/90 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <Shuffle className="h-4 w-4 text-white/75" />
                      <span>Random</span>
                    </button>
                    <button
                      type="button"
                      data-testid="home-ai-mood-button"
                      onClick={() => setIsAiMoodOpen(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-white/90 transition-colors hover:bg-white/[0.1] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <Wand2 className="h-4 w-4 text-white/75" />
                      <span>Moods</span>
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
                          onSelectTab={handleSelectTab}
                        />
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex items-center justify-center px-4 mt-12">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectTab('nextpage');
                        setDiscoverTypeFilter('movie');
                      }}
                      className="inline-flex items-center justify-center rounded-full border border-white/14 bg-[#141418] px-7 py-2.5 text-sm font-medium text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.55)] cursor-pointer"
                    >
                      All Movies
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
                          onSelectTab={handleSelectTab}
                        />
                      )}
                    </React.Fragment>
                  ))}
                  <div className="flix-home-next-page flex items-center justify-center px-4 mt-12">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectTab('nextpage');
                        setDiscoverTypeFilter('tv');
                      }}
                      className="inline-flex items-center justify-center rounded-full border border-white/14 bg-[#141418] px-7 py-2.5 text-sm font-medium text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.55)] cursor-pointer"
                    >
                      All Series
                    </button>
                  </div>
                </>
              ) : activeTab === '4k' ? (
                <section className="browse-page kino-uhd flix-page-gutter pb-12 pt-2">
                  <div className="browse-heading mb-4">
                    <h1 className="flix-display text-white text-[clamp(2rem,3.2vw,2.75rem)] leading-[1.08] font-extrabold">
                      In 4K
                    </h1>
                  </div>

                  <div
                    id="uhd-chips"
                    className="discover-controls flex items-center gap-2 mb-6 overflow-x-auto no-scrollbar max-w-full"
                    role="tablist"
                    aria-label="Filter 4K catalog"
                  >
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'movie', label: 'Films' },
                      { id: 'tv', label: 'Series' },
                      { id: 'anime', label: 'Anime' }
                    ].map((chip) => {
                      const isActive = uhdTypeFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setUhdTypeFilter(chip.id as FourKFilterType)}
                          className={`chip rounded-full px-4 py-1.5 text-[13px] font-semibold border transition-colors cursor-pointer ${
                            isActive
                              ? 'chipOn bg-white text-[#0b0b0d] border-white font-bold'
                              : 'bg-[#141416] text-white/80 border-white/12 hover:border-white/30 hover:text-white'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>

                  {tabFilteredItems.length > 0 ? (
                    <div
                      id="uhd-grid"
                      className="flix-grid grid gap-x-4 gap-y-7"
                    >
                      {tabFilteredItems.slice(0, visibleGridCount).map((item, idx) => (
                        <MediaCard
                          key={`${item.media_type}:${item.id}`}
                          media={item}
                          layout="grid"
                          eager={idx < 16}
                          show4KBadge={false}
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isWatchlisted={isInWatchlist(item.id)}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked(item.id)}
                          onToggleLike={handleLikeToggle}
                          onShare={handleOpenShare}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-white/10 bg-[#141418] px-5 py-10 text-center text-sm text-white/55">
                      Nothing matches this 4K filter.
                    </p>
                  )}
                </section>
              ) : activeTab === 'nextpage' ? (
                <section className="browse-page flix-page-gutter pb-16 pt-20 sm:pt-28">
                  <div className="browse-heading">
                    <h1 className="flix-display text-white text-[clamp(2rem,3.2vw,2.75rem)] leading-[1.08] font-extrabold">
                      Discover
                    </h1>
                  </div>

                  <div className="catalog-toolbar flex flex-wrap items-center gap-2.5 mt-4 mb-6">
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
                      onChange={(g) => handleSelectGenreSafe(g)}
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

                  {tabFilteredItems.length > 0 ? (
                    <div className="flix-grid grid gap-x-4 gap-y-7">
                      {tabFilteredItems.slice(0, visibleGridCount).map((item, idx) => (
                        <MediaCard
                          key={`${item.media_type}:${item.id}`}
                          media={item}
                          layout="grid"
                          eager={idx < 16}
                          show4KBadge={item.vote_average >= 8.2 || item.badge === '4K'}
                          onPlay={handlePlayMedia}
                          onMoreInfo={setSelectedMediaForDetail}
                          isWatchlisted={isInWatchlist(item.id)}
                          onToggleWatchlist={handleWatchlistToggle}
                          isLiked={isLiked(item.id)}
                          onToggleLike={handleLikeToggle}
                          onShare={handleOpenShare}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-white/10 bg-[#141418] px-5 py-10 text-center text-sm text-white/55">
                      Nothing matches these filters.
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

              {/* Infinite Multi-Feed Ingestion / Browse All */}
              {activeTab !== 'home' && activeTab !== 'movies' && activeTab !== 'tv' && (
                <div
                  ref={bottomSentinelRef}
                  className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 pt-8 flex flex-col items-center justify-center gap-2"
                >
                  <button
                    type="button"
                    data-testid="browse-all-more-button"
                    onClick={() => {
                      if (visibleGridCount < tabFilteredItems.length) {
                        setVisibleGridCount((prev) => Math.min(tabFilteredItems.length, prev + 40));
                      } else {
                        loadMore();
                        setVisibleGridCount((prev) => prev + 40);
                      }
                      if (activeTab === '4k' && !isLoadingMore4K) {
                        void verifyMore4KCandidates(9, undefined, true);
                      }
                    }}
                    disabled={
                      activeTab === '4k'
                        ? (isLoadingMore4K || isFetching) && visibleGridCount >= tabFilteredItems.length
                        : isFetching && visibleGridCount >= tabFilteredItems.length
                    }
                    className="inline-flex items-center justify-center rounded-full border border-white/14 bg-[#141418] px-7 py-2.5 text-sm font-medium text-white transition-all hover:bg-[#1f1f25] hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.55)] cursor-pointer disabled:opacity-50"
                  >
                    {activeTab === '4k' && isLoadingMore4K
                      ? 'Loading 4K titles…'
                      : isFetching && visibleGridCount >= tabFilteredItems.length
                        ? 'Loading more…'
                        : 'Browse all'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Global Video Streaming Modal Overlay */}
      {selectedMediaForPlay && (
        <React.Suspense fallback={null}>
          <VideoPlayerModal
            media={selectedMediaForPlay}
            initialWatchPartyCode={initialWatchPartyCode}
            onClose={() => {
              setSelectedMediaForPlay(null);
              setInitialWatchPartyCode(null);
            }}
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
        <React.Suspense fallback={null}>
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
        <React.Suspense fallback={null}>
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
        <React.Suspense fallback={null}>
          <OttModal
            isOpen={isOttModalOpen}
            onClose={() => setIsOttModalOpen(false)}
            selectedPlatformId={selectedOttPlatformId}
            onSelectPlatform={(platformId) => {
              setActiveTab('home');
              setOttTypeFilter('all');
              setSelectedOttPlatformId(platformId);
              if (platformId) {
                window.scrollTo(0, 0);
              }
            }}
          />
        </React.Suspense>
      )}

      {isSettingsOpen && (
        <React.Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            onSyncHeroPaused={setIsHeroAutoAdvancePaused}
          />
        </React.Suspense>
      )}

      {isProfilesOpen && (
        <React.Suspense fallback={null}>
          <ProfilesModal
            isOpen={isProfilesOpen}
            onClose={() => setIsProfilesOpen(false)}
            onProfileSwitched={(profile) => {
              setActiveProfileIsKids(Boolean(profile.isKids));
              addToast({
                title: `Switched to ${profile.name}`,
                description: profile.isKids ? 'Kids-safe catalog enabled.' : undefined,
                type: 'info'
              });
            }}
          />
        </React.Suspense>
      )}

      {isReportOpen && (
        <React.Suspense fallback={null}>
          <ReportProblemModal
            isOpen={isReportOpen}
            onClose={() => setIsReportOpen(false)}
            contextTitle={selectedMediaForPlay?.title || selectedMediaForDetail?.title}
            contextMediaType={selectedMediaForPlay?.media_type || selectedMediaForDetail?.media_type}
          />
        </React.Suspense>
      )}

      {isStatusOpen && (
        <React.Suspense fallback={null}>
          <StatusModal
            isOpen={isStatusOpen}
            onClose={() => setIsStatusOpen(false)}
          />
        </React.Suspense>
      )}

      {isPickOneOpen && (
        <React.Suspense fallback={null}>
          <PickOneModal
            isOpen={isPickOneOpen}
            onClose={() => setIsPickOneOpen(false)}
            items={viewItems}
            onPlay={handlePlayMedia}
            onMoreInfo={setSelectedMediaForDetail}
          />
        </React.Suspense>
      )}

      {isAiMoodOpen && (
        <React.Suspense fallback={null}>
          <AiMoodCuratorModal
            isOpen={isAiMoodOpen}
            onClose={() => setIsAiMoodOpen(false)}
            catalog={viewItems}
            onSelectMedia={setSelectedMediaForDetail}
          />
        </React.Suspense>
      )}

      {/* Direct App Sharing Modal */}
      {shareTarget && (
        <React.Suspense fallback={null}>
          <ShareModal
            media={shareTarget.media}
            isOpen={Boolean(shareTarget)}
            onClose={() => setShareTarget(null)}
            options={shareTarget.options}
          />
        </React.Suspense>
      )}

      {/* Confirm Clear Continue Watching Dialog */}
      {isConfirmingClearContinue && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-clear-continue-title"
          data-testid="confirm-clear-continue-dialog"
          className="fixed inset-0 z-[210] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-fade-in"
        >
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#12141d] p-6 shadow-2xl text-white">
            <h3 id="confirm-clear-continue-title" className="text-lg font-extrabold text-white">
              Clear Continue Watching?
            </h3>
            <p className="mt-2 text-xs text-white/65 leading-relaxed">
              Remove resume progress across all titles on this device?
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="cancel-clear-continue"
                onClick={() => setIsConfirmingClearContinue(false)}
                className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/12 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-clear-continue"
                onClick={handleClearContinueWatching}
                className="rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      )}

      {showEroticGate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="erotic-gate-title"
          data-testid="erotic-18-gate-modal"
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/82 backdrop-blur-md p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121216] p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.9)]">
            <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wider uppercase text-white">
              18+ Mature
            </span>
            <h3 id="erotic-gate-title" className="mt-3 text-xl font-extrabold tracking-tight">
              Mature Content
            </h3>
            <p className="mt-2 text-sm text-white/65 leading-relaxed">
              Confirm you are 18 or older to view mature titles.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="erotic-gate-cancel"
                onClick={() => {
                  setShowEroticGate(false);
                  setPendingEroticTab(false);
                }}
                className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/12 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="erotic-gate-confirm"
                onClick={() => {
                  setEroticConfirmed(true);
                  try {
                    sessionStorage.setItem('stardusty_erotic_18_ok', '1');
                  } catch {
                    // ignore storage error
                  }
                  setShowEroticGate(false);
                  if (pendingEroticTab) {
                    setActiveTab('nextpage');
                    setPendingEroticTab(false);
                  }
                  setSelectedGenreFilter('EROTIC');
                }}
                className="rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer"
              >
                I am 18+ · Enter
              </button>
            </div>
          </div>
        </div>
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
        onOpenReport={() => setIsReportOpen(true)}
        onOpenStatus={() => setIsStatusOpen(true)}
        onOpenRandom={() => setIsPickOneOpen(true)}
      />
    </div>
  );
}
