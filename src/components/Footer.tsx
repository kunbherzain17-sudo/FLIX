import React, { useState } from 'react';
import { Send, Zap, Flag, Gift } from 'lucide-react';
import { NavTab } from './Navbar';
import { StardustyLogo } from './StardustyLogo';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';
import { StardustyPlusModal } from './StardustyPlusModal';

interface FooterProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenOttModal: () => void;
  onOpenSettings?: () => void;
  onOpenReport?: () => void;
  onOpenEarnPremium?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onSelectTab,
  onOpenOttModal,
  onOpenSettings,
  onOpenReport,
  onOpenEarnPremium
}) => {
  const [isPlusModalOpen, setIsPlusModalOpen] = useState(false);

  const scrollAndSelect = (tab: NavTab) => {
    onSelectTab(tab);
    window.scrollTo(0, 0);
  };

  return (
    <footer className="flix-footer bg-[#070707]">
      <div className="flex flex-col items-center text-center gap-6">
        <button
          type="button"
          onClick={() => scrollAndSelect('home')}
          className="inline-flex w-fit items-center justify-center focus:outline-none cursor-pointer"
          aria-label="Stardusty back to top"
        >
          <StardustyLogo size="lg" />
        </button>

        <p
          data-testid="footer-tagline"
          className="text-[12.5px] sm:text-[13px] font-medium text-white/60 -mt-3 max-w-md"
        >
          Watch Free Movies, TV Shows &amp; Anime Online in 4K
        </p>

        <nav aria-label="Site" className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2.5 text-[14px] sm:text-[15px] font-medium text-white/80">
          <button
            type="button"
            onClick={() => scrollAndSelect('movies')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            Movies
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('tv')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            Series
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('4k')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            4K
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('mylist')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            Watchlist
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="transition-colors hover:text-white cursor-pointer"
            >
              Settings
            </button>
          )}
          {onOpenReport && (
            <button
              type="button"
              data-testid="footer-report-button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              Report a Problem
            </button>
          )}
          <button
            type="button"
            onClick={() => scrollAndSelect('downloads')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            Get the app
          </button>
        </nav>

        <div className="flex flex-col items-center gap-2.5 mt-1 max-w-2xl">
          <p
            data-testid="legal-safe-harbor-disclaimer"
            className="Layout-module__jbLzUW__footerNote text-[13px] text-white/56 leading-normal font-normal m-0"
          >
            This site does not host any streams; it links to content on third-party sites.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-2">
            <a
              href={TELEGRAM_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-telegram-link"
              className="inline-flex items-center justify-center gap-1.5 text-[11.5px] font-semibold text-white/75 hover:text-white transition-colors"
            >
              <Send className="h-3 w-3 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span>Telegram · {TELEGRAM_HANDLE}</span>
            </a>
            <span className="hidden sm:inline text-white/30 text-[11px]" aria-hidden="true">·</span>
            <a
              href={TELEGRAM_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-telegram-offer-note"
              className="text-[11.5px] font-medium text-white/62 hover:text-white/90 transition-colors"
            >
              Join Telegram for exclusive offers for free
            </a>
            <span className="hidden sm:inline text-white/30 text-[11px]" aria-hidden="true">·</span>
            <button
              type="button"
              data-testid="footer-stardusty-plus-button"
              onClick={() => (onOpenEarnPremium ? onOpenEarnPremium() : setIsPlusModalOpen(true))}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-white/85 hover:bg-white hover:text-[#0b0b0d] transition-colors cursor-pointer"
            >
              {onOpenEarnPremium ? (
                <Gift className="h-3 w-3 shrink-0 text-amber-200" aria-hidden="true" />
              ) : (
                <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              <span>{onOpenEarnPremium ? 'Earn Free Premium · Invite Friends' : 'Stardusty Plus · 24h Ad-Free Pass'}</span>
            </button>
          </div>
        </div>
      </div>

      <StardustyPlusModal
        isOpen={isPlusModalOpen}
        onClose={() => setIsPlusModalOpen(false)}
      />
    </footer>
  );
};
