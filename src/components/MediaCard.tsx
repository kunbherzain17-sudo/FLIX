import React, { useState, useEffect, useRef } from 'react';
import { Play, Plus, Check, ThumbsUp, ChevronDown, Film } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  resolveLiveArtworkForMedia,
  getOptimizedImageUrl,
  getResponsiveSrcSet
} from '../utils/mediaEnricher';

interface MediaCardProps {
  media: MediaItem;
  rank?: number;
  layout?: 'row' | 'grid' | 'featured';
  eager?: boolean;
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
  eager = false,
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
  const artworkSize = isLandscape ? 'w1280' : 'w780';
  const imageSizes =
    rank !== undefined
      ? '160px'
      : layout === 'row'
        ? '(max-width: 640px) 360px, 780px'
        : layout === 'featured'
          ? '(max-width: 640px) 572px, 1280px'
          : '(max-width: 640px) 50vw, 480px';
  const nextPosterSrc = artworkPath ? getOptimizedImageUrl(artworkPath, artworkSize) : '';
  const [posterSrc, setPosterSrc] = useState<string>(nextPosterSrc);
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [isImageFailed, setIsImageFailed] = useState<boolean>(!nextPosterSrc);
  const imageIdentity = `${media.media_type}:${media.id}:${media.tmdbId}:${artworkPath || ''}`;
  const imageIdentityRef = useRef(imageIdentity);
  imageIdentityRef.current = imageIdentity;
  const failedUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    failedUrlsRef.current.clear();
    setPosterSrc((prev) => (prev === nextPosterSrc ? prev : nextPosterSrc));
    setAttemptedLiveResolve(false);
    setIsImageFailed(!nextPosterSrc);
  }, [imageIdentity, nextPosterSrc]);

  useEffect(() => {
    if (nextPosterSrc || attemptedLiveResolve) return;
    setAttemptedLiveResolve(true);
    const requestIdentity = imageIdentity;
    void resolveLiveArtworkForMedia(media).then((resolved) => {
      const candidates = isLandscape
        ? [resolved.backdrop, resolved.poster]
        : [resolved.poster, resolved.backdrop];
      for (const art of candidates) {
        if (!art) continue;
        const candidateUrl = getOptimizedImageUrl(art, artworkSize);
        if (
          imageIdentityRef.current === requestIdentity &&
          candidateUrl &&
          !failedUrlsRef.current.has(candidateUrl)
        ) {
          setPosterSrc(candidateUrl);
          setIsImageFailed(false);
          return;
        }
      }
    });
  }, [nextPosterSrc, attemptedLiveResolve, imageIdentity, media, isLandscape, artworkSize]);

  const handlePosterError = () => {
    if (posterSrc) {
      failedUrlsRef.current.add(posterSrc);
    }
    const altOwnArtwork = isLandscape ? media.poster_path : media.backdrop_path;
    const altOwnUrl =
      altOwnArtwork && altOwnArtwork !== artworkPath
        ? getOptimizedImageUrl(altOwnArtwork, artworkSize)
        : '';
    if (altOwnUrl && altOwnUrl !== posterSrc && !failedUrlsRef.current.has(altOwnUrl)) {
      setPosterSrc(altOwnUrl);
      setIsImageFailed(false);
      return;
    }

    setIsImageFailed(true);
    if (attemptedLiveResolve) return;

    setAttemptedLiveResolve(true);
    const requestIdentity = imageIdentity;
    void resolveLiveArtworkForMedia(media).then((resolved) => {
      const candidates = isLandscape
        ? [resolved.backdrop, resolved.poster]
        : [resolved.poster, resolved.backdrop];
      for (const art of candidates) {
        if (!art) continue;
        const candidateUrl = getOptimizedImageUrl(art, artworkSize);
        if (
          imageIdentityRef.current === requestIdentity &&
          candidateUrl &&
          candidateUrl !== nextPosterSrc &&
          !failedUrlsRef.current.has(candidateUrl)
        ) {
          setPosterSrc(candidateUrl);
          setIsImageFailed(false);
          return;
        }
      }
    });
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
          onClick={(event) => handlePlay(event)}
          className="absolute inset-0 z-10 w-full cursor-pointer focus-visible:outline-offset-[-3px]"
          aria-label={`Start playback for ${media.title}`}
          data-testid="media-card-poster"
        >
          {posterSrc && (
            <img
              src={posterSrc}
              srcSet={getResponsiveSrcSet(posterSrc, artworkKind)}
              sizes={imageSizes}
              alt={media.title}
              onLoad={() => {
                setIsImageFailed(false);
              }}
              onError={handlePosterError}
              className={`h-full w-full object-cover ${
                isLandscape && (!media.backdrop_path || media.backdrop_path === media.poster_path)
                  ? 'object-[center_20%]'
                  : ''
              } hd-thumbnail text-transparent transition-transform duration-300 group-hover:scale-[1.03] ${
                isImageFailed ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
              loading={eager ? 'eager' : 'lazy'}
              fetchPriority={eager ? 'high' : 'auto'}
              decoding="async"
            />
          )}
        </button>

        {bottomRibbonLabel && (
          <span className="absolute bottom-2 left-2 z-20 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur">
            {bottomRibbonLabel}
          </span>
        )}

        <div
          onClick={(event) => handlePlay(event)}
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center gap-2 bg-black/45 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
        >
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
    prev.media.media_type === next.media.media_type &&
    prev.media.tmdbId === next.media.tmdbId &&
    prev.media.title === next.media.title &&
    prev.media.poster_path === next.media.poster_path &&
    prev.media.backdrop_path === next.media.backdrop_path &&
    prev.eager === next.eager &&
    prev.media.catalogStatus === next.media.catalogStatus &&
    prev.media.catalogNote === next.media.catalogNote &&
    prev.rank === next.rank &&
    prev.layout === next.layout &&
    prev.isWatchlisted === next.isWatchlisted &&
    prev.isLiked === next.isLiked
);
