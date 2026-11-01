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
  | 'mylist'
  | 'myflix';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  watchlistCount: number;
  onPlayMedia: (item: MediaItem) => void;
  onShowDetails: (item: MediaItem) => void;
  recentItems: MediaItem[];
}

const NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Shows' },
  { id: 'movies', label: 'Movies' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'sports', label: 'Sports' },
  { id: 'anime', label: 'Anime' },
  { id: 'kdrama', label: 'Asian Drama' },
  { id: 'pakistani', label: 'Pakistani' },
  { id: 'atoz', label: 'A-Z' },
  { id: 'popular', label: 'Popular' },
  { id: 'myflix', label: 'My FLIX' }
];

function getNotificationKey(item: MediaItem): string {
  return [
    item.media_type,
    item.id,
    item.catalogStatus,
    item.catalogStatusDate || '',
    item.catalogNote || ''
  ].join(':');
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchChange,
  watchlistCount,
  onPlayMedia,
  onShowDetails,
  recentItems
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState(() => {
    try {
      return localStorage.getItem('flix_profile_name') || 'My Profile';
    } catch {
      return 'My Profile';
    }
  });
  const [profileSaveMessage, setProfileSaveMessage] = useState('');
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('flix_read_notifications') || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifications = recentItems
    .filter((item) => item.catalogStatus === 'new-episode' || item.catalogStatus === 'coming-soon')
    .sort((a, b) => {
      if (a.catalogStatus !== b.catalogStatus) {
        return a.catalogStatus === 'new-episode' ? -1 : 1;
      }
      if (a.catalogStatus === 'new-episode') {
        return (b.catalogStatusDate || '').localeCompare(a.catalogStatusDate || '');
      }
      return (a.catalogStatusDate || '').localeCompare(b.catalogStatusDate || '');
    })
    .slice(0, 6);
  const unreadNotificationCount = notifications.filter(
    (item) => !readNotificationIds.includes(getNotificationKey(item))
  ).length;

  useEffect(() => {
    try {
      localStorage.setItem('flix_read_notifications', JSON.stringify(readNotificationIds));
    } catch {
      console.warn('[FLIX] Could not save notification read state in this browser.');
    }
  }, [readNotificationIds]);

  const saveProfileName = () => {
    const trimmedName = profileName.trim().slice(0, 32);
    if (!trimmedName) {
      setProfileSaveMessage('Enter a profile name first.');
      return;
    }
    try {
      localStorage.setItem('flix_profile_name', trimmedName);
      setProfileName(trimmedName);
      setProfileSaveMessage('Profile name saved on this device.');
    } catch {
      setProfileSaveMessage('Could not save your profile name in this browser.');
    }
  };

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
          ? 'bg-[#0a0a0a]/90 backdrop-blur-xl shadow-2xl border-b border-white/10'
          : 'bg-gradient-to-b from-[#0a0a0a]/95 via-[#0a0a0a]/55 to-transparent'
      }`}
    >
      <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-10">
        <div className="flix-header-inner flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 sm:py-4">
          {/* Left: Brand Mark */}
          <div className="flex items-center shrink-0 order-1">
            <button
              onClick={() => onSelectTab('home')}
              className="flex items-center group text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="FLIX Home"
            >
              <span className="flix-wordmark text-xl sm:text-2xl lg:text-[1.7rem] group-hover:scale-[1.03] transition-transform">
                <span className="flix-symbol">F</span>
                <span>FLIX</span>
              </span>
          </button>
          </div>

          {/* Right: Search, Notifications, Profile */}
          <div className="flix-header-tools flex items-center gap-2 sm:gap-3 shrink-0 order-2 xl:order-3">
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
                  const opening = !isNotificationsOpen;
                  setIsNotificationsOpen(opening);
                  if (opening) {
                    setReadNotificationIds((previous) =>
                      Array.from(new Set([
                        ...previous,
                        ...notifications.map(getNotificationKey)
                      ])).slice(-100)
                    );
                  }
                  setIsProfileOpen(false);
                }}
                className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 transition-colors relative cursor-pointer"
                aria-label="View notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 bg-[#d93444] rounded-full text-[9px] text-white font-bold flex items-center justify-center">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>

              {isNotificationsOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#171717]/95 border border-white/10 rounded-2xl shadow-2xl py-2.5 z-50 text-xs animate-fade-in backdrop-blur-xl">
                  <div className="px-4 py-2 border-b border-neutral-800 flex items-center justify-between">
                    <span className="font-semibold text-white">FLIX Updates</span>
                    <span className="text-[10px] text-neutral-400">New releases & episodes</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-neutral-800/60">
                    {notifications.map((item) => (
                      <button
                        type="button"
                        key={getNotificationKey(item)}
                        data-testid={`notification-${item.catalogStatus}-${item.id}`}
                        onClick={() => {
                          if (item.catalogStatus === 'coming-soon') {
                            onShowDetails(item);
                          } else {
                            onPlayMedia(item);
                          }
                          setIsNotificationsOpen(false);
                        }}
                        className="w-full p-3 hover:bg-white/5 cursor-pointer flex gap-3 items-center transition-colors text-left"
                      >
                        <img
                          src={getOptimizedImageUrl(item.poster_path, 'w300')}
                          alt={item.title}
                          className="w-10 h-14 object-cover rounded bg-neutral-900 shrink-0 text-transparent"
                          loading="lazy"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                            {item.genres.slice(0, 2).join(' · ')}
                          </p>
                          <span className="inline-block text-[10px] text-[#f04452] font-semibold mt-1">
                            {item.catalogStatus === 'new-episode' ? item.catalogNote || 'New episode' : 'Coming soon'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                  {notifications.length === 0 && (
                    <p className="px-4 py-6 text-center text-neutral-400">
                      No new title updates right now.
                    </p>
                  )}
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
                <div className="w-8 h-8 rounded bg-[#d93444] flex items-center justify-center font-bold text-xs text-[#0a0a0a] shadow-md group-hover:ring-2 group-hover:ring-white/40 transition-all">
                  {profileName.slice(0, 1).toUpperCase()}
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform duration-200 hidden sm:block" />
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#171717]/95 border border-white/10 rounded-2xl shadow-2xl py-2 z-50 text-xs animate-fade-in backdrop-blur-xl">
                  <div className="px-4 py-3 border-b border-neutral-800 flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-[#d93444] flex items-center justify-center text-[#0a0a0a] font-bold text-sm">
                      {profileName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{profileName}</p>
                      <p className="text-[10px] text-emerald-400 truncate">
                        Your FLIX profile
                      </p>
                    </div>
                  </div>

                  <div className="py-1">
                    <div className="px-4 py-2">
                      <label htmlFor="flix-profile-name" className="block text-[10px] text-neutral-400 mb-1">
                        Profile name
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="flix-profile-name"
                          value={profileName}
                          maxLength={32}
                          onChange={(event) => {
                            setProfileName(event.target.value);
                            setProfileSaveMessage('');
                          }}
                          className="min-w-0 flex-1 bg-neutral-900 border border-neutral-700 rounded px-2 py-1.5 text-xs text-white"
                        />
                        <button
                          onClick={saveProfileName}
                          className="px-2.5 py-1.5 bg-[#d93444] rounded text-white font-semibold"
                        >
                          Save
                        </button>
                      </div>
                      {profileSaveMessage && (
                        <p role="status" className="mt-1 text-[10px] text-neutral-400">
                          {profileSaveMessage}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        onSelectTab('mylist');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#f04452]" />
                      <span>My List ({watchlistCount})</span>
                    </button>
                    <button
                      onClick={() => {
                        onSelectTab('myflix');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-neutral-200 flex items-center gap-2.5"
                    >
                      <Heart className="w-4 h-4 text-[#f04452]" />
                      <span>My FLIX</span>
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
            className="flix-primary-nav order-3 xl:order-2 w-full xl:w-auto xl:min-w-0 xl:flex-1 xl:px-2 flex items-center gap-3 xl:gap-2.5 overflow-x-auto no-scrollbar pt-2 pb-1 xl:py-0 border-t border-white/10 xl:border-t-0 text-xs xl:text-[10px]"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-0.5 py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-white font-bold border-[#f04452]'
                      : 'text-neutral-300 hover:text-white font-medium border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            <button
              onClick={() => onSelectTab('mylist')}
              aria-current={activeTab === 'mylist' ? 'page' : undefined}
              className={`px-0.5 py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
                activeTab === 'mylist'
                  ? 'text-white font-bold border-[#f04452]'
                  : 'text-neutral-300 hover:text-white font-medium border-transparent'
              }`}
            >
              <span>My List</span>
              {watchlistCount > 0 && (
                <span className="bg-[#d93444] text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums">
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
