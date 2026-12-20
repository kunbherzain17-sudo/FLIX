import React, { useRef, useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';
import { SponsoredCard } from './SponsoredCard';
import { NavTab } from './Navbar';
import { MONETIZATION_CONFIG } from '../config/monetization';
import { buildFeedWithSponsoredSlots } from '../utils/monetizationEngine';
import {
  SearchSortMode,
  SearchTypeFilter,
  SWEETFOX_SEARCH_GENRES
} from '../utils/searchDiscovery';

interface SearchExperienceProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isSearchInputVisible?: boolean;
  onRequestShowInput?: () => void;
  onSubmitSearch?: () => void;
  onClearSearch: () => void;
  typeFilter: SearchTypeFilter;
  onTypeFilterChange: (type: SearchTypeFilter) => void;
  sortMode: SearchSortMode;
  onSortModeChange: (sort: SearchSortMode) => void;
  genreFilter: string;
  onGenreFilterChange: (genre: string) => void;
  recentSearches: readonly string[];
  onSelectRecentSearch: (query: string) => void;
  onClearRecentSearches: () => void;
  filteredResults: readonly MediaItem[];
  totalRawCount: number;
  trendingItems: readonly MediaItem[];
  visibleGridCount: number;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
  onShare?: (item: MediaItem) => void;
  onSelectTab?: (tab: NavTab) => void;
}

