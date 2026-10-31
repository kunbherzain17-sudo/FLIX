import React, { useState, useEffect } from 'react';
import { Play, Plus, Check, ThumbsUp, ChevronDown } from 'lucide-react';
import { MediaItem } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';
import {
  resolveLiveArtworkForMedia,
  VERIFIED_CINEMA_BACKDROPS,
  VERIFIED_CINEMA_POSTERS
} from '../utils/mediaEnricher';

interface MediaCardProps {
  media: MediaItem;
  rank?: number;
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
  onPlay,
  onMoreInfo,
  isWatchlisted,
  onToggleWatchlist,
  isLiked,
  onToggleLike
}) => {
  const [posterSrc, setPosterSrc] = useState<string>(media.poster_path);
  const [backdropSrc, setBackdropSrc] = useState<string>(media.backdrop_path || media.poster_path);
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);

  useEffect(() => {
    setPosterSrc(media.poster_path);
    setBackdropSrc(media.backdrop_path || media.poster_path);
    setAttemptedLiveResolve(false);
  }, [media.id, media.poster_path, media.backdrop_path]);

  const handlePosterError = async () => {
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      const seed = Number(media.tmdbId) || media.title.length;
      setPosterSrc(VERIFIED_CINEMA_POSTERS[Math.abs(seed) % VERIFIED_CINEMA_POSTERS.length]);
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.poster) setPosterSrc(resolved.poster);
    }
  };

  const handleBackdropError = async () => {
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      // Immediately switch to poster_path if different, or verified cinema backdrop so there is zero black box
      const seed = Number(media.tmdbId) || media.title.length;
      if (media.poster_path && media.poster_path !== backdropSrc) {
        setBackdropSrc(media.poster_path);
      } else {
        setBackdropSrc(VERIFIED_CINEMA_BACKDROPS[Math.abs(seed) % VERIFIED_CINEMA_BACKDROPS.length]);
      }
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.backdrop) {
        setBackdropSrc(resolved.backdrop);
      } else if (resolved.poster) {
        setBackdropSrc(resolved.poster);
      }
    } else {
      const seed = Number(media.tmdbId) || media.title.length;
      setBackdropSrc(VERIFIED_CINEMA_BACKDROPS[Math.abs(seed) % VERIFIED_CINEMA_BACKDROPS.length]);
    }
  };

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation?.();
    playNetflixTaDumSound();
    onPlay(media);
  };

  // Top 10 Row Variant
  if (rank !== undefined) {
    return (
      <div
        className="relative flex-none w-44 sm:w-56 md:w-64 cursor-pointer group select-none py-4"
        onClick={() => handlePlay()}
      >
        <div className="flex items-end">
          {/* Giant Netflix Top 10 Number */}
          <div className="text-8xl sm:text-9xl font-black top-10-num leading-none -mr-4 sm:-mr-6 z-10 select-none transition-transform group-hover:scale-105 duration-300">
            {rank}
          </div>

          {/* Poster Card */}
          <div className="relative aspect-[2/3] w-28 sm:w-36 md:w-40 rounded-md overflow-hidden bg-neutral-900 border border-neutral-800 shadow-xl group-hover:shadow-2xl group-hover:scale-105 transition-all duration-300">
            <img
              src={posterSrc}
              alt={media.title}
              onError={handlePosterError}
              className="w-full h-full object-cover filter brightness-95 group-hover:brightness-105 transition-all"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />

            {/* Quick Play overlay on hover */}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-black shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </div>
            </div>

            {/* Top Badge */}
            {media.badge && (
              <div className="absolute top-2 right-2 bg-[#E50914] text-[9px] font-bold text-white px-1.5 py-0.5 rounded uppercase tracking-wider shadow">
                Top 10
              </div>
            )}
          </div>
        </div>

        {/* Title underneath */}
        <p className="text-xs text-neutral-300 font-semibold truncate mt-2 group-hover:text-white transition-colors pl-8">
          {media.title}
        </p>
      </div>
    );
  }

  // Standard Landscape / Carousel Card
  return (
    <div
      className="relative flex-none w-56 sm:w-64 md:w-72 cursor-pointer group select-none py-2"
    >
      {/* Primary Thumbnail */}
      <div 
        onClick={() => handlePlay()}
        className="relative aspect-video rounded-md overflow-hidden bg-neutral-900 border border-neutral-800 shadow-md group-hover:shadow-2xl transition-all duration-300 transform group-hover:scale-[1.03]"
      >
        <img
          src={backdropSrc}
          alt={media.title}
          onError={handleBackdropError}
          className="w-full h-full object-cover filter brightness-95 group-hover:brightness-105 transition-all"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />

        {/* Subtle bottom gradient for title legibility */}
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

        {/* Badge in top left corner */}
        {media.badge && (
          <div className="absolute top-2 left-2 bg-[#E50914] text-[9px] font-bold text-white px-1.5 py-0.5 rounded uppercase tracking-wider shadow">
            {media.badge}
          </div>
        )}

        {/* Media type tag in top right corner */}
        <div className="absolute top-2 right-2 bg-black/60 backdrop-blur-sm text-[9px] font-semibold text-neutral-300 px-1.5 py-0.5 rounded uppercase">
          {media.media_type === 'movie' ? 'MOVIE' : 'SERIES'}
        </div>

        {/* Hover Action Overlay Tray */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-3">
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
                className="w-8 h-8 rounded-full bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-600 text-white flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="w-4 h-4 text-emerald-400" /> : <Plus className="w-4 h-4" />}
              </button>

              {/* Like Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLike(media.id);
                }}
                className={`w-8 h-8 rounded-full bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-600 flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${
                  isLiked ? 'text-[#E50914] border-red-500' : 'text-white'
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
              className="w-8 h-8 rounded-full bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-600 text-white flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
              aria-label="More details"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          {/* Quick info row */}
          <div className="flex items-center gap-2 text-[11px] font-medium text-neutral-300">
            <span className="text-emerald-400 font-bold">{media.match_score}% Match</span>
            <span>·</span>
            <span className="border border-neutral-600 px-1 py-0.2 text-[9px] rounded">{media.age_rating}</span>
            <span>·</span>
            <span>{media.runtime}</span>
          </div>

          {/* Genres row */}
          <p className="text-[10px] text-neutral-400 truncate mt-1">
            {media.genres.join(' · ')}
          </p>
        </div>
      </div>

      {/* Title display */}
      <div className="mt-1.5 flex items-center justify-between">
        <p className="text-xs font-semibold text-neutral-200 group-hover:text-white truncate transition-colors">
          {media.title}
        </p>
        <span className="text-[10px] text-neutral-500 shrink-0 tabular-nums">
          {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}
        </span>
      </div>
    </div>
  );
};

export const MediaCard = React.memo(MediaCardComponent);
