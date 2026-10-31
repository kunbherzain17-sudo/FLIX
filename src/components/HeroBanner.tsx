import React, { useState, useEffect } from 'react';
import { Play, Info, Volume2, VolumeX, ChevronRight, ChevronLeft, Plus, Check } from 'lucide-react';
import { MediaItem } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';
import {
  getOptimizedImageUrl,
  VERIFIED_CINEMA_BACKDROPS
} from '../utils/mediaEnricher';

interface HeroBannerProps {
  media: MediaItem | null;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  onNext: () => void;
  onPrev: () => void;
  isWatchlisted: boolean;
  onToggleWatchlist: (id: number | string) => void;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  media,
  onPlay,
  onMoreInfo,
  onNext,
  onPrev,
  isWatchlisted,
  onToggleWatchlist
}) => {
  const [isMuted, setIsMuted] = useState(true);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [heroSrc, setHeroSrc] = useState<string>('');

  useEffect(() => {
    if (!media) return;
    setImageLoaded(false);
    setHeroSrc(getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280'));
  }, [media?.id, media?.backdrop_path, media?.poster_path]);

  const handlePlayClick = () => {
    if (media) {
      playNetflixTaDumSound();
      onPlay(media);
    }
  };

  if (!media) {
    return (
      <div className="relative min-h-[420px] sm:min-h-[540px] h-[68vh] sm:h-[80vh] w-full bg-[#141414] cinema-shimmer flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-[#E50914] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="relative min-h-[440px] sm:min-h-[540px] lg:min-h-[620px] h-[70vh] sm:h-[82vh] max-h-[860px] w-full overflow-hidden select-none bg-[#141414]">
      {/* Background Backdrop Image */}
      <div className="absolute inset-0 z-0">
        {!imageLoaded && <div className="absolute inset-0 cinema-shimmer pointer-events-none" />}
        <img
          src={heroSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280')}
          alt={media.title}
          fetchPriority="high"
          decoding="async"
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            const posterFallback = media.poster_path
              ? getOptimizedImageUrl(media.poster_path, 'w780')
              : '';
            if (posterFallback && heroSrc !== posterFallback) {
              setHeroSrc(posterFallback);
            } else {
              setHeroSrc(getOptimizedImageUrl(VERIFIED_CINEMA_BACKDROPS[0], 'w1280'));
            }
            setImageLoaded(true);
          }}
          className="relative z-10 w-full h-full object-cover object-center hd-thumbnail filter brightness-95 contrast-[1.04] transform scale-105 text-transparent"
        />

        {/* Cinematic Vignette Overlays */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#141414] via-[#141414]/70 to-transparent w-full md:w-4/5 z-10 pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-44 sm:h-64 bg-gradient-to-t from-[#141414] via-[#141414]/85 to-transparent z-10 pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-28 sm:h-36 bg-gradient-to-b from-[#141414]/90 to-transparent z-10 pointer-events-none" />
      </div>

      {/* Hero Content Container — Safe Top & Bottom Padding for Portrait & Rotate/Landscape Mode */}
      <div className="relative z-20 max-w-[1440px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex flex-col justify-end pt-28 sm:pt-32 pb-10 sm:pb-16 lg:pb-20">
        <div className="max-w-2xl space-y-2.5 sm:space-y-4">
          {/* Netflix Film / Series Kicker */}
          <div className="flex items-center gap-2 text-[11px] sm:text-xs font-semibold tracking-wider text-neutral-300">
            <span className="font-netflix text-[#E50914] text-base sm:text-lg tracking-widest font-black flex items-center gap-1.5">
              <span className="w-4 h-4 bg-[#E50914] text-white flex items-center justify-center text-[10px] font-bold rounded-xs shadow-sm">
                N
              </span>
              {media.media_type === 'movie' ? 'FILM' : 'SERIES'}
            </span>
            {media.badge && (
              <>
                <span aria-hidden="true" className="text-neutral-500">·</span>
                <span className="text-neutral-200">{media.badge}</span>
              </>
            )}
            <span aria-hidden="true" className="text-neutral-500">·</span>
            <span className="text-emerald-400">1080p Full HD Auto</span>
          </div>

          {/* Responsive Hero Title */}
          <h1 className="text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white tracking-tight drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] leading-[1.08] line-clamp-2">
            {media.title}
          </h1>

          {/* Clean Metadata Row */}
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-neutral-300 tabular-nums">
            <span className="text-emerald-400 font-bold">
              {media.match_score}% Match
            </span>
            <span aria-hidden="true" className="text-neutral-500">·</span>
            <span className="text-neutral-200">
              {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4) || '2024'}
            </span>
            <span aria-hidden="true" className="text-neutral-500">·</span>
            <span className="text-neutral-200 font-semibold">
              {media.age_rating}
            </span>
            <span aria-hidden="true" className="text-neutral-500">·</span>
            <span className="text-neutral-300">{media.runtime}</span>
            <span aria-hidden="true" className="text-neutral-500 hidden sm:inline">·</span>
            <span className="text-neutral-200 font-semibold hidden sm:inline">
              1080p HD / 4K Adaptive
            </span>
          </div>

          {/* Synopsis */}
          <p className="text-xs sm:text-sm md:text-base text-neutral-300 line-clamp-2 sm:line-clamp-3 leading-relaxed drop-shadow max-w-xl font-normal">
            {media.overview}
          </p>

          {/* Interactive Action Elements + Right Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 sm:pt-2">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                onClick={handlePlayClick}
                data-testid="hero-play-button"
                className="flex items-center justify-center gap-2 px-5 sm:px-7 py-2.5 sm:py-3 bg-white hover:bg-neutral-200 text-black font-bold text-xs sm:text-sm md:text-base rounded-md transition-all duration-150 shadow-xl hover:scale-[1.03] active:scale-95 group focus:outline-none focus:ring-2 focus:ring-white cursor-pointer whitespace-nowrap shrink-0"
                aria-label={`Play ${media.title}`}
              >
                <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current text-black group-hover:scale-110 transition-transform" />
                <span>Play 1080p HD</span>
              </button>

              <button
                onClick={() => onMoreInfo(media)}
                className="flex items-center justify-center gap-2 px-4 sm:px-6 py-2.5 sm:py-3 bg-neutral-700/75 hover:bg-neutral-600/90 text-white font-semibold text-xs sm:text-sm md:text-base rounded-md transition-all duration-150 backdrop-blur-md hover:scale-[1.03] active:scale-95 focus:outline-none cursor-pointer whitespace-nowrap shrink-0"
                aria-label={`More information about ${media.title}`}
              >
                <Info className="w-4 h-4 sm:w-5 sm:h-5" />
                <span>More Info</span>
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border border-white/35 hover:border-white bg-black/45 hover:bg-black/70 flex items-center justify-center text-white transition-all duration-150 backdrop-blur-md hover:scale-105 cursor-pointer shrink-0"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                title={isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}
              >
                {isWatchlisted ? (
                  <Check className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                ) : (
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                )}
              </button>
            </div>

            {/* Secondary Hero Controls (Mute, Rating, Prev/Next) — Inline Flex so they NEVER collide with CTA buttons */}
            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={() => setIsMuted(!isMuted)}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-white/25 bg-black/55 hover:bg-black/80 hidden sm:flex items-center justify-center text-white backdrop-blur-md transition-all hover:scale-105 focus:outline-none cursor-pointer"
                aria-label={isMuted ? 'Unmute preview sound' : 'Mute preview sound'}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                )}
              </button>

              <div className="hidden md:block bg-black/65 border border-white/15 text-neutral-200 text-xs font-semibold py-1.5 px-3 rounded-md backdrop-blur-md">
                {media.age_rating}
              </div>

              <button
                onClick={onPrev}
                className="w-9 h-9 rounded-full bg-black/65 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-all hover:scale-105 cursor-pointer"
                aria-label="Previous Featured Movie"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={onNext}
                className="w-9 h-9 rounded-full bg-black/65 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-all hover:scale-105 cursor-pointer"
                aria-label="Next Featured Movie"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
