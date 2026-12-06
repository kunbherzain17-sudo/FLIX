import React, { useState, useMemo } from 'react';
import { X, Clapperboard, Film, Tv, Sparkles, Check, ChevronRight } from 'lucide-react';
import { OTT_PLATFORMS, OttPlatform } from '../data/ottPlatforms';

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
  const [activeCategory, setActiveCategory] = useState<'all' | 'indian' | 'global' | 'regional' | 'anime' | 'documentary' | 'free'>('all');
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
      className="flix-ott-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="flix-ott-panel relative w-full max-w-7xl max-h-[92vh] bg-[#100409] border border-[#e297ad]/20 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flix-ott-header flex items-start justify-between p-5 sm:p-7 border-b border-[#e297ad]/15 bg-[#16060b]">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#861e3b]/30 border border-[#e297ad]/35 flex items-center justify-center text-[#e297ad]">
                <Clapperboard className="w-4 h-4" />
              </div>
              <h2 id="ott-modal-title" className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                OTT Platforms
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#b89fa8]">
              Popular streaming providers based on watch data. Select any platform to explore its movies & series.
            </p>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full border border-[#e297ad]/20 bg-[#260914] hover:bg-[#380e1d] text-[#efe4e8] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 ml-4"
            aria-label="Close OTT Platforms Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter bar & Search */}
        <div className="flix-ott-filter px-5 sm:px-7 py-3 border-b border-[#e297ad]/14 bg-[#100409] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5">
            {[
              { id: 'all', label: 'All Platforms (45+)' },
              { id: 'indian', label: 'Desi & Bollywood' },
              { id: 'global', label: 'Global Giants' },
              { id: 'regional', label: 'South & Regional' },
              { id: 'anime', label: 'Anime & Asian' },
              { id: 'documentary', label: 'Documentaries' },
              { id: 'free', label: 'Free & Fast' }
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id as any)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  activeCategory === cat.id
                    ? 'bg-gradient-to-r from-[#c42852] to-[#861e3b] text-white shadow-[0_4px_14px_rgba(196,40,82,0.42)] font-bold'
                    : 'bg-[#16060b] text-[#efe4e8] border border-[#e297ad]/16 hover:text-white hover:bg-[#260914]'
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
                className="text-xs text-[#e297ad] hover:text-white hover:underline font-semibold cursor-pointer shrink-0"
              >
                Clear OTT filter
              </button>
            )}
            <input
              type="text"
              placeholder="Filter providers..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-48 bg-[#16060b] border border-[#e297ad]/22 rounded-lg px-3 py-2 text-xs text-white placeholder-[#8c6976] focus:outline-none focus:border-[#e297ad]"
            />
          </div>
        </div>

        {/* 8-Column Responsive Grid */}
        <div className="flix-ott-grid p-4 sm:p-7 overflow-y-auto max-h-[65vh] custom-scrollbar">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-3 sm:gap-4">
            {filteredPlatforms.map((platform) => {
              const isSelected = selectedPlatformId === platform.id;
              return (
                <button
                  key={platform.id}
                  onClick={() => handleCardClick(platform)}
                  aria-pressed={isSelected}
                  className={`relative group rounded-2xl p-3 sm:p-4 flex flex-col items-center justify-between text-center transition-all duration-200 cursor-pointer border ${
                    isSelected
                      ? 'bg-[#380e1d] border-[#e297ad] shadow-[0_0_24px_rgba(196,40,82,0.34)]'
                      : 'bg-[#16060b] hover:bg-[#260914] border-[#e297ad]/14 hover:border-[#e297ad]/45 shadow-md'
                  }`}
                  title={`${platform.name} · ${platform.tagline}`}
                >
                  {/* Selected checkmark badge */}
                  {isSelected && (
                    <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#c42852] text-white flex items-center justify-center shadow-md">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}

                  {/* Brand Icon Square */}
                  <div 
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl flex items-center justify-center p-2 mb-2.5 shadow-lg group-hover:shadow-xl transition-transform duration-200 group-hover:scale-105 overflow-hidden"
                    style={{ backgroundColor: platform.bgColor }}
                  >
                    {platform.iconType === 'netflix' ? (
                      <span className="text-2xl sm:text-3xl font-black text-[#E50914] tracking-tighter drop-shadow-md">N</span>
                    ) : platform.iconType === 'prime' ? (
                      <span className="text-xs sm:text-sm font-black text-white leading-tight drop-shadow">prime<br/>video</span>
                    ) : platform.iconType === 'hotstar' ? (
                      <div className="flex flex-col items-center justify-center">
                        <span className="text-sm font-black text-amber-400">★</span>
                        <span className="text-[10px] font-black text-white leading-none">HOTSTAR</span>
                      </div>
                    ) : platform.iconType === 'zee5' ? (
                      <span className="text-xl font-black text-white tracking-wider">Z5</span>
                    ) : platform.iconType === 'sonyliv' ? (
                      <div className="text-center font-black">
                        <div className="text-[9px] text-neutral-300 tracking-widest">SONY</div>
                        <div className="text-xs text-white">LIV</div>
                      </div>
                    ) : platform.iconType === 'appletv' ? (
                      <span className="text-lg font-bold text-white">tv</span>
                    ) : platform.iconType === 'crunchyroll' ? (
                      <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-[#F47521] font-black text-sm">
                        CR
                      </div>
                    ) : (
                      <span 
                        className="text-xs sm:text-sm font-black uppercase tracking-tight line-clamp-2 px-1 text-center"
                        style={{ color: platform.textColor }}
                      >
                        {platform.logoText}
                      </span>
                    )}
                  </div>

                  {/* Platform Name label */}
                  <p className="text-xs sm:text-[13px] font-bold text-white/95 group-hover:text-white line-clamp-1 leading-tight mb-1">
                    {platform.name}
                  </p>

                  <span className="text-[10px] text-[#8c6976] group-hover:text-[#efe4e8] line-clamp-1">
                    {platform.category === 'indian' ? 'Indian OTT' : platform.category === 'global' ? 'Global' : platform.category === 'anime' ? 'Anime' : platform.category === 'documentary' ? 'Docs' : 'Streaming'}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredPlatforms.length === 0 && (
            <div className="py-12 text-center text-[#b89fa8]">
              <p className="text-sm font-semibold">No OTT platform matched "{searchQuery}".</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('all');
                }}
                className="mt-2 text-xs text-[#e297ad] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>

        {/* Footer info strip */}
        <div className="flix-ott-footer p-4 px-6 border-t border-[#e297ad]/14 bg-[#100409] flex flex-wrap items-center justify-between text-xs text-[#b89fa8] gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#c42852]" />
            <span>Browse titles across 45+ streaming platforms</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#861e3b] hover:bg-[#a82449] text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
