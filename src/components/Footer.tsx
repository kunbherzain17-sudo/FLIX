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
    <footer className="flix-footer bg-[#070707] px-6 md:px-16 lg:px-18 pt-14 md:pt-18 pb-10 border-t border-white/[0.04]">
      {/* SweetFox .Layout-module__jbLzUW__footerTop 1:1 */}
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <button
          type="button"
          onClick={() => scrollAndSelect('home')}
          className="inline-flex w-fit items-center focus:outline-none cursor-pointer"
          aria-label="SweetFox back to top"
        >
          <StardustyLogo size="md" />
        </button>

        <nav aria-label="Site" className="flex flex-wrap items-center gap-x-7 gap-y-2.5 text-[14px] sm:text-[15px] font-medium text-white/80">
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
      </div>

      {/* SweetFox .Layout-module__jbLzUW__footerNote 1:1 */}
      <p
        data-testid="legal-safe-harbor-disclaimer"
        className="Layout-module__jbLzUW__footerNote mt-4 text-[13px] text-white/56 leading-normal font-normal m-0"
      >
        This site does not host any streams; it links to content on third-party sites.
      </p>
    </footer>
  );
};
