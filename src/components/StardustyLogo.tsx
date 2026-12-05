import React from 'react';

interface StardustyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

export const StardustyLogo: React.FC<StardustyLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = ''
}) => {
  const markSizeClasses =
    size === 'sm'
      ? 'h-5 w-9'
      : size === 'lg'
        ? 'h-8 w-14'
        : 'h-6 w-11';

  const wordmarkClasses =
    size === 'sm'
      ? 'text-[15px]'
      : size === 'lg'
        ? 'text-[22px]'
        : 'text-[17px]';

  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      {/* Cropped viewport aligned to the emblem's exact transparent bounding box (554..2630 x 1428..2486 in 2944x3924) */}
      <span
        className={`relative inline-block shrink-0 overflow-hidden ${markSizeClasses}`}
        aria-hidden="true"
      >
        <img
          src="/assets/aistudio/sojBrU_a2038fef.png"
          alt=""
          draggable={false}
          className="pointer-events-none absolute left-1/2 top-1/2 h-[372%] w-[142%] max-w-none -translate-x-[53%] -translate-y-1/2 object-contain drop-shadow-[0_0_10px_rgba(215,138,158,0.5)]"
        />
      </span>
      {showWordmark && (
        <span
          className={`font-extrabold tracking-[-0.03em] text-[#f8f4f5] leading-none ${wordmarkClasses}`}
          style={{ fontFamily: "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif" }}
        >
          Stardusty
        </span>
      )}
    </span>
  );
};
