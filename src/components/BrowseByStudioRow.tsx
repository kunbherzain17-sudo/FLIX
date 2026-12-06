import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { BrowseStudioShelfItem, StudioMetadata } from '../utils/browseByStudio';
import { getOptimizedImageUrl, getResponsiveSrcSet } from '../utils/mediaEnricher';

interface BrowseByStudioRowProps {
  entries: ReadonlyArray<BrowseStudioShelfItem>;
  selectedStudioId?: string | null;
  onSelectStudio: (studio: StudioMetadata) => void;
}

const BrowseByStudioRowComponent: React.FC<BrowseByStudioRowProps> = ({
  entries,
  selectedStudioId,
  onSelectStudio
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 10);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 10);
  }, []);

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll, { passive: true });
    return () => window.removeEventListener('resize', checkScroll);
  }, [entries.length, checkScroll]);

  const scrollByDirection = (direction: 'left' | 'right') => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction === 'left' ? -el.clientWidth * 0.8 : el.clientWidth * 0.8,
      behavior: 'smooth'
    });
    window.setTimeout(checkScroll, 300);
  };

  if (entries.length === 0) return null;

  return (
    <section className="flix-studio-row relative group/row mt-11" aria-label="Browse by studio">
      <div className="flix-page-gutter mb-3 flex items-baseline justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-[#e6537a] to-[#861e3b] shadow-[0_0_10px_rgba(196,40,82,0.55)]"
          />
          <h2 className="flix-row-title truncate text-white">Browse by studio</h2>
        </div>
      </div>

      <div className="relative w-full">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByDirection('left')}
            className="hidden sm:grid place-items-center absolute left-3 top-1/2 -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-[#e297ad]/25 bg-[#100409]/82 backdrop-blur-md text-white opacity-95 hover:opacity-100 hover:bg-[#861e3b]/85 hover:border-[#e297ad]/60 transition-all duration-200 cursor-pointer shadow-lg"
            aria-label="Scroll studios left"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          ref={rowRef}
          onScroll={checkScroll}
          className="flix-row-track flex items-stretch gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1"
        >
          {entries.map(({ studio, count, thumbnailItem, fallbackItem }) => {
            const isSelected = selectedStudioId === studio.id;
            const primaryPath = thumbnailItem?.backdrop_path || thumbnailItem?.poster_path || '';
            const altPosterPath = thumbnailItem?.poster_path || '';
            const backupPath = fallbackItem?.backdrop_path || fallbackItem?.poster_path || '';

            return (
              <button
                key={studio.id}
                type="button"
                onClick={() => onSelectStudio(studio)}
                data-testid={`studio-card-${studio.id}`}
                aria-pressed={isSelected}
                className={`group relative flex-none w-[220px] sm:w-[250px] aspect-[16/10] rounded-2xl border p-4 flex flex-col justify-between text-left transition-all cursor-pointer overflow-hidden ${
                  isSelected
                    ? 'border-[#e297ad] shadow-[0_0_26px_rgba(196,40,82,0.36)]'
                    : 'border-[#e297ad]/16 bg-[#16060b] hover:border-[#e297ad]/55'
                }`}
              >
                {primaryPath && (
                  <img
                    src={getOptimizedImageUrl(primaryPath, 'w1280')}
                    srcSet={getResponsiveSrcSet(primaryPath, 'backdrop')}
                    sizes="(min-width: 640px) 500px, 240px"
                    alt={`${studio.name} showcase`}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      const img = event.currentTarget;
                      const posterSrc = altPosterPath
                        ? getOptimizedImageUrl(altPosterPath, 'w1280')
                        : '';
                      const backupSrc = backupPath
                        ? getOptimizedImageUrl(backupPath, 'w1280')
                        : '';
                      if (!img.dataset.studioFallback && posterSrc && img.src !== posterSrc) {
                        img.dataset.studioFallback = '1';
                        img.srcset = getResponsiveSrcSet(altPosterPath, 'backdrop') || '';
                        img.src = posterSrc;
                      } else if (
                        img.dataset.studioFallback !== '2' &&
                        backupSrc &&
                        img.src !== backupSrc
                      ) {
                        img.dataset.studioFallback = '2';
                        img.srcset = getResponsiveSrcSet(backupPath, 'backdrop') || '';
                        img.src = backupSrc;
                      } else {
                        img.style.opacity = '0';
                      }
                    }}
                    className="absolute inset-0 h-full w-full object-cover object-center hd-thumbnail transition-transform duration-300 group-hover:scale-105"
                  />
                )}

                <div
                  aria-hidden="true"
                  className={`absolute inset-0 transition-opacity duration-200 ${
                    isSelected
                      ? 'bg-gradient-to-t from-black/90 via-black/55 to-black/25'
                      : 'bg-gradient-to-t from-black/85 via-black/48 to-black/15 group-hover:via-black/38'
                  }`}
                />

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center rounded-lg border border-[#e297ad]/25 bg-[#100409]/82 px-2.5 py-1 text-[11px] font-black tracking-tight text-white shadow-md backdrop-blur-md transition-transform group-hover:scale-105"
                    style={{ borderColor: `${studio.accentColor}66` }}
                  >
                    {studio.badge}
                  </span>
                </div>

                <div className="relative z-10 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white drop-shadow">
                      {studio.name}
                    </p>
                    <p className="truncate text-[11px] text-[#efe4e8]/85 drop-shadow">
                      {count.toLocaleString()} {count === 1 ? 'title' : 'titles'}
                    </p>
                  </div>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 text-[#e297ad] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                    aria-hidden="true"
                  />
                </div>
              </button>
            );
          })}
        </div>

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByDirection('right')}
            className="hidden sm:grid place-items-center absolute right-3 top-1/2 -translate-y-1/2 z-30 h-10 w-10 rounded-full border border-[#e297ad]/25 bg-[#100409]/82 backdrop-blur-md text-white opacity-95 hover:opacity-100 hover:bg-[#861e3b]/85 hover:border-[#e297ad]/60 transition-all duration-200 cursor-pointer shadow-lg"
            aria-label="Scroll studios right"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </section>
  );
};

export const BrowseByStudioRow = React.memo(BrowseByStudioRowComponent);
