export interface Episode {
  episode_number: number;
  title: string;
  duration: string;
  overview: string;
  thumbnail?: string;
  video_url?: string;
}

export interface Season {
  season_number: number;
  name: string;
  episodes: Episode[];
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
  genres: string[];
  runtime?: string;
  age_rating: string;
  match_score: number;
  badge?: string;
  seasons?: Season[];
  trailer_key?: string;
  video_url?: string;
  cast?: string[];
  director?: string;
  audio_formats?: string[];
}

export type CategoryKey = 
  | 'trending'
  | 'top_movies'
  | 'popular_tv'
  | 'action_thrillers'
  | 'scifi_fantasy'
  | 'top_10'
  | 'award_winning'
  | 'my_list';

export interface CategorySection {
  id: CategoryKey;
  title: string;
  subtitle?: string;
  isTop10?: boolean;
  items: MediaItem[];
}
