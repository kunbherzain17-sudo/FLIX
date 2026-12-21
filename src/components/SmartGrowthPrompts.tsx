import React, { useEffect, useState } from 'react';
import { BellRing, Download, Send, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  getPushAlertPreference,
  isPushNotificationSupported,
  requestReleaseAlertsPermission,
  setPushAlertPreference
} from '../utils/pushNotifications';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';

const PWA_BANNER_DISMISSED_KEY = 'stardusty_pwa_banner_dismissed_v1';
const TELEGRAM_BANNER_DISMISSED_KEY = 'stardusty_telegram_banner_dismissed_v1';
const TELEGRAM_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export const SmartGrowthPrompts: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dwellElapsed, setDwellElapsed] = useState(false);
  const [pwaDismissed, setPwaDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PWA_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [telegramDismissed, setTelegramDismissed] = useState<boolean>(() => {
    try {
      const ts = Number(localStorage.getItem(TELEGRAM_BANNER_DISMISSED_KEY) || 0);
      return Number.isFinite(ts) && ts > 0 && Date.now() - ts < TELEGRAM_COOLDOWN_MS;
    } catch {
      return false;
    }
  });
  const [pushPref, setPushPref] = useState(() => getPushAlertPreference());
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Wait for either user scroll past the hero or a calm 9s dwell so first-fold Top 10 stays unobstructed
  useEffect(() => {
    const reveal = () => setDwellElapsed(true);
    const onScroll = () => {
      if (window.scrollY > 180) {
        reveal();
        window.removeEventListener('scroll', onScroll);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    const timer = window.setTimeout(reveal, 9000);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
    };
  }, []);

  const canShowInstall = !isInstalled && !pwaDismissed && (isInstallable || isIOS);
  const canShowPush = isPushNotificationSupported() && pushPref === 'default';
  const canShowTelegram = !telegramDismissed;

  if (!dwellElapsed || (!canShowInstall && !canShowPush && !canShowTelegram)) {
    return null;
  }

  // Keep the browsing canvas free of unprompted floating promotional overlays;
  // community links, app install, and notifications remain cleanly accessible in Navbar, Settings, and Footer.
  if (!showIOSGuide) {
    return null;
  }

  const handleDismissInstall = () => {
    setPwaDismissed(true);
    try {
      localStorage.setItem(PWA_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage error
    }
  };

  const handleDismissPush = () => {
    setPushPref('dismissed');
    setPushAlertPreference('dismissed');
  };

  const handleEnablePush = async () => {
    const res = await requestReleaseAlertsPermission();
    setPushPref(
      res.status === 'granted'
        ? 'enabled'
        : res.status === 'denied'
          ? 'denied'
          : 'dismissed'
    );
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) setPwaDismissed(true);
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const handleDismissTelegram = () => {
    setTelegramDismissed(true);
    try {
      localStorage.setItem(TELEGRAM_BANNER_DISMISSED_KEY, String(Date.now()));
    } catch {
      // ignore storage error
    }
  };

  // Prioritize All-Releases Notifications -> Install App -> Telegram Exclusive Offers
  const showInstallCard = !canShowPush && canShowInstall;
  const showTelegramCard = !canShowPush && !canShowInstall && canShowTelegram;

  return (
    <>
      <div
        data-testid="smart-growth-prompt"
        className="fixed bottom-22 md:bottom-5 right-3 left-3 md:left-auto md:right-5 z-40 md:max-w-sm pointer-events-auto animate-fade-in"
      >
        {showInstallCard ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#141418]/95 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.65)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/pwa-192x192.png"
                alt="Stardusty"
                className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-md"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">Install Stardusty App</p>
                <p className="text-[11px] text-white/55 truncate">App-like speed &amp; offline player</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="smart-pwa-install-btn"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-white/90 px-3 py-1.5 text-xs font-bold text-[#0b0b0d] shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install</span>
              </button>
              <button
                type="button"
                onClick={handleDismissInstall}
                aria-label="Dismiss install banner"
                className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : showTelegramCard ? (
          <div
            data-testid="telegram-funnel-banner"
            className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#141418]/95 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/35 text-[#38bdf8]">
                <Send className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  Join {TELEGRAM_HANDLE} on Telegram
                </p>
                <p className="text-[11px] text-white/55 truncate">
                  Daily 4K drops &amp; mirror alerts
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={TELEGRAM_CHANNEL_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="telegram-funnel-join-btn"
                onClick={handleDismissTelegram}
                className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-white/90 px-3 py-1.5 text-xs font-bold text-[#0b0b0d] shadow-sm whitespace-nowrap"
              >
                <span>Join Free</span>
              </a>
              <button
                type="button"
                onClick={handleDismissTelegram}
                aria-label="Dismiss Telegram offers prompt"
                className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="push-alerts-banner"
            className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#141418]/95 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] border border-white/15 text-white">
                <BellRing className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">New Releases Alerts</p>
                <p className="text-[11px] text-white/55 truncate">Movies, Series, Episodes, Anime &amp; K-Drama</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="enable-push-alerts-btn"
                onClick={handleEnablePush}
                className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-white/90 px-3 py-1.5 text-xs font-bold text-[#0b0b0d] shadow-sm cursor-pointer whitespace-nowrap"
              >
                <span>Allow</span>
              </button>
              <button
                type="button"
                onClick={handleDismissPush}
                aria-label="Dismiss release alerts prompt"
                className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Stardusty on iPhone or iPad"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111115] p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">Add Stardusty to Home Screen</h3>
            <p className="mt-2 text-xs text-white/75 leading-relaxed">
              Tap <strong>Share</strong> in Safari&apos;s toolbar, then tap{' '}
              <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-full bg-white hover:bg-white/90 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
