import React, { useState, useEffect } from 'react';
import { X, Monitor, PlayCircle, Subtitles, UserRound } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

export interface StardustySettings {
  ambienceGlow: boolean;
  heroAutoAdvance: boolean;
  autoplayNextEpisode: boolean;
  preferredAudio: string;
  preferredSubtitle: string;
}

const SETTINGS_STORAGE_KEY = 'stardusty_settings_v1';

export const DEFAULT_STARDUSTY_SETTINGS: StardustySettings = {
  ambienceGlow: true,
  heroAutoAdvance: true,
  autoplayNextEpisode: true,
  preferredAudio: 'Original',
  preferredSubtitle: 'Off'
};

export function loadStardustySettings(): StardustySettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_STARDUSTY_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ambienceGlow: typeof parsed.ambienceGlow === 'boolean' ? parsed.ambienceGlow : true,
      heroAutoAdvance: typeof parsed.heroAutoAdvance === 'boolean' ? parsed.heroAutoAdvance : true,
      autoplayNextEpisode:
        typeof parsed.autoplayNextEpisode === 'boolean' ? parsed.autoplayNextEpisode : true,
      preferredAudio:
        typeof parsed.preferredAudio === 'string' && parsed.preferredAudio.trim()
          ? parsed.preferredAudio
          : 'Original',
      preferredSubtitle:
        typeof parsed.preferredSubtitle === 'string' && parsed.preferredSubtitle.trim()
          ? parsed.preferredSubtitle
          : 'Off'
    };
  } catch {
    return DEFAULT_STARDUSTY_SETTINGS;
  }
}

export function saveStardustySettings(next: StardustySettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('stardusty:settings-changed', { detail: next }));
  } catch {
    // Storage unavailable
  }
}

