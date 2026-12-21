import React, { useEffect, useState } from 'react';
import { Play, RotateCcw, Plus, Check, X, Sparkles } from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';

interface EndOfSeriesOverlayProps {
  currentMedia: MediaItem;
  upNextMedia: MediaItem | null;
  autoplaySeconds?: number;
  isWatchlisted?: boolean;
  onToggleWatchlist?: (id: number | string) => void;
  onPlayUpNext: (item: MediaItem) => void;
  onReplaySeries: () => void;
  onDismiss: () => void;
  onClosePlayer: () => void;
}

export const EndOfSeriesOverlay: React.FC<EndOfSeriesOverlayProps> = ({
  currentMedia,
  upNextMedia,
  autoplaySeconds = 10,
  isWatchlisted = false,
  onToggleWatchlist,
  onPlayUpNext,
  onReplaySeries,
  onDismiss,
  onClosePlayer
}) => {
  const [countdown, setCountdown] = useState<number | null>(
    upNextMedia ? autoplaySeconds : null
  );

  useEffect(() => {
    setCountdown(upNextMedia ? autoplaySeconds : null);
  }, [upNextMedia?.id, autoplaySeconds]);

  useEffect(() => {
    if (countdown === null || !upNextMedia) return;
    if (countdown <= 0) {
      onPlayUpNext(upNextMedia);
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, upNextMedia, onPlayUpNext]);

  const upNextArt = upNextMedia
    ? getOptimizedImageUrl(upNextMedia.backdrop_path || upNextMedia.poster_path, 'w780')
    : '';
  const upNextYear = upNextMedia
    ? (upNextMedia.first_air_date || upNextMedia.release_date || '').slice(0, 4)
    : '';

  return (
    <div
      data-testid="end-of-series-overlay"
      role="dialog"
      aria-label="Series finale completed"
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-0 z-[45] flex items-center justify-center bg-black/88 backdrop-blur-md p-4 sm:p-6 animate-fade-in overflow-y-auto"
    >
      <div className="relative w-full max-w-2xl rounded-2xl border border-white/15 bg-[#101116]/95 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
        <button
          type="button"
          onClick={onDismiss}
          data-testid="end-of-series-close-overlay"
          aria-label="Dismiss Up Next overlay"
          className="absolute right-3.5 top-3.5 z-10 grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-black/60 text-white/75 hover:bg-white hover:text-[#0b0b0d] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-5 sm:p-7 space-y-5">
          <div className="space-y-1.5 pr-8">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{currentMedia.media_type === 'tv' ? 'Series Finale Complete' : 'Finished Watching'}</span>
            </p>
            <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
              {currentMedia.title}
            </h2>
          </div>

          {upNextMedia && (
            <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-4 rounded-xl border border-white/12 bg-white/[0.04] p-3 sm:p-3.5">
              <div className="relative aspect-video rounded-lg overflow-hidden bg-[#1a1b22]">
                {upNextArt && (
                  <img
                    src={upNextArt}
                    alt={upNextMedia.title}
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute left-2 top-2 rounded bg-black/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90">
                  Up Next
                </span>
              </div>

              <div className="flex flex-col justify-between gap-3 min-w-0">
                <div className="space-y-1">
                  <p className="text-base sm:text-lg font-extrabold text-white truncate">
                    {upNextMedia.title}
                  </p>
                  <p className="text-xs text-white/60 tabular-nums">
                    ★ {upNextMedia.vote_average.toFixed(1)}
                    {upNextYear ? ` · ${upNextYear}` : ''}
                    {' · '}
                    {upNextMedia.media_type === 'tv' ? 'Series' : 'Movie'}
                    {upNextMedia.genres?.[0] ? ` · ${upNextMedia.genres[0]}` : ''}
                  </p>
                  {upNextMedia.overview && (
                    <p className="text-xs text-white/70 line-clamp-2 leading-relaxed pt-0.5">
                      {upNextMedia.overview}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="end-of-series-play-next"
                    onClick={() => onPlayUpNext(upNextMedia)}
                    className="inline-flex items-center gap-2 rounded-full bg-white hover:bg-white/90 px-4 py-2 text-xs font-extrabold text-[#0b0b0d] shadow-lg transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {countdown !== null ? `Play Next (${countdown}s)` : 'Play Next'}
                    </span>
                  </button>
                  {countdown !== null && (
                    <button
                      type="button"
                      data-testid="end-of-series-cancel-autoplay"
                      onClick={() => setCountdown(null)}
                      className="rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] px-3.5 py-2 text-xs font-semibold text-white/85 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              data-testid="end-of-series-replay"
              onClick={onReplaySeries}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{currentMedia.media_type === 'tv' ? 'Replay from S1:E1' : 'Watch Again'}</span>
            </button>

            {onToggleWatchlist && (
              <button
                type="button"
                data-testid="end-of-series-watchlist"
                onClick={() => onToggleWatchlist(currentMedia.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                {isWatchlisted ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{isWatchlisted ? 'In My List' : 'Add to My List'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClosePlayer}
              className="ml-auto rounded-full px-4 py-2 text-xs font-semibold text-white/65 hover:text-white transition-colors cursor-pointer"
            >
              Back to Browse
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
