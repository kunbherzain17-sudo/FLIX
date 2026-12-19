import React, { useState } from 'react';
import { X, Sparkles, Film, Play, Star, Compass } from 'lucide-react';
import { MediaItem } from '../types/media';

interface AiMoodCuratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: MediaItem[];
  onSelectMedia: (media: MediaItem) => void;
}

const VIBES = [
  { id: 'chill', label: 'Chill & Cozy', icon: '☕', desc: 'Relaxing slice of life, romance & heartwarming stories', filter: (m: MediaItem) => m.category === 'kdrama' || m.genres.some(g => /romance|drama|comedy/i.test(g)) },
  { id: 'action', label: 'Adrenaline Rush', icon: '🔥', desc: 'High-octane action blockbusters & epic fights', filter: (m: MediaItem) => m.genres.some(g => /action|sci-fi|adventure/i.test(g)) },
  { id: 'scifi', label: 'Mind-Bending Sci-Fi', icon: '🌌', desc: 'Cyberpunk, time travel & space adventures', filter: (m: MediaItem) => m.genres.some(g => /sci-fi|cyberpunk|mystery|time/i.test(g)) },
  { id: 'thrills', label: 'Late Night Thrills', icon: '🔪', desc: 'Psychological thrillers & survival horror', filter: (m: MediaItem) => m.genres.some(g => /horror|thriller|crime|mystery/i.test(g)) },
  { id: 'anime', label: 'Anime & Fantasy', icon: '⚔️', desc: 'Mythical quests & legendary animation', filter: (m: MediaItem) => m.category === 'anime' || m.genres.some(g => /anime|fantasy|animation/i.test(g)) },
  { id: 'dark', label: 'Dark & Moody', icon: '🌑', desc: 'Gritty crime dramas, revenge & neo-noir', filter: (m: MediaItem) => m.genres.some(g => /crime|noir|dark|tragedy/i.test(g)) }
];

export const AiMoodCuratorModal: React.FC<AiMoodCuratorModalProps> = ({
  isOpen,
  onClose,
  catalog,
  onSelectMedia
}) => {
  const [selectedVibeId, setSelectedVibeId] = useState<string>('action');
  const [customPrompt, setCustomPrompt] = useState<string>('');

  if (!isOpen) return null;

  const activeVibe = VIBES.find(v => v.id === selectedVibeId) || VIBES[0];
  const results = catalog.filter(activeVibe.filter).slice(0, 8);
  const fallbackResults = results.length > 0 ? results : catalog.slice(0, 8);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Mood & Vibe Curator"
      data-testid="ai-mood-curator-modal"
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl border border-white/15 bg-[#0e1017] text-white shadow-[0_32px_80px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-purple-900/20 via-transparent to-transparent">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-lg">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">AI Mood &amp; Vibe Curator</h2>
              <p className="text-xs text-white/55">Pick your mood and let Stardusty pick the ultimate watch</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mood Curator"
            className="grid h-9 w-9 place-items-center rounded-full bg-white/5 hover:bg-white/15 text-white/70 hover:text-white cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Vibe Pills */}
          <div className="space-y-2.5">
            <label className="text-xs font-bold uppercase tracking-wider text-white/50">
              Select Your Vibe
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {VIBES.map((v) => {
                const isSelected = selectedVibeId === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVibeId(v.id)}
                    className={`rounded-2xl p-3 text-left transition-all cursor-pointer border ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-600/20 text-white shadow-[0_8px_24px_rgba(99,102,241,0.25)]'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-white/80'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{v.icon}</span>
                      <span className="text-xs font-bold truncate">{v.label}</span>
                    </div>
                    <p className="mt-1 text-[10.5px] text-white/50 line-clamp-1">{v.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Curated Results */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-white/50 flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-indigo-400" />
                <span>Curated for {activeVibe.label}</span>
              </span>
              <span className="text-[11px] text-white/40">{fallbackResults.length} picks</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {fallbackResults.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelectMedia(item);
                    onClose();
                  }}
                  className="group relative rounded-2xl border border-white/10 bg-white/[0.03] hover:border-white/30 overflow-hidden cursor-pointer transition-all hover:scale-[1.02]"
                >
                  <div className="aspect-[2/3] w-full bg-black/60 overflow-hidden">
                    <img
                      src={item.poster_path || item.backdrop_path}
                      alt={item.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300">
                      <Star className="h-3 w-3 fill-current" />
                      <span>{item.vote_average?.toFixed(1) || '8.2'}</span>
                    </span>
                    <p className="text-xs font-bold text-white truncate mt-0.5">{item.title}</p>
                    <button
                      type="button"
                      className="mt-2 w-full inline-flex items-center justify-center gap-1 rounded-full bg-white text-[#0b0b0d] py-1.5 text-[11px] font-bold"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Watch</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
