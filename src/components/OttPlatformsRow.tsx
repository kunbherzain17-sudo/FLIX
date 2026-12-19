import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';
import { OTT_PLATFORMS, OttPlatform } from '../data/ottPlatforms';
import { ServiceBrandLogo } from './ServiceBrandLogo';

interface OttPlatformsRowProps {
  onSelectPlatform: (platformId: string) => void;
  onSeeAll: () => void;
  selectedPlatformId?: string | null;
}

const FEATURED_ORDER = [
  'netflix',
  'prime_video',
  'hbo_max',
  'disney_plus',
  'apple_tv',
  'paramount_plus',
  'peacock',
  'crunchyroll',
  'amc_plus',
  'shudder',
  'starz',
  'hulu',
  'jio_hotstar',
  'zee5',
  'sony_liv',
  'mubi'
];

export const OttPlatformsRow: React.FC<OttPlatformsRowProps> = ({
  onSelectPlatform,
  onSeeAll,
  selectedPlatformId
}) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const platforms: OttPlatform[] = React.useMemo(() => {
    const byId = new Map(OTT_PLATFORMS.map((p) => [p.id, p]));
    const ordered: OttPlatform[] = [];
    for (const id of FEATURED_ORDER) {
      const found = byId.get(id);
      if (found) ordered.push(found);
    }
    return ordered;
  }, []);

  const scrollByAmount = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.72), behavior: 'smooth' });
  };

  return (
    <section
      className="flix-service-row relative w-full"
      aria-label="Browse by OTT Streaming Platforms"
      data-testid="ott-platforms-row"
    >
      <div className="flix-page-gutter flex items-center justify-between gap-4 mb-3.5">
        <div className="min-w-0">
          <h2 className="flix-row-title">Streaming Platforms</h2>
          <p className="text-xs text-white/55 mt-0.5">
            Explore originals &amp; blockbusters across every major OTT network
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 mr-1">
            <button
              type="button"
              onClick={() => scrollByAmount(-1)}
              aria-label="Scroll streaming platforms left"
              className="grid h-8 w-8 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(1)}
              aria-label="Scroll streaming platforms right"
              className="grid h-8 w-8 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onSeeAll}
            data-testid="ott-platforms-see-all"
            className="flix-see-all cursor-pointer"
          >
            <span>See all</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="flix-row-track no-scrollbar pb-2"
        role="list"
      >
        {platforms.map((platform) => {
          const isSelected = selectedPlatformId === platform.id;
          return (
            <button
              key={platform.id}
              type="button"
              role="listitem"
              data-testid={`ott-platform-card-${platform.id}`}
              onClick={() => onSelectPlatform(platform.id)}
              aria-label={`Browse ${platform.name}`}
              className={`group shrink-0 w-[144px] sm:w-[168px] rounded-2xl border p-2.5 flex flex-col items-center gap-2 transition-colors cursor-pointer ${
                isSelected
                  ? 'border-white bg-white/[0.12]'
                  : 'border-white/10 bg-[#121319] hover:border-white/30 hover:bg-[#191b24]'
              }`}
            >
              <ServiceBrandLogo
                platform={platform}
                size="lg"
                className="h-[58px] sm:h-[64px] w-full rounded-xl"
              />
              <span className="text-[11.5px] font-semibold text-white/85 group-hover:text-white truncate max-w-full">
                {platform.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
