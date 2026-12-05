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
import { shareMedia } from '../utils/mediaSharing';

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
  onNotify
}) => {
  const [backdropSrc, setBackdropSrc] = useState<string>('');
  const [detailLogoSrc, setDetailLogoSrc] = useState<string>('');
  const [backdropFailed, setBackdropFailed] = useState<boolean>(false);
  const [attemptedBackdropResolve, setAttemptedBackdropResolve] = useState<boolean>(false);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const [episodeSortOrder, setEpisodeSortOrder] = useState<'oldest' | 'newest'>('oldest');
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);
  const [isOverviewExpanded, setIsOverviewExpanded] = useState<boolean>(false);
  const [isCommentsOpen, setIsCommentsOpen] = useState<boolean>(false);
  const [commentDraft, setCommentDraft] = useState<string>('');
  const [comments, setComments] = useState<Array<{ id: string; text: string; createdAt: string }>>([]);
  const [activeReaction, setActiveReaction] = useState<string>('');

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

    const storageKey = `stardusty_detail_social:${media.media_type}:${media.id}`;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      setActiveReaction(typeof saved.reaction === 'string' ? saved.reaction : '');
      setComments(Array.isArray(saved.comments) ? saved.comments : []);
    } catch {
      setActiveReaction('');
      setComments([]);
    }

    const logoController = new AbortController();
    if (Number.isSafeInteger(media.tmdbId) && media.tmdbId > 0 && media.tmdbId < 90000000) {
      haFetch(
        endpointRegistry.resolveApiUrl(`${API_PATHS.titleLogo}?type=${media.media_type}&id=${media.tmdbId}`),
        { signal: logoController.signal }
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
  const detailBackdrop =
    backdropSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
  const activeSeason =
    seasons.find((s) => s.season_number === selectedSeasonNum) || seasons[0];
  const releaseDate = media.release_date || media.first_air_date;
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
  const originalLanguage = media.original_language
    ? new Intl.DisplayNames(['en'], { type: 'language' }).of(media.original_language) ||
      media.original_language.toUpperCase()
    : undefined;

  const ottId = media.ott_platform || media.ott_platforms?.[0];
  const ott = ottId ? getOttPlatformById(ottId) : undefined;

  const handleShare = async () => {
    const res = await shareMedia(media, {
      season: media.media_type === 'tv' ? selectedSeasonNum : undefined
    });
    if (res.success) {
      onNotify?.({
        title: res.method === 'native' ? 'Shared' : 'Link Copied',
        description: `Link to stream ${media.title} copied! Send to friends.`,
        type: 'success'
      });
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
        {/* Top-left floating frosted circular Back button (SweetFox 1:1) */}
        <button
          onClick={onClose}
          className="fixed top-5 left-5 sm:top-6 sm:left-8 z-40 h-10 w-10 rounded-full border border-[#801d37]/55 bg-[#120409]/85 hover:bg-[#3a0c1a] text-white backdrop-blur-xl flex items-center justify-center transition-colors focus:outline-none cursor-pointer shadow-lg"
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
                    ? getOptimizedImageUrl(media.poster_path, 'w780')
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
                className="w-full h-full object-cover object-center hd-thumbnail text-transparent"
              />
            )}

            <div className="absolute inset-0 bg-gradient-to-r from-[#050102] via-[#0a0205]/70 to-transparent md:w-[78%]" />
            <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black via-black/85 to-transparent" />
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 to-transparent" />
          </div>

          {/* SweetFox 2-column hero bottom overlay: left title/actions/credits + right frosted glass spec card */}
          <div className="flix-detail-copy relative z-20 flex min-h-full flex-col justify-end pt-28 pb-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-8">
              <div className="lg:col-span-7 space-y-4">
                <h2 className="flix-detail-title flix-display text-[#f8f4f5] drop-shadow line-clamp-2 pr-4">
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
                  <p className="text-sm font-semibold text-[#e2d4d9]">
                    {media.genres.slice(0, 4).join(' · ')}
                  </p>
                )}

                <div className="flix-detail-actions flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    onClick={() => {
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
                    Play
                  </button>

                  <button
                    onClick={() => onToggleWatchlist(media.id)}
                    className="flix-detail-action-icon cursor-pointer"
                    aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                    title={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
                  >
                    {isWatchlisted ? <Check className="h-4 w-4 text-[#d78a9e]" /> : <Plus className="h-4 w-4" />}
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

                {/* SweetFox Comment & Reaction Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsCommentsOpen((open) => !open)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#801d37]/50 bg-[#120409]/85 px-3.5 text-xs font-semibold text-[#f8f4f5] backdrop-blur-md transition-colors hover:bg-[#3a0c1a] cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-[#d78a9e]" />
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
                          ? 'border-[#d78a9e] bg-[#68172e] scale-105'
                          : 'border-[#801d37]/40 bg-[#120409]/75 hover:bg-[#2a0a15]'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                <p className="flix-detail-byline flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
                  {media.vote_average > 0 && (
                    <span className="text-[#d78a9e]">★ {media.vote_average.toFixed(1)}</span>
                  )}
                  {releaseYear && (
                    <>
                      {media.vote_average > 0 && <span aria-hidden="true">·</span>}
                      <span>{releaseYear}</span>
                    </>
                  )}
                  {media.runtime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{media.runtime}</span>
                    </>
                  )}
                  {media.age_rating && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="rounded border border-[#801d37]/60 bg-[#16060b]/80 px-1.5 py-0.5 text-[11px] font-semibold text-[#e2d4d9]">
                        {media.age_rating}
                      </span>
                    </>
                  )}
                </p>

                {media.director && (
                  <p className="text-sm text-[#c9b4bc]">
                    <span className="font-semibold text-[#8d727b] mr-2">
                      {isMovie ? 'Director' : 'Created by'}
                    </span>
                    <span className="text-[#f8f4f5]">{media.director}</span>
                  </p>
                )}

                {media.cast && media.cast.length > 0 && (
                  <p className="text-sm leading-relaxed text-[#c9b4bc]">
                    <span className="font-semibold text-[#8d727b] mr-2">Starring</span>
                    <span className="text-[#f8f4f5]">{media.cast.slice(0, 6).join(', ')}</span>
                  </p>
                )}

                <div className="max-w-2xl pt-1">
                  <p
                    className={`text-sm sm:text-base leading-relaxed text-[#e2d4d9] ${
                      isOverviewExpanded ? '' : 'line-clamp-2'
                    }`}
                  >
                    {media.overview}
                  </p>
                  {media.overview && media.overview.length > 130 && (
                    <button
                      type="button"
                      onClick={() => setIsOverviewExpanded((prev) => !prev)}
                      className="mt-1 text-xs font-bold text-[#f8f4f5] hover:text-[#d78a9e] cursor-pointer"
                    >
                      {isOverviewExpanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </div>
              </div>

              {/* Right floating frosted burgundy spec card (SweetFox detail layout) */}
              <div className="lg:col-span-5 lg:justify-self-end w-full lg:max-w-md">
                <div className="flix-detail-metadata rounded-2xl border border-[#801d37]/45 bg-[#120409]/78 backdrop-blur-2xl p-5 shadow-[0_18px_50px_rgba(0,0,0,0.65)]">
                  <dl className="divide-y divide-[#801d37]/25">
                    {media.runtime && (
                      <div className="py-2.5 first:pt-0">
                        <dt>Runtime</dt>
                        <dd>{media.runtime}</dd>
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
                        ★ {media.vote_average.toFixed(1)}
                        {media.vote_count > 0 && ` · ${media.vote_count.toLocaleString()} votes`}
                      </dd>
                    </div>
                    {ott && (
                      <div className="py-2.5 last:pb-0">
                        <dt>Streaming</dt>
                        <dd className="flex items-center gap-1.5">
                          <Tv className="h-3.5 w-3.5 text-[#d78a9e]" />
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
            <div className="pt-4 border-t border-[#801d37]/30">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-[#d78a9e]" />
                  <h3 className="text-lg sm:text-xl font-bold text-[#f8f4f5]">
                    Episodes
                  </h3>
                  {activeSeason && (
                    <span className="text-xs text-[#b69da5]">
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
                      className="bg-[#16060b] border border-[#801d37]/50 text-[#f8f4f5] text-xs font-bold rounded-full px-4 py-2 focus:outline-none focus:border-[#d78a9e] cursor-pointer"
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
                    className="rounded-full border border-[#801d37]/50 bg-[#16060b] px-4 py-2 text-xs font-semibold text-[#e2d4d9] hover:bg-[#2a0a15] hover:text-white cursor-pointer"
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
                      className="p-3 rounded-xl border border-[#801d37]/30 bg-[#100409] hover:bg-[#2a0a15] hover:border-[#d78a9e]/50 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="relative w-32 sm:w-36 aspect-video rounded-lg overflow-hidden bg-[#16060b] shrink-0 flex items-center justify-center">
                          <Film className="w-5 h-5 text-[#8d727b]" aria-hidden="true" />
                          {epThumb && (
                            <img
                              key={`${media.id}:${selectedSeasonNum}:${ep.episode_number}:${epThumb}`}
                              src={epThumb}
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
                                  target.srcset = '';
                                  target.src = primaryFallback;
                                } else {
                                  target.style.display = 'none';
                                }
                              }}
                              className="absolute inset-0 w-full h-full object-cover text-transparent"
                            />
                          )}
                          <span className="absolute left-1.5 top-1.5 rounded bg-[#080205]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            E{ep.episode_number}
                          </span>
                          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <div className="w-9 h-9 rounded-full bg-[#861e3b] border border-[#d78a9e]/50 flex items-center justify-center text-white shadow-lg">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </div>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[#f8f4f5] truncate">
                            {ep.episode_number}. {ep.title}
                          </p>
                          <p className="text-[11px] sm:text-xs text-[#b69da5] line-clamp-2 mt-1">
                            {ep.overview}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-[#8d727b] shrink-0 tabular-nums">{ep.duration}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trailers & Extras (SweetFox Detail section) */}
          <div className="pt-6 border-t border-[#801d37]/30">
            <h3 className="text-lg sm:text-xl font-bold text-[#f8f4f5] mb-4">Trailers &amp; extras</h3>
            <button
              type="button"
              onClick={() => onWatchTrailer(media)}
              aria-label={`Play preview for ${media.title}`}
              className="group w-full max-w-[300px] text-left cursor-pointer"
            >
              <div className="relative aspect-video overflow-hidden rounded-xl border border-[#801d37]/35 bg-[#120409]">
                {detailBackdrop && (
                  <img
                    src={detailBackdrop}
                    alt={`${media.title} trailer`}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-white/20 border border-white/30 backdrop-blur-md text-white transition-transform group-hover:scale-110">
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  </span>
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-semibold text-[#f8f4f5]">{media.title} — Official Trailer</p>
              <p className="text-xs text-[#8d727b]">Trailer</p>
            </button>
          </div>

          {/* Comments Section */}
          {(isCommentsOpen || comments.length > 0) && (
            <div className="pt-6 border-t border-[#801d37]/30 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg sm:text-xl font-bold text-[#f8f4f5]">Comments</h3>
                <span className="text-xs text-[#8d727b]">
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
                  className="flex-1 rounded-full border border-[#801d37]/50 bg-[#120409] px-4 py-2.5 text-sm text-[#f8f4f5] placeholder-[#8d727b] focus:outline-none focus:border-[#d78a9e]"
                />
                <button
                  type="submit"
                  className="rounded-full bg-[#861e3b] hover:bg-[#a02a48] px-5 py-2.5 text-xs font-bold text-white cursor-pointer transition-colors"
                >
                  Post
                </button>
              </form>
              {comments.length > 0 && (
                <div className="space-y-2 max-w-2xl">
                  {comments.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-[#801d37]/30 bg-[#100409] px-4 py-3 text-sm text-[#e2d4d9]"
                    >
                      <p>{entry.text}</p>
                      <span className="mt-1 block text-[11px] text-[#8d727b]">{entry.createdAt}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Cast & Crew Circular Strip (SweetFox Detail 1:1) */}
          {media.cast && media.cast.length > 0 && (
            <div className="pt-6 border-t border-[#801d37]/30">
              <h3 className="text-lg sm:text-xl font-bold text-[#f8f4f5] mb-4">Cast &amp; crew</h3>
              <div className="flex items-start gap-5 overflow-x-auto no-scrollbar pb-2">
                {media.cast.slice(0, 12).map((actor) => {
                  const initials = actor
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() || '')
                    .join('');
                  return (
                    <div key={actor} className="flex w-24 shrink-0 flex-col items-center text-center">
                      <div className="grid h-20 w-20 place-items-center rounded-full border border-[#801d37]/45 bg-[#16060b] text-lg font-bold text-[#d78a9e] shadow-inner">
                        {initials || '★'}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs font-semibold text-[#f8f4f5]">
                        {actor}
                      </p>
                      <p className="text-[11px] text-[#8d727b]">Cast</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* More Like This Recommendations (16:9 landscape SweetFox grid) */}
          {similarItems.length > 0 && (
            <div className="pt-6 border-t border-[#801d37]/30">
              <h3 className="text-lg sm:text-xl font-bold text-[#f8f4f5] mb-4">More Like This</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {similarItems.slice(0, 6).map((item) => {
                  const simThumb = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w1280');
                  return (
                    <div
                      key={`${item.media_type}:${item.id}`}
                      onClick={() => onSelectSimilar(item)}
                      className="rounded-xl border border-[#801d37]/30 bg-[#100409] hover:bg-[#210812] hover:border-[#d78a9e]/50 overflow-hidden cursor-pointer group transition-all"
                    >
                      <div className="relative aspect-video bg-[#16060b] flex items-center justify-center">
                        <Film className="w-6 h-6 text-[#8d727b]" aria-hidden="true" />
                        {simThumb && (
                          <img
                            key={`${item.id}:${simThumb}`}
                            src={simThumb}
                            alt={item.title}
                            onError={(e) => {
                              const target = e.currentTarget;
                              const posterFallback = item.poster_path
                                ? getOptimizedImageUrl(item.poster_path, 'w780')
                                : '';
                              if (
                                posterFallback &&
                                !target.dataset.simFallbackTried &&
                                target.src !== posterFallback
                              ) {
                                target.dataset.simFallbackTried = '1';
                                target.srcset = '';
                                target.src = posterFallback;
                              } else {
                                target.style.display = 'none';
                              }
                            }}
                            className="absolute inset-0 w-full h-full object-cover text-transparent transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        )}
                        <span className="absolute top-2 right-2 text-[10px] font-semibold text-white bg-[#080205]/80 border border-[#801d37]/40 px-2 py-0.5 rounded-full backdrop-blur">
                          {item.runtime}
                        </span>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#f8f4f5] truncate pr-2">{item.title}</span>
                          <span className="text-[#d78a9e] shrink-0">★ {item.vote_average.toFixed(1)}</span>
                        </div>
                        <p className="text-[11px] text-[#b69da5] line-clamp-2">{item.overview}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
