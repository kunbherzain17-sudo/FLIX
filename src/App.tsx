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
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { DetailModal } from './components/DetailModal';
import { TrailerModal } from './components/TrailerModal';
import { OttModal } from './components/OttModal';
import { getOttPlatformById } from './data/ottPlatforms';
import { Toast, ToastMessage } from './components/Toast';
import { MediaItem } from './types/media';
import { Search, Heart, Flame, Trophy, Film, Sparkles, Clapperboard } from 'lucide-react';

const ALPHABET = ['ALL', '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

function getMediaKey(item: MediaItem): string {
  return `${item.media_type}:${item.id}`;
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
        Array.isArray(item.genres)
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
    catalogNote: item.catalogNote
  };
}

export default function App() {
  const {
    heroItem,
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
    toggleLike
  } = useTrendingMedia();

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedMediaForPlay, setSelectedMediaForPlay] = useState<MediaItem | null>(null);
  const [selectedMediaForDetail, setSelectedMediaForDetail] = useState<MediaItem | null>(null);
  const [selectedTrailer, setSelectedTrailer] = useState<{ media: MediaItem; key: string } | null>(null);
  const [watchHistory, setWatchHistory] = useState<MediaItem[]>(() => readMediaHistory('flix_watch_history'));
  const [trailerHistory, setTrailerHistory] = useState<MediaItem[]>(() => readMediaHistory('flix_trailer_history'));
  const [selectedGenreFilter, setSelectedGenreFilter] = useState<string>('All');
  const [selectedLetterFilter, setSelectedLetterFilter] = useState<string>('ALL');
  const [searchTypeFilter, setSearchTypeFilter] = useState<'all' | 'movie' | 'tv' | 'anime' | 'kdrama' | 'bollywood' | 'pakistani'>('all');
  const [isOttModalOpen, setIsOttModalOpen] = useState<boolean>(false);
  const [selectedOttPlatformId, setSelectedOttPlatformId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [visibleHomeRowsCount, setVisibleHomeRowsCount] = useState<number>(8);
  const [visibleGridCount, setVisibleGridCount] = useState<number>(40);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const allItemsRef = useRef<MediaItem[]>(allItems);
  allItemsRef.current = allItems;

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
      const response = await fetch(
        `/api/trailer?type=${encodeURIComponent(item.media_type)}&id=${encodeURIComponent(String(item.tmdbId))}`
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

  const viewItems = allItems;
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

  // Filtered items based on activeTab, letter filter, and genre filter
  const tabFilteredItems = useMemo(() => {
    let result = viewItems.filter((item) => activeTab === 'mylist' || item.catalogStatus !== 'coming-soon');

    if (activeTab === 'tv') {
      result = result.filter((item) => item.media_type === 'tv' && item.category !== 'anime');
    } else if (activeTab === 'movies') {
      result = result.filter((item) => item.media_type === 'movie' && item.category !== 'anime');
    } else if (activeTab === 'bollywood') {
      result = result.filter((item) => item.category === 'bollywood' || item.genres.includes('Bollywood'));
    } else if (activeTab === 'sports') {
      result = result.filter((item) => item.category === 'sports' || item.genres.includes('Sports'));
    } else if (activeTab === 'anime') {
      result = result.filter((item) => item.category === 'anime' || item.genres.includes('Anime') || item.genres.includes('Animation'));
    } else if (activeTab === 'kdrama') {
      result = result.filter((item) => item.category === 'kdrama' || item.genres.includes('K-Drama'));
    } else if (activeTab === 'pakistani') {
      result = result.filter((item) => item.category === 'pakistani' || item.genres.some((g) => g.toLowerCase().includes('pakistani')));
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

    return result;
  }, [viewItems, activeTab, selectedGenreFilter, selectedLetterFilter, isInWatchlist, selectedOttPlatformId]);

  const selectedOttPlatform = useMemo(() => {
    return getOttPlatformById(selectedOttPlatformId || undefined);
  }, [selectedOttPlatformId]);

  // Tab specific hero item
  const currentTabHero = useMemo(() => {
    if (activeTab === 'bollywood') {
      return viewItems.find((i) => i.category === 'bollywood' && i.backdrop_path) || heroItem;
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
      return viewItems.find((i) => i.category === 'pakistani' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'tv') {
      return viewItems.find((i) => i.media_type === 'tv' && i.backdrop_path) || heroItem;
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
    if (searchTypeFilter === 'all') return searchResults;
    if (searchTypeFilter === 'movie') return searchResults.filter((i) => i.media_type === 'movie');
    if (searchTypeFilter === 'tv') return searchResults.filter((i) => i.media_type === 'tv');
    if (searchTypeFilter === 'anime')
      return searchResults.filter((i) =>
        i.genres.some((g) => g.toLowerCase().includes('anime') || g.toLowerCase().includes('animation'))
      );
    if (searchTypeFilter === 'kdrama')
      return searchResults.filter((i) =>
        i.genres.some((g) => g.toLowerCase().includes('drama') || g.toLowerCase().includes('k-drama'))
      );
    if (searchTypeFilter === 'bollywood')
      return searchResults.filter(
        (i) => i.genres.some((g) => g.toLowerCase().includes('bollywood')) || i.category === 'bollywood'
      );
    if (searchTypeFilter === 'pakistani')
      return searchResults.filter(
        (i) => i.genres.some((g) => g.toLowerCase().includes('pakistani')) || i.category === 'pakistani'
      );
    return searchResults;
  }, [searchResults, searchTypeFilter]);

  const homeCategories = useMemo(
    () => visibleCategories.filter((category) => category.id !== 'my_list'),
    [visibleCategories]
  );

  const catalogUpdateItems = useMemo(
    () =>
      viewItems.filter(
        (item) => item.catalogStatus === 'new-episode' || item.catalogStatus === 'coming-soon'
      ),
    [viewItems]
  );

  // Lock background page scroll when any modal is active
  useEffect(() => {
    const isModalOpen = Boolean(
      selectedMediaForPlay || selectedMediaForDetail || selectedTrailer
    );
    if (isModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedMediaForPlay, selectedMediaForDetail, selectedTrailer]);

  // Reset progressive grid count when switching tabs or filters
  useEffect(() => {
    setVisibleGridCount(40);
  }, [activeTab, selectedGenreFilter, selectedLetterFilter, searchQuery, searchTypeFilter]);

  // Automatic bottom sentinel IntersectionObserver for seamless infinite scroll
  useEffect(() => {
    const sentinel = bottomSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;

        if (activeTab === 'home') {
          if (visibleHomeRowsCount < homeCategories.length) {
            setVisibleHomeRowsCount((prev) => Math.min(homeCategories.length, prev + 4));
          } else {
            loadMore();
            setVisibleHomeRowsCount((prev) => prev + 4);
          }
        } else {
          if (visibleGridCount < tabFilteredItems.length) {
            setVisibleGridCount((prev) => Math.min(tabFilteredItems.length, prev + 40));
          } else {
            loadMore();
            setVisibleGridCount((prev) => prev + 40);
          }
        }
      },
      { rootMargin: '900px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeTab,
    visibleHomeRowsCount,
    homeCategories.length,
    visibleGridCount,
    tabFilteredItems.length,
    loadMore
  ]);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setSelectedGenreFilter('All');
    setSelectedLetterFilter('ALL');
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#141414] text-white font-sans selection:bg-[#E50914] selection:text-white flex flex-col">
      {/* Unified Dark Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        watchlistCount={watchlist.length}
        onPlayMedia={handlePlayMedia}
        onShowDetails={setSelectedMediaForDetail}
        recentItems={catalogUpdateItems}
        onOpenOttModal={() => setIsOttModalOpen(true)}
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
                  <span className="text-[10px] bg-[#46d369]/20 border border-[#46d369]/40 text-[#46d369] font-bold px-2 py-0.5 rounded">
                    1080p Ultra HD · Zero Ads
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
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12">
            <div className="pb-6 border-b border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2 truncate">
                    <Search className="w-5 h-5 text-[#E50914] shrink-0" />
                    <span className="truncate">Search Results for "{searchQuery}"</span>
                  </h1>
                  <p className="text-xs text-[#808080] mt-1">
                    {searchResults.length} {searchResults.length === 1 ? 'title' : 'titles'}
                  </p>
                </div>

                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSearchTypeFilter('all');
                  }}
                  className="text-xs text-[#b3b3b3] hover:text-white underline cursor-pointer shrink-0"
                >
                  Clear Search
                </button>
              </div>

              {/* Search Category Filter Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {[
                  { id: 'all', label: 'All Results' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'tv', label: 'TV Shows' },
                  { id: 'bollywood', label: 'Bollywood & Hindi' },
                  { id: 'pakistani', label: 'Pakistani Dramas' },
                  { id: 'anime', label: 'Anime' },
                  { id: 'kdrama', label: 'Asian & K-Drama' }
                ].map((pill) => (
                  <button
                    key={pill.id}
                    onClick={() => setSearchTypeFilter(pill.id as any)}
                    className={`px-3.5 py-1.5 rounded-[4px] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      searchTypeFilter === pill.id
                        ? 'bg-white text-black font-bold shadow'
                        : 'bg-[#2f2f2f] text-[#b3b3b3] hover:text-white hover:bg-[#3f3f3f]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredSearchResults.length > 0 ? (
              <div className="flix-grid grid gap-3 sm:gap-4 lg:gap-5 pt-6">
                {filteredSearchResults.slice(0, visibleGridCount).map((item) => (
                  <div key={item.id} className="w-full min-w-0">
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
              <div className="py-20 text-center space-y-4">
                <p className="text-[#808080] text-sm">
                  No matching titles found in "{searchTypeFilter}" for "{searchQuery}".
                </p>
                <button
                  onClick={() => setSearchTypeFilter('all')}
                  className="px-4 py-2 bg-[#2f2f2f] hover:bg-[#3f3f3f] text-white text-xs rounded-[4px] cursor-pointer"
                >
                  Show All Results
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'myflix' ? (
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1600px] mx-auto pb-16">
            <div className="px-4 sm:px-6 lg:px-12 pb-6">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.24em] text-[#e5e5e5]">
                <span className="flix-kicker-mark">F</span>
                <span>Account & Activity</span>
              </div>
              <h1 className="flix-display text-3xl sm:text-5xl font-normal uppercase text-white mt-2">My FLIX</h1>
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
                subtitle: 'Official trailers opened from FLIX',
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
                  <div className="px-4 sm:px-6 lg:px-12">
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
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12">
            <div className="pb-6 border-b border-white/10">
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
                  <div key={item.id} className="w-full min-w-0">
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
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12">
            <div className="pb-4 border-b border-white/10 space-y-3">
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
                <div key={item.id} className="w-full min-w-0">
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
                      : `Load more titles (${Math.min(visibleGridCount, tabFilteredItems.length)} of ${tabFilteredItems.length.toLocaleString()})`}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Standard Streaming View (Home, TV Shows, Movies, Bollywood, Sports, Anime, Asian & K-Drama, Popular) */
          <div>
            {/* Cinematic Hero Banner */}
            <HeroBanner
              media={currentTabHero}
              onPlay={handlePlayMedia}
              onMoreInfo={setSelectedMediaForDetail}
              onNext={nextHero}
              onPrev={prevHero}
              isWatchlisted={currentTabHero ? isInWatchlist(currentTabHero.id) : false}
              onToggleWatchlist={handleWatchlistToggle}
            />

            {/* Sub-header Filter Strip for Category Views */}
            {activeTab !== 'home' && (
              <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 pt-5 pb-2 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2">
                    {activeTab === 'tv' && 'TV Shows'}
                    {activeTab === 'movies' && 'Movies'}
                    {activeTab === 'bollywood' && 'Bollywood & Hindi Cinema'}
                    {activeTab === 'sports' && (
                      <>
                        <Trophy className="w-5 h-5 text-amber-400" />
                        <span>Sports & Championship Documentaries</span>
                      </>
                    )}
                    {activeTab === 'anime' && (
                      <>
                        <Flame className="w-5 h-5 text-[#E50914]" />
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
                  <span className="text-xs text-[#808080] shrink-0">Genres:</span>
                  {allGenres.slice(0, 8).map((genre) => (
                    <button
                      key={genre}
                      onClick={() => setSelectedGenreFilter(genre)}
                      className={`text-xs px-3 py-1.5 rounded-[4px] whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                        selectedGenreFilter === genre
                          ? 'bg-[#E50914] text-white font-bold'
                          : 'bg-black/80 border border-white/25 text-[#e5e5e5] hover:bg-white/10'
                      }`}
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Category Rows / Filtered Grid */}
            <div className="relative mt-1 sm:-mt-4 lg:-mt-8 z-20 space-y-1 sm:space-y-2.5">
              {activeTab === 'home' ? (
                <>
                  {historyItems.length > 0 && (
                    <MediaRow
                      title="Continue Watching for You"
                      subtitle="Pick up where you left off"
                      items={historyItems.slice(0, 12)}
                      eager
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isInWatchlist={isInWatchlist}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked}
                      onToggleLike={handleLikeToggle}
                    />
                  )}
                  {myListItems.length > 0 && (
                    <MediaRow
                      title="My List"
                      subtitle="Saved for later"
                      items={myListItems}
                      eager
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isInWatchlist={isInWatchlist}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked}
                      onToggleLike={handleLikeToggle}
                    />
                  )}
                  {trailerItems.length > 0 && (
                    <MediaRow
                      title="Trailers You’ve Watched"
                      items={trailerItems}
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isInWatchlist={isInWatchlist}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked}
                      onToggleLike={handleLikeToggle}
                    />
                  )}
                  {homeCategories.slice(0, visibleHomeRowsCount).map((category, idx) => (
                    <MediaRow
                      key={category.id}
                      title={category.title}
                      subtitle={category.subtitle}
                      items={category.items}
                      isTop10={category.isTop10}
                      eager={idx < 2}
                      onPlay={handlePlayMedia}
                      onMoreInfo={setSelectedMediaForDetail}
                      isInWatchlist={isInWatchlist}
                      onToggleWatchlist={handleWatchlistToggle}
                      isLiked={isLiked}
                      onToggleLike={handleLikeToggle}
                    />
                  ))}
                </>
              ) : (
                <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 pt-4">
                  <div className="flix-grid grid gap-3 sm:gap-4 lg:gap-5">
                    {tabFilteredItems.slice(0, visibleGridCount).map((item) => (
                      <div key={item.id} className="w-full min-w-0">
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
              <div
                ref={bottomSentinelRef}
                className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 pt-8 flex flex-col items-center justify-center gap-2"
              >
                <button
                  onClick={() => {
                    if (activeTab === 'home' && visibleHomeRowsCount < homeCategories.length) {
                      setVisibleHomeRowsCount((prev) => Math.min(homeCategories.length, prev + 6));
                    } else if (activeTab !== 'home' && visibleGridCount < tabFilteredItems.length) {
                      setVisibleGridCount((prev) => Math.min(tabFilteredItems.length, prev + 40));
                    } else {
                      loadMore();
                      if (activeTab === 'home') {
                        setVisibleHomeRowsCount((prev) => prev + 6);
                      } else {
                        setVisibleGridCount((prev) => prev + 40);
                      }
                    }
                  }}
                  disabled={isFetching && visibleHomeRowsCount >= homeCategories.length && visibleGridCount >= tabFilteredItems.length}
                  className="px-6 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#333333] border border-white/15 text-xs font-semibold text-[#e5e5e5] hover:text-white transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E50914]" />
                  <span>
                    {isFetching
                      ? `Updating catalog · ${allItems.length.toLocaleString()} titles ready...`
                      : `Load more titles (${allItems.length.toLocaleString()} loaded)`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Global Video Streaming Modal Overlay */}
      {selectedMediaForPlay && (
        <VideoPlayerModal
          media={selectedMediaForPlay}
          onClose={() => setSelectedMediaForPlay(null)}
          onNotify={addToast}
        />
      )}

      {/* Media Detail & More Info Modal */}
      {selectedMediaForDetail && (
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
      )}

      {selectedTrailer && (
        <TrailerModal
          media={selectedTrailer.media}
          trailerKey={selectedTrailer.key}
          onClose={() => setSelectedTrailer(null)}
          onViewed={handleTrailerViewed}
        />
      )}

      {/* 45+ OTT Platforms Browser Modal matching User Screenshots 1-4 */}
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
                description: `Catalog filtered for ${p.name} titles (1080p Ultra HD).`,
                type: 'success'
              });
            }
          }
        }}
      />

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {/* Authentic #141414 FLIX Footer */}
      <footer className="mt-auto border-t border-white/10 bg-[#141414] py-12 sm:py-16 text-[13px] text-[#808080]">
        <div className="max-w-[1000px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex items-center gap-2">
            <span className="flix-wordmark text-2xl">FLIX</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[13px] text-[#808080] py-2">
            <div className="space-y-3">
              <p className="hover:underline cursor-pointer">Audio Description</p>
              <p className="hover:underline cursor-pointer">Investor Relations</p>
              <p className="hover:underline cursor-pointer">Legal Notices</p>
            </div>
            <div className="space-y-3">
              <p className="hover:underline cursor-pointer">Help Center</p>
              <p className="hover:underline cursor-pointer">Jobs</p>
              <p className="hover:underline cursor-pointer">Cookie Preferences</p>
            </div>
            <div className="space-y-3">
              <p className="hover:underline cursor-pointer">Gift Cards</p>
              <p className="hover:underline cursor-pointer">Terms of Use</p>
              <p className="hover:underline cursor-pointer">Corporate Information</p>
            </div>
            <div className="space-y-3">
              <p className="hover:underline cursor-pointer">Media Center</p>
              <p className="hover:underline cursor-pointer">Privacy</p>
              <p className="hover:underline cursor-pointer">Contact Us</p>
            </div>
          </div>

          <div>
            <button
              type="button"
              className="border border-[#808080] hover:text-white hover:border-white px-2.5 py-1.5 text-[12px] text-[#808080] transition-colors cursor-pointer"
            >
              Service Code
            </button>
          </div>

          <p className="text-[11px] text-[#808080]">
            © 2026 FLIX, Inc.
          </p>
        </div>
      </footer>
    </div>
  );
}
