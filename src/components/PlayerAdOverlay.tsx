import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, ExternalLink, FastForward, ShieldOff } from 'lucide-react';
import { MONETIZATION_CONFIG, VastTagConfig } from '../config/monetization';
import {
  fetchVastXmlText,
  fireImpressionBeacons,
  parseVastXml,
  VastMediaResult
} from '../utils/monetizationEngine';
import { setAdsDisabledSetting } from '../utils/stardustySettings';

export type PlayerAdMode = 'preroll' | 'midroll' | 'rewarded';

interface PlayerAdOverlayProps {
  mode: PlayerAdMode;
  rewardLabel?: string;
  onComplete: () => void;
  onSkip: () => void;
  onDisableAds?: () => void;
}

export const PlayerAdOverlay: React.FC<PlayerAdOverlayProps> = ({
  mode,
  rewardLabel = '24h 4K Priority Pass',
  onComplete,
  onSkip,
  onDisableAds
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
            sponsorSubline: 'Watch this short sponsor video to activate your instant upgrade.',
            ctaLabel: 'Open Offer'
          }
        : MONETIZATION_CONFIG.vastPreRoll;

  const isRewarded = mode === 'rewarded';
  const [resolvedVast, setResolvedVast] = useState<VastMediaResult | null>(null);
  const [vastSettled, setVastSettled] = useState<boolean>(
    !cfg.vastTagUrl || !/^https?:\/\//i.test(cfg.vastTagUrl)
  );
  const [useFallbackClip, setUseFallbackClip] = useState<boolean>(false);
  const [fallbackFailed, setFallbackFailed] = useState<boolean>(false);
  const [totalSec, setTotalSec] = useState<number>(cfg.durationSec);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  // Default muted so browsers always allow immediate autoplay without losing gesture activation
  const [isMuted, setIsMuted] = useState<boolean>(true);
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
    setUseFallbackClip(false);
    setFallbackFailed(false);
    setHasVideoFrame(false);
    setTotalSec(cfg.durationSec);

    if (cfg.vastTagUrl && /^https?:\/\//i.test(cfg.vastTagUrl)) {
      setVastSettled(false);
      const controller = new AbortController();
      // Fast 1.8s deadline so we never stall on a loading spinner — switch right to direct MP4 video
      const timeout = window.setTimeout(() => {
        controller.abort();
        if (!cancelled) {
          setVastSettled(true);
          setUseFallbackClip(true);
        }
      }, 1800);

      fetchVastXmlText(cfg.vastTagUrl, controller.signal)
        .then((xml) => {
          if (cancelled) return;
          if (!xml) {
            setUseFallbackClip(true);
            return;
          }
          const parsed = parseVastXml(xml);
          if (parsed) {
            setResolvedVast(parsed);
            const boundedDuration = isRewarded
              ? Math.min(15, Math.max(12, parsed.durationSec))
              : Math.min(15, Math.max(10, parsed.durationSec));
            setTotalSec(boundedDuration);
          } else {
            setUseFallbackClip(true);
          }
        })
        .catch(() => {
          if (!cancelled) setUseFallbackClip(true);
        })
        .finally(() => {
          window.clearTimeout(timeout);
          if (!cancelled) setVastSettled(true);
        });
      return () => {
        cancelled = true;
        window.clearTimeout(timeout);
        controller.abort();
      };
    }

    setResolvedVast(null);
    setVastSettled(true);
    setUseFallbackClip(true);
    return () => {
      cancelled = true;
    };
  }, [cfg.vastTagUrl, cfg.durationSec, isRewarded, mode]);

  // Fire VAST impression beacons once when ad displays
  useEffect(() => {
    if (firedImpressionRef.current || useFallbackClip) return;
    const impressions = resolvedVast?.impressionUrls || [];
    if (impressions.length === 0) return;
    firedImpressionRef.current = true;
    fireImpressionBeacons(impressions);
  }, [resolvedVast, useFallbackClip]);

  const fireStartTrackingOnce = () => {
    if (firedStartRef.current || useFallbackClip || !resolvedVast?.startTrackingUrls?.length) return;
    firedStartRef.current = true;
    fireImpressionBeacons(resolvedVast.startTrackingUrls);
  };

  const fireCompleteTrackingOnce = () => {
    if (firedCompleteRef.current || useFallbackClip || !resolvedVast?.completeTrackingUrls?.length) return;
    firedCompleteRef.current = true;
    fireImpressionBeacons(resolvedVast.completeTrackingUrls);
  };

  const fireCompleteRef = useRef<() => void>(() => {});
  fireCompleteRef.current = fireCompleteTrackingOnce;

  const vastUrl = !useFallbackClip ? resolvedVast?.mediaUrl || '' : '';
  const fallbackUrl = !fallbackFailed ? cfg.fallbackClipUrl || '' : '';
  const activeVideoUrl = vastUrl || (vastSettled ? fallbackUrl : '');

  // Ensure direct ad video starts cleanly across all browsers + fails over to local MP4 in <=3.5s if stalled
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
      el.play().catch(() => {
        if (!useFallbackClip && fallbackUrl) {
          setUseFallbackClip(true);
        } else {
          setFallbackFailed(true);
        }
      });
    });

    const stallGuard = window.setTimeout(() => {
      if (el.readyState < 2 && el.currentTime === 0) {
        if (!useFallbackClip && fallbackUrl) {
          setUseFallbackClip(true);
        } else {
          setFallbackFailed(true);
        }
      }
    }, 3500);

    return () => window.clearTimeout(stallGuard);
  }, [activeVideoUrl, useFallbackClip, fallbackUrl]);

  // Never trap the user on a black screen when both VAST and fallback ad video fail to load
  useEffect(() => {
    if (!fallbackFailed || completedRef.current) return;
    const dismissTimer = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current();
      }
    }, 100);
    return () => window.clearTimeout(dismissTimer);
  }, [fallbackFailed]);

  const skipThreshold = isRewarded
    ? totalSec
    : Math.min(totalSec, cfg.skipAfterSec);
  const remainingSec = Math.max(0, totalSec - elapsedSec);
  const remainingToSkip = Math.max(0, skipThreshold - elapsedSec);
  const canSkip = fallbackFailed || (!isRewarded && remainingToSkip <= 0);
  const progressPercent = totalSec > 0 ? Math.min(100, Math.round((elapsedSec / totalSec) * 100)) : 0;

  // Smooth wall-clock countdown synced cleanly so ad timer never freezes
  const startedAtMsRef = useRef<number>(Date.now());
  useEffect(() => {
    startedAtMsRef.current = Date.now();
    setElapsedSec(0);
    completedRef.current = false;
  }, [mode, cfg.vastTagUrl]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const wallElapsed = Math.floor((Date.now() - startedAtMsRef.current) / 1000);
      const vidTime =
        adVideoRef.current && Number.isFinite(adVideoRef.current.currentTime)
          ? Math.floor(adVideoRef.current.currentTime)
          : 0;
      const effectiveElapsed = Math.min(totalSec, Math.max(wallElapsed, vidTime));
      setElapsedSec(effectiveElapsed);
      if (effectiveElapsed >= totalSec && !completedRef.current) {
        completedRef.current = true;
        fireCompleteRef.current();
        window.setTimeout(() => onCompleteRef.current(), 80);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [totalSec]);

  const targetHref = resolvedVast?.clickThroughUrl || cfg.clickThroughUrl;

  return (
    <div
      data-testid={isRewarded ? 'rewarded-ad-overlay' : 'player-ad-overlay'}
      data-ad-mode={mode}
      data-vast-active={activeVideoUrl ? 'true' : 'false'}
      data-vast-frame-ready={hasVideoFrame ? 'true' : 'false'}
      className="absolute inset-0 z-[60] flex flex-col justify-between bg-black text-white select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Loading spinner while real ad video prepares */}
      {!hasVideoFrame && !fallbackFailed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black">
          <span className="h-8 w-8 rounded-full border-2 border-white/20 border-t-white animate-spin" />
        </div>
      )}

      {/* Direct Video Layer (VAST MP4 -> instant failover to direct /ads/sponsor-spot.mp4) */}
      {activeVideoUrl && (
        <video
          key={activeVideoUrl}
          ref={adVideoRef}
          data-testid="vast-video-element"
          src={activeVideoUrl}
          autoPlay
          playsInline
          preload="auto"
          muted={isMuted}
          loop={useFallbackClip && totalSec > 15}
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
              el.play().catch(() => {
                if (!useFallbackClip && fallbackUrl) {
                  setUseFallbackClip(true);
                } else {
                  setFallbackFailed(true);
                }
              });
              return;
            }
            if (!useFallbackClip && fallbackUrl) {
              setUseFallbackClip(true);
            } else {
              setFallbackFailed(true);
            }
          }}
          className={`absolute inset-0 h-full w-full object-contain bg-black transition-opacity duration-200 ${
            hasVideoFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
      )}

      {/* Subtle top scrim for legibility over ad video */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4 pb-6 bg-gradient-to-b from-black/75 via-black/30 to-transparent">
        <div className="flex items-center gap-2 text-xs font-medium text-white/85">
          <span className="rounded-md border border-white/15 bg-[#111111]/92 px-2 py-0.5 text-[11px] font-semibold text-white">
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
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#111111]/92 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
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

      {/* Inert video spacer — never hijack clicks across the video surface */}
      <div className="flex-1" />

      {/* Bottom Ad Progress + Skip Control */}
      <div className="relative z-10 px-4 sm:px-6 pb-4 pt-8 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <a
              href={targetHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#111111]/92 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
            >
              <span>{cfg.ctaLabel}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {!isRewarded && (
              <button
                type="button"
                data-testid="overlay-disable-ads-button"
                onClick={() => {
                  completedRef.current = true;
                  setAdsDisabledSetting(true);
                  if (onDisableAds) {
                    onDisableAds();
                  } else {
                    onSkip();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
              >
                <ShieldOff className="h-3.5 w-3.5" />
                <span>Disable Ads</span>
              </button>
            )}
          </div>

          {isRewarded ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="cancel-rewarded-ad-button"
                onClick={onSkip}
                className="rounded-full border border-white/15 bg-[#111111]/92 px-4 py-2 text-xs font-semibold text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <span
                data-testid="rewarded-countdown-badge"
                className="rounded-full border border-white/15 bg-[#111111]/90 px-4 py-2 text-xs font-semibold text-white tabular-nums"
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
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-all tabular-nums ${
                canSkip
                  ? 'bg-white text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer shadow-lg'
                  : 'border border-white/15 bg-[#111111]/90 text-white/80 cursor-default'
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
