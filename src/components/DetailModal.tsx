import React, { useEffect, useState } from 'react';
import { X, Play, Plus, Check, ThumbsUp, Share2, Layers, Clapperboard, Tv, Film } from 'lucide-react';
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
  const [backdropFailed, setBackdropFailed] = useState<boolean>(false);
  const [attemptedBackdropResolve, setAttemptedBackdropResolve] = useState<boolean>(false);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!media) return;
    const initialBackdrop = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280');
    setBackdropSrc(initialBackdrop);
    setBackdropFailed(!initialBackdrop);
    setAttemptedBackdropResolve(false);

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
      };
    } else {
      setSeasons([]);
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
    backdropSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280');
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
  const releaseYear = formattedReleaseDate && releaseDate ? releaseDate.slice(0, 4) : undefined;
  const originalLanguage = media.original_language
    ? new Intl.DisplayNames(['en'], { type: 'language' }).of(media.original_language) ||
      media.original_language.toUpperCase()
    : undefined;

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      onNotify?.({
        title: 'Link Copied',
        description: `Ready to share ${media.title}`,
        type: 'success'
      });
    }
  };

  return (
    <div
      className="flix-detail-overlay fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flix-detail-panel relative bg-[#181818] border border-white/10 rounded-2xl max-w-[900px] w-full overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.85)] my-2 sm:my-auto text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-30 w-9 h-9 rounded-full bg-[#181818] hover:bg-[#2a2a2a] text-white flex items-center justify-center transition-colors focus:outline-none cursor-pointer"
          aria-label="Close dialog"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Hero Banner in Modal Blending Seamlessly into #181818 */}
        <div className="flix-detail-hero relative min-h-[250px] aspect-video sm:aspect-[16/9] max-h-[440px] w-full overflow-hidden bg-[#141414]">
          {!backdropFailed && detailBackdrop && (
            <img
              key={`${media.id}:${detailBackdrop}`}
              src={detailBackdrop}
              srcSet={getResponsiveSrcSet(detailBackdrop, 'hero')}
              sizes="(min-width: 1920px) 100vw, (min-width: 640px) 1280px, 100vw"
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
                    const resolvedUrl = candidate ? getOptimizedImageUrl(candidate, 'w1280') : '';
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
              className="w-full h-full object-cover hd-thumbnail text-transparent"
            />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-transparent to-transparent" />

          {/* Actions in Hero */}
          <div className="flix-detail-copy absolute left-0 right-0 top-[22.5svh] flex flex-col">
            <h2 className="flix-detail-title flix-display text-white drop-shadow line-clamp-2 pr-8">
              {media.title}
            </h2>

            <p className="flix-detail-byline flex flex-wrap items-center gap-x-2 gap-y-1">
              {media.director && <span>Directed by {media.director}</span>}
              {releaseYear && (
                <>
                  {media.director && <span aria-hidden="true">·</span>}
                  <span>{releaseYear}</span>
                </>
              )}
              {media.vote_average > 0 && (
                <>
                  {(media.director || releaseYear) && <span aria-hidden="true">·</span>}
                  <span>★ Rated {media.vote_average.toFixed(1)}</span>
                </>
              )}
            </p>

            <div className="flix-detail-actions flex flex-wrap items-center gap-3">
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
                className="flix-detail-action-play flex items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-bold text-black transition-colors hover:bg-white/80"
              >
                <Play className="h-4 w-4 fill-current" />
                Play
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="flix-detail-action-list flex items-center justify-center gap-2 rounded-full bg-white/10 px-6 font-semibold text-white transition-colors hover:bg-white/15"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="h-4 w-4 text-[#9fe2bb]" /> : <Plus className="h-4 w-4" />}
                <span>My List</span>
              </button>

              <button
                onClick={() => onWatchTrailer(media)}
                className="flix-detail-action-icon"
                aria-label="Trailer"
              >
                <Clapperboard className="h-5 w-5" />
                <span className="sr-only">Trailer</span>
              </button>

              <button
                onClick={handleShare}
                className="flix-detail-action-icon"
                aria-label="Share title"
              >
                <Share2 className="h-5 w-5" />
              </button>

              <button
                onClick={() => onToggleLike(media.id)}
                className={`flix-detail-action-icon ${isLiked ? 'is-liked' : ''}`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`h-5 w-5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flix-detail-body space-y-6 p-5 sm:px-10 sm:py-7">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Left 2 Cols: Info */}
            <div className="md:col-span-2 space-y-4">
              <p className="text-base leading-relaxed text-white">
                {media.overview}
              </p>
              {media.cast && media.cast.length > 0 && (
                <p className="text-sm leading-relaxed text-[#c9c8d6]">
                  <span className="font-semibold text-white">Starring </span>
                  {media.cast.join(', ')}
                </p>
              )}
            </div>

            <div className="flix-detail-metadata">
              <dl className="space-y-3">
                <div>
                  <dt>Genres</dt>
                  <dd>{media.genres.join(', ')}</dd>
                </div>
                {formattedReleaseDate && (
                  <div>
                    <dt>Released</dt>
                    <dd>{formattedReleaseDate}</dd>
                  </div>
                )}
                {originalLanguage && (
                  <div>
                    <dt>Original language</dt>
                    <dd>{originalLanguage}</dd>
                  </div>
                )}
                <div>
                  <dt>Rating</dt>
                  <dd>
                    ★ {media.vote_average.toFixed(1)}
                    {media.vote_count > 0 && ` · ${media.vote_count.toLocaleString()} votes`}
                  </dd>
                </div>
              </dl>
              {media.age_rating && (
                <p className="mt-4 text-xs text-[#8a8a98]">Rated {media.age_rating}</p>
              )}
              {(() => {
                const ottId = media.ott_platform || media.ott_platforms?.[0];
                const ott = ottId ? getOttPlatformById(ottId) : undefined;
                return ott ? (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-[#c9c8d6]">
                    <Tv className="h-3.5 w-3.5 text-[#a8c4ff]" />
                    Available on {ott.name}
                  </p>
                ) : null;
              })()}
            </div>
          </div>

          {/* Complete Multi-Season & Episode Selector for ALL TV Series */}
          {!isMovie && (
            <div className="pt-5 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#E50914]" />
                  <h3 className="text-lg font-bold text-white">
                    Episodes
                  </h3>
                  {activeSeason && (
                    <span className="text-xs text-[#b3b3b3]">
                      · {activeSeason.name} ({activeSeason.episodes.length} Episodes
                      {isLoadingSeasons ? ' · Updating...' : ''})
                    </span>
                  )}
                </div>

                {seasons.length >= 1 && (
                  <select
                    value={selectedSeasonNum}
                    onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                    className="bg-[#242424] border border-[#4d4d4d] text-white text-xs font-bold rounded-[4px] px-3 py-2 focus:outline-none focus:border-white cursor-pointer"
                  >
                    {seasons.map((s) => (
                      <option key={s.season_number} value={s.season_number}>
                        {s.name} ({s.episodes.length} Episodes)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="divide-y divide-[#404040] max-h-80 overflow-y-auto pr-1">
                {(activeSeason?.episodes || []).map((ep) => {
                  const epThumb = getOptimizedImageUrl(
                    ep.thumbnail || ep.still_path || media.backdrop_path || media.poster_path,
                    'w500'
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
                    className="p-3.5 hover:bg-[#333333] rounded-[4px] flex items-center justify-between gap-4 cursor-pointer transition-colors group"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span className="text-lg font-bold text-[#d2d2d2] w-6 text-center shrink-0">
                        {ep.episode_number}
                      </span>
                      <div className="relative w-28 sm:w-32 aspect-video rounded-[4px] overflow-hidden bg-[#141414] shrink-0 flex items-center justify-center">
                        <Film className="w-5 h-5 text-[#5a5a68]" aria-hidden="true" />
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
                                'w500'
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
                        <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <div className="w-9 h-9 rounded-full bg-black/75 border border-white flex items-center justify-center text-white">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </div>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          {ep.title}
                        </p>
                        <p className="text-[11px] sm:text-xs text-[#d2d2d2] line-clamp-2 mt-1">{ep.overview}</p>
                      </div>
                    </div>
                    <span className="text-xs text-[#d2d2d2] shrink-0 tabular-nums">{ep.duration}</span>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* More Like This Recommendations */}
          {similarItems.length > 0 && (
            <div className="pt-5 border-t border-white/10">
              <h3 className="text-lg font-bold text-white mb-4">More Like This</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {similarItems.slice(0, 6).map((item) => {
                  const simThumb = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w500');
                  return (
                  <div
                    key={`${item.media_type}:${item.id}`}
                    onClick={() => onSelectSimilar(item)}
                    className="bg-[#2f2f2f] rounded-[4px] overflow-hidden cursor-pointer group transition-all hover:bg-[#383838]"
                  >
                    <div className="relative aspect-video bg-[#141414] flex items-center justify-center">
                      <Film className="w-6 h-6 text-[#5a5a68]" aria-hidden="true" />
                      {simThumb && (
                        <img
                          key={`${item.id}:${simThumb}`}
                          src={simThumb}
                          alt={item.title}
                          onError={(e) => {
                            const target = e.currentTarget;
                            const posterFallback = item.poster_path
                              ? getOptimizedImageUrl(item.poster_path, 'w500')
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
                          className="absolute inset-0 w-full h-full object-cover text-transparent"
                        />
                      )}
                      <span className="absolute top-2 left-2 flix-kicker-mark">✦</span>
                      <span className="absolute top-2 right-2 text-[10px] font-semibold text-white bg-black/70 px-1.5 py-0.5 rounded-[2px]">
                        {item.runtime}
                      </span>
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#d7d9e3]">★ {item.vote_average.toFixed(1)}</span>
                        <span className="border border-white/40 px-1 text-[10px] text-[#dcdcdc]">
                          {item.age_rating}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-[#d2d2d2] line-clamp-2">{item.overview}</p>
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
