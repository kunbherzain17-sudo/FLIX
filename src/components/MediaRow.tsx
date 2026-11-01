import React, { useRef, useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';

interface MediaRowProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  isTop10?: boolean;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
}

export const MediaRow: React.FC<MediaRowProps> = ({
  title,
  subtitle,
  items,
  isTop10 = false,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const [visibleCount, setVisibleCount] = useState(12);

  const checkScroll = () => {
    if (rowRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = rowRef.current;
      setCanScrollLeft(scrollLeft > 10);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
    }
  };

  useEffect(() => {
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
      { rootMargin: '350px 0px' }
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNearViewport) return;
    checkScroll();
    window.addEventListener('resize', checkScroll);
    return () => window.removeEventListener('resize', checkScroll);
  }, [isNearViewport, items.length, visibleCount]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (rowRef.current) {
      const { clientWidth } = rowRef.current;
      const scrollDistance = direction === 'left' ? -clientWidth * 0.75 : clientWidth * 0.75;
      rowRef.current.scrollBy({ left: scrollDistance, behavior: 'smooth' });
      setTimeout(checkScroll, 350);
    }
  };

  if (!items || items.length === 0) return null;
  const displayedItems = isNearViewport
    ? items.slice(0, isTop10 ? items.length : visibleCount)
    : [];

  return (
    <section ref={sectionRef} className="flix-media-row relative py-3 sm:py-5 group/row">
      {/* Row Header */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-2.5 flex items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="text-base sm:text-lg lg:text-xl font-bold text-white tracking-tight truncate group-hover/row:text-[#ff6670] transition-colors">
            {title}
          </h2>
          {subtitle && (
            <span className="hidden md:inline-block text-xs text-neutral-400 font-normal truncate">
              {subtitle}
            </span>
          )}
        </div>
        <button
          onClick={() => handleScroll('right')}
          className="text-xs font-semibold text-[#f04452] hover:text-[#ff6670] transition-colors flex items-center gap-1 focus:outline-none shrink-0 cursor-pointer"
        >
          <span>Explore All</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Row Carousel Container */}
      <div className="relative max-w-[1440px] mx-auto">
        {/* Left Scroll Button */}
        {canScrollLeft && (
          <button
            onClick={() => handleScroll('left')}
            className="absolute left-0 top-0 bottom-8 z-30 w-10 sm:w-14 bg-gradient-to-r from-[#0a0a0a] via-[#0a0a0a]/80 to-transparent flex items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 hover:text-[#f04452] focus:outline-none cursor-pointer"
            aria-label="Scroll left"
          >
            <div className="w-9 h-9 rounded-full bg-[#171717]/90 border border-white/15 flex items-center justify-center hover:bg-[#1b2c3d] transition-colors">
              <ChevronLeft className="w-5 h-5" />
            </div>
          </button>
        )}

        {/* Horizontal Items Track with Generous Card Gap */}
        <div
          ref={rowRef}
          onScroll={() => {
            checkScroll();
            const row = rowRef.current;
            if (
              row &&
              row.scrollLeft + row.clientWidth >= row.scrollWidth - 250 &&
              visibleCount < items.length
            ) {
              setVisibleCount((count) => Math.min(items.length, count + 12));
            }
          }}
          className="flex items-start gap-4 sm:gap-5 lg:gap-6 overflow-x-auto no-scrollbar scroll-smooth px-4 sm:px-6 lg:px-8 py-1"
        >
          {displayedItems.map((item, index) => (
            <MediaCard
              key={`${item.id}-${index}`}
              media={item}
              layout="row"
              rank={isTop10 ? index + 1 : undefined}
              onPlay={onPlay}
              onMoreInfo={onMoreInfo}
              isWatchlisted={isInWatchlist(item.id)}
              onToggleWatchlist={onToggleWatchlist}
              isLiked={isLiked(item.id)}
              onToggleLike={onToggleLike}
            />
          ))}
        </div>

        {/* Right Scroll Button */}
        {canScrollRight && (
          <button
            onClick={() => handleScroll('right')}
            className="absolute right-0 top-0 bottom-8 z-30 w-10 sm:w-14 bg-gradient-to-l from-[#0a0a0a] via-[#0a0a0a]/80 to-transparent flex items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 hover:text-[#f04452] focus:outline-none cursor-pointer"
            aria-label="Scroll right"
          >
            <div className="w-9 h-9 rounded-full bg-[#171717]/90 border border-white/15 flex items-center justify-center hover:bg-[#1b2c3d] transition-colors">
              <ChevronRight className="w-5 h-5" />
            </div>
          </button>
        )}
      </div>
    </section>
  );
};
