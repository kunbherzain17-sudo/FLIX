import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { MediaItem } from '../types/media';
import { EXTERNAL_METADATA_ENDPOINTS } from '../ha/endpointRegistry';

interface TrailerModalProps {
  media: MediaItem;
  trailerKey: string;
  onClose: () => void;
  onViewed: (media: MediaItem) => void;
}

export const TrailerModal: React.FC<TrailerModalProps> = ({
  media,
  trailerKey,
  onClose,
  onViewed
}) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${media.title} trailer`}
      data-testid="trailer-modal"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl rounded-xl overflow-hidden bg-black border border-white/10 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-sm sm:text-base font-semibold text-white truncate pr-4">
            {media.title} · Trailer
          </h2>
          <button
            onClick={onClose}
            aria-label="Close trailer"
            className="shrink-0 rounded-full p-2 text-neutral-300 hover:bg-white/10 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="aspect-video bg-neutral-950">
          <iframe
            title={`${media.title} official trailer`}
            src={`${EXTERNAL_METADATA_ENDPOINTS.youtubeEmbedOrigin}/embed/${encodeURIComponent(trailerKey)}?autoplay=1&rel=0`}
            className="w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => onViewed(media)}
          />
        </div>
      </div>
    </div>
  );
};
