/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useTrendingMedia } from './hooks/useTrendingMedia';
import { Navbar, NavTab } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { MediaRow } from './components/MediaRow';
import { MediaCard } from './components/MediaCard';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { DetailModal } from './components/DetailModal';
import { Toast, ToastMessage } from './components/Toast';
import { MediaItem } from './types/media';
import { Search, Heart, Flame, Trophy, Film, Sparkles } from 'lucide-react';

const ALPHABET = ['ALL', '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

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
  const [selectedGenreFilter, setSelectedGenreFilter] = useState<string>('All');
  const [selectedLetterFilter, setSelectedLetterFilter] = useState<string>('ALL');
  const [searchTypeFilter, setSearchTypeFilter] = useState<'all' | 'movie' | 'tv' | 'anime' | 'kdrama' | 'bollywood' | 'pakistani'>('all');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  // Genre options for filtering
  const allGenres = useMemo(() => {
    const set = new Set<string>();
    allItems.forEach((item) => item.genres.forEach((g) => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [allItems]);

  // Filtered items based on activeTab, letter filter, and genre filter
  const tabFilteredItems = useMemo(() => {
    let result = allItems;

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
  }, [allItems, activeTab, selectedGenreFilter, selectedLetterFilter, isInWatchlist]);

  // Tab specific hero item
  const currentTabHero = useMemo(() => {
    if (activeTab === 'bollywood') {
      return allItems.find((i) => i.category === 'bollywood' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'sports') {
      return allItems.find((i) => i.category === 'sports' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'anime') {
      return allItems.find((i) => i.category === 'anime' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'kdrama') {
      return allItems.find((i) => i.category === 'kdrama' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'pakistani') {
      return allItems.find((i) => i.category === 'pakistani' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'tv') {
      return allItems.find((i) => i.media_type === 'tv' && i.backdrop_path) || heroItem;
    }
    if (activeTab === 'movies') {
      return allItems.find((i) => i.media_type === 'movie' && i.backdrop_path) || heroItem;
    }
    return heroItem;
  }, [activeTab, allItems, heroItem]);

  // Recommendations for modal
  const modalSimilarItems = useMemo(() => {
    if (!selectedMediaForDetail) return [];
    return allItems
      .filter(
        (i) =>
          i.id !== selectedMediaForDetail.id &&
          i.genres.some((g) => selectedMediaForDetail.genres.includes(g))
      )
      .slice(0, 6);
  }, [selectedMediaForDetail, allItems]);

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

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#141414] text-[#e5e5e5] font-sans selection:bg-[#E50914] selection:text-white flex flex-col">
      {/* Unified Dark Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedGenreFilter('All');
          setSelectedLetterFilter('ALL');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        watchlistCount={watchlist.length}
        onPlayMedia={setSelectedMediaForPlay}
        recentItems={allItems}
      />

      {/* Main Streaming View */}
      <main className="flex-1 pb-16">
        {/* If Active Search Query: Show Live Multi-Search Grid */}
        {searchQuery.trim() ? (
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-6 border-b border-neutral-800 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2 truncate">
                    <Search className="w-5 h-5 text-[#E50914] shrink-0" />
                    <span className="truncate">Search Results for "{searchQuery}"</span>
                  </h1>
                  <p className="text-xs text-neutral-400 mt-1">
                    {searchResults.length} titles found across global streaming index · 1080p Full HD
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
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 sm:gap-6 pt-6">
                {filteredSearchResults.map((item) => (
                  <div key={item.id} className="w-full min-w-0">
                    <MediaCard
                      media={item}
                      layout="grid"
                      onPlay={setSelectedMediaForPlay}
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
        ) : activeTab === 'mylist' ? (
          /* My Watchlist Tab View */
          <div className="pt-28 sm:pt-32 xl:pt-24 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-6 border-b border-neutral-800">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <Heart className="w-6 h-6 text-[#E50914] fill-current" />
                <span>My List</span>
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                Your saved movies and series ({tabFilteredItems.length} titles)
              </p>
            </div>

            {tabFilteredItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 sm:gap-6 pt-6">
                {tabFilteredItems.map((item) => (
                  <div key={item.id} className="w-full min-w-0">
                    <MediaCard
                      media={item}
                      layout="grid"
                      onPlay={setSelectedMediaForPlay}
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
                  className="px-6 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-semibold text-xs rounded transition-colors shadow-lg cursor-pointer"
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
                <Film className="w-6 h-6 text-[#E50914]" />
                <span>A to Z Complete Catalog Explorer</span>
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400">
                Browse our 40,000+ title streaming library in alphabetical order ({tabFilteredItems.length} titles shown)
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
                        ? 'bg-[#E50914] text-white shadow-md'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white hover:bg-neutral-800'
                    }`}
                  >
                    {char}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid of titles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 sm:gap-6 pt-6">
              {tabFilteredItems.map((item) => (
                <div key={item.id} className="w-full min-w-0">
                  <MediaCard
                    media={item}
                    layout="grid"
                    onPlay={setSelectedMediaForPlay}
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
              onPlay={setSelectedMediaForPlay}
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
                          ? 'bg-[#E50914] text-white font-bold'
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
                categories.map((category) => (
                  <MediaRow
                    key={category.id}
                    title={category.title}
                    subtitle={category.subtitle}
                    items={category.items}
                    isTop10={category.isTop10}
                    onPlay={setSelectedMediaForPlay}
                    onMoreInfo={setSelectedMediaForDetail}
                    isInWatchlist={isInWatchlist}
                    onToggleWatchlist={handleWatchlistToggle}
                    isLiked={isLiked}
                    onToggleLike={handleLikeToggle}
                  />
                ))
              ) : (
                <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 sm:gap-6">
                    {tabFilteredItems.map((item) => (
                      <div key={item.id} className="w-full min-w-0">
                        <MediaCard
                          media={item}
                          layout="grid"
                          onPlay={setSelectedMediaForPlay}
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
                  <Sparkles className="w-3.5 h-3.5 text-[#E50914]" />
                  <span>
                    {isFetching
                      ? `Ingesting Global Streams (${allItems.length.toLocaleString()} Cached)...`
                      : `Load More from 40,000+ Global Index (${allItems.length.toLocaleString()} Loaded)`}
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
          onPlay={setSelectedMediaForPlay}
          isWatchlisted={isInWatchlist(selectedMediaForDetail.id)}
          onToggleWatchlist={handleWatchlistToggle}
          isLiked={isLiked(selectedMediaForDetail.id)}
          onToggleLike={handleLikeToggle}
          similarItems={modalSimilarItems}
          onSelectSimilar={setSelectedMediaForDetail}
          onNotify={addToast}
        />
      )}

      {/* Toast Notification Container */}
      <Toast toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {/* Authentic Netflix Dark Footer */}
      <footer className="mt-auto border-t border-neutral-800/60 bg-[#101010] py-12 sm:py-14 text-xs text-neutral-500">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex items-center gap-2">
            <span className="font-netflix text-2xl text-[#E50914] font-black">NETFLIX</span>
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
            © 1997-2026 Netflix, Inc. · 1080p HD Streaming Platform
          </p>
        </div>
      </footer>
    </div>
  );
}
