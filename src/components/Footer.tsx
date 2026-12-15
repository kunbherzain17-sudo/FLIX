import React from 'react';
import { Send } from 'lucide-react';
import { NavTab } from './Navbar';
import { StardustyLogo } from './StardustyLogo';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';

interface FooterProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenOttModal: () => void;
  onOpenSettings?: () => void;
}

export const Footer: React.FC<FooterProps> = ({ onSelectTab, onOpenOttModal, onOpenSettings }) => {
  const scrollAndSelect = (tab: NavTab) => {
    onSelectTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
          <button
            type="button"
            onClick={() => scrollAndSelect('downloads')}
            className="transition-colors hover:text-white cursor-pointer"
          >
            Get the app
          </button>
        </nav>

        <div className="flex flex-col items-center gap-2 mt-1 max-w-2xl">
          <p
            data-testid="legal-safe-harbor-disclaimer"
            className="Layout-module__jbLzUW__footerNote text-[13px] text-white/56 leading-normal font-normal m-0"
          >
            This site does not host any streams; it links to content on third-party sites.
          </p>
          <a
            href={TELEGRAM_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-telegram-link"
            className="inline-flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-white/45 hover:text-white/85 transition-colors"
          >
            <Send className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
            <span>Telegram Channel · {TELEGRAM_HANDLE}</span>
          </a>
        </div>
      </div>
    </footer>
  );
};
