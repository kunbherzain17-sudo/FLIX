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
  UserRound,
  Settings,
  Download,
  Send
} from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { StardustyLogo } from './StardustyLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';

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
  | 'downloads'
  | 'mylist'
  | 'myflix';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  isSearchOpen?: boolean;
  onOpenSearch?: () => void;
  onCloseSearch?: () => void;
  watchlistCount: number;
  downloadsCount?: number;
  onPlayMedia: (item: MediaItem) => void;
  onShowDetails: (item: MediaItem) => void;
  recentItems: MediaItem[];
  onOpenOttModal: () => void;
  onOpenSettings?: () => void;
  selectedOttPlatform?: string | null;
}

const PRIMARY_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'Series' },
  { id: 'kdrama', label: 'K-Drama' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'anime', label: 'Anime' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'nextpage', label: 'Discover' }
];

const MOBILE_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'Series' },
  { id: 'kdrama', label: 'K-Drama' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'nextpage', label: 'Discover' }
];

const MORE_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'pakistani', label: 'Pakistani' },
  { id: 'sports', label: 'Sports' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'anime', label: 'Anime' },
  { id: 'kdrama', label: 'K-Drama' },
  { id: 'downloads', label: 'Downloads' },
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
  searchQuery = '',
  onSearchChange,
  isSearchOpen: externalIsSearchOpen,
  onOpenSearch,
  onCloseSearch,
  watchlistCount,
  downloadsCount = 0,
  onPlayMedia,
  onShowDetails,
  recentItems,
  onOpenOttModal,
  onOpenSettings,
  selectedOttPlatform
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const [internalIsSearchOpen, setInternalIsSearchOpen] = useState(false);
  const isSearchOpen = externalIsSearchOpen !== undefined ? externalIsSearchOpen : internalIsSearchOpen;
  const setIsSearchOpen = (val: boolean) => {
    setInternalIsSearchOpen(val);
    if (val) {
      onOpenSearch?.();
    } else {
      onCloseSearch?.();
    }
  };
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
        onCloseSearch?.();
        return;
      }
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        e.preventDefault();
        setIsSearchOpen(true);
        onOpenSearch?.();
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCloseSearch, onOpenSearch]);

  const handleSearchToggle = () => {
    setIsNotificationsOpen(false);
    setIsProfileOpen(false);
    setIsExploreOpen(false);
    setIsSearchOpen(true);
    onOpenSearch?.();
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

  const markNotificationsRead = () => {
    setReadNotificationIds((previous) =>
      Array.from(new Set([...previous, ...notifications.map(getNotificationKey)])).slice(-100)
    );
  };

  return (
    <>
      <header
        className={`flix-floating-header fixed inset-x-0 top-0 z-50 pointer-events-none transition-all duration-300 ${
          isScrolled ? 'is-scrolled' : ''
        }`}
      >
        <div className="flix-header-inner pointer-events-auto">
          {/* Brand */}
          <div className="flex items-center shrink-0 min-w-0">
            <button
              onClick={() => handleNavigation('home')}
              className="flex items-center group text-left focus:outline-none cursor-pointer shrink-0 rounded-full px-1 py-0.5"
              aria-label="Stardusty home"
            >
              <StardustyLogo size="md" />
            </button>
          </div>

          {/* Primary destinations inside the floating pill */}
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
                  className={`flix-nav-link h-full rounded-full px-4 text-[13px] transition-all cursor-pointer ${
                    isActive
                      ? 'font-semibold text-white'
                      : 'text-[#efe4e8]/85 hover:text-white font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Hairline divider inside desktop floating pill */}
          <span className="flix-pill-divider hidden md:block" aria-hidden="true" />

          {/* Right: Search, Notifications, Profile */}
          <div
            ref={toolsContainerRef}
            className="flix-header-tools relative flex items-center gap-1.5 sm:gap-2 shrink-0"
          >
            {/* Expandable Search Input */}
            <div className="flix-search-control relative z-20">
              <button
                onClick={handleSearchToggle}
                className="text-[#f8f4f5] hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer h-9 w-9 grid place-items-center rounded-full hover:bg-[#861e3b]/35"
                aria-label="Search titles"
              >
                <Search className="w-[17px] h-[17px]" />
              </button>
            </div>

            {/* Notification Bell Icon with live unread counter */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !isNotificationsOpen;
                  setIsNotificationsOpen(next);
                  setIsProfileOpen(false);
                  setIsExploreOpen(false);
                  if (next) markNotificationsRead();
                }}
                aria-label="Notifications"
                className="relative grid h-9 w-9 place-items-center rounded-full text-[#f8f4f5] transition-colors hover:bg-[#861e3b]/35 hover:text-white cursor-pointer"
              >
                <Bell className="h-[17px] w-[17px]" aria-hidden="true" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#ff2e54] px-1 text-[9px] font-extrabold text-white ring-2 ring-[#100409]">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>

              {isNotificationsOpen && (
                <div className="flix-notification-menu absolute right-0 mt-3 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] bg-[#1c1119]/96 backdrop-blur-2xl border border-[#e6537a]/28 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.75)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-2.5 border-b border-[#e6537a]/18 flex items-center justify-between">
                    <span className="font-bold text-white tracking-wide">Stardusty Updates</span>
                    <span className="text-[10px] text-[#d6c0ca]">New releases &amp; episodes</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#e297ad]/10">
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
                        className="w-full p-3 hover:bg-[#861e3b]/25 cursor-pointer flex gap-3 items-center transition-colors text-left"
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
                          className="w-11 h-16 object-cover rounded-lg bg-[#16060b] shrink-0 hd-thumbnail text-transparent"
                          loading="lazy"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-white truncate">{item.title}</p>
                          <p className="text-[11px] text-[#b89fa8] truncate mt-0.5">
                            {item.genres.slice(0, 2).join(' · ')}
                          </p>
                          <span className="inline-block text-[10px] text-[#e297ad] font-bold uppercase tracking-wider mt-1">
                            {item.catalogStatus === 'new-episode'
                              ? item.catalogNote || 'New episode'
                              : 'Coming soon'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                  {notifications.length === 0 && (
                    <p className="px-4 py-6 text-center text-[#b89fa8]">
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
                className="flex items-center justify-center focus:outline-none group cursor-pointer"
                aria-label="Account profile"
              >
                <div className="grid h-9 w-9 place-items-center rounded-full text-[#efe4e8] transition-all group-hover:bg-[#861e3b]/35 group-hover:text-white">
                  <UserRound className="h-[17px] w-[17px]" aria-hidden="true" />
                </div>
              </button>

              {isProfileOpen && (
                <div className="flix-profile-menu absolute right-0 mt-3 max-h-[calc(100vh-var(--flix-header-height)-1.5rem)] w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto bg-[#1c1119]/96 backdrop-blur-2xl border border-[#e6537a]/28 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.75)] py-2 z-50 text-xs animate-fade-in">
                  <div className="px-4 py-3 border-b border-[#e6537a]/18 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#35212f] border border-[#e6537a]/35 flex items-center justify-center text-white font-semibold text-sm">
                      {profileName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{profileName}</p>
                      <p className="text-[10px] text-[#d6c0ca] font-semibold truncate">This device</p>
                    </div>
                  </div>

                  <div className="py-1">
                    <div className="px-4 py-2">
                      <label
                        htmlFor="flix-profile-name"
                        className="block text-[10px] text-[#b89fa8] mb-1"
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
                          className="min-w-0 flex-1 bg-[#16060b] border border-[#e297ad]/20 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#e297ad]/65"
                        />
                        <button
                          onClick={saveProfileName}
                          className="px-3 py-1.5 bg-[#861e3b] hover:bg-[#a82449] rounded-xl text-white font-semibold cursor-pointer transition-colors"
                        >
                          Save
                        </button>
                      </div>
                      {profileSaveMessage && (
                        <p role="status" className="mt-1 text-[10px] text-[#e297ad]">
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
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-[#efe4e8] transition-colors hover:bg-[#861e3b]/25 hover:text-white cursor-pointer"
                    >
                      <Compass className="h-4 w-4 text-[#e297ad]" />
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
                              className={`rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                activeTab === item.id
                                  ? 'bg-[#861e3b] font-semibold text-white'
                                  : 'text-[#efe4e8]/90 hover:bg-[#861e3b]/25 hover:text-white'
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
                          className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[#efe4e8]/90 transition-colors hover:bg-[#861e3b]/25 hover:text-white cursor-pointer"
                        >
                          <Clapperboard className="h-4 w-4 text-[#e297ad]" />
                          <span>{selectedOttPlatform || 'OTT Platforms'}</span>
                          <span className="ml-auto text-[10px] text-[#b89fa8]">45+</span>
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => {
                        handleNavigation('mylist');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-[#861e3b]/25 text-[#efe4e8] hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#e297ad]" />
                      <span>My List ({watchlistCount})</span>
                    </button>
                    <button
                      onClick={() => {
                        handleNavigation('downloads');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-[#4c243a]/55 text-[#faf2f6] hover:text-white flex items-center gap-2.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#f3b8c8]" />
                      <span>Offline Downloads ({downloadsCount})</span>
                    </button>
                    <button
                      onClick={() => {
                        handleNavigation('myflix');
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-[#4c243a]/55 text-[#faf2f6] hover:text-white flex items-center gap-2.5 cursor-pointer"
                    >
                      <Heart className="w-4 h-4 text-[#f3b8c8]" />
                      <span>My Stardusty</span>
                    </button>
                    <a
                      href={TELEGRAM_CHANNEL_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full text-left px-4 py-2 hover:bg-[#1e3a52]/70 text-[#bae6fd] hover:text-white flex items-center gap-2.5 transition-colors"
                    >
                      <Send className="w-4 h-4 text-[#38bdf8]" />
                      <span>Join Telegram ({TELEGRAM_HANDLE})</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileOpen(false);
                        setIsExploreOpen(false);
                        setIsNotificationsOpen(true);
                        markNotificationsRead();
                      }}
                      className="w-full cursor-pointer px-4 py-2 text-left text-[#faf2f6] transition-colors hover:bg-[#4c243a]/55 hover:text-white flex items-center gap-2.5"
                      aria-label="View notifications"
                    >
                      <Bell className="h-4 w-4 text-[#f3b8c8]" />
                      <span>Updates</span>
                      {unreadNotificationCount > 0 && (
                        <span className="ml-auto rounded-full bg-[#ff2e54] px-1.5 text-[10px] font-bold text-white">
                          {unreadNotificationCount}
                        </span>
                      )}
                    </button>
                    <PWAInstallButton
                      variant="menu-item"
                      onInstalled={() => setIsProfileOpen(false)}
                    />
                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          setIsExploreOpen(false);
                          onOpenSettings();
                        }}
                        className="w-full cursor-pointer px-4 py-2 text-left text-[#faf2f6] transition-colors hover:bg-[#4c243a]/55 hover:text-white flex items-center gap-2.5"
                      >
                        <Settings className="h-4 w-4 text-[#f3b8c8]" />
                        <span>Settings</span>
                      </button>
                    )}
                  </div>

                  <div className="pt-1 border-t border-[#e6537a]/18">
                    <button
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full text-left px-4 py-2 hover:bg-[#4c243a]/55 text-[#d6c0ca] hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Close Menu</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Responsive Quick Category Strip for Mobile & Tablet (< 1024px) */}
        <nav
          aria-label="Quick Categories"
          className="flix-mobile-category-strip pointer-events-auto no-scrollbar"
        >
          {[
            { id: 'home' as NavTab, label: 'Home' },
            { id: 'movies' as NavTab, label: 'Movies' },
            { id: 'tv' as NavTab, label: 'Series' },
            { id: 'kdrama' as NavTab, label: 'K-Drama' },
            { id: 'bollywood' as NavTab, label: 'Bollywood' },
            { id: 'anime' as NavTab, label: 'Anime' },
            { id: 'downloads' as NavTab, label: 'Downloads' },
            { id: 'nextpage' as NavTab, label: 'Discover' }
          ].map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`quick-tab-${item.id}`}
                onClick={() => handleNavigation(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flix-quick-cat-pill ${isActive ? 'is-active' : ''}`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Mobile Floating Bottom Pill Dock */}
      <nav aria-label="Mobile Navigation" className="flix-mobile-nav">
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon =
            item.id === 'home'
              ? House
              : item.id === 'movies'
                ? Film
                : item.id === 'tv'
                  ? Tv
                  : item.id === 'downloads'
                    ? Download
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
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                isActive ? 'text-white' : 'text-[#d6c0ca]'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};

export const Navbar = React.memo(NavbarComponent);
