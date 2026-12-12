import React, { useState, useEffect } from 'react';
import { X, Monitor, PlayCircle, Subtitles, UserRound, BellRing, Send } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  getPushAlertPreference,
  isPushNotificationSupported,
  requestReleaseAlertsPermission,
  triggerTestReleaseNotification
} from '../utils/pushNotifications';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';

export interface StardustySettings {
  ambienceGlow: boolean;
  playerAmbientGlow: boolean;
  heroAutoAdvance: boolean;
  autoplayNextEpisode: boolean;
  preferredAudio: string;
  preferredSubtitle: string;
}

const SETTINGS_STORAGE_KEY = 'stardusty_settings_v1';

export const DEFAULT_STARDUSTY_SETTINGS: StardustySettings = {
  ambienceGlow: false,
  playerAmbientGlow: false,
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
      ambienceGlow: typeof parsed.ambienceGlow === 'boolean' ? parsed.ambienceGlow : false,
      playerAmbientGlow:
        typeof parsed.playerAmbientGlow === 'boolean' ? parsed.playerAmbientGlow : false,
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
  const [pushPref, setPushPref] = useState(() => getPushAlertPreference());

  useEffect(() => {
    if (!isOpen) return;
    setSettings(loadStardustySettings());
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
    };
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
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#0f090e]/88 backdrop-blur-2xl animate-fade-in"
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
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Settings
            </h1>
            <p className="mt-1.5 text-sm text-[#d6c0ca]">Saved automatically on this device.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-10 w-10 place-items-center rounded-full border border-[#e6537a]/28 bg-[#271823] text-[#faf2f6] transition-colors hover:bg-[#4c243a] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Left pill navigation sidebar */}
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
                      ? 'bg-gradient-to-r from-[#e6537a] to-[#a9264c] text-white shadow-[0_6px_22px_rgba(230,83,122,0.42)]'
                      : 'text-[#d6c0ca] hover:bg-[#35212f] hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right stacked rounded preference panel */}
          <div className="md:col-span-9 rounded-2xl border border-[#e6537a]/24 bg-[#1c1119]/96 divide-y divide-[#e6537a]/15 overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
            {section === 'browsing' && (
              <>
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-white">Ambience</h2>
                    <p className="mt-1 text-xs text-[#b89fa8]">
                      Lets pages softly glow with Stardusty’s subtle atmospheric studio lighting.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.ambienceGlow}
                    aria-label="Page ambience lighting"
                    onClick={() => updateSettings({ ambienceGlow: !settings.ambienceGlow })}
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.ambienceGlow
                        ? 'border-[#e297ad]/60 bg-[#861e3b]'
                        : 'border-[#e297ad]/22 bg-[#260914]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.ambienceGlow
                          ? 'translate-x-6 bg-white'
                          : 'translate-x-1 bg-[#efe4e8]'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Featured Hero Carousel</h2>
                    <p className="mt-1 text-xs text-[#b89fa8]">
                      Automatically rotate through featured cinema highlights on the home screen.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 max-w-md">
                    <button
                      type="button"
                      onClick={() => updateSettings({ heroAutoAdvance: true })}
                      className={`rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                        settings.heroAutoAdvance
                          ? 'border-[#e297ad]/65 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white shadow-[0_6px_18px_rgba(134,30,59,0.42)]'
                          : 'border-[#e297ad]/16 bg-[#16060b] text-[#efe4e8] hover:border-[#e297ad]/45 hover:bg-[#260914]'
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
                          ? 'border-[#e297ad]/65 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white shadow-[0_6px_18px_rgba(134,30,59,0.42)]'
                          : 'border-[#e297ad]/16 bg-[#16060b] text-[#efe4e8] hover:border-[#e297ad]/45 hover:bg-[#260914]'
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
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-white">Video Player Ambient Glow</h2>
                    <p className="mt-1 text-xs text-[#b89fa8]">
                      Projects a soft CSS-based ambient glow behind the video player frame while watching.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.playerAmbientGlow}
                    aria-label="Video Player Ambient Glow"
                    data-testid="settings-player-ambient-glow-toggle"
                    onClick={() =>
                      updateSettings({ playerAmbientGlow: !settings.playerAmbientGlow })
                    }
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.playerAmbientGlow
                        ? 'border-[#e297ad]/60 bg-[#861e3b]'
                        : 'border-[#e297ad]/22 bg-[#260914]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.playerAmbientGlow
                          ? 'translate-x-6 bg-white'
                          : 'translate-x-1 bg-[#efe4e8]'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Preferred Audio Language</h2>
                    <p className="mt-1 text-xs text-[#b89fa8]">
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
                            ? 'border-[#e297ad]/65 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white shadow-[0_6px_18px_rgba(134,30,59,0.42)]'
                            : 'border-[#e297ad]/16 bg-[#16060b] text-[#efe4e8] hover:border-[#e297ad]/45 hover:bg-[#260914]'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-white">Autoplay Next Episode</h2>
                    <p className="mt-1 text-xs text-[#b89fa8]">
                      Queue and start the next episode cleanly when the current episode finishes.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoplayNextEpisode}
                    aria-label="Autoplay Next Episode"
                    onClick={() =>
                      updateSettings({ autoplayNextEpisode: !settings.autoplayNextEpisode })
                    }
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.autoplayNextEpisode
                        ? 'border-[#e297ad]/60 bg-[#861e3b]'
                        : 'border-[#e297ad]/22 bg-[#260914]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.autoplayNextEpisode
                          ? 'translate-x-6 bg-white'
                          : 'translate-x-1 bg-[#efe4e8]'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            {section === 'subtitles' && (
              <div className="p-6 space-y-3">
                <div>
                  <h2 className="text-base font-bold text-white">Default Subtitles</h2>
                  <p className="mt-1 text-xs text-[#b89fa8]">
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
                          ? 'border-[#e297ad]/65 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white shadow-[0_6px_18px_rgba(134,30,59,0.42)]'
                          : 'border-[#e297ad]/16 bg-[#16060b] text-[#efe4e8] hover:border-[#e297ad]/45 hover:bg-[#260914]'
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
                  <h2 className="text-base font-bold text-white">Device Profile</h2>
                  <p className="mt-1 text-xs text-[#b89fa8]">
                    Your profile, watchlist, watch history, and reactions are stored locally in your browser.
                  </p>
                </div>
                <div className="max-w-sm">
                  <label htmlFor="settings-profile-name" className="block text-xs font-semibold text-[#efe4e8] mb-1.5">
                    Display name
                  </label>
                  <input
                    id="settings-profile-name"
                    value={profileName}
                    maxLength={32}
                    onChange={(e) => handleProfileSave(e.target.value)}
                    className="w-full rounded-xl border border-[#e297ad]/22 bg-[#16060b] px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#e297ad]"
                  />
                </div>
                <div className="pt-4 border-t border-[#e297ad]/15">
                  <h3 className="text-sm font-bold text-white mb-1">Install App (PWA)</h3>
                  <p className="text-xs text-[#b89fa8] mb-3">
                    Install Stardusty to launch in fullscreen and stream smoothly.
                  </p>
                  <PWAInstallButton variant="pill" onInstalled={() => onClose()} />
                </div>

                {isPushNotificationSupported() && (
                  <div className="pt-4 border-t border-[#e6537a]/18 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">New Releases Alerts (All Categories)</h3>
                      <p className="text-xs text-[#d6c0ca] mt-0.5">
                        Get instant notifications for new Movies, Series, Episodes, Anime &amp; K-Dramas.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid="settings-push-alerts-button"
                        onClick={async () => {
                          const res = await requestReleaseAlertsPermission();
                          setPushPref(
                            res.status === 'granted'
                              ? 'enabled'
                              : res.status === 'denied'
                                ? 'denied'
                                : getPushAlertPreference()
                          );
                        }}
                        disabled={pushPref === 'enabled' || pushPref === 'denied'}
                        className="inline-flex items-center gap-2 rounded-full border border-[#e6537a]/30 bg-[#271823] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4c243a] disabled:opacity-60 cursor-pointer shrink-0"
                      >
                        <BellRing className="h-3.5 w-3.5 text-[#f3b8c8]" />
                        <span>
                          {pushPref === 'enabled'
                            ? 'Alerts Enabled'
                            : pushPref === 'denied'
                              ? 'Blocked in Browser'
                              : 'Enable Release Alerts'}
                        </span>
                      </button>
                      {pushPref === 'enabled' && (
                        <button
                          type="button"
                          onClick={() => void triggerTestReleaseNotification()}
                          className="rounded-full border border-[#e6537a]/30 bg-[#35212f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4c243a] cursor-pointer"
                        >
                          Send Test Alert
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-[#e6537a]/18 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Join Stardusty Telegram</h3>
                    <p className="text-xs text-[#d6c0ca] mt-0.5">
                      Get latest movie drops, request titles &amp; official APK updates.
                    </p>
                  </div>
                  <a
                    href={TELEGRAM_CHANNEL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-[#38bdf8]/40 bg-[#172c3c] px-4 py-2 text-xs font-bold text-[#e0f2fe] hover:bg-[#1e3a52] transition-colors shrink-0"
                  >
                    <Send className="h-3.5 w-3.5 text-[#38bdf8]" />
                    <span>Join {TELEGRAM_HANDLE}</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
