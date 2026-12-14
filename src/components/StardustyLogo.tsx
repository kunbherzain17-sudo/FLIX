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
      ? 'h-6 w-8'
      : size === 'lg'
        ? 'h-9 w-12'
        : 'h-7 w-9';

  const wordmarkClasses =
    size === 'sm'
      ? 'text-[16px]'
      : size === 'lg'
        ? 'text-[22px]'
        : 'text-[17px]';

  return (
    <span className={`inline-flex items-center gap-2 select-none group/logo ${className}`}>
      <span
        className={`stardusty-logo-glow relative inline-flex shrink-0 items-center justify-center ${markSizeClasses}`}
        aria-hidden="true"
      >
        <span className="relative h-full w-full overflow-hidden">
          <img
            src="/assets/aistudio/sojBrU_a2038fef.png"
            alt=""
            draggable={false}
            className="stardusty-logo-img pointer-events-none absolute left-1/2 top-1/2 h-[370%] w-[140%] max-w-none -translate-x-[53%] -translate-y-1/2 object-contain"
          />
        </span>
      </span>
      {showWordmark && (
        <span
          className={`stardusty-wordmark-glow font-extrabold tracking-[-0.02em] text-white leading-none ${wordmarkClasses}`}
        >
          Stardusty
        </span>
      )}
    </span>
  );
};
