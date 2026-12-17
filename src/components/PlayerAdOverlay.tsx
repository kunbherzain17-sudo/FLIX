import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, ExternalLink, FastForward, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { MONETIZATION_CONFIG, VastTagConfig } from '../config/monetization';
import {
  fetchVastXmlText,
  fireImpressionBeacons,
  parseVastXml,
  VastMediaResult
} from '../utils/monetizationEngine';

export type PlayerAdMode = 'preroll' | 'midroll' | 'rewarded';

interface PlayerAdOverlayProps {
  mode: PlayerAdMode;
  rewardLabel?: string;
  onComplete: () => void;
  onSkip: () => void;
}

export const PlayerAdOverlay: React.FC<PlayerAdOverlayProps> = ({
  mode,
  rewardLabel = '24h 4K Priority Pass',
  onComplete,
  onSkip
}) => {
  const cfg: VastTagConfig =
    mode === 'midroll'
      ? MONETIZATION_CONFIG.vastMidRoll
      : mode === 'rewarded'
        ? {
            ...MONETIZATION_CONFIG.vastPreRoll,
            vastTagUrl: MONETIZATION_CONFIG.rewardedPass.vastTagUrl,
            fallbackClipUrl: MONETIZATION_CONFIG.rewardedPass.fallbackClipUrl,
            durationSec: MONETIZATION_CONFIG.rewardedPass.durationSec,
            skipAfterSec: MONETIZATION_CONFIG.rewardedPass.durationSec,
            sponsorName: 'Stardusty Reward',
            sponsorHeadline: `Unlock ${rewardLabel}`,
            sponsorSubline: 'Watch this short sponsor spot to activate your instant upgrade.',
            ctaLabel: 'Open Partner'
          }
        : MONETIZATION_CONFIG.vastPreRoll;

  const isRewarded = mode === 'rewarded';
  const [resolvedVast, setResolvedVast] = useState<VastMediaResult | null>(null);
  const [totalSec, setTotalSec] = useState<number>(cfg.durationSec);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  // Default muted so browsers always allow immediate VAST autoplay without losing transient gesture activation
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [videoFailed, setVideoFailed] = useState<boolean>(false);
  const [hasVideoFrame, setHasVideoFrame] = useState<boolean>(false);
  const adVideoRef = useRef<HTMLVideoElement | null>(null);
  const firedImpressionRef = useRef<boolean>(false);
  const firedStartRef = useRef<boolean>(false);
  const firedCompleteRef = useRef<boolean>(false);
  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let cancelled = false;
    completedRef.current = false;
    firedImpressionRef.current = false;
    firedStartRef.current = false;
    firedCompleteRef.current = false;
    setElapsedSec(0);
    setVideoFailed(false);
    setHasVideoFrame(false);
    setTotalSec(cfg.durationSec);

    if (cfg.vastTagUrl && /^https?:\/\//i.test(cfg.vastTagUrl)) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8500);

      fetchVastXmlText(cfg.vastTagUrl, controller.signal)
        .then((xml) => {
          if (cancelled || !xml) return;
          const parsed = parseVastXml(xml);
          if (parsed) {
            setResolvedVast(parsed);
            const boundedDuration = isRewarded
              ? Math.min(20, Math.max(12, parsed.durationSec))
              : Math.min(20, Math.max(10, parsed.durationSec));
            setTotalSec(boundedDuration);
          }
        })
        .catch(() => {})
        .finally(() => window.clearTimeout(timeout));
      return () => {
        cancelled = true;
        window.clearTimeout(timeout);
        controller.abort();
      };
    }

    setResolvedVast(null);
    return () => {
      cancelled = true;
    };
  }, [cfg.vastTagUrl, cfg.durationSec, isRewarded, mode]);

  // Fire VAST impression beacons once when ad displays
  useEffect(() => {
    if (firedImpressionRef.current) return;
    const impressions = resolvedVast?.impressionUrls || [];
    if (impressions.length === 0) return;
    firedImpressionRef.current = true;
    fireImpressionBeacons(impressions);
  }, [resolvedVast]);

  const fireStartTrackingOnce = () => {
    if (firedStartRef.current || !resolvedVast?.startTrackingUrls?.length) return;
    firedStartRef.current = true;
    fireImpressionBeacons(resolvedVast.startTrackingUrls);
  };

  const fireCompleteTrackingOnce = () => {
    if (firedCompleteRef.current || !resolvedVast?.completeTrackingUrls?.length) return;
    firedCompleteRef.current = true;
    fireImpressionBeacons(resolvedVast.completeTrackingUrls);
  };

  const fireCompleteRef = useRef<() => void>(() => {});
  fireCompleteRef.current = fireCompleteTrackingOnce;

  const activeVideoUrl = !videoFailed
    ? resolvedVast?.mediaUrl || (cfg.fallbackClipUrl ? cfg.fallbackClipUrl : '')
    : '';

  // Ensure VAST video starts muted cleanly across mobile & desktop browsers + fails over if stalled
  useEffect(() => {
    const el = adVideoRef.current;
    if (!el || !activeVideoUrl) {
      setHasVideoFrame(false);
      return;
    }

    setHasVideoFrame(false);
    el.muted = isMuted;
    el.play().catch(() => {
      el.muted = true;
      setIsMuted(true);
      el.play().catch(() => setVideoFailed(true));
    });

    const stallGuard = window.setTimeout(() => {
      if (el.readyState < 2 && el.currentTime === 0) {
        setVideoFailed(true);
      }
    }, 7500);

    return () => window.clearTimeout(stallGuard);
  }, [activeVideoUrl]);

  const skipThreshold = isRewarded
    ? totalSec
    : Math.min(totalSec, cfg.skipAfterSec);
  const remainingSec = Math.max(0, totalSec - elapsedSec);
  const remainingToSkip = Math.max(0, skipThreshold - elapsedSec);
  const canSkip = !isRewarded && remainingToSkip <= 0;
  const progressPercent = totalSec > 0 ? Math.min(100, Math.round((elapsedSec / totalSec) * 100)) : 0;

  // Deterministic 1s countdown timer (works identically for VAST clips and clean monochrome sponsor stage)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= totalSec && !completedRef.current) {
          completedRef.current = true;
          fireCompleteRef.current();
          window.setTimeout(() => onCompleteRef.current(), 120);
        }
        return Math.min(totalSec, next);
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [totalSec]);

  const targetHref = resolvedVast?.clickThroughUrl || cfg.clickThroughUrl;
  const cleanVastTitle =
    resolvedVast?.adTitle && !/^\d+$/.test(resolvedVast.adTitle.trim())
      ? resolvedVast.adTitle.trim()
      : '';
  const headline = cleanVastTitle || cfg.sponsorHeadline;

  return (
    <div
      data-testid={isRewarded ? 'rewarded-ad-overlay' : 'player-ad-overlay'}
      data-ad-mode={mode}
      data-vast-active={activeVideoUrl ? 'true' : 'false'}
      data-vast-frame-ready={hasVideoFrame ? 'true' : 'false'}
      className="absolute inset-0 z-40 flex flex-col justify-between bg-[#0c0d13] text-white select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Underlying Sponsor Stage: always visible while resolving VAST XML or buffering frame 1 (zero black box) */}
      <div
        className={`absolute inset-0 flex flex-col items-center justify-center px-6 text-center bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.08),rgba(12,13,19,0.98)_70%)] transition-opacity duration-300 ${
          activeVideoUrl && hasVideoFrame ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        aria-live="polite"
      >
        <div className="max-w-lg space-y-3 rounded-2xl border border-white/14 bg-[#141620]/85 px-6 py-6 sm:px-8 sm:py-7 backdrop-blur-2xl shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-white/65">
            {isRewarded ? (
              <CheckCircle2 className="h-4 w-4 text-white" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-white/85" />
            )}
            <span>{cfg.sponsorName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{remainingSec}s</span>
          </div>

          <h3 className="text-lg sm:text-2xl font-extrabold tracking-tight text-white">
            {headline}
          </h3>
          <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
            {cfg.sponsorSubline}
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <a
              href={targetHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs sm:text-sm font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] transition-colors"
            >
              <span>{cfg.ctaLabel}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Real VAST MP4 Video Layer: fades in smoothly over sponsor stage as soon as frames decode */}
      {activeVideoUrl && (
        <video
          ref={adVideoRef}
          data-testid="vast-video-element"
          src={activeVideoUrl}
          autoPlay
          playsInline
          preload="auto"
          muted={isMuted}
          onLoadedData={() => setHasVideoFrame(true)}
          onPlaying={() => {
            setHasVideoFrame(true);
            fireStartTrackingOnce();
          }}
          onTimeUpdate={(e) => {
            if (!hasVideoFrame && e.currentTarget.currentTime > 0) {
              setHasVideoFrame(true);
            }
          }}
          onPlay={fireStartTrackingOnce}
          onEnded={() => {
            fireCompleteTrackingOnce();
            if (!completedRef.current) {
              completedRef.current = true;
              onComplete();
            }
          }}
          onError={() => {
            const el = adVideoRef.current;
            if (el && !el.muted) {
              el.muted = true;
              setIsMuted(true);
              el.play().catch(() => setVideoFailed(true));
              return;
            }
            setVideoFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-contain bg-black transition-opacity duration-300 ${
            hasVideoFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
      )}

      {/* Subtle top and bottom scrims for legibility over VAST video */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4 pb-6 bg-gradient-to-b from-black/75 via-black/30 to-transparent">
        <div className="flex items-center gap-2 text-xs font-medium text-white/85">
          <span className="rounded-md border border-white/15 bg-[#141620]/85 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
            {isRewarded ? 'Rewarded Ad' : mode === 'midroll' ? 'Episode Break' : 'Sponsored'}
          </span>
          <span className="text-white/75 tabular-nums">
            {isRewarded ? `Reward in ${remainingSec}s` : `Video starts in ${remainingSec}s`}
          </span>
        </div>

        {activeVideoUrl && (
          <button
            type="button"
            data-testid="vast-audio-toggle"
            onClick={() => {
              const next = !isMuted;
              setIsMuted(next);
              if (adVideoRef.current) adVideoRef.current.muted = next;
            }}
            aria-label={isMuted ? 'Unmute ad' : 'Mute ad'}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#141620]/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer backdrop-blur-md"
          >
            {isMuted ? (
              <>
                <VolumeX className="h-3.5 w-3.5" />
                <span>Unmute</span>
              </>
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Clickable VAST Center Surface (only active when real VAST video frame is playing) */}
      {activeVideoUrl && hasVideoFrame ? (
        <a
          href={targetHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={cfg.ctaLabel || 'Open sponsored offer'}
          className="relative z-10 flex-1 block cursor-pointer"
        />
      ) : (
        <div className="flex-1" />
      )}

      {/* Bottom Ad Progress + Skip Control */}
      <div className="relative z-10 px-4 sm:px-6 pb-4 pt-8 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-3">
        <div className="flex items-center justify-between gap-3">
          {activeVideoUrl ? (
            <a
              href={targetHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#141620]/85 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors backdrop-blur-md"
            >
              <span>{cfg.ctaLabel}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span className="text-[11px] font-medium text-white/55">
              {isRewarded
                ? `Unlocking: ${rewardLabel}`
                : 'Stardusty stays free in 1080p & 4K with minimal breaks'}
            </span>
          )}

          {isRewarded ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="cancel-rewarded-ad-button"
                onClick={onSkip}
                className="rounded-full border border-white/15 bg-[#141620]/85 px-4 py-2 text-xs font-semibold text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer backdrop-blur-md"
              >
                Cancel
              </button>
              <span
                data-testid="rewarded-countdown-badge"
                className="rounded-full border border-white/15 bg-[#141620]/90 px-4 py-2 text-xs font-semibold text-white tabular-nums backdrop-blur-md"
              >
                {remainingSec > 0 ? `Unlock in ${remainingSec}s` : 'Unlocked'}
              </span>
            </div>
          ) : (
            <button
              type="button"
              data-testid="skip-ad-button"
              disabled={!canSkip}
              onClick={() => {
                if (!canSkip) return;
                completedRef.current = true;
                onSkip();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-all backdrop-blur-md tabular-nums ${
                canSkip
                  ? 'bg-white text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer shadow-lg'
                  : 'border border-white/15 bg-[#141620]/90 text-white/80 cursor-default'
              }`}
            >
              <span>{canSkip ? 'Skip Ad' : `Skip Ad in ${remainingToSkip}s`}</span>
              {canSkip && <FastForward className="h-3.5 w-3.5 fill-current" />}
            </button>
          )}
        </div>

        {/* Minimalist crisp white progress bar */}
        <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full bg-white transition-[width] duration-700 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
};
