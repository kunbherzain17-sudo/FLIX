import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  Play,
  Plus,
  Check,
  ThumbsUp,
  Share2,
  Layers,
  Clapperboard,
  Tv,
  Film,
  Download,
  Bell,
  BellRing,
  Globe
} from 'lucide-react';
import { MediaItem, Season } from '../types/media';
import {
  buildGenuineDetailAudioOptions,
  DetailAudioOption,
  DubTrackCandidate
} from '../utils/dubDeduplicator';
import {
  hasReminder,
  requestReminderNotificationPermission,
  toggleReminder,
  REMINDERS_EVENT
} from '../utils/reminders';
import {
  getAvailableDownloadQualityOptions,
  pickDownloadUrlForQuality,
  startBackgroundDownload
} from '../utils/offlineLibrary';
import { getOttPlatformById } from '../data/ottPlatforms';
import {
  fetchAllSeasonsForMedia,
  fetchSeasonEpisodesOnDemand,
  buildFallbackSeasons,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  resolveLiveArtworkForMedia
} from '../utils/mediaEnricher';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { haFetch } from '../ha/failoverNetwork';
import { ShareMediaOptions } from '../utils/mediaSharing';
import {
  buildEpisodeCoalesceKey,
  buildStreamCacheKey,
  getCachedResolvedStream,
  prewarmMediaStream,
  primeBrowserMediaCache,
  resolveStreamCoalesced,
  setCachedResolvedStream
} from '../utils/streamPrewarmer';
import {
  ensureCleanSynopsis,
  isComingSoonMedia,
  isSynthesizedOrEmptyOverview
} from '../utils/catalogRules';
import { ShareModal } from './ShareModal';
import { CountdownBadge } from './CountdownBadge';

interface DetailModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onPlay: (item: MediaItem) => void;
  onWatchTrailer: (item: MediaItem) => void;
  isWatchlisted: boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: boolean;
  onToggleLike: (id: number | string) => void;
  similarItems: MediaItem[];
  onSelectSimilar: (item: MediaItem) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
  onShare?: (item: MediaItem, options?: ShareMediaOptions) => void;
}

