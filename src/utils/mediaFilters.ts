import { MediaItem } from '../types/media';

export function isLiveChannel(item: Pick<MediaItem, 'isLive' | 'category' | 'genres'>): boolean {
  return Boolean(
    item.isLive ||
    item.category === 'livetv' ||
    (Array.isArray(item.genres) &&
      item.genres.some((genre) => typeof genre === 'string' && genre.toLowerCase() === 'live tv'))
  );
}
