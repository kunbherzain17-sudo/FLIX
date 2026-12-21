import React, { useEffect, useRef, useState } from 'react';
import { MONETIZATION_CONFIG, NativeSponsorOffer } from '../config/monetization';
import { NativeAdWidgetFrame } from './NativeAdWidgetFrame';
import { isValidExternalAdUrl } from '../utils/monetizationEngine';
import { useAdsDisabled } from '../hooks/useAdsDisabled';

interface SponsoredCardProps {
  offer: NativeSponsorOffer;
  layout?: 'row' | 'grid';
  onNavigateTab?: (tab: 'downloads' | '4k' | 'movies' | 'tv') => void;
}

const SponsoredCardComponent: React.FC<SponsoredCardProps> = ({
  offer,
  layout = 'row'
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const [isViewable, setIsViewable] = useState(false);
  const [vcpmCount, setVcpmCount] = useState(0);

  // Viewability detection for in-feed banner ads
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsViewable(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
        setIsViewable((prev) => (prev !== visible ? visible : prev));
      },
      { threshold: [0, 0.35] }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const adsDisabled = useAdsDisabled();
  const hasExternalOutstream =
    isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.outstream.vastTagUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.outstream.fallbackClipUrl);
  const hasExternalWidget = isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.widget.scriptUrl);

  if (adsDisabled || (!hasExternalOutstream && !hasExternalWidget)) return null;

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : 'flex-none w-[clamp(136px,38.5vw,176px)] md:w-[clamp(268px,24vw,346px)] min-w-0';

  return (
    <article
      ref={cardRef}
      data-testid={`sponsored-card-${offer.id}`}
      data-viewable={isViewable ? 'true' : 'false'}
      data-vcpm-impressions={vcpmCount}
      aria-label="Banner advertisement"
      className={`relative ${containerWidthClass} select-none py-1 flex flex-col`}
    >
      {/* Full-frame poster-sized real banner ad matching catalog card dimensions */}
      <div className="relative w-full overflow-hidden rounded-[12px] border border-white/10 bg-[#0b0c10] aspect-[2/3] md:aspect-video">
        <span className="pointer-events-none absolute left-2 top-2 z-20 rounded bg-black/75 border border-white/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/75">
          Ad
        </span>

        <NativeAdWidgetFrame
          vastTagUrl={MONETIZATION_CONFIG.nativeFeed.outstream.vastTagUrl}
          fallbackClipUrl={MONETIZATION_CONFIG.nativeFeed.outstream.fallbackClipUrl}
          widgetScriptUrl={MONETIZATION_CONFIG.nativeFeed.widget.scriptUrl}
          widgetContainerId={MONETIZATION_CONFIG.nativeFeed.widget.containerId}
          isViewable={isViewable}
          showAudioToggle={hasExternalOutstream}
          onImpressionFired={() => setVcpmCount((prev) => Math.max(1, prev))}
          className="h-full w-full"
        />
      </div>
    </article>
  );
};

export const SponsoredCard = React.memo(SponsoredCardComponent);
