import React, { useState } from 'react';
import { X, Copy, Check, Share2, MessageCircle, Send, Twitter, Facebook, Mail, ExternalLink, Globe } from 'lucide-react';
import { MediaItem } from '../types/media';
import { getSocialShareLinks, ShareMediaOptions } from '../utils/mediaSharing';

interface ShareModalProps {
  media: MediaItem | null;
  isOpen: boolean;
  onClose: () => void;
  options?: ShareMediaOptions;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  media,
  isOpen,
  onClose,
  options
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !media) return null;

  const { shareUrl, title, text, links } = getSocialShareLinks(media, options);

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

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text,
          url: shareUrl
        });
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-gradient-to-b from-[#1a070f] via-[#120409] to-[#0a0205] border border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.85)] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ambient Top Glow */}
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#861e3b] to-transparent opacity-80" />

        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#861e3b]/20 border border-[#861e3b]/40 text-[#fca5a5]">
              <Share2 className="w-4 h-4 text-[#e297ad]" />
            </div>
            <div>
              <h2 id="share-modal-title" className="text-base font-semibold tracking-wide text-[#fcf1f4]">
                Share This Title
              </h2>
              <p className="text-xs text-white/50">Send directly to friends or social platforms</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close share options"
            className="p-2 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-[#861e3b]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Media Preview Card */}
        <div className="px-6 pt-5 pb-3">
          <div className="flex items-center gap-4 p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            {posterImg ? (
              <img
                src={posterImg}
                alt={media.title}
                className="w-14 h-20 object-cover rounded-lg shadow-md flex-shrink-0"
                loading="lazy"
              />
            ) : (
              <div className="w-14 h-20 rounded-lg bg-[#2a0e18] flex items-center justify-center flex-shrink-0 text-white/40 text-xs">
                Poster
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#861e3b]/30 text-[#e297ad] border border-[#861e3b]/40">
                  {media.media_type === 'tv' ? 'Series' : 'Movie'}
                </span>
                {options?.season && options?.episode && (
                  <span className="text-[10px] text-white/60 font-medium">
                    S{options.season}:E{options.episode}
                  </span>
                )}
                {media.release_date && (
                  <span className="text-[11px] text-white/50">
                    {media.release_date.slice(0, 4)}
                  </span>
                )}
              </div>
              <h3 className="font-bold text-sm text-[#fcf1f4] truncate mb-1">
                {media.title}
              </h3>
              <p className="text-xs text-white/60 line-clamp-2 leading-relaxed">
                {media.overview || 'Stream this title in HD/4K quality on Stardusty with zero lag and instant streaming.'}
              </p>
            </div>
          </div>
        </div>

        {/* Direct App Share Grid */}
        <div className="px-6 py-3">
          <div className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-3">
            Direct Share Options
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-3">
            {links.map((link) => (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Share on ${link.name}`}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border border-white/10 hover:border-white/20 bg-white/[0.03] hover:bg-white/[0.08] transition-all transform active:scale-95 group text-center"
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center transition-transform group-hover:scale-110 shadow-sm"
                  style={{ backgroundColor: link.bgColor, color: link.color }}
                >
                  {getPlatformIcon(link.id)}
                </div>
                <span className="text-xs font-medium text-white/80 group-hover:text-white truncate w-full">
                  {link.name}
                </span>
              </a>
            ))}
          </div>

          {/* Native Web Share Option if available */}
          {hasNativeShare && (
            <button
              onClick={handleNativeShare}
              className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#861e3b] to-[#a32649] text-white text-xs font-semibold hover:brightness-110 active:scale-[0.99] transition shadow-md"
            >
              <Share2 className="w-4 h-4" />
              <span>Open System Share Sheet (More Apps)</span>
            </button>
          )}
        </div>

        {/* Copy Link Section */}
        <div className="px-6 pb-6 pt-2">
          <div className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-2">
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
              onClick={handleCopyLink}
              aria-label={copied ? "Link Copied" : "Copy link"}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all flex-shrink-0 ${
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
