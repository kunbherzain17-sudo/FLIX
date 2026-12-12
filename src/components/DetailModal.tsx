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
  MessageCircle
} from 'lucide-react';
import { MediaItem, Season } from '../types/media';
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
import { shareMedia, ShareMediaOptions } from '../utils/mediaSharing';
import { prewarmMediaStream } from '../utils/streamPrewarmer';
import {
  ensureCleanSynopsis,
  isComingSoonMedia,
  isSynthesizedOrEmptyOverview
} from '../utils/catalogRules';
import { ShareModal } from './ShareModal';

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
  const [isCommentsOpen, setIsCommentsOpen] = useState<boolean>(false);
  const [commentDraft, setCommentDraft] = useState<string>('');
  const [comments, setComments] = useState<Array<{ id: string; text: string; createdAt: string }>>([]);
  const [activeReaction, setActiveReaction] = useState<string>('');
  const [hydratedDetails, setHydratedDetails] = useState<{
    overview?: string;
    runtime?: string;
    cast?: string[];
    director?: string;
    releaseDate?: string;
  } | null>(null);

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
    setIsCommentsOpen(false);
    setEpisodeSortOrder('oldest');
    setHydratedDetails(null);

    const storageKey = `stardusty_detail_social:${media.media_type}:${media.id}`;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      setActiveReaction(typeof saved.reaction === 'string' ? saved.reaction : '');
      setComments(Array.isArray(saved.comments) ? saved.comments : []);
    } catch {
      setActiveReaction('');
      setComments([]);
    }

    const isUpcoming = isComingSoonMedia(media);
    if (!isUpcoming) {
      prewarmMediaStream(media, media.initialSeason || 1, media.initialEpisode || 1);
    }

    const logoController = new AbortController();
    if (
      isSynthesizedOrEmptyOverview(media.overview) ||
      !media.cast?.length ||
      !media.director ||
      !media.runtime
    ) {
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
            setHydratedDetails({
              overview: typeof record.overview === 'string' ? record.overview : undefined,
              runtime: typeof record.runtime === 'string' ? record.runtime : undefined,
              director: typeof record.director === 'string' ? record.director : undefined,
              releaseDate: typeof record.releaseDate === 'string' ? record.releaseDate : undefined,
              cast: Array.isArray(record.cast)
                ? record.cast.filter((c): c is string => typeof c === 'string')
                : undefined
            });
          }
        })
        .catch(() => {});
    }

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

  const persistSocialState = (
    nextReaction: string,
    nextComments: Array<{ id: string; text: string; createdAt: string }>
  ) => {
    const storageKey = `stardusty_detail_social:${media.media_type}:${media.id}`;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ reaction: nextReaction, comments: nextComments })
      );
    } catch {
      // Ignore storage error
    }
  };

  const handleToggleReaction = (emoji: string) => {
    const nextReaction = activeReaction === emoji ? '' : emoji;
    setActiveReaction(nextReaction);
    persistSocialState(nextReaction, comments);
  };

  const handleSubmitComment = (event: React.FormEvent) => {
    event.preventDefault();
    const text = commentDraft.trim();
    if (!text) return;
    const nextComments = [
      { id: `${Date.now()}`, text, createdAt: new Date().toLocaleDateString() },
      ...comments
    ].slice(0, 20);
    setComments(nextComments);
    setCommentDraft('');
    persistSocialState(activeReaction, nextComments);
  };

  const displayedEpisodes =
    episodeSortOrder === 'newest'
      ? [...(activeSeason?.episodes || [])].reverse()
      : activeSeason?.episodes || [];

  return (
    <div
      className="flix-detail-overlay fixed inset-0 z-50 bg-black overflow-y-auto animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flix-detail-panel relative min-h-full w-full bg-black text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-left floating frosted circular Back button */}
        <button
          onClick={onClose}
          className="fixed top-5 left-5 sm:top-6 sm:left-8 z-40 h-10 w-10 rounded-full border border-[#e297ad]/30 bg-[#100409]/80 hover:bg-[#861e3b]/80 hover:border-[#e297ad]/65 text-white backdrop-blur-xl flex items-center justify-center transition-colors focus:outline-none cursor-pointer shadow-lg"
          aria-label="Close dialog"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Full-bleed atmospheric backdrop header */}
        <div className="flix-detail-hero relative w-full overflow-hidden bg-black">
          <div className="absolute inset-0 z-0">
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
                className="w-full h-full object-cover object-center hd-thumbnail brightness-[1.03] text-transparent"
              />
            )}

            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 46% 42% at 14% 78%, rgba(196, 40, 82, 0.16), transparent 70%)'
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/32 to-transparent md:w-[58%]" />
            <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black via-black/68 to-transparent" />
            <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent" />
          </div>

          {/* 2-column hero bottom overlay: left title/actions/credits + right frosted glass spec card */}
          <div className="flix-detail-copy relative z-20 flex min-h-full flex-col justify-end pt-28 pb-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-8">
              <div className="lg:col-span-7 space-y-4">
                <h2 className="flix-detail-title text-white drop-shadow line-clamp-2 pr-4">
                  {detailLogoSrc ? (
                    <img
                      src={detailLogoSrc}
                      alt={media.title}
                      onError={() => setDetailLogoSrc('')}
                      className="max-h-[104px] sm:max-h-[120px] max-w-[340px] object-contain object-left"
                    />
                  ) : (
                    media.title
                  )}
                </h2>

                {media.genres.length > 0 && (
                  <p className="text-sm font-semibold text-[#e297ad]">
                    {media.genres.slice(0, 4).join(' · ')}
                  </p>
                )}

                {isUpcomingTrailerOnly && (
                  <p
                    data-testid="coming-soon-notice"
                    className="inline-flex items-center gap-2 rounded-full border border-[#e6537a]/45 bg-[#271823]/90 px-3.5 py-1 text-xs font-semibold text-[#ffd7e2]"
                  >
                    <span>
                      Coming Soon · Official Trailer Only
                      {formattedReleaseDate ? ` · Premieres ${formattedReleaseDate}` : ''}
                    </span>
                  </p>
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
                        initialEpisode: 1
                      });
                    }}
                    className="flix-detail-action-play flex items-center justify-center gap-2 rounded-full px-7 text-sm sm:text-base font-bold transition-all cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {isUpcomingTrailerOnly ? 'Official Trailer' : 'Play'}
                  </button>

                  <button
                    onClick={() => onToggleWatchlist(media.id)}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                    title={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                  >
                    {isWatchlisted ? <Check className="h-4 w-4 text-[#f3b8c8]" /> : <Plus className="h-4 w-4" />}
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
                    onClick={handleShare}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label="Share title"
                    title="Copy share link"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>

                  <button
                    onClick={() => onToggleLike(media.id)}
                    className={`flix-detail-action-icon cursor-pointer ${isLiked ? 'is-liked' : ''}`}
                    aria-label={isLiked ? 'Liked' : 'Like'}
                  >
                    <ThumbsUp className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                  </button>
                </div>

                {/* Comment & Reaction Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsCommentsOpen((open) => !open)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e297ad]/25 bg-[#100409]/75 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-[#380e1d] hover:border-[#e297ad]/55 cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-[#e297ad]" />
                    <span>Comment{comments.length > 0 ? ` (${comments.length})` : ''}</span>
                  </button>
                  {['🔥', '🤯', '😱', '😍', '👏'].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleToggleReaction(emoji)}
                      aria-pressed={activeReaction === emoji}
                      aria-label={`React ${emoji}`}
                      className={`grid h-8 w-8 place-items-center rounded-full border text-sm transition-all cursor-pointer ${
                        activeReaction === emoji
                          ? 'border-[#e297ad] bg-[#861e3b]/45 scale-105 shadow-[0_0_16px_rgba(196,40,82,0.45)]'
                          : 'border-[#e297ad]/20 bg-[#100409]/70 hover:bg-[#260914]'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                <p className="flix-detail-byline flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
                  {media.vote_average > 0 && (
                    <span className="text-[#f5b53f] font-semibold">★ {media.vote_average.toFixed(1)}</span>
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
                      <span className="rounded border border-[#e297ad]/30 bg-[#260914]/75 px-1.5 py-0.5 text-[11px] font-semibold text-[#f3c6d4]">
                        {media.age_rating}
                      </span>
                    </>
                  )}
                </p>

                {effectiveDirector && (
                  <p className="text-sm text-[#efe4e8]/90">
                    <span className="font-semibold text-[#b89fa8] mr-2">
                      {isMovie ? 'Director' : 'Created by'}
                    </span>
                    <span className="text-white">{effectiveDirector}</span>
                  </p>
                )}

                {effectiveCast && effectiveCast.length > 0 && (
                  <p className="text-sm leading-relaxed text-[#efe4e8]/90">
                    <span className="font-semibold text-[#b89fa8] mr-2">Starring</span>
                    <span className="text-white">{effectiveCast.slice(0, 6).join(', ')}</span>
                  </p>
                )}

                <div className="max-w-2xl pt-1">
                  <p
                    className={`text-sm sm:text-base leading-relaxed text-[#efe4e8] ${
                      isOverviewExpanded ? '' : 'line-clamp-2'
                    }`}
                  >
                    {effectiveOverview}
                  </p>
                  {effectiveOverview && effectiveOverview.length > 130 && (
                    <button
                      type="button"
                      onClick={() => setIsOverviewExpanded((prev) => !prev)}
                      className="mt-1 text-xs font-bold text-[#e297ad] hover:text-white cursor-pointer"
                    >
                      {isOverviewExpanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </div>
              </div>

              {/* Right floating frosted obsidian-wine spec card */}
              <div className="lg:col-span-5 lg:justify-self-end w-full lg:max-w-md">
                <div className="flix-detail-metadata rounded-2xl border border-[#e297ad]/20 bg-[#100409]/85 backdrop-blur-2xl p-5 shadow-[0_18px_50px_rgba(0,0,0,0.7)]">
                  <dl className="divide-y divide-[#e297ad]/12">
                    {effectiveRuntime && (
                      <div className="py-2.5 first:pt-0">
                        <dt>Runtime</dt>
                        <dd>{effectiveRuntime}</dd>
                      </div>
                    )}
                    {originalLanguage && (
                      <div className="py-2.5">
                        <dt>Language</dt>
                        <dd>{originalLanguage}</dd>
                      </div>
                    )}
                    {formattedReleaseDate && (
                      <div className="py-2.5">
                        <dt>Released</dt>
                        <dd>{formattedReleaseDate}</dd>
                      </div>
                    )}
                    <div className="py-2.5">
                      <dt>Genres</dt>
                      <dd>{media.genres.join(', ') || 'Feature'}</dd>
                    </div>
                    <div className="py-2.5">
                      <dt>Rating</dt>
                      <dd>
                        <span className="text-[#f5b53f]">★</span> {media.vote_average.toFixed(1)}
                        {media.vote_count > 0 && ` · ${media.vote_count.toLocaleString()} votes`}
                      </dd>
                    </div>
                    {ott && (
                      <div className="py-2.5 last:pb-0">
                        <dt>Streaming</dt>
                        <dd className="flex items-center gap-1.5">
                          <Tv className="h-3.5 w-3.5 text-[#e297ad]" />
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
            <div className="pt-4 border-t border-[#e297ad]/15">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-[#e297ad]" />
                  <h3 className="text-lg sm:text-xl font-bold text-white">
                    Episodes
                  </h3>
                  {activeSeason && (
                    <span className="text-xs text-zinc-400">
                      · {activeSeason.name} ({activeSeason.episodes.length} Episodes
                      {isLoadingSeasons ? ' · Updating...' : ''})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {seasons.length >= 1 && (
                    <select
                      value={selectedSeasonNum}
                      onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                      className="bg-[#16060b] border border-[#e297ad]/22 text-white text-xs font-bold rounded-full px-4 py-2 focus:outline-none focus:border-[#e297ad] cursor-pointer"
                    >
                      {seasons.map((s) => (
                        <option key={s.season_number} value={s.season_number}>
                          {s.name} ({s.episodes.length} Episodes)
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setEpisodeSortOrder((prev) => (prev === 'oldest' ? 'newest' : 'oldest'))
                    }
                    className="rounded-full border border-[#e297ad]/22 bg-[#16060b] px-4 py-2 text-xs font-semibold text-[#efe4e8] hover:bg-[#380e1d] hover:text-white cursor-pointer"
                  >
                    {episodeSortOrder === 'oldest' ? 'Oldest first' : 'Newest first'}
                  </button>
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
                          initialEpisode: ep.episode_number
                        });
                      }}
                      className="p-3 rounded-xl border border-[#e297ad]/15 bg-[#16060b] hover:bg-[#260914] hover:border-[#e297ad]/45 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="relative w-32 sm:w-36 aspect-video rounded-lg overflow-hidden bg-[#260914] shrink-0 flex items-center justify-center">
                          <Film className="w-5 h-5 text-[#b89fa8]" aria-hidden="true" />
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
                          <span className="absolute left-1.5 top-1.5 rounded bg-[#100409]/85 border border-[#e297ad]/25 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            E{ep.episode_number}
                          </span>
                          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <div className="w-9 h-9 rounded-full border border-[#f0a5b9]/55 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(196,40,82,0.5)]">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </div>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-white truncate">
                            {ep.episode_number}. {ep.title}
                          </p>
                          <p className="text-[11px] sm:text-xs text-[#b89fa8] line-clamp-2 mt-1">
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
                      <span className="text-xs text-[#b89fa8] shrink-0 tabular-nums">{ep.duration}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trailers & Extras */}
          <div className="pt-6 border-t border-[#e297ad]/15">
            <h3 className="text-lg sm:text-xl font-bold text-white mb-4">Trailers &amp; extras</h3>
            <button
              type="button"
              onClick={() => onWatchTrailer(media)}
              aria-label={`Play preview for ${media.title}`}
              className="group w-full max-w-[300px] text-left cursor-pointer"
            >
              <div className="relative aspect-video overflow-hidden rounded-xl border border-[#e297ad]/18 bg-[#16060b] group-hover:border-[#e297ad]/55 transition-colors">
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
                  <span className="grid h-11 w-11 place-items-center rounded-full border border-[#f0a5b9]/55 bg-gradient-to-br from-[#c42852] to-[#861e3b] text-white shadow-[0_8px_24px_rgba(196,40,82,0.5)] transition-transform group-hover:scale-110">
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  </span>
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-semibold text-white group-hover:text-[#f2b8c8] transition-colors">
                {media.title} — Official Trailer
              </p>
              <p className="text-xs text-[#b89fa8]">Trailer</p>
            </button>
          </div>

          {/* Comments Section */}
          {(isCommentsOpen || comments.length > 0) && (
            <div className="pt-6 border-t border-[#e297ad]/15 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg sm:text-xl font-bold text-white">Comments</h3>
                <span className="text-xs text-[#b89fa8]">
                  {comments.length} {comments.length === 1 ? 'note' : 'notes'} on this device
                </span>
              </div>
              <form onSubmit={handleSubmitComment} className="flex gap-2.5 max-w-2xl">
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Share your thoughts on this title..."
                  aria-label="Add comment"
                  className="flex-1 rounded-full border border-[#e297ad]/22 bg-[#16060b] px-4 py-2.5 text-sm text-white placeholder-[#8c6976] focus:outline-none focus:border-[#e297ad]"
                />
                <button
                  type="submit"
                  className="rounded-full bg-gradient-to-r from-[#c42852] to-[#861e3b] hover:from-[#d8315f] hover:to-[#9b2244] px-5 py-2.5 text-xs font-bold text-white cursor-pointer transition-all shadow-[0_4px_14px_rgba(196,40,82,0.42)]"
                >
                  Post
                </button>
              </form>
              {comments.length > 0 && (
                <div className="space-y-2 max-w-2xl">
                  {comments.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-[#e297ad]/15 bg-[#16060b] px-4 py-3 text-sm text-[#efe4e8]"
                    >
                      <p>{entry.text}</p>
                      <span className="mt-1 block text-[11px] text-[#b89fa8]">{entry.createdAt}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Cast & Crew Circular Strip */}
          {effectiveCast && effectiveCast.length > 0 && (
            <div className="pt-6 border-t border-[#e297ad]/15">
              <h3 className="text-lg sm:text-xl font-bold text-white mb-4">Cast &amp; crew</h3>
              <div className="flex items-start gap-5 overflow-x-auto no-scrollbar pb-2">
                {effectiveCast.slice(0, 12).map((actor) => {
                  const initials = actor
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() || '')
                    .join('');
                  return (
                    <div key={actor} className="flex w-24 shrink-0 flex-col items-center text-center">
                      <div className="grid h-20 w-20 place-items-center rounded-full border border-[#e297ad]/20 bg-[#16060b] text-lg font-bold text-[#f3c6d4] shadow-inner">
                        {initials || '★'}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs font-semibold text-white">
                        {actor}
                      </p>
                      <p className="text-[11px] text-[#b89fa8]">Cast</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* More Like This Recommendations */}
          {similarItems.length > 0 && (
            <div className="pt-6 border-t border-[#e297ad]/15">
              <h3 className="text-lg sm:text-xl font-bold text-white mb-4">More Like This</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {similarItems.slice(0, 6).map((item) => {
                  const simThumb = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w1280');
                  return (
                    <div
                      key={`${item.media_type}:${item.id}`}
                      onClick={() => onSelectSimilar(item)}
                      className="rounded-xl border border-[#e297ad]/15 bg-[#16060b] hover:bg-[#260914] hover:border-[#e297ad]/45 overflow-hidden cursor-pointer group transition-all"
                    >
                      <div className="relative aspect-video bg-[#16060b] flex items-center justify-center">
                        <Film className="w-6 h-6 text-[#b89fa8]" aria-hidden="true" />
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
                        <span className="absolute top-2 right-2 text-[10px] font-semibold text-white bg-[#100409]/82 border border-[#e297ad]/25 px-2 py-0.5 rounded-full backdrop-blur">
                          {item.runtime}
                        </span>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white truncate pr-2 group-hover:text-[#f2b8c8] transition-colors">
                            {item.title}
                          </span>
                          <span className="text-[#f5b53f] shrink-0 font-semibold">★ {item.vote_average.toFixed(1)}</span>
                        </div>
                        <p className="text-[11px] text-[#b89fa8] line-clamp-2">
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
