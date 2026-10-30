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
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = () => {
    if (rowRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = rowRef.current;
      setCanScrollLeft(scrollLeft > 10);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll);
    return () => window.removeEventListener('resize', checkScroll);
  }, [items]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (rowRef.current) {
      const { clientWidth } = rowRef.current;
      const scrollDistance = direction === 'left' ? -clientWidth * 0.75 : clientWidth * 0.75;
      rowRef.current.scrollBy({ left: scrollDistance, behavior: 'smooth' });
      setTimeout(checkScroll, 350);
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <div className="relative py-4 sm:py-6 group/row">
      {/* Row Header */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-2 flex items-baseline justify-between">
        <div className="flex items-baseline gap-3">
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight group-hover/row:text-neutral-100 transition-colors">
            {title}
          </h2>
          {subtitle && (
            <span className="hidden sm:inline-block text-xs text-neutral-400 font-normal">
              {subtitle}
            </span>
          )}
        </div>
        <button
          onClick={() => handleScroll('right')}
          className="text-xs font-semibold text-[#E50914] hover:text-red-400 transition-colors flex items-center gap-1 focus:outline-none"
        >
          Explore All
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Row Carousel Container */}
      <div className="relative">
        {/* Left Scroll Button */}
        {canScrollLeft && (
          <button
            onClick={() => handleScroll('left')}
            className="absolute left-0 top-0 bottom-0 z-30 w-12 sm:w-16 bg-gradient-to-r from-[#141414] via-[#141414]/80 to-transparent flex items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 hover:text-red-500 focus:outline-none"
            aria-label="Scroll left"
          >
            <div className="w-10 h-10 rounded-full bg-black/70 flex items-center justify-center hover:bg-black transition-colors">
              <ChevronLeft className="w-6 h-6" />
            </div>
          </button>
        )}

        {/* Horizontal Items Track */}
        <div
          ref={rowRef}
          onScroll={checkScroll}
          className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar scroll-smooth px-4 sm:px-6 lg:px-8"
        >
          {items.map((item, index) => (
            <MediaCard
              key={`${item.id}-${index}`}
              media={item}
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
            className="absolute right-0 top-0 bottom-0 z-30 w-12 sm:w-16 bg-gradient-to-l from-[#141414] via-[#141414]/80 to-transparent flex items-center justify-center text-white opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 hover:text-red-500 focus:outline-none"
            aria-label="Scroll right"
          >
            <div className="w-10 h-10 rounded-full bg-black/70 flex items-center justify-center hover:bg-black transition-colors">
              <ChevronRight className="w-6 h-6" />
            </div>
          </button>
        )}
      </div>
    </div>
  );
};
