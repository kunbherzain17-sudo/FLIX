import React from 'react';
import { Send } from 'lucide-react';
import { NavTab } from './Navbar';
import { StardustyLogo } from './StardustyLogo';
import {
  DISCORD_INVITE_URL,
  GITHUB_REPO_URL,
  TELEGRAM_CHANNEL_URL,
  TELEGRAM_HANDLE
} from '../config/community';

interface FooterProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenOttModal?: () => void;
  onOpenSettings?: () => void;
  onOpenReport?: () => void;
  onOpenStatus?: () => void;
  onOpenRandom?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onSelectTab,
  onOpenSettings,
  onOpenReport,
  onOpenStatus,
  onOpenRandom
}) => {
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
          Movies, Series &amp; Anime in 4K
        </p>

        <nav aria-label="Site" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-[13.5px] sm:text-[14px] font-medium text-white/72">
          <button
            type="button"
            onClick={() => scrollAndSelect('movies')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            Movies
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('tv')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            Series
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('anime')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            Anime
          </button>
          <button
            type="button"
            onClick={() => scrollAndSelect('4k')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            4K
          </button>
          {onOpenRandom && (
            <button
              type="button"
              data-testid="footer-random-button"
              onClick={onOpenRandom}
              className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
            >
              Random
            </button>
          )}
          <button
            type="button"
            onClick={() => scrollAndSelect('mylist')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            My List
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
            >
              Settings
            </button>
          )}
          {onOpenStatus && (
            <button
              type="button"
              data-testid="footer-status-button"
              onClick={onOpenStatus}
              className="inline-flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-white cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
              <span>System Status</span>
            </button>
          )}
          {onOpenReport && (
            <button
              type="button"
              data-testid="footer-report-button"
              onClick={onOpenReport}
              className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
            >
              Report Issue
            </button>
          )}
          <button
            type="button"
            onClick={() => scrollAndSelect('downloads')}
            className="whitespace-nowrap transition-colors hover:text-white cursor-pointer"
          >
            Downloads
          </button>
        </nav>

        <div className="flex flex-col items-center gap-3 mt-1 max-w-2xl">
          <p
            data-testid="legal-safe-harbor-disclaimer"
            className="Layout-module__jbLzUW__footerNote text-[12.5px] text-white/50 leading-normal font-normal m-0"
          >
            This site links to third-party sources and does not host media files.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] font-semibold text-white/75">
            <a
              href={TELEGRAM_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-telegram-link"
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:text-white transition-colors"
            >
              <Send className="h-3 w-3 shrink-0 text-[#38bdf8]" aria-hidden="true" />
              <span>Telegram · {TELEGRAM_HANDLE}</span>
            </a>
            {DISCORD_INVITE_URL && (
              <a
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-discord-link"
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:text-white transition-colors"
              >
                <span>Discord</span>
              </a>
            )}
            {GITHUB_REPO_URL && (
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-github-link"
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:text-white transition-colors"
              >
                <span>GitHub</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
};
