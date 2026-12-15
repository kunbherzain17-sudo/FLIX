import React, { useState } from 'react';

interface StardustyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const STARDUSTY_LOGO_SRC = '/assets/stardusty_logo_transparent.png';
const STARDUSTY_WORDMARK_FLAME_SRC = '/assets/stardusty_wordmark_flame.png';

const StardustyVectorFallback: React.FC<{ className?: string }> = ({ className = 'h-full w-auto' }) => (
  <svg
    viewBox="0 0 80 106"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Stardusty"
    className={className}
  >
    <defs>
      <linearGradient id="stardustyFlameGrad" x1="40" y1="4" x2="40" y2="102" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="32%" stopColor="#c026d3" />
        <stop offset="62%" stopColor="#fb923c" />
        <stop offset="100%" stopColor="#facc15" />
      </linearGradient>
    </defs>
    <path
      d="M41 4C34 22 22 33 21 48C14 42 12 36 13 29C7 40 6 54 14 68C19 76 23 89 27 102C31 90 33 79 40 75C47 79 49 90 53 102C57 89 61 76 66 68C74 54 73 40 67 29C68 36 66 42 59 48C58 33 46 22 41 4Z"
      fill="url(#stardustyFlameGrad)"
    />
    <circle cx="40" cy="40" r="7" fill="#0c0d13" stroke="#fbbf24" strokeWidth="2.5" />
    <path
      d="M23 72C24 58 31 50 40 50C49 50 56 58 57 72L51 98L40 83L29 98L23 72Z"
      fill="#0c0d13"
    />
  </svg>
);

export const StardustyMark: React.FC<{ className?: string }> = ({ className = 'h-[54px] w-auto' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      className={`stardusty-mark-frame relative inline-flex items-center justify-center bg-transparent shrink-0 select-none ${className}`}
    >
      {imgFailed ? (
        <StardustyVectorFallback className="h-full w-auto" />
      ) : (
        <img
          src={STARDUSTY_LOGO_SRC}
          alt="Stardusty"
          width={330}
          height={440}
          decoding="async"
          fetchPriority="high"
          onError={() => setImgFailed(true)}
          className="stardusty-logo-img h-full w-auto object-contain select-none"
          draggable={false}
        />
      )}
    </span>
  );
};

export const SweetFoxMark = StardustyMark;

export const StardustyLogo: React.FC<StardustyLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = ''
}) => {
  const [flameFailed, setFlameFailed] = useState(false);

  const markSizeClasses =
    size === 'sm'
      ? 'h-12 w-auto -my-1'
      : size === 'lg'
        ? 'h-28 sm:h-32 w-auto'
        : 'h-[52px] sm:h-[54px] w-auto -my-1.5';

  const wordmarkClasses =
    size === 'sm'
      ? 'text-[17px]'
      : size === 'lg'
        ? 'text-[31px] sm:text-[36px]'
        : 'text-[18px] sm:text-[19px]';

  const wordmarkFlameClasses =
    size === 'sm'
      ? 'h-[12px] w-[116%] -bottom-[7px] -left-[12%]'
      : size === 'lg'
        ? 'h-[20px] sm:h-[23px] w-[118%] -bottom-[12px] sm:-bottom-[14px] -left-[12%]'
        : 'h-[13px] w-[118%] -bottom-[7.5px] -left-[14%]';

  return (
    <span className={`inline-flex items-center gap-1.5 select-none group/logo ${className}`}>
      <StardustyMark className={markSizeClasses} />
      {showWordmark && (
        <span className="stardusty-wordmark-wrap relative inline-flex flex-col items-start leading-none">
          <span
            className={`stardusty-wordmark-glow relative z-10 font-extrabold tracking-[-0.025em] text-white leading-none ${wordmarkClasses}`}
          >
            Stardusty
          </span>
          {!flameFailed ? (
            <img
              src={STARDUSTY_WORDMARK_FLAME_SRC}
              alt=""
              aria-hidden="true"
              width={420}
              height={52}
              decoding="async"
              onError={() => setFlameFailed(true)}
              className={`stardusty-wordmark-flame pointer-events-none select-none absolute max-w-none object-fill ${wordmarkFlameClasses}`}
              draggable={false}
            />
          ) : (
            <span
              aria-hidden="true"
              className="stardusty-wordmark-flame-fallback pointer-events-none absolute -bottom-1 left-0 h-[3px] w-[88%] rounded-full"
            />
          )}
        </span>
      )}
    </span>
  );
};

export const SweetFoxLogo = StardustyLogo;
