import React from 'react';
import { NavTab } from './Navbar';
import { StardustyLogo } from './StardustyLogo';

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
    <footer className="flix-footer mt-16 border-t border-[#e297ad]/16 bg-[#070204]">
      <div className="flix-page-gutter py-10">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <button
            type="button"
            onClick={() => scrollAndSelect('home')}
            className="inline-flex w-fit items-center focus:outline-none cursor-pointer"
            aria-label="Stardusty back to top"
          >
            <StardustyLogo size="md" />
          </button>

          <nav aria-label="Site" className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[13px] font-medium text-[#b89fa8]">
            <button
              type="button"
              onClick={() => scrollAndSelect('movies')}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Movies
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('tv')}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Series
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('bollywood')}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Bollywood
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('anime')}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Anime
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('mylist')}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Watchlist
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('myflix')}
              aria-label="Footer My Stardusty"
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              My Stardusty
            </button>
            <button
              type="button"
              onClick={onOpenOttModal}
              className="transition-colors hover:text-[#e297ad] cursor-pointer"
            >
              Streaming Services
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="transition-colors hover:text-[#e297ad] cursor-pointer"
              >
                Settings
              </button>
            )}
          </nav>
        </div>

        <p className="mt-6 text-xs text-[#8c6976]">
          Stardusty aggregates movies, series, dramas, and multi-language streams into one discovery showcase.
        </p>
        <p data-testid="legal-safe-harbor-disclaimer" className="mt-2 text-xs text-[#b89fa8]">
          This site does not host any streams; it links to content on third-party sites.
        </p>
      </div>
    </footer>
  );
};
