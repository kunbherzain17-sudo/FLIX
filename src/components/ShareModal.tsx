import React, { useEffect, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Share2,
  MessageCircle,
  Send,
  Twitter,
  Facebook,
  Mail,
  ExternalLink,
  Globe,
  Lock,
  Unlock
} from 'lucide-react';
import { MediaItem } from '../types/media';
import { getSocialShareLinks, ShareMediaOptions } from '../utils/mediaSharing';
import {
  formatRemainingPassTime,
  getRemaining4KPassMs,
  getRemainingSharesNeeded,
  getShareUnlockState,
  is1080pUnlocked,
  is4KUnlocked,
  recordFriendShare,
  REQUIRED_SHARES_FOR_UNLOCK,
  SHARE_UNLOCK_EVENT,
  ShareChannel,
  ShareUnlockState
} from '../utils/growthAndMonetization';

interface ShareModalProps {
  media: MediaItem | null;
  isOpen: boolean;
  onClose: () => void;
  options?: ShareMediaOptions;
  unlockReason?: string | null;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  media,
  isOpen,
  onClose,
  options,
  unlockReason
}) => {
  const [copied, setCopied] = useState(false);
  const [unlockState, setUnlockState] = useState<ShareUnlockState>(() => getShareUnlockState());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;
    setUnlockState(getShareUnlockState());
    setNowMs(Date.now());

    const syncUnlock = () => {
      setUnlockState(getShareUnlockState());
      setNowMs(Date.now());
    };
    window.addEventListener(SHARE_UNLOCK_EVENT, syncUnlock);
    window.addEventListener('storage', syncUnlock);
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      window.removeEventListener(SHARE_UNLOCK_EVENT, syncUnlock);
      window.removeEventListener('storage', syncUnlock);
      window.clearInterval(timer);
    };
  }, [isOpen]);

  if (!isOpen || !media) return null;

  const { shareUrl, title, text, links } = getSocialShareLinks(media, options);
  const shareTargetKey = `${media.media_type}:${media.id}`;
  const sharesCompleted = Math.min(unlockState.shareCount, REQUIRED_SHARES_FOR_UNLOCK);
  const sharesNeeded = getRemainingSharesNeeded(unlockState);
  const unlocked1080 = is1080pUnlocked(unlockState);
  const unlocked4K = is4KUnlocked(unlockState, nowMs);
  const remaining4KMs = getRemaining4KPassMs(unlockState, nowMs);
  const progressPercent = Math.round((sharesCompleted / REQUIRED_SHARES_FOR_UNLOCK) * 100);

  const handleCopyLink = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch (err) {
      console.warn('Copy failed', err);
    }
  };

  const handleTrackFriendShare = (channel: ShareChannel) => {
    const next = recordFriendShare(channel, shareTargetKey);
    setUnlockState(next);
    setNowMs(Date.now());
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text,
          url: shareUrl
        });
        handleTrackFriendShare('native');
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === 'AbortError')) {
          console.warn('Native share failed', err);
        }
      }
    }
  };

  const getPlatformIcon = (id: string) => {
    switch (id) {
      case 'whatsapp':
        return <MessageCircle className="w-5 h-5" />;
      case 'telegram':
        return <Send className="w-5 h-5" />;
      case 'twitter':
        return <Twitter className="w-5 h-5" />;
      case 'facebook':
        return <Facebook className="w-5 h-5" />;
      case 'reddit':
        return <Globe className="w-5 h-5" />;
      case 'email':
        return <Mail className="w-5 h-5" />;
      default:
        return <ExternalLink className="w-5 h-5" />;
    }
  };

  const posterImg = media.poster_path
    ? (media.poster_path.startsWith('http') ? media.poster_path : `https://image.tmdb.org/t/p/w300${media.poster_path}`)
    : (media.backdrop_path ? `https://image.tmdb.org/t/p/w300${media.backdrop_path}` : '');

  const hasNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      data-testid="share-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-gradient-to-b from-[#1a070f] via-[#120409] to-[#0a0205] border border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.85)] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#861e3b] to-transparent opacity-80" />

        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#861e3b]/20 border border-[#861e3b]/40 text-[#fca5a5]">
              <Share2 className="w-4 h-4 text-[#e297ad]" />
            </div>
            <div>
              <h2 id="share-modal-title" className="text-base font-semibold tracking-wide text-[#fcf1f4]">
                Share to Unlock 1080p &amp; 4K
              </h2>
              <p className="text-xs text-white/60" data-testid="share-modal-subtitle">
                {unlocked4K
                  ? '1080p Lifetime & 24h 4K Pass active on this device'
                  : unlocked1080
                    ? '1080p Lifetime unlocked · Share once to renew 24h 4K Pass'
                    : unlockReason || 'Send via WhatsApp or Telegram to 3 friends'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close share options"
            className="p-2 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-[#861e3b] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viral 3-Share Unlock Progress Panel */}
        <div className="px-6 pt-4 pb-1">
          <div
            data-testid="share-unlock-panel"
            className="rounded-xl border border-[#e297ad]/25 bg-[#16060b] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#fcf1f4]">
                {unlocked4K ? (
                  <Unlock className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-[#e297ad] shrink-0" />
                )}
                <span>
                  {sharesNeeded > 0
                    ? `Share with ${sharesNeeded} more ${sharesNeeded === 1 ? 'friend' : 'friends'} to unlock 1080p & 4K`
                    : unlocked4K
                      ? '1080p Lifetime & 24h 4K Pass Unlocked'
                      : '1080p Lifetime Unlocked · Share again to renew 24h 4K'}
                </span>
              </div>
              <span
                data-testid="share-unlock-progress"
                className="text-xs font-bold tabular-nums text-[#e297ad] shrink-0"
              >
                {sharesCompleted}/{REQUIRED_SHARES_FOR_UNLOCK}
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#c42852] to-[#e297ad] transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#b89fa8] tabular-nums">
              <span>{unlocked1080 ? '1080p FHD: Lifetime Active' : '1080p FHD: Locked (0/3)'}</span>
              <span aria-hidden="true">·</span>
              <span data-testid="share-4k-pass-status">
                {unlocked4K
                  ? `4K UHD Pass: ${formatRemainingPassTime(remaining4KMs)} left`
                  : unlocked1080
                    ? '4K UHD Pass: Expired (share once to renew 24h)'
                    : '4K UHD Pass: Unlocks 24h pass at 3/3'}
              </span>
            </div>
          </div>
        </div>

        {/* Media Preview Card */}
        <div className="px-6 pt-3 pb-2">
          <div className="flex items-center gap-4 p-3 rounded-xl bg-white/[0.04] border border-white/10">
            {posterImg ? (
              <img
                src={posterImg}
                alt={media.title}
                className="w-12 h-16 object-cover rounded-lg shadow-md flex-shrink-0"
                loading="lazy"
              />
            ) : (
              <div className="w-12 h-16 rounded-lg bg-[#2a0e18] flex items-center justify-center flex-shrink-0 text-white/40 text-xs">
                Poster
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-[#e297ad] font-medium">
                {media.media_type === 'tv' ? 'Series' : 'Movie'}
                {options?.season && options?.episode ? ` · S${options.season}:E${options.episode}` : ''}
                {media.release_date ? ` · ${media.release_date.slice(0, 4)}` : ''}
              </p>
              <h3 className="font-bold text-sm text-[#fcf1f4] truncate mt-0.5">
                {media.title}
              </h3>
            </div>
          </div>
        </div>

        {/* Direct App Share Grid */}
        <div className="px-6 py-3">
          <div className="text-xs font-semibold text-white/70 mb-3">
            Share via WhatsApp, Telegram, or Social Apps
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-3">
            {links.map((link) => (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`share-link-${link.id}`}
                onClick={() => handleTrackFriendShare(link.id)}
                aria-label={`Share on ${link.name}`}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border border-white/10 hover:border-[#e297ad]/45 bg-white/[0.03] hover:bg-white/[0.08] transition-all transform active:scale-95 group text-center"
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center transition-transform group-hover:scale-110 shadow-sm"
                  style={{ backgroundColor: link.bgColor, color: link.color }}
                >
                  {getPlatformIcon(link.id)}
                </div>
                <span className="text-xs font-medium text-white/85 group-hover:text-white truncate w-full">
                  {link.name}
                </span>
              </a>
            ))}
          </div>

          {hasNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#861e3b] to-[#a32649] text-white text-xs font-semibold hover:brightness-110 active:scale-[0.99] transition shadow-md cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Open System Share Sheet</span>
            </button>
          )}
        </div>

        {/* Copy Link Section */}
        <div className="px-6 pb-6 pt-2">
          <div className="text-xs font-semibold text-white/70 mb-2">
            Copy Watch Link
          </div>
          <div className="flex items-center gap-2 p-1.5 pl-3 rounded-xl bg-black/40 border border-white/10">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Direct shareable URL"
              className="bg-transparent text-xs text-white/80 w-full outline-none select-all truncate font-mono"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              aria-label={copied ? 'Link Copied' : 'Copy link'}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all flex-shrink-0 cursor-pointer ${
                copied
                  ? 'bg-emerald-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                  : 'bg-[#861e3b] hover:bg-[#a32649] text-white'
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

