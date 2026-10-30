import React, { useState, useEffect, useRef } from 'react';
import { Search, Bell, X, Check, Heart, Film, Tv, Sparkles, User, Settings, LogOut, ChevronDown } from 'lucide-react';
import { MediaItem } from '../types/media';

export type NavTab = 'home' | 'tv' | 'movies' | 'popular' | 'mylist';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  watchlistCount: number;
  onPlayMedia: (item: MediaItem) => void;
  recentItems: MediaItem[];
}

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
  const [isKidsMode, setIsKidsMode] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Monitor scroll for header background
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 25);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Keyboard shortcut to search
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
          ? 'bg-[#141414]/95 backdrop-blur-md shadow-2xl py-3 border-b border-white/5'
          : 'bg-gradient-to-b from-black/90 via-black/50 to-transparent py-4'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        {/* Left: Brand & Navigation */}
        <div className="flex items-center gap-8 shrink-0">
          {/* Netflix Red Brand Mark */}
          <button
            onClick={() => onSelectTab('home')}
            className="flex items-center gap-1 group text-left focus:outline-none"
            aria-label="Netflix Home"
          >
            <span className="font-netflix text-3xl sm:text-4xl text-[#E50914] tracking-wider leading-none select-none drop-shadow-[0_2px_12px_rgba(229,9,20,0.5)] group-hover:scale-105 transition-transform">
              NETFLIX
            </span>
            {isKidsMode && (
              <span className="text-[10px] font-bold text-amber-400 bg-amber-400/20 px-1.5 py-0.5 rounded uppercase tracking-wider ml-1">
                KIDS
              </span>
            )}
          </button>

          {/* Nav Links */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
            <button
              onClick={() => onSelectTab('home')}
              className={`transition-colors whitespace-nowrap ${
                activeTab === 'home'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Home
            </button>
            <button
              onClick={() => onSelectTab('tv')}
              className={`transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'tv'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5 opacity-70" />
              TV Shows
            </button>
            <button
              onClick={() => onSelectTab('movies')}
              className={`transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'movies'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Film className="w-3.5 h-3.5 opacity-70" />
              Movies
            </button>
            <button
              onClick={() => onSelectTab('popular')}
              className={`transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'popular'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 opacity-70 text-amber-400" />
              New & Popular
            </button>
            <button
              onClick={() => onSelectTab('mylist')}
              className={`transition-colors whitespace-nowrap relative flex items-center gap-1.5 ${
                activeTab === 'mylist'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              My List
              {watchlistCount > 0 && (
                <span className="bg-[#E50914] text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums">
                  {watchlistCount}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Right: Search, Notifications, Profile */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          {/* Search Bar */}
          <div className="relative flex items-center">
            <div
              className={`flex items-center transition-all duration-300 rounded-full ${
                isSearchOpen
                  ? 'w-48 sm:w-72 bg-black/80 border border-neutral-700 px-3 py-1.5'
                  : 'w-9 h-9 justify-center hover:bg-white/10'
              }`}
            >
              <button
                onClick={handleSearchToggle}
                className="text-neutral-300 hover:text-white transition-colors focus:outline-none shrink-0"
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
                    placeholder="Titles, people, genres..."
                    className="w-full bg-transparent border-none text-xs text-white placeholder-neutral-400 px-2 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => onSearchChange('')}
                      className="text-neutral-400 hover:text-white transition-colors p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Kids Mode Toggle */}
          <button
            onClick={() => setIsKidsMode(!isKidsMode)}
            className={`text-xs font-semibold px-2.5 py-1 rounded transition-colors hidden sm:block ${
              isKidsMode
                ? 'bg-amber-400 text-black font-bold'
                : 'text-neutral-300 hover:text-white hover:bg-white/10'
            }`}
          >
            {isKidsMode ? 'Kids: ON' : 'Kids'}
          </button>

          {/* Notifications Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsProfileOpen(false);
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 transition-colors relative"
              aria-label="View notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#E50914] rounded-full animate-pulse" />
            </button>

            {isNotificationsOpen && (
              <div className="absolute right-0 mt-3 w-80 bg-[#191919] border border-neutral-800 rounded-lg shadow-2xl py-3 z-50 text-xs animate-fade-in">
                <div className="px-4 py-2 border-b border-neutral-800 flex items-center justify-between">
                  <span className="font-semibold text-white">Recent Releases</span>
                  <span className="text-[10px] text-neutral-400">Live Mirror Feed</span>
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
                        src={item.poster_path}
                        alt={item.title}
                        className="w-10 h-14 object-cover rounded shadow shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-neutral-400 truncate mt-0.5">{item.genres.slice(0, 2).join(' · ')}</p>
                        <span className="inline-block text-[10px] text-[#E50914] font-medium mt-1">Available to Stream Now</span>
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
              className="flex items-center gap-1.5 focus:outline-none group"
              aria-label="Account profile"
            >
              <div className="w-8 h-8 rounded bg-gradient-to-tr from-[#E50914] to-red-600 flex items-center justify-center font-bold text-xs text-white shadow-md group-hover:ring-2 group-hover:ring-white/40 transition-all">
                N
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform duration-200" />
            </button>

            {isProfileOpen && (
              <div className="absolute right-0 mt-3 w-56 bg-[#191919] border border-neutral-800 rounded-lg shadow-2xl py-2 z-50 text-xs animate-fade-in">
                <div className="px-4 py-3 border-b border-neutral-800">
                  <p className="font-semibold text-white">Open Stream Member</p>
                  <p className="text-[11px] text-neutral-400 truncate">github-enterprise@open-stream</p>
                </div>

                <div className="py-1">
                  <button
                    onClick={() => {
                      onSelectTab('mylist');
                      setIsProfileOpen(false);
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors"
                  >
                    <Heart className="w-4 h-4 text-[#E50914]" />
                    My Watchlist ({watchlistCount})
                  </button>
                  <button
                    onClick={() => {
                      setIsKidsMode(!isKidsMode);
                      setIsProfileOpen(false);
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors"
                  >
                    <User className="w-4 h-4 text-amber-400" />
                    {isKidsMode ? 'Exit Kids Profile' : 'Switch to Kids Profile'}
                  </button>
                  <button
                    onClick={() => setIsProfileOpen(false)}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors"
                  >
                    <Settings className="w-4 h-4 text-neutral-400" />
                    Account & Playback Settings
                  </button>
                </div>

                <div className="pt-1 border-t border-neutral-800">
                  <button
                    onClick={() => setIsProfileOpen(false)}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center gap-2.5 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out of Netflix
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Nav Bar */}
      <div className="md:hidden flex items-center justify-around px-4 pt-2 pb-1 border-t border-white/5 bg-[#141414]/90 text-xs">
        <button
          onClick={() => onSelectTab('home')}
          className={`py-1 ${activeTab === 'home' ? 'text-[#E50914] font-bold' : 'text-neutral-400'}`}
        >
          Home
        </button>
        <button
          onClick={() => onSelectTab('tv')}
          className={`py-1 ${activeTab === 'tv' ? 'text-[#E50914] font-bold' : 'text-neutral-400'}`}
        >
          TV Shows
        </button>
        <button
          onClick={() => onSelectTab('movies')}
          className={`py-1 ${activeTab === 'movies' ? 'text-[#E50914] font-bold' : 'text-neutral-400'}`}
        >
          Movies
        </button>
        <button
          onClick={() => onSelectTab('mylist')}
          className={`py-1 ${activeTab === 'mylist' ? 'text-[#E50914] font-bold' : 'text-neutral-400'}`}
        >
          My List {watchlistCount > 0 && `(${watchlistCount})`}
        </button>
      </div>
    </header>
  );
};
