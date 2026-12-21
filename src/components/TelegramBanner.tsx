import React from 'react';
import { Send, ExternalLink } from 'lucide-react';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';

interface TelegramBannerProps {
  className?: string;
  compact?: boolean;
}

export const TelegramBanner: React.FC<TelegramBannerProps> = ({
  className = '',
  compact = false
}) => {
  return (
    <div
      data-testid="telegram-community-banner"
      className={`flix-page-gutter ${compact ? 'pt-3 pb-1' : 'pt-4 pb-2'} ${className}`}
    >
      <a
        href={TELEGRAM_CHANNEL_URL}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="telegram-banner-link"
        className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/12 bg-[#11131a]/92 hover:bg-[#171923] hover:border-[#229ED9]/45 px-4 sm:px-5 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.45)] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/35 text-[#38bdf8]">
            <Send className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-white truncate">
                Join Official Stardusty Telegram
              </span>
              <span className="rounded-md bg-[#229ED9]/18 border border-[#229ED9]/35 px-2 py-0.5 text-[10px] font-bold text-[#38bdf8] tracking-wide">
                {TELEGRAM_HANDLE}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-white/60 truncate mt-0.5">
              Fastest 4K movie drops, episode alerts, mirror links &amp; title requests
            </p>
          </div>
        </div>

        <span className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#229ED9] group-hover:bg-[#33b1ec] px-4 py-1.5 text-xs font-bold text-white shrink-0 transition-colors">
          <span>Join Channel</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </a>
    </div>
  );
};

export default TelegramBanner;
