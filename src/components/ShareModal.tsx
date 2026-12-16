import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  QrCode,
  Share2,
  Mail,
  Send,
  MessageCircle
} from 'lucide-react';
import { MediaItem } from '../types/media';
import { getSocialShareLinks, ShareMediaOptions } from '../utils/mediaSharing';
import { recordFriendShare, ShareChannel } from '../utils/growthAndMonetization';
import { buildShareQrSvgData } from '../utils/shareQr';

interface ShareModalProps {
  media: MediaItem | null;
  isOpen: boolean;
  onClose: () => void;
  options?: ShareMediaOptions;
  unlockReason?: string | null;
}

const APP_TILE_STYLE: Record<
  string,
  { bg: string; fg: string; shortLabel: string }
> = {
  whatsapp: { bg: '#25D366', fg: '#ffffff', shortLabel: 'WhatsApp' },
  telegram: { bg: '#229ED9', fg: '#ffffff', shortLabel: 'Telegram' },
  twitter: { bg: '#111216', fg: '#ffffff', shortLabel: 'X' },
  facebook: { bg: '#1877F2', fg: '#ffffff', shortLabel: 'Facebook' },
  reddit: { bg: '#FF4500', fg: '#ffffff', shortLabel: 'Reddit' },
  email: { bg: '#383a44', fg: '#ffffff', shortLabel: 'Email' }
};

