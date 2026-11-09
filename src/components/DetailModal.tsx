import React, { useEffect, useState } from 'react';
import { X, Play, Plus, Check, ThumbsUp, Share2, Layers, Clapperboard, Tv } from 'lucide-react';
import { MediaItem, Season } from '../types/media';
import { getOttPlatformById } from '../data/ottPlatforms';
import {
  fetchAllSeasonsForMedia,
  fetchSeasonEpisodesOnDemand,
  buildFallbackSeasons,
  getOptimizedImageUrl,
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
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative bg-[#181818] border border-white/10 rounded-[8px] max-w-[850px] w-full overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.95)] my-2 sm:my-auto text-left"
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
        <div className="relative min-h-[250px] aspect-video sm:aspect-[16/9] max-h-[440px] w-full overflow-hidden bg-[#141414]">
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
            className="w-full h-full object-cover hd-thumbnail"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-[#181818] via-[#181818]/45 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#181818]/85 via-transparent to-transparent" />

          {/* Actions in Hero */}
          <div className="absolute bottom-5 left-5 right-5 sm:bottom-8 sm:left-10 sm:right-10 flex flex-col justify-end">
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.28em] text-[#e5e5e5] uppercase mb-1.5">
              <span className="flix-kicker-mark">F</span>
              <span>{isMovie ? 'F I L M' : 'S E R I E S'}</span>
            </div>

            <h2 className="flix-display text-2xl sm:text-4xl md:text-5xl font-normal uppercase text-white tracking-[0.02em] mb-4 drop-shadow line-clamp-2 pr-8">
              {media.title}
            </h2>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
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
                className="flex items-center gap-2 px-5 sm:px-7 py-2 sm:py-2.5 bg-white hover:bg-white/80 text-black font-bold text-xs sm:text-sm rounded-[4px] transition-colors shadow-lg cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
                Play
              </button>

              <button
                onClick={() => onWatchTrailer(media)}
                className="flex items-center gap-2 px-4 sm:px-5 py-2 sm:py-2.5 bg-[#6d6d6eb3] hover:bg-[#6d6d6e66] text-white font-bold text-xs sm:text-sm rounded-[4px] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Clapperboard className="w-4 h-4" />
                Trailer
              </button>

              <button
                onClick={() => onToggleWatchlist(media.id)}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#2a2a2a]/85 hover:bg-[#2a2a2a] border-2 border-white/50 hover:border-white text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label={isWatchlisted ? 'Remove from My List' : 'Add to My List'}
              >
                {isWatchlisted ? <Check className="w-4 h-4 text-[#46d369]" /> : <Plus className="w-4 h-4" />}
              </button>

              <button
                onClick={() => onToggleLike(media.id)}
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#2a2a2a]/85 hover:bg-[#2a2a2a] border-2 flex items-center justify-center transition-colors cursor-pointer ${
                  isLiked ? 'text-[#E50914] border-[#E50914]' : 'text-white border-white/50 hover:border-white'
                }`}
                aria-label={isLiked ? 'Liked' : 'Like'}
              >
                <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              </button>

              <button
                onClick={handleShare}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#2a2a2a]/85 hover:bg-[#2a2a2a] border-2 border-white/50 hover:border-white text-white flex items-center justify-center transition-colors ml-auto cursor-pointer"
                aria-label="Share title"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:px-10 sm:py-7 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Left 2 Cols: Info */}
            <div className="md:col-span-2 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#bcbcbc] tabular-nums">
                <span className="text-[#46d369] font-bold">
                  {media.match_score || 98}% Match
                </span>
                {(media.release_date || media.first_air_date) && (
                  <span>{media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}</span>
                )}
                <span className="border border-white/40 px-1.5 py-0.2 text-[11px] leading-tight text-white">
                  {media.age_rating}
                </span>
                <span>
                  {!isMovie && seasons.length > 0
                    ? `${seasons.length} Season${seasons.length > 1 ? 's' : ''}`
                    : media.runtime}
                </span>
                <span className="border border-white/40 rounded-[2px] px-1.5 py-0.2 text-[10px] font-bold leading-tight text-white bg-white/10">
                  1080p Ultra HD
                </span>
                <span className="border border-white/40 rounded-[2px] px-1.5 py-0.2 text-[10px] font-bold leading-tight text-white bg-white/10">
                  Spatial Audio 5.1
                </span>
                <span className="border border-[#46d369]/50 rounded-[2px] px-1.5 py-0.2 text-[10px] font-bold leading-tight text-[#46d369] bg-[#46d369]/15">
                  Zero Ads
                </span>
                {(() => {
                  const ott = getOttPlatformById(media.ott_platform) ||
                    (media.category === 'anime' ? getOttPlatformById('crunchyroll') :
                     media.category === 'bollywood' ? getOttPlatformById('jio_hotstar') :
                     media.category === 'pakistani' ? getOttPlatformById('zee5') :
                     getOttPlatformById('netflix'));
                  if (!ott) return null;
                  return (
                    <span className="border border-white/20 rounded-[2px] px-1.5 py-0.2 text-[10px] font-bold leading-tight text-white bg-white/5 flex items-center gap-1">
                      <Tv className="w-2.5 h-2.5 text-[#F5C518]" />
                      <span>Streaming on {ott.name}</span>
                    </span>
                  );
                })()}
              </div>

              <p className="text-sm sm:text-[15px] text-white leading-relaxed">
                {media.overview}
              </p>
            </div>

            {/* Right 1 Col: Cast & Specs */}
            <div className="space-y-2.5 text-xs text-[#777777] border-t md:border-t-0 border-white/10 pt-4 md:pt-0">
              {media.cast && (
                <div>
                  <span className="text-[#777777]">Cast: </span>
                  <span className="text-white">{media.cast.join(', ')}</span>
                </div>
              )}
              {media.director && (
                <div>
                  <span className="text-[#777777]">Director: </span>
                  <span className="text-white">{media.director}</span>
                </div>
              )}
              <div>
                <span className="text-[#777777]">Genres: </span>
                <span className="text-white">{media.genres.join(', ')}</span>
              </div>
              <div>
                <span className="text-[#777777]">Maturity Rating: </span>
                <span className="text-white">Rated {media.age_rating}.</span>
              </div>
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
                {(activeSeason?.episodes || []).map((ep) => (
                  <div
                    key={ep.episode_number}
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
                      <div className="relative w-28 sm:w-32 aspect-video rounded-[4px] overflow-hidden bg-[#141414] shrink-0">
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
                          className="w-full h-full object-cover"
                        />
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
                ))}
              </div>
            </div>
          )}

          {/* More Like This Recommendations */}
          {similarItems.length > 0 && (
            <div className="pt-5 border-t border-white/10">
              <h3 className="text-lg font-bold text-white mb-4">More Like This</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {similarItems.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectSimilar(item)}
                    className="bg-[#2f2f2f] rounded-[4px] overflow-hidden cursor-pointer group transition-all hover:bg-[#383838]"
                  >
                    <div className="relative aspect-video bg-[#141414]">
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
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 flix-kicker-mark">F</span>
                      <span className="absolute top-2 right-2 text-[10px] font-semibold text-white bg-black/70 px-1.5 py-0.5 rounded-[2px]">
                        {item.runtime}
                      </span>
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#46d369] font-bold">{item.match_score || 97}% Match</span>
                        <span className="border border-white/40 px-1 text-[10px] text-[#dcdcdc]">
                          {item.age_rating}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-[#d2d2d2] line-clamp-2">{item.overview}</p>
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
