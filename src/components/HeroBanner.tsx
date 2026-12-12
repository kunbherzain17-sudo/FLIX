import React, { useState, useEffect } from 'react';
import { Play, Pause, Info, Plus, Check, ChevronLeft, ChevronRight } from 'lucide-react';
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
  onToggleWatchlist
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
    return <div className="flix-hero w-full bg-[#0f090e]" aria-busy="true" />;
  }

  const ratingText =
    typeof media.vote_average === 'number' && media.vote_average > 0
      ? media.vote_average.toFixed(1)
      : null;
  const yearText = media.release_date ? media.release_date.slice(0, 4) : null;
  const primaryGenres = media.genres?.slice(0, 2).join(' · ') || null;
  const isUpcomingTrailerOnly = isComingSoonMedia(media);

  return (
    <section className="flix-hero relative w-full overflow-hidden select-none bg-[#0f090e]">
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
            className="relative z-10 h-full w-full object-cover object-center hd-thumbnail brightness-[1.08] contrast-[1.03] text-transparent"
          />
        )}

        {/* Luminous directional cinema scrims + subtle Stardusty rose-crimson corner glow keeping artwork bright */}
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background:
              'radial-gradient(ellipse 48% 44% at 14% 78%, rgba(230, 83, 122, 0.22), transparent 72%)'
          }}
        />
        <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#0f090e]/60 via-[#0f090e]/18 to-transparent md:w-[54%]" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[250px] bg-gradient-to-t from-[#0f090e] via-[#0f090e]/45 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-20 bg-gradient-to-b from-[#0f090e]/30 to-transparent" />
      </div>

      <div className="flix-hero-content flix-page-gutter relative z-20 flex h-full flex-col justify-end">
        <div className="flix-hero-copy">
          <h1 className="flix-hero-title line-clamp-2 text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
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

          {(ratingText || yearText || primaryGenres) && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] sm:text-sm font-medium text-[#efe4e8]/92 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              {ratingText && (
                <span className="inline-flex items-center gap-1 font-bold text-[#f5b53f]">
                  <span aria-hidden="true">★</span>
                  <span>{ratingText}</span>
                </span>
              )}
              {ratingText && yearText && <span className="text-[#e297ad]/55">·</span>}
              {yearText && <span>{yearText}</span>}
              {(ratingText || yearText) && primaryGenres && (
                <span className="text-[#e297ad]/55">·</span>
              )}
              {primaryGenres && <span>{primaryGenres}</span>}
              <span className="text-[#e297ad]/55">·</span>
              <span className="font-semibold tracking-wide text-[#e297ad]">
                {isUpcomingTrailerOnly ? 'Coming Soon' : '4K HDR'}
              </span>
            </p>
          )}

          <div className="flix-hero-actions">
            <div className="flix-hero-button-row">
              <button
                onClick={handlePlayClick}
                data-testid="hero-play-button"
                className="flix-hero-play flex items-center justify-center gap-2.5 rounded-full text-base sm:text-[18px] font-semibold transition-all focus:outline-none cursor-pointer"
                aria-label={
                  isUpcomingTrailerOnly
                    ? `Watch official trailer for ${media.title}`
                    : `Play ${media.title}`
                }
              >
                <Play className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" />
                <span>{isUpcomingTrailerOnly ? 'Official Trailer' : 'Play'}</span>
              </button>

              <button
                onClick={() => onMoreInfo(media)}
                className="flix-hero-info flex items-center justify-center gap-2 rounded-full text-base sm:text-[18px] font-semibold text-white transition-all cursor-pointer"
                aria-label={`More information about ${media.title}`}
              >
                <Info className="h-4 w-4 sm:h-[18px] sm:w-[18px] text-[#e297ad]" />
                <span>Info</span>
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="flix-hero-list grid h-12 w-12 shrink-0 place-items-center rounded-full text-white transition-all cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                title={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? (
                  <Check className="h-[18px] w-[18px] text-[#f3b8c8]" />
                ) : (
                  <Plus className="h-[18px] w-[18px]" />
                )}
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
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#e297ad]/30 bg-[#100409]/75 text-white backdrop-blur-md hover:border-[#e297ad]/60 hover:bg-[#861e3b]/60 cursor-pointer"
                  aria-label="Previous featured title"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={onNext}
                  className="grid h-9 w-9 place-items-center rounded-full border border-[#e297ad]/30 bg-[#100409]/75 text-white backdrop-blur-md hover:border-[#e297ad]/60 hover:bg-[#861e3b]/60 cursor-pointer"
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
