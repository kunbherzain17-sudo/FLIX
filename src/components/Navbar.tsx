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
  Smartphone,
  Home,
  Tv,
  Film,
  X,
  Flame,
  Trophy,
  Sparkles,
  Compass,
  TrendingUp,
  Users,
  Gift,
  Shuffle,
  Flag,
  BellRing
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { StardustyLogo, StardustyMark } from './StardustyLogo';
import {
  ANIME_AVATARS,
  AnimeAvatarId,
  isAnimeAvatarId,
  resolveAnimeAvatar
} from '../utils/animeAvatars';
import {
  getActiveProfile,
  PROFILES_EVENT,
  UserProfile
} from '../utils/userProfiles';
import {
  loadReminders,
  MediaReminder,
  REMINDERS_EVENT
} from '../utils/reminders';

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
  onOpenOttModal?: () => void;
  onOpenSettings?: () => void;
  onOpenProfiles?: () => void;
  onOpenReport?: () => void;
  onOpenEarnPremium?: () => void;
  onOpenPickOne?: () => void;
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

const AnimeProfileAvatarIcon: React.FC<{
  avatarId?: string;
  className?: string;
}> = ({ avatarId = 'cyber', className = 'h-[30px] w-[30px]' }) => {
  const avatar = resolveAnimeAvatar(avatarId);
  return (
    <img
      src={avatar.src}
      alt={`${avatar.label} (${avatar.archetype})`}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={(e) => {
        if (e.currentTarget.src.endsWith('/avatars/anime_avatar_cyber.jpg')) return;
        e.currentTarget.src = '/avatars/anime_avatar_cyber.jpg';
      }}
      className={`${className} rounded-full object-cover object-[center_25%] select-none bg-[#1a1b22]`}
      draggable={false}
    />
  );
};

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

