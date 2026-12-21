import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { MONETIZATION_CONFIG, PauseSponsorOffer } from '../config/monetization';
import {
  isValidExternalAdUrl,
  normalizeRefreshIntervalMs
} from '../utils/monetizationEngine';
import { NativeAdWidgetFrame } from './NativeAdWidgetFrame';
import { useAdsDisabled } from '../hooks/useAdsDisabled';

interface PauseScreenAdCardProps {
  offers?: readonly PauseSponsorOffer[];
  initialIndex?: number;
  refreshIntervalMs?: number;
  onDismiss: () => void;
}

export const PauseScreenAdCard: React.FC<PauseScreenAdCardProps> = ({
  refreshIntervalMs = MONETIZATION_CONFIG.pauseAd.refreshIntervalMs,
  onDismiss
}) => {
  const [refreshCycle, setRefreshCycle] = useState(0);
  const [impressionCount, setImpressionCount] = useState(1);

  const adsDisabled = useAdsDisabled();
  const safeIntervalMs = normalizeRefreshIntervalMs(refreshIntervalMs);

  // Auto-refresh the real pause banner periodically while paused
  useEffect(() => {
    if (adsDisabled) return;
    const timer = window.setInterval(() => {
      setRefreshCycle((prev) => prev + 1);
      setImpressionCount((prev) => prev + 1);
    }, safeIntervalMs);
    return () => window.clearInterval(timer);
  }, [adsDisabled, safeIntervalMs]);

  const hasExternalMedia =
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.outstream.vastTagUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.outstream.fallbackClipUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.widget.scriptUrl);

  if (adsDisabled || !hasExternalMedia) return null;

  return (
    <aside
      data-testid="pause-screen-ad-card"
      data-refresh-cycle={refreshCycle + 1}
      data-vcpm-impressions={impressionCount}
      aria-label="Advertisement"
      onClick={(e) => e.stopPropagation()}
      className="absolute right-3 bottom-16 sm:right-6 sm:bottom-24 z-30 w-[min(320px,calc(100%-1.5rem))] overflow-hidden rounded-2xl border border-white/15 bg-[#0c0d12]/96 shadow-[0_20px_50px_rgba(0,0,0,0.8)] backdrop-blur-xl animate-fade-in"
    >
      <div className="relative w-full aspect-video bg-[#0b0b0f]">
        <span className="pointer-events-none absolute left-2.5 top-2.5 z-20 rounded bg-black/75 border border-white/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/80">
          Ad
        </span>
        <button
          type="button"
          data-testid="close-pause-ad-button"
          onClick={onDismiss}
          aria-label="Close pause ad"
          className="absolute right-2 top-2 z-20 grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/75 text-white/80 hover:bg-white hover:text-[#0b0b0d] transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>

        <NativeAdWidgetFrame
          vastTagUrl={MONETIZATION_CONFIG.pauseAd.outstream.vastTagUrl}
          fallbackClipUrl={MONETIZATION_CONFIG.pauseAd.outstream.fallbackClipUrl}
          widgetScriptUrl={MONETIZATION_CONFIG.pauseAd.widget.scriptUrl}
          widgetContainerId={MONETIZATION_CONFIG.pauseAd.widget.containerId}
          isViewable={true}
          refreshKey={refreshCycle}
          showAudioToggle={true}
          className="h-full w-full"
        />
      </div>
    </aside>
  );
};
