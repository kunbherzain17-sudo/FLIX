import React, { useEffect, useState } from 'react';
import { BellRing, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  getPushAlertPreference,
  isPushNotificationSupported,
  requestReleaseAlertsPermission,
  setPushAlertPreference
} from '../utils/pushNotifications';

const PWA_BANNER_DISMISSED_KEY = 'stardusty_pwa_banner_dismissed_v1';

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
  const [pushPref, setPushPref] = useState(() => getPushAlertPreference());
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Short welcoming dwell (2.5s) so first-time visitors see release alerts smoothly
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDwellElapsed(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const canShowInstall = !isInstalled && !pwaDismissed && (isInstallable || isIOS);
  const canShowPush = isPushNotificationSupported() && pushPref === 'default';

  if (!dwellElapsed || (!canShowInstall && !canShowPush)) {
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

  // Prioritize All-Releases Notifications on first visit; then Install App banner
  const showInstallCard = !canShowPush && canShowInstall;

  return (
    <>
      <div
        data-testid="smart-growth-prompt"
        className="fixed bottom-20 md:bottom-5 right-3 left-3 md:left-auto md:right-5 z-40 md:max-w-sm pointer-events-auto animate-fade-in"
      >
        {showInstallCard ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e6537a]/35 bg-[#271823]/95 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.65)] backdrop-blur-xl">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#4c243a] border border-[#e6537a]/30 text-[#ffd7e2]">
                <Smartphone className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">Install Stardusty App</p>
                <p className="text-[11px] text-[#d6c0ca] truncate">App-like speed &amp; offline player</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="smart-pwa-install-btn"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#e6537a] to-[#a9264c] px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install</span>
              </button>
              <button
                type="button"
                onClick={handleDismissInstall}
                aria-label="Dismiss install banner"
                className="p-1.5 rounded-full text-[#d6c0ca] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="push-alerts-banner"
            className="flex items-center justify-between gap-3 rounded-2xl border border-[#e6537a]/35 bg-[#271823]/95 px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.65)] backdrop-blur-xl"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#4c243a] border border-[#e6537a]/30 text-[#ffd7e2]">
                <BellRing className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">New Releases Alerts</p>
                <p className="text-[11px] text-[#d6c0ca] truncate">Movies, Series, Episodes, Anime &amp; K-Drama</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="enable-push-alerts-btn"
                onClick={handleEnablePush}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#e6537a] to-[#a9264c] px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <span>Allow</span>
              </button>
              <button
                type="button"
                onClick={handleDismissPush}
                aria-label="Dismiss release alerts prompt"
                className="p-1.5 rounded-full text-[#d6c0ca] hover:text-white hover:bg-white/10 cursor-pointer"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#e6537a]/30 bg-[#1c1119] p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">Add Stardusty to Home Screen</h3>
            <p className="mt-2 text-xs text-[#faf2f6] leading-relaxed">
              Tap <strong>Share</strong> in Safari&apos;s toolbar, then tap{' '}
              <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-full bg-[#861e3b] py-2 text-xs font-bold text-white cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
