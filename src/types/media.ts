export interface Episode {
  episode_number: number;
  title: string;
  duration: string;
  overview: string;
  air_date?: string;
  thumbnail?: string;
  still_path?: string;
  video_url?: string;
}

export interface Season {
  season_number: number;
  name: string;
  episodes: Episode[];
}

export interface OfflineSegmentMeta {
  offset: number;
  length: number;
  duration: number;
  isInit?: boolean;
}

export interface MediaItem {
  id: number | string;
  tmdbId: number;
  imdbId: string;
  title: string;
  overview: string;
  backdrop_path: string;
  poster_path: string;
  media_type: 'movie' | 'tv';
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  vote_count: number;
  popularity?: number;
  trendingRank?: number;
  original_language?: string;
  recommendationMarkets?: string[];
  genres: string[];
  runtime?: string;
  age_rating: string;
  match_score: number;
  badge?: string;
  verified4K?: boolean;
  maxAvailableHeight?: number;
  category?: 'movie' | 'tv' | 'anime' | 'kdrama' | 'bollywood' | 'sports' | 'pakistani' | 'livetv';
  seasons?: Season[];
  initialSeason?: number;
  initialEpisode?: number;
  initialAudioLanguage?: string;
  trailer_key?: string;
  catalogStatus?: 'coming-soon' | 'new-episode';
  catalogStatusDate?: string;
  catalogNote?: string;
  video_url?: string;
  isOffline?: boolean;
  offlineMime?: string;
  offlineDurationSec?: number;
  offlineSegments?: OfflineSegmentMeta[];
  isLive?: boolean;
  liveStreamUrls?: string[];
  channelCountry?: 'PK' | 'IN' | 'GLOBAL';
  channelGroup?: string;
  cast?: string[];
  director?: string;
  audio_formats?: string[];
  ott_platform?: string;
  ott_platforms?: string[];
  preferredDubLang?: string;
  offlinePlaylist?: MediaItem[];
}

export type CategoryKey = 
  | 'trending'
  | 'top_10'
  | 'anime'
  | 'asian_drama'
  | 'bollywood'
  | 'sports'
  | 'livetv'
  | 'top_movies'
  | 'popular_tv'
  | 'action_thrillers'
  | 'scifi_fantasy'
  | 'award_winning'
  | 'dark_crime'
  | 'my_list'
  | string;

export interface CategorySection {
  id: CategoryKey;
  title: string;
  subtitle?: string;
  isTop10?: boolean;
  items: MediaItem[];
}
