import React, { useState, useEffect } from 'react';
import { Play, Pause, Info } from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  resolveLiveArtworkForMedia
} from '../utils/mediaEnricher';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { haFetch } from '../ha/failoverNetwork';
import { prewarmMediaStream } from '../utils/streamPrewarmer';
import { isComingSoonMedia } from '../utils/catalogRules';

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
  is4KMode?: boolean;
}

export const HeroBannerComponent: React.FC<HeroBannerProps> = ({
  media,
  onPlay,
  onMoreInfo,
  heroIndex,
  heroCount,
  onSelectHeroIndex,
  showCarouselIndicators,
  isAutoAdvancePaused,
  onToggleAutoAdvance,
  is4KMode = false
}) => {
  const [heroSrc, setHeroSrc] = useState<string>('');
  const [heroLogoSrc, setHeroLogoSrc] = useState<string>('');
  const [heroLogoLoaded, setHeroLogoLoaded] = useState<boolean>(false);
  const [heroFailed, setHeroFailed] = useState<boolean>(false);
  const [attemptedHeroResolve, setAttemptedHeroResolve] = useState<boolean>(false);

  useEffect(() => {
    if (!media) return;
    const initial = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
    setHeroSrc(initial);
    setHeroLogoSrc('');
    setHeroLogoLoaded(false);
    setHeroFailed(!initial);
    setAttemptedHeroResolve(false);

    if (!Number.isSafeInteger(media.tmdbId) || media.tmdbId <= 0 || media.tmdbId >= 90000000) {
      return;
    }

    const controller = new AbortController();
    haFetch(endpointRegistry.resolveApiUrl(`${API_PATHS.titleLogo}?type=${media.media_type}&id=${media.tmdbId}`), {
      signal: controller.signal,
      timeoutMs: 7000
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

    const warmTimer = globalThis.setTimeout(() => {
      if (!controller.signal.aborted) {
        prewarmMediaStream(media, media.initialSeason || 1, media.initialEpisode || 1);
      }
    }, 300);

    return () => {
      globalThis.clearTimeout(warmTimer);
      controller.abort();
    };
  }, [media?.id, media?.tmdbId, media?.media_type, media?.backdrop_path, media?.poster_path]);

  const handlePlayClick = () => {
    if (media) {
      onPlay(media);
    }
  };

  if (!media) {
    return <div className="flix-hero kh w-full bg-[#070707]" aria-busy="true" />;
  }

  const isUpcomingTrailerOnly = isComingSoonMedia(media);

  return (
    <section className="flix-hero kh relative w-full overflow-hidden select-none bg-[#070707]">
      {/* Backdrop Artwork */}
      <div className="kh-media absolute inset-0 z-0">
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

        <div className="kh-scrim pointer-events-none z-10" />
        <div className="kh-fade pointer-events-none" />
      </div>

      {/* Centered Logo/Title + Dual Play/Info Buttons (SweetFox kh-content 1:1) */}
      <div className="flix-hero-content kh-content">
        <h1 className="flix-hero-title" aria-label={media.title}>
          {heroLogoSrc && (
            <img
              src={heroLogoSrc}
              alt=""
              aria-hidden="true"
              decoding="async"
              onLoad={() => setHeroLogoLoaded(true)}
              onError={() => {
                console.warn(`Stardusty title logo failed to load for "${media.title}".`);
                setHeroLogoSrc('');
                setHeroLogoLoaded(false);
              }}
              className={heroLogoLoaded ? 'is-loaded' : 'is-loading'}
            />
          )}
          {(!heroLogoSrc || !heroLogoLoaded) && (
            <span className="line-clamp-2 uppercase tracking-[-0.03em]">{media.title}</span>
          )}
        </h1>

        <div className="flix-hero-actions">
          <div className="flix-hero-button-row">
            <button
              onClick={handlePlayClick}
              data-testid="hero-play-button"
              className="flix-hero-play kbtn-play cursor-pointer"
              aria-label={
                isUpcomingTrailerOnly
                  ? `Watch official trailer for ${media.title}`
                  : is4KMode
                    ? `Play ${media.title} in 4K`
                    : `Play ${media.title}`
              }
            >
              <Play className="h-[18px] w-[18px] fill-current shrink-0" />
              <span>{isUpcomingTrailerOnly ? 'Trailer' : is4KMode ? 'Play in 4K' : 'Play'}</span>
            </button>

            <button
              onClick={() => onMoreInfo(media)}
              className="flix-hero-info kbtn-glass cursor-pointer"
              aria-label={`More information about ${media.title}`}
            >
              <Info className="h-[18px] w-[18px] shrink-0" />
              <span>Info</span>
            </button>
          </div>

          {/* Mobile Carousel Dots (visible below 768px exactly matching SweetFox mobile) */}
          {showCarouselIndicators && heroCount > 1 && (
            <div
              className="flex md:hidden items-center justify-center gap-1.5 mt-1"
              role="group"
              aria-label="Featured titles"
            >
              {Array.from({ length: Math.min(heroCount, 8) }, (_, index) => {
                const isActive = index === heroIndex % heroCount;
                return (
                  <button
                    key={index}
                    type="button"
                    aria-label={`Show featured title ${index + 1}`}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => onSelectHeroIndex(index)}
                    className={`h-[6px] rounded-full transition-all cursor-pointer ${
                      isActive ? 'w-5 bg-white' : 'w-[6px] bg-white/40 hover:bg-white/65'
                    }`}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Subtle accessible autoplay toggle unobtrusive in bottom-right of hero above shelves */}
      {showCarouselIndicators && heroCount > 1 && (
        <button
          type="button"
          data-testid="hero-autoplay-toggle"
          aria-label={isAutoAdvancePaused ? 'Resume featured titles' : 'Pause featured titles'}
          aria-pressed={isAutoAdvancePaused}
          title={isAutoAdvancePaused ? 'Resume featured titles' : 'Pause featured titles'}
          onClick={onToggleAutoAdvance}
          className="hidden md:grid place-items-center absolute right-4 top-24 z-30 h-8 w-8 rounded-full border border-white/10 bg-black/45 text-white/60 opacity-0 hover:opacity-100 focus-visible:opacity-100 hover:text-white hover:bg-black/75 transition-opacity cursor-pointer"
        >
          {isAutoAdvancePaused ? (
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
          ) : (
            <Pause className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
      )}
    </section>
  );
};

export const HeroBanner = React.memo(HeroBannerComponent);
