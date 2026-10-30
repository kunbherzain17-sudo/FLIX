import { useState, useEffect, useCallback, useMemo } from 'react';
import { MediaItem, CategorySection } from '../types/media';
import { MOCK_MEDIA_CATALOG } from '../data/mockCatalog';

interface UseTrendingMediaReturn {
  heroItem: MediaItem | null;
  heroIndex: number;
  setHeroIndex: (idx: number) => void;
  nextHero: () => void;
  prevHero: () => void;
  categories: CategorySection[];
  allItems: MediaItem[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchResults: MediaItem[];
  watchlist: (number | string)[];
  toggleWatchlist: (id: number | string) => void;
  isInWatchlist: (id: number | string) => boolean;
  likedItems: (number | string)[];
  toggleLike: (id: number | string) => void;
  isLiked: (id: number | string) => boolean;
}

export function useTrendingMedia(): UseTrendingMediaReturn {
  const [items, setItems] = useState<MediaItem[]>(MOCK_MEDIA_CATALOG);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Watchlist persisted in localStorage
  const [watchlist, setWatchlist] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_watchlist');
      return saved ? JSON.parse(saved) : [693134, 66732, 100088]; // Default favorites
    } catch {
      return [693134, 66732, 100088];
    }
  });

  // Liked items persisted in localStorage
  const [likedItems, setLikedItems] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_liked');
      return saved ? JSON.parse(saved) : [693134, 872585];
    } catch {
      return [693134, 872585];
    }
  });

  // Save watchlist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_watchlist', JSON.stringify(watchlist));
    } catch (e) {
      console.warn('Failed to save watchlist to localStorage', e);
    }
  }, [watchlist]);

  // Save liked items to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_liked', JSON.stringify(likedItems));
    } catch (e) {
      console.warn('Failed to save liked items to localStorage', e);
    }
  }, [likedItems]);

  const toggleWatchlist = useCallback((id: number | string) => {
    setWatchlist(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  }, []);

  const isInWatchlist = useCallback((id: number | string) => {
    return watchlist.includes(id);
  }, [watchlist]);

  const toggleLike = useCallback((id: number | string) => {
    setLikedItems(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  }, []);

  const isLiked = useCallback((id: number | string) => {
    return likedItems.includes(id);
  }, [likedItems]);

  // Client-side React useEffect tracking network hook that fetches trending media objects from TMDB public feed/mirror
  const fetchTrendingFeed = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      // Attempt to probe open public TMDB mirror endpoints or proxy
      // If network is restricted or CORS blocked, merge catalog seamlessly
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const mirrorEndpoints = [
        'https://api.themoviedb.org/3/trending/all/day?api_key=e9e9d8da18ae29fc430845952232787c', // Standard open developer testing key
        'https://api.themoviedb.org/3/movie/popular?api_key=e9e9d8da18ae29fc430845952232787c'
      ];

      let fetchedData = null;

      for (const url of mirrorEndpoints) {
        try {
          const response = await fetch(url, { signal: controller.signal });
          if (response.ok) {
            const data = await response.json();
            if (data && Array.isArray(data.results) && data.results.length > 0) {
              fetchedData = data.results;
              break;
            }
          }
        } catch {
          // Continue to next mirror if any
        }
      }

      clearTimeout(timeoutId);

      if (fetchedData && fetchedData.length > 0) {
        // Map raw TMDB objects into our structured MediaItem format
        const parsedItems: MediaItem[] = fetchedData
          .filter((item: any) => item.backdrop_path && item.poster_path)
          .map((item: any) => {
            const isMovie = item.media_type === 'movie' || !!item.title;
            const existingMatch = MOCK_MEDIA_CATALOG.find(m => m.tmdbId === item.id);
            
            return {
              id: item.id,
              tmdbId: item.id,
              imdbId: existingMatch?.imdbId || `tt${item.id}`,
              title: item.title || item.name || 'Untitled Feature',
              overview: item.overview || 'No overview available for this title.',
              backdrop_path: item.backdrop_path.startsWith('http') 
                ? item.backdrop_path 
                : `https://image.tmdb.org/t/p/original${item.backdrop_path}`,
              poster_path: item.poster_path.startsWith('http') 
                ? item.poster_path 
                : `https://image.tmdb.org/t/p/w500${item.poster_path}`,
              media_type: isMovie ? 'movie' : 'tv',
              release_date: item.release_date || item.first_air_date,
              first_air_date: item.first_air_date,
              vote_average: Math.round((item.vote_average || 7.5) * 10) / 10,
              vote_count: item.vote_count || 1200,
              genres: existingMatch?.genres || ['Trending', isMovie ? 'Movie' : 'Series'],
              runtime: existingMatch?.runtime || (isMovie ? '2h 14m' : '1 Season'),
              age_rating: existingMatch?.age_rating || '16+',
              match_score: Math.min(99, Math.round((item.vote_average || 8) * 10) + 12),
              badge: existingMatch?.badge || (item.popularity > 200 ? 'Top 10' : 'Trending Now'),
              trailer_key: existingMatch?.trailer_key || 'Way9Dexny3w',
              cast: existingMatch?.cast || ['Lead Cast', 'Ensemble Cast'],
              director: existingMatch?.director,
              seasons: existingMatch?.seasons || (!isMovie ? [
                {
                  season_number: 1,
                  name: 'Season 1',
                  episodes: [
                    { episode_number: 1, title: 'Episode 1: Pilot', duration: '52m', overview: 'The beginning of an epic journey.' },
                    { episode_number: 2, title: 'Episode 2: Confrontation', duration: '49m', overview: 'High tension rises as secrets unravel.' }
                  ]
                }
              ] : undefined)
            };
          });

        // Merge with our rich local catalog so we have comprehensive trailer keys, cast, and metadata
        const existingIds = new Set(parsedItems.map(p => p.tmdbId));
        const combined = [...parsedItems];
        for (const local of MOCK_MEDIA_CATALOG) {
          if (!existingIds.has(local.tmdbId)) {
            combined.push(local);
          }
        }
        setItems(combined);
      } else {
        // Use the pristine catalog
        setItems(MOCK_MEDIA_CATALOG);
      }
    } catch (err: any) {
      console.info('TMDB mirror feed fallback active; loading local high-definition catalog', err?.message);
      setItems(MOCK_MEDIA_CATALOG);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrendingFeed();
  }, [fetchTrendingFeed]);

  // Featured hero candidates (items with wide backdrops)
  const heroCandidates = useMemo(() => {
    return items.filter(item => item.backdrop_path && item.match_score >= 90).slice(0, 6);
  }, [items]);

  const currentHero = useMemo(() => {
    if (heroCandidates.length === 0) return items[0] || null;
    return heroCandidates[heroIndex % heroCandidates.length] || heroCandidates[0];
  }, [heroCandidates, heroIndex]);

  const nextHero = useCallback(() => {
    if (heroCandidates.length > 0) {
      setHeroIndex(prev => (prev + 1) % heroCandidates.length);
    }
  }, [heroCandidates.length]);

  const prevHero = useCallback(() => {
    if (heroCandidates.length > 0) {
      setHeroIndex(prev => (prev - 1 + heroCandidates.length) % heroCandidates.length);
    }
  }, [heroCandidates.length]);

  // Build the horizontal scrolling category rows
  const categories: CategorySection[] = useMemo(() => {
    const listItems = items.filter(item => watchlist.includes(item.id) || watchlist.includes(item.tmdbId));

    const trending = items.slice(0, 10);
    const topMovies = items.filter(item => item.media_type === 'movie');
    const popularTv = items.filter(item => item.media_type === 'tv');
    const actionThrillers = items.filter(item => 
      item.genres.some(g => ['Action', 'Thriller', 'Crime'].includes(g))
    );
    const scifiFantasy = items.filter(item => 
      item.genres.some(g => ['Sci-Fi', 'Fantasy', 'Animation'].includes(g))
    );
    const top10 = items.slice(0, 10);

    const sections: CategorySection[] = [
      {
        id: 'trending',
        title: 'Trending Now',
        subtitle: 'The most watched stories right now',
        items: trending.length > 0 ? trending : items.slice(0, 8)
      },
      {
        id: 'top_10',
        title: 'Top 10 in Your Country Today',
        subtitle: 'Updated daily based on real-time stream volume',
        isTop10: true,
        items: top10
      },
      {
        id: 'top_movies',
        title: 'Blockbuster Movies',
        subtitle: 'Critically acclaimed and fan-favorite cinema',
        items: topMovies.length > 0 ? topMovies : items.slice(0, 8)
      },
      {
        id: 'popular_tv',
        title: 'Binge-Worthy TV Series',
        subtitle: 'Multi-season sagas with endless drama',
        items: popularTv.length > 0 ? popularTv : items.slice(2, 10)
      },
      {
        id: 'action_thrillers',
        title: 'High-Octane Action & Thrillers',
        subtitle: 'Pulse-pounding suspense and masterclass stunts',
        items: actionThrillers.length > 0 ? actionThrillers : items.slice(1, 9)
      },
      {
        id: 'scifi_fantasy',
        title: 'Sci-Fi & Cyberpunk Realities',
        subtitle: 'Venture into the outer universe and technological frontiers',
        items: scifiFantasy.length > 0 ? scifiFantasy : items.slice(3, 11)
      }
    ];

    if (listItems.length > 0) {
      sections.unshift({
        id: 'my_list',
        title: 'My List',
        subtitle: 'Titles saved for your personal watchlist',
        items: listItems
      });
    }

    return sections;
  }, [items, watchlist]);

  // Search filter
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const query = searchQuery.toLowerCase().trim();
    return items.filter(item => 
      item.title.toLowerCase().includes(query) ||
      item.genres.some(g => g.toLowerCase().includes(query)) ||
      (item.cast && item.cast.some(c => c.toLowerCase().includes(query))) ||
      (item.director && item.director.toLowerCase().includes(query))
    );
  }, [items, searchQuery]);

  return {
    heroItem: currentHero,
    heroIndex,
    setHeroIndex,
    nextHero,
    prevHero,
    categories,
    allItems: items,
    isLoading,
    error,
    refetch: fetchTrendingFeed,
    searchQuery,
    setSearchQuery,
    searchResults,
    watchlist,
    toggleWatchlist,
    isInWatchlist,
    likedItems,
    toggleLike,
    isLiked
  };
}