export const ShareModal: React.FC<ShareModalProps> = ({
  media,
  isOpen,
  onClose,
  options
}) => {
  const [copied, setCopied] = useState(false);
  const [showQrCode, setShowQrCode] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCopied(false);
    setShowQrCode(false);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const { shareUrl, title, text, links } = useMemo(() => {
    if (!media) {
      return { shareUrl: '', title: '', text: '', links: [] };
    }
    return getSocialShareLinks(media, options);
  }, [media, options]);

  const qrSvg = useMemo(
    () => (showQrCode && shareUrl ? buildShareQrSvgData(shareUrl) : null),
    [showQrCode, shareUrl]
  );

  if (!isOpen || !media) return null;

  const shareTargetKey = `${media.media_type}:${media.id}`;
  const hasNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyLink = async () => {
    const copyFallback = () => {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    };

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(shareUrl);
        } catch {
          copyFallback();
        }
      } else {
        copyFallback();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleTrackFriendShare = (channel: ShareChannel) => {
    recordFriendShare(channel, shareTargetKey);
  };

  const handleNativeShare = async () => {
    if (!hasNativeShare) return;
    try {
      await navigator.share({ title, text, url: shareUrl });
      handleTrackFriendShare('native');
    } catch (err: unknown) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        console.warn('Native share failed', err);
      }
    }
  };

  const renderPlatformMark = (id: string) => {
    switch (id) {
      case 'whatsapp':
        return <MessageCircle className="w-6 h-6" strokeWidth={2.2} />;
      case 'telegram':
        return <Send className="w-6 h-6 -translate-x-[1px] translate-y-[1px]" strokeWidth={2.2} />;
      case 'twitter':
        return (
          <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        );
      case 'facebook':
        return (
          <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
            <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H8v3h2.6V21h2.9z" />
          </svg>
        );
      case 'reddit':
        return (
          <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden="true">
            <path d="M14.238 15.348c.085.084.085.221 0 .306-.465.462-1.194.687-2.238.687-.043 0-.087 0-.13-.002-.99-.015-1.687-.239-2.138-.685a.217.217 0 0 1 0-.306.216.216 0 0 1 .306 0c.371.368.97.552 1.838.565.94.014 1.564-.17 1.946-.565a.216.216 0 0 1 .416 0zM9.72 13.7a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3zm4.56 0a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3zm7.72-1.92c0-1.08-.87-1.95-1.95-1.95-.52 0-1 .21-1.35.55-1.32-.92-3.13-1.51-5.13-1.58l.87-4.12 2.86.61a1.38 1.38 0 1 0 .14-.91l-3.22-.68a.46.46 0 0 0-.54.35l-.98 4.62c-2.06.05-3.93.64-5.28 1.58a1.94 1.94 0 0 0-3.3 1.4c0 .79.47 1.47 1.15 1.77-.03.2-.05.41-.05.62 0 3.16 3.68 5.73 8.21 5.73 4.54 0 8.22-2.57 8.22-5.73 0-.21-.02-.42-.06-.62.69-.3 1.16-.98 1.16-1.77z" />
          </svg>
        );
      case 'email':
        return <Mail className="w-6 h-6" strokeWidth={2} />;
      default:
        return <Share2 className="w-6 h-6" strokeWidth={2} />;
    }
  };

  const seasonEpisodeBadge =
    media.media_type === 'tv' && options?.season && options?.episode
      ? `S${options.season}:E${options.episode}`
      : media.media_type === 'tv' && options?.season
        ? `Season ${options.season}`
        : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      data-testid="share-modal"
      className="fixed inset-0 z-[145] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-[440px] max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#1b1c22] border-t sm:border border-white/12 shadow-[0_-14px_48px_rgba(0,0,0,0.85)] text-white px-5 pt-2.5 sm:pt-5 pb-[calc(22px+env(safe-area-inset-bottom))] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet drag handle */}
        <div
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-white/25 sm:hidden"
          aria-hidden="true"
        />

        {/* Sheet Header */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2
            id="share-modal-title"
            className="text-[20px] font-semibold tracking-tight text-white"
          >
            Sharing link
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="grid h-10 w-10 -mr-1.5 place-items-center rounded-full text-white/65 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Link Preview Card */}
        <div className="flex items-center gap-3 rounded-[20px] bg-[#292a32] px-3.5 py-3">
          <img
            src="/pwa-192x192.png"
            alt="Stardusty"
            className="h-11 w-11 rounded-[12px] object-cover bg-[#0b0c12] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-[15px] font-semibold text-white truncate">
                {media.title}
              </h3>
              {seasonEpisodeBadge && (
                <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/80">
                  {seasonEpisodeBadge}
                </span>
              )}
            </div>
            <p
              data-testid="share-link-preview-url"
              className="mt-0.5 text-[12px] text-white/55 truncate"
            >
              {shareUrl}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            data-testid="share-preview-copy-button"
            aria-label={copied ? 'Link copied' : 'Copy watch link'}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-[18px] h-[18px] text-emerald-400" />
            ) : (
              <Copy className="w-[18px] h-[18px]" />
            )}
          </button>
        </div>

        {/* Quick Action Pills Row */}
        <div className="flex flex-wrap items-center gap-2.5 mt-3.5">
          <button
            type="button"
            onClick={handleCopyLink}
            data-testid="share-copy-link-pill"
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
              copied
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                : 'bg-[#292a32] hover:bg-[#34353f] text-white/95 border border-white/[0.06]'
            }`}
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-white/80 shrink-0" />
            )}
            <span>{copied ? 'Link copied' : 'Copy link'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowQrCode((prev) => !prev)}
            aria-expanded={showQrCode}
            data-testid="share-qr-toggle-pill"
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-full text-[13px] font-medium transition-colors cursor-pointer border ${
              showQrCode
                ? 'bg-white text-[#0b0b0d] border-white font-semibold'
                : 'bg-[#292a32] hover:bg-[#34353f] text-white/95 border-white/[0.06]'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>QR code</span>
          </button>

          {hasNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              data-testid="share-system-pill"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-[#292a32] hover:bg-[#34353f] text-[13px] font-medium text-white/95 border border-white/[0.06] transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-white/80 shrink-0" />
              <span>More</span>
            </button>
          )}
        </div>

        {/* Inline Scannable QR Code Panel */}
        {showQrCode && qrSvg && (
          <div
            data-testid="share-qr-panel"
            className="mt-4 flex flex-col items-center rounded-[20px] bg-[#24252d] border border-white/10 p-4 text-center animate-fade-in"
          >
            <div className="rounded-2xl bg-white p-2.5 shadow-lg">
              <svg
                viewBox={`0 0 ${qrSvg.size} ${qrSvg.size}`}
                className="w-36 h-36"
                role="img"
                aria-label={`QR code for ${media.title}`}
              >
                <rect width={qrSvg.size} height={qrSvg.size} fill="#ffffff" />
                <path d={qrSvg.pathD} fill="#0b0b0d" />
              </svg>
            </div>
            <p className="mt-2.5 text-xs font-medium text-white/80 truncate max-w-full">
              Scan to open {media.title} on another device
            </p>
          </div>
        )}

        {/* Native App Icon Grid */}
        <div className="mt-5 pt-4 border-t border-white/[0.08]">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-y-4 gap-x-2">
            {links.map((link) => {
              const tile = APP_TILE_STYLE[link.id] || {
                bg: '#292a32',
                fg: '#ffffff',
                shortLabel: link.name
              };
              return (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`share-link-${link.id}`}
                  onClick={() => handleTrackFriendShare(link.id)}
                  aria-label={`Share on ${link.name}`}
                  className="group flex flex-col items-center gap-2 py-1 text-center cursor-pointer active:scale-95 transition-transform"
                >
                  <span
                    className="grid h-[54px] w-[54px] place-items-center rounded-[16px] shadow-[0_6px_16px_rgba(0,0,0,0.35)] border border-white/10 transition-transform duration-150 group-hover:scale-105"
                    style={{ backgroundColor: tile.bg, color: tile.fg }}
                  >
                    {renderPlatformMark(link.id)}
                  </span>
                  <span className="text-[11.5px] font-medium text-white/80 group-hover:text-white truncate max-w-full">
                    {tile.shortLabel}
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
