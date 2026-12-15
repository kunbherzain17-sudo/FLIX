import React from 'react';

interface StardustyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

export const StardustyMark: React.FC<{ className?: string }> = ({ className = 'h-7 w-auto' }) => (
  <span className={`inline-flex items-center justify-center overflow-visible aspect-[7/4] shrink-0 select-none ${className}`}>
    <img
      src="/assets/stardusty_mark_clean.png"
      alt="Stardusty"
      width={260}
      height={148}
      decoding="async"
      className="h-full w-full object-contain object-center filter drop-shadow-[0_0_10px_rgba(255,255,255,0.6)] select-none"
      draggable={false}
    />
  </span>
);

export const SweetFoxMark = StardustyMark;

export const StardustyLogo: React.FC<StardustyLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = ''
}) => {
  const markSizeClasses =
    size === 'sm'
      ? 'h-5 w-auto max-h-[20px]'
      : size === 'lg'
        ? 'h-9 w-auto max-h-[36px]'
        : 'h-6.5 sm:h-7 w-auto max-h-[28px]';

  const wordmarkClasses =
    size === 'sm'
      ? 'text-[15px]'
      : size === 'lg'
        ? 'text-[22px]'
        : 'text-[17px] sm:text-[18px]';

  return (
    <span className={`inline-flex items-center gap-2 select-none group/logo ${className}`}>
      <StardustyMark className={markSizeClasses} />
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

export const SweetFoxLogo = StardustyLogo;
