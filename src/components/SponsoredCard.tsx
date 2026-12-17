import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ShieldCheck, Smartphone, Send, Sparkles } from 'lucide-react';
import { MONETIZATION_CONFIG, NativeSponsorOffer } from '../config/monetization';
import { NavTab } from './Navbar';
import { NativeAdWidgetFrame } from './NativeAdWidgetFrame';
import { isValidExternalAdUrl } from '../utils/monetizationEngine';

interface SponsoredCardProps {
  offer: NativeSponsorOffer;
  layout?: 'row' | 'grid';
  onNavigateTab?: (tab: NavTab) => void;
}

const SPONSOR_ICONS: Record<NativeSponsorOffer['visualKind'], React.ReactNode> = {
  vpn: <ShieldCheck className="h-7 w-7 text-white/85" aria-hidden="true" />,
  app: <Smartphone className="h-7 w-7 text-white/85" aria-hidden="true" />,
  telegram: <Send className="h-6 w-6 text-white/85" aria-hidden="true" />,
  uhd: <Sparkles className="h-7 w-7 text-white/85" aria-hidden="true" />
};

export const SponsoredCard: React.FC<SponsoredCardProps> = ({
  offer,
  layout = 'row',
  onNavigateTab
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const [isViewable, setIsViewable] = useState(false);
  const [vcpmCount, setVcpmCount] = useState(0);

  // Zero-Click VCPM Viewability Detection: activates Outstream/Widget when >= 50% visible on screen
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsViewable(true);
      setVcpmCount(1);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const visible = entry.isIntersecting && entry.intersectionRatio >= 0.45;
        setIsViewable(visible);
      },
      { threshold: [0, 0.45, 0.75] }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!isViewable) return;
    const timer = window.setTimeout(() => {
      setVcpmCount((prev) => Math.max(1, prev));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isViewable]);

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : 'flex-none w-[250px] sm:w-[clamp(268px,24vw,346px)] min-w-0';

  const handleInternalAction = (e: React.MouseEvent) => {
    if (offer.internalTab && onNavigateTab) {
      e.preventDefault();
      onNavigateTab(offer.internalTab);
    }
  };

  const hasExternalOutstream =
    isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.outstream.vastTagUrl) ||
    isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.outstream.fallbackClipUrl);
  const hasExternalWidget = isValidExternalAdUrl(MONETIZATION_CONFIG.nativeFeed.widget.scriptUrl);
  const useExternalSlot = !offer.internalTab && (hasExternalOutstream || hasExternalWidget);

  const triggerCardAction = () => {
    if (offer.internalTab && onNavigateTab) {
      onNavigateTab(offer.internalTab);
    }
  };

  const innerContent = (
    <div className="media-card-frame relative w-full overflow-hidden rounded-[12px] border border-white/10 bg-[#121216] aspect-video transition-all duration-300 group-hover:border-white/28">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.09),rgba(15,15,18,0.98)_72%)]" />

      <span className="pointer-events-none absolute left-2.5 top-2.5 z-20 rounded-md border border-white/15 bg-[#101014]/92 px-2 py-0.5 text-[10px] font-bold text-white/85">
        {offer.sponsorName}
      </span>

      {offer.internalTab && onNavigateTab ? (
        <button
          type="button"
          onClick={triggerCardAction}
          aria-label={`${offer.sponsorName}: ${offer.ctaLabel}`}
          className="absolute right-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold text-white transition-colors hover:bg-white hover:text-[#0b0b0d] cursor-pointer"
        >
          <span>{offer.ctaLabel}</span>
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : (
        <a
          href={offer.targetUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${offer.sponsorName}: ${offer.ctaLabel}`}
          className="absolute right-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold text-white transition-colors hover:bg-white hover:text-[#0b0b0d]"
        >
          <span>{offer.ctaLabel}</span>
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </a>
      )}

      <NativeAdWidgetFrame
        vastTagUrl={useExternalSlot ? MONETIZATION_CONFIG.nativeFeed.outstream.vastTagUrl : ''}
        fallbackClipUrl={useExternalSlot ? MONETIZATION_CONFIG.nativeFeed.outstream.fallbackClipUrl : ''}
        widgetScriptUrl={useExternalSlot ? MONETIZATION_CONFIG.nativeFeed.widget.scriptUrl : ''}
        widgetContainerId={useExternalSlot ? MONETIZATION_CONFIG.nativeFeed.widget.containerId : ''}
        isViewable={isViewable}
        showAudioToggle={hasExternalOutstream}
        onImpressionFired={() => setVcpmCount((prev) => Math.max(1, prev))}
        className="h-full w-full"
      >
        {offer.internalTab && onNavigateTab ? (
          <button
            type="button"
            onClick={triggerCardAction}
            aria-label={`${offer.sponsorName}: ${offer.title}`}
            className="relative z-10 flex h-full w-full flex-col items-center justify-center px-5 pt-4 text-center cursor-pointer"
          >
            <div className="mb-2.5 grid h-12 w-12 place-items-center rounded-2xl border border-white/14 bg-white/[0.06] shadow-inner transition-transform duration-300 group-hover:scale-105">
              {SPONSOR_ICONS[offer.visualKind]}
            </div>
            <p className="text-xs font-semibold text-white/75 line-clamp-1">
              {offer.title}
            </p>
          </button>
        ) : (
          <a
            href={offer.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${offer.sponsorName}: ${offer.title}`}
            className="relative z-10 flex h-full w-full flex-col items-center justify-center px-5 pt-4 text-center"
          >
            <div className="mb-2.5 grid h-12 w-12 place-items-center rounded-2xl border border-white/14 bg-white/[0.06] shadow-inner transition-transform duration-300 group-hover:scale-105">
              {SPONSOR_ICONS[offer.visualKind]}
            </div>
            <p className="text-xs font-semibold text-white/75 line-clamp-1">
              {offer.title}
            </p>
          </a>
        )}
      </NativeAdWidgetFrame>
    </div>
  );

  return (
    <article
      ref={cardRef}
      data-testid={`sponsored-card-${offer.id}`}
      data-viewable={isViewable ? 'true' : 'false'}
      data-vcpm-impressions={vcpmCount}
      className={`relative ${containerWidthClass} group select-none py-1 flix-butter-card`}
    >
      {innerContent}

      {/* Exact 2-line MediaCard caption typography */}
      <div className="px-0.5 pt-2.5">
        {offer.internalTab && onNavigateTab ? (
          <button
            type="button"
            onClick={handleInternalAction}
            className="block w-full truncate text-left text-[15px] sm:text-[17px] font-semibold leading-[22px] text-white cursor-pointer"
            title={offer.title}
          >
            {offer.title}
          </button>
        ) : (
          <a
            href={offer.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="block w-full truncate text-left text-[15px] sm:text-[17px] font-semibold leading-[22px] text-white"
            title={offer.title}
          >
            {offer.title}
          </a>
        )}
        <p className="mt-1 truncate text-[13px] sm:text-[15px] leading-[20px] text-white/56">
          {offer.subtitle}
        </p>
      </div>
    </article>
  );
};