const MORE_NAV_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'anime', label: 'Anime', Icon: Flame },
  { id: 'bollywood', label: 'Bollywood', Icon: Film },
  { id: 'kdrama', label: 'K-Drama', Icon: Sparkles },
  { id: 'pakistani', label: 'Pakistani', Icon: Tv },
  { id: 'sports', label: 'Sports', Icon: Trophy },
  { id: 'nextpage', label: 'Discover', Icon: Compass },
  { id: 'popular', label: 'New & Popular', Icon: TrendingUp },
  { id: 'downloads', label: 'Downloaded', Icon: Download }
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
  onOpenSettings,
  onOpenProfiles,
  onOpenReport,
  onOpenEarnPremium,
  onOpenPickOne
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
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [showAppModal, setShowAppModal] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  const [desktopMoreLeft, setDesktopMoreLeft] = useState<number | null>(null);
  const moreDropdownRef = useRef<HTMLDivElement>(null);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const desktopShellRef = useRef<HTMLDivElement>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMoreTriggerRef = useRef<HTMLButtonElement>(null);

  const isMoreActive = useMemo(
    () => MORE_NAV_ITEMS.some((item) => item.id === activeTab),
    [activeTab]
  );
  const activeMoreItem = useMemo(
    () => MORE_NAV_ITEMS.find((item) => item.id === activeTab),
    [activeTab]
  );
  const { isInstallable, install } = usePWAInstall();
  const [profileName, setProfileName] = useState(() => {
    try {
      return localStorage.getItem('flix_profile_name') || 'My Profile';
    } catch {
      return 'My Profile';
    }
  });
  const [selectedAvatarId, setSelectedAvatarId] = useState<AnimeAvatarId>(() => {
    try {
      const saved = localStorage.getItem('flix_profile_avatar');
      if (isAnimeAvatarId(saved)) {
        return saved;
      }
    } catch {}
    return 'cyber';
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
    return [...newEpisodes.slice(0, 2), ...comingSoon.slice(0, 2)];
  }, [recentItems]);

  const unreadNotificationCount = useMemo(
    () =>
      notifications.filter(
        (item) => !readNotificationIds.includes(getNotificationKey(item))
      ).length,
    [notifications, readNotificationIds]
  );

  const [activeProfileMeta, setActiveProfileMeta] = useState<UserProfile>(() => getActiveProfile());
  const [reminders, setReminders] = useState<MediaReminder[]>(() => loadReminders());

  useEffect(() => {
    const syncProfile = () => {
      const active = getActiveProfile();
      setActiveProfileMeta(active);
      setProfileName(active.name);
      setSelectedAvatarId(active.avatarId);
    };
    const syncReminders = () => setReminders(loadReminders());
    window.addEventListener(PROFILES_EVENT, syncProfile);
    window.addEventListener(REMINDERS_EVENT, syncReminders);
    window.addEventListener('storage', syncProfile);
    window.addEventListener('storage', syncReminders);
    return () => {
      window.removeEventListener(PROFILES_EVENT, syncProfile);
      window.removeEventListener(REMINDERS_EVENT, syncReminders);
      window.removeEventListener('storage', syncProfile);
      window.removeEventListener('storage', syncReminders);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('flix_read_notifications', JSON.stringify(readNotificationIds));
    } catch {
      console.warn('[Stardusty] Could not save notification read state in this browser.');
    }
  }, [readNotificationIds]);

  const selectAvatar = (avatarId: AnimeAvatarId) => {
    setSelectedAvatarId(avatarId);
    try {
      localStorage.setItem('flix_profile_avatar', avatarId);
    } catch {
      // ignore storage errors
    }
  };

  const saveProfileName = () => {
    const trimmedName = profileName.trim().slice(0, 32);
    if (!trimmedName) {
      setProfileSaveMessage('Enter a profile name first.');
      return;
    }
    try {
      localStorage.setItem('flix_profile_name', trimmedName);
      setProfileName(trimmedName);
      setProfileSaveMessage('Saved');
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
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  useEffect(() => {
    if (!isMoreOpen || isMobileViewport) return;
    const shell = desktopShellRef.current;
    const trigger = moreTriggerRef.current;
    if (!shell || !trigger) return;
    const shellRect = shell.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = 328;
    const centered = triggerRect.left - shellRect.left + triggerRect.width / 2 - menuWidth / 2;
    const clamped = Math.max(8, Math.min(centered, shellRect.width - menuWidth - 8));
    setDesktopMoreLeft(Math.round(clamped));
  }, [isMoreOpen, isMobileViewport]);

  useEffect(() => {
    if (!isNotificationsOpen && !isProfileOpen && !isMoreOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const inDesktop = desktopToolsRef.current?.contains(target);
      const inMobile = mobileToolsRef.current?.contains(target);
      const inMoreDesktop = moreDropdownRef.current?.contains(target);
      const inMoreMobile = mobileMoreRef.current?.contains(target);
      const inMoreTrigger = moreTriggerRef.current?.contains(target);
      const inMobileMoreTrigger = mobileMoreTriggerRef.current?.contains(target);
      if (
        !inDesktop &&
        !inMobile &&
        !inMoreDesktop &&
        !inMoreMobile &&
        !inMoreTrigger &&
        !inMobileMoreTrigger
      ) {
        setIsNotificationsOpen(false);
        setIsProfileOpen(false);
        setIsMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isNotificationsOpen, isProfileOpen, isMoreOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreOpen(false);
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
    setIsMoreOpen(false);
    setIsSearchOpen(!isSearchOpen);
  };

  const handleNavigation = (tab: NavTab) => {
    setIsSearchOpen(false);
    setIsProfileOpen(false);
    setIsNotificationsOpen(false);
    setIsMoreOpen(false);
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
      {reminders.length > 0 && (
        <div className="border-t border-white/10 pt-2">
          <div className="px-4 py-1.5 flex items-center justify-between text-[11px] text-white/65">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <BellRing className="h-3.5 w-3.5 text-amber-300" />
              My Reminders ({reminders.length})
            </span>
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-white/[0.06]">
            {reminders.slice(0, 6).map((rem) => (
              <div
                key={rem.key}
                className="px-4 py-2 flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{rem.title}</p>
                  <p className="text-[10px] text-white/50 truncate">
                    {rem.notifiedAt
                      ? 'Released · Ready to watch'
                      : rem.targetDate
                        ? `Scheduled · ${rem.targetDate}`
                        : 'Watching for release'}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    rem.notifiedAt
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-400/15 text-amber-200'
                  }`}
                >
                  {rem.notifiedAt ? 'Out' : 'Set'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {notifications.length === 0 && reminders.length === 0 && (
        <p className="px-4 py-6 text-center text-white/55">
          No new title updates right now.
        </p>
      )}
    </div>
  );

  const activeAvatar = resolveAnimeAvatar(selectedAvatarId);

  const renderProfileMenu = () => (
    <div
      data-testid="profile-menu-dropdown"
      className="flix-profile-menu absolute right-0 mt-3 max-h-[calc(100dvh-145px)] md:max-h-[calc(100vh-var(--flix-header-height)-1.5rem)] w-[328px] max-w-[calc(100vw-1.5rem)] overflow-y-auto z-50 text-xs animate-fade-in"
    >
      {/* Header Identity */}
      <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center gap-3.5">
        <div className="h-12 w-12 rounded-full overflow-hidden ring-1 ring-white/25 bg-[#0b0b0d] shrink-0 shadow-lg">
          <AnimeProfileAvatarIcon avatarId={selectedAvatarId} className="h-12 w-12" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white truncate tracking-tight flex items-center gap-1.5">
            <span className="truncate">{profileName}</span>
            {activeProfileMeta.isKids && (
              <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                Kids
              </span>
            )}
          </p>
          <p className="text-[11px] text-white/55 font-medium truncate">
            {activeAvatar.label} · {activeAvatar.archetype}
          </p>
        </div>
      </div>

      {/* HD Front-Profile Anime Avatar Picker (7 characters) */}
      <div className="px-4 py-3.5 border-b border-white/[0.08]">
        <div className="flex items-center justify-between mb-2.5">
          <p className="text-[11px] font-medium text-white/60">Choose anime character</p>
          <span className="text-[10.5px] text-white/40 tabular-nums">{ANIME_AVATARS.length} styles</span>
        </div>
        <div
          className="flex flex-wrap justify-center gap-x-2.5 gap-y-2.5"
          role="radiogroup"
          aria-label="Choose anime avatar"
        >
          {ANIME_AVATARS.map((avatar) => {
            const isSelected = selectedAvatarId === avatar.id;
            return (
              <button
                key={avatar.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={`${avatar.label} — ${avatar.archetype} anime avatar`}
                title={`${avatar.label} · ${avatar.archetype}`}
                data-testid={`avatar-option-${avatar.id}`}
                onClick={() => selectAvatar(avatar.id)}
                className="group flex w-[64px] flex-col items-center gap-1 cursor-pointer focus:outline-none"
              >
                <span
                  className={`relative block h-12 w-12 rounded-full overflow-hidden transition-all duration-150 ${
                    isSelected
                      ? 'ring-2 ring-white scale-105 shadow-[0_0_16px_rgba(255,255,255,0.3)]'
                      : 'ring-1 ring-white/15 opacity-80 group-hover:opacity-100 group-hover:ring-white/50 group-focus-visible:ring-2 group-focus-visible:ring-white'
                  }`}
                >
                  <img
                    src={avatar.src}
                    alt={`${avatar.label} (${avatar.archetype})`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-[center_25%]"
                    draggable={false}
                  />
                </span>
                <span
                  className={`text-[10px] leading-tight whitespace-nowrap truncate max-w-full transition-colors ${
                    isSelected ? 'text-white font-semibold' : 'text-white/50 group-hover:text-white/80'
                  }`}
                >
                  {avatar.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Profile Name Editor */}
      <div className="px-4 py-3 border-b border-white/[0.08]">
        <label
          htmlFor="flix-profile-name"
          className="block text-[11px] font-medium text-white/55 mb-1.5"
        >
          Profile name
        </label>
        <div className="flex items-center gap-2">
          <input
            id="flix-profile-name"
            value={profileName}
            maxLength={32}
            onChange={(event) => {
              setProfileName(event.target.value);
              setProfileSaveMessage('');
            }}
            className="min-w-0 flex-1 rounded-full bg-white/[0.06] border border-white/10 px-3.5 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-white/40"
          />
          <button
            type="button"
            onClick={saveProfileName}
            className="px-3.5 py-1.5 bg-white hover:bg-[#e8e8ea] rounded-full text-[#0b0b0d] text-[11.5px] font-bold cursor-pointer transition-colors shrink-0"
          >
            Save
          </button>
        </div>
        {profileSaveMessage && (
          <p role="status" className="mt-1.5 text-[11px] text-white/70">
            {profileSaveMessage}
          </p>
        )}
      </div>

      {/* Account & App Links */}
      <div className="py-1.5">
        <button
          onClick={() => handleNavigation('mylist')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.06] text-white/85 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <Heart className="w-4 h-4 text-white/65" />
          <span>My List</span>
          {watchlistCount > 0 && (
            <span className="ml-auto text-[11px] text-white/45 tabular-nums">{watchlistCount}</span>
          )}
        </button>
        <button
          onClick={() => handleNavigation('downloads')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.06] text-white/85 hover:text-white flex items-center gap-2.5 cursor-pointer"
        >
          <Download className="w-4 h-4 text-white/65" />
          <span>Offline Downloads</span>
          {downloadsCount > 0 && (
            <span className="ml-auto text-[11px] text-white/45 tabular-nums">{downloadsCount}</span>
          )}
        </button>
        <button
          onClick={() => handleNavigation('myflix')}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.06] text-white/85 hover:text-white flex items-center gap-2.5 cursor-pointer"
        >
          <UserRound className="w-4 h-4 text-white/65" />
          <span>My Activity</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setIsProfileOpen(false);
            setIsNotificationsOpen(true);
            markNotificationsRead();
          }}
          className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
          aria-label="View notifications"
        >
          <Bell className="h-4 w-4 text-white/65" />
          <span>Updates</span>
          {unreadNotificationCount > 0 && (
            <span className="ml-auto rounded-full bg-[#ff3b5c] px-1.5 text-[10px] font-bold text-white">
              {unreadNotificationCount}
            </span>
          )}
        </button>
        <button
          type="button"
          data-testid="profile-get-app-button"
          onClick={async () => {
            setIsProfileOpen(false);
            if (isInstallable) {
              await install();
            } else {
              setShowAppModal(true);
            }
          }}
          className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
        >
          <Smartphone className="h-4 w-4 text-white/65" />
          <span>Get the app</span>
          <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/70">
            PWA
          </span>
        </button>
        {onOpenProfiles && (
          <button
            type="button"
            data-testid="profile-switch-button"
            onClick={() => {
              setIsProfileOpen(false);
              onOpenProfiles();
            }}
            className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
          >
            <Users className="h-4 w-4 text-white/65" />
            <span>Switch / Add Profile</span>
          </button>
        )}
        {onOpenEarnPremium && (
          <button
            type="button"
            data-testid="profile-earn-premium-button"
            onClick={() => {
              setIsProfileOpen(false);
              onOpenEarnPremium();
            }}
            className="w-full cursor-pointer px-4 py-2 text-left text-amber-200 transition-colors hover:bg-amber-400/10 hover:text-amber-100 flex items-center gap-2.5"
          >
            <Gift className="h-4 w-4 text-amber-300" />
            <span>Earn Free Premium</span>
            <span className="ml-auto rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
              Free
            </span>
          </button>
        )}
        {onOpenPickOne && (
          <button
            type="button"
            data-testid="profile-pick-one-button"
            onClick={() => {
              setIsProfileOpen(false);
              onOpenPickOne();
            }}
            className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
          >
            <Shuffle className="h-4 w-4 text-white/65" />
            <span>Pick One For Me</span>
          </button>
        )}
        {onOpenReport && (
          <button
            type="button"
            data-testid="profile-report-button"
            onClick={() => {
              setIsProfileOpen(false);
              onOpenReport();
            }}
            className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
          >
            <Flag className="h-4 w-4 text-white/65" />
            <span>Report a Problem</span>
          </button>
        )}
        {onOpenSettings && (
          <button
            type="button"
            onClick={() => {
              setIsProfileOpen(false);
              onOpenSettings();
            }}
            className="w-full cursor-pointer px-4 py-2 text-left text-white/85 transition-colors hover:bg-white/[0.06] hover:text-white flex items-center gap-2.5"
          >
            <Settings className="h-4 w-4 text-white/65" />
            <span>Settings</span>
          </button>
        )}
      </div>

      <div className="py-1 border-t border-white/[0.08]">
        <button
          onClick={() => setIsProfileOpen(false)}
          className="w-full text-left px-4 py-2 hover:bg-white/[0.06] text-white/50 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Close Menu</span>
        </button>
      </div>
    </div>
  );

  const renderMoreCategoriesMenu = (position: 'desktop' | 'mobile' = 'desktop') => (
    <div
      id="flix-explore-menu"
      ref={position === 'desktop' ? moreDropdownRef : mobileMoreRef}
      data-testid="navbar-more-dropdown"
      style={
        position === 'desktop' && desktopMoreLeft !== null
          ? { left: `${desktopMoreLeft}px` }
          : undefined
      }
      className={
        position === 'desktop'
          ? 'absolute top-full mt-3 w-[328px] rounded-[22px] border border-white/[0.14] bg-[#11131c]/96 backdrop-blur-2xl p-3.5 shadow-[0_24px_64px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.12)] z-50 text-xs animate-fade-in'
          : 'fixed inset-x-4 bottom-[82px] mx-auto max-w-[364px] max-h-[calc(100dvh-165px)] overflow-y-auto rounded-[24px] border border-white/[0.14] bg-[#11131c]/97 backdrop-blur-2xl p-4 shadow-[0_28px_72px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.14)] z-50 text-xs animate-fade-in'
      }
    >
      <div className="px-1 pb-2.5 mb-3 flex items-center justify-between border-b border-white/[0.08]">
        <div className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/[0.08] border border-white/[0.1] text-white/85">
            <Clapperboard className="h-3.5 w-3.5" />
          </span>
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/85">
            Explore Hubs
          </span>
        </div>
        <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/60">
          4K &amp; HD
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {MORE_NAV_ITEMS.map(({ id, label, Icon }) => {
          const isCurrent = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`more-nav-item-${id}`}
              onClick={() => handleNavigation(id)}
              className={`group flex items-center gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition-all duration-150 cursor-pointer ${
                isCurrent
                  ? 'border-white bg-white font-bold text-[#0b0b0d] shadow-[0_6px_18px_rgba(255,255,255,0.16)]'
                  : 'border-white/[0.08] bg-white/[0.035] font-medium text-white/88 hover:border-white/[0.2] hover:bg-white/[0.09] hover:text-white active:scale-[0.98]'
              }`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors ${
                  isCurrent
                    ? 'bg-[#0b0b0d]/10 text-[#0b0b0d]'
                    : 'bg-white/[0.07] text-white/75 group-hover:bg-white/[0.12] group-hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] leading-tight">
                {label}
              </span>
              {id === 'downloads' && downloadsCount > 0 && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    isCurrent
                      ? 'bg-[#0b0b0d]/12 text-[#0b0b0d]'
                      : 'bg-white/12 text-white/85'
                  }`}
                >
                  {downloadsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Centered Floating Capsule Pill (SweetFox kn-shell 1:1) */}
      <header
        className={`flix-floating-header kn-wrap ${isScrolled ? 'is-scrolled' : ''}`}
      >
        <div ref={desktopShellRef} className="flix-header-inner kn-shell">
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

            <div className="relative inline-flex items-center">
              <button
                ref={moreTriggerRef}
                type="button"
                data-testid="desktop-more-nav-trigger"
                onClick={() => {
                  const next = !isMoreOpen;
                  setIsMoreOpen(next);
                  setIsProfileOpen(false);
                  setIsNotificationsOpen(false);
                }}
                aria-expanded={isMoreOpen}
                aria-label="More categories"
                className={`flix-nav-link kn-tab cursor-pointer flex items-center gap-1.5 ${isMoreActive ? 'is-on' : ''}`}
              >
                <span>{isMoreActive ? activeMoreItem?.label || 'More' : 'More'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-current transition-transform duration-200 ${
                    isMoreOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </nav>

          <span className="flix-pill-divider kn-div" aria-hidden="true" />

          <div
            ref={desktopToolsRef}
            className="flix-header-tools relative flex items-center shrink-0"
          >
            <button
              type="button"
              onClick={handleSearchToggle}
              aria-pressed={isSearchOpen}
              className={`kn-icon ${isSearchOpen ? 'is-on' : ''}`}
              aria-label="Search titles"
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={2.1} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !isNotificationsOpen;
                  setIsNotificationsOpen(next);
                  setIsProfileOpen(false);
                  setIsMoreOpen(false);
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
                data-testid="desktop-profile-trigger"
                onClick={() => {
                  const next = !isProfileOpen;
                  setIsProfileOpen(next);
                  setIsNotificationsOpen(false);
                  setIsMoreOpen(false);
                }}
                className="kn-icon relative overflow-hidden"
                aria-label="Account profile"
              >
                <AnimeProfileAvatarIcon
                  avatarId={selectedAvatarId}
                  className="h-[30px] w-[30px] ring-1 ring-white/25"
                />
              </button>
              {isProfileOpen && renderProfileMenu()}
            </div>
          </div>
          {isMoreOpen && !isMobileViewport && renderMoreCategoriesMenu('desktop')}
        </div>
      </header>

      {/* Mobile Top Bar (Brand Left + Notifications/Profile Glass Circles Right) */}
      <div className={`kn-mbar ${isScrolled ? 'is-scrolled' : ''}`}>
        <div className="kn-mbar-left">
          <button
            type="button"
            onClick={() => handleNavigation('home')}
            className="flex items-center cursor-pointer"
            aria-label="Stardusty home"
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
                setIsMoreOpen(false);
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
              data-testid="mobile-profile-trigger"
              onClick={() => {
                const next = !isProfileOpen;
                setIsProfileOpen(next);
                setIsNotificationsOpen(false);
                setIsMoreOpen(false);
              }}
              className="kn-macct overflow-hidden"
              aria-label="Mobile account profile"
            >
              <AnimeProfileAvatarIcon
                avatarId={selectedAvatarId}
                className="h-[30px] w-[30px]"
              />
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
          ref={mobileMoreTriggerRef}
          type="button"
          data-testid="mobile-more-nav-trigger"
          onClick={() => {
            setIsMoreOpen((prev) => !prev);
            setIsProfileOpen(false);
            setIsNotificationsOpen(false);
          }}
          aria-label="More categories"
          className={`kn-dtab ${isMoreActive ? 'is-on' : ''}`}
        >
          <ChevronDown
            className={`h-[18px] w-[18px] shrink-0 transition-transform ${isMoreOpen ? 'rotate-180' : ''}`}
          />
          {isMoreActive && <span>{activeMoreItem?.label || 'More'}</span>}
        </button>

        <button
          type="button"
          onClick={handleSearchToggle}
          aria-pressed={isSearchOpen}
          aria-label="Search catalog"
          className={`kn-dicon ${isSearchOpen ? 'is-on' : ''}`}
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
      </nav>

      {/* Mobile More Categories Drawer */}
      {isMoreOpen && isMobileViewport && renderMoreCategoriesMenu('mobile')}

      {/* Dedicated Functional Stardusty App Install Dialog */}
      {showAppModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stardusty-app-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md animate-fade-in"
        >
          <div className="relative w-full max-w-md rounded-3xl border border-white/20 bg-[#101117] p-6 shadow-2xl text-white">
            <button
              type="button"
              onClick={() => setShowAppModal(false)}
              className="absolute right-4 top-4 rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3.5 mb-5">
              <StardustyMark className="h-12 w-auto" />
              <div>
                <h3 id="stardusty-app-modal-title" className="font-extrabold text-lg text-white">
                  Get Stardusty App
                </h3>
                <p className="text-xs text-white/55">Seamless 4K streaming &amp; offline playback</p>
              </div>
            </div>

            <div className="space-y-3 mb-6 text-xs text-white/80">
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                <Smartphone className="h-5 w-5 text-white/80 shrink-0" />
                <div>
                  <p className="font-bold text-white">1-Tap Launch &amp; Full Screen</p>
                  <p className="text-[11px] text-white/55">Standalone native experience, zero address bar clutter.</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                <Download className="h-5 w-5 text-white/80 shrink-0" />
                <div>
                  <p className="font-bold text-white">Offline Downloads</p>
                  <p className="text-[11px] text-white/55">Download movies and full seasons to watch offline anywhere.</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 mb-6 text-xs text-white/75 space-y-2">
              <p className="font-bold text-white text-[11px] uppercase tracking-wider">How to install on your device:</p>
              <p>• <strong>Chrome / Edge / Desktop</strong>: Click the install icon in the URL bar, or click &ldquo;Install App&rdquo; below.</p>
              <p>• <strong>iPhone / iPad</strong>: Tap <strong>Share</strong> in Safari, then tap <strong>Add to Home Screen</strong>.</p>
              <p>• <strong>Android</strong>: Tap the menu (⋮) in Chrome and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
            </div>

            <div className="flex gap-2.5">
              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    await install();
                    setShowAppModal(false);
                  }}
                  className="flex-1 rounded-full bg-white hover:bg-[#eaeaea] py-3 text-xs font-bold text-[#0b0b0d] transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <Download className="h-4 w-4" />
                  <span>Install App Now</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowAppModal(false);
                  handleNavigation('downloads');
                }}
                className="flex-1 rounded-full border border-white/20 bg-white/10 hover:bg-white/15 py-3 text-xs font-bold text-white transition-colors cursor-pointer text-center"
              >
                Go to Offline Library
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const Navbar = React.memo(NavbarComponent);
