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

const decodedPosterUrls = new Set<string>();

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
  // SweetFox uses crisp 16:9 landscape artwork across Top 10, shelf rows, search results, and browse grids
  const isLandscape = true;
  const artworkPath = media.backdrop_path || media.poster_path;
  const artworkKind = 'backdrop';
  const artworkSize = 'w1280';
  const imageSizes = layout === 'grid' ? '(min-width: 1024px) 420px, 320px' : '(min-width: 640px) 568px, 320px';
  const nextPosterSrc = artworkPath ? getOptimizedImageUrl(artworkPath, artworkSize) : '';
  const [posterSrc, setPosterSrc] = useState<string>(nextPosterSrc);
  const [attemptedLiveResolve, setAttemptedLiveResolve] = useState<boolean>(false);
  const [isImageFailed, setIsImageFailed] = useState<boolean>(!nextPosterSrc);
  const [isImageLoaded, setIsImageLoaded] = useState<boolean>(
    Boolean(nextPosterSrc && decodedPosterUrls.has(nextPosterSrc))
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
    const alreadyComplete = Boolean(
      (nextPosterSrc && decodedPosterUrls.has(nextPosterSrc)) ||
        (imgRef.current &&
          imgRef.current.complete &&
          imgRef.current.naturalWidth > 0 &&
          nextPosterSrc)
    );
    if (alreadyComplete && nextPosterSrc) {
      decodedPosterUrls.add(nextPosterSrc);
    }
    setIsImageLoaded(alreadyComplete);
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

  const containerWidthClass =
    layout === 'grid'
      ? 'w-full min-w-0'
      : rank !== undefined
        ? 'flix-top10-card flex-none w-[238px] sm:w-[284px] min-w-0'
        : layout === 'featured'
          ? 'flix-featured-card flex-none w-[300px] sm:w-[344px] min-w-0'
          : 'flex-none w-[250px] sm:w-[284px] min-w-0';

  return (
    <article
      className={`relative ${containerWidthClass} group select-none py-1 flix-butter-card`}
      onMouseEnter={scheduleCardPrewarm}
      onMouseLeave={cancelCardPrewarm}
      onFocus={scheduleCardPrewarm}
      onBlur={cancelCardPrewarm}
    >
      <div className="relative">
        {/* Top 10 carved-notch rank digit floating in top-left cutout corner */}
        {rank !== undefined && (
          <span
            className="flix-top10-rank pointer-events-none absolute -top-1 left-1.5 z-30 select-none font-extrabold leading-none tracking-tight text-[#ff476c] drop-shadow-[0_2px_10px_rgba(196,40,82,0.55)]"
            style={{ fontSize: rank >= 10 ? '20px' : '23px' }}
            aria-hidden="true"
          >
            {rank}
          </span>
        )}

        <div
          className={`media-card-frame relative w-full overflow-hidden rounded-[12px] bg-[#23151f] aspect-video ${
            rank !== undefined
              ? 'flix-top10-artwork'
              : 'border border-[#e6537a]/22'
          }`}
          style={
            rank !== undefined
              ? { clipPath: 'url(#stardusty-top10-notch)' }
              : undefined
          }
        >
          {!isImageLoaded && !isImageFailed && (
            <div className="cinema-shimmer absolute inset-0 pointer-events-none" aria-hidden="true" />
          )}

          {isImageFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#23151f] p-3 text-center">
              <Film className="h-6 w-6 text-[#d6c0ca]" aria-hidden="true" />
              <span className="line-clamp-2 text-xs font-semibold text-[#faf2f6]">{media.title}</span>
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
                srcSet={getResponsiveSrcSet(posterSrc, artworkKind)}
                sizes={imageSizes}
                alt={media.title}
                onLoad={() => {
                  if (posterSrc) decodedPosterUrls.add(posterSrc);
                  setIsImageFailed(false);
                  setIsImageLoaded(true);
                }}
                onError={handlePosterError}
                className={`h-full w-full object-cover ${
                  isLandscape && (!media.backdrop_path || media.backdrop_path === media.poster_path)
                    ? 'object-[center_20%]'
                    : ''
                } hd-thumbnail brightness-[1.03] text-transparent transition-transform duration-200 group-hover:scale-[1.04] ${
                  isImageFailed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
                loading={eager || layout === 'row' ? 'eager' : 'lazy'}
                fetchPriority={eager ? 'high' : 'auto'}
                decoding={eager || layout === 'row' ? 'sync' : 'async'}
              />
            )}
          </button>

          {bottomRibbonLabel && rank === undefined && (
            <span className="absolute left-2 top-2 z-20 max-w-[calc(100%-1rem)] truncate rounded-md border border-[#e6537a]/40 bg-[#1c1119]/88 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-md">
              {bottomRibbonLabel}
            </span>
          )}

          {render4KBadge && (
            <span className="pointer-events-none absolute left-2 top-2 z-20 rounded-md border border-[#e6537a]/40 bg-[#1c1119]/88 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#ffd7e2] backdrop-blur-md">
              4K
            </span>
          )}

          {/* Hover Overlay: subtle vignette + center Royal Crimson Play pill + top-right glass icon buttons */}
          <div
            onClick={(event) => handlePlay(event)}
            className="pointer-events-none absolute inset-0 z-30 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 bg-gradient-to-t from-[#0f090e]/65 via-transparent to-[#0f090e]/24"
          >
            <button
              type="button"
              onClick={(event) => handlePlay(event)}
              className="flix-card-play-pill absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center rounded-full border border-[#f0a5b9]/65 bg-gradient-to-br from-[#e6537a] to-[#a9264c] text-white shadow-[0_6px_22px_rgba(230,83,122,0.55)] transition-transform hover:scale-110 cursor-pointer"
              aria-label={`Play ${media.title}`}
            >
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </button>

            <div className="absolute right-2 top-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleWatchlist(media.id);
                }}
                className="grid h-8 w-8 place-items-center rounded-full border border-[#e6537a]/35 bg-[#1c1119]/88 text-white backdrop-blur-md transition-colors hover:border-[#e6537a]/70 hover:bg-[#4c243a] cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="h-3.5 w-3.5 text-[#ffd7e2]" /> : <Plus className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleLike(media.id);
                }}
                className={`grid h-8 w-8 place-items-center rounded-full border bg-[#1c1119]/88 backdrop-blur-md transition-colors cursor-pointer ${
                  isLiked
                    ? 'border-[#e6537a] text-[#ff476c]'
                    : 'border-[#e6537a]/35 text-white hover:border-[#e6537a]/70 hover:bg-[#4c243a]'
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
                className="grid h-8 w-8 place-items-center rounded-full border border-[#e6537a]/35 bg-[#1c1119]/88 text-white backdrop-blur-md transition-colors hover:border-[#e6537a]/70 hover:bg-[#4c243a] cursor-pointer"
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
                className="grid h-8 w-8 place-items-center rounded-full border border-[#e6537a]/35 bg-[#1c1119]/88 text-white backdrop-blur-md transition-colors hover:border-[#e6537a]/70 hover:bg-[#4c243a] cursor-pointer"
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
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1 bg-[#1c1119]/80"
            >
              <div
                className="h-full bg-gradient-to-r from-[#ff476c] to-[#e6537a] transition-[width] duration-200"
                style={{ width: `${Math.min(100, Math.max(2, progressPercent))}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Crisp 2-line caption under EVERY card (including Top 10) */}
      <div className={`px-0.5 pt-2.5 ${layout === 'featured' ? 'flix-featured-copy' : ''}`}>
        <button
          type="button"
          onClick={() => onMoreInfo(media)}
          className="block w-full truncate text-left text-[15px] font-semibold leading-snug text-white hover:text-[#ffd7e2] cursor-pointer transition-colors"
          title={media.title}
        >
          {media.title}
        </button>

        {layout === 'featured' ? (
          <>
            <p className="mt-0.5 truncate text-[13px] text-[#d6c0ca]">
              <span className="text-[#f5b53f]">★</span> {media.vote_average.toFixed(1)}
              {yearLabel ? ` · ${yearLabel}` : ''}
              {media.genres[0] ? ` · ${media.genres[0]}` : ''}
            </p>
            <p className="flix-featured-overview">{media.overview}</p>
          </>
        ) : rank !== undefined ? (
          <p className="mt-0.5 truncate text-[13px] text-[#d6c0ca]">
            <span className="text-[#f5b53f]">★</span> {media.vote_average.toFixed(1)}
            {yearLabel ? ` · ${yearLabel}` : ''}
            {' · HD'}
          </p>
        ) : (
          <p className="mt-0.5 truncate text-[13px] text-[#d6c0ca] tabular-nums">
            {typeof progressPercent === 'number' && progressPercent > 0 ? (
              resumeLabel ? `${resumeLabel} · ${progressPercent}% watched` : `${progressPercent}% watched`
            ) : media.isLive ? (
              `LIVE · ${media.channelGroup || media.genres[1] || media.genres[0] || 'Broadcast'}`
            ) : (
              <>
                <span className="text-[#f5b53f]">★</span> {media.vote_average.toFixed(1)}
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
