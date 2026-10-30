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
import { 
  Film, 
  Tv, 
  Search, 
  Heart, 
  Sparkles, 
  RotateCcw, 
  ShieldCheck, 
  ExternalLink,
  Github,
  Globe
} from 'lucide-react';

export default function App() {
  const {
    heroItem,
    nextHero,
    prevHero,
    categories,
    allItems,
    isLoading,
    refetch,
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

  // Filtered items based on activeTab and genre filter
  const tabFilteredItems = useMemo(() => {
    let result = allItems;

    if (activeTab === 'tv') {
      result = result.filter((item) => item.media_type === 'tv');
    } else if (activeTab === 'movies') {
      result = result.filter((item) => item.media_type === 'movie');
    } else if (activeTab === 'popular') {
      result = result.filter((item) => item.match_score >= 95);
    } else if (activeTab === 'mylist') {
      result = result.filter((item) => isInWatchlist(item.id) || isInWatchlist(item.tmdbId));
    }

    if (selectedGenreFilter !== 'All') {
      result = result.filter((item) => item.genres.includes(selectedGenreFilter));
    }

    return result;
  }, [allItems, activeTab, selectedGenreFilter, isInWatchlist]);

  // Tab specific hero item
  const currentTabHero = useMemo(() => {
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

  return (
    <div className="min-h-screen bg-[#141414] text-[#e5e5e5] font-sans selection:bg-[#E50914] selection:text-white flex flex-col">
      {/* Dark Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedGenreFilter('All');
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
        {/* If Active Search Query: Show Live Search Grid */}
        {searchQuery.trim() ? (
          <div className="pt-24 sm:pt-28 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between pb-6 border-b border-neutral-800">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                  <Search className="w-5 h-5 text-[#E50914]" />
                  Search Results for "{searchQuery}"
                </h1>
                <p className="text-xs text-neutral-400 mt-1">
                  Found {searchResults.length} matching titles across TMDB live catalogs
                </p>
              </div>

              <button
                onClick={() => setSearchQuery('')}
                className="text-xs text-neutral-400 hover:text-white underline"
              >
                Clear Search
              </button>
            </div>

            {searchResults.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 pt-6">
                {searchResults.map((item) => (
                  <div key={item.id} className="w-full">
                    <MediaCard
                      media={item}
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
                  Your search for "{searchQuery}" did not have any matches.
                </p>
                <div className="text-xs text-neutral-500 max-w-md mx-auto space-y-1">
                  <p>Suggestions:</p>
                  <p>• Try different keywords or actors</p>
                  <p>• Looking for a movie or TV show? Try searching by genre like "Sci-Fi" or "Action"</p>
                </div>
              </div>
            )}
          </div>
        ) : activeTab === 'mylist' ? (
          /* My Watchlist Tab View */
          <div className="pt-24 sm:pt-28 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="pb-6 border-b border-neutral-800">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <Heart className="w-6 h-6 text-[#E50914] fill-current" />
                My List
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                Your personal saved titles ready for instant streaming ({tabFilteredItems.length} titles)
              </p>
            </div>

            {tabFilteredItems.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 pt-6">
                {tabFilteredItems.map((item) => (
                  <div key={item.id} className="w-full">
                    <MediaCard
                      media={item}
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
                <h3 className="text-lg font-bold text-white">You haven’t added any titles to your list yet</h3>
                <p className="text-xs text-neutral-400">
                  Click the plus icon on any movie or TV series card to save it here for fast access.
                </p>
                <button
                  onClick={() => setActiveTab('home')}
                  className="px-6 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-semibold text-xs rounded transition-colors shadow-lg"
                >
                  Browse Trending Titles
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Standard Streaming View (Home, TV Shows, Movies, Popular) */
          <div>
            {/* Massive Movie Hero Banner */}
            <HeroBanner
              media={currentTabHero}
              onPlay={setSelectedMediaForPlay}
              onMoreInfo={setSelectedMediaForDetail}
              onNext={nextHero}
              onPrev={prevHero}
              isWatchlisted={currentTabHero ? isInWatchlist(currentTabHero.id) : false}
              onToggleWatchlist={handleWatchlistToggle}
            />

            {/* Sub-header Filter Strip for Tab Views */}
            {activeTab !== 'home' && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-2 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold text-white tracking-tight">
                    {activeTab === 'tv' && 'TV Series Catalog'}
                    {activeTab === 'movies' && 'Blockbuster Movies'}
                    {activeTab === 'popular' && 'New & Highly Rated'}
                  </h2>
                </div>

                {/* Genre Selector */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                  <span className="text-xs text-neutral-400 shrink-0">Genre:</span>
                  {allGenres.slice(0, 8).map((genre) => (
                    <button
                      key={genre}
                      onClick={() => setSelectedGenreFilter(genre)}
                      className={`text-xs px-3 py-1 rounded-full whitespace-nowrap transition-colors ${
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

            {/* Horizontal Scrolling Category Layout Lines */}
            <div className="relative -mt-10 sm:-mt-16 z-20 space-y-2 sm:space-y-4">
              {activeTab === 'home' ? (
                // Full curated category rows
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
                // Filtered Tab View Rows
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {tabFilteredItems.map((item) => (
                      <div key={item.id} className="w-full">
                        <MediaCard
                          media={item}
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
            </div>
          </div>
        )}
      </main>

      {/* Global Full-Screen Video Streaming Modal Overlay */}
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

      {/* Dark Footer */}
      <footer className="mt-auto border-t border-neutral-800/80 bg-[#101010] py-12 text-xs text-neutral-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="font-netflix text-2xl text-[#E50914] font-black">NETFLIX</span>
              <span className="text-neutral-400 font-bold">·</span>
              <span className="text-neutral-400">Open Source Streaming Platform</span>
            </div>

            <div className="flex items-center gap-4 text-neutral-400">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                SSL Stream Encryption
              </span>
              <span className="flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-neutral-400" />
                VidSrc Mirror v2.4
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[11px] text-neutral-400 py-4">
            <div className="space-y-2">
              <p className="hover:text-neutral-200 cursor-pointer">Audio Description</p>
              <p className="hover:text-neutral-200 cursor-pointer">Investor Relations</p>
              <p className="hover:text-neutral-200 cursor-pointer">Legal Notices</p>
            </div>
            <div className="space-y-2">
              <p className="hover:text-neutral-200 cursor-pointer">Help Center</p>
              <p className="hover:text-neutral-200 cursor-pointer">Jobs</p>
              <p className="hover:text-neutral-200 cursor-pointer">Cookie Preferences</p>
            </div>
            <div className="space-y-2">
              <p className="hover:text-neutral-200 cursor-pointer">Gift Cards</p>
              <p className="hover:text-neutral-200 cursor-pointer">Terms of Use</p>
              <p className="hover:text-neutral-200 cursor-pointer">Corporate Information</p>
            </div>
            <div className="space-y-2">
              <p className="hover:text-neutral-200 cursor-pointer">Media Center</p>
              <p className="hover:text-neutral-200 cursor-pointer">Privacy</p>
              <p className="hover:text-neutral-200 cursor-pointer">Contact Us</p>
            </div>
          </div>

          <div className="pt-4 border-t border-neutral-900 flex flex-col sm:flex-row items-center justify-between gap-3 text-neutral-500">
            <p>© 2026 Netflix Clone Enterprise. Built for high-performance open web streaming.</p>
            <p className="text-[11px]">Stream engine powered by TMDB feeds & open video embed protocols.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
