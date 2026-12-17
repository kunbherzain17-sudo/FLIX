import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  fireImpressionBeacons,
  isValidExternalAdUrl,
  parseVastXml,
  VastMediaResult
} from '../utils/monetizationEngine';

interface NativeAdWidgetFrameProps {
  vastTagUrl?: string;
  fallbackClipUrl?: string;
  widgetScriptUrl?: string;
  widgetContainerId?: string;
  isViewable: boolean;
  refreshKey?: number;
  className?: string;
  showAudioToggle?: boolean;
  onImpressionFired?: (kind: 'outstream' | 'widget') => void;
  children?: React.ReactNode;
}

export const NativeAdWidgetFrame: React.FC<NativeAdWidgetFrameProps> = ({
  vastTagUrl = '',
  fallbackClipUrl = '',
  widgetScriptUrl = '',
  widgetContainerId = '',
  isViewable,
  refreshKey = 0,
  className = '',
  showAudioToggle = false,
  onImpressionFired,
  children
}) => {
  const widgetHostRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onImpressionRef = useRef(onImpressionFired);
  onImpressionRef.current = onImpressionFired;

  const [resolvedVast, setResolvedVast] = useState<VastMediaResult | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [widgetHasContent, setWidgetHasContent] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const firedKeyRef = useRef<string>('');

  const hasWidget = isValidExternalAdUrl(widgetScriptUrl);
  const hasVast = isValidExternalAdUrl(vastTagUrl);
  const hasFallbackMp4 = isValidExternalAdUrl(fallbackClipUrl);

  // Resolve Outstream VAST XML tag when visible on screen (or refreshed)
  useEffect(() => {
    if (!isViewable || !hasVast) {
      setResolvedVast(null);
      return;
    }

    let cancelled = false;
    setVideoFailed(false);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3200);

    fetch(vastTagUrl, { signal: controller.signal })
      .then((res) => (res.ok ? res.text() : ''))
      .then((xml) => {
        if (cancelled || !xml) return;
        const parsed = parseVastXml(xml);
        if (parsed) {
          setResolvedVast(parsed);
        }
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timeout));

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [hasVast, isViewable, refreshKey, vastTagUrl]);

  const activeVideoUrl =
    !videoFailed && isViewable
      ? resolvedVast?.mediaUrl || (hasFallbackMp4 ? fallbackClipUrl : '')
      : '';

  // Fire Outstream VCPM impression beacons once per viewable cycle
  useEffect(() => {
    if (!isViewable || !activeVideoUrl) return;
    const dedupeKey = `outstream-${refreshKey}-${activeVideoUrl}`;
    if (firedKeyRef.current === dedupeKey) return;
    firedKeyRef.current = dedupeKey;

    if (resolvedVast?.impressionUrls?.length) {
      fireImpressionBeacons(resolvedVast.impressionUrls);
    }
    onImpressionRef.current?.('outstream');
  }, [activeVideoUrl, isViewable, refreshKey, resolvedVast]);

  // Keep muted Outstream clip playing smoothly whenever visible
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeVideoUrl) return;
    if (isViewable) {
      el.muted = isMuted;
      el.play().catch(() => {
        el.muted = true;
        setIsMuted(true);
        el.play().catch(() => {});
      });
    } else {
      el.pause();
    }
  }, [activeVideoUrl, isMuted, isViewable]);

  // Mount Ad-Network Native Banner Widget cleanly inside isolated container on each refreshKey
  useEffect(() => {
    const host = widgetHostRef.current;
    if (!host || !isViewable || !hasWidget || activeVideoUrl) return;

    host.innerHTML = '';
    setWidgetFailed(false);
    setWidgetHasContent(false);

    const slot = document.createElement('div');
    if (widgetContainerId.trim()) {
      slot.id = widgetContainerId.trim();
    }
    slot.className = 'w-full h-full flex items-center justify-center overflow-hidden';

    // Observe when the ad network injects rendered banner elements
    const observer = new MutationObserver(() => {
      if (slot.children.length > 0 || (slot.innerText && slot.innerText.trim().length > 0)) {
        setWidgetHasContent(true);
      }
    });
    observer.observe(slot, { childList: true, subtree: true });

    const script = document.createElement('script');
    script.async = true;
    script.src = widgetScriptUrl.trim();
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('fetchpriority', 'high');
    script.onerror = () => {
      setWidgetFailed(true);
    };
    if (widgetContainerId.trim()) {
      script.dataset.zone = widgetContainerId.trim();
    }

    host.appendChild(slot);
    host.appendChild(script);

    const dedupeKey = `widget-${refreshKey}-${widgetScriptUrl}`;
    if (firedKeyRef.current !== dedupeKey) {
      firedKeyRef.current = dedupeKey;
      onImpressionRef.current?.('widget');
    }

    return () => {
      observer.disconnect();
      host.innerHTML = '';
    };
  }, [activeVideoUrl, hasWidget, isViewable, refreshKey, widgetContainerId, widgetScriptUrl]);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* 1. Underlying high-CTR fallback card content (ALWAYS rendered so card is NEVER empty or black) */}
      <div
        className={`h-full w-full transition-opacity duration-300 ${
          activeVideoUrl || (widgetHasContent && !widgetFailed)
            ? 'opacity-0 pointer-events-none'
            : 'opacity-100'
        }`}
      >
        {children}
      </div>

      {/* 2. Active Outstream Video (if VAST or fallback MP4 is running) */}
      {activeVideoUrl && (
        <>
          <video
            ref={videoRef}
            data-testid="outstream-video-player"
            src={activeVideoUrl}
            autoPlay
            muted={isMuted}
            playsInline
            loop
            preload="metadata"
            onError={() => setVideoFailed(true)}
            className="absolute inset-0 z-10 h-full w-full object-cover bg-[#0b0b0f]"
          />
          {showAudioToggle && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const next = !isMuted;
                setIsMuted(next);
                if (videoRef.current) videoRef.current.muted = next;
              }}
              aria-label={isMuted ? 'Unmute preview ad' : 'Mute preview ad'}
              className="absolute bottom-2 right-2 z-30 grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-[#0e0f15]/85 text-white/85 hover:bg-white hover:text-[#0b0b0d] transition-colors cursor-pointer backdrop-blur-md"
            >
              {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          )}
        </>
      )}

      {/* 3. Ad-Network Native Banner Slot (Adsterra/Monetag mounts on top when loaded) */}
      {hasWidget && !widgetFailed && !activeVideoUrl && (
        <div
          ref={widgetHostRef}
          data-testid="native-widget-slot"
          className="absolute inset-0 z-10 h-full w-full flex items-center justify-center overflow-hidden pointer-events-auto"
        />
      )}
    </div>
  );
};
