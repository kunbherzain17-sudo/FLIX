import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  buildIsolatedWidgetSrcDoc,
  fetchVastXmlText,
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

const MAX_ACTIVE_WIDGET_IFRAMES = 2;
const activeWidgetFrameIds = new Set<string>();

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
  const reactId = useId();
  const frameId = useMemo(
    () => `adframe-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${refreshKey}`,
    [reactId, refreshKey]
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onImpressionRef = useRef(onImpressionFired);
  onImpressionRef.current = onImpressionFired;

  const [resolvedVast, setResolvedVast] = useState<VastMediaResult | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [hasOutstreamFrame, setHasOutstreamFrame] = useState(false);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [widgetHasContent, setWidgetHasContent] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [hasWidgetSlot, setHasWidgetSlot] = useState(false);
  const firedKeyRef = useRef<string>('');

  const hasWidget = isValidExternalAdUrl(widgetScriptUrl);
  const hasVast = isValidExternalAdUrl(vastTagUrl);
  const hasFallbackMp4 = isValidExternalAdUrl(fallbackClipUrl);

  // Cap live third-party ad widget iframes so scrolling rows never spawns a flood of live iframes
  useEffect(() => {
    if (!isViewable || !hasWidget) {
      if (activeWidgetFrameIds.delete(frameId)) {
        setHasWidgetSlot(false);
      }
      return;
    }
    if (activeWidgetFrameIds.has(frameId)) {
      setHasWidgetSlot(true);
      return;
    }
    if (activeWidgetFrameIds.size < MAX_ACTIVE_WIDGET_IFRAMES) {
      activeWidgetFrameIds.add(frameId);
      setHasWidgetSlot(true);
    } else {
      setHasWidgetSlot(false);
    }
    return () => {
      activeWidgetFrameIds.delete(frameId);
    };
  }, [frameId, hasWidget, isViewable]);

  // Resolve Outstream VAST XML tag via safe proxy/direct router when visible on screen
  useEffect(() => {
    if (!isViewable || !hasVast) {
      setResolvedVast(null);
      return;
    }

    let cancelled = false;
    setVideoFailed(false);
    setHasOutstreamFrame(false);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);

    fetchVastXmlText(vastTagUrl, controller.signal)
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
    if (!el || !activeVideoUrl) {
      setHasOutstreamFrame(false);
      return;
    }
    if (isViewable) {
      el.muted = true;
      el.play().catch(() => setVideoFailed(true));
    } else {
      el.pause();
    }
  }, [activeVideoUrl, isViewable]);

  const widgetSrcDoc = useMemo(() => {
    if (!isViewable || !hasWidget || !hasWidgetSlot || activeVideoUrl) return '';
    return buildIsolatedWidgetSrcDoc({
      scriptUrl: widgetScriptUrl,
      containerId: widgetContainerId,
      frameId
    });
  }, [activeVideoUrl, frameId, hasWidget, hasWidgetSlot, isViewable, widgetContainerId, widgetScriptUrl]);

  // Track isolated widget fill via postMessage without colliding across multiple homepage cards
  useEffect(() => {
    setWidgetFailed(false);
    setWidgetHasContent(false);
    if (!widgetSrcDoc) return;

    const handleMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; frameId?: string } | null;
      if (
        payload &&
        payload.type === 'stardusty-widget-ready' &&
        payload.frameId === frameId
      ) {
        setWidgetHasContent(true);
        const dedupeKey = `widget-${refreshKey}-${widgetScriptUrl}`;
        if (firedKeyRef.current !== dedupeKey) {
          firedKeyRef.current = dedupeKey;
          onImpressionRef.current?.('widget');
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [frameId, refreshKey, widgetScriptUrl, widgetSrcDoc]);

  const showActiveOutstream = Boolean(activeVideoUrl && hasOutstreamFrame);
  const showActiveWidget = Boolean(widgetSrcDoc && widgetHasContent && !widgetFailed);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* 1. Underlying fallback visual (ALWAYS crisp while loading/unfilled so slot is NEVER empty or black) */}
      <div
        className={`h-full w-full transition-opacity duration-300 ${
          showActiveOutstream || showActiveWidget
            ? 'opacity-0 pointer-events-none'
            : 'opacity-100'
        }`}
      >
        {children}
      </div>

      {/* 2. Active Outstream Video (if VAST or fallback MP4 has decoded frames) */}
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
            onLoadedData={() => setHasOutstreamFrame(true)}
            onPlaying={() => setHasOutstreamFrame(true)}
            onError={() => setVideoFailed(true)}
            className={`absolute inset-0 z-10 h-full w-full object-cover bg-[#0b0b0f] transition-opacity duration-300 ${
              hasOutstreamFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />
          {showAudioToggle && hasOutstreamFrame && (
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

      {/* 3. Isolated Ad-Network Native Banner Slot (unique document per card eliminates ID collisions) */}
      {widgetSrcDoc && !widgetFailed && !activeVideoUrl && (
        <div
          data-testid="native-widget-slot"
          className={`absolute inset-0 z-10 h-full w-full overflow-hidden transition-opacity duration-300 ${
            widgetHasContent ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <iframe
            key={frameId}
            title="Sponsored banner content"
            srcDoc={widgetSrcDoc}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin"
            loading="lazy"
            onError={() => setWidgetFailed(true)}
            className="h-full w-full border-0 bg-transparent"
          />
        </div>
      )}
    </div>
  );
};

