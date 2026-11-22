import React, { useState, useEffect, useRef } from 'react';
import { Play, Plus, Check, ThumbsUp, ChevronDown, Film } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  resolveLiveArtworkForMedia,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  VERIFIED_CINEMA_POSTERS,
  VERIFIED_CINEMA_BACKDROPS
} from '../utils/mediaEnricher';

interface MediaCardProps {
  media: MediaItem;
  rank?: number;
  layout?: 'row' | 'grid' | 'featured';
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
  const isLandscape = layout !== 'grid' && rank === undefined;
  const artworkPath = isLandscape
    ? media.backdrop_path || media.poster_path
    : media.poster_path || media.backdrop_path;
  const artworkKind = isLandscape ? 'backdrop' : 'poster';
  const artworkSize = 'w500';
  const artworkSizes =
    rank !== undefined
      ? '80px'
      : layout === 'grid'
        ? '(min-resolution: 2dppx) 220px, (max-width: 767px) 45vw, 20vw'
        : layout === 'featured'
          ? '(min-resolution: 2dppx) 320px, (max-width: 767px) 286px, 316px'
          : '(min-resolution: 2dppx) 260px, (max-width: 767px) 200px, 220px';
  const artworkFallbacks = isLandscape ? VERIFIED_CINEMA_BACKDROPS : VERIFIED_CINEMA_POSTERS;
  const nextPosterSrc = getOptimizedImageUrl(artworkPath, artworkSize);
  const [posterSrc, setPosterSrc] = useState<string>(nextPosterSrc);
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [fallbackAttempts, setFallbackAttempts] = useState<number>(0);
  const [isImageFailed, setIsImageFailed] = useState<boolean>(false);
  const imageIdentity = `${media.id}:${artworkPath || ''}`;
  const imageIdentityRef = useRef(imageIdentity);
  imageIdentityRef.current = imageIdentity;

  useEffect(() => {
    setPosterSrc((prev) => (prev === nextPosterSrc ? prev : nextPosterSrc));
    setAttemptedLiveResolve(false);
    setFallbackAttempts(0);
    setIsImageFailed(false);
  }, [media.id, nextPosterSrc]);

