import React, { useRef, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';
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
  onShare
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSearchInputVisible) {
      inputRef.current?.focus();
    }
  }, [isSearchInputVisible]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      inputRef.current?.blur();
      onSubmitSearch?.();
    }
  };

  const hasActiveQuery = Boolean(searchQuery.trim());
  const hasCustomFilter = typeFilter !== 'all' || (genreFilter && genreFilter !== 'Any genre') || sortMode !== 'relevance';
  const showResults = hasActiveQuery || hasCustomFilter;

  return (
    <div className="flix-search-experience min-h-[85vh] pt-28 sm:pt-32 pb-20 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 animate-fade-in">
      {/* Heading */}
      <div className="text-center mb-7">
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
          {hasActiveQuery ? `Search Results for "${searchQuery}"` : 'Find something to watch'}
        </h1>
      </div>

      {/* Search Input Pill */}
      <div className={isSearchInputVisible ? 'max-w-3xl mx-auto mb-6' : 'hidden'}>
        <div
          onClick={() => {
            onRequestShowInput?.();
            inputRef.current?.focus();
          }}
          className="relative flex items-center h-14 w-full rounded-full border border-[#e297ad]/22 bg-[#16060b] hover:border-[#e297ad]/45 px-5 shadow-2xl transition-all duration-200 focus-within:border-[#e297ad] focus-within:ring-2 focus-within:ring-[#c42852]/30 cursor-text"
        >
          <Search className="w-5 h-5 text-[#e297ad] shrink-0 mr-3" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search films, series, people, or describe a story"
            aria-label="Search movies and series"
            className="w-full bg-transparent text-sm sm:text-base font-medium text-white placeholder-[#8c6976] outline-none"
          />
          {hasActiveQuery && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClearSearch();
                inputRef.current?.focus();
              }}
              className="p-1.5 rounded-full hover:bg-[#380e1d] text-[#b89fa8] hover:text-white transition-colors cursor-pointer"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Filter Pills Row */}
      <div className="flex flex-wrap items-center justify-center gap-3 max-w-3xl mx-auto mb-5">
        {/* Format Pill Group: [ All | Movies | Series ] */}
        <div
          role="group"
          aria-label="Format filter"
          className="inline-flex h-9 items-center rounded-full border border-[#e297ad]/20 bg-[#16060b] p-1 shadow-md"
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
                    ? 'bg-gradient-to-r from-[#c42852] to-[#861e3b] text-white font-bold shadow-[0_4px_14px_rgba(196,40,82,0.42)]'
                    : 'text-[#efe4e8]/80 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Sort Pill Group: [ Relevance | Top rated | Newest | Popular ] */}
        <div
          role="group"
          aria-label="Sort options"
          className="inline-flex h-9 items-center rounded-full border border-[#e297ad]/20 bg-[#16060b] p-1 shadow-md"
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
                className={`h-full rounded-full px-3.5 sm:px-4 text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-[#c42852] to-[#861e3b] text-white font-bold shadow-[0_4px_14px_rgba(196,40,82,0.42)]'
                    : 'text-[#efe4e8]/80 hover:text-white'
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
                  ? 'bg-gradient-to-r from-[#c42852] to-[#861e3b] text-white font-bold shadow-[0_4px_14px_rgba(196,40,82,0.42)]'
                  : 'bg-[#16060b] border border-[#e297ad]/16 text-[#efe4e8] hover:text-white hover:border-[#e297ad]/45'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {/* Recent Searches Section */}
      {!hasActiveQuery && recentSearches.length > 0 && (
        <section className="mb-10 max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
              Recent searches
            </h2>
            <button
              type="button"
              onClick={onClearRecentSearches}
              className="text-xs text-[#b89fa8] hover:text-[#e297ad] font-medium transition-colors cursor-pointer"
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
                className="inline-flex items-center gap-2 rounded-full border border-[#e297ad]/16 bg-[#16060b] hover:bg-[#260914] hover:border-[#e297ad]/45 px-4 py-2 text-xs font-medium text-[#efe4e8] hover:text-white transition-all cursor-pointer shadow-sm"
              >
                <Search className="w-3.5 h-3.5 text-[#e297ad]" aria-hidden="true" />
                <span>{term}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Live Results or Trending Today */}
      {showResults ? (
        <section className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-6 pb-3 border-b border-[#e297ad]/15">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {hasActiveQuery ? (
                  <>
                    Search results for &ldquo;{searchQuery}&rdquo;
                  </>
                ) : (
                  'Filtered titles'
                )}
              </h2>
              <p className="text-xs text-[#b89fa8] mt-1">
                {filteredResults.length.toLocaleString()}{' '}
                {filteredResults.length === 1 ? 'title' : 'titles'} found
                {totalRawCount > 0 && ` out of ${totalRawCount.toLocaleString()} indexed`}
              </p>
            </div>
            {(hasActiveQuery || hasCustomFilter) && (
              <button
                type="button"
                onClick={onClearSearch}
                className="px-3.5 py-1.5 rounded-full border border-[#e297ad]/25 bg-[#16060b] text-xs text-[#efe4e8] hover:bg-[#380e1d] hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Clear Search
              </button>
            )}
          </div>

          {filteredResults.length > 0 ? (
            <div className="flix-grid grid gap-x-[18px] gap-y-7">
              {filteredResults.slice(0, visibleGridCount).map((item, index) => (
                <div
                  key={`${item.media_type}:${item.id}`}
                  data-testid={index === 0 ? 'search-best-match' : undefined}
                  className="w-full min-w-0"
                >
                  <MediaCard
                    media={item}
                    layout="grid"
                    onPlay={onPlay}
                    onMoreInfo={onMoreInfo}
                    isWatchlisted={isInWatchlist(item.id)}
                    onToggleWatchlist={onToggleWatchlist}
                    isLiked={isLiked(item.id)}
                    onToggleLike={onToggleLike}
                    onShare={onShare}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-20 text-center max-w-md mx-auto space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#260914] border border-[#e297ad]/25 flex items-center justify-center mx-auto text-[#e297ad]">
                <Search className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">No titles match your search</h3>
              <p className="text-xs text-[#b89fa8] leading-relaxed">
                Try checking the spelling, using broader keywords, or switching your genre or format filters.
              </p>
            </div>
          )}
        </section>
      ) : (
        <section className="max-w-7xl mx-auto">
          <div className="mb-6">
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Trending today
            </h2>
          </div>
          <div className="flix-grid grid gap-x-[18px] gap-y-7">
            {trendingItems.slice(0, visibleGridCount).map((item) => (
              <div key={`${item.media_type}:${item.id}`} className="w-full min-w-0">
                <MediaCard
                  media={item}
                  layout="grid"
                  onPlay={onPlay}
                  onMoreInfo={onMoreInfo}
                  isWatchlisted={isInWatchlist(item.id)}
                  onToggleWatchlist={onToggleWatchlist}
                  isLiked={isLiked(item.id)}
                  onToggleLike={onToggleLike}
                  onShare={onShare}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
