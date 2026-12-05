import React, { useState, useEffect } from 'react';
import { Play, Pause, Info, Plus, Check, ChevronLeft, ChevronRight, Share2 } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  resolveLiveArtworkForMedia
} from '../utils/mediaEnricher';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { haFetch } from '../ha/failoverNetwork';
import { shareMedia } from '../utils/mediaSharing';

interface HeroBannerProps {
  media: MediaItem | null;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  onNext: () => void;
  onPrev: () => void;
  heroIndex: number;
  heroCount: number;
  onSelectHeroIndex: (index: number) => void;
  showCarouselIndicators: boolean;
  isAutoAdvancePaused: boolean;
  onToggleAutoAdvance: () => void;
  isWatchlisted: boolean;
  onToggleWatchlist: (id: number | string) => void;
  onShare?: (item: MediaItem) => void;
}

export const HeroBannerComponent: React.FC<HeroBannerProps> = ({
  media,
  onPlay,
  onMoreInfo,
  onNext,
  onPrev,
  heroIndex,
  heroCount,
  onSelectHeroIndex,
  showCarouselIndicators,
  isAutoAdvancePaused,
  onToggleAutoAdvance,
  isWatchlisted,
  onToggleWatchlist,
  onShare
}) => {
  const [heroSrc, setHeroSrc] = useState<string>('');
  const [heroLogoSrc, setHeroLogoSrc] = useState<string>('');
  const [heroFailed, setHeroFailed] = useState<boolean>(false);
  const [attemptedHeroResolve, setAttemptedHeroResolve] = useState<boolean>(false);

  useEffect(() => {
    if (!media) return;
    const initial = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
    setHeroSrc(initial);
    setHeroLogoSrc('');
    setHeroFailed(!initial);
    setAttemptedHeroResolve(false);

    if (!Number.isSafeInteger(media.tmdbId) || media.tmdbId <= 0 || media.tmdbId >= 90000000) {
      return;
    }

    const controller = new AbortController();
    haFetch(endpointRegistry.resolveApiUrl(`${API_PATHS.titleLogo}?type=${media.media_type}&id=${media.tmdbId}`), {
      signal: controller.signal
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Title logo request failed with HTTP ${response.status}`);
        }
        const data: unknown = await response.json();
        if (
          !data ||
          typeof data !== 'object' ||
          !('logo_path' in data) ||
          (typeof data.logo_path !== 'string' && data.logo_path !== null) ||
          (typeof data.logo_path === 'string' &&
            !/^\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(data.logo_path))
        ) {
          throw new Error('Title logo response was invalid.');
        }
        return data.logo_path;
      })
      .then((logoPath) => {
        if (logoPath && !controller.signal.aborted) {
          setHeroLogoSrc(getOptimizedImageUrl(logoPath, 'original'));
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Stardusty title logo unavailable; using the title text instead.', error);
        }
      });

    return () => controller.abort();
  }, [media?.id, media?.tmdbId, media?.media_type, media?.backdrop_path, media?.poster_path]);

  const handlePlayClick = () => {
    if (media) {
      onPlay(media);
    }
  };

  if (!media) {
    return <div className="flix-hero w-full bg-black" aria-busy="true" />;
  }

  return (
    <section className="flix-hero relative w-full overflow-hidden select-none bg-black">
      <div className="absolute inset-0 z-0">
        {!heroFailed && (heroSrc || media.backdrop_path || media.poster_path) && (
          <img
            key={`${media.id}:${heroSrc}`}
            src={heroSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original')}
            srcSet={getResponsiveSrcSet(
              heroSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original'),
              'hero'
            )}
            sizes="(min-width: 1024px) 3840px, 100vw"
            alt={media.title}
            fetchPriority="high"
            decoding="async"
            onLoad={() => setHeroFailed(false)}
            onError={() => {
              const posterFallback = media.poster_path
                ? getOptimizedImageUrl(media.poster_path, 'original')
                : '';
              if (posterFallback && heroSrc !== posterFallback) {
                setHeroSrc(posterFallback);
                return;
              }
              if (!attemptedHeroResolve) {
                setAttemptedHeroResolve(true);
                void resolveLiveArtworkForMedia(media).then((resolved) => {
                  const candidate = resolved.backdrop || resolved.poster;
                  const resolvedUrl = candidate ? getOptimizedImageUrl(candidate, 'original') : '';
                  if (resolvedUrl && resolvedUrl !== heroSrc) {
                    setHeroSrc(resolvedUrl);
                    setHeroFailed(false);
                  } else {
                    setHeroFailed(true);
                  }
                });
                return;
              }
              setHeroFailed(true);
            }}
            className="relative z-10 h-full w-full object-cover object-center hd-thumbnail text-transparent"
          />
        )}

        {/* Cinematic obsidian + warm burgundy atmospheric vignettes */}
        <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#060103] via-[#0a0205]/65 to-transparent md:w-[75%]" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[360px] bg-gradient-to-t from-black via-black/82 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-32 bg-gradient-to-b from-black/75 to-transparent" />
      </div>

      <div className="flix-hero-content flix-page-gutter relative z-20 flex h-full flex-col justify-end">
        <div className="flix-hero-copy">
          <h1 className="flix-hero-title flix-display line-clamp-2 text-[#f8f4f5] drop-shadow-[0_6px_28px_rgba(0,0,0,0.92)]">
            {heroLogoSrc ? (
              <img
                src={heroLogoSrc}
                alt={media.title}
                decoding="async"
                onError={() => {
                  console.warn(`Stardusty title logo failed to load for "${media.title}".`);
                  setHeroLogoSrc('');
                }}
              />
            ) : (
              media.title
            )}
          </h1>

          <div className="flix-hero-actions">
            <div className="flix-hero-button-row">
              <button
                onClick={handlePlayClick}
                data-testid="hero-play-button"
                className="flix-hero-play flex items-center justify-center gap-2.5 rounded-full text-base sm:text-[18px] font-semibold transition-all focus:outline-none cursor-pointer"
                aria-label={`Play ${media.title}`}
              >
                <Play className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" />
                <span>Play</span>
              </button>

              <button
                onClick={() => onMoreInfo(media)}
                className="flix-hero-info flex items-center justify-center gap-2 rounded-full text-base sm:text-[18px] font-semibold text-white transition-all cursor-pointer"
                aria-label={`More information about ${media.title}`}
              >
                <Info className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
                <span>Info</span>
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="flix-hero-list grid h-12 w-12 shrink-0 place-items-center rounded-full text-white transition-all cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                title={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? (
                  <Check className="h-[18px] w-[18px] text-[#d78a9e]" />
                ) : (
                  <Plus className="h-[18px] w-[18px]" />
                )}
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (onShare) {
                    onShare(media);
                  } else {
                    await shareMedia(media);
                  }
                }}
                className="flix-hero-list grid h-12 w-12 shrink-0 place-items-center rounded-full text-white transition-all cursor-pointer"
                aria-label={`Share ${media.title}`}
                title={`Share ${media.title} with friends`}
              >
                <Share2 className="h-[18px] w-[18px]" />
              </button>
            </div>

            {showCarouselIndicators && heroCount > 1 ? (
              <div className="flix-hero-carousel-controls">
                <div className="flix-hero-segments" role="group" aria-label="Featured titles">
                  {Array.from({ length: heroCount }, (_, index) => (
                    <button
                      key={index}
                      type="button"
                      className="flix-hero-segment"
                      aria-label={`Show featured title ${index + 1}`}
                      aria-current={index === heroIndex % heroCount ? 'true' : undefined}
                      onClick={() => onSelectHeroIndex(index)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="flix-hero-autoplay-toggle"
                  data-testid="hero-autoplay-toggle"
                  aria-label={isAutoAdvancePaused ? 'Resume featured titles' : 'Pause featured titles'}
                  aria-pressed={isAutoAdvancePaused}
                  title={isAutoAdvancePaused ? 'Resume featured titles' : 'Pause featured titles'}
                  onClick={onToggleAutoAdvance}
                >
                  {isAutoAdvancePaused ? (
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                  ) : (
                    <Pause className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            ) : !showCarouselIndicators ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={onPrev}
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#801d37]/50 bg-[#16060b]/80 text-white backdrop-blur-md hover:bg-[#3a0c1a] cursor-pointer"
                  aria-label="Previous featured title"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={onNext}
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#801d37]/50 bg-[#16060b]/80 text-white backdrop-blur-md hover:bg-[#3a0c1a] cursor-pointer"
                  aria-label="Next featured title"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
};

export const HeroBanner = React.memo(HeroBannerComponent);
