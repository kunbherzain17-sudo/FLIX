import React, { useState, useEffect } from 'react';
import { Play, Info, Volume2, VolumeX, ChevronRight, ChevronLeft, Plus, Check } from 'lucide-react';
import { MediaItem } from '../types/media';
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

export const HeroBannerComponent: React.FC<HeroBannerProps> = ({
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
      onPlay(media);
    }
  };

  if (!media) {
    return (
      <div className="flix-hero relative w-full bg-[#141414] cinema-shimmer flex items-center justify-center">
        <div className="w-10 h-10 border-3 border-[#E50914] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flix-hero relative w-full overflow-hidden select-none bg-[#141414]">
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
          className="relative z-10 w-full h-full object-cover object-center hd-thumbnail text-transparent"
        />

        {/* Authentic Multi-Stop Vignette Overlays Blending Seamlessly into #141414 */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#141414] via-[#141414]/65 to-transparent w-full md:w-[75%] z-10 pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-44 sm:h-64 bg-gradient-to-t from-[#141414] via-[#141414]/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-28 sm:h-36 bg-gradient-to-b from-black/80 to-transparent z-10 pointer-events-none" />
      </div>

      {/* Hero Content Container — Safe Top & Bottom Padding for Portrait, Tablet, & Landscape Mode */}
      <div className="flix-hero-content relative z-20 max-w-[1600px] mx-auto h-full px-4 sm:px-6 lg:px-12 flex flex-col justify-end">
        <div className="flix-hero-copy space-y-2.5 sm:space-y-3.5">
          {/* Iconic FLIX F-Series / F-Film Kicker Badge */}
          <div className="flex items-center gap-2 text-xs font-bold tracking-[0.28em] text-[#e5e5e5] uppercase">
            <span className="flix-kicker-mark">F</span>
            <span>{media.media_type === 'movie' ? 'F I L M' : 'S E R I E S'}</span>
          </div>

          {/* Monumental Display Hero Title */}
          <h1 className="flix-hero-title flix-display text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-normal uppercase text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.9)] leading-[0.96] tracking-[0.02em] line-clamp-2">
            {media.title}
          </h1>

          {/* Authentic Metadata Row: Match % + Year + Maturity Box + Runtime + HD */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#e5e5e5] tabular-nums">
            <span className="text-[#46d369] font-bold">
              {media.match_score || 98}% Match
            </span>
            <span className="text-[#bcbcbc]">
              {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}
            </span>
            <span className="border border-white/40 px-1.5 py-0.2 text-[11px] leading-tight text-[#dcdcdc] font-medium">
              {media.age_rating}
            </span>
            <span className="text-[#bcbcbc]">{media.runtime}</span>
            <span className="border border-white/40 rounded-[2px] px-1.5 py-0.2 text-[10px] leading-tight text-[#dcdcdc] font-bold bg-white/10">
              1080p Ultra HD
            </span>
            <span className="border border-[#46d369]/50 rounded-[2px] px-1.5 py-0.2 text-[10px] leading-tight text-[#46d369] font-bold bg-[#46d369]/15">
              Zero Ads
            </span>
          </div>

          {/* Synopsis */}
          <p className="flix-hero-description text-xs sm:text-sm md:text-base text-white/95 line-clamp-2 sm:line-clamp-3 leading-snug max-w-xl font-normal">
            {media.overview}
          </p>

          {/* Interactive Action Elements + Right Controls Row */}
          <div className="flix-hero-actions flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-1.5 sm:pt-2.5">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                onClick={handlePlayClick}
                data-testid="hero-play-button"
                className="flex items-center justify-center gap-2.5 px-5 sm:px-7 py-2 sm:py-2.5 bg-white hover:bg-white/80 text-black font-bold text-xs sm:text-sm md:text-base rounded-[4px] transition-colors duration-150 shadow-lg focus:outline-none cursor-pointer whitespace-nowrap shrink-0"
                aria-label={`Play ${media.title}`}
              >
                <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current text-black" />
                <span>Play</span>
              </button>

              <button
                onClick={() => onMoreInfo(media)}
                className="flex items-center justify-center gap-2.5 px-4 sm:px-6 py-2 sm:py-2.5 bg-[#6d6d6eb3] hover:bg-[#6d6d6e66] text-white font-bold text-xs sm:text-sm md:text-base rounded-[4px] transition-colors duration-150 focus:outline-none cursor-pointer whitespace-nowrap shrink-0"
                aria-label={`More information about ${media.title}`}
              >
                <Info className="w-4 h-4 sm:w-5 sm:h-5" />
                <span>More Info</span>
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border-2 border-white/50 hover:border-white bg-[#2a2a2a]/60 hover:bg-[#2a2a2a] flex items-center justify-center text-white transition-all duration-150 cursor-pointer shrink-0"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                title={isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}
              >
                {isWatchlisted ? (
                  <Check className="w-4 h-4 sm:w-5 sm:h-5 text-[#46d369]" />
                ) : (
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                )}
              </button>
            </div>

            {/* Secondary Hero Controls (Mute, Right-Border Maturity Tag, Prev/Next) */}
            <div className="flex items-center gap-2 sm:gap-2.5 ml-auto">
              <button
                onClick={() => setIsMuted(!isMuted)}
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-full border border-white/50 hover:border-white bg-[#141414]/60 hover:bg-white/10 hidden sm:flex items-center justify-center text-white transition-colors focus:outline-none cursor-pointer"
                aria-label={isMuted ? 'Unmute preview sound' : 'Mute preview sound'}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4 text-white" />
                )}
              </button>

              <div className="hidden md:block bg-[#141414]/65 border-l-[3px] border-[#dcdcdc] text-white text-xs font-semibold py-1.5 pl-3 pr-5">
                {media.age_rating}
              </div>

              <button
                onClick={onPrev}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#141414]/65 hover:bg-white/15 border border-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Previous Featured Movie"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={onNext}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#141414]/65 hover:bg-white/15 border border-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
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

export const HeroBanner = React.memo(HeroBannerComponent);
