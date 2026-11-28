import React from 'react';
import { MediaItem } from '../types/media';
import { MediaCard } from './MediaCard';

interface PersonalizedMediaRowProps {
  seed: MediaItem;
  title: string;
  items: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  isInWatchlist: (id: number | string) => boolean;
  onToggleWatchlist: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
  onToggleLike: (id: number | string) => void;
}

export const PersonalizedMediaRow: React.FC<PersonalizedMediaRowProps> = ({
  seed,
  title,
  items,
  onPlay,
  onMoreInfo,
  isInWatchlist,
  onToggleWatchlist,
  isLiked,
  onToggleLike
}) => (
  <section className="flix-personalized-row">
    <div className="flix-page-gutter mb-4 flex items-end justify-between gap-4">
      <h2 className="flix-row-title flex min-w-0 items-center gap-2 text-[#f0f2f7]">
        <span className="shrink-0">{title}</span>
        <span className="min-w-0 truncate font-semibold text-[#a5a5b0]">{seed.title}</span>
      </h2>
    </div>
    <div className="flix-row-track flex items-start gap-4 overflow-x-auto overscroll-x-contain no-scrollbar py-1">
      <MediaCard
        media={seed}
        layout="featured"
        onPlay={onPlay}
        onMoreInfo={onMoreInfo}
        isWatchlisted={isInWatchlist(seed.id)}
        onToggleWatchlist={onToggleWatchlist}
        isLiked={isLiked(seed.id)}
        onToggleLike={onToggleLike}
      />
      {items.map((item) => (
        <MediaCard
          key={`${item.media_type}:${item.id}`}
          media={item}
          layout="row"
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          isWatchlisted={isInWatchlist(item.id)}
          onToggleWatchlist={onToggleWatchlist}
          isLiked={isLiked(item.id)}
          onToggleLike={onToggleLike}
        />
      ))}
    </div>
  </section>
);
