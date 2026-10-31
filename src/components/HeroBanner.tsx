import React, { useState } from 'react';
import { Play, Info, Volume2, VolumeX, ChevronRight, ChevronLeft, Plus, Check } from 'lucide-react';
import { MediaItem } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';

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

  const handlePlayClick = () => {
    if (media) {
      playNetflixTaDumSound();
      onPlay(media);
    }
  };

  if (!media) {
    return (
      <div className="relative h-[70vh] sm:h-[85vh] w-full bg-[#141414] animate-pulse flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-[#E50914] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="relative h-[72vh] sm:h-[86vh] w-full overflow-hidden select-none">
      {/* Background Backdrop Image */}
      <div className="absolute inset-0 z-0">
        <img
          src={media.backdrop_path || media.poster_path}
          alt={media.title}
          onError={(e) => {
            const target = e.currentTarget;
            if (media.poster_path && target.src !== media.poster_path) {
              target.src = media.poster_path;
            } else {
              target.src = 'https://image.tmdb.org/t/p/w1280/yDHYTjA3R0jFYba16jBB1jv8M9l.jpg';
            }
          }}
          className="w-full h-full object-cover object-center filter brightness-95 transform scale-105 transition-all duration-1000 ease-out"
          referrerPolicy="no-referrer"
        />

        {/* Cinematic Vignette Overlays */}
        {/* Left gradient for text contrast */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#141414] via-[#141414]/70 to-transparent w-full md:w-4/5 z-10 pointer-events-none" />
        
        {/* Bottom gradient blending seamlessly into page content #141414 */}
        <div className="absolute inset-x-0 bottom-0 h-48 sm:h-72 bg-gradient-to-t from-[#141414] via-[#141414]/80 to-transparent z-10 pointer-events-none" />

        {/* Top gradient for navbar clarity */}
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#141414]/90 to-transparent z-10 pointer-events-none" />
      </div>

      {/* Hero Content Container */}
      <div className="relative z-20 max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex flex-col justify-end pb-16 sm:pb-24">
        <div className="max-w-2xl space-y-4">
          {/* Netflix Film / Series Kicker Badge */}
          <div className="flex items-center gap-2">
            <span className="font-netflix text-red-600 text-lg tracking-widest font-black flex items-center gap-1.5">
              <span className="w-4 h-4 bg-[#E50914] text-white flex items-center justify-center text-[10px] font-bold rounded-xs">N</span>
              {media.media_type === 'movie' ? 'FILM' : 'SERIES'}
            </span>
            {media.badge && (
              <>
                <span className="text-neutral-500 font-bold">·</span>
                <span className="text-xs font-semibold text-neutral-300 uppercase tracking-wider">
                  {media.badge}
                </span>
              </>
            )}
          </div>

          {/* Massive Movie Title */}
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.8)] leading-[1.08] text-balance">
            {media.title}
          </h1>

          {/* Metadata Row: Match %, Year, Age Rating, Audio Specs */}
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-xs sm:text-sm font-medium text-neutral-300">
            <span className="text-emerald-400 font-bold tabular-nums">
              {media.match_score}% Match
            </span>
            <span>·</span>
            <span className="text-neutral-200">
              {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4) || '2024'}
            </span>
            <span>·</span>
            <span className="border border-neutral-600 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-200 rounded">
              {media.age_rating}
            </span>
            <span>·</span>
            <span className="text-neutral-300">{media.runtime}</span>
            <span>·</span>
            <span className="border border-neutral-500/80 px-1 py-0.2 text-[10px] text-neutral-300 rounded font-semibold tracking-wider">
              4K ULTRA HD
            </span>
          </div>

          {/* Synopsis */}
          <p className="text-sm sm:text-base text-neutral-300 line-clamp-3 leading-relaxed drop-shadow max-w-xl font-normal">
            {media.overview}
          </p>

          {/* Interactive Action Elements */}
          <div className="flex items-center gap-3 pt-2">
            {/* Active Primary Play Button */}
            <button
              onClick={handlePlayClick}
              data-testid="hero-play-button"
              className="flex items-center justify-center gap-2 px-6 sm:px-8 py-2.5 sm:py-3 bg-white hover:bg-neutral-200 text-black font-bold text-sm sm:text-base rounded-md transition-all duration-200 shadow-xl hover:scale-105 active:scale-95 group focus:outline-none focus:ring-2 focus:ring-white cursor-pointer"
              aria-label={`Play ${media.title}`}
            >
              <Play className="w-5 h-5 fill-current text-black group-hover:scale-110 transition-transform" />
              <span>Play</span>
            </button>

            {/* More Info Button */}
            <button
              onClick={() => onMoreInfo(media)}
              className="flex items-center justify-center gap-2 px-5 sm:px-7 py-2.5 sm:py-3 bg-neutral-600/70 hover:bg-neutral-600/90 text-white font-semibold text-sm sm:text-base rounded-md transition-all duration-200 backdrop-blur-sm hover:scale-105 active:scale-95 focus:outline-none"
              aria-label={`More information about ${media.title}`}
            >
              <Info className="w-5 h-5" />
              <span>More Info</span>
            </button>

            {/* Watchlist Quick Toggle */}
            <button
              onClick={() => onToggleWatchlist(media.id)}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-2 border-neutral-400/80 hover:border-white bg-black/40 hover:bg-black/60 flex items-center justify-center text-white transition-all duration-200 backdrop-blur-sm hover:scale-110"
              aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              title={isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}
            >
              {isWatchlisted ? <Check className="w-5 h-5 text-emerald-400" /> : <Plus className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Floating Controls Right Side: Mute button & Maturity Rating strip */}
      <div className="absolute right-0 bottom-24 sm:bottom-32 z-20 flex items-center gap-3">
        {/* Sound toggle button */}
        <button
          onClick={() => setIsMuted(!isMuted)}
          className="w-10 h-10 rounded-full border border-white/30 bg-black/50 hover:bg-black/80 flex items-center justify-center text-white backdrop-blur-md transition-all hover:scale-110 focus:outline-none"
          aria-label={isMuted ? 'Unmute preview sound' : 'Mute preview sound'}
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
        </button>

        {/* Maturity Rating Badge */}
        <div className="bg-[#333333]/80 border-l-4 border-neutral-400 text-neutral-200 text-xs font-semibold py-1 px-3 backdrop-blur-md">
          {media.age_rating}
        </div>
      </div>

      {/* Cycler Navigation Arrows for Hero Carousel */}
      <div className="absolute bottom-6 right-6 z-20 flex items-center gap-2">
        <button
          onClick={onPrev}
          className="w-8 h-8 rounded-full bg-black/60 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-all hover:scale-110"
          aria-label="Previous Featured Movie"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onNext}
          className="w-8 h-8 rounded-full bg-black/60 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-all hover:scale-110"
          aria-label="Next Featured Movie"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
