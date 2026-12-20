import React from 'react';
import { OttPlatform } from '../data/ottPlatforms';

interface ServiceBrandLogoProps {
  platform: Pick<OttPlatform, 'id' | 'name' | 'iconType' | 'logoText' | 'bgColor' | 'textColor' | 'logoUrl' | 'logoSurface'>;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'badge' | 'tile';
  className?: string;
}

export const ServiceBrandLogo: React.FC<ServiceBrandLogoProps> = ({
  platform,
  size = 'md',
  variant = 'badge',
  className = ''
}) => {
  const iconType = platform.iconType.toLowerCase();
  const isTile = variant === 'tile';
  const dimensions =
    isTile
      ? 'h-12 w-full px-2'
      : size === 'sm'
        ? 'h-9 w-16 rounded-lg px-2'
        : size === 'lg'
          ? 'h-14 w-full rounded-xl px-3'
          : 'h-12 w-[112px] sm:w-[126px] rounded-xl px-3';

  if (platform.logoUrl) {
    const surface = platform.logoSurface || 'dark';
    const bgClass =
      surface === 'light'
        ? 'bg-white/95 border-white/25'
        : surface === 'screen'
          ? 'bg-[#09090d] border-white/15'
          : 'bg-[#111218] border-white/14';
    const isHboMax = platform.id === 'hbo_max';
    const isParamount = platform.id === 'paramount_plus';
    const imgClass = isHboMax
      ? 'mix-blend-screen max-h-[86%] max-w-[92%] scale-[2.15]'
      : surface === 'screen'
        ? 'mix-blend-screen max-h-[84%] max-w-[92%]'
        : surface === 'peacock-dark'
          ? 'invert hue-rotate-180 brightness-110 max-h-[68%] max-w-[84%]'
          : surface === 'invert'
            ? 'invert brightness-110 max-h-[70%] max-w-[84%]'
            : isParamount
              ? 'brightness-125 contrast-110 max-h-[82%] max-w-[88%]'
              : 'max-h-[78%] max-w-[88%]';
    return (
      <div
        className={`${dimensions} ${bgClass} inline-flex items-center justify-center border shadow-[0_6px_18px_rgba(0,0,0,0.32)] shrink-0 select-none overflow-hidden ${className}`}
        title={platform.name}
      >
        <img
          src={platform.logoUrl}
          alt={platform.name}
          loading="eager"
          decoding="async"
          className={`${imgClass} w-auto h-auto object-contain`}
          draggable={false}
        />
      </div>
    );
  }

  const renderSvg = () => {
    switch (iconType) {
      case 'netflix':
        return (
          <svg viewBox="0 0 110 30" className={isTile ? 'h-[30px] w-auto' : 'h-[62%] w-auto'} aria-label="Netflix">
            <g fill="#E50914">
              <path d="M5 4h4.2l5.6 15.8V4H19v22h-4.1L9.2 9.8V26H5V4z" />
              <text
                x="24"
                y="21.5"
                fill="#E50914"
                fontFamily="Arial Black, Impact, sans-serif"
                fontWeight="900"
                fontSize="16"
                letterSpacing="1"
              >
                ETFLIX
              </text>
            </g>
          </svg>
        );

      case 'prime':
        return (
          <svg viewBox="0 0 116 36" className={isTile ? 'h-[38px] w-auto' : 'h-[72%] w-auto'} aria-label="Prime Video">
            <text
              x="58"
              y="16"
              textAnchor="middle"
              fill={isTile ? '#0578FF' : '#FFFFFF'}
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="800"
              fontSize="15"
              letterSpacing="-0.2"
            >
              prime video
            </text>
            <path
              d="M28 23c18 8 44 8 60-1.5"
              fill="none"
              stroke={isTile ? '#0578FF' : '#00A8E1'}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M84 19.5l5.5 1.5-2.8 5"
              fill="none"
              stroke={isTile ? '#0578FF' : '#00A8E1'}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );

      case 'hbomax':
        return (
          <svg viewBox="0 0 120 34" className={isTile ? 'h-[30px] w-auto' : 'h-[62%] w-auto'} aria-label="HBO Max">
            <text
              x="60"
              y="22"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Arial Black, sans-serif"
              fontWeight="900"
              fontSize="16.5"
              letterSpacing="0.8"
            >
              HBO <tspan fill={isTile ? '#FFFFFF' : '#D8B4FE'} fontWeight="700">max</tspan>
            </text>
            <circle cx="35.5" cy="16.5" r="2.1" fill={isTile ? '#FFFFFF' : '#A855F7'} />
          </svg>
        );

      case 'disneyplus':
        return (
          <svg viewBox="0 0 120 38" className={isTile ? 'h-[36px] w-auto' : 'h-[74%] w-auto'} aria-label="Disney+">
            <path
              d="M20 14c22-11 58-10 78 1"
              fill="none"
              stroke="#67E8F9"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <text
              x="55"
              y="28"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Georgia, serif"
              fontWeight="700"
              fontSize="17"
            >
              Disney<tspan fill="#67E8F9" fontFamily="sans-serif" fontWeight="900">+</tspan>
            </text>
          </svg>
        );

      case 'appletv':
        return (
          <svg viewBox="0 0 116 34" className={isTile ? 'h-[32px] w-auto' : 'h-[60%] w-auto'} aria-label="Apple TV+">
            <path
              d="M36 12.2c.8-1 1.3-2.3 1.2-3.6-1.2.1-2.6.8-3.4 1.8-.7.8-1.4 2.1-1.2 3.4 1.3.1 2.6-.6 3.4-1.6zm1.5 2.4c-1.8-.1-3.3 1-4.1 1-.9 0-2.2-1-3.6-.9-1.9 0-3.6 1.1-4.5 2.7-1.9 3.4-.5 8.4 1.4 11.1.9 1.3 2 2.8 3.5 2.8 1.4-.1 1.9-.9 3.6-.9 1.7 0 2.1.9 3.6.9 1.5 0 2.5-1.3 3.4-2.7 1.1-1.6 1.5-3.1 1.5-3.2-.1-.1-2.9-1.1-2.9-4.5 0-2.8 2.3-4.1 2.4-4.2-1.3-1.9-3.4-2.1-4.3-2.1z"
              fill="#FFFFFF"
            />
            <text
              x="67"
              y="24"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="800"
              fontSize="17"
            >
              tv+
            </text>
          </svg>
        );

      case 'hulu':
        return (
          <svg viewBox="0 0 110 34" className={isTile ? 'h-[34px] w-auto' : 'h-[62%] w-auto'} aria-label="Hulu">
            <text
              x="55"
              y="24"
              textAnchor="middle"
              fill={isTile ? '#040507' : '#1CE783'}
              fontFamily="Arial Black, system-ui, sans-serif"
              fontWeight="900"
              fontSize="23"
              letterSpacing="1.2"
            >
              hulu
            </text>
          </svg>
        );

      case 'crunchyroll':
        return (
          <svg viewBox="0 0 126 34" className={isTile ? 'h-[30px] w-auto' : 'h-[64%] w-auto'} aria-label="Crunchyroll">
            <circle cx="20" cy="17" r="9.5" fill="#FFFFFF" />
            <path d="M22 11.5a5.8 5.8 0 1 0 5.5 7.5 3.6 3.6 0 1 1-5.5-7.5z" fill="#F47521" />
            <text
              x="35"
              y="21.5"
              fill="#FFFFFF"
              fontFamily="system-ui, sans-serif"
              fontWeight="800"
              fontSize="13.5"
            >
              Crunchyroll
            </text>
          </svg>
        );

      case 'hotstar':
        return (
          <svg viewBox="0 0 124 34" className={isTile ? 'h-[30px] w-auto' : 'h-[64%] w-auto'} aria-label="JioHotstar">
            <polygon
              points="18,7 20.6,13.4 27.5,13.9 22.1,18.4 23.8,25.2 18,21.5 12.2,25.2 13.9,18.4 8.5,13.9 15.4,13.4"
              fill="#FBBF24"
            />
            <text
              x="32"
              y="21.5"
              fill="#FFFFFF"
              fontFamily="system-ui, sans-serif"
              fontWeight="800"
              fontSize="13.5"
            >
              JioHotstar
            </text>
          </svg>
        );

      case 'zee5':
        return (
          <svg viewBox="0 0 100 34" className={isTile ? 'h-[32px] w-auto' : 'h-[66%] w-auto'} aria-label="Zee5">
            <circle cx="50" cy="17" r="14" fill="none" stroke="#E9D5FF" strokeWidth="2.2" />
            <text
              x="50"
              y="22.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Arial Black, sans-serif"
              fontWeight="900"
              fontSize="14.5"
            >
              ZEE5
            </text>
          </svg>
        );

      case 'sonyliv':
        return (
          <svg viewBox="0 0 112 34" className={isTile ? 'h-[30px] w-auto' : 'h-[64%] w-auto'} aria-label="Sony LIV">
            <text
              x="38"
              y="22"
              textAnchor="middle"
              fill="#E5E7EB"
              fontFamily="Georgia, serif"
              fontWeight="800"
              fontSize="14"
              letterSpacing="1"
            >
              SONY
            </text>
            <rect x="65" y="7" width="34" height="20" rx="5" fill="#F97316" />
            <text
              x="82"
              y="21"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, sans-serif"
              fontWeight="900"
              fontSize="12"
            >
              LIV
            </text>
          </svg>
        );

      case 'youtube':
        return (
          <svg viewBox="0 0 116 34" className={isTile ? 'h-[30px] w-auto' : 'h-[64%] w-auto'} aria-label="YouTube">
            <rect x="12" y="7" width="28" height="20" rx="5.5" fill="#FFFFFF" />
            <polygon points="23,12.5 32,17 23,21.5" fill="#FF0000" />
            <text
              x="46"
              y="21.5"
              fill="#FFFFFF"
              fontFamily="system-ui, sans-serif"
              fontWeight="800"
              fontSize="14"
            >
              YouTube
            </text>
          </svg>
        );

      case 'plex':
        return (
          <svg viewBox="0 0 100 34" className={isTile ? 'h-[30px] w-auto' : 'h-[62%] w-auto'} aria-label="Plex">
            <text
              x="44"
              y="22.5"
              textAnchor="middle"
              fill="#111827"
              fontFamily="Arial Black, sans-serif"
              fontWeight="900"
              fontSize="17"
            >
              plex
            </text>
            <polygon points="67,9 79,17 67,25 71.5,17" fill="#111827" />
          </svg>
        );

      case 'tubi':
        return (
          <svg viewBox="0 0 100 34" className={isTile ? 'h-[32px] w-auto' : 'h-[64%] w-auto'} aria-label="Tubi">
            <text
              x="50"
              y="23"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Arial Black, sans-serif"
              fontWeight="900"
              fontSize="19"
            >
              tubi
            </text>
          </svg>
        );

      case 'mubi':
        return (
          <svg viewBox="0 0 106 34" className={isTile ? 'h-[30px] w-auto' : 'h-[60%] w-auto'} aria-label="MUBI">
            <circle cx="14" cy="11" r="2.2" fill="#FFFFFF" />
            <circle cx="14" cy="17" r="2.2" fill="#FFFFFF" />
            <circle cx="14" cy="23" r="2.2" fill="#FFFFFF" />
            <circle cx="21" cy="14" r="2.2" fill="#FFFFFF" />
            <circle cx="21" cy="20" r="2.2" fill="#FFFFFF" />
            <text
              x="31"
              y="22"
              fill="#FFFFFF"
              fontFamily="Arial Black, sans-serif"
              fontWeight="900"
              fontSize="15.5"
              letterSpacing="1.4"
            >
              MUBI
            </text>
          </svg>
        );

      default:
        return (
          <span
            className="text-sm sm:text-base font-black tracking-wide truncate max-w-full"
            style={{ color: isTile ? '#FFFFFF' : platform.textColor }}
          >
            {platform.name}
          </span>
        );
    }
  };

  if (isTile) {
    return (
      <div
        className={`${dimensions} inline-flex items-center justify-center shrink-0 select-none ${className}`}
        title={platform.name}
      >
        {renderSvg()}
      </div>
    );
  }

  return (
    <div
      className={`${dimensions} inline-flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.32)] border border-white/15 shrink-0 select-none ${className}`}
      style={{
        background:
          iconType === 'netflix'
            ? 'linear-gradient(135deg, #1b0b10 0%, #2a0a12 100%)'
            : iconType === 'prime'
              ? 'linear-gradient(135deg, #0b263c 0%, #0e3859 100%)'
              : iconType === 'hbomax'
                ? 'linear-gradient(135deg, #1e1240 0%, #43187a 100%)'
                : iconType === 'disneyplus'
                  ? 'linear-gradient(135deg, #07224d 0%, #0e4a80 100%)'
                  : iconType === 'hulu'
                    ? 'linear-gradient(135deg, #0b1f1c 0%, #10322b 100%)'
                    : iconType === 'appletv'
                      ? 'linear-gradient(135deg, #1b1b22 0%, #2c2c37 100%)'
                      : platform.bgColor
      }}
      title={platform.name}
    >
      {renderSvg()}
    </div>
  );
};
