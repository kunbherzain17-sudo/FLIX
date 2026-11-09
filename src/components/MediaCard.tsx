import React, { useState, useEffect } from 'react';
import { Play, Plus, Check, ThumbsUp, ChevronDown } from 'lucide-react';
import { MediaItem } from '../types/media';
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
    getOptimizedImageUrl(media.poster_path, 'w300')
  );
  const [backdropSrc, setBackdropSrc] = useState<string>(() =>
    getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w500')
  );
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [isImageLoaded, setIsImageLoaded] = useState<boolean>(false);

  useEffect(() => {
    setPosterSrc(getOptimizedImageUrl(media.poster_path, 'w300'));
    setBackdropSrc(getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w500'));
    setAttemptedLiveResolve(false);
    setIsImageLoaded(false);
  }, [media.id, media.poster_path, media.backdrop_path]);

  const handlePosterError = async () => {
    const seed = Number(media.tmdbId) || media.title.length;
    const fallbackUrl = getOptimizedImageUrl(
      VERIFIED_CINEMA_POSTERS[Math.abs(seed) % VERIFIED_CINEMA_POSTERS.length],
      'w300'
    );
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      setPosterSrc(fallbackUrl);
      setIsImageLoaded(true);
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.poster) setPosterSrc(getOptimizedImageUrl(resolved.poster, 'w300'));
    } else {
      setPosterSrc(fallbackUrl);
      setIsImageLoaded(true);
    }
  };

  const handleBackdropError = async () => {
    const seed = Number(media.tmdbId) || media.title.length;
    const fallbackUrl = getOptimizedImageUrl(
      VERIFIED_CINEMA_BACKDROPS[Math.abs(seed) % VERIFIED_CINEMA_BACKDROPS.length],
      'w500'
    );
    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      const posterFallback = media.poster_path
        ? getOptimizedImageUrl(media.poster_path, 'w500')
        : '';
      if (posterFallback && posterFallback !== backdropSrc) {
        setBackdropSrc(posterFallback);
      } else {
        setBackdropSrc(fallbackUrl);
      }
      setIsImageLoaded(true);
      const resolved = await resolveLiveArtworkForMedia(media);
      if (resolved.backdrop) {
        setBackdropSrc(getOptimizedImageUrl(resolved.backdrop, 'w500'));
      } else if (resolved.poster) {
        setBackdropSrc(getOptimizedImageUrl(resolved.poster, 'w500'));
      }
    } else {
      setBackdropSrc(fallbackUrl);
      setIsImageLoaded(true);
    }
  };

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation?.();
    onPlay(media);
  };

  const showTop10CornerBadge = (media.match_score || 0) >= 98 && media.catalogStatus !== 'coming-soon';
  const bottomRibbonLabel =
    media.catalogNote ||
    (media.catalogStatus === 'coming-soon'
      ? 'Coming Soon'
      : media.catalogStatus === 'new-episode'
      ? 'New Episodes'
      : (media.match_score || 0) >= 97
      ? 'Recently Added'
      : '');

  // Top Ranked Row Variant with Giant Outlined Numerals + 2:3 Poster
  if (rank !== undefined) {
    return (
      <div
        className="relative flex-none w-36 sm:w-44 md:w-52 min-w-0 cursor-pointer group select-none py-1.5 sm:py-2 hover:z-20"
        onClick={() => handlePlay()}
      >
        <div className="flex items-end justify-end relative">
          {/* Giant Outlined Rank Numeral */}
          <div className="text-[5.5rem] sm:text-[7.5rem] md:text-[9rem] font-normal top-10-num leading-none -mr-3 sm:-mr-4 z-10 select-none shrink-0">
            {rank}
          </div>

          {/* 2:3 Poster Card */}
          <div className="media-card-frame relative aspect-[2/3] w-24 sm:w-28 md:w-32 rounded-[4px] overflow-hidden border shadow-lg shrink-0">
            {!isImageLoaded && <div className="absolute inset-0 cinema-shimmer pointer-events-none" />}
            <img
              src={posterSrc}
              alt={media.title}
              onLoad={() => setIsImageLoaded(true)}
              onError={handlePosterError}
              className="relative z-10 w-full h-full object-cover hd-thumbnail text-transparent"
              loading={rank <= 6 ? 'eager' : 'lazy'}
              decoding="async"
            />

            {/* Bottom Recently Added Ribbon */}
            <div className="absolute bottom-0 inset-x-0 z-20 flex justify-center pointer-events-none">
              <span className="bg-[#E50914] text-white text-[8px] sm:text-[9px] font-bold tracking-wide px-2 py-0.5 rounded-t-[2px] shadow">
                Recently Added
              </span>
            </div>

            {/* Hidden/accessible title for screen readers & tests */}
            <span className="sr-only">{media.title}</span>

            {/* Quick Play overlay on hover */}
            <div className="absolute inset-0 z-20 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-black shadow-lg">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 1:1 Netflix Landscape 16:9 Card:
  // - Mobile shows 2.2+ cards per row (w-[43vw] max-w-[185px]) instead of 1.5 cards
  // - Desktop shows 5 full cards + peek of 6th card (sm:w-[205px] md:w-[225px] lg:w-[240px] xl:w-[255px])
  // - No external text/year footer underneath the card
  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : 'flex-none w-[43vw] max-w-[185px] sm:w-[205px] sm:max-w-none md:w-[225px] lg:w-[240px] xl:w-[255px] min-w-0';

  return (
    <div
      className={`relative ${containerWidthClass} cursor-pointer group select-none py-0.5 sm:py-1 hover:z-20`}
    >
      {/* Primary 16:9 Thumbnail Box with Authentic 4px Radius */}
      <div
        onClick={() => handlePlay()}
        className="media-card-frame relative aspect-video w-full rounded-[4px] overflow-hidden border shadow-md sm:group-hover:scale-[1.04]"
      >
        {!isImageLoaded && <div className="absolute inset-0 cinema-shimmer pointer-events-none" />}
        <img
          src={backdropSrc}
          alt={media.title}
          onLoad={() => setIsImageLoaded(true)}
          onError={handleBackdropError}
          className="relative z-10 w-full h-full object-cover hd-thumbnail text-transparent"
          loading="lazy"
          decoding="async"
        />

        {/* Rich bottom cinema vignette for embedded artwork title legibility */}
        <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/40 to-transparent pointer-events-none z-10" />

        {/* Netflix Top-Right Stacked "TOP 10" Corner Badge on Top-Rated Titles */}
        {showTop10CornerBadge && (
          <div className="absolute top-0 right-2 z-20 bg-[#E50914] text-white px-1.5 py-0.5 rounded-b-[2px] shadow-md flex flex-col items-center leading-none pointer-events-none">
            <span className="text-[7px] font-extrabold tracking-tighter uppercase">TOP</span>
            <span className="text-[11px] font-black tracking-tight">10</span>
          </div>
        )}

        {/* Embedded Cinema Title Treatment Inside Bottom-Left of Artwork (1:1 Netflix Card Look) */}
        <div
          className={`absolute inset-x-2.5 ${
            bottomRibbonLabel ? 'bottom-5 sm:bottom-6' : 'bottom-2 sm:bottom-2.5'
          } z-20 pointer-events-none group-hover:opacity-0 transition-opacity duration-150`}
        >
          <p className="flix-display text-white text-sm sm:text-base md:text-[18px] leading-[1.05] tracking-[0.03em] uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] line-clamp-2">
            {media.title}
          </p>
        </div>

        {/* Centered Bottom Red Pill Badge ("Recently Added" / "New Episodes" / "Coming Soon") */}
        {bottomRibbonLabel && (
          <div className="absolute bottom-0 inset-x-0 z-20 flex justify-center pointer-events-none group-hover:opacity-0 transition-opacity duration-150">
            <span className="bg-[#E50914] text-white text-[8px] sm:text-[9px] font-bold tracking-wide px-2.5 py-0.5 rounded-t-[3px] shadow whitespace-nowrap max-w-[92%] truncate">
              {bottomRibbonLabel}
            </span>
          </div>
        )}

        {/* Hover Action Overlay Tray (#181818 dark gradient) */}
        <div className="absolute inset-0 z-20 bg-gradient-to-t from-[#181818] via-[#181818]/85 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex flex-col justify-end p-2 sm:p-3">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5">
              {/* Play Button */}
              <button
                onClick={(e) => handlePlay(e)}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-white/85 text-black flex items-center justify-center shadow-lg transition-transform hover:scale-105 cursor-pointer"
                aria-label="Play title"
              >
                <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ml-0.5" />
              </button>

              {/* Add to Watchlist */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWatchlist(media.id);
                }}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#2a2a2a]/90 hover:bg-[#2a2a2a] border-2 border-white/50 hover:border-white text-white flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? (
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#46d369]" />
                ) : (
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                )}
              </button>

              {/* Like Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLike(media.id);
                }}
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#2a2a2a]/90 hover:bg-[#2a2a2a] border-2 flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${
                  isLiked ? 'text-[#E50914] border-[#E50914]' : 'text-white border-white/50 hover:border-white'
                }`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Expand / Details Button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onMoreInfo(media);
              }}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#2a2a2a]/90 hover:bg-[#2a2a2a] border-2 border-white/50 hover:border-white text-white flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
              aria-label="More details"
            >
              <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>

          <p className="text-[11px] sm:text-xs font-bold text-white truncate mb-0.5">
            {media.title}
          </p>

          {/* Maturity Box + Runtime + 1080p HD */}
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#e5e5e5] tabular-nums min-w-0">
            <span className="border border-white/40 px-1 py-0.1 text-[9px] leading-tight text-[#dcdcdc] shrink-0">
              {media.age_rating}
            </span>
            <span className="truncate text-[#b3b3b3] min-w-0">{media.runtime}</span>
            <span className="border border-white/40 rounded-[2px] px-1 text-[8px] leading-tight text-[#dcdcdc] shrink-0">
              1080p HD
            </span>
          </div>

          {/* Middle-Dot Separated Genres */}
          <p className="text-[10px] text-[#b3b3b3] truncate mt-0.5 font-medium">
            {media.genres.slice(0, 3).join(' · ')}
          </p>
        </div>
      </div>
    </div>
  );
};

export const MediaCard = React.memo(
  MediaCardComponent,
  (prev, next) =>
    prev.media.id === next.media.id &&
    prev.media.poster_path === next.media.poster_path &&
    prev.media.backdrop_path === next.media.backdrop_path &&
    prev.media.catalogStatus === next.media.catalogStatus &&
    prev.media.catalogNote === next.media.catalogNote &&
    prev.rank === next.rank &&
    prev.layout === next.layout &&
    prev.isWatchlisted === next.isWatchlisted &&
    prev.isLiked === next.isLiked
);
