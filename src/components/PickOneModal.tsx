import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { X, Shuffle, Play, Info, Star } from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { isAnimeMediaItem, isComingSoonMedia } from '../utils/catalogRules';

interface PickOneModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
}

type PickFilter = 'all' | 'movie' | 'tv' | 'anime';

export const PickOneModal: React.FC<PickOneModalProps> = ({
  isOpen,
  onClose,
  items,
  onPlay,
  onMoreInfo
}) => {
  const [filter, setFilter] = useState<PickFilter>('all');
  const [picked, setPicked] = useState<MediaItem | null>(null);

  const pool = useMemo(() => {
    return items.filter((item) => {
      if (!item || item.isLive || isComingSoonMedia(item)) return false;
      if (item.genres.some((g) => g.toUpperCase() === 'EROTIC')) return false;
      if (filter === 'movie') return item.media_type === 'movie' && !isAnimeMediaItem(item);
      if (filter === 'tv') return item.media_type === 'tv' && !isAnimeMediaItem(item);
      if (filter === 'anime') return isAnimeMediaItem(item);
      return true;
    });
  }, [items, filter]);

  const rollPick = useCallback(
    (excludeId?: number | string) => {
      if (pool.length === 0) {
        setPicked(null);
        return;
      }
      const candidates = pool.filter((item) => item.vote_average >= 6.8);
      const source = candidates.length >= 6 ? candidates : pool;
      const filtered = excludeId !== undefined && source.length > 1
        ? source.filter((item) => String(item.id) !== String(excludeId))
        : source;
      const chosen = filtered[Math.floor(Math.random() * filtered.length)] || source[0];
      setPicked(chosen);
    },
    [pool]
  );

  useEffect(() => {
    if (!isOpen) return;
    rollPick();
  }, [isOpen, filter, rollPick]);

  if (!isOpen) return null;

  const year = (picked?.release_date || picked?.first_air_date || '').slice(0, 4);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pick one for me"
      data-testid="pick-one-modal"
      className="fixed inset-0 z-[155] flex items-center justify-center bg-black/84 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#111218] overflow-hidden text-white shadow-[0_24px_64px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shuffle className="h-4 w-4 text-white/85" />
            <h2 className="text-base font-extrabold tracking-tight">Pick One For Me</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close picker"
            className="grid h-8 w-8 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'Anything' },
              { id: 'movie', label: 'Movie' },
              { id: 'tv', label: 'Series' },
              { id: 'anime', label: 'Anime' }
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                filter === chip.id
                  ? 'bg-white text-[#0b0b0d] border-white font-bold'
                  : 'bg-white/[0.05] text-white/75 border-white/12 hover:text-white hover:border-white/30'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {picked ? (
          <div className="p-5 space-y-4">
            <div
              onClick={() => {
                onClose();
                onMoreInfo(picked);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onClose();
                  onMoreInfo(picked);
                }
              }}
              className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black cursor-pointer"
            >
              <img
                src={getOptimizedImageUrl(picked.backdrop_path || picked.poster_path, 'w780')}
                alt={picked.title}
                className="w-full h-full object-cover"
                decoding="async"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
              <div className="absolute bottom-3 left-3.5 right-3.5">
                <h3 className="text-xl font-extrabold tracking-tight text-white drop-shadow">
                  {picked.title}
                </h3>
                <div className="mt-1 flex items-center gap-2 text-xs text-white/80 font-medium">
                  {picked.vote_average > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                      <Star className="h-3.5 w-3.5 fill-amber-300" />
                      {picked.vote_average.toFixed(1)}
                    </span>
                  )}
                  <span>{picked.media_type === 'tv' ? 'Series' : 'Movie'}</span>
                  {year && <span>· {year}</span>}
                  {picked.genres.slice(0, 2).map((g) => (
                    <span key={g} className="text-white/60">· {g}</span>
                  ))}
                </div>
              </div>
            </div>

            <p className="text-xs text-white/65 line-clamp-3 leading-relaxed">
              {picked.overview || 'A top-rated pick chosen from the Stardusty library.'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                data-testid="pick-one-play-button"
                onClick={() => {
                  onClose();
                  onPlay(picked);
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2.5 text-xs font-extrabold text-[#0b0b0d] cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-[#0b0b0d]" />
                <span>Watch Now</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onMoreInfo(picked);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/14 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Info className="h-3.5 w-3.5" />
                <span>Info</span>
              </button>
              <button
                type="button"
                data-testid="pick-one-reroll-button"
                onClick={() => rollPick(picked.id)}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/14 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Another</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-8 text-center text-xs text-white/55">
            Loading catalog titles...
          </div>
        )}
      </div>
    </div>
  );
};