export const SearchExperience: React.FC<SearchExperienceProps> = ({
  searchQuery,
  onSearchChange,
  isSearchInputVisible = true,
  onRequestShowInput,
  onSubmitSearch,
  onClearSearch,
  typeFilter,
  onTypeFilterChange,
  sortMode,
  onSortModeChange,
  genreFilter,
  onGenreFilterChange,
  recentSearches,
  onSelectRecentSearch,
  onClearRecentSearches,
  filteredResults,
  totalRawCount,
  trendingItems,
  visibleGridCount,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  onShare,
  onSelectTab
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [localQuery, setLocalQuery] = useState(searchQuery);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLocalQuery(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const handleInputChange = (val: string) => {
    setLocalQuery(val);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      onSearchChange(val);
    }, 100);
  };

  const handleClear = () => {
    setLocalQuery('');
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    onClearSearch();
    inputRef.current?.focus();
  };

  useEffect(() => {
    if (isSearchInputVisible) {
      inputRef.current?.focus();
    }
  }, [isSearchInputVisible]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      onSearchChange(localQuery);
      inputRef.current?.blur();
      onSubmitSearch?.();
    }
  };

  const hasActiveQuery = Boolean(localQuery.trim() || searchQuery.trim());
  const displayQuery = localQuery.trim() || searchQuery.trim();
  const hasCustomFilter = typeFilter !== 'all' || (genreFilter && genreFilter !== 'Any genre') || sortMode !== 'relevance';
  const showResults = hasActiveQuery || hasCustomFilter;

  const mixedFilteredResults = useMemo(
    () =>
      buildFeedWithSponsoredSlots(
        filteredResults.slice(0, visibleGridCount),
        MONETIZATION_CONFIG.nativeFeed.offers,
        MONETIZATION_CONFIG.nativeFeed.injectEveryItems,
        MONETIZATION_CONFIG.nativeFeed.enabled
      ),
    [filteredResults, visibleGridCount]
  );

  const mixedTrendingResults = useMemo(
    () =>
      buildFeedWithSponsoredSlots(
        trendingItems.slice(0, visibleGridCount),
        MONETIZATION_CONFIG.nativeFeed.offers,
        MONETIZATION_CONFIG.nativeFeed.injectEveryItems,
        MONETIZATION_CONFIG.nativeFeed.enabled
      ),
    [trendingItems, visibleGridCount]
  );

  return (
    <div className="flix-search-experience min-h-[85vh] pt-20 sm:pt-32 pb-28 sm:pb-20 max-w-[1600px] mx-auto flix-page-gutter animate-fade-in">
      {/* Heading */}
      <div className="text-center mb-7">
        <h1 className="text-[clamp(2rem,4vw,2.85rem)] font-extrabold tracking-[-0.025em] text-white">
          {hasActiveQuery ? `Search Results for "${displayQuery}"` : 'Find something to watch'}
        </h1>
      </div>

      {/* Search Input Pill */}
      <div className={isSearchInputVisible ? 'max-w-[740px] mx-auto mb-6' : 'hidden'}>
        <div
          onClick={() => {
            onRequestShowInput?.();
            inputRef.current?.focus();
          }}
          className="relative flex items-center h-[52px] w-full rounded-full border border-white/18 bg-[#141416] hover:border-white/30 px-5 shadow-[0_14px_34px_rgba(0,0,0,0.45)] transition-all duration-200 focus-within:border-white/55 cursor-text"
        >
          <Search className="w-[18px] h-[18px] text-white/70 shrink-0 mr-3" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            value={localQuery}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Films, series, people, or describe a story"
            aria-label="Search movies and series"
            className="w-full bg-transparent text-[15px] font-medium text-white placeholder-white/45 outline-none focus:outline-none focus-visible:outline-none"
          />
          {hasActiveQuery && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleClear();
              }}
              className="p-1.5 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Filter Pills Row */}
      <div className="flex flex-wrap items-center justify-center gap-3 max-w-3xl mx-auto mb-5">
        <div
          role="group"
          aria-label="Format filter"
          className="inline-flex h-9 items-center rounded-full border border-white/12 bg-[#151518] p-1 shadow-md"
        >
          {[
            { id: 'all', label: 'All' },
            { id: 'movie', label: 'Movies' },
            { id: 'tv', label: 'Series' }
          ].map((tab) => {
            const isActive = typeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTypeFilterChange(tab.id as SearchTypeFilter)}
                className={`h-full rounded-full px-4 text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#0b0b0d] font-bold'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Sort options"
          className="inline-flex max-w-full overflow-x-auto no-scrollbar h-9 items-center rounded-full border border-white/12 bg-[#151518] p-1 shadow-md"
        >
          {[
            { id: 'relevance', label: 'Relevance' },
            { id: 'top_rated', label: 'Top rated' },
            { id: 'newest', label: 'Newest' },
            { id: 'popular', label: 'Popular' }
          ].map((tab) => {
            const isActive = sortMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSortModeChange(tab.id as SearchSortMode)}
                className={`h-full shrink-0 whitespace-nowrap rounded-full px-3 sm:px-4 text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#0b0b0d] font-bold'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Genre Filter Chips Wrap */}
      <div className="flex flex-wrap items-center justify-center gap-2 max-w-4xl mx-auto mb-10">
        {SWEETFOX_SEARCH_GENRES.map((genre) => {
          const isActive = genreFilter === genre;
          return (
            <button
              key={genre}
              type="button"
              onClick={() => onGenreFilterChange(genre)}
              className={`rounded-full px-3.5 sm:px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? 'bg-white text-[#0b0b0d] font-bold'
                  : 'bg-[#151518] border border-white/10 text-white/80 hover:text-white hover:border-white/25'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {/* Recent Searches Section */}
      {!hasActiveQuery && recentSearches.length > 0 && (
        <section className="mb-10" data-testid="recent-searches-section">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[19px] sm:text-[21px] font-bold text-white tracking-tight">
              Recent searches
            </h2>
            <button
              type="button"
              data-testid="clear-recent-searches"
              onClick={onClearRecentSearches}
              className="text-[13.5px] text-white/56 hover:text-white font-semibold transition-colors cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onSelectRecentSearch(term)}
                className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#141416] hover:bg-[#1e1e24] hover:border-white/25 px-4 py-2 text-[13px] font-medium text-white/85 hover:text-white transition-all cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
                <span>{term}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Live Results or Trending Today */}
      {showResults ? (
        <section className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-6 pb-3 border-b border-white/10">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {hasActiveQuery ? (
                  <>
                    Search results for &ldquo;{searchQuery}&rdquo;
                  </>
                ) : (
                  'Filtered results'
                )}
              </h2>
            </div>
            {(hasActiveQuery || hasCustomFilter) && (
              <button
                type="button"
                onClick={onClearSearch}
                className="px-3.5 py-1.5 rounded-full border border-white/15 bg-[#151518] text-xs text-white/85 hover:bg-[#222229] hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Clear Search
              </button>
            )}
          </div>

          {filteredResults.length > 0 ? (
            <div className="flix-grid grid gap-x-[18px] gap-y-7">
              {mixedFilteredResults.map((entry) => {
                if (entry.kind === 'sponsor') {
                  return (
                    <div
                      key={`search-sponsor-${entry.sponsor.id}-${entry.slotIndex}`}
                      className="w-full min-w-0"
                    >
                      <SponsoredCard
                        offer={entry.sponsor}
                        layout="grid"
                        onNavigateTab={onSelectTab}
                      />
                    </div>
                  );
                }
                const { item, index } = entry;
                return (
                  <div
                    key={`${item.media_type}:${item.id}`}
                    data-testid={index === 0 ? 'search-best-match' : undefined}
                    className="w-full min-w-0"
                  >
                    <MediaCard
                      media={item}
                      layout="grid"
                      eager={index < 12}
                      onPlay={onPlay}
                      onMoreInfo={onMoreInfo}
                      isWatchlisted={isInWatchlist(item.id)}
                      onToggleWatchlist={onToggleWatchlist}
                      isLiked={isLiked(item.id)}
                      onToggleLike={onToggleLike}
                      onShare={onShare}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-20 text-center max-w-md mx-auto space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#151518] border border-white/15 flex items-center justify-center mx-auto text-white/75">
                <Search className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">No matching results</h3>
              <p className="text-xs text-white/55 leading-relaxed">
                Try checking the spelling, using broader keywords, or switching your genre or format filters.
              </p>
            </div>
          )}
        </section>
      ) : (
        <section>
          <div className="mb-5">
            <h2 className="text-[20px] sm:text-[22px] font-bold text-white tracking-tight">
              Trending today
            </h2>
          </div>
          <div className="flix-grid grid gap-x-[18px] gap-y-7">
            {mixedTrendingResults.map((entry) => {
              if (entry.kind === 'sponsor') {
                return (
                  <div
                    key={`trending-sponsor-${entry.sponsor.id}-${entry.slotIndex}`}
                    className="w-full min-w-0"
                  >
                    <SponsoredCard
                      offer={entry.sponsor}
                      layout="grid"
                      onNavigateTab={onSelectTab}
                    />
                  </div>
                );
              }
              const { item, index } = entry;
              return (
                <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                  <MediaCard
                    media={item}
                    layout="grid"
                    eager={index < 12}
                    onPlay={onPlay}
                    onMoreInfo={onMoreInfo}
                    isWatchlisted={isInWatchlist(item.id)}
                    onToggleWatchlist={onToggleWatchlist}
                    isLiked={isLiked(item.id)}
                    onToggleLike={onToggleLike}
                    onShare={onShare}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