export const DetailModal: React.FC<DetailModalProps> = ({
  media,
  onClose,
  onPlay,
  onWatchTrailer,
  isWatchlisted,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  similarItems,
  onSelectSimilar,
  onNotify,
  onShare
}) => {
  const [backdropSrc, setBackdropSrc] = useState<string>('');
  const [detailLogoSrc, setDetailLogoSrc] = useState<string>('');
  const [backdropFailed, setBackdropFailed] = useState<boolean>(false);
  const [attemptedBackdropResolve, setAttemptedBackdropResolve] = useState<boolean>(false);
  const [isShareOpen, setIsShareOpen] = useState<boolean>(false);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const [episodeSortOrder, setEpisodeSortOrder] = useState<'oldest' | 'newest'>('oldest');
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);
  const [isOverviewExpanded, setIsOverviewExpanded] = useState<boolean>(false);
  const [isReminded, setIsReminded] = useState<boolean>(false);
  const [selectedAudioLang, setSelectedAudioLang] = useState<string>('original');
  const [genuineAudioOptions, setGenuineAudioOptions] = useState<DetailAudioOption[]>([]);
  const [isCheckingAudio, setIsCheckingAudio] = useState<boolean>(false);
  const [hydratedDetails, setHydratedDetails] = useState<{
    overview?: string;
    runtime?: string;
    cast?: string[];
    creditProfiles?: Array<{ name: string; role: string; profile_path: string | null }>;
    director?: string;
    releaseDate?: string;
  } | null>(null);

  useEffect(() => {
    if (!media) return;
    const syncRem = () => setIsReminded(hasReminder(media.media_type, media.id));
    syncRem();
    window.addEventListener(REMINDERS_EVENT, syncRem);
    return () => window.removeEventListener(REMINDERS_EVENT, syncRem);
  }, [media]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!media) return;
    const initialBackdrop = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
    setBackdropSrc(initialBackdrop);
    setDetailLogoSrc('');
    setBackdropFailed(!initialBackdrop);
    setAttemptedBackdropResolve(false);
    setIsOverviewExpanded(false);
    setEpisodeSortOrder('oldest');
    setSelectedAudioLang(media.initialAudioLanguage || 'original');
    setHydratedDetails(null);

    const isUpcoming = isComingSoonMedia(media);
    const defaultOptions = buildGenuineDetailAudioOptions([], media.original_language);
    setGenuineAudioOptions(defaultOptions);

    if (!isUpcoming && !media.isLive && media.category !== 'livetv') {
      const warmSeason = media.media_type === 'tv' ? media.initialSeason || 1 : 1;
      const warmEpisode = media.media_type === 'tv' ? media.initialEpisode || 1 : 1;
      prewarmMediaStream(media, warmSeason, warmEpisode);
    }

    const logoController = new AbortController();

    if (!isUpcoming && !media.isLive && media.category !== 'livetv') {
      setIsCheckingAudio(true);
      const probeSeason = media.media_type === 'tv' ? media.initialSeason || 1 : 1;
      const probeEpisode = media.media_type === 'tv' ? media.initialEpisode || 1 : 1;
      const cacheKey = buildStreamCacheKey(media, probeSeason, probeEpisode, 'vidqueen_auto');
      const hasValidTmdb = Number.isSafeInteger(media.tmdbId) && media.tmdbId > 0 && media.tmdbId < 90000000;
      const hasValidImdb =
        Boolean(media.imdbId) &&
        /^tt\d{6,10}$/.test(String(media.imdbId)) &&
        media.imdbId !== `tt${media.tmdbId}` &&
        !/^tt9\d{7,}$/.test(String(media.imdbId));

      const applyDiscoveredTracks = (tracks: DubTrackCandidate[]) => {
        if (logoController.signal.aborted) return;
        const nextOpts = buildGenuineDetailAudioOptions(tracks, media.original_language);
        setGenuineAudioOptions(nextOpts);
        setSelectedAudioLang((prev) => {
          if (prev !== 'original' && nextOpts.some((o) => o.code === prev)) return prev;
          return 'original';
        });
      };

      const cached = getCachedResolvedStream(cacheKey);
      const episodeCoalesceKey = buildEpisodeCoalesceKey(media, probeSeason, probeEpisode);
      const resolvePromise = cached
        ? (() => {
            if (Array.isArray(cached.proxiedStreams) && cached.proxiedStreams[0]) {
              primeBrowserMediaCache(cached.proxiedStreams[0]);
            }
            return Promise.resolve(cached);
          })()
        : resolveStreamCoalesced(episodeCoalesceKey, () => {
            const p = new URLSearchParams({
              type: media.media_type === 'tv' ? 'tv' : 'movie',
              imdbId: hasValidImdb ? String(media.imdbId) : '',
              tmdbId: hasValidTmdb ? String(media.tmdbId) : '',
              season: String(probeSeason),
              episode: String(probeEpisode),
              title: media.title,
              category: media.category || '',
              server: 'vidqueen_auto'
            });
            return haFetch(
              endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${p.toString()}`),
              { timeoutMs: 8500 }
            )
              .then((res) => (res.ok ? res.json() : null))
              .then((payload) => {
                if (payload && Array.isArray(payload.proxiedStreams) && payload.proxiedStreams.length > 0) {
                  setCachedResolvedStream(cacheKey, { ...payload, timestamp: Date.now() });
                  primeBrowserMediaCache(payload.proxiedStreams[0]);
                }
                return payload;
              })
              .catch(() => null);
          });

      void resolvePromise
        .then(async (payload) => {
          if (logoController.signal.aborted || !payload) return;
          const baseTracks = Array.isArray(payload.dubTracks)
            ? (payload.dubTracks as unknown as DubTrackCandidate[])
            : [];
          applyDiscoveredTracks(baseTracks);

          const existingStreams = Array.isArray(payload.proxiedStreams)
            ? payload.proxiedStreams.slice(0, 6).join('|')
            : '';
          const scanParams = new URLSearchParams({
            type: media.media_type === 'tv' ? 'tv' : 'movie',
            imdbId: hasValidImdb ? String(media.imdbId) : '',
            tmdbId: hasValidTmdb ? String(media.tmdbId) : '',
            season: String(probeSeason),
            episode: String(probeEpisode),
            title: media.title,
            category: media.category || '',
            ...(existingStreams ? { existingStreams } : {})
          });
          try {
            const dubRes = await haFetch(
              endpointRegistry.resolveApiUrl(`${API_PATHS.dubLanguages}?${scanParams.toString()}`),
              { signal: logoController.signal, timeoutMs: 7500 }
            );
            if (!logoController.signal.aborted && dubRes.ok) {
              const dubJson = await dubRes.json();
              const scanned = Array.isArray(dubJson?.dubTracks)
                ? (dubJson.dubTracks as DubTrackCandidate[])
                : [];
              if (scanned.length > 0) {
                applyDiscoveredTracks([...baseTracks, ...scanned]);
              }
            }
          } catch {
            // optional dub scan failure leaves resolved tracks intact
          }
        })
        .finally(() => {
          if (!logoController.signal.aborted) setIsCheckingAudio(false);
        });
    } else {
      setIsCheckingAudio(false);
    }
    const detailsParams = new URLSearchParams({
      type: media.media_type,
      id: String(media.tmdbId || ''),
      title: media.title,
      imdbId: media.imdbId || ''
    });
    haFetch(endpointRegistry.resolveApiUrl(`/api/media-details?${detailsParams.toString()}`), {
      signal: logoController.signal,
      timeoutMs: 7000
    })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload: unknown) => {
        if (
          !logoController.signal.aborted &&
          payload &&
          typeof payload === 'object'
        ) {
          const record = payload as Record<string, unknown>;
          const parsedProfiles = Array.isArray(record.creditProfiles)
            ? record.creditProfiles
                .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
                .map((p) => ({
                  name: typeof p.name === 'string' ? p.name : '',
                  role: typeof p.role === 'string' ? p.role : 'Cast',
                  profile_path: typeof p.profile_path === 'string' ? p.profile_path : null
                }))
                .filter((p) => Boolean(p.name))
            : undefined;
          setHydratedDetails({
            overview: typeof record.overview === 'string' ? record.overview : undefined,
            runtime: typeof record.runtime === 'string' ? record.runtime : undefined,
            director: typeof record.director === 'string' ? record.director : undefined,
            releaseDate: typeof record.releaseDate === 'string' ? record.releaseDate : undefined,
            cast: Array.isArray(record.cast)
              ? record.cast.filter((c): c is string => typeof c === 'string')
              : undefined,
            creditProfiles: parsedProfiles
          });
        }
      })
      .catch(() => {});

    if (Number.isSafeInteger(media.tmdbId) && media.tmdbId > 0 && media.tmdbId < 90000000) {
      haFetch(
        endpointRegistry.resolveApiUrl(`${API_PATHS.titleLogo}?type=${media.media_type}&id=${media.tmdbId}`),
        { signal: logoController.signal, timeoutMs: 7000 }
      )
        .then(async (response) => {
          if (!response.ok) return null;
          const data: unknown = await response.json();
          if (
            data &&
            typeof data === 'object' &&
            'logo_path' in data &&
            typeof data.logo_path === 'string' &&
            /^\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(data.logo_path)
          ) {
            return data.logo_path;
          }
          return null;
        })
        .then((logoPath) => {
          if (logoPath && !logoController.signal.aborted) {
            setDetailLogoSrc(getOptimizedImageUrl(logoPath, 'original'));
          }
        })
        .catch(() => {});
    }

    if (media.media_type === 'tv') {
      let cancelled = false;
      const initialSeasons =
        media.seasons && media.seasons.length > 0 && media.seasons.some((s) => s.episodes.length > 1)
          ? media.seasons
          : buildFallbackSeasons(media);
      setSeasons(initialSeasons);
      if (initialSeasons.length > 0) {
        setSelectedSeasonNum(initialSeasons[0].season_number);
      }

      setIsLoadingSeasons(true);
      fetchAllSeasonsForMedia(media)
        .then((resolvedSeasons) => {
          if (cancelled) return;
          if (resolvedSeasons && resolvedSeasons.length > 0) {
            setSeasons(resolvedSeasons);
            setSelectedSeasonNum(resolvedSeasons[0].season_number);
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoadingSeasons(false);
        });
      return () => {
        cancelled = true;
        logoController.abort();
      };
    } else {
      setSeasons([]);
      return () => logoController.abort();
    }
  }, [media]);

  const handleSeasonSelect = async (sNum: number) => {
    setSelectedSeasonNum(sNum);
    if (!media || !media.tmdbId || media.tmdbId >= 90000000) return;

    const liveEpisodes = await fetchSeasonEpisodesOnDemand(
      media.tmdbId,
      sNum,
      media.title,
      media.backdrop_path
    );
    if (liveEpisodes && liveEpisodes.length > 0) {
      setSeasons((prev) =>
        prev.map((s) => (s.season_number === sNum ? { ...s, episodes: liveEpisodes } : s))
      );
    }
  };

  if (!media) return null;

  const isMovie = media.media_type === 'movie';
  const isUpcomingTrailerOnly = isComingSoonMedia(media);
  const detailBackdrop =
    backdropSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
  const activeSeason =
    seasons.find((s) => s.season_number === selectedSeasonNum) || seasons[0];
  const releaseDate = hydratedDetails?.releaseDate || media.release_date || media.first_air_date;
  const parsedReleaseDate = releaseDate ? new Date(`${releaseDate}T12:00:00`) : undefined;
  const formattedReleaseDate =
    releaseDate &&
    parsedReleaseDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(releaseDate) &&
    Number.isFinite(parsedReleaseDate.getTime()) &&
    parsedReleaseDate.toISOString().slice(0, 10) === releaseDate
      ? new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(parsedReleaseDate)
      : undefined;
  const releaseYear = formattedReleaseDate && releaseDate ? releaseDate.slice(0, 4) : releaseDate?.slice(0, 4);
  const effectiveDirector = hydratedDetails?.director || media.director;
  const effectiveCast =
    hydratedDetails?.cast && hydratedDetails.cast.length > 0 ? hydratedDetails.cast : media.cast;
  const effectiveRuntime = hydratedDetails?.runtime || media.runtime;
  const effectiveOverview = ensureCleanSynopsis(
    hydratedDetails?.overview || media.overview,
    {
      title: media.title,
      media_type: media.media_type,
      year: releaseYear,
      genres: media.genres,
      original_language: media.original_language,
      category: media.category
    }
  );
  const originalLanguage = media.original_language
    ? new Intl.DisplayNames(['en'], { type: 'language' }).of(media.original_language) ||
      media.original_language.toUpperCase()
    : undefined;

  const ottId = media.ott_platform || media.ott_platforms?.[0];
  const ott = ottId ? getOttPlatformById(ottId) : undefined;

  const handleShare = () => {
    if (onShare) {
      onShare(media, {
        season: media.media_type === 'tv' ? selectedSeasonNum : undefined
      });
    } else {
      setIsShareOpen(true);
    }
  };

  const displayedEpisodes =
    episodeSortOrder === 'newest'
      ? [...(activeSeason?.episodes || [])].reverse()
      : activeSeason?.episodes || [];

  const queueSeasonBatch = async () => {
    const seasonEps = (activeSeason?.episodes || []).slice(0, 6);
    if (seasonEps.length === 0) return;
    onNotify?.({
      title: `Batch Season ${selectedSeasonNum} queued`,
      description: `Detecting best real quality for ${seasonEps.length} episodes in background.`,
      type: 'success'
    });
    for (const ep of seasonEps) {
      try {
        const params = new URLSearchParams({
          type: 'tv',
          imdbId: media.imdbId || '',
          tmdbId: media.tmdbId && media.tmdbId < 90000000 ? String(media.tmdbId) : '',
          season: String(selectedSeasonNum),
          episode: String(ep.episode_number),
          title: media.title,
          category: media.category || ''
        });
        const res = await haFetch(
          endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${params.toString()}`),
          { timeoutMs: 12000 }
        );
        const payload = res.ok ? await res.json() : null;
        const rawUrl = Array.isArray(payload?.proxiedStreams) ? payload.proxiedStreams[0] : '';
        if (!rawUrl) continue;
        const qs = payload?.qualitySources as Record<string, unknown> | undefined;
        const qualityMap: Partial<Record<string, string[]>> = {};
        if (qs) {
          if (typeof qs['2160'] === 'string' && qs['2160']) qualityMap['2160p'] = [endpointRegistry.resolveMediaAssetUrl(qs['2160'])];
          if (typeof qs['1080'] === 'string' && qs['1080']) qualityMap['1080p'] = [endpointRegistry.resolveMediaAssetUrl(qs['1080'])];
          if (typeof qs['720'] === 'string' && qs['720']) qualityMap['720p'] = [endpointRegistry.resolveMediaAssetUrl(qs['720'])];
          if (typeof qs['480'] === 'string' && qs['480']) qualityMap['480p'] = [endpointRegistry.resolveMediaAssetUrl(qs['480'])];
        }
        const availHeights = Array.isArray(qs?.availableHeights) ? (qs.availableHeights as number[]) : [];
        const realOptions = getAvailableDownloadQualityOptions({
          qualitySources: qualityMap,
          levelHeights: availHeights
        });
        const batchQuality =
          realOptions.find((o) => o.targetHeight === 1080) ||
          realOptions.find((o) => o.targetHeight === 720) ||
          realOptions[0];
        if (!batchQuality) continue;
        const resolvedUrl = pickDownloadUrlForQuality(
          qualityMap,
          endpointRegistry.resolveMediaAssetUrl(rawUrl),
          batchQuality.targetHeight
        );
        void startBackgroundDownload({
          media,
          season: selectedSeasonNum,
          episode: ep.episode_number,
          streamUrl: resolvedUrl,
          qualitySources: qualityMap,
          qualityOption: batchQuality
        }).catch(() => {});
      } catch {
        // skip unreachable episode
      }
    }
  };

  return (
    <div
      className="flix-detail-overlay fixed inset-0 z-[105] bg-[#070707] overflow-y-auto animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flix-detail-panel relative min-h-full w-full bg-[#070707] text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-left floating frosted circular Back button (SweetFox kt-back 1:1) */}
        <button
          onClick={onClose}
          className="flix-detail-back fixed top-4 left-4 md:top-6 md:left-8 z-[65] h-10 w-10 rounded-full border border-white/15 bg-[#121216]/85 hover:bg-white/20 text-white backdrop-blur-xl flex items-center justify-center transition-colors focus:outline-none cursor-pointer shadow-lg"
          aria-label="Close dialog"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Full-bleed atmospheric backdrop header */}
        <div className="flix-detail-hero relative w-full overflow-hidden bg-[#070707]">
          <div className="kt-media">
            {!backdropFailed && detailBackdrop && (
              <img
                key={`${media.id}:${detailBackdrop}`}
                src={detailBackdrop}
                srcSet={getResponsiveSrcSet(detailBackdrop, 'hero')}
                sizes="(min-width: 1024px) 3840px, 100vw"
                alt={media.title}
                onLoad={() => setBackdropFailed(false)}
                onError={() => {
                  const posterFallback = media.poster_path
                    ? getOptimizedImageUrl(media.poster_path, 'original')
                    : '';
                  if (posterFallback && backdropSrc !== posterFallback) {
                    setBackdropSrc(posterFallback);
                    return;
                  }
                  if (!attemptedBackdropResolve) {
                    setAttemptedBackdropResolve(true);
                    void resolveLiveArtworkForMedia(media).then((resolved) => {
                      const candidate = resolved.backdrop || resolved.poster;
                      const resolvedUrl = candidate ? getOptimizedImageUrl(candidate, 'original') : '';
                      if (resolvedUrl && resolvedUrl !== backdropSrc) {
                        setBackdropSrc(resolvedUrl);
                        setBackdropFailed(false);
                      } else {
                        setBackdropFailed(true);
                      }
                    });
                    return;
                  }
                  setBackdropFailed(true);
                }}
                className="w-full h-full object-cover object-center hd-thumbnail brightness-[1.02] text-transparent"
              />
            )}

            <div className="absolute inset-0 bg-gradient-to-r from-[#070707]/88 via-[#070707]/38 to-transparent md:w-[60%]" />
            <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-[#070707] via-[#070707]/78 to-transparent" />
            <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#070707]/45 to-transparent" />
          </div>

          {/* 2-column hero bottom overlay: left title/actions/credits + right frosted glass spec card */}
          <div className="flix-detail-copy relative z-20 flex min-h-full flex-col justify-start pt-24 sm:pt-36 lg:pt-48 pb-8 sm:pb-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-start gap-8">
              <div className="lg:col-span-7 space-y-4">
                <h2 className="flix-detail-title text-white drop-shadow line-clamp-2 pr-4 min-h-[84px] sm:min-h-[126px] flex items-end">
                  {detailLogoSrc ? (
                    <img
                      src={detailLogoSrc}
                      alt={media.title}
                      onError={() => setDetailLogoSrc('')}
                      className="max-h-[96px] sm:max-h-[116px] max-w-[340px] object-contain object-left"
                    />
                  ) : (
                    media.title
                  )}
                </h2>

                {media.genres.length > 0 && (
                  <p className="text-sm font-medium text-white/90 min-h-[20px]">
                    {media.genres.slice(0, 4).join(' · ')}
                  </p>
                )}

                {isUpcomingTrailerOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      data-testid="coming-soon-notice"
                      className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#151518]/90 px-3.5 py-1 text-xs font-semibold text-white/90"
                    >
                      <span>
                        Coming Soon
                        {formattedReleaseDate ? ` · Premieres ${formattedReleaseDate}` : ''}
                      </span>
                    </p>
                    {(media.catalogStatusDate || releaseDate) && (
                      <CountdownBadge targetDateString={media.catalogStatusDate || releaseDate} />
                    )}
                  </div>
                )}

                {!isUpcomingTrailerOnly && (
                  <div className="space-y-2 pt-2 pb-1 min-h-[68px]" data-testid="detail-dub-selector">
                    <div className="flex flex-wrap items-center gap-2 min-h-[20px]">
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/75">
                        <Globe className="h-3.5 w-3.5 text-white/65" aria-hidden="true" />
                        <span>Audio</span>
                      </p>
                      {isCheckingAudio && (
                        <span className="text-[11px] font-medium text-white/50">
                          Checking audio…
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 min-h-[32px]">
                      {genuineAudioOptions.map((lang) => {
                        const isSelected = selectedAudioLang === lang.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            data-testid={`detail-dub-pill-${lang.code}`}
                            onClick={() => setSelectedAudioLang(lang.code)}
                            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold tracking-normal transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-white text-[#0b0b0d] shadow'
                                : 'border border-white/14 bg-[#18181d] text-white/80 hover:bg-white/25'
                            }`}
                          >
                            {lang.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flix-detail-actions flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    data-testid="detail-primary-cta"
                    onClick={() => {
                      if (isUpcomingTrailerOnly) {
                        onWatchTrailer(media);
                        return;
                      }
                      onClose();
                      onPlay({
                        ...media,
                        seasons: seasons.length > 0 ? seasons : media.seasons,
                        initialSeason: selectedSeasonNum,
                        initialEpisode: 1,
                        initialAudioLanguage:
                          selectedAudioLang === 'original' ? undefined : selectedAudioLang
                      });
                    }}
                    className="flix-detail-action-play flex items-center justify-center gap-2 px-7 text-sm sm:text-base font-bold transition-all cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {isUpcomingTrailerOnly ? 'Trailer' : 'Play'}
                  </button>

                  <button
                    onClick={() => onToggleWatchlist(media.id)}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                    title={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                  >
                    {isWatchlisted ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </button>

                  <button
                    onClick={handleShare}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label="Share title"
                    title="Copy share link"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>

                  <button
                    onClick={() => onWatchTrailer(media)}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label="Trailer"
                    title="Watch trailer"
                  >
                    <Clapperboard className="h-4 w-4" />
                    <span className="sr-only">Trailer</span>
                  </button>

                  <button
                    onClick={() => onToggleLike(media.id)}
                    className={`flix-detail-action-icon cursor-pointer ${isLiked ? 'is-liked' : ''}`}
                    aria-label={isLiked ? 'Liked' : 'Like'}
                  >
                    <ThumbsUp className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    data-testid="detail-remind-button"
                    onClick={async () => {
                      const res = toggleReminder(media);
                      setIsReminded(res.added);
                      if (res.added) {
                        await requestReminderNotificationPermission();
                        onNotify?.({
                          title: `Reminder set for ${media.title}`,
                          description:
                            media.catalogStatus === 'coming-soon'
                              ? 'We will alert you when it releases.'
                              : 'We will alert you when new episodes drop.',
                          type: 'success'
                        });
                      } else {
                        onNotify?.({ title: 'Reminder removed', type: 'info' });
                      }
                    }}
                    className={`flix-detail-action-icon cursor-pointer ${isReminded ? 'bg-white text-[#0b0b0d]' : ''}`}
                    aria-label={isReminded ? 'Remove release reminder' : 'Remind me when available'}
                    title={isReminded ? 'Reminder active (click to remove)' : 'Remind me on release'}
                  >
                    {isReminded ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                  </button>
                </div>

                <p className="flix-detail-byline flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-sm text-white/85">
                  {media.vote_average > 0 && (
                    <span className="text-[#f5c451] font-semibold">★ {media.vote_average.toFixed(1)}</span>
                  )}
                  {releaseYear && (
                    <>
                      {media.vote_average > 0 && <span aria-hidden="true">·</span>}
                      <span>{releaseYear}</span>
                    </>
                  )}
                  {effectiveRuntime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{effectiveRuntime}</span>
                    </>
                  )}
                  {media.age_rating && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="rounded border border-white/30 bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white/90">
                        {media.age_rating}
                      </span>
                    </>
                  )}
                </p>

                {effectiveDirector && (
                  <p className="text-sm text-white/88">
                    <span className="font-semibold text-white/55 mr-2">
                      {isMovie ? 'Director' : 'Created by'}
                    </span>
                    <span className="text-white">{effectiveDirector}</span>
                  </p>
                )}

                {effectiveCast && effectiveCast.length > 0 && (
                  <p className="text-sm leading-relaxed text-white/88">
                    <span className="font-semibold text-white/55 mr-2">Starring</span>
                    <span className="text-white">{effectiveCast.slice(0, 6).join(', ')}</span>
                  </p>
                )}

                <div className="max-w-2xl pt-1">
                  <p
                    className={`text-sm sm:text-base leading-relaxed text-white/85 ${
                      isOverviewExpanded ? '' : 'line-clamp-2'
                    }`}
                  >
                    {effectiveOverview}
                  </p>
                  {effectiveOverview && effectiveOverview.length > 130 && (
                    <button
                      type="button"
                      onClick={() => setIsOverviewExpanded((prev) => !prev)}
                      className="mt-1 text-xs font-bold text-white/75 hover:text-white cursor-pointer"
                    >
                      {isOverviewExpanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </div>
              </div>

              {/* Right floating frosted glass spec card (SweetFox kt-spec 1:1) */}
              <div className="lg:col-span-5 lg:justify-self-end lg:self-end w-full lg:max-w-md">
                <div className="flix-detail-metadata p-5 shadow-[0_18px_50px_rgba(0,0,0,0.65)]">
                  <dl>
                    {effectiveRuntime && (
                      <div>
                        <dt>Runtime</dt>
                        <dd>{effectiveRuntime}</dd>
                      </div>
                    )}
                    {originalLanguage && (
                      <div>
                        <dt>Language</dt>
                        <dd>{originalLanguage}</dd>
                      </div>
                    )}
                    {formattedReleaseDate && (
                      <div>
                        <dt>Released</dt>
                        <dd>{formattedReleaseDate}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Genres</dt>
                      <dd>{media.genres.join(', ') || 'Feature'}</dd>
                    </div>
                    <div>
                      <dt>Rating</dt>
                      <dd className="inline-flex items-center justify-end gap-1.5">
                        <span className="text-[#f5c451]">★</span>
                        <span>{media.vote_average.toFixed(1)}</span>
                        {media.vote_count > 0 && (
                          <span className="text-white/65 font-medium">
                            · {media.vote_count.toLocaleString()} votes
                          </span>
                        )}
                      </dd>
                    </div>
                    {ott && (
                      <div>
                        <dt>Streaming</dt>
                        <dd className="flex items-center gap-1.5">
                          <Tv className="h-3.5 w-3.5 text-white/75" />
                          <span>{ott.name}</span>
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Detail Body: Episodes, Trailers & Extras, Comments, Cast & Crew, More Like This */}
        <div className="flix-detail-body space-y-10">
          {!isMovie && (
            <div className="pt-4 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-white/75" />
                  <h3 className="text-lg sm:text-xl font-bold text-white">
                    Episodes
                  </h3>
                  {activeSeason && (
                    <span className="text-xs text-white/55">
                      · {activeSeason.name} ({activeSeason.episodes.length} Episodes
                      {isLoadingSeasons ? ' · Updating…' : ''})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {seasons.length >= 1 && (
                    <div className="relative inline-flex items-center">
                      <select
                        aria-label="Quick season selector"
                        data-testid="quick-season-selector"
                        value={selectedSeasonNum}
                        onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                        className="bg-[#18181d] border border-white/20 text-white text-xs sm:text-sm font-bold rounded-xl px-4 py-2.5 pr-9 shadow-lg focus:outline-none focus:border-white/50 cursor-pointer appearance-none transition-colors hover:border-white/35"
                      >
                        {seasons.map((s) => (
                          <option key={s.season_number} value={s.season_number} className="bg-[#18181d] text-white">
                            {s.name} ({s.episodes.length} Eps)
                          </option>
                        ))}
                      </select>
                      <Layers className="w-3.5 h-3.5 text-white/50 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setEpisodeSortOrder((prev) => (prev === 'oldest' ? 'newest' : 'oldest'))
                    }
                    className="rounded-full border border-white/14 bg-[#151518] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-[#1e1e24] hover:text-white cursor-pointer"
                  >
                    {episodeSortOrder === 'oldest' ? 'Oldest first' : 'Newest first'}
                  </button>
                  {(activeSeason?.episodes.length || 0) > 1 && (
                    <button
                      type="button"
                      data-testid="detail-batch-season-button"
                      onClick={() => {
                        void queueSeasonBatch();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-[#191920] px-4 py-2 text-xs font-bold text-white hover:bg-white hover:text-[#0b0b0d] transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save Season</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
                {displayedEpisodes.map((ep) => {
                  const epThumb = getOptimizedImageUrl(
                    ep.thumbnail || ep.still_path || media.backdrop_path || media.poster_path,
                    'w1280'
                  );
                  return (
                    <div
                      key={`${selectedSeasonNum}:${ep.episode_number}`}
                      onClick={() => {
                        onClose();
                        onPlay({
                          ...media,
                          seasons: seasons.length > 0 ? seasons : media.seasons,
                          initialSeason: selectedSeasonNum,
                          initialEpisode: ep.episode_number,
                          initialAudioLanguage:
                            selectedAudioLang === 'original' ? undefined : selectedAudioLang
                        });
                      }}
                      className="p-2.5 sm:p-3 rounded-xl border border-white/10 bg-[#121216] hover:bg-[#1a1a20] hover:border-white/25 flex items-center justify-between gap-2.5 sm:gap-3.5 cursor-pointer transition-all group"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                        <div className="relative w-28 sm:w-36 aspect-video rounded-lg overflow-hidden bg-[#1a1a20] shrink-0 flex items-center justify-center">
                          <Film className="w-5 h-5 text-white/45" aria-hidden="true" />
                          {epThumb && (
                            <img
                              key={`${media.id}:${selectedSeasonNum}:${ep.episode_number}:${epThumb}`}
                              src={epThumb}
                              srcSet={getResponsiveSrcSet(epThumb, 'backdrop')}
                              sizes="(min-width: 640px) 320px, 240px"
                              alt={ep.title}
                              loading="lazy"
                              decoding="async"
                              onError={(e) => {
                                const target = e.currentTarget;
                                const primaryFallback = getOptimizedImageUrl(
                                  media.backdrop_path || media.poster_path,
                                  'w1280'
                                );
                                if (
                                  primaryFallback &&
                                  !target.dataset.epFallbackTried &&
                                  target.src !== primaryFallback
                                ) {
                                  target.dataset.epFallbackTried = '1';
                                  target.srcset = getResponsiveSrcSet(primaryFallback, 'backdrop') || '';
                                  target.src = primaryFallback;
                                } else {
                                  target.style.display = 'none';
                                }
                              }}
                              className="absolute inset-0 w-full h-full object-cover hd-thumbnail text-transparent"
                            />
                          )}
                          <span className="absolute left-1.5 top-1.5 rounded bg-[#101014]/88 border border-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            E{ep.episode_number}
                          </span>
                          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <div className="kino-card-play w-9 h-9">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </div>
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-bold text-white truncate">
                            {ep.episode_number}. {ep.title}
                          </p>
                          <p className="text-[11px] sm:text-xs text-white/55 line-clamp-2 mt-0.5 sm:mt-1">
                            {ensureCleanSynopsis(ep.overview, {
                              title: `${media.title} — ${ep.title}`,
                              media_type: 'tv',
                              year: releaseYear,
                              genres: media.genres,
                              original_language: media.original_language,
                              category: media.category,
                              isEpisode: true,
                              seasonNumber: selectedSeasonNum,
                              episodeNumber: ep.episode_number
                            })}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {ep.air_date && <CountdownBadge targetDateString={ep.air_date} />}
                        <span className="text-[11px] sm:text-xs text-white/55 tabular-nums">{ep.duration}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trailers & More */}
          <div className="pt-6 border-t border-white/10">
            <h3 className="text-lg sm:text-xl font-bold text-white mb-4">Trailers &amp; More</h3>
            <button
              type="button"
              onClick={() => onWatchTrailer(media)}
              aria-label={`Play preview for ${media.title}`}
              className="group w-full max-w-[300px] text-left cursor-pointer"
            >
              <div className="relative aspect-video overflow-hidden rounded-xl border border-white/12 bg-[#121216] group-hover:border-white/35 transition-colors">
                {detailBackdrop && (
                  <img
                    src={getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280')}
                    srcSet={getResponsiveSrcSet(media.backdrop_path || media.poster_path, 'backdrop')}
                    sizes="480px"
                    alt={`${media.title} trailer`}
                    className="h-full w-full object-cover hd-thumbnail transition-transform duration-300 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                  <span className="kino-card-play transition-transform group-hover:scale-105">
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  </span>
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-semibold text-white">
                Official Trailer
              </p>
              <p className="text-xs text-white/55">{media.title}</p>
            </button>
          </div>

          {/* Cast & Crew Circular Strip */}
          {(() => {
            const credits =
              hydratedDetails?.creditProfiles && hydratedDetails.creditProfiles.length > 0
                ? hydratedDetails.creditProfiles
                : (effectiveCast || []).map((name) => ({
                    name,
                    role: 'Cast',
                    profile_path: null as string | null
                  }));
            if (credits.length === 0) return null;
            return (
              <div className="pt-6 border-t border-white/10" data-testid="detail-cast-crew">
                <h3 className="text-lg sm:text-xl font-bold text-white mb-4">Cast &amp; Crew</h3>
                <div className="flex items-start gap-5 overflow-x-auto no-scrollbar pb-2">
                  {credits.slice(0, 12).map((person) => {
                    const initials = person.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase() || '')
                      .join('');
                    const photoUrl = person.profile_path
                      ? getOptimizedImageUrl(person.profile_path, 'w342')
                      : '';
                    return (
                      <div key={`${person.name}:${person.role}`} className="flex w-24 shrink-0 flex-col items-center text-center">
                        <div className="relative h-20 w-20 overflow-hidden rounded-full border border-white/14 bg-[#151518] grid place-items-center text-lg font-bold text-white/85 shadow-inner">
                          <span>{initials || '★'}</span>
                          {photoUrl && (
                            <img
                              src={photoUrl}
                              alt={person.name}
                              loading="lazy"
                              decoding="async"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="absolute inset-0 h-full w-full object-cover object-top"
                            />
                          )}
                        </div>
                        <p className="mt-2 line-clamp-2 text-xs font-semibold text-white">
                          {person.name}
                        </p>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-white/50">{person.role}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* More Like This Recommendations */}
          {similarItems.length > 0 && (
            <div className="pt-6 border-t border-white/10">
              <h3 className="text-lg sm:text-xl font-bold text-white mb-4">More Like This</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {similarItems.slice(0, 6).map((item) => {
                  const simThumb = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w1280');
                  return (
                    <div
                      key={`${item.media_type}:${item.id}`}
                      onClick={() => onSelectSimilar(item)}
                      className="rounded-xl border border-white/10 bg-[#121216] hover:bg-[#1a1a20] hover:border-white/25 overflow-hidden cursor-pointer group transition-all"
                    >
                      <div className="relative aspect-video bg-[#121216] flex items-center justify-center">
                        <Film className="w-6 h-6 text-white/45" aria-hidden="true" />
                        {simThumb && (
                          <img
                            key={`${item.id}:${simThumb}`}
                            src={simThumb}
                            srcSet={getResponsiveSrcSet(simThumb, 'backdrop')}
                            sizes="(min-width: 640px) 520px, 320px"
                            alt={item.title}
                            onError={(e) => {
                              const target = e.currentTarget;
                              const posterFallback = item.poster_path
                                ? getOptimizedImageUrl(item.poster_path, 'w1280')
                                : '';
                              if (
                                posterFallback &&
                                !target.dataset.simFallbackTried &&
                                target.src !== posterFallback
                              ) {
                                target.dataset.simFallbackTried = '1';
                                target.srcset = getResponsiveSrcSet(posterFallback, 'backdrop') || '';
                                target.src = posterFallback;
                              } else {
                                target.style.display = 'none';
                              }
                            }}
                            className="absolute inset-0 w-full h-full object-cover hd-thumbnail text-transparent transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        )}
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-bold text-white truncate">
                            {item.title}
                          </span>
                          <span className="text-[#f5c451] shrink-0 font-semibold tabular-nums">
                            ★ {item.vote_average.toFixed(1)}
                            {item.runtime ? (
                              <span className="text-white/50 font-normal"> · {item.runtime}</span>
                            ) : null}
                          </span>
                        </div>
                        <p className="text-[11px] text-white/55 line-clamp-2">
                          {ensureCleanSynopsis(item.overview, {
                            title: item.title,
                            media_type: item.media_type,
                            year: (item.release_date || item.first_air_date || '').slice(0, 4),
                            genres: item.genres,
                            original_language: item.original_language,
                            category: item.category
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Direct App Sharing Modal */}
      {isShareOpen && (
        <ShareModal
          media={media}
          isOpen={isShareOpen}
          onClose={() => setIsShareOpen(false)}
          options={{
            season: media.media_type === 'tv' ? selectedSeasonNum : undefined
          }}
        />
      )}
    </div>
  );
};
