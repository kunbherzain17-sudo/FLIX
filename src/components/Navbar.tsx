import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Bell,
  Heart,
  LogOut,
  ChevronDown,
  Clapperboard,
  UserRound,
  Settings,
  Download,
  Home,
  Tv,
  Film
} from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { StardustyLogo } from './StardustyLogo';
import { PWAInstallButton } from './PWAInstallButton';

export type NavTab =
  | 'home'
  | 'tv'
  | 'movies'
  | '4k'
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

const FourKIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="2.5" y="4.5" width="19" height="15" rx="3.5" />
    <text
      x="12"
      y="14.5"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontSize="8.2"
      fontWeight="800"
      fontFamily="system-ui, sans-serif"
      letterSpacing="-0.2"
    >
      4K
    </text>
  </svg>
);

const SweetFoxAvatarIcon: React.FC<{ className?: string }> = ({ className = 'h-[18px] w-[18px]' }) => (
  <svg
    viewBox="0 0 496 512"
    width="18"
    height="18"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M248 8C111 8 0 119 0 256s111 248 248 248 248-111 248-248S385 8 248 8zm0 96c48.6 0 88 39.4 88 88s-39.4 88-88 88-88-39.4-88-88 39.4-88 88-88zm0 344c-58.7 0-111.3-26.6-146.5-68.2 18.8-35.4 55.6-59.8 98.5-59.8 2.4 0 4.8.4 7.1 1.1 13 4.2 26.6 6.9 40.9 6.9 14.3 0 28-2.7 40.9-6.9 2.3-.7 4.7-1.1 7.1-1.1 42.9 0 79.7 24.4 98.5 59.8C359.3 421.4 306.7 448 248 448z" />
  </svg>
);

const PRIMARY_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'Series' },
  { id: '4k', label: '4K' }
];

const MOBILE_DOCK_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'movies', label: 'Movies', Icon: Clapperboard },
  { id: 'tv', label: 'Series', Icon: Tv },
  { id: '4k', label: '4K', Icon: FourKIcon }
];

