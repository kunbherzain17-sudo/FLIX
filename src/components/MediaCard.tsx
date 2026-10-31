import React, { useState, useEffect } from 'react';
import { Play, Plus, Check, ThumbsUp, ChevronDown } from 'lucide-react';
import { MediaItem } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';
import {
  resolveLiveArtworkForMedia,
  getOptimizedImageUrl,
  VERIFIED_CINEMA_BACKDROPS,
  VERIFIED_CINEMA_POSTERS
} from '../utils/mediaEnricher';

interface MediaCardProps {
  media: MediaItem;
  rank?: number;
  layout?: 'row' | 'grid';
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isWatchlisted: boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: boolean;
  onToggleLike: (id: number | string) => void;
}

const MediaCardComponent: React.FC<MediaCardProps> = ({
  media,
  rank,
  layout = 'row',
  onPlay,
  onMoreInfo,
  isWatchlisted,
  onToggleWatchlist,
  isLiked,
  onToggleLike
}) => {
  const [posterSrc, setPosterSrc] = useState<string>(() =>
    getOptimizedImageUrl(media.poster_path, 'w500')
  );
  const [backdropSrc, setBackdropSrc] = useState<string>(() =>
    getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w780')
  );
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [isImageLoaded, setIsImageLoaded] = useState<boolean>(false);

  useEffect(() => {
    setPosterSrc(getOptimizedImageUrl(media.poster_path, 'w500'));
    setBackdropSrc(getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w780'));
    setAttemptedLiveResolve(false);
    setIsImageLoaded(false);
  }, [media.id, media.poster_path, media.backdrop_path]);

  const handlePosterError = async () => {
    const seed = Number(media.tmdbId) || media.title.length;
    const fallbackUrl = getOptimizedImageUrl(
      VERIFIED_CINEMA_POSTERS[Math.abs(seed) % VERIFIED_CINEMA_POSTERS.length],
      'w500'
    );
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      setPosterSrc(fallbackUrl);
      setIsImageLoaded(true);
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.poster) setPosterSrc(getOptimizedImageUrl(resolved.poster, 'w500'));
    } else {
      setPosterSrc(fallbackUrl);
      setIsImageLoaded(true);
    }
  };

  const handleBackdropError = async () => {
    const seed = Number(media.tmdbId) || media.title.length;
    const fallbackUrl = getOptimizedImageUrl(
      VERIFIED_CINEMA_BACKDROPS[Math.abs(seed) % VERIFIED_CINEMA_BACKDROPS.length],
      'w780'
    );
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      const posterFallback = media.poster_path
        ? getOptimizedImageUrl(media.poster_path, 'w780')
        : '';
      if (posterFallback && posterFallback !== backdropSrc) {
        setBackdropSrc(posterFallback);
      } else {
        setBackdropSrc(fallbackUrl);
      }
      setIsImageLoaded(true);
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.backdrop) {
        setBackdropSrc(getOptimizedImageUrl(resolved.backdrop, 'w780'));
      } else if (resolved.poster) {
        setBackdropSrc(getOptimizedImageUrl(resolved.poster, 'w780'));
      }
    } else {
      setBackdropSrc(fallbackUrl);
      setIsImageLoaded(true);
    }
  };

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation?.();
    playNetflixTaDumSound();
    onPlay(media);
  };

  const yearLabel =
    media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4) || '';

  // Top 10 Row Variant
  if (rank !== undefined) {
    return (
      <div
        className="relative flex-none w-44 sm:w-52 md:w-60 min-w-0 cursor-pointer group select-none py-3 hover:z-20"
        onClick={() => handlePlay()}
      >
        <div className="flex items-end justify-end relative">
          {/* Giant Netflix Top 10 Number */}
          <div className="text-7xl sm:text-8xl md:text-9xl font-black top-10-num leading-none -mr-3 sm:-mr-4 z-10 select-none transition-transform group-hover:scale-105 duration-200 shrink-0">
            {rank}
          </div>

          {/* Poster Card */}
          <div className="relative aspect-[2/3] w-28 sm:w-32 md:w-36 rounded-lg overflow-hidden bg-neutral-900 border border-white/10 group-hover:border-white/30 shadow-xl group-hover:shadow-2xl transition-all duration-200 shrink-0">
            {!isImageLoaded && <div className="absolute inset-0 cinema-shimmer pointer-events-none" />}
            <img
              src={posterSrc}
              alt={media.title}
              onLoad={() => setIsImageLoaded(true)}
              onError={handlePosterError}
              className="relative z-10 w-full h-full object-cover hd-thumbnail filter brightness-95 contrast-[1.03] group-hover:brightness-105 text-transparent"
              loading={rank <= 6 ? 'eager' : 'lazy'}
              decoding="async"
            />

            {/* Quick Play overlay on hover */}
            <div className="absolute inset-0 z-20 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-black shadow-lg transform scale-90 group-hover:scale-100 transition-transform duration-150">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </div>
            </div>
          </div>
        </div>

        {/* Clean Non-Overlapping Title Underneath */}
        <div className="mt-2.5 flex items-center justify-between gap-2 px-1 min-w-0">
          <p className="text-xs text-neutral-200 font-semibold truncate min-w-0 flex-1 group-hover:text-white transition-colors">
            {media.title}
          </p>
          {yearLabel && (
            <span className="text-[11px] text-neutral-400 shrink-0 tabular-nums">
              {yearLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Standard Landscape Card (Supports both Horizontal Row Carousel & Multi-Column Responsive Grid)
  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : 'flex-none w-[220px] sm:w-[252px] md:w-[276px] lg:w-[292px] min-w-0';

  return (
    <div
      className={`relative ${containerWidthClass} cursor-pointer group select-none py-1.5 hover:z-20`}
    >
      {/* Primary 16:9 Thumbnail Box */}
      <div
        onClick={() => handlePlay()}
        className="relative aspect-video w-full rounded-lg overflow-hidden bg-neutral-900 border border-white/10 group-hover:border-white/30 shadow-md group-hover:shadow-[0_12px_28px_rgba(0,0,0,0.85)] transition-all duration-200"
      >
        {!isImageLoaded && <div className="absolute inset-0 cinema-shimmer pointer-events-none" />}
        <img
          src={backdropSrc}
          alt={media.title}
          onLoad={() => setIsImageLoaded(true)}
          onError={handleBackdropError}
          className="relative z-10 w-full h-full object-cover hd-thumbnail filter brightness-95 contrast-[1.03] group-hover:brightness-105 group-hover:scale-[1.03] transition-transform duration-300 text-transparent"
          loading="lazy"
          decoding="async"
        />

        {/* Subtle bottom gradient for legibility */}
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none z-10" />

        {/* Quiet Netflix N + Category Kicker in top-left */}
        <div className="absolute top-2 left-2 z-20 flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded text-[10px] font-bold tracking-wider text-white max-w-[68%] truncate">
          <span className="text-[#E50914] font-netflix text-xs leading-none shrink-0">N</span>
          <span className="truncate">
            {media.badge || (media.media_type === 'movie' ? 'FILM' : 'SERIES')}
          </span>
        </div>

        {/* 1080p HD indicator in top-right */}
        <div className="absolute top-2 right-2 z-20 bg-black/70 backdrop-blur-md text-[9px] font-bold text-emerald-400 px-1.5 py-0.5 rounded tracking-wider shrink-0">
          1080p HD
        </div>

        {/* Hover Action Overlay Tray */}
        <div className="absolute inset-0 z-20 bg-gradient-to-t from-[#141414] via-[#141414]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex flex-col justify-end p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              {/* Play Button */}
              <button
                onClick={(e) => handlePlay(e)}
                className="w-8 h-8 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center shadow-lg transition-transform hover:scale-110 cursor-pointer"
                aria-label="Play title"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </button>

              {/* Add to Watchlist */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWatchlist(media.id);
                }}
                className="w-8 h-8 rounded-full bg-neutral-900/90 hover:bg-neutral-800 border border-white/25 text-white flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
              </button>

              {/* Like Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLike(media.id);
                }}
                className={`w-8 h-8 rounded-full bg-neutral-900/90 hover:bg-neutral-800 border flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${
                  isLiked ? 'text-[#E50914] border-[#E50914]' : 'text-white border-white/25'
                }`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Expand / Details Button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onMoreInfo(media);
              }}
              className="w-8 h-8 rounded-full bg-neutral-900/90 hover:bg-neutral-800 border border-white/25 text-white flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
              aria-label="More details"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          {/* Clean unboxed metadata row */}
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-300 tabular-nums min-w-0">
            <span className="text-emerald-400 font-bold shrink-0">{media.match_score}% Match</span>
            <span aria-hidden="true" className="shrink-0">·</span>
            <span className="text-neutral-200 shrink-0">{media.age_rating}</span>
            <span aria-hidden="true" className="shrink-0">·</span>
            <span className="truncate min-w-0">{media.runtime}</span>
          </div>

          {/* Genres row */}
          <p className="text-[10px] text-neutral-400 truncate mt-0.5">
            {media.genres.join(' · ')}
          </p>
        </div>
      </div>

      {/* Non-Overlapping Title & Release Year Footer */}
      <div className="mt-2.5 flex items-center justify-between gap-3 px-0.5 min-w-0 overflow-hidden">
        <p className="text-xs sm:text-[13px] font-semibold text-neutral-200 group-hover:text-white truncate min-w-0 flex-1 transition-colors">
          {media.title}
        </p>
        {yearLabel && (
          <span className="text-[11px] font-medium text-neutral-400 shrink-0 tabular-nums">
            {yearLabel}
          </span>
        )}
      </div>
    </div>
  );
};

export const MediaCard = React.memo(MediaCardComponent);
