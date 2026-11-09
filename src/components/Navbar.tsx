import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, Bell, X, Heart, Settings, LogOut, ChevronDown, ShieldCheck, Clapperboard } from 'lucide-react';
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
  onOpenOttModal: () => void;
  selectedOttPlatform?: string | null;
}

const PRIMARY_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Shows' },
  { id: 'movies', label: 'Movies' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'popular', label: 'New & Popular' },
  { id: 'myflix', label: 'My FLIX' },
  { id: 'mylist', label: 'My List' }
];

const MORE_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'sports', label: 'Sports' },
  { id: 'anime', label: 'Anime' },
  { id: 'kdrama', label: 'Asian Drama' },
  { id: 'pakistani', label: 'Pakistani' },
  { id: 'atoz', label: 'A-Z' }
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

const NavbarComponent: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchChange,
  watchlistCount,
  onPlayMedia,
  onShowDetails,
  recentItems,
  onOpenOttModal,
  selectedOttPlatform
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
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
  const toolsContainerRef = useRef<HTMLDivElement>(null);
  const moreContainerRef = useRef<HTMLDivElement>(null);

  const notifications = useMemo(() => {
    const newEpisodes = recentItems.filter((item) => item.catalogStatus === 'new-episode');
    const comingSoon = recentItems.filter((item) => item.catalogStatus === 'coming-soon');
    return [...newEpisodes.slice(0, 3), ...comingSoon.slice(0, 5)];
  }, [recentItems]);

  const unreadNotificationCount = useMemo(
    () =>
      notifications.filter(
        (item) => !readNotificationIds.includes(getNotificationKey(item))
      ).length,
    [notifications, readNotificationIds]
  );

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
      const nextScrolled = window.scrollY > 20;
      if (scrolledRef.current !== nextScrolled) {
        scrolledRef.current = nextScrolled;
        setIsScrolled(nextScrolled);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!isNotificationsOpen && !isProfileOpen && !isMoreOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (toolsContainerRef.current && !toolsContainerRef.current.contains(target)) {
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
      }
      if (moreContainerRef.current && !moreContainerRef.current.contains(target)) {
        setIsMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isNotificationsOpen, isProfileOpen, isMoreOpen]);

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

  const activeMoreItem = MORE_NAV_ITEMS.find((item) => item.id === activeTab);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-colors duration-300 ${
        isScrolled
          ? 'bg-[#141414]/98 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.65)]'
          : 'bg-gradient-to-b from-black/90 via-black/55 to-transparent'
      }`}
    >
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12">
        <div className="flix-header-inner flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 py-2.5 sm:py-3.5">
          {/* Left: Clean Netflix-style Red Condensed Wordmark */}
          <div className="flex items-center shrink-0 order-1">
            <button
              onClick={() => onSelectTab('home')}
              className="flex items-center group text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="FLIX Home"
            >
              <span className="flix-wordmark text-[1.9rem] sm:text-[2.2rem] lg:text-[2.45rem] group-hover:opacity-95 transition-opacity">
                FLIX
              </span>
            </button>
          </div>

          {/* Right: Search, Notifications, Profile */}
          <div
            ref={toolsContainerRef}
            className="flix-header-tools flex items-center gap-2 sm:gap-3.5 shrink-0 order-2 xl:order-3"
          >
            {/* Expandable Search Input */}
            <div className="relative flex items-center">
              <div
                className={`flex items-center transition-all duration-200 ${
                  isSearchOpen
                    ? 'w-44 sm:w-64 md:w-72 bg-black/90 border border-white/85 px-2.5 py-1.5 rounded-[4px]'
                    : 'w-9 h-9 justify-center hover:text-white/80 cursor-pointer'
                }`}
              >
                <button
                  onClick={handleSearchToggle}
                  className="text-white hover:text-[#b3b3b3] transition-colors focus:outline-none shrink-0 cursor-pointer"
                  aria-label="Search titles"
                >
                  <Search className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </button>
                {isSearchOpen && (
                  <>
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder="Search titles, people, genres"
                      className="w-full bg-transparent border-none text-xs sm:text-[13px] text-white placeholder-[#808080] px-2.5 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => onSearchChange('')}
                        className="text-[#b3b3b3] hover:text-white transition-colors p-0.5 cursor-pointer"
                        aria-label="Clear search query"
                      >
                        <X className="w-4 h-4" />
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
                      Array.from(
                        new Set([...previous, ...notifications.map(getNotificationKey)])
                      ).slice(-100)
                    );
                  }
                  setIsProfileOpen(false);
                }}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:text-[#b3b3b3] transition-colors relative cursor-pointer"
                aria-label="View notifications"
              >
                <Bell className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 bg-[#E50914] rounded-full ring-2 ring-[#141414]" />
                )}
              </button>

              {isNotificationsOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] bg-[#141414]/96 border border-white/15 border-t-2 border-t-[#e5e5e5] rounded-[4px] shadow-[0_16px_40px_rgba(0,0,0,0.9)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between">
                    <span className="font-bold text-white tracking-wide">FLIX Updates</span>
                    <span className="text-[10px] text-[#b3b3b3]">New releases & episodes</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-white/10">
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
                        className="w-full p-3 hover:bg-white/10 cursor-pointer flex gap-3 items-center transition-colors text-left"
                      >
                        <img
                          src={getOptimizedImageUrl(item.poster_path, 'w300')}
                          alt={item.title}
                          className="w-11 h-16 object-cover rounded-[2px] bg-[#2f2f2f] shrink-0 text-transparent"
                          loading="lazy"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-[#b3b3b3] truncate mt-0.5">
                            {item.genres.slice(0, 2).join(' · ')}
                          </p>
                          <span className="inline-block text-[10px] text-[#E50914] font-bold uppercase tracking-wider mt-1">
                            {item.catalogStatus === 'new-episode'
                              ? item.catalogNote || 'New episode'
                              : 'Coming soon'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                  {notifications.length === 0 && (
                    <p className="px-4 py-6 text-center text-[#808080]">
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
                <div className="w-8 h-8 rounded-[4px] bg-[#E50914] flex items-center justify-center font-bold text-xs text-white shadow-md group-hover:ring-2 group-hover:ring-white/60 transition-all">
                  {profileName.slice(0, 1).toUpperCase()}
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-white group-hover:rotate-180 transition-transform duration-200 hidden sm:block" />
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] bg-[#141414]/96 border border-white/15 rounded-[4px] shadow-[0_16px_40px_rgba(0,0,0,0.9)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-[4px] bg-[#E50914] flex items-center justify-center text-white font-bold text-sm">
                      {profileName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{profileName}</p>
                      <p className="text-[10px] text-[#46d369] font-semibold truncate">Active Profile</p>
                    </div>
                  </div>

                  <div className="py-1">
                    <div className="px-4 py-2">
                      <label
                        htmlFor="flix-profile-name"
                        className="block text-[10px] text-[#b3b3b3] mb-1"
                      >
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
                          className="min-w-0 flex-1 bg-[#2f2f2f] border border-white/20 rounded-[4px] px-2 py-1.5 text-xs text-white focus:outline-none focus:border-white"
                        />
                        <button
                          onClick={saveProfileName}
                          className="px-2.5 py-1.5 bg-[#E50914] hover:bg-[#b81d24] rounded-[4px] text-white font-semibold cursor-pointer transition-colors"
                        >
                          Save
                        </button>
                      </div>
                      {profileSaveMessage && (
                        <p role="status" className="mt-1 text-[10px] text-[#b3b3b3]">
                          {profileSaveMessage}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        onSelectTab('mylist');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-[#e5e5e5] hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#E50914]" />
                      <span>My List ({watchlistCount})</span>
                    </button>
                    <button
                      onClick={() => {
                        onSelectTab('myflix');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-[#e5e5e5] hover:text-white flex items-center gap-2.5 cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#E50914]" />
                      <span>My FLIX</span>
                    </button>
                    <div className="px-4 py-2 text-xs text-[#b3b3b3] border-t border-white/10 mt-1 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#808080]">Quality</span>
                        <span className="font-semibold text-white">1080p Ultra HD</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#808080]">Ad Shield</span>
                        <span className="font-semibold text-[#46d369] flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-[#46d369]" />
                          Zero Ads Active
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-1 border-t border-white/10">
                    <button
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-[#b3b3b3] hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Close Menu</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 1:1 Netflix Primary Navigation Bar (Home, TV Shows, Movies, Bollywood, New & Popular, My FLIX, My List, More) */}
          <nav
            aria-label="Primary Navigation"
            className="flix-primary-nav order-3 xl:order-2 w-full xl:w-auto xl:min-w-0 xl:flex-1 xl:px-6 flex items-center gap-1.5 sm:gap-2 xl:gap-2.5 overflow-x-auto xl:overflow-visible no-scrollbar pt-2 pb-1 xl:py-0 border-t border-white/10 xl:border-t-0 text-xs sm:text-[13px] xl:text-[14px]"
          >
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTab(item.id);
                    setIsMoreOpen(false);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#262626] text-white font-bold shadow-sm'
                      : 'text-[#e5e5e5] hover:text-[#b3b3b3] font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            {/* OTT Platforms Modal Trigger (45+ Providers from Screenshots 1-4) */}
            <button
              type="button"
              onClick={onOpenOttModal}
              data-testid="navbar-ott-modal-trigger"
              className={`px-3 sm:px-3.5 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-1.5 border ${
                selectedOttPlatform
                  ? 'bg-[#E50914] text-white border-[#E50914] font-bold shadow-md'
                  : 'bg-[#1a1a1a] hover:bg-[#262626] border-white/15 hover:border-white/30 text-white font-semibold'
              }`}
              title="Explore 45+ OTT Platforms (JioHotstar, Prime Video, Zee5, SonyLiv, Apple TV, Netflix, etc.)"
            >
              <Clapperboard className={`w-3.5 h-3.5 ${selectedOttPlatform ? 'text-white' : 'text-[#E50914]'}`} />
              <span>{selectedOttPlatform ? `OTT: ${selectedOttPlatform}` : 'OTT Platforms'}</span>
              <span className="text-[10px] bg-black/40 px-1.5 py-0.2 rounded font-extrabold text-[#F5C518]">45+</span>
            </button>

            {/* Netflix "More ▾" Dropdown for Regional & Genre Hubs */}
            <div ref={moreContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsMoreOpen((prev) => !prev)}
                className={`px-3 sm:px-3.5 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-1 ${
                  activeMoreItem
                    ? 'bg-[#262626] text-white font-bold shadow-sm'
                    : 'text-[#e5e5e5] hover:text-[#b3b3b3] font-medium'
                }`}
                aria-expanded={isMoreOpen}
              >
                <span>{activeMoreItem ? `More · ${activeMoreItem.label}` : 'More'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isMoreOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <div
                className={`${
                  isMoreOpen
                    ? 'fixed xl:absolute right-4 xl:right-auto xl:left-0 top-[86px] xl:top-full xl:mt-2 w-48 bg-[#141414]/98 border border-white/15 border-t-2 border-t-[#e5e5e5] rounded-[4px] shadow-[0_16px_40px_rgba(0,0,0,0.95)] py-1.5 z-50 flex flex-col'
                    : 'sr-only'
                }`}
              >
                {MORE_NAV_ITEMS.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSelectTab(item.id);
                        setIsMoreOpen(false);
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full text-left px-4 py-2 text-xs sm:text-[13px] transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-white/15 text-white font-bold'
                          : 'text-[#e5e5e5] hover:bg-white/10 hover:text-white font-medium'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
};

export const Navbar = React.memo(NavbarComponent);
