import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';
import { ShareMediaOptions } from '../utils/mediaSharing';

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
}

export const PersonalizedMediaRow: React.FC<PersonalizedMediaRowProps> = ({
  seed,
  title,
  items,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  onShare
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = useCallback(() => {
    if (!trackRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = trackRef.current;
    setCanScrollLeft(scrollLeft > 10);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
  }, []);

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll, { passive: true });
    return () => window.removeEventListener('resize', checkScroll);
  }, [items.length, checkScroll]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (!trackRef.current) return;
    const { clientWidth } = trackRef.current;
    trackRef.current.scrollBy({
      left: direction === 'left' ? -clientWidth * 0.82 : clientWidth * 0.82,
      behavior: 'smooth'
    });
    setTimeout(checkScroll, 320);
  };

  return (
    <section className="flix-personalized-row relative group/row">
      <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-[#e6537a] to-[#861e3b] shadow-[0_0_10px_rgba(196,40,82,0.55)]"
          />
          <h2 className="flix-row-title flex min-w-0 items-center gap-2 text-white">
            <span className="shrink-0">{title}</span>
            <span className="min-w-0 truncate font-semibold text-[#f2c6d3]">{seed.title}</span>
          </h2>
        </div>
      </div>
      <div className="relative w-full">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => handleScroll('left')}
            className="hidden sm:grid place-items-center absolute left-3 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-[#e297ad]/25 bg-[#100409]/82 backdrop-blur-md text-white opacity-95 hover:opacity-100 hover:bg-[#861e3b]/85 hover:border-[#e297ad]/60 transition-all cursor-pointer shadow-lg"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        <div
          ref={trackRef}
          onScroll={checkScroll}
          className="flix-row-track flex items-start gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1"
        >
          <MediaCard
            media={seed}
            layout="featured"
            onPlay={onPlay}
            onMoreInfo={onMoreInfo}
            isWatchlisted={isInWatchlist(seed.id)}
            onToggleWatchlist={onToggleWatchlist}
            isLiked={isLiked(seed.id)}
            onToggleLike={onToggleLike}
            onShare={onShare}
          />
          {items.map((item) => (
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
          ))}
        </div>
        {canScrollRight && (
          <button
            type="button"
            onClick={() => handleScroll('right')}
            className="hidden sm:grid place-items-center absolute right-3 top-[38%] -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-[#e297ad]/25 bg-[#100409]/82 backdrop-blur-md text-white opacity-95 hover:opacity-100 hover:bg-[#861e3b]/85 hover:border-[#e297ad]/60 transition-all cursor-pointer shadow-lg"
            aria-label="Scroll right"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </section>
  );
};
