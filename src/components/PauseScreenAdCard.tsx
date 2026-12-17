import React, { useEffect, useState } from 'react';
import { X, ArrowUpRight, Shield } from 'lucide-react';
import { MONETIZATION_CONFIG, PauseSponsorOffer } from '../config/monetization';
import {
  getOfferForRefreshCycle,
  isValidExternalAdUrl,
  normalizeRefreshIntervalMs
} from '../utils/monetizationEngine';
import { NativeAdWidgetFrame } from './NativeAdWidgetFrame';

interface PauseScreenAdCardProps {
  offers: readonly PauseSponsorOffer[];
  initialIndex?: number;
  refreshIntervalMs?: number;
  onDismiss: () => void;
}

export const PauseScreenAdCard: React.FC<PauseScreenAdCardProps> = ({
  offers,
  initialIndex = 0,
  refreshIntervalMs = MONETIZATION_CONFIG.pauseAd.refreshIntervalMs,
  onDismiss
}) => {
  const [refreshCycle, setRefreshCycle] = useState(0);
  const [impressionCount, setImpressionCount] = useState(1);

  const safeIntervalMs = normalizeRefreshIntervalMs(refreshIntervalMs);

  // Auto-Refreshing Viewable Unit: rotates offer & reloads VAST/Widget cleanly every 28s while paused
  useEffect(() => {
    const timer = window.setInterval(() => {
      setRefreshCycle((prev) => prev + 1);
      setImpressionCount((prev) => prev + 1);
    }, safeIntervalMs);
    return () => window.clearInterval(timer);
  }, [safeIntervalMs]);

  const activeOffer = getOfferForRefreshCycle(offers, initialIndex, refreshCycle);
  if (!activeOffer) return null;

  const hasExternalMedia =
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.outstream.vastTagUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.outstream.fallbackClipUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.pauseAd.widget.scriptUrl);

  return (
    <aside
      data-testid="pause-screen-ad-card"
      data-refresh-cycle={refreshCycle + 1}
      data-vcpm-impressions={impressionCount}
      aria-label="Sponsored recommendation"
      onClick={(e) => e.stopPropagation()}
      className="absolute right-4 bottom-20 sm:right-6 sm:bottom-24 z-30 w-[min(300px,calc(100%-2rem))] rounded-2xl border border-white/15 bg-[#121216]/90 p-4 text-white shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-2xl animate-fade-in"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/60">
          <Shield className="h-3.5 w-3.5 text-white/75 shrink-0" aria-hidden="true" />
          <span>{activeOffer.badgeText}</span>
        </div>
        <button
          type="button"
          data-testid="close-pause-ad-button"
          onClick={onDismiss}
          aria-label="Close pause recommendation"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/75 hover:bg-white/[0.16] hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {hasExternalMedia && (
        <div className="mt-2.5 overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0f] aspect-video">
          <NativeAdWidgetFrame
            vastTagUrl={MONETIZATION_CONFIG.pauseAd.outstream.vastTagUrl}
            fallbackClipUrl={MONETIZATION_CONFIG.pauseAd.outstream.fallbackClipUrl}
            widgetScriptUrl={MONETIZATION_CONFIG.pauseAd.widget.scriptUrl}
            widgetContainerId={MONETIZATION_CONFIG.pauseAd.widget.containerId}
            isViewable={true}
            refreshKey={refreshCycle}
            showAudioToggle={true}
            className="h-full w-full"
          >
            <a
              href={activeOffer.targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.09),rgba(14,15,21,0.98)_75%)] px-4 text-center hover:bg-white/[0.04] transition-colors"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-white/14 bg-white/[0.06] text-white/85">
                <Shield className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-semibold text-white/75 line-clamp-1">
                {activeOffer.sponsorName} · {activeOffer.badgeText}
              </span>
            </a>
          </NativeAdWidgetFrame>
        </div>
      )}

      <div key={activeOffer.id} className="mt-2 animate-fade-in">
        <h4 className="text-sm font-bold leading-snug text-white">
          {activeOffer.headline}
        </h4>
        <p className="mt-1 text-xs leading-relaxed text-white/62 line-clamp-2">
          {activeOffer.description}
        </p>
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2">
        <a
          href={activeOffer.targetUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] transition-colors"
        >
          <span>{activeOffer.ctaLabel}</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
        <button
          type="button"
          onClick={onDismiss}
          className="text-[11px] font-medium text-white/50 hover:text-white/85 transition-colors cursor-pointer px-1"
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
};
