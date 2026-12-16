import React, { useState, useEffect, useRef } from 'react';
import { Play, Plus, Check, ThumbsUp, MoreHorizontal, Film, Share2 } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  resolveLiveArtworkForMedia,
  getOptimizedImageUrl,
  getResponsiveSrcSet
} from '../utils/mediaEnricher';
import { shareMedia } from '../utils/mediaSharing';
import { prewarmMediaStream } from '../utils/streamPrewarmer';
import { isComingSoonMedia } from '../utils/catalogRules';
import { isPosterReady, markPosterReady, pinLoadedPoster } from '../utils/posterPrecache';

interface MediaCardProps {
  media: MediaItem;
  rank?: number;
  layout?: 'row' | 'grid' | 'featured';
  eager?: boolean;
  show4KBadge?: boolean;
  progressPercent?: number;
  resumeLabel?: string;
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
  show4KBadge = false,
  progressPercent,
  resumeLabel,
  onPlay,
  onMoreInfo,
  isWatchlisted,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  onShare
}) => {
  const isLandscape = true;
  const artworkPath = media.backdrop_path || media.poster_path;
  const artworkKind = 'backdrop';
  const artworkSize = 'w500';
  const imageSizes = layout === 'grid' ? '(min-width: 1024px) 380px, 280px' : '(min-width: 640px) 420px, 280px';
  const nextPosterSrc = artworkPath ? getOptimizedImageUrl(artworkPath, artworkSize) : '';
  const [posterSrc, setPosterSrc] = useState<string>(nextPosterSrc);
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [isImageFailed, setIsImageFailed] = useState<boolean>(!nextPosterSrc);
  const [isImageLoaded, setIsImageLoaded] = useState<boolean>(
    Boolean(nextPosterSrc && isPosterReady(nextPosterSrc))
  );
  const imageIdentity = `${media.media_type}:${media.id}:${media.tmdbId}:${artworkPath || ''}`;
  const imageIdentityRef = useRef(imageIdentity);
  imageIdentityRef.current = imageIdentity;
  const failedUrlsRef = useRef<Set<string>>(new Set());
  const imgRef = useRef<HTMLImageElement | null>(null);
  const prewarmTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const scheduleCardPrewarm = () => {
    if (isComingSoonMedia(media)) return;
    if (prewarmTimerRef.current) globalThis.clearTimeout(prewarmTimerRef.current);
    prewarmTimerRef.current = globalThis.setTimeout(() => {
      prewarmMediaStream(media, media.initialSeason || 1, media.initialEpisode || 1);
    }, 160);
  };

  const cancelCardPrewarm = () => {
    if (prewarmTimerRef.current) {
      globalThis.clearTimeout(prewarmTimerRef.current);
      prewarmTimerRef.current = null;
    }
  };

  useEffect(() => cancelCardPrewarm, [media.id]);

  useEffect(() => {
    failedUrlsRef.current.clear();
    setPosterSrc((prev) => (prev === nextPosterSrc ? prev : nextPosterSrc));
    setAttemptedLiveResolve(false);
    setIsImageFailed(!nextPosterSrc);
    const activeCurrentSrc = imgRef.current?.currentSrc;
    const alreadyComplete = Boolean(
      (nextPosterSrc && isPosterReady(nextPosterSrc)) ||
        (activeCurrentSrc && isPosterReady(activeCurrentSrc)) ||
        (imgRef.current &&
          imgRef.current.complete &&
          imgRef.current.naturalWidth > 0 &&
          nextPosterSrc)
    );
    if (alreadyComplete) {
      const responsiveSet = getResponsiveSrcSet(nextPosterSrc, 'card');
      markPosterReady(nextPosterSrc);
      markPosterReady(activeCurrentSrc);
      pinLoadedPoster(activeCurrentSrc || nextPosterSrc, responsiveSet, imageSizes);
    }
    setIsImageLoaded(alreadyComplete);
  }, [imageIdentity, nextPosterSrc, imageSizes]);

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
          setIsImageLoaded(false);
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
      setIsImageLoaded(false);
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
          setIsImageLoaded(false);
          return;
        }
      }
    });
  };

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation?.();
    onPlay(media);
  };

  const isUpcomingTrailerOnly = isComingSoonMedia(media);
  const bottomRibbonLabel =
    media.catalogNote ||
    (isUpcomingTrailerOnly
      ? 'Official Trailer'
      : media.catalogStatus === 'new-episode'
      ? 'New Episodes'
      : '');

  const render4KBadge = show4KBadge && rank === undefined && !bottomRibbonLabel && !isUpcomingTrailerOnly;
  const yearLabel = media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4);
  const isTop10_4K = show4KBadge || media.vote_average >= 8.2;

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : rank !== undefined
        ? 'flix-top10-card flex-none w-[238px] sm:w-[284px] min-w-0'
        : 'flex-none w-[250px] sm:w-[clamp(268px,24vw,346px)] min-w-0';

  return (
    <article
      className={`relative ${containerWidthClass} group select-none py-1 flix-butter-card`}
      onMouseEnter={scheduleCardPrewarm}
      onMouseLeave={cancelCardPrewarm}
      onFocus={scheduleCardPrewarm}
      onBlur={cancelCardPrewarm}
    >
      <div className="relative">
        {/* SweetFox 37x32 dark notched rank badge top-left */}
        {rank !== undefined && (
          <span className="flix-top10-rank" aria-hidden="true">
            {rank}
          </span>
        )}

        <div
          className={`media-card-frame relative w-full overflow-hidden rounded-[12px] bg-[#0f0f0f] aspect-video ${
            rank !== undefined ? 'flix-top10-artwork' : ''
          }`}
        >
          {!isImageLoaded && !isImageFailed && (
            <div className="cinema-shimmer absolute inset-0 pointer-events-none" aria-hidden="true" />
          )}

          {isImageFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#141418] p-3 text-center">
              <Film className="h-6 w-6 text-white/45" aria-hidden="true" />
              <span className="line-clamp-2 text-xs font-semibold text-white/85">{media.title}</span>
            </div>
          )}

          <button
            type="button"
            onClick={(event) => handlePlay(event)}
            className="absolute inset-0 z-10 w-full cursor-pointer focus-visible:outline-offset-[-3px]"
            aria-label={
              isUpcomingTrailerOnly
                ? `Watch official trailer for ${media.title}`
                : `Start playback for ${media.title}`
            }
            data-testid="media-card-poster"
          >
            {posterSrc && (
              <img
                ref={imgRef}
                src={posterSrc}
                srcSet={getResponsiveSrcSet(posterSrc, 'card')}
                sizes={imageSizes}
                alt={media.title}
                onLoad={() => {
                  const loadedSrc = imgRef.current?.currentSrc || posterSrc;
                  markPosterReady(posterSrc);
                  markPosterReady(loadedSrc);
                  pinLoadedPoster(loadedSrc, getResponsiveSrcSet(posterSrc, 'card'), imageSizes);
                  setIsImageFailed(false);
                  setIsImageLoaded(true);
                }}
                onError={handlePosterError}
                className={`h-full w-full object-cover ${
                  isLandscape && (!media.backdrop_path || media.backdrop_path === media.poster_path)
                    ? 'object-[center_20%]'
                    : ''
                } hd-thumbnail brightness-[1.02] text-transparent transition-transform duration-300 group-hover:scale-[1.04] ${
                  isImageFailed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
                loading={eager ? 'eager' : 'lazy'}
                fetchPriority={eager ? 'high' : 'auto'}
                decoding={eager || isImageLoaded ? 'sync' : 'async'}
              />
            )}
          </button>

          {bottomRibbonLabel && rank === undefined && (
            <span className="absolute left-2.5 top-2.5 z-20 max-w-[calc(100%-1.25rem)] truncate rounded-md border border-white/15 bg-[#101014]/92 px-2 py-0.5 text-[10px] font-bold text-white">
              {bottomRibbonLabel}
            </span>
          )}

          {render4KBadge && (
            <span className="kino-4k-badge">4K</span>
          )}

          {/* SweetFox Hover Overlay: centered frosted circle play + top-right glass circles */}
          <div
            onClick={(event) => handlePlay(event)}
            className="pointer-events-none absolute inset-0 z-30 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 bg-gradient-to-t from-black/65 via-transparent to-black/25"
          >
            <button
              type="button"
              onClick={(event) => handlePlay(event)}
              className="kino-card-play flix-card-play-pill absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-pointer"
              aria-label={`Play ${media.title}`}
            >
              <Play className="h-[18px] w-[18px] fill-current ml-0.5" />
            </button>

            <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleWatchlist(media.id);
                }}
                className="kino-card-action cursor-pointer"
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
                className={`kino-card-action cursor-pointer ${
                  isLiked ? 'bg-white text-[#080808] border-transparent' : ''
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
                className="kino-card-action cursor-pointer"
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
                className="kino-card-action cursor-pointer"
                aria-label={`Share ${media.title}`}
                title={`Share ${media.title}`}
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {typeof progressPercent === 'number' && progressPercent > 0 && (
            <div
              data-testid="card-progress-bar"
              aria-label={`${progressPercent}% watched`}
              className="kino-progress-track"
            >
              <div
                className="kino-progress-fill transition-[width] duration-200"
                style={{ width: `${Math.min(100, Math.max(2, progressPercent))}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* SweetFox 2-line caption: white SemiBold title + muted rgba(255,255,255,0.56) meta */}
      <div className="px-0.5 pt-2.5">
        <button
          type="button"
          onClick={() => onMoreInfo(media)}
          className="block w-full truncate text-left text-[15px] sm:text-[17px] font-semibold leading-[22px] text-white cursor-pointer"
          title={media.title}
        >
          {media.title}
        </button>

        {rank !== undefined ? (
          <p className="mt-1 truncate text-[13px] sm:text-[15px] leading-[20px] text-white/56 tabular-nums">
            ★ {media.vote_average.toFixed(1)}
            {yearLabel ? ` · ${yearLabel}` : ''}
            {' · '}
            <span className={isTop10_4K ? 'font-bold text-[#e2b84a]' : 'font-bold text-white/56'}>
              {isTop10_4K ? '4K' : 'HD'}
            </span>
          </p>
        ) : (
          <p className="mt-1 truncate text-[13px] sm:text-[15px] leading-[20px] text-white/56 tabular-nums">
            {typeof progressPercent === 'number' && progressPercent > 0 ? (
              resumeLabel ? `${resumeLabel} · ${progressPercent}% watched` : `${progressPercent}% watched`
            ) : media.isLive ? (
              `LIVE · ${media.channelGroup || media.genres[1] || media.genres[0] || 'Broadcast'}`
            ) : (
              <>
                ★ {media.vote_average.toFixed(1)}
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
    prev.show4KBadge === next.show4KBadge &&
    prev.progressPercent === next.progressPercent &&
    prev.resumeLabel === next.resumeLabel &&
    prev.media.catalogStatus === next.media.catalogStatus &&
    prev.media.catalogNote === next.media.catalogNote &&
    prev.rank === next.rank &&
    prev.layout === next.layout &&
    prev.isWatchlisted === next.isWatchlisted &&
    prev.isLiked === next.isLiked
);
