import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, Zap, Layers, Send, ArrowUpRight } from 'lucide-react';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';
import {
  formatPriorityPassRemaining,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  grantPriorityPass,
  isPriorityPassActive,
  PRIORITY_PASS_DURATION_MS,
  PRIORITY_PASS_EVENT,
  PriorityPassState
} from '../utils/monetizationEngine';
import { PlayerAdOverlay } from './PlayerAdOverlay';

interface StardustyPlusModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUnlocked?: () => void;
}

export const StardustyPlusModal: React.FC<StardustyPlusModalProps> = ({
  isOpen,
  onClose,
  onUnlocked
}) => {
  const [passState, setPassState] = useState<PriorityPassState>(() => getPriorityPassState());
  const [isWatchingRewardAd, setIsWatchingRewardAd] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setIsWatchingRewardAd(false);
      return;
    }
    setPassState(getPriorityPassState());
    const onPassChange = () => setPassState(getPriorityPassState());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isWatchingRewardAd) {
        onClose();
      }
    };
    window.addEventListener(PRIORITY_PASS_EVENT, onPassChange);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(PRIORITY_PASS_EVENT, onPassChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, isWatchingRewardAd, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isPassActive = isPriorityPassActive(passState);
  const remainingLabel = formatPriorityPassRemaining(getPriorityPassRemainingMs(passState));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stardusty-plus-title"
      data-testid="stardusty-plus-modal"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 backdrop-blur-xl p-4"
      onClick={() => {
        if (!isWatchingRewardAd) onClose();
      }}
    >
      <div
        className={`relative w-full ${
          isWatchingRewardAd ? 'max-w-2xl' : 'max-w-lg'
        } overflow-hidden rounded-3xl border border-white/15 bg-[#121216] text-white shadow-[0_28px_70px_rgba(0,0,0,0.92)]`}
        onClick={(e) => e.stopPropagation()}
      >
        {isWatchingRewardAd ? (
          <div className="relative w-full aspect-video min-h-[300px] sm:min-h-[360px] bg-[#070707]">
            <PlayerAdOverlay
              mode="rewarded"
              rewardLabel="Stardusty Plus · 24h 4K Ad-Free Pass"
              onComplete={() => {
                const next = grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'rewarded');
                setPassState(next);
                setIsWatchingRewardAd(false);
                onUnlocked?.();
              }}
              onSkip={() => setIsWatchingRewardAd(false)}
            />
          </div>
        ) : (
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-white/85">
                  <Zap className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                  <span>Stardusty Plus</span>
                </div>
                <h2
                  id="stardusty-plus-title"
                  className="mt-3 text-2xl font-extrabold tracking-tight text-white"
                >
                  24h Priority Pass &amp; VIP Drops
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-white/60 leading-relaxed">
                  720p &amp; 1080p stay free and instant forever. Activate a 24h Priority Pass or join Telegram for exclusive zero-cost offers.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Stardusty Plus modal"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Priority Pass Status Banner */}
            <div className="rounded-2xl border border-white/12 bg-[#16161c] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/14 bg-white/[0.07] text-white">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-white">
                    {isPassActive
                      ? `Priority Pass Active (${remainingLabel})`
                      : '4K Priority Pass · Free Upgrade'}
                  </p>
                  <p className="text-xs text-white/58 mt-0.5">
                    Skip all player pre-rolls &amp; mid-rolls + unlock Batch Season Downloads for 24h.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="plus-activate-rewarded-button"
                onClick={() => setIsWatchingRewardAd(true)}
                className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] transition-colors cursor-pointer"
              >
                {isPassActive ? 'Extend +24h (15s Ad)' : 'Watch 15s Ad · Unlock Free'}
              </button>
            </div>

            {/* Included Benefits */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl border border-white/10 bg-[#15151a] p-3.5 space-y-1">
                <div className="flex items-center gap-2 font-bold text-white">
                  <Zap className="h-3.5 w-3.5 text-white/80" aria-hidden="true" />
                  <span>Zero Player Breaks</span>
                </div>
                <p className="text-white/55 leading-relaxed">
                  Uninterrupted 4K &amp; 1080p binge streaming across all direct HLS servers.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#15151a] p-3.5 space-y-1">
                <div className="flex items-center gap-2 font-bold text-white">
                  <Layers className="h-3.5 w-3.5 text-white/80" aria-hidden="true" />
                  <span>Batch Season Downloads</span>
                </div>
                <p className="text-white/55 leading-relaxed">
                  Save full seasons offline in one click inside the Download menu.
                </p>
              </div>
            </div>

            {/* Layer 5: Telegram Funnel Engine */}
            <div className="rounded-2xl border border-white/14 bg-[#17171d] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white flex items-center gap-2">
                  <Send className="h-4 w-4 text-white/85 shrink-0" aria-hidden="true" />
                  <span>Join Telegram · {TELEGRAM_HANDLE}</span>
                </p>
                <p className="text-xs text-white/60 mt-0.5">
                  Daily 4K movie drops, title requests, APK updates &amp; exclusive sponsor promos for free.
                </p>
              </div>
              <a
                href={TELEGRAM_CHANNEL_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="plus-telegram-join-link"
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 py-2 text-xs font-bold text-white hover:bg-white hover:text-[#0b0b0d] transition-colors"
              >
                <span>Join Free</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
