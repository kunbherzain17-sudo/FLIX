import React, { useState, useEffect, useRef } from 'react';
import { Search, Bell, X, Heart, Sparkles, User, Settings, LogOut, ChevronDown, Flame, Trophy, Film, Tv } from 'lucide-react';
import { MediaItem } from '../types/media';

export type NavTab = 'home' | 'tv' | 'movies' | 'anime' | 'kdrama' | 'bollywood' | 'pakistani' | 'sports' | 'atoz' | 'popular' | 'mylist';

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
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Left: Brand & Navigation */}
        <div className="flex items-center gap-5 xl:gap-7 shrink-0 min-w-0">
          {/* Netflix Red Brand Mark */}
          <button
            onClick={() => onSelectTab('home')}
            className="flex items-center gap-1 group text-left focus:outline-none cursor-pointer shrink-0"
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

          {/* Desktop Nav Links */}
          <nav className="hidden xl:flex items-center gap-4 text-xs font-semibold">
            <button
              onClick={() => onSelectTab('home')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'home'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Home
            </button>
            <button
              onClick={() => onSelectTab('tv')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'tv'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              TV Shows
            </button>
            <button
              onClick={() => onSelectTab('movies')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'movies'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Movies
            </button>
            <button
              onClick={() => onSelectTab('bollywood')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'bollywood'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Bollywood
            </button>
            <button
              onClick={() => onSelectTab('sports')}
              className={`transition-colors whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                activeTab === 'sports'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Trophy className="w-3 h-3 text-amber-400" />
              Sports
            </button>
            <button
              onClick={() => onSelectTab('anime')}
              className={`transition-colors whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                activeTab === 'anime'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Flame className="w-3 h-3 text-red-400" />
              Anime
            </button>
            <button
              onClick={() => onSelectTab('kdrama')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'kdrama'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Asian & K-Drama
            </button>
            <button
              onClick={() => onSelectTab('pakistani')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'pakistani'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Pakistani Dramas
            </button>
            <button
              onClick={() => onSelectTab('atoz')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'atoz'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              A to Z
            </button>
            <button
              onClick={() => onSelectTab('popular')}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'popular'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              New & Popular
            </button>
            <button
              onClick={() => onSelectTab('mylist')}
              className={`transition-colors whitespace-nowrap relative flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'mylist'
                  ? 'text-white font-bold'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              My List
              {watchlistCount > 0 && (
                <span className="bg-[#E50914] text-white text-[9px] font-bold px-1.5 py-0.2 rounded-full tabular-nums">
                  {watchlistCount}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Right: Search, Notifications, Profile */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Search Bar */}
          <div className="relative flex items-center">
            <div
              className={`flex items-center transition-all duration-300 rounded-full ${
                isSearchOpen
                  ? 'w-44 sm:w-64 bg-black/80 border border-neutral-700 px-3 py-1.5'
                  : 'w-8 h-8 justify-center hover:bg-white/10 cursor-pointer'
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
                    placeholder="Search 40,000+ titles, stars, genres..."
                    className="w-full bg-transparent border-none text-xs text-white placeholder-neutral-400 px-2 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => onSearchChange('')}
                      className="text-neutral-400 hover:text-white transition-colors p-0.5 cursor-pointer"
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
            className={`text-xs font-semibold px-2 py-1 rounded transition-colors hidden sm:block cursor-pointer ${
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
              className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 transition-colors relative cursor-pointer"
              aria-label="View notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#E50914] rounded-full animate-pulse" />
            </button>

            {isNotificationsOpen && (
              <div className="absolute right-0 mt-3 w-80 bg-[#191919] border border-neutral-800 rounded-lg shadow-2xl py-3 z-50 text-xs animate-fade-in">
                <div className="px-4 py-2 border-b border-neutral-800 flex items-center justify-between">
                  <span className="font-semibold text-white">Notifications</span>
                  <span className="text-[10px] text-neutral-400">Latest Releases</span>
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
                        <span className="inline-block text-[10px] text-[#E50914] font-medium mt-1">Now Streaming</span>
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
              <div className="w-8 h-8 rounded bg-gradient-to-tr from-[#E50914] to-red-600 flex items-center justify-center font-bold text-xs text-white shadow-md group-hover:ring-2 group-hover:ring-white/40 transition-all">
                A
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform duration-200" />
            </button>

            {isProfileOpen && (
              <div className="absolute right-0 mt-3 w-56 bg-[#191919] border border-neutral-800 rounded-lg shadow-2xl py-2 z-50 text-xs animate-fade-in">
                <div className="px-4 py-3 border-b border-neutral-800 flex items-center gap-3">
                  <div className="w-8 h-8 rounded bg-[#E50914] flex items-center justify-center text-white font-bold text-sm">
                    A
                  </div>
                  <div>
                    <p className="font-semibold text-white">Alex</p>
                    <p className="text-[10px] text-emerald-400">100% Free Lifetime Streaming</p>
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
                    My List ({watchlistCount})
                  </button>
                  <button
                    onClick={() => {
                      setIsKidsMode(!isKidsMode);
                      setIsProfileOpen(false);
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <User className="w-4 h-4 text-amber-400" />
                    {isKidsMode ? 'Exit Kids Profile' : 'Switch to Kids Profile'}
                  </button>
                  <button
                    onClick={() => setIsProfileOpen(false)}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-neutral-400" />
                    Account Settings
                  </button>
                </div>

                <div className="pt-1 border-t border-neutral-800">
                  <button
                    onClick={() => setIsProfileOpen(false)}
                    className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-400 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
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

      {/* Sub-header Horizontal Scrollable Tabs for Large & Mobile screens */}
      <div className="flex items-center gap-4 px-4 sm:px-6 lg:px-8 pt-2.5 pb-1 border-t border-white/5 bg-[#141414]/95 text-xs overflow-x-auto no-scrollbar">
        <button
          onClick={() => onSelectTab('home')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'home' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          Home
        </button>
        <button
          onClick={() => onSelectTab('tv')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'tv' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          TV Shows
        </button>
        <button
          onClick={() => onSelectTab('movies')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'movies' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          Movies
        </button>
        <button
          onClick={() => onSelectTab('bollywood')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'bollywood' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          Bollywood & Hindi
        </button>
        <button
          onClick={() => onSelectTab('sports')}
          className={`py-1 shrink-0 cursor-pointer flex items-center gap-1 ${activeTab === 'sports' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          <Trophy className="w-3 h-3 text-amber-400" />
          Sports
        </button>
        <button
          onClick={() => onSelectTab('anime')}
          className={`py-1 shrink-0 cursor-pointer flex items-center gap-1 ${activeTab === 'anime' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          <Flame className="w-3 h-3 text-red-400" />
          Anime
        </button>
        <button
          onClick={() => onSelectTab('kdrama')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'kdrama' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          Asian & K-Drama
        </button>
        <button
          onClick={() => onSelectTab('pakistani')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'pakistani' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          Pakistani Dramas
        </button>
        <button
          onClick={() => onSelectTab('atoz')}
          className={`py-1 shrink-0 cursor-pointer font-mono ${activeTab === 'atoz' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          A to Z Explorer
        </button>
        <button
          onClick={() => onSelectTab('popular')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'popular' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          New & Popular
        </button>
        <button
          onClick={() => onSelectTab('mylist')}
          className={`py-1 shrink-0 cursor-pointer ${activeTab === 'mylist' ? 'text-[#E50914] font-bold border-b-2 border-[#E50914]' : 'text-neutral-400 hover:text-white'}`}
        >
          My List {watchlistCount > 0 && `(${watchlistCount})`}
        </button>
      </div>
    </header>
  );
};
