import React, { useMemo, useState } from 'react';
import {
  X,
  Wand2,
  Flame,
  Coffee,
  Orbit,
  Moon,
  Swords,
  Skull,
  Play,
  Star,
  Search
} from 'lucide-react';
import { MediaItem } from '../types/media';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';

interface AiMoodCuratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: MediaItem[];
  onSelectMedia: (media: MediaItem) => void;
}

interface VibePreset {
  id: string;
  label: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
  filter: (m: MediaItem) => boolean;
}

const VIBES: VibePreset[] = [
  {
    id: 'action',
    label: 'Adrenaline',
    subtitle: 'High-stakes action & sci-fi',
    Icon: Flame,
    filter: (m) => m.genres.some((g) => /action|adventure|sci-fi/i.test(g))
  },
  {
    id: 'chill',
    label: 'Chill & Cozy',
    subtitle: 'Warm dramas, romance & comedy',
    Icon: Coffee,
    filter: (m) =>
      m.category === 'kdrama' || m.genres.some((g) => /romance|drama|comedy/i.test(g))
  },
  {
    id: 'scifi',
    label: 'Mind-Bending',
    subtitle: 'Sci-fi, mystery & twists',
    Icon: Orbit,
    filter: (m) => m.genres.some((g) => /sci-fi|mystery|fantasy/i.test(g))
  },
  {
    id: 'thrills',
    label: 'Late Night',
    subtitle: 'Thrillers, suspense & horror',
    Icon: Skull,
    filter: (m) => m.genres.some((g) => /horror|thriller|crime/i.test(g))
  },
  {
    id: 'anime',
    label: 'Anime Worlds',
    subtitle: 'Shonen, fantasy & animation',
    Icon: Swords,
    filter: (m) =>
      m.category === 'anime' || m.genres.some((g) => /anime|animation|fantasy/i.test(g))
  },
  {
    id: 'dark',
    label: 'Dark & Gritty',
    subtitle: 'Neo-noir, crime & antiheroes',
    Icon: Moon,
    filter: (m) => m.genres.some((g) => /crime|war|history|thriller/i.test(g))
  }
];

export const AiMoodCuratorModal: React.FC<AiMoodCuratorModalProps> = ({
  isOpen,
  onClose,
  catalog,
  onSelectMedia
}) => {
  const [selectedVibeId, setSelectedVibeId] = useState<string>('action');
  const [moodQuery, setMoodQuery] = useState<string>('');

  const activeVibe = VIBES.find((v) => v.id === selectedVibeId) || VIBES[0];

  const curatedResults = useMemo(() => {
    const q = moodQuery.trim().toLowerCase();
    const vibePool = catalog.filter(activeVibe.filter);
    const filtered = q
      ? catalog.filter(
          (m) =>
            m.title.toLowerCase().includes(q) ||
            m.overview.toLowerCase().includes(q) ||
            m.genres.some((g) => g.toLowerCase().includes(q)) ||
            (m.category || '').toLowerCase().includes(q)
        )
      : vibePool;

    const list = filtered.length > 0 ? filtered : vibePool.length > 0 ? vibePool : catalog;
    return [...list]
      .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))
      .slice(0, 8);
  }, [catalog, activeVibe, moodQuery]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mood Curator"
      data-testid="ai-mood-curator-modal"
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/84 backdrop-blur-md p-3 sm:p-5 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-3xl border border-white/12 bg-[#0a0b0f] text-white shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-white/10 bg-[#0e1016] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#0b0b0d] shadow-md shrink-0">
              <Wand2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                Mood Curator
              </h2>
              <p className="text-xs text-white/55">
                Match your mood in seconds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mood Curator"
            className="grid h-9 w-9 place-items-center rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/15 text-white/75 hover:text-white cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {/* Quick Mood Filter Input */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
            <input
              type="text"
              value={moodQuery}
              onChange={(e) => setMoodQuery(e.target.value)}
              placeholder="Filter by mood, genre, or keyword (e.g. heist, anime, space)..."
              aria-label="Filter picks by mood or keyword"
              className="w-full rounded-xl border border-white/12 bg-[#121319] pl-10 pr-9 py-2.5 text-xs sm:text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/35"
            />
            {moodQuery && (
              <button
                type="button"
                onClick={() => setMoodQuery('')}
                aria-label="Clear mood filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 grid h-6 w-6 place-items-center rounded-full text-white/55 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Vibe Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {VIBES.map(({ id, label, subtitle, Icon }) => {
              const isSelected = !moodQuery.trim() && selectedVibeId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setMoodQuery('');
                    setSelectedVibeId(id);
                  }}
                  className={`rounded-2xl p-3 text-left transition-all cursor-pointer border flex items-start gap-2.5 ${
                    isSelected
                      ? 'border-white bg-white text-[#0b0b0d] shadow-[0_8px_24px_rgba(255,255,255,0.12)]'
                      : 'border-white/10 bg-[#121319] hover:bg-[#191b24] hover:border-white/25 text-white'
                  }`}
                >
                  <span
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                      isSelected ? 'bg-[#0b0b0d] text-white' : 'bg-white/[0.08] text-white/85'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold truncate">{label}</p>
                    <p
                      className={`mt-0.5 text-[10.5px] line-clamp-1 ${
                        isSelected ? 'text-[#0b0b0d]/70' : 'text-white/50'
                      }`}
                    >
                      {subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Curated Picks */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-white/55">
                {moodQuery.trim() ? `Matches for "${moodQuery.trim()}"` : `${activeVibe.label} Picks`}
              </span>
              <span className="text-[11px] text-white/45 tabular-nums">
                {curatedResults.length} titles
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {curatedResults.map((item) => {
                const imgSrc = getOptimizedImageUrl(item.poster_path || item.backdrop_path, 'w500');
                return (
                  <button
                    key={`${item.media_type}:${item.id}`}
                    type="button"
                    onClick={() => {
                      onSelectMedia(item);
                      onClose();
                    }}
                    className="group relative rounded-2xl border border-white/10 bg-[#121319] hover:border-white/35 overflow-hidden cursor-pointer text-left transition-transform duration-200 hover:scale-[1.02]"
                  >
                    <div className="aspect-[2/3] w-full bg-[#070709] overflow-hidden">
                      {imgSrc && (
                        <img
                          src={imgSrc}
                          alt={item.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          loading="lazy"
                        />
                      )}
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent flex flex-col justify-end p-2.5">
                      {item.vote_average > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#f5c451]">
                          <Star className="h-2.5 w-2.5 fill-current" />
                          <span>{item.vote_average.toFixed(1)}</span>
                        </span>
                      )}
                      <p className="text-xs font-bold text-white line-clamp-1 mt-0.5">
                        {item.title}
                      </p>
                      <span className="mt-1.5 inline-flex items-center justify-center gap-1 rounded-full bg-white text-[#0b0b0d] py-1 text-[10.5px] font-extrabold opacity-90 group-hover:opacity-100">
                        <Play className="h-2.5 w-2.5 fill-current" />
                        <span>View</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
