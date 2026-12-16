import React, { useState, useMemo } from 'react';
import { X, Clapperboard, Check } from 'lucide-react';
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
      className="flix-ott-backdrop fixed inset-0 z-[120] flex items-center justify-center bg-[#0f090e]/80 backdrop-blur-md p-3 sm:p-6 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="flix-ott-panel relative w-full max-w-7xl max-h-[92vh] bg-[#1c1119] border border-[#e8a4ba]/28 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flix-ott-header flex items-start justify-between p-5 sm:p-7 border-b border-[#e8a4ba]/20 bg-[#261722]">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#c42852]/30 border border-[#e8a4ba]/45 flex items-center justify-center text-[#f4b6c8]">
                <Clapperboard className="w-4 h-4" />
              </div>
              <h2 id="ott-modal-title" className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                Streaming Services
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#e0cbd4]">
              Pick your favorite streaming service to filter movies, series, K-dramas & originals.
            </p>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full border border-[#e8a4ba]/25 bg-[#34202e] hover:bg-[#4c243a] text-[#faf2f6] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 ml-4"
            aria-label="Close OTT Platforms Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter bar & Search */}
        <div className="flix-ott-filter px-5 sm:px-7 py-3 border-b border-[#e8a4ba]/18 bg-[#1c1119] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5">
            {[
              { id: 'all', label: 'All Services (45+)' },
              { id: 'global', label: 'Global Giants' },
              { id: 'indian', label: 'Desi & Bollywood' },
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
                    ? 'bg-gradient-to-r from-[#d43662] to-[#9b2345] text-white shadow-[0_4px_14px_rgba(212,54,98,0.42)] font-bold'
                    : 'bg-[#271823] text-[#faf2f6] border border-[#e8a4ba]/22 hover:text-white hover:bg-[#35212f]'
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
                className="text-xs text-[#f4b6c8] hover:text-white hover:underline font-semibold cursor-pointer shrink-0"
              >
                Clear service filter
              </button>
            )}
            <input
              type="text"
              placeholder="Filter services..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-48 bg-[#271823] border border-[#e8a4ba]/28 rounded-lg px-3 py-2 text-xs text-white placeholder-[#b9a0ac] focus:outline-none focus:border-[#f4b6c8]"
            />
          </div>
        </div>

        {/* Responsive Grid */}
        <div className="flix-ott-grid p-4 sm:p-7 overflow-y-auto max-h-[65vh] custom-scrollbar">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
            {filteredPlatforms.map((platform) => {
              const isSelected = selectedPlatformId === platform.id;
              return (
                <button
                  key={platform.id}
                  onClick={() => handleCardClick(platform)}
                  aria-pressed={isSelected}
                  className={`relative group rounded-2xl p-3 sm:p-3.5 flex flex-col items-center justify-between text-center transition-all duration-200 cursor-pointer border ${
                    isSelected
                      ? 'bg-[#43192f] border-[#f4b6c8] shadow-[0_0_24px_rgba(212,54,98,0.36)]'
                      : 'bg-[#261722] hover:bg-[#35212f] border-[#e8a4ba]/20 hover:border-[#f4b6c8]/55 shadow-md'
                  }`}
                  title={`${platform.name} · ${platform.tagline}`}
                >
                  {isSelected && (
                    <div className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#d43662] text-white flex items-center justify-center shadow-md z-10">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}

                  <ServiceBrandLogo platform={platform} size="lg" className="mb-2.5 group-hover:scale-[1.03] transition-transform duration-200" />

                  <p className="text-xs sm:text-[13px] font-bold text-white line-clamp-1 leading-tight mb-0.5">
                    {platform.name}
                  </p>

                  <span className="text-[10px] text-[#d6c0ca] group-hover:text-white line-clamp-1">
                    {platform.category === 'indian' ? 'Indian OTT' : platform.category === 'global' ? 'Global' : platform.category === 'anime' ? 'Anime' : platform.category === 'documentary' ? 'Docs' : 'Streaming'}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredPlatforms.length === 0 && (
            <div className="py-12 text-center text-[#d6c0ca]">
              <p className="text-sm font-semibold">No streaming service matched "{searchQuery}".</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('all');
                }}
                className="mt-2 text-xs text-[#f4b6c8] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>

        {/* Footer info strip */}
        <div className="flix-ott-footer p-4 px-6 border-t border-[#e8a4ba]/18 bg-[#1c1119] flex flex-wrap items-center justify-between text-xs text-[#d6c0ca] gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#e6537a]" />
            <span>Browse titles across 45+ streaming services</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#a82449] hover:bg-[#c42852] text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
