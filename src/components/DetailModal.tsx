import React, { useEffect, useState } from 'react';
import { X, Play, Plus, Check, ThumbsUp, Share2, Layers, Clapperboard } from 'lucide-react';
import { MediaItem, Season } from '../types/media';
import {
  fetchAllSeasonsForMedia,
  fetchSeasonEpisodesOnDemand,
  buildFallbackSeasons,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  VERIFIED_CINEMA_BACKDROPS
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
    setBackdropSrc(getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280'));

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
  const activeSeason =
    seasons.find((s) => s.season_number === selectedSeasonNum) || seasons[0];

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
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative bg-[#171717] border border-white/10 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl my-auto text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-30 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-transform hover:scale-110 focus:outline-none cursor-pointer"
          aria-label="Close dialog"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Hero Banner in Modal */}
        <div className="relative aspect-video sm:aspect-[21/9] w-full overflow-hidden bg-neutral-900">
          <img
            src={backdropSrc || getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w1280')}
            alt={media.title}
            onError={() => {
              const posterFallback = media.poster_path
                ? getOptimizedImageUrl(media.poster_path, 'w780')
                : '';
              if (posterFallback && backdropSrc !== posterFallback) {
                setBackdropSrc(posterFallback);
              } else {
                const seed = Number(media.tmdbId) || media.title.length;
                setBackdropSrc(
                  getOptimizedImageUrl(
                    VERIFIED_CINEMA_BACKDROPS[Math.abs(seed) % VERIFIED_CINEMA_BACKDROPS.length],
                    'w1280'
                  )
                );
              }
            }}
            className="w-full h-full object-cover hd-thumbnail filter brightness-95 contrast-[1.03]"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-[#171717] via-[#171717]/50 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#171717]/90 via-transparent to-transparent" />

          {/* Actions in Hero */}
          <div className="absolute bottom-6 left-6 right-6 flex flex-col justify-end">
            <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight mb-4 drop-shadow">
              {media.title}
            </h2>

            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  onClose();
                  onPlay({ ...media, seasons: seasons.length > 0 ? seasons : media.seasons });
                }}
                className="flex items-center gap-2 px-6 py-2.5 bg-white hover:bg-neutral-200 text-black font-bold text-sm rounded-md transition-all shadow-lg hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
                Play
              </button>

              <button
                onClick={() => onWatchTrailer(media)}
                className="flex items-center gap-2 px-4 py-2.5 bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-600 text-white font-semibold text-sm rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Clapperboard className="w-4 h-4" />
                Trailer
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="w-10 h-10 rounded-full bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-600 text-white flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="w-4 h-4 text-emerald-400" /> : <Plus className="w-4 h-4" />}
              </button>

              <button
                onClick={() => onToggleLike(media.id)}
                className={`w-10 h-10 rounded-full bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-600 flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${
                  isLiked ? 'text-[#f04452] border-[#f04452]' : 'text-white'
                }`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              </button>

              <button
                onClick={handleShare}
                className="w-10 h-10 rounded-full bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-600 text-neutral-300 hover:text-white flex items-center justify-center transition-transform hover:scale-110 ml-auto cursor-pointer"
                aria-label="Share title"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Left 2 Cols: Info */}
            <div className="md:col-span-2 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm font-semibold text-neutral-300 tabular-nums">
                {(media.release_date || media.first_air_date) && (
                  <>
                    <span>{media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="text-neutral-200">{media.age_rating}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {!isMovie && seasons.length > 0
                    ? `${seasons.length} Season${seasons.length > 1 ? 's' : ''}`
                    : media.runtime}
                </span>
              </div>

              <p className="text-sm text-neutral-200 leading-relaxed">
                {media.overview}
              </p>
            </div>

            {/* Right 1 Col: Cast & Specs */}
            <div className="space-y-3 text-xs text-neutral-400 border-t md:border-t-0 md:border-l border-neutral-800 md:pl-6 pt-4 md:pt-0">
              {media.cast && (
                <div>
                  <span className="text-neutral-500 block mb-0.5">Cast:</span>
                  <span className="text-neutral-300">{media.cast.join(', ')}</span>
                </div>
              )}
              {media.director && (
                <div>
                  <span className="text-neutral-500 block mb-0.5">Director:</span>
                  <span className="text-neutral-300">{media.director}</span>
                </div>
              )}
              <div>
                <span className="text-neutral-500 block mb-0.5">Genres:</span>
                <span className="text-neutral-300">{media.genres.join(', ')}</span>
              </div>
              <div>
                <span className="text-neutral-500 block mb-0.5">Maturity Rating:</span>
                <span className="text-neutral-300">Rated {media.age_rating}.</span>
              </div>
            </div>
          </div>

          {/* Complete Multi-Season & Episode Selector for ALL TV Series */}
          {!isMovie && (
            <div className="pt-4 border-t border-neutral-800">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#f04452]" />
                  <h3 className="text-base font-bold text-white">
                    Episodes · {activeSeason ? activeSeason.name : 'Season 1'}
                  </h3>
                  {activeSeason && (
                    <span className="text-xs text-neutral-400">
                      ({activeSeason.episodes.length} Episodes Available)
                    </span>
                  )}
                </div>

                {seasons.length >= 1 && (
                  <select
                    value={selectedSeasonNum}
                    onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                    className="bg-neutral-900 border border-neutral-700 text-white text-xs font-semibold rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#f04452] cursor-pointer"
                  >
                    {seasons.map((s) => (
                      <option key={s.season_number} value={s.season_number}>
                        {s.name} ({s.episodes.length} Episodes)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-2">
                {(activeSeason?.episodes || []).map((ep) => (
                  <div
                    key={ep.episode_number}
                    onClick={() => {
                      onClose();
                      onPlay({
                        ...media,
                        seasons: seasons.length > 0 ? seasons : media.seasons
                      });
                    }}
                    className="p-3 bg-neutral-900/60 hover:bg-neutral-800/80 rounded-lg flex items-center justify-between gap-4 cursor-pointer transition-colors border border-neutral-800/60 group"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="text-sm font-bold text-neutral-400 group-hover:text-[#f04452] w-6 text-center shrink-0">
                        {ep.episode_number}
                      </span>
                      <div className="relative w-28 sm:w-32 aspect-video rounded overflow-hidden bg-neutral-950 shrink-0 border border-neutral-800">
                        <img
                          src={getOptimizedImageUrl(
                            ep.thumbnail || ep.still_path || media.backdrop_path || media.poster_path,
                            'w500'
                          )}
                          alt={ep.title}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            const target = e.currentTarget;
                            const fallback = getOptimizedImageUrl(
                              media.backdrop_path || media.poster_path || VERIFIED_CINEMA_BACKDROPS[0],
                              'w500'
                            );
                            if (target.src !== fallback) {
                              target.src = fallback;
                            }
                          }}
                          className="w-full h-full object-cover filter brightness-90 group-hover:brightness-110 transition-all"
                        />
                        <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <div className="w-8 h-8 rounded-full bg-black/75 border border-white/80 flex items-center justify-center text-white">
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </div>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-white group-hover:text-[#f04452] truncate transition-colors">
                          {ep.title}
                        </p>
                        <p className="text-[11px] text-neutral-400 line-clamp-2 mt-0.5">{ep.overview}</p>
                      </div>
                    </div>
                    <span className="text-xs text-neutral-400 shrink-0 tabular-nums">{ep.duration}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* More Like This Recommendations */}
          {similarItems.length > 0 && (
            <div className="pt-4 border-t border-neutral-800">
              <h3 className="text-base font-bold text-white mb-3">More Like This</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {similarItems.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectSimilar(item)}
                    className="bg-neutral-900 rounded-lg overflow-hidden border border-neutral-800 hover:border-neutral-600 cursor-pointer group transition-all"
                  >
                    <div className="relative aspect-video bg-neutral-950">
                      <img
                        src={getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w500')}
                        alt={item.title}
                        onError={(e) => {
                          const target = e.currentTarget;
                          const fallback = getOptimizedImageUrl(
                            item.poster_path || VERIFIED_CINEMA_BACKDROPS[0],
                            'w500'
                          );
                          if (target.src !== fallback) {
                            target.src = fallback;
                          }
                        }}
                        className="w-full h-full object-cover filter brightness-95 group-hover:brightness-105 transition-all"
                      />
                      <div className="absolute top-2 right-2 text-[10px] font-bold text-emerald-400 bg-black/70 px-1.5 py-0.5 rounded">
                        {item.match_score}%
                      </div>
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[10px] text-neutral-400 mt-0.5 truncate">{item.genres.slice(0, 2).join(' · ')}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
