import React, { useState, useEffect, useRef } from 'react';
import { Search, Bell, X, Heart, Settings, LogOut, ChevronDown } from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';

export type NavTab =
  | 'home'
  | 'tv'
  | 'movies'
  | 'bollywood'
  | 'sports'
  | 'anime'
  | 'kdrama'
  | 'pakistani'
  | 'atoz'
  | 'popular'
  | 'mylist';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  watchlistCount: number;
  onPlayMedia: (item: MediaItem) => void;
  recentItems: MediaItem[];
}

const NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Shows' },
  { id: 'movies', label: 'Movies' },
  { id: 'bollywood', label: 'Bollywood & Hindi' },
  { id: 'sports', label: 'Sports' },
  { id: 'anime', label: 'Anime' },
  { id: 'kdrama', label: 'Asian & K-Drama' },
  { id: 'pakistani', label: 'Pakistani Dramas' },
  { id: 'atoz', label: 'A to Z Explorer' },
  { id: 'popular', label: 'New & Popular' }
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchChange,
  watchlistCount,
  onPlayMedia,
  recentItems
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        e.preventDefault();
        setIsSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSearchToggle = () => {
    if (!isSearchOpen) {
      setIsSearchOpen(true);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else if (!searchQuery) {
      setIsSearchOpen(false);
    }
  };

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled
          ? 'bg-[#141414]/95 backdrop-blur-md shadow-2xl border-b border-white/5'
          : 'bg-gradient-to-b from-black/95 via-black/75 to-transparent'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2 sm:py-3">
          {/* Left: Brand Mark */}
          <div className="flex items-center shrink-0 order-1">
            <button
              onClick={() => onSelectTab('home')}
              className="flex items-center group text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="Netflix Home"
            >
              <span className="font-netflix text-2xl sm:text-3xl lg:text-4xl text-[#E50914] tracking-wider leading-none select-none drop-shadow-[0_2px_12px_rgba(229,9,20,0.45)] group-hover:scale-105 transition-transform">
                NETFLIX
              </span>
            </button>
          </div>

          {/* Right: Search, Notifications, Profile */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 order-2 xl:order-3">
            {/* Search Input / Trigger */}
            <div className="relative flex items-center">
              <div
                className={`flex items-center transition-all duration-200 rounded-full ${
                  isSearchOpen
                    ? 'w-44 sm:w-60 md:w-64 bg-black/90 border border-neutral-700 px-3 py-1.5'
                    : 'w-9 h-9 justify-center hover:bg-white/10 cursor-pointer'
                }`}
              >
                <button
                  onClick={handleSearchToggle}
                  className="text-neutral-300 hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer"
                  aria-label="Search titles"
                >
                  <Search className="w-4 h-4" />
                </button>
                {isSearchOpen && (
                  <>
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder="Search titles, genres, actors..."
                      className="w-full bg-transparent border-none text-xs text-white placeholder-neutral-400 px-2 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => onSearchChange('')}
                        className="text-neutral-400 hover:text-white transition-colors p-0.5 cursor-pointer"
                        aria-label="Clear search query"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                onClick={() => {
                  setIsNotificationsOpen(!isNotificationsOpen);
                  setIsProfileOpen(false);
                }}
                className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 transition-colors relative cursor-pointer"
                aria-label="View notifications"
              >
                <Bell className="w-4 h-4" />
                <span className="absolute top-2 right-2 w-1.5 h-1.5 bg-[#E50914] rounded-full" />
              </button>

              {isNotificationsOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#181818] border border-neutral-800 rounded-xl shadow-2xl py-2.5 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-2 border-b border-neutral-800 flex items-center justify-between">
                    <span className="font-semibold text-white">New Releases</span>
                    <span className="text-[10px] text-neutral-400">1080p HD Ready</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-neutral-800/60">
                    {recentItems.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        onClick={() => {
                          onPlayMedia(item);
                          setIsNotificationsOpen(false);
                        }}
                        className="p-3 hover:bg-white/5 cursor-pointer flex gap-3 items-center transition-colors"
                      >
                        <img
                          src={getOptimizedImageUrl(item.poster_path, 'w342')}
                          alt={item.title}
                          className="w-10 h-14 object-cover rounded bg-neutral-900 shrink-0 text-transparent"
                          loading="lazy"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                            {item.genres.slice(0, 2).join(' · ')}
                          </p>
                          <span className="inline-block text-[10px] text-[#E50914] font-semibold mt-1">
                            Stream Now
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Menu */}
            <div className="relative">
              <button
                onClick={() => {
                  setIsProfileOpen(!isProfileOpen);
                  setIsNotificationsOpen(false);
                }}
                className="flex items-center gap-1.5 focus:outline-none group cursor-pointer"
                aria-label="Account profile"
              >
                <div className="w-8 h-8 rounded bg-[#E50914] flex items-center justify-center font-bold text-xs text-white shadow-md group-hover:ring-2 group-hover:ring-white/40 transition-all">
                  A
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform duration-200 hidden sm:block" />
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#181818] border border-neutral-800 rounded-xl shadow-2xl py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-3 border-b border-neutral-800 flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-[#E50914] flex items-center justify-center text-white font-bold text-sm">
                      A
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">Alex</p>
                      <p className="text-[10px] text-emerald-400 truncate">1080p Full HD Streaming</p>
                    </div>
                  </div>

                  <div className="py-1">
                    <button
                      onClick={() => {
                        onSelectTab('mylist');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#E50914]" />
                      <span>My List ({watchlistCount})</span>
                    </button>
                    <button
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-neutral-400" />
                      <span>Stream Preferences</span>
                    </button>
                  </div>

                  <div className="pt-1 border-t border-neutral-800">
                    <button
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Close Menu</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Single Unified Navigation Bar (Never Duplicated!) */}
          <nav
            aria-label="Primary Navigation"
            className="order-3 xl:order-2 w-full xl:w-auto xl:flex-1 xl:px-4 flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar pt-1.5 pb-1 xl:py-0 border-t border-white/10 xl:border-t-0 text-xs"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-white font-bold border-[#E50914]'
                      : 'text-neutral-300 hover:text-white font-medium border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            <button
              onClick={() => onSelectTab('mylist')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
                activeTab === 'mylist'
                  ? 'text-white font-bold border-[#E50914]'
                  : 'text-neutral-300 hover:text-white font-medium border-transparent'
              }`}
            >
              <span>My List</span>
              {watchlistCount > 0 && (
                <span className="bg-[#E50914] text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums">
                  {watchlistCount}
                </span>
              )}
            </button>
          </nav>
        </div>
      </div>
    </header>
  );
};