const MORE_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string }> = [
  { id: 'kdrama', label: 'K-Drama' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'anime', label: 'Anime' },
  { id: 'pakistani', label: 'Pakistani' },
  { id: 'sports', label: 'Sports' },
  { id: 'nextpage', label: 'Discover' },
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
  const [isExploreOpen, setIsExploreOpen] = useState(true);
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
  const desktopToolsRef = useRef<HTMLDivElement>(null);
  const mobileToolsRef = useRef<HTMLDivElement>(null);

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
      const inDesktop = desktopToolsRef.current?.contains(target);
      const inMobile = mobileToolsRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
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
      if (e.key === '/') {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        e.preventDefault();
        setIsSearchOpen(true);
        onOpenSearch?.();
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
    setIsSearchOpen(false);
    setIsProfileOpen(false);
    setIsNotificationsOpen(false);
    setIsExploreOpen(false);
    onSelectTab(tab);
  };

  const markNotificationsRead = () => {
    setReadNotificationIds((previous) =>
      Array.from(new Set([...previous, ...notifications.map(getNotificationKey)])).slice(-100)
    );
  };

  const renderNotificationsMenu = () => (
    <div className="flix-notification-menu absolute right-0 mt-3 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] py-2 z-50 text-xs animate-fade-in">
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between">
        <span className="font-bold text-white tracking-wide">Stardusty Updates</span>
        <span className="text-[11px] text-white/55">New releases &amp; episodes</span>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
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
            className="w-full p-3 hover:bg-white/[0.07] cursor-pointer flex gap-3 items-center transition-colors text-left"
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
              className="w-11 h-16 object-cover rounded-lg bg-[#151518] shrink-0 hd-thumbnail text-transparent"
              loading="lazy"
            />
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-white truncate">{item.title}</p>
              <p className="text-[11px] text-white/55 truncate mt-0.5">
                {item.genres.slice(0, 2).join(' · ')}
              </p>
              <span className="inline-block text-[10px] text-white/80 font-semibold uppercase tracking-wider mt-1">
                {item.catalogStatus === 'new-episode'
                  ? item.catalogNote || 'New episode'
                  : 'Coming soon'}
              </span>
            </div>
          </button>
        ))}
      </div>
      {notifications.length === 0 && (
        <p className="px-4 py-6 text-center text-white/55">
          No new title updates right now.
        </p>
      )}
    </div>
  );

  const renderProfileMenu = () => (
    <div className="flix-profile-menu absolute right-0 mt-3 max-h-[calc(100vh-var(--flix-header-height)-1.5rem)] w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto py-2 z-50 text-xs animate-fade-in">
      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white font-semibold text-sm">
          {profileName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-white truncate">{profileName}</p>
          <p className="text-[11px] text-white/55 font-medium truncate">This device</p>
        </div>
      </div>

      <div className="py-1">
        <div className="px-4 py-2">
          <label
            htmlFor="flix-profile-name"
            className="block text-[11px] text-white/55 mb-1.5"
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
              className="min-w-0 flex-1 bg-[#181920] border border-white/12 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-white/45"
            />
            <button
              onClick={saveProfileName}
              className="px-3 py-1.5 bg-white hover:bg-[#e8e8ea] rounded-xl text-[#0b0b0d] font-bold cursor-pointer transition-colors"
            >
              Save
            </button>
          </div>
          {profileSaveMessage && (
            <p role="status" className="mt-1.5 text-[11px] text-white/80">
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
          className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.07] hover:text-white cursor-pointer"
        >
          <Clapperboard className="h-4 w-4 text-white/75" />
          <span>Explore categories</span>
          <ChevronDown
            className={`ml-auto h-3.5 w-3.5 text-white/60 transition-transform ${
              isExploreOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isExploreOpen && (
          <div id="flix-explore-menu" className="px-3 pb-2">
            <div className="grid grid-cols-2 gap-1">
              {MORE_NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigation(item.id)}
                  aria-current={activeTab === item.id ? 'page' : undefined}
                  className={`rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    activeTab === item.id
                      ? 'bg-white font-bold text-[#0b0b0d]'
                      : 'text-white/85 hover:bg-white/[0.08] hover:text-white'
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
              className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <Clapperboard className="h-4 w-4 text-white/75" />
              <span>{selectedOttPlatform || 'OTT Platforms'}</span>
              <span className="ml-auto text-[10px] text-white/50">45+</span>
            </button>
          </div>
        )}

        <button
          onClick={() => handleNavigation('mylist')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.07] text-white/85 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <Heart className="w-4 h-4 text-white/75" />
          <span>My List ({watchlistCount})</span>
        </button>
        <button
          onClick={() => handleNavigation('downloads')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.07] text-white/85 hover:text-white flex items-center gap-2.5 cursor-pointer"
        >
          <Download className="w-4 h-4 text-white/75" />
          <span>Offline Downloads ({downloadsCount})</span>
        </button>
        <button
          onClick={() => handleNavigation('myflix')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.07] text-white/85 hover:text-white flex items-center gap-2.5 cursor-pointer"
        >
          <Heart className="w-4 h-4 text-white/75" />
          <span>My Stardusty</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setIsProfileOpen(false);
            setIsExploreOpen(false);
            setIsNotificationsOpen(true);
            markNotificationsRead();
          }}
          className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.07] hover:text-white flex items-center gap-2.5"
          aria-label="View notifications"
        >
          <Bell className="h-4 w-4 text-white/75" />
          <span>Updates</span>
          {unreadNotificationCount > 0 && (
            <span className="ml-auto rounded-full bg-[#ff3b5c] px-1.5 text-[10px] font-bold text-white">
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
            className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.07] hover:text-white flex items-center gap-2.5"
          >
            <Settings className="h-4 w-4 text-white/75" />
            <span>Settings</span>
          </button>
        )}
      </div>

      <div className="pt-1 border-t border-white/10">
        <button
          onClick={() => setIsProfileOpen(false)}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.07] text-white/55 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Close Menu</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Centered Floating Capsule Pill (SweetFox kn-shell 1:1) */}
      <header
        className={`flix-floating-header kn-wrap ${isScrolled ? 'is-scrolled' : ''}`}
      >
        <div className="flix-header-inner kn-shell">
          <div className="flix-header-brand flex items-center shrink-0">
            <button
              onClick={() => handleNavigation('home')}
              className="kn-brand text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="Stardusty home"
            >
              <StardustyLogo size="md" />
            </button>
          </div>

          <nav aria-label="Primary Navigation" className="flix-primary-nav kn-tabs">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id && !isSearchOpen;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigation(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flix-nav-link kn-tab cursor-pointer ${isActive ? 'is-on' : ''}`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <span className="flix-pill-divider kn-div" aria-hidden="true" />

          <div
            ref={desktopToolsRef}
            className="flix-header-tools relative flex items-center shrink-0"
          >
            <button
              type="button"
              onClick={handleSearchToggle}
              className={`kn-icon ${isSearchOpen ? 'bg-white text-[#0b0b0d] hover:bg-white hover:text-[#0b0b0d]' : ''}`}
              aria-label="Search titles"
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={2} />
            </button>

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
                className="kn-icon relative"
              >
                <Bell className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                {unreadNotificationCount > 0 && (
                  <span className="kn-badge">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>
              {isNotificationsOpen && renderNotificationsMenu()}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(!isProfileOpen);
                  setIsNotificationsOpen(false);
                  setIsExploreOpen(false);
                }}
                className="kn-icon relative"
                aria-label="Account profile"
              >
                <SweetFoxAvatarIcon className="h-[18px] w-[18px]" />
              </button>
              {isProfileOpen && renderProfileMenu()}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Top Bar (Brand Left + Notifications/Profile Glass Circles Right) */}
      <div className="kn-mbar">
        <div className="kn-mbar-left">
          <button
            type="button"
            onClick={() => handleNavigation('home')}
            className="flex items-center cursor-pointer"
            aria-label="SweetFox home"
          >
            <StardustyLogo size="sm" />
          </button>
        </div>

        <div ref={mobileToolsRef} className="kn-mbar-right relative">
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
              aria-label="Mobile notifications"
              className="kn-macct relative"
            >
              <Bell className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
              {unreadNotificationCount > 0 && (
                <span className="kn-badge">
                  {unreadNotificationCount}
                </span>
              )}
            </button>
            {isNotificationsOpen && renderNotificationsMenu()}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
                setIsExploreOpen(false);
              }}
              className="kn-macct"
              aria-label="Mobile account profile"
            >
              <SweetFoxAvatarIcon className="h-[18px] w-[18px]" />
            </button>
            {isProfileOpen && renderProfileMenu()}
          </div>
        </div>
      </div>

      {/* Mobile Bottom Floating Dock (SweetFox kn-dock 1:1) */}
      <nav aria-label="Mobile Navigation" className="kn-dock">
        {MOBILE_DOCK_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id && !isSearchOpen;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavigation(id)}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              className={`kn-dtab ${isActive ? 'is-on' : ''}`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {isActive && <span>{label}</span>}
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleSearchToggle}
          aria-label="Search catalog"
          className={`kn-dicon ${isSearchOpen ? 'bg-white text-[#0b0b0d]' : ''}`}
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
      </nav>
    </>
  );
};

export const Navbar = React.memo(NavbarComponent);
