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
      ? 'h-6 w-10'
      : size === 'lg'
        ? 'h-9 w-16'
        : 'h-7 w-12';

  const wordmarkClasses =
    size === 'sm'
      ? 'text-[15.5px]'
      : size === 'lg'
        ? 'text-[23px]'
        : 'text-[18px]';

  return (
    <span className={`inline-flex items-center gap-2 select-none group/logo ${className}`}>
      {/* Unclipped outer glow container with balanced cosmic starlight aura */}
      <span
        className={`stardusty-logo-glow relative inline-flex shrink-0 items-center justify-center ${markSizeClasses}`}
        aria-hidden="true"
      >
        <span className="stardusty-logo-aura pointer-events-none absolute -inset-0.5 rounded-full" />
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
          className={`stardusty-wordmark-glow font-extrabold tracking-[-0.03em] text-white leading-none ${wordmarkClasses}`}
          style={{ fontFamily: "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif" }}
        >
          Stardusty
        </span>
      )}
    </span>
  );
};
