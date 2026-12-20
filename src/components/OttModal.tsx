import React, { useState, useMemo } from 'react';
import { X, Tv, Check } from 'lucide-react';
import { OTT_PLATFORMS, OttPlatform } from '../data/ottPlatforms';
import { ServiceBrandLogo } from './ServiceBrandLogo';

interface OttModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPlatformId: string | null;
  onSelectPlatform: (platformId: string | null) => void;
}

export const OttModal: React.FC<OttModalProps> = ({
  isOpen,
  onClose,
  selectedPlatformId,
  onSelectPlatform
}) => {
  const [activeCategory, setActiveCategory] = useState<'all' | 'global' | 'anime'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredPlatforms = useMemo(() => {
    return OTT_PLATFORMS.filter((platform) => {
      const matchesCategory = activeCategory === 'all' || platform.category === activeCategory;
      const matchesSearch =
        !searchQuery.trim() ||
        platform.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        platform.tagline.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [activeCategory, searchQuery]);

  if (!isOpen) return null;

  const handleCardClick = (platform: OttPlatform) => {
    onSelectPlatform(platform.id);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ott-modal-title"
      className="flix-ott-backdrop fixed inset-0 z-[120] flex items-center justify-center bg-black/82 backdrop-blur-md p-3 sm:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="flix-ott-panel relative w-full max-w-5xl max-h-[90vh] bg-[#0a0b0f] border border-white/12 rounded-3xl shadow-[0_32px_90px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden text-white my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flix-ott-header flex items-center justify-between p-5 sm:px-7 sm:py-5 border-b border-white/10 bg-[#0e1016]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/12 flex items-center justify-center text-white">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h2 id="ott-modal-title" className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                Streaming Platforms
              </h2>
              <p className="text-xs text-white/55">
                Browse titles by network
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 ml-4"
            aria-label="Close Streaming Platforms"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter bar & Search */}
        <div className="flix-ott-filter px-5 sm:px-7 py-3 border-b border-white/[0.08] bg-[#0a0b0f] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5">
            {[
              { id: 'all', label: `All (${OTT_PLATFORMS.length})` },
              { id: 'global', label: 'Streaming Giants' },
              { id: 'anime', label: 'Anime' }
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id as 'all' | 'global' | 'anime')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeCategory === cat.id
                    ? 'bg-white text-[#0b0b0d] font-bold'
                    : 'bg-[#14151b] text-white/75 border border-white/10 hover:text-white hover:bg-white/10'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {selectedPlatformId && (
              <button
                onClick={() => {
                  onSelectPlatform(null);
                  onClose();
                }}
                className="text-xs text-white/75 hover:text-white hover:underline font-semibold cursor-pointer shrink-0"
              >
                Clear filter
              </button>
            )}
            <input
              type="text"
              placeholder="Filter platforms..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-48 bg-[#14151b] border border-white/12 rounded-full px-3.5 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-white/35"
            />
          </div>
        </div>

        {/* Responsive Grid */}
        <div className="flix-ott-grid p-4 sm:p-7 overflow-y-auto max-h-[65vh]">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {filteredPlatforms.map((platform) => {
              const isSelected = selectedPlatformId === platform.id;
              return (
                <button
                  key={platform.id}
                  onClick={() => handleCardClick(platform)}
                  aria-pressed={isSelected}
                  className={`relative group rounded-2xl p-3 flex flex-col items-center justify-between text-center transition-all duration-200 cursor-pointer border ${
                    isSelected
                      ? 'bg-white/[0.12] border-white shadow-[0_8px_24px_rgba(0,0,0,0.6)]'
                      : 'bg-[#121319] hover:bg-[#191b24] border-white/10 hover:border-white/25'
                  }`}
                  title={`${platform.name} · ${platform.tagline}`}
                >
                  {isSelected && (
                    <div className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white text-[#0b0b0d] flex items-center justify-center shadow-md z-10">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}

                  <ServiceBrandLogo
                    platform={platform}
                    size="lg"
                    className="mb-2.5 group-hover:scale-[1.03] transition-transform duration-200"
                  />

                  <p className="text-xs sm:text-[13px] font-bold text-white line-clamp-1 leading-tight">
                    {platform.name}
                  </p>
                </button>
              );
            })}
          </div>

          {filteredPlatforms.length === 0 && (
            <div className="py-12 text-center text-white/55">
              <p className="text-sm font-semibold">No platform matched "{searchQuery}".</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('all');
                }}
                className="mt-2 text-xs text-white/80 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>

        {/* Footer info strip */}
        <div className="flix-ott-footer p-4 px-6 border-t border-white/[0.08] bg-[#0e1016] flex items-center justify-between text-xs text-white/60 gap-3">
          <span>{OTT_PLATFORMS.length} streaming platforms</span>
          <button
            onClick={onClose}
            className="px-5 py-1.5 rounded-full bg-white hover:bg-[#e8e8ea] text-[#0b0b0d] font-bold text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
