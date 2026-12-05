import React, { useState, useEffect, useRef } from 'react';
import { Play, Plus, Check, ThumbsUp, MoreHorizontal, Film, Share2 } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  resolveLiveArtworkForMedia,
  getOptimizedImageUrl,
  getResponsiveSrcSet
} from '../utils/mediaEnricher';
import { shareMedia } from '../utils/mediaSharing';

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
  onShare?: (item: MediaItem) => void;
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
  onToggleLike,
  onShare
}) => {
  // SweetFox uses crisp 16:9 landscape artwork across Top 10, shelf rows, search results, and browse grids
  const isLandscape = true;
  const artworkPath = media.backdrop_path || media.poster_path;
  const artworkKind = 'backdrop';
  const artworkSize = 'w1280';
  const imageSizes =
    rank !== undefined
      ? '(max-width: 640px) 240px, 320px'
      : layout === 'featured'
        ? '(max-width: 640px) 572px, 1280px'
        : '(max-width: 640px) 280px, 420px';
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
      const candidates = [resolved.backdrop, resolved.poster];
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
  }, [nextPosterSrc, attemptedLiveResolve, imageIdentity, media, artworkSize]);

  const handlePosterError = () => {
    if (posterSrc) {
      failedUrlsRef.current.add(posterSrc);
    }
    const altOwnArtwork = media.poster_path;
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
      const candidates = [resolved.backdrop, resolved.poster];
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

  const show4KBadge = rank === undefined && !bottomRibbonLabel && media.vote_average >= 8.0;
  const yearLabel = media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4);

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : rank !== undefined
        ? 'flix-top10-card flex-none w-[238px] sm:w-[284px] min-w-0'
        : layout === 'featured'
          ? 'flix-featured-card flex-none w-[300px] sm:w-[344px] min-w-0'
          : 'flex-none w-[250px] sm:w-[284px] min-w-0';

  return (
    <article className={`relative ${containerWidthClass} group select-none py-1`}>
      <div className="relative">
        {/* SweetFox Top 10 carved-notch rank digit floating in top-left cutout corner */}
        {rank !== undefined && (
          <span
            className="flix-top10-rank pointer-events-none absolute -top-1 left-1.5 z-30 select-none font-extrabold leading-none tracking-tight text-[#e87996] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
            style={{ fontSize: rank >= 10 ? '20px' : '23px' }}
            aria-hidden="true"
          >
            {rank}
          </span>
        )}

        <div
          className={`media-card-frame relative w-full overflow-hidden rounded-xl bg-[#16060b] aspect-video ${
            rank !== undefined ? 'flix-top10-artwork' : 'border border-[#801d37]/25'
          }`}
          style={
            rank !== undefined
              ? { clipPath: 'url(#stardusty-top10-notch)' }
              : undefined
          }
        >
          {isImageFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#16060b] p-3 text-center">
              <Film className="h-6 w-6 text-[#8d727b]" aria-hidden="true" />
              <span className="line-clamp-2 text-xs font-semibold text-[#e2d4d9]">{media.title}</span>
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
                } hd-thumbnail text-transparent transition-transform duration-300 group-hover:scale-[1.04] ${
                  isImageFailed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
                loading={eager ? 'eager' : 'lazy'}
                fetchPriority={eager ? 'high' : 'auto'}
                decoding="async"
              />
            )}
          </button>

          {bottomRibbonLabel && rank === undefined && (
            <span className="absolute top-2 left-2 z-20 max-w-[calc(100%-1rem)] truncate rounded-md border border-[#d78a9e]/40 bg-[#080205]/82 px-2 py-0.5 text-[10px] font-bold text-[#f8f4f5] backdrop-blur-md">
              {bottomRibbonLabel}
            </span>
          )}

          {show4KBadge && (
            <span className="pointer-events-none absolute top-2 left-2 z-20 rounded-md border border-[#d78a9e]/55 bg-[#0c0307]/82 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#f2be7e] backdrop-blur-md">
              4K
            </span>
          )}

          {/* SweetFox Hover Overlay: subtle vignette + center Play pill + top-right icon buttons */}
          <div
            onClick={(event) => handlePlay(event)}
            className="pointer-events-none absolute inset-0 z-30 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 bg-gradient-to-t from-black/75 via-black/25 to-black/35"
          >
            <button
              type="button"
              onClick={(event) => handlePlay(event)}
              className="flix-card-play-pill absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center rounded-full text-white shadow-xl transition-transform hover:scale-110 cursor-pointer"
              aria-label={`Play ${media.title}`}
            >
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </button>

            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleWatchlist(media.id);
                }}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/20 bg-black/75 text-white backdrop-blur-md transition-colors hover:bg-[#68172e] cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleLike(media.id);
                }}
                className={`grid h-8 w-8 place-items-center rounded-full border bg-black/75 backdrop-blur-md transition-colors cursor-pointer ${
                  isLiked
                    ? 'border-[#d78a9e] text-[#d78a9e]'
                    : 'border-white/20 text-white hover:bg-[#68172e]'
                }`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onMoreInfo(media);
                }}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/20 bg-black/75 text-white backdrop-blur-md transition-colors hover:bg-[#68172e] cursor-pointer"
                aria-label="More details"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={async (event) => {
                  event.stopPropagation();
                  if (onShare) {
                    onShare(media);
                  } else {
                    await shareMedia(media);
                  }
                }}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/20 bg-black/75 text-white backdrop-blur-md transition-colors hover:bg-[#68172e] cursor-pointer"
                aria-label={`Share ${media.title}`}
                title={`Share ${media.title}`}
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SweetFox crisp 2-line caption under EVERY card (including Top 10) */}
      <div className={`px-0.5 pt-2.5 ${layout === 'featured' ? 'flix-featured-copy' : ''}`}>
        <button
          type="button"
          onClick={() => onMoreInfo(media)}
          className="block w-full truncate text-left text-[15px] font-semibold leading-snug text-[#f8f4f5] hover:text-white cursor-pointer"
          title={media.title}
        >
          {media.title}
        </button>

        {layout === 'featured' ? (
          <>
            <p className="mt-0.5 truncate text-[13px] text-[#b69da5]">
              <span className="text-[#d78a9e]">★</span> {media.vote_average.toFixed(1)}
              {yearLabel ? ` · ${yearLabel}` : ''}
              {media.genres[0] ? ` · ${media.genres[0]}` : ''}
            </p>
            <p className="flix-featured-overview">{media.overview}</p>
          </>
        ) : rank !== undefined ? (
          <p className="mt-0.5 truncate text-[13px] text-[#b69da5]">
            <span className="text-[#d78a9e]">★</span> {media.vote_average.toFixed(1)}
            {yearLabel ? ` · ${yearLabel}` : ''}
            {' · HD'}
          </p>
        ) : (
          <p className="mt-0.5 truncate text-[13px] text-[#b69da5]">
            {media.isLive ? (
              `LIVE · ${media.channelGroup || media.genres[1] || media.genres[0] || 'Broadcast'}`
            ) : (
              <>
                <span className="text-[#d78a9e]">★</span> {media.vote_average.toFixed(1)}
                {' · '}
                {media.media_type === 'tv' ? 'Series' : 'Movie'}
                {yearLabel ? ` · ${yearLabel}` : ''}
              </>
            )}
          </p>
        )}
      </div>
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
