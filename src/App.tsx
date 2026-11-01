/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useTrendingMedia } from './hooks/useTrendingMedia';
import { Navbar, NavTab } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { MediaRow } from './components/MediaRow';
import { MediaCard } from './components/MediaCard';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { DetailModal } from './components/DetailModal';
import { TrailerModal } from './components/TrailerModal';
import { Toast, ToastMessage } from './components/Toast';
import { MediaItem } from './types/media';
import { Search, Heart, Flame, Trophy, Film, Sparkles } from 'lucide-react';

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
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem('flix_watch_history', JSON.stringify(watchHistory));
    } catch {
      addToast({ title: 'History could not be saved', description: 'Browser storage is unavailable.', type: 'warning' });
    }
  }, [watchHistory]);

  useEffect(() => {
    try {
      localStorage.setItem('flix_trailer_history', JSON.stringify(trailerHistory));
    } catch {
      addToast({ title: 'Trailer history could not be saved', description: 'Browser storage is unavailable.', type: 'warning' });
    }
  }, [trailerHistory]);

  const handlePlayMedia = (item: MediaItem) => {
    const key = getMediaKey(item);
    const snapshot = makeHistorySnapshot(item);
    setWatchHistory((previous) =>
      [snapshot, ...previous.filter((entry) => getMediaKey(entry) !== key)].slice(0, 50)
    );
    setSelectedMediaForPlay(item);
  };

  const handleWatchTrailer = async (item: MediaItem) => {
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
  };

  const handleTrailerViewed = (item: MediaItem) => {
    const key = getMediaKey(item);
    const snapshot = makeHistorySnapshot(item);
    setTrailerHistory((previous) =>
      [snapshot, ...previous.filter((entry) => getMediaKey(entry) !== key)].slice(0, 50)
    );
  };

  const addToast = (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => {
    const newToast: ToastMessage = {
      id: `${Date.now()}-${Math.random()}`,
      ...msg
    };
    setToasts((prev) => [...prev.slice(-3), newToast]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
    }, 4000);
  };

  const handleWatchlistToggle = (id: number | string) => {
    const isAdding = !isInWatchlist(id);
    toggleWatchlist(id);
    const item = allItems.find((i) => i.id === id || i.tmdbId === id);
    addToast({
      title: isAdding ? 'Added to My List' : 'Removed from My List',
      description: item ? item.title : undefined,
      type: isAdding ? 'success' : 'info'
    });
  };

  const handleLikeToggle = (id: number | string) => {
    const isCurrentlyLiked = isLiked(id);
    toggleLike(id);
    const item = allItems.find((i) => i.id === id || i.tmdbId === id);
    addToast({
      title: isCurrentlyLiked ? 'Removed Rating' : 'Marked as Favorite',
      description: item ? item.title : undefined,
      type: 'info'
    });
  };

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
    let result = viewItems;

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

    return result;
  }, [viewItems, activeTab, selectedGenreFilter, selectedLetterFilter, isInWatchlist]);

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
      return             searchResults.filter(
        (i) => i.genres.some((g) => g.toLowerCase().includes('bollywood')) || i.category === 'bollywood'
      );
    if (searchTypeFilter === 'pakistani')
      return             searchResults.filter(
        (i) => i.genres.some((g) => g.toLowerCase().includes('pakistani')) || i.category === 'pakistani'
      );
    return searchResults;
  }, [searchResults, searchTypeFilter]);

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setSelectedGenreFilter('All');
    setSelectedLetterFilter('ALL');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#0a0a0a] text-[#f5f5f5] font-sans selection:bg-[#d93444] selection:text-[#0a0a0a] flex flex-col">
      {/* Unified Dark Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        watchlistCount={watchlist.length}
        onPlayMedia={handlePlayMedia}
        onShowDetails={setSelectedMediaForDetail}
        recentItems={viewItems}
      />

      {/* Main Streaming View */}
      <main className="flix-content flex-1 pb-16">
        {/* If Active Search Query: Show Live Multi-Search Grid */}
        {searchQuery.trim() ? (
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-6 border-b border-neutral-800 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2 truncate">
                    <Search className="w-5 h-5 text-[#f04452] shrink-0" />
                    <span className="truncate">Search Results for "{searchQuery}"</span>
                  </h1>
                  <p className="text-xs text-neutral-400 mt-1">
                    {searchResults.length} {searchResults.length === 1 ? 'title' : 'titles'}
                  </p>
                </div>

                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSearchTypeFilter('all');
                  }}
                  className="text-xs text-neutral-300 hover:text-white underline cursor-pointer shrink-0"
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
                    className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      searchTypeFilter === pill.id
                        ? 'bg-white text-black font-bold shadow'
                        : 'bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-800'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredSearchResults.length > 0 ? (
              <div className="flix-grid grid gap-3 sm:gap-5 lg:gap-6 pt-6">
                {filteredSearchResults.map((item) => (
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
                <p className="text-neutral-400 text-sm">
                  No matching titles found in "{searchTypeFilter}" for "{searchQuery}".
                </p>
                <button
                  onClick={() => setSearchTypeFilter('all')}
                  className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-white text-xs rounded-md cursor-pointer"
                >
                  Show All Results
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'myflix' ? (
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto pb-16">
            <div className="px-4 sm:px-6 lg:px-8 pb-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#ff6670]">Your profile</p>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-white mt-1">My FLIX</h1>
              <p className="text-sm text-neutral-400 mt-2">
                Your viewing activity and saved titles stay on this device.
              </p>
            </div>
            {[
              {
                title: 'Continue Watching',
                subtitle: 'Titles you started · playback position is not available from current sources',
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
            ].map((section) => (
              <section key={section.title} className="mb-6">
                {section.items.length > 0 ? (
                  <MediaRow
                    title={section.title}
                    subtitle={section.subtitle}
                    items={section.items}
                    onPlay={handlePlayMedia}
                    onMoreInfo={setSelectedMediaForDetail}
                    isInWatchlist={isInWatchlist}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked}
                    onToggleLike={handleLikeToggle}
                  />
                ) : (
                  <div className="px-4 sm:px-6 lg:px-8">
                    <h2 className="text-base sm:text-lg font-bold text-white">{section.title}</h2>
                    <p className="text-xs text-neutral-500 mt-1">{section.subtitle}</p>
                    <p className="text-sm text-neutral-400 mt-4 rounded-lg border border-white/10 bg-neutral-900/50 px-4 py-5">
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
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-6 border-b border-neutral-800">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <Heart className="w-6 h-6 text-[#f04452] fill-current" />
                <span>My List</span>
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                Your saved movies and series ({tabFilteredItems.length} titles)
              </p>
            </div>

            {tabFilteredItems.length > 0 ? (
              <div className="flix-grid grid gap-3 sm:gap-5 lg:gap-6 pt-6">
                {tabFilteredItems.map((item) => (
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
                <div className="w-16 h-16 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center mx-auto text-neutral-500">
                  <Heart className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-white">Your list is currently empty</h3>
                <p className="text-xs text-neutral-400">
                  Add movies, series, anime, Bollywood, and dramas to your list to easily watch them later.
                </p>
                <button
                  onClick={() => setActiveTab('home')}
                  className="px-6 py-2.5 bg-[#d93444] hover:bg-[#b92736] text-white font-semibold text-xs rounded transition-colors shadow-lg cursor-pointer"
                >
                  Browse Popular Titles
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'atoz' ? (
          /* A to Z Complete Catalog Explorer */
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-4 border-b border-neutral-800 space-y-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2">
                <Film className="w-6 h-6 text-[#f04452]" />
                <span>A to Z Complete Catalog Explorer</span>
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400">
                Browse titles alphabetically ({tabFilteredItems.length} shown)
              </p>

              {/* Alphabet Letter Filter */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2 font-mono text-xs">
                <span className="text-neutral-400 text-xs font-sans mr-1 shrink-0">Letter:</span>
                {ALPHABET.map((char) => (
                  <button
                    key={char}
                    onClick={() => setSelectedLetterFilter(char)}
                    data-testid={`atoz-letter-${char}`}
                    className={`w-7 h-7 rounded flex items-center justify-center font-bold transition-colors cursor-pointer shrink-0 ${
                      selectedLetterFilter === char
                        ? 'bg-[#d93444] text-white shadow-md'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white hover:bg-neutral-800'
                    }`}
                  >
                    {char}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid of titles */}
            <div className="flix-grid grid gap-3 sm:gap-5 lg:gap-6 pt-6">
              {tabFilteredItems.map((item) => (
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
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-2 flex flex-wrap items-center justify-between gap-4">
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
                        <Flame className="w-5 h-5 text-red-400" />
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
                  <span className="text-xs text-neutral-400 shrink-0">Genre:</span>
                  {allGenres.slice(0, 8).map((genre) => (
                    <button
                      key={genre}
                      onClick={() => setSelectedGenreFilter(genre)}
                      className={`text-xs px-3 py-1.5 rounded-md whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                        selectedGenreFilter === genre
                          ? 'bg-[#d93444] text-white font-bold'
                          : 'bg-neutral-800/80 text-neutral-400 hover:text-white hover:bg-neutral-700'
                      }`}
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Category Rows / Filtered Grid */}
            <div className="relative mt-2 sm:-mt-4 lg:-mt-8 z-20 space-y-2 sm:space-y-4">
              {activeTab === 'home' ? (
                <>
                  {historyItems.length > 0 && (
                    <MediaRow
                      title="Continue Watching"
                      subtitle="Pick up a title you started"
                      items={historyItems.slice(0, 12)}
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
                  {visibleCategories.filter((category) => category.id !== 'my_list').map((category) => (
                    <MediaRow
                      key={category.id}
                      title={category.title}
                      subtitle={category.subtitle}
                      items={category.items}
                      isTop10={category.isTop10}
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
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                  <div className="flix-grid grid gap-3 sm:gap-5 lg:gap-6">
                    {tabFilteredItems.map((item) => (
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
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 flex flex-col items-center justify-center gap-2">
                <button
                  onClick={loadMore}
                  disabled={isFetching}
                  className="px-6 py-2.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-xs font-semibold text-neutral-200 hover:text-white transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#f04452]" />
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

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {/* FLIX footer */}
      <footer className="mt-auto border-t border-white/10 bg-[#070c14] py-12 sm:py-14 text-xs text-neutral-500">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex items-center gap-2">
            <span className="flix-wordmark text-xl"><span className="flix-symbol">F</span><span>FLIX</span></span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[12px] text-neutral-400 py-2">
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

          <p className="text-[11px] text-neutral-500">
            © 2026 FLIX · Your next favorite is waiting.
          </p>
        </div>
      </footer>
    </div>
  );
}