  const handlePosterError = () => {
    const seed = Number(media.tmdbId) || media.title.length;
    const firstFallbackIndex = Math.abs(seed) % artworkFallbacks.length;

    if (!attemptedLiveResolve) {
      setAttemptedLiveResolve(true);
      setFallbackAttempts(1);
      setPosterSrc(getOptimizedImageUrl(artworkFallbacks[firstFallbackIndex], artworkSize));
      const requestIdentity = imageIdentity;
      void resolveLiveArtworkForMedia(media).then((resolved) => {
        const resolvedArtwork = isLandscape ? resolved.backdrop || resolved.poster : resolved.poster || resolved.backdrop;
        if (imageIdentityRef.current === requestIdentity && resolvedArtwork) {
          setPosterSrc(getOptimizedImageUrl(resolvedArtwork, artworkSize));
        }
      });
      return;
    }

    if (fallbackAttempts >= artworkFallbacks.length) {
      setIsImageFailed(true);
      return;
    }

    const nextFallbackIndex = (firstFallbackIndex + fallbackAttempts) % artworkFallbacks.length;
    setFallbackAttempts((attempts) => attempts + 1);
    setPosterSrc(getOptimizedImageUrl(artworkFallbacks[nextFallbackIndex], artworkSize));
  };

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation?.();
    onPlay(media);
  };

  const bottomRibbonLabel =
    media.catalogNote ||
    (media.catalogStatus === 'coming-soon'
      ? 'Coming Soon'
      : media.catalogStatus === 'new-episode'
      ? 'New Episodes'
      : '');

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : rank !== undefined
        ? 'flix-top10-card flex-none w-[96px] min-w-0'
        : layout === 'featured'
          ? 'flix-featured-card flex-none w-[316px] min-w-0'
        : 'flex-none w-[200px] min-w-0';
  return (
    <article className={`relative ${containerWidthClass} group select-none py-1`}>
      {rank !== undefined && (
        <span className="flix-top10-rank" aria-hidden="true">
          {rank}
        </span>
      )}
      <div
        className={`media-card-frame relative w-full overflow-hidden rounded-[4px] border bg-[#0f131b] shadow-md ${
          rank !== undefined
            ? 'flix-top10-artwork aspect-[2/3]'
            : isLandscape
              ? 'aspect-video'
              : 'aspect-[2/3]'
        }`}
      >
        {isImageFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0f131b] p-3 text-center">
            <Film className="h-6 w-6 text-[#8a8a98]" aria-hidden="true" />
            <span className="line-clamp-2 text-xs font-semibold text-[#c9c8d6]">{media.title}</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => onMoreInfo(media)}
          className="absolute inset-0 z-10 w-full cursor-pointer focus-visible:outline-offset-[-3px]"
          aria-label={`More details about ${media.title}`}
        >
          <img
            src={posterSrc}
            srcSet={getResponsiveSrcSet(posterSrc, artworkKind)}
            sizes={artworkSizes}
            alt={media.title}
            onLoad={() => {
              setIsImageFailed(false);
            }}
            onError={handlePosterError}
            className={`h-full w-full object-cover hd-thumbnail text-transparent transition-transform duration-300 group-hover:scale-[1.03] ${
              isImageFailed ? 'hidden' : 'opacity-100'
            }`}
            loading={layout === 'grid' ? 'lazy' : 'eager'}
            decoding="async"
          />
        </button>

        {bottomRibbonLabel && (
          <span className="absolute bottom-2 left-2 z-20 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur">
            {bottomRibbonLabel}
          </span>
        )}

        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center gap-2 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            onClick={(event) => handlePlay(event)}
            className="grid h-10 w-10 place-items-center rounded-full bg-white text-slate-950 shadow-lg transition-transform hover:scale-105"
            aria-label={`Play ${media.title}`}
          >
            <Play className="h-4 w-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleWatchlist(media.id);
            }}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/50 bg-slate-950/75 text-white transition-colors hover:bg-slate-800"
            aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
          >
            {isWatchlisted ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleLike(media.id);
            }}
            className={`grid h-10 w-10 place-items-center rounded-full border bg-slate-950/75 transition-colors ${
              isLiked ? 'border-indigo-200 text-indigo-200' : 'border-white/50 text-white hover:bg-slate-800'
            }`}
            aria-label={isLiked ? 'Liked' : 'Like'}
          >
            <ThumbsUp className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onMoreInfo(media);
            }}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/50 bg-slate-950/75 text-white transition-colors hover:bg-slate-800"
            aria-label="More details"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      {rank === undefined && (
      <div className={`px-0.5 pt-2 ${layout === 'featured' ? 'flix-featured-copy' : ''}`}>
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onMoreInfo(media)}
            className={`min-w-0 truncate text-left font-semibold text-[#f0f2f7] hover:text-white ${
              isLandscape ? 'text-sm' : 'text-[14px]'
            }`}
            title={media.title}
          >
            {media.title}
          </button>
          <span className="flex shrink-0 items-center gap-1 text-xs text-[#c9c8d6]">
            {layout === 'featured' && (
              <>
                <span>{media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span aria-hidden="true">★</span>
            {media.vote_average.toFixed(1)}
          </span>
        </div>
        {layout !== 'featured' && (
          <p className="mt-1 truncate text-[13px] leading-5 text-[#a5a5b0]">
            {media.isLive
              ? `LIVE · ${media.channelGroup || media.genres[1] || media.genres[0] || 'Broadcast'}`
              : (
                <>
                  {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}
                  {media.genres.length > 0 ? ` · ${media.genres[0]}` : ''}
                </>
              )}
          </p>
        )}
        {layout === 'featured' && (
          <p className="flix-featured-overview">{media.overview}</p>
        )}
      </div>
      )}
    </article>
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
