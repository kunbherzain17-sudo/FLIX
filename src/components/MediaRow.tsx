import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';

interface MediaRowProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  isTop10?: boolean;
  eager?: boolean;
  onSeeAll?: () => void;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
}

const MediaRowComponent: React.FC<MediaRowProps> = ({
  title,
  subtitle,
  items,
  isTop10 = false,
  eager = false,
  onSeeAll,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [isNearViewport, setIsNearViewport] = useState(eager);
  const [visibleCount, setVisibleCount] = useState(12);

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
    if (eager) {
      setIsNearViewport(true);
      return;
    }
    const section = sectionRef.current;
    if (!section) return;
    if (!('IntersectionObserver' in window)) {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setIsNearViewport(true);
        observer.disconnect();
      },
      { rootMargin: '900px 0px' }
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, [eager]);

  useEffect(() => {
    if (!isNearViewport) return;
    checkScroll();
    window.addEventListener('resize', checkScroll, { passive: true });
    return () => window.removeEventListener('resize', checkScroll);
  }, [isNearViewport, items.length, visibleCount, checkScroll]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (rowRef.current) {
      if (!isTop10 && direction === 'right' && visibleCount < items.length) {
        setVisibleCount((count) => Math.min(items.length, count + 12));
      }
      const { clientWidth } = rowRef.current;
      const scrollDistance = direction === 'left' ? -clientWidth * 0.82 : clientWidth * 0.82;
      rowRef.current.scrollBy({ left: scrollDistance, behavior: 'smooth' });
      setTimeout(checkScroll, 320);
    }
  };

  if (!items || items.length === 0) return null;
  const displayedItems = isNearViewport
    ? items.slice(0, isTop10 ? items.length : visibleCount)
    : [];

  return (
    <section ref={sectionRef} className="flix-media-row relative group/row">
      <div className="flix-page-gutter mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="flix-row-title truncate text-[#f0f2f7] transition-colors group-hover/row:text-white">
            {title}
          </h2>
          {subtitle && <p className="mt-1 truncate text-xs text-[#8f95a4]">{subtitle}</p>}
        </div>
        {onSeeAll && (
          <button type="button" className="flix-see-all" onClick={onSeeAll}>
            See all <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Row Carousel Container */}
      <div className="relative w-full">
        {/* Left Scroll Paddle */}
        {canScrollLeft && (
          <button
            onClick={() => handleScroll('left')}
            className="hidden sm:flex absolute left-0 top-1 bottom-1 z-30 w-10 sm:w-12 bg-[#141414]/65 hover:bg-[#141414]/90 items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-all duration-200 focus:outline-none cursor-pointer rounded-r-[4px]"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-7 h-7 hover:scale-125 transition-transform" />
          </button>
        )}

        {/* Horizontal Items Track */}
        <div
          ref={rowRef}
          onScroll={() => {
            if (rafRef.current !== null) return;
            rafRef.current = window.requestAnimationFrame(() => {
              rafRef.current = null;
              checkScroll();
              const row = rowRef.current;
              if (
                row &&
                row.scrollLeft + row.clientWidth >= row.scrollWidth - 450 &&
                visibleCount < items.length
              ) {
                setVisibleCount((count) => Math.min(items.length, count + 12));
              }
            });
          }}
          className="flix-row-track flex items-start gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1"
        >
          {isNearViewport
            ? displayedItems.map((item, index) => (
                <MediaCard
                  key={`${item.media_type}:${item.id}`}
                  media={item}
                  layout="row"
                  eager={eager && index < 4}
                  rank={isTop10 ? index + 1 : undefined}
                  onPlay={onPlay}
                  onMoreInfo={onMoreInfo}
                  isWatchlisted={isInWatchlist(item.id)}
                  onToggleWatchlist={onToggleWatchlist}
                  isLiked={isLiked(item.id)}
                  onToggleLike={onToggleLike}
                />
              ))
            : Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`flex-none py-1 ${isTop10 ? 'w-[100px]' : 'w-[200px]'}`}
                >
                  <div
                    className={`w-full rounded-[4px] bg-[#0b0e15] ${
                      isTop10 ? 'aspect-[2/3]' : 'aspect-video'
                    }`}
                  />
                </div>
              ))}
        </div>

        {/* Right Scroll Paddle */}
        {canScrollRight && (
          <button
            onClick={() => handleScroll('right')}
            className="hidden sm:flex absolute right-0 top-1 bottom-1 z-30 w-10 sm:w-12 bg-[#141414]/65 hover:bg-[#141414]/90 items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-all duration-200 focus:outline-none cursor-pointer rounded-l-[4px]"
            aria-label="Scroll right"
          >
            <ChevronRight className="w-7 h-7 hover:scale-125 transition-transform" />
          </button>
        )}
      </div>
    </section>
  );
};

export const MediaRow = React.memo(MediaRowComponent, (prev, next) => {
  if (
    prev.title !== next.title ||
    prev.subtitle !== next.subtitle ||
    prev.isTop10 !== next.isTop10 ||
    prev.eager !== next.eager ||
    prev.onSeeAll !== next.onSeeAll ||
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
