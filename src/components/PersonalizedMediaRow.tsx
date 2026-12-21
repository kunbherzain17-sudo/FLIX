import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';
import { SponsoredCard } from './SponsoredCard';
import { NavTab } from './Navbar';
import { ShareMediaOptions } from '../utils/mediaSharing';
import { MONETIZATION_CONFIG } from '../config/monetization';
import { buildFeedWithSponsoredSlots } from '../utils/monetizationEngine';

interface PersonalizedMediaRowProps {
  seed: MediaItem;
  title: string;
  items: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
  onShare?: (item: MediaItem, options?: ShareMediaOptions) => void;
  onSelectTab?: (tab: NavTab) => void;
}

const PersonalizedMediaRowComponent: React.FC<PersonalizedMediaRowProps> = ({
  seed,
  title,
  items,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  onShare,
  onSelectTab
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [visibleCount, setVisibleCount] = useState(12);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(false);

  useEffect(() => {
    if (hasEnteredViewport) return;
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setHasEnteredViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasEnteredViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasEnteredViewport]);

  const feedEntries = useMemo(() => {
    const combined = [seed, ...items];
    const sliced = combined.slice(0, visibleCount);
    return buildFeedWithSponsoredSlots(
      sliced,
      MONETIZATION_CONFIG.nativeFeed.offers,
      MONETIZATION_CONFIG.nativeFeed.injectEveryItems,
      MONETIZATION_CONFIG.nativeFeed.enabled
    );
  }, [seed, items, visibleCount]);

  const checkScroll = useCallback(() => {
    if (!trackRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = trackRef.current;
    const nextLeft = scrollLeft > 10;
    const nextRight = scrollLeft < scrollWidth - clientWidth - 10;
    setCanScrollLeft((prev) => (prev !== nextLeft ? nextLeft : prev));
    setCanScrollRight((prev) => (prev !== nextRight ? nextRight : prev));
  }, []);

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', checkScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [items.length, visibleCount, checkScroll]);

  const handleTrackScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      checkScroll();
      const row = trackRef.current;
      const total = items.length + 1;
      if (row && row.scrollLeft + row.clientWidth >= row.scrollWidth - 700 && visibleCount < total) {
        setVisibleCount((count) => Math.min(total, count + 8));
      }
    });
  }, [checkScroll, items.length, visibleCount]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (!trackRef.current) return;
    const total = items.length + 1;
    if (direction === 'right' && visibleCount < total) {
      setVisibleCount((count) => Math.min(total, count + 8));
    }
    const { clientWidth } = trackRef.current;
    trackRef.current.scrollBy({
      left: direction === 'left' ? -clientWidth * 0.82 : clientWidth * 0.82,
      behavior: 'smooth'
    });
    window.setTimeout(checkScroll, 320);
  };

  return (
    <section ref={sectionRef} className="flix-personalized-row relative group/row">
      <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
        <h2 className="flix-row-title flex min-w-0 items-center gap-2 text-white">
          <span className="shrink-0">{title}</span>
          <span className="min-w-0 truncate font-semibold text-white/75">{seed.title}</span>
        </h2>
      </div>
      {hasEnteredViewport ? (
      <div className="relative w-full">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => handleScroll('left')}
            className="hidden md:grid place-items-center absolute left-4 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-white/15 bg-[#121216]/85 backdrop-blur-md text-white opacity-90 hover:opacity-100 hover:bg-white/20 transition-all cursor-pointer shadow-lg"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          className="flix-row-track flex items-start overflow-x-auto overscroll-x-contain no-scrollbar py-1"
        >
          {feedEntries.map((entry) => {
            if (entry.kind === 'sponsor') {
              return (
                <SponsoredCard
                  key={`sponsor-${entry.sponsor.id}-${entry.slotIndex}`}
                  offer={entry.sponsor}
                  layout="row"
                  onNavigateTab={onSelectTab}
                />
              );
            }
            const item = entry.item;
            return (
              <MediaCard
                key={`${item.media_type}:${item.id}`}
                media={item}
                layout="row"
                onPlay={onPlay}
                onMoreInfo={onMoreInfo}
                isWatchlisted={isInWatchlist(item.id)}
                onToggleWatchlist={onToggleWatchlist}
                isLiked={isLiked(item.id)}
                onToggleLike={onToggleLike}
                onShare={onShare}
              />
            );
          })}
        </div>
        {canScrollRight && (
          <button
            type="button"
            onClick={() => handleScroll('right')}
            className="hidden md:grid place-items-center absolute right-4 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-white/15 bg-[#121216]/85 backdrop-blur-md text-white opacity-90 hover:opacity-100 hover:bg-white/20 transition-all cursor-pointer shadow-lg"
            aria-label="Scroll right"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
      ) : (
        <div className="flix-page-gutter h-[225px] md:h-[268px]" aria-hidden="true" />
      )}
    </section>
  );
};

export const PersonalizedMediaRow = React.memo(PersonalizedMediaRowComponent);
