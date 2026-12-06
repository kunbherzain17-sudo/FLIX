import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'pill' | 'menu-item' | 'banner';
  className?: string;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'pill',
  className = '',
  onInstalled
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);

  // Suppress completely if already running in standalone PWA mode
  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      setIsInstalling(true);
      const success = await install();
      setIsInstalling(false);
      if (success) {
        onInstalled?.();
      }
    } else if (isIOS) {
      setShowIOSModal(true);
    }
  };

  // If not installable and not iOS, render a manual fallback prompt only if forced or return null
  if (!isInstallable && !isIOS && variant !== 'menu-item') {
    return null;
  }

  const renderContent = () => {
    if (variant === 'menu-item') {
      return (
        <button
          type="button"
          onClick={handleInstallClick}
          data-testid="pwa-install-menu-item"
          aria-label="Install Stardusty App"
          className={`flex w-full items-center gap-2.5 px-4 py-2 text-left text-[#efe4e8] transition-colors hover:bg-[#260914] hover:text-white cursor-pointer ${className}`}
        >
          <Download className="h-4 w-4 text-[#e297ad]" />
          <span>Install Stardusty App</span>
        </button>
      );
    }

    if (variant === 'compact') {
      return (
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={isInstalling}
          data-testid="pwa-install-button"
          aria-label="Install App"
          className={`flex h-9 items-center gap-1.5 rounded-full border border-[#e297ad]/22 bg-[#16060b] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#380e1d] hover:border-[#e297ad]/50 cursor-pointer ${className}`}
        >
          <Download className="h-3.5 w-3.5 text-[#e297ad]" />
          <span>Install</span>
        </button>
      );
    }

    if (variant === 'banner') {
      return (
        <div
          data-testid="pwa-install-banner"
          className={`relative flex items-center justify-between gap-4 rounded-2xl border border-[#e297ad]/22 bg-[#16060b]/95 px-5 py-3 shadow-2xl backdrop-blur-xl ${className}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#380e1d]/80 border border-[#e297ad]/25 text-[#e297ad]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-white text-sm truncate">Install Stardusty App</p>
              <p className="text-xs text-[#b89fa8] truncate">Stream movies & series offline anytime in 4K</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            disabled={isInstalling}
            data-testid="pwa-install-banner-button"
            className="shrink-0 flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#c42852] to-[#861e3b] hover:from-[#d4315d] hover:to-[#9b2445] px-4 py-2 text-xs font-bold text-white transition-all shadow-[0_6px_18px_rgba(196,40,82,0.35)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Install</span>
          </button>
        </div>
      );
    }

    // Default 'pill'
    return (
      <button
        type="button"
        onClick={handleInstallClick}
        disabled={isInstalling}
        data-testid="pwa-install-button"
        aria-label="Install Stardusty App"
        className={`inline-flex items-center gap-2 rounded-full border border-[#e297ad]/22 bg-[#16060b] px-4 py-2 text-xs font-semibold text-white shadow-lg transition-all hover:bg-[#380e1d] hover:border-[#e297ad]/50 cursor-pointer ${className}`}
      >
        <Download className="h-3.5 w-3.5 text-[#e297ad]" />
        <span>Install App</span>
      </button>
    );
  };

  return (
    <>
      {renderContent()}

      {/* Guided iOS Safari Installation Modal */}
      {showIOSModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm animate-fade-in"
        >
          <div className="relative w-full max-w-sm rounded-3xl border border-[#e297ad]/22 bg-[#100409] p-6 shadow-2xl text-white">
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="absolute right-4 top-4 rounded-full p-1.5 text-[#b89fa8] hover:bg-[#380e1d] hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#380e1d]/80 border border-[#e297ad]/25 text-[#e297ad]">
                <Smartphone className="h-6 w-6" />
              </div>
              <div>
                <h3 id="ios-install-title" className="font-bold text-base text-white">
                  Install on iPhone / iPad
                </h3>
                <p className="text-xs text-[#b89fa8]">Add Stardusty to your Home Screen</p>
              </div>
            </div>

            <ol className="space-y-3.5 text-xs text-[#efe4e8] mb-5">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#861e3b] text-[11px] font-bold text-white">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-3.5 w-3.5 mx-1 text-[#e297ad]" /> <strong>Share</strong> button in the bottom Safari toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#861e3b] text-[11px] font-bold text-white">
                  2
                </span>
                <span>
                  Scroll down and tap <PlusSquare className="inline h-3.5 w-3.5 mx-1 text-[#e297ad]" /> <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#861e3b] text-[11px] font-bold text-white">
                  3
                </span>
                <span>
                  Tap <strong>Add</strong> in the top right. Stardusty will launch as a standalone app!
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full rounded-full bg-gradient-to-r from-[#c42852] to-[#861e3b] hover:from-[#d4315d] hover:to-[#9b2445] py-2.5 text-xs font-bold text-white transition-all shadow-[0_6px_18px_rgba(196,40,82,0.35)] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
