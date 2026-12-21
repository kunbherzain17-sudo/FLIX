import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';
import { SponsoredCard } from './SponsoredCard';
import { NavTab } from './Navbar';
import { MONETIZATION_CONFIG } from '../config/monetization';
import { buildFeedWithSponsoredSlots } from '../utils/monetizationEngine';
import { formatPlaybackClock, getWatchProgressKey, WatchProgressRecord } from '../utils/watchProgress';
import { collectRowPosterUrls, precachePosterUrls } from '../utils/posterPrecache';
import { useAdsDisabled } from '../hooks/useAdsDisabled';

interface MediaRowProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  isTop10?: boolean;
  eager?: boolean;
  show4KBadges?: boolean;
  sectionClassName?: string;
  sectionTestId?: string;
  progressMap?: Record<string, WatchProgressRecord>;
  onSeeAll?: () => void;
  onClear?: () => void;
  clearLabel?: string;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
  onShare?: (item: MediaItem) => void;
  onSelectTab?: (tab: NavTab) => void;
}

const MediaRowComponent: React.FC<MediaRowProps> = ({
  title,
  subtitle,
  items,
  isTop10 = false,
  eager = false,
  show4KBadges = false,
  sectionClassName = 'flix-media-row',
  sectionTestId,
  progressMap,
  onSeeAll,
  onClear,
  clearLabel = 'Clear',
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
  const rowRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [visibleCount, setVisibleCount] = useState(12);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(eager || isTop10);

  useEffect(() => {
    if (hasEnteredViewport || eager || isTop10) return;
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
  }, [eager, isTop10, hasEnteredViewport]);

  const checkScroll = useCallback(() => {
    if (rowRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = rowRef.current;
      const nextLeft = scrollLeft > 10;
      const nextRight = scrollLeft < scrollWidth - clientWidth - 10;
      setCanScrollLeft((prev) => (prev !== nextLeft ? nextLeft : prev));
      setCanScrollRight((prev) => (prev !== nextRight ? nextRight : prev));
    }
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

  useEffect(() => {
    if (!eager || !items.length) return;
    precachePosterUrls(collectRowPosterUrls(items, 8));
  }, [eager, items]);

  const handleTrackScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      checkScroll();
      const row = rowRef.current;
      if (
        row &&
        row.scrollLeft + row.clientWidth >= row.scrollWidth - 700 &&
        visibleCount < items.length
      ) {
        setVisibleCount((count) => Math.min(items.length, count + 8));
      }
    });
  }, [checkScroll, items.length, visibleCount]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (rowRef.current) {
      if (!isTop10 && direction === 'right' && visibleCount < items.length) {
        setVisibleCount((count) => Math.min(items.length, count + 8));
      }
      const { clientWidth } = rowRef.current;
      const scrollDistance = direction === 'left' ? -clientWidth * 0.82 : clientWidth * 0.82;
      rowRef.current.scrollBy({ left: scrollDistance, behavior: 'smooth' });
      window.setTimeout(checkScroll, 320);
    }
  };

  const adsDisabled = useAdsDisabled();
  const enableRowSponsors =
    !adsDisabled && MONETIZATION_CONFIG.nativeFeed.enabled && !isTop10 && !progressMap;
  const feedEntries = useMemo(() => {
    const sliced = items.slice(0, isTop10 ? items.length : visibleCount);
    return buildFeedWithSponsoredSlots(
      sliced,
      MONETIZATION_CONFIG.nativeFeed.offers,
      MONETIZATION_CONFIG.nativeFeed.injectEveryItems,
      enableRowSponsors
    );
  }, [items, isTop10, visibleCount, enableRowSponsors]);

  if (!items || items.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      data-testid={sectionTestId}
      className={`${sectionClassName} ${isTop10 ? 'flix-top10-section' : ''} relative group/row`}
    >
      <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
        <div className="min-w-0">
          <h2 className="flix-row-title truncate text-white transition-colors">
            {title}
          </h2>
          {subtitle && !isTop10 && (
            <p className="mt-0.5 truncate text-xs text-white/55">{subtitle}</p>
          )}
        </div>
        {(onClear || onSeeAll) && (
          <div className="flex items-center gap-4 shrink-0">
            {onClear && (
              <button
                type="button"
                data-testid={sectionTestId ? `${sectionTestId}-clear` : undefined}
                className="flix-see-all cursor-pointer text-white/55 hover:text-white"
                onClick={onClear}
              >
                {clearLabel}
              </button>
            )}
            {onSeeAll && (
              <button
                type="button"
                data-testid={sectionTestId ? `${sectionTestId}-view-all` : undefined}
                className="flix-see-all cursor-pointer"
                onClick={onSeeAll}
              >
                View all
              </button>
            )}
          </div>
        )}
      </div>

      {/* Row Carousel Container */}
      {hasEnteredViewport ? (
      <div className="relative w-full">
        {/* Frosted Circular Left Scroll Paddle */}
        {canScrollLeft && (
          <button
            onClick={() => handleScroll('left')}
            className="hidden md:grid place-items-center absolute left-4 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-white/15 bg-[#121216]/85 backdrop-blur-md text-white opacity-0 group-hover/row:opacity-95 focus-visible:opacity-100 hover:bg-white/20 transition-all duration-200 focus:outline-none cursor-pointer shadow-lg"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {/* Horizontal Items Track */}
        <div
          ref={rowRef}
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
            const { item, index } = entry;
            const progress = progressMap?.[getWatchProgressKey(item.media_type, item.id)];
            const showProgress = Boolean(progress && !progress.completed && progress.percent > 0);
            const resumeLabel = showProgress && progress
              ? item.media_type === 'tv' && progress.season && progress.episode
                ? `S${progress.season}:E${progress.episode} · ${formatPlaybackClock(progress.currentTime)}`
                : formatPlaybackClock(progress.currentTime)
              : undefined;
            return (
              <MediaCard
                key={`${item.media_type}:${item.id}`}
                media={item}
                layout="row"
                eager={eager && index < 4}
                show4KBadge={show4KBadges}
                progressPercent={showProgress && progress ? progress.percent : undefined}
                resumeLabel={resumeLabel}
                rank={isTop10 ? index + 1 : undefined}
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

        {/* Frosted Circular Right Scroll Paddle */}
        {canScrollRight && (
          <button
            onClick={() => handleScroll('right')}
            className="hidden md:grid place-items-center absolute right-4 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-white/15 bg-[#121216]/85 backdrop-blur-md text-white opacity-0 group-hover/row:opacity-95 focus-visible:opacity-100 hover:bg-white/20 transition-all duration-200 focus:outline-none cursor-pointer shadow-lg"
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

export const MediaRow = React.memo(MediaRowComponent, (prev, next) => {
  if (
    prev.title !== next.title ||
    prev.subtitle !== next.subtitle ||
    prev.isTop10 !== next.isTop10 ||
    prev.eager !== next.eager ||
    prev.show4KBadges !== next.show4KBadges ||
    prev.progressMap !== next.progressMap ||
    prev.sectionTestId !== next.sectionTestId ||
    prev.onSeeAll !== next.onSeeAll ||
    prev.onClear !== next.onClear ||
    prev.isInWatchlist !== next.isInWatchlist ||
    prev.isLiked !== next.isLiked ||
    prev.items.length !== next.items.length
  ) {
    return false;
  }
  const checkCount = Math.min(prev.items.length, 12);
  for (let i = 0; i < checkCount; i++) {
    const a = prev.items[i];
    const b = next.items[i];
    if (
      a.id !== b.id ||
      a.poster_path !== b.poster_path ||
      a.backdrop_path !== b.backdrop_path ||
      a.catalogNote !== b.catalogNote
    ) {
      return false;
    }
  }
  return true;
});
