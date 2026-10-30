import React, { useEffect, useState } from 'react';
import { X, Play, Plus, Check, ThumbsUp, Share2 } from 'lucide-react';
import { MediaItem } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';

interface DetailModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onPlay: (item: MediaItem) => void;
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
  isWatchlisted,
  onToggleWatchlist,
  isLiked,
  onToggleLike,
  similarItems,
  onSelectSimilar,
  onNotify
}) => {
  const [backdropError, setBackdropError] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!media) return null;

  const isMovie = media.media_type === 'movie';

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
        className="relative bg-[#181818] border border-neutral-800 rounded-xl max-w-4xl w-full overflow-hidden shadow-2xl my-auto text-left"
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
          {!backdropError ? (
            <img
              src={media.backdrop_path}
              alt={media.title}
              onError={() => setBackdropError(true)}
              className="w-full h-full object-cover filter brightness-95"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-neutral-900 via-neutral-950 to-black">
              <span className="font-netflix text-4xl text-[#E50914] font-black">NETFLIX</span>
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-[#181818] via-[#181818]/50 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#181818]/90 via-transparent to-transparent" />

          {/* Actions in Hero */}
          <div className="absolute bottom-6 left-6 right-6 flex flex-col justify-end">
            <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight mb-4 drop-shadow">
              {media.title}
            </h2>

            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  playNetflixTaDumSound();
                  onClose();
                  onPlay(media);
                }}
                className="flex items-center gap-2 px-6 py-2.5 bg-white hover:bg-neutral-200 text-black font-bold text-sm rounded-md transition-all shadow-lg hover:scale-105 active:scale-95 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
                Play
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
                  isLiked ? 'text-[#E50914] border-red-500' : 'text-white'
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
              <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm font-semibold text-neutral-300">
                <span className="text-emerald-400 font-bold">{media.match_score}% Match</span>
                <span>·</span>
                <span>{media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4)}</span>
                <span>·</span>
                <span className="border border-neutral-600 px-1.5 py-0.5 text-xs rounded">{media.age_rating}</span>
                <span>·</span>
                <span>{media.runtime}</span>
                <span>·</span>
                <span className="border border-neutral-600 px-1 py-0.2 text-[10px] rounded font-bold">4K ULTRA HD</span>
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

          {/* TV Series Episodes List if available */}
          {!isMovie && media.seasons && media.seasons.length > 0 && (
            <div className="pt-4 border-t border-neutral-800">
              <h3 className="text-base font-bold text-white mb-3">Episodes · {media.seasons[0].name}</h3>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
                {media.seasons[0].episodes.map((ep) => (
                  <div
                    key={ep.episode_number}
                    onClick={() => {
                      onClose();
                      onPlay(media);
                    }}
                    className="p-3 bg-neutral-900/60 hover:bg-neutral-800/80 rounded-lg flex items-center justify-between gap-4 cursor-pointer transition-colors border border-neutral-800/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-sm font-bold text-neutral-400 w-6 shrink-0">{ep.episode_number}</span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{ep.title}</p>
                        <p className="text-[11px] text-neutral-400 line-clamp-1">{ep.overview}</p>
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
                        src={item.backdrop_path}
                        alt={item.title}
                        className="w-full h-full object-cover filter brightness-95 group-hover:brightness-105 transition-all"
                        referrerPolicy="no-referrer"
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
