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
    <footer className="flix-footer mt-16 border-t border-[#801d37]/30 bg-[#080205]/90">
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

          <nav aria-label="Site" className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[13px] font-medium text-[#b69da5]">
            <button
              type="button"
              onClick={() => scrollAndSelect('movies')}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Movies
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('tv')}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Series
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('bollywood')}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Bollywood
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('anime')}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Anime
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('mylist')}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Watchlist
            </button>
            <button
              type="button"
              onClick={() => scrollAndSelect('myflix')}
              aria-label="Footer My Stardusty"
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              My Stardusty
            </button>
            <button
              type="button"
              onClick={onOpenOttModal}
              className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
            >
              Streaming Services
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="transition-colors hover:text-[#f8f4f5] cursor-pointer"
              >
                Settings
              </button>
            )}
          </nav>
        </div>

        <p className="mt-6 text-xs text-[#8d727b]">
          Stardusty aggregates movies, series, dramas, and multi-language streams into one discovery showcase.
        </p>
      </div>
    </footer>
  );
};
