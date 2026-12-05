import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Bell,
  X,
  Heart,
  LogOut,
  ChevronDown,
  Clapperboard,
  Compass,
  House,
  Film,
  Tv,
  UserRound
} from 'lucide-react';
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
  | 'nextpage'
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
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'Series' },
  { id: 'nextpage', label: 'Next Page' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'anime', label: 'Anime' }
];

const MORE_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'pakistani', label: 'Pakistani' },
  { id: 'sports', label: 'Sports' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'anime', label: 'Anime' },
  { id: 'kdrama', label: 'Asian Drama' },
  { id: 'popular', label: 'New & Popular' },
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
  const [isExploreOpen, setIsExploreOpen] = useState(false);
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
      console.warn('[Stardusty] Could not save notification read state in this browser.');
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
    if (!isNotificationsOpen && !isProfileOpen && !isExploreOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (toolsContainerRef.current && !toolsContainerRef.current.contains(target)) {
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
        setIsExploreOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isNotificationsOpen, isProfileOpen, isExploreOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExploreOpen(false);
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
        setIsSearchOpen(false);
        return;
      }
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
    } else {
      setIsSearchOpen(false);
    }
  };

  const handleNavigation = (tab: NavTab) => {
    searchInputRef.current?.blur();
    setIsSearchOpen(false);
    onSelectTab(tab);
  };

  const handleSearchSubmit = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    searchInputRef.current?.blur();
    setIsSearchOpen(false);
  };

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 border-b border-white/10 bg-[#080a10]/90 backdrop-blur-xl transition-shadow duration-300 ${
          isScrolled ? 'shadow-[0_8px_24px_rgba(0,0,0,0.4)]' : ''
        }`}
      >
      <div className="flix-header-inner">
          {/* Brand */}
          <div className="flex items-center">
            <button
              onClick={() => handleNavigation('home')}
              className="flex items-center group text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="Stardusty home"
            >
              <span className="flix-wordmark group-hover:opacity-95 transition-opacity">
                Stardusty
              </span>
            </button>
          </div>

          {/* Right: Search and Profile */}
          <div
            ref={toolsContainerRef}
            className="flix-header-tools relative flex items-center gap-2 sm:gap-3.5"
          >
            {/* Expandable Search Input */}
            <div
              className={`flix-search-control ${
                isSearchOpen
                  ? 'fixed left-1/2 top-[calc(var(--flix-header-height)+8px)] z-[60] w-[min(400px,calc(100vw-32px))] -translate-x-1/2'
                  : 'relative z-20'
              }`}
            >
              <div
                className={`flex items-center transition-all duration-200 ${
                  isSearchOpen
                    ? 'h-10 w-full rounded-xl border border-white/20 bg-[#10131c] px-3'
                    : 'h-9 w-9 justify-center rounded-full hover:bg-white/10'
                }`}
              >
                <button
                  onClick={handleSearchToggle}
                  className="text-white hover:text-[#b3b3b3] transition-colors focus:outline-none shrink-0 cursor-pointer"
                  aria-label="Search titles"
                >
                  <Search className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </button>
                <input
                  ref={searchInputRef}
                  type="text"
                  enterKeyHint="search"
                  value={searchQuery}
                  onFocus={() => setIsSearchOpen(true)}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={handleSearchSubmit}
                  placeholder="Search movies & series..."
                  aria-label="Search movies and series"
                  className={`w-full bg-transparent border-none text-xs sm:text-[13px] text-white placeholder-[#808080] px-2.5 focus:outline-none ${
                    isSearchOpen ? '' : 'hidden'
                  }`}
                  tabIndex={isSearchOpen ? 0 : -1}
                />
                {searchQuery && isSearchOpen && (
                  <button
                    onClick={() => onSearchChange('')}
                    className="text-[#b3b3b3] hover:text-white transition-colors p-0.5 cursor-pointer"
                    aria-label="Clear search query"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Notifications remain available from the profile menu. */}
            <div className={isNotificationsOpen ? 'relative' : 'hidden'}>
              {isNotificationsOpen && (
                <div className="flix-notification-menu absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] bg-[#141414]/96 border border-white/15 border-t-2 border-t-[#e5e5e5] rounded-[4px] shadow-[0_16px_40px_rgba(0,0,0,0.9)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between">
                    <span className="font-bold text-white tracking-wide">Stardusty Updates</span>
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
                          key={`${getNotificationKey(item)}:${item.poster_path || item.backdrop_path}`}
                          src={getOptimizedImageUrl(item.poster_path || item.backdrop_path, 'w780')}
                          alt={item.title}
                          onError={(e) => {
                            const target = e.currentTarget;
                            const altSrc = item.backdrop_path
                              ? getOptimizedImageUrl(item.backdrop_path, 'w780')
                              : '';
                            if (altSrc && !target.dataset.navFallback && target.src !== altSrc) {
                              target.dataset.navFallback = '1';
                              target.src = altSrc;
                            } else {
                              target.style.opacity = '0';
                            }
                          }}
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
                  setIsExploreOpen(false);
                }}
                className="flex items-center gap-1.5 focus:outline-none group cursor-pointer"
                aria-label="Account profile"
              >
                <div className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-[#191d28] text-[#c9c8d6] transition-all group-hover:ring-2 group-hover:ring-[#aebcf6]/50">
                  <UserRound className="h-5 w-5" aria-hidden="true" />
                </div>
              </button>

              {isProfileOpen && (
                <div className="flix-profile-menu absolute right-0 mt-2 max-h-[calc(100vh-var(--flix-header-height)-1rem)] w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto bg-[#141414]/96 border border-white/15 rounded-[4px] shadow-[0_16px_40px_rgba(0,0,0,0.9)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#191d28] border border-white/10 flex items-center justify-center text-white font-semibold text-sm">
                      {profileName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{profileName}</p>
                      <p className="text-[10px] text-[#aebcf6] font-semibold truncate">This device</p>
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
                          className="min-w-0 flex-1 bg-[#2f2f2f] border border-white/20 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-white"
                        />
                        <button
                          onClick={saveProfileName}
                          className="px-2.5 py-1.5 bg-[#E50914] hover:bg-[#b81d24] rounded-xl text-white font-semibold cursor-pointer transition-colors"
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
                      type="button"
                      onClick={() => setIsExploreOpen((open) => !open)}
                      aria-expanded={isExploreOpen}
                      aria-controls="flix-explore-menu"
                      aria-label="Explore options"
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-[#e5e5e5] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Compass className="h-4 w-4" />
                      <span>Explore categories</span>
                      <ChevronDown className={`ml-auto h-3.5 w-3.5 transition-transform ${isExploreOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isExploreOpen && (
                      <div id="flix-explore-menu" className="px-3 pb-2">
                        <div className="grid grid-cols-2 gap-1">
                          {MORE_NAV_ITEMS.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                handleNavigation(item.id);
                                setIsExploreOpen(false);
                                setIsProfileOpen(false);
                              }}
                              aria-current={activeTab === item.id ? 'page' : undefined}
                              className={`rounded-[4px] px-2 py-2 text-left transition-colors ${
                                activeTab === item.id
                                  ? 'bg-[#1d2331] font-semibold text-white'
                                  : 'text-[#c9c8d6] hover:bg-white/5 hover:text-white'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenOttModal();
                            setIsExploreOpen(false);
                            setIsProfileOpen(false);
                          }}
                          data-testid="navbar-ott-modal-trigger"
                          aria-label={selectedOttPlatform ? `OTT Platforms: ${selectedOttPlatform}` : 'OTT Platforms'}
                          className="mt-1 flex w-full items-center gap-2 rounded-[4px] px-2 py-2 text-left text-[#c9c8d6] transition-colors hover:bg-white/5 hover:text-white"
                        >
                          <Clapperboard className="h-4 w-4 text-[#a8c4ff]" />
                          <span>{selectedOttPlatform || 'OTT Platforms'}</span>
                          <span className="ml-auto text-[10px] text-[#8a8a98]">45+</span>
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => {
                        handleNavigation('mylist');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-[#e5e5e5] hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#E50914]" />
                      <span>My List ({watchlistCount})</span>
                    </button>
                    <button
                      onClick={() => {
                        handleNavigation('myflix');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-white/10 text-[#e5e5e5] hover:text-white flex items-center gap-2.5 cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#E50914]" />
                      <span>My Stardusty</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        setIsExploreOpen(false);
                        setIsNotificationsOpen(true);
                        setReadNotificationIds((previous) =>
                          Array.from(
                            new Set([...previous, ...notifications.map(getNotificationKey)])
                          ).slice(-100)
                        );
                      }}
                      className="w-full cursor-pointer px-4 py-2 text-left text-[#e5e5e5] transition-colors hover:bg-white/10 hover:text-white flex items-center gap-2.5"
                      aria-label="View notifications"
                    >
                      <Bell className="h-4 w-4" />
                      <span>Updates</span>
                      {unreadNotificationCount > 0 && (
                        <span className="ml-auto rounded-full bg-[#a8c4ff] px-1.5 text-[10px] font-bold text-[#080a10]">
                          {unreadNotificationCount}
                        </span>
                      )}
                    </button>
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

          {/* Primary destinations */}
          <nav aria-label="Primary Navigation" className="flix-primary-nav">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    handleNavigation(item.id);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flix-nav-link h-full rounded-[8px] px-4 text-[13px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#1d2331] text-white font-semibold'
                      : 'text-[#a5a5b0] hover:text-white font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

          </nav>
      </div>
      </header>
      <nav aria-label="Mobile Navigation" className="flix-mobile-nav">
      {PRIMARY_NAV_ITEMS.map((item) => {
        const Icon =
          item.id === 'home'
            ? House
            : item.id === 'movies'
              ? Film
              : item.id === 'tv'
                ? Tv
                : item.id === 'nextpage'
                  ? Compass
                  : Clapperboard;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigation(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-semibold ${
                isActive ? 'text-[#a8c4ff]' : 'text-[#a5a5b0]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};

export const Navbar = React.memo(NavbarComponent);