type SettingsSection = 'browsing' | 'playback' | 'subtitles' | 'account';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSyncHeroPaused?: (paused: boolean) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onSyncHeroPaused
}) => {
  const [section, setSection] = useState<SettingsSection>('browsing');
  const [settings, setSettings] = useState<StardustySettings>(() => loadStardustySettings());
  const [profileName, setProfileName] = useState<string>(() => {
    try {
      return localStorage.getItem('flix_profile_name') || 'My Profile';
    } catch {
      return 'My Profile';
    }
  });

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const updateSettings = (patch: Partial<StardustySettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveStardustySettings(next);
    if (typeof patch.heroAutoAdvance === 'boolean') {
      onSyncHeroPaused?.(!patch.heroAutoAdvance);
    }
  };

  const handleProfileSave = (value: string) => {
    setProfileName(value);
    const trimmed = value.trim().slice(0, 32);
    if (!trimmed) return;
    try {
      localStorage.setItem('flix_profile_name', trimmed);
    } catch {
      // Ignore storage error
    }
  };

  const NAV_ITEMS: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'browsing', label: 'Browsing', icon: <Monitor className="h-4 w-4" /> },
    { id: 'playback', label: 'Playback', icon: <PlayCircle className="h-4 w-4" /> },
    { id: 'subtitles', label: 'Subtitles', icon: <Subtitles className="h-4 w-4" /> },
    { id: 'account', label: 'Profile', icon: <UserRound className="h-4 w-4" /> }
  ];

  return (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#050103]/92 backdrop-blur-2xl animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
    >
      <div
        className="mx-auto max-w-5xl px-5 sm:px-8 pt-24 pb-16"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#f8f4f5]">
              Settings
            </h1>
            <p className="mt-1.5 text-sm text-[#b69da5]">Saved automatically on this device.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-10 w-10 place-items-center rounded-full border border-[#801d37]/50 bg-[#16060b] text-[#e2d4d9] transition-colors hover:bg-[#3a0c1a] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Left SweetFox pill navigation sidebar */}
          <nav
            aria-label="Settings sections"
            className="md:col-span-3 flex md:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-2 md:pb-0"
          >
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-[#861e3b] text-white shadow-[0_6px_20px_rgba(134,30,59,0.45)]'
                      : 'text-[#b69da5] hover:bg-[#1a060d] hover:text-[#f8f4f5]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right SweetFox stacked rounded preference panel */}
          <div className="md:col-span-9 rounded-2xl border border-[#801d37]/40 bg-[#0d0307]/90 divide-y divide-[#801d37]/25 overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
            {section === 'browsing' && (
              <>
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[#f8f4f5]">Ambience</h2>
                    <p className="mt-1 text-xs text-[#b69da5]">
                      Lets pages softly glow with Stardusty’s atmospheric obsidian-burgundy lighting.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.ambienceGlow}
                    onClick={() => updateSettings({ ambienceGlow: !settings.ambienceGlow })}
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.ambienceGlow
                        ? 'border-[#d78a9e]/60 bg-[#861e3b]'
                        : 'border-[#801d37]/40 bg-[#1a060d]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        settings.ambienceGlow ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-[#f8f4f5]">Featured Hero Carousel</h2>
                    <p className="mt-1 text-xs text-[#b69da5]">
                      Automatically rotate through featured cinema highlights on the home screen.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 max-w-md">
                    <button
                      type="button"
                      onClick={() => updateSettings({ heroAutoAdvance: true })}
                      className={`rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                        settings.heroAutoAdvance
                          ? 'border-[#d78a9e] bg-[#861e3b] text-white'
                          : 'border-[#801d37]/35 bg-[#16060b] text-[#e2d4d9] hover:border-[#801d37]/70'
                      }`}
                    >
                      <span className="block text-sm font-bold">Auto</span>
                      <span className="block text-[11px] opacity-80">Rotate highlights</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSettings({ heroAutoAdvance: false })}
                      className={`rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                        !settings.heroAutoAdvance
                          ? 'border-[#d78a9e] bg-[#861e3b] text-white'
                          : 'border-[#801d37]/35 bg-[#16060b] text-[#e2d4d9] hover:border-[#801d37]/70'
                      }`}
                    >
                      <span className="block text-sm font-bold">Paused</span>
                      <span className="block text-[11px] opacity-80">Manual switch only</span>
                    </button>
                  </div>
                </div>
              </>
            )}

            {section === 'playback' && (
              <>
                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-[#f8f4f5]">Preferred Audio Language</h2>
                    <p className="mt-1 text-xs text-[#b69da5]">
                      Automatically favor this dubbed or original audio track when available.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {['Original', 'Hindi', 'English', 'Japanese', 'Korean', 'Spanish'].map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => updateSettings({ preferredAudio: lang })}
                        className={`rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition-all cursor-pointer ${
                          settings.preferredAudio === lang
                            ? 'border-[#d78a9e] bg-[#861e3b] text-white'
                            : 'border-[#801d37]/35 bg-[#16060b] text-[#e2d4d9] hover:bg-[#2a0a15]'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[#f8f4f5]">Autoplay Next Episode</h2>
                    <p className="mt-1 text-xs text-[#b69da5]">
                      Queue and start the next episode cleanly when the current episode finishes.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoplayNextEpisode}
                    onClick={() =>
                      updateSettings({ autoplayNextEpisode: !settings.autoplayNextEpisode })
                    }
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.autoplayNextEpisode
                        ? 'border-[#d78a9e]/60 bg-[#861e3b]'
                        : 'border-[#801d37]/40 bg-[#1a060d]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        settings.autoplayNextEpisode ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            {section === 'subtitles' && (
              <div className="p-6 space-y-3">
                <div>
                  <h2 className="text-base font-bold text-[#f8f4f5]">Default Subtitles</h2>
                  <p className="mt-1 text-xs text-[#b69da5]">
                    Choose your default caption preference when real subtitle tracks are present.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {['Off', 'English', 'Hindi', 'Spanish', 'Arabic'].map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => updateSettings({ preferredSubtitle: sub })}
                      className={`rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition-all cursor-pointer ${
                        settings.preferredSubtitle === sub
                          ? 'border-[#d78a9e] bg-[#861e3b] text-white'
                          : 'border-[#801d37]/35 bg-[#16060b] text-[#e2d4d9] hover:bg-[#2a0a15]'
                      }`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {section === 'account' && (
              <div className="p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#f8f4f5]">Device Profile</h2>
                  <p className="mt-1 text-xs text-[#b69da5]">
                    Your profile, watchlist, watch history, and reactions are stored locally in your browser.
                  </p>
                </div>
                <div className="max-w-sm">
                  <label htmlFor="settings-profile-name" className="block text-xs font-semibold text-[#e2d4d9] mb-1.5">
                    Display name
                  </label>
                  <input
                    id="settings-profile-name"
                    value={profileName}
                    maxLength={32}
                    onChange={(e) => handleProfileSave(e.target.value)}
                    className="w-full rounded-xl border border-[#801d37]/50 bg-[#16060b] px-4 py-2.5 text-sm text-[#f8f4f5] focus:outline-none focus:border-[#d78a9e]"
                  />
                </div>
                <div className="pt-4 border-t border-[#801d37]/25">
                  <h3 className="text-sm font-bold text-[#f8f4f5] mb-1">Install App (PWA)</h3>
                  <p className="text-xs text-[#b69da5] mb-3">
                    Install Stardusty to launch in fullscreen and stream smoothly.
                  </p>
                  <PWAInstallButton variant="pill" onInstalled={() => onClose()} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
