import React, { useState, useEffect } from 'react';
import { X, Monitor, PlayCircle, Subtitles, UserRound, BellRing, Send, Zap } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  getPushAlertPreference,
  isPushNotificationSupported,
  requestReleaseAlertsPermission,
  triggerTestReleaseNotification
} from '../utils/pushNotifications';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';
import { StardustyPlusModal } from './StardustyPlusModal';
import {
  formatPriorityPassRemaining,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  isPriorityPassActive,
  PRIORITY_PASS_EVENT
} from '../utils/monetizationEngine';

import {
  StardustySettings,
  DEFAULT_STARDUSTY_SETTINGS,
  loadStardustySettings,
  saveStardustySettings
} from '../utils/stardustySettings';

export type { StardustySettings };
export { DEFAULT_STARDUSTY_SETTINGS, loadStardustySettings, saveStardustySettings };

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
  const [passState, setPassState] = useState(() => getPriorityPassState());
  const [isPlusModalOpen, setIsPlusModalOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSettings(loadStardustySettings());
    setPassState(getPriorityPassState());
    const syncPass = () => setPassState(getPriorityPassState());
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPlusModalOpen) onClose();
    };
    window.addEventListener(PRIORITY_PASS_EVENT, syncPass);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener(PRIORITY_PASS_EVENT, syncPass);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, isPlusModalOpen, onClose]);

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
      className="fixed inset-0 z-[120] overflow-y-auto bg-[#070707]/95 backdrop-blur-2xl animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
    >
      <div
        className="mx-auto max-w-5xl px-5 sm:px-8 pt-6 sm:pt-14 pb-28 sm:pb-16"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Settings
            </h1>
            <p className="mt-1.5 text-sm text-white/55">Saved automatically on this device.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/15 bg-[#15151a] text-white/85 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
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
                      ? 'bg-white text-[#0b0b0d] font-bold'
                      : 'text-white/75 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right stacked rounded preference panel */}
          <div className="md:col-span-9 rounded-2xl border border-white/10 bg-[#121216] divide-y divide-white/[0.08] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
            {section === 'browsing' && (
              <>
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-white">Ambience</h2>
                    <p className="mt-1 text-xs text-white/55">
                      Lets pages softly adapt with subtle ambient surface lighting.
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
                        ? 'border-white bg-white'
                        : 'border-white/20 bg-[#1c1c22]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.ambienceGlow
                          ? 'translate-x-6 bg-[#0b0b0d]'
                          : 'translate-x-1 bg-white/80'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-white">Fancy Navigation &amp; Animations</h2>
                    <p className="mt-1 text-xs text-white/55">
                      Off by default for maximum speed. Turn on for animated navigation shimmer, floating pill sheen, and spring card motion.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.fancyAnimations}
                    aria-label="Fancy Navigation and Animations"
                    data-testid="settings-fancy-animations-toggle"
                    onClick={() =>
                      updateSettings({ fancyAnimations: !settings.fancyAnimations })
                    }
                    className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                      settings.fancyAnimations
                        ? 'border-white bg-white'
                        : 'border-white/20 bg-[#1c1c22]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.fancyAnimations
                          ? 'translate-x-6 bg-[#0b0b0d]'
                          : 'translate-x-1 bg-white/80'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Featured Hero Carousel</h2>
                    <p className="mt-1 text-xs text-white/55">
                      Automatically rotate through featured cinema highlights on the home screen.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 max-w-md">
                    <button
                      type="button"
                      onClick={() => updateSettings({ heroAutoAdvance: true })}
                      className={`rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                        settings.heroAutoAdvance
                          ? 'border-white bg-white text-[#0b0b0d]'
                          : 'border-white/12 bg-[#16161b] text-white/85 hover:border-white/30 hover:bg-[#1e1e24]'
                      }`}
                    >
                      <span className="block text-sm font-bold">Auto</span>
                      <span className="block text-[11px] opacity-75">Rotate highlights</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSettings({ heroAutoAdvance: false })}
                      className={`rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                        !settings.heroAutoAdvance
                          ? 'border-white bg-white text-[#0b0b0d]'
                          : 'border-white/12 bg-[#16161b] text-white/85 hover:border-white/30 hover:bg-[#1e1e24]'
                      }`}
                    >
                      <span className="block text-sm font-bold">Paused</span>
                      <span className="block text-[11px] opacity-75">Manual switch only</span>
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
                    <p className="mt-1 text-xs text-white/55">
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
                        ? 'border-white bg-white'
                        : 'border-white/20 bg-[#1c1c22]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.playerAmbientGlow
                          ? 'translate-x-6 bg-[#0b0b0d]'
                          : 'translate-x-1 bg-white/80'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-6 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Preferred Audio Language</h2>
                    <p className="mt-1 text-xs text-white/55">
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
                            ? 'border-white bg-white text-[#0b0b0d] font-bold'
                            : 'border-white/12 bg-[#16161b] text-white/85 hover:border-white/30 hover:bg-[#1e1e24]'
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
                    <p className="mt-1 text-xs text-white/55">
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
                        ? 'border-white bg-white'
                        : 'border-white/20 bg-[#1c1c22]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full shadow transition-transform ${
                        settings.autoplayNextEpisode
                          ? 'translate-x-6 bg-[#0b0b0d]'
                          : 'translate-x-1 bg-white/80'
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
                  <p className="mt-1 text-xs text-white/55">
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
                          ? 'border-white bg-white text-[#0b0b0d] font-bold'
                          : 'border-white/12 bg-[#16161b] text-white/85 hover:border-white/30 hover:bg-[#1e1e24]'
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
                  <p className="mt-1 text-xs text-white/55">
                    Your profile, watchlist, watch history, and reactions are stored locally in your browser.
                  </p>
                </div>
                <div className="max-w-sm">
                  <label htmlFor="settings-profile-name" className="block text-xs font-semibold text-white/85 mb-1.5">
                    Display name
                  </label>
                  <input
                    id="settings-profile-name"
                    value={profileName}
                    maxLength={32}
                    onChange={(e) => handleProfileSave(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#16161b] px-4 py-2.5 text-sm text-white focus:outline-none focus:border-white/45"
                  />
                </div>
                <div className="pt-4 border-t border-white/10">
                  <h3 className="text-sm font-bold text-white mb-1">Install App (PWA)</h3>
                  <p className="text-xs text-white/55 mb-3">
                    Install Stardusty to launch in fullscreen and stream smoothly.
                  </p>
                  <PWAInstallButton variant="pill" onInstalled={() => onClose()} />
                </div>

                {isPushNotificationSupported() && (
                  <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-white">New Releases Alerts (All Categories)</h3>
                      <p className="text-xs text-white/60 mt-0.5">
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
                        className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#1a1a20] px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-60 cursor-pointer shrink-0"
                      >
                        <BellRing className="h-3.5 w-3.5 text-white/80" />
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
                          className="rounded-full border border-white/15 bg-[#222228] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15 cursor-pointer"
                        >
                          Send Test Alert
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Stardusty Plus · 4K Priority Pass</h3>
                    <p className="text-xs text-white/60 mt-0.5">
                      {isPriorityPassActive(passState)
                        ? `Active (${formatPriorityPassRemaining(getPriorityPassRemainingMs(passState))} left) · Zero player breaks`
                        : 'Watch a short 15s spot to skip all player breaks & unlock Batch Season Downloads for 24h.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="settings-stardusty-plus-button"
                    onClick={() => setIsPlusModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] transition-colors shrink-0 cursor-pointer"
                  >
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isPriorityPassActive(passState) ? 'Manage Pass' : 'Unlock Free 24h'}</span>
                  </button>
                </div>

                <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Join Stardusty Telegram</h3>
                    <p className="text-xs text-white/60 mt-0.5">
                      Get latest movie drops, request titles &amp; official APK updates.
                    </p>
                  </div>
                  <a
                    href={TELEGRAM_CHANNEL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-bold text-white hover:bg-white/15 transition-colors shrink-0"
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

      <StardustyPlusModal
        isOpen={isPlusModalOpen}
        onClose={() => setIsPlusModalOpen(false)}
      />
    </div>
  );
};
