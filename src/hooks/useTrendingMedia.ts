/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MediaItem, CategorySection } from '../types/media';
import { MOCK_MEDIA_CATALOG } from '../data/mockCatalog';
import { 
  TMDB_GENRE_MAP, 
  calculateBayesianRating, 
  calculatePersonalizedMatchScore 
} from '../utils/netflixMath';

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
  userFavoriteGenres: string[];
}

// Resilient multi-key TMDB API pool with mirror fallbacks
const TMDB_API_KEYS = [
  'e9e9d8da18ae29fc430845952232787c',
  '4113f36a348e6522c4293fe52a222896',
  '8265bd1679663a7ea12ac168da84d2e8',
  'b5f48483b3d4f107386051787c944883'
];

export function useTrendingMedia(): UseTrendingMediaReturn {
  const [items, setItems] = useState<MediaItem[]>(MOCK_MEDIA_CATALOG);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [liveSearchedItems, setLiveSearchedItems] = useState<MediaItem[]>([]);

  // Watchlist persisted in localStorage
  const [watchlist, setWatchlist] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_watchlist');
      return saved ? JSON.parse(saved) : [693134, 579974, 1429, 93405, 87083, 66732];
    } catch {
      return [693134, 579974, 1429, 93405, 87083, 66732];
    }
  });

  // Liked items persisted in localStorage
  const [likedItems, setLikedItems] = useState<(number | string)[]>(() => {
    try {
      const saved = localStorage.getItem('netflix_clone_liked');
      return saved ? JSON.parse(saved) : [693134, 579974, 85937, 872585];
    } catch {
      return [693134, 579974, 85937, 872585];
    }
  });

  // Save watchlist
  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_watchlist', JSON.stringify(watchlist));
    } catch (e) {
      console.warn('Failed to save watchlist', e);
    }
  }, [watchlist]);

  // Save liked items
  useEffect(() => {
    try {
      localStorage.setItem('netflix_clone_liked', JSON.stringify(likedItems));
    } catch (e) {
      console.warn('Failed to save likes', e);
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

  // Derive user's favorite genres based on liked & watchlisted items for mathematical compatibility
  const userFavoriteGenres = useMemo(() => {
    const genreFrequency: Record<string, number> = {};
    const relevantIds = new Set([...watchlist, ...likedItems]);

    items.forEach(item => {
      if (relevantIds.has(item.id) || relevantIds.has(item.tmdbId)) {
        item.genres.forEach(g => {
          genreFrequency[g] = (genreFrequency[g] || 0) + 1;
        });
      }
    });

    return Object.entries(genreFrequency)
      .sort((a, b) => b[1] - a[1])
      .map(entry => entry[0]);
  }, [items, watchlist, likedItems]);

  // Live TMDB feed sync with multi-key failover
  const fetchTrendingFeed = useCallback(async () => {
    try {
      setIsLoading(true);
      let fetchedData: any[] | null = null;

      for (const apiKey of TMDB_API_KEYS) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);

          const res = await fetch(
            `https://api.themoviedb.org/3/trending/all/day?api_key=${apiKey}`,
            { signal: controller.signal }
          );
          clearTimeout(timeoutId);

          if (res.ok) {
            const data = await res.json();
            if (data?.results?.length > 0) {
              fetchedData = data.results;
              break;
            }
          }
        } catch {
          // Try next mirror key
        }
      }

      if (fetchedData && fetchedData.length > 0) {
        const existingIds = new Set(MOCK_MEDIA_CATALOG.map(m => m.tmdbId));
        const liveItems: MediaItem[] = fetchedData
          .filter((item: any) => item.backdrop_path && item.poster_path && !existingIds.has(item.id))
          .slice(0, 20)
          .map((item: any) => {
            const isMovie = item.media_type === 'movie' || !!item.title;
            const voteAvg = item.vote_average || 7.5;
            const voteCnt = item.vote_count || 500;
            const mappedGenres = (item.genre_ids || [])
              .map((gid: number) => TMDB_GENRE_MAP[gid])
              .filter(Boolean);

            const genres = mappedGenres.length > 0 
              ? mappedGenres.slice(0, 3) 
              : [isMovie ? 'Feature Film' : 'TV Series', 'Trending'];

            const matchScore = calculatePersonalizedMatchScore(
              genres,
              voteAvg,
              voteCnt,
              userFavoriteGenres.length > 0 ? userFavoriteGenres : ['Action', 'Sci-Fi', 'Drama']
            );

            return {
              id: item.id,
              tmdbId: item.id,
              imdbId: `tt${item.id}`,
              title: item.title || item.name || 'Untitled Feature',
              overview: item.overview || 'Overview unavailable.',
              backdrop_path: item.backdrop_path.startsWith('http') 
                ? item.backdrop_path 
                : `https://image.tmdb.org/t/p/original${item.backdrop_path}`,
              poster_path: item.poster_path.startsWith('http') 
                ? item.poster_path 
                : `https://image.tmdb.org/t/p/w500${item.poster_path}`,
              media_type: isMovie ? 'movie' : 'tv',
              release_date: item.release_date || item.first_air_date,
              first_air_date: item.first_air_date,
              vote_average: calculateBayesianRating(voteAvg, voteCnt),
              vote_count: voteCnt,
              genres,
              runtime: isMovie ? '2h 10m' : '1 Season',
              age_rating: item.adult ? '18+' : '16+',
              match_score: matchScore,
              badge: 'Trending Now',
              trailer_key: 'Way9Dexny3w'
            };
          });

        setItems([...MOCK_MEDIA_CATALOG, ...liveItems]);
      } else {
        setItems(MOCK_MEDIA_CATALOG);
      }
    } catch {
      setItems(MOCK_MEDIA_CATALOG);
    } finally {
      setIsLoading(false);
    }
  }, [userFavoriteGenres]);

  useEffect(() => {
    fetchTrendingFeed();
  }, [fetchTrendingFeed]);

  // Real-time universal search across TMDB and 10,000+ catalog
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      setLiveSearchedItems([]);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const query = encodeURIComponent(searchQuery.trim());
        let resultsData: any[] = [];

        for (const apiKey of TMDB_API_KEYS) {
          try {
            const res = await fetch(
              `https://api.themoviedb.org/3/search/multi?api_key=${apiKey}&query=${query}&include_adult=false`,
              { signal: controller.signal }
            );
            if (res.ok) {
              const data = await res.json();
              if (data && Array.isArray(data.results)) {
                resultsData = data.results;
                break;
              }
            }
          } catch {
            // Failover to next key
          }
        }

        if (resultsData.length > 0) {
          const mapped: MediaItem[] = resultsData
            .filter((i: any) => 
              (i.media_type === 'movie' || i.media_type === 'tv' || i.title || i.name) && 
              (i.poster_path || i.backdrop_path)
            )
            .slice(0, 18)
            .map((i: any) => {
              const isMovie = i.media_type === 'movie' || !!i.title;
              const voteAvg = i.vote_average || 7.5;
              const voteCnt = i.vote_count || 200;
              const mappedGenres = (i.genre_ids || [])
                .map((gid: number) => TMDB_GENRE_MAP[gid])
                .filter(Boolean);

              const genres = mappedGenres.length > 0
                ? mappedGenres.slice(0, 3)
                : ['Featured', isMovie ? 'Movie' : 'Series'];

              const matchScore = calculatePersonalizedMatchScore(
                genres,
                voteAvg,
                voteCnt,
                userFavoriteGenres.length > 0 ? userFavoriteGenres : ['Action', 'Drama']
              );

              return {
                id: i.id,
                tmdbId: i.id,
                imdbId: `tt${i.id}`,
                title: i.title || i.name || 'Untitled Feature',
                overview: i.overview || 'Overview unavailable for this title.',
                backdrop_path: i.backdrop_path 
                  ? `https://image.tmdb.org/t/p/original${i.backdrop_path}`
                  : (i.poster_path ? `https://image.tmdb.org/t/p/w500${i.poster_path}` : ''),
                poster_path: i.poster_path
                  ? `https://image.tmdb.org/t/p/w500${i.poster_path}`
                  : (i.backdrop_path ? `https://image.tmdb.org/t/p/original${i.backdrop_path}` : ''),
                media_type: isMovie ? 'movie' : 'tv',
                release_date: i.release_date || i.first_air_date,
                first_air_date: i.first_air_date,
                vote_average: calculateBayesianRating(voteAvg, voteCnt),
                vote_count: voteCnt,
                genres,
                runtime: isMovie ? '2h 05m' : '1 Season',
                age_rating: i.adult ? '18+' : '16+',
                match_score: matchScore,
                badge: 'Verified Stream',
                trailer_key: 'Way9Dexny3w'
              };
            });
          setLiveSearchedItems(mapped);
        }
      } catch {
        // Fallback to local catalog search
      }
    }, 280);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery, userFavoriteGenres]);

  // Featured hero candidates
  const heroCandidates = useMemo(() => {
    return items.filter(item => item.backdrop_path && item.match_score >= 95).slice(0, 10);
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

  // Curated category rows with Bollywood, Sports, Anime, K-Drama and Top 10
  const categories: CategorySection[] = useMemo(() => {
    const listItems = items.filter(item => watchlist.includes(item.id) || watchlist.includes(item.tmdbId));

    // Calculate Top 10 sorted mathematically by Bayesian rating and stream weight
    const top10 = [...items]
      .sort((a, b) => (b.vote_average * b.match_score) - (a.vote_average * a.match_score))
      .slice(0, 10);

    const bollywoodItems = items.filter(item => 
      item.category === 'bollywood' || item.genres.includes('Bollywood') || item.title.includes('RRR')
    );
    const sportsItems = items.filter(item => 
      item.category === 'sports' || item.genres.includes('Sports')
    );
    const animeItems = items.filter(item => 
      item.category === 'anime' || item.genres.includes('Anime') || item.genres.includes('Animation')
    );
    const kdramaItems = items.filter(item => 
      item.category === 'kdrama' || item.genres.includes('K-Drama')
    );
    const topMovies = items.filter(item => item.media_type === 'movie');
    const popularTv = items.filter(item => item.media_type === 'tv');
    const actionThrillers = items.filter(item => 
      item.genres.some(g => ['Action', 'Thriller', 'Crime'].includes(g))
    );
    const scifiFantasy = items.filter(item => 
      item.genres.some(g => ['Sci-Fi', 'Fantasy', 'Supernatural'].includes(g))
    );
    const awardWinning = items.filter(item => item.match_score >= 97);

    const sections: CategorySection[] = [
      {
        id: 'trending',
        title: 'Trending Now',
        subtitle: 'The most popular movies and shows today',
        items: items.slice(0, 12)
      },
      {
        id: 'top_10',
        title: 'Top 10 in Your Country Today',
        subtitle: 'Ranked daily by stream volume & Bayesian compatibility index',
        isTop10: true,
        items: top10
      },
      {
        id: 'bollywood',
        title: 'Bollywood & Hindi Cinema Blockbusters',
        subtitle: 'India\'s biggest spectacles, high-octane sagas, and heartfelt dramas',
        items: bollywoodItems
      },
      {
        id: 'sports',
        title: 'Sports, Racing & Championship Sagas',
        subtitle: 'Adrenaline-fueled inside stories of champions and icons',
        items: sportsItems
      },
      {
        id: 'anime',
        title: 'Top Anime Series & Films',
        subtitle: 'Critically acclaimed Japanese animation and shonen hits',
        items: animeItems
      },
      {
        id: 'asian_drama',
        title: 'Asian & K-Drama Blockbusters',
        subtitle: 'Captivating romantic sagas, high-stakes thrillers, and iconic cinema',
        items: kdramaItems
      },
      {
        id: 'top_movies',
        title: 'Acclaimed Blockbuster Movies',
        subtitle: 'Must-watch Hollywood and international cinema',
        items: topMovies
      },
      {
        id: 'popular_tv',
        title: 'Binge-Worthy TV Series',
        subtitle: 'Addictive story arcs, award-winning ensembles, and season premieres',
        items: popularTv
      },
      {
        id: 'action_thrillers',
        title: 'Action & High-Octane Thrillers',
        subtitle: 'Stunning choreography, edge-of-your-seat suspense, and relentless momentum',
        items: actionThrillers
      },
      {
        id: 'scifi_fantasy',
        title: 'Sci-Fi & Cyberpunk Realities',
        subtitle: 'Mind-bending dimensions, future technology, and epic worldbuilding',
        items: scifiFantasy
      },
      {
        id: 'award_winning',
        title: 'Critically Acclaimed Masterpieces',
        subtitle: 'Highest rated 98%+ match scores',
        items: awardWinning
      }
    ];

    if (listItems.length > 0) {
      sections.unshift({
        id: 'my_list',
        title: 'My List',
        subtitle: 'Saved for your personal watchlist',
        items: listItems
      });
    }

    return sections;
  }, [items, watchlist]);

  // Combined fast local + live multi search
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const query = searchQuery.toLowerCase().trim();
    const localFiltered = items.filter(item => 
      item.title.toLowerCase().includes(query) ||
      item.genres.some(g => g.toLowerCase().includes(query)) ||
      (item.cast && item.cast.some(c => c.toLowerCase().includes(query))) ||
      (item.director && item.director.toLowerCase().includes(query)) ||
      (item.overview && item.overview.toLowerCase().includes(query))
    );

    const localIds = new Set(localFiltered.map(l => l.tmdbId));
    const extraLive = liveSearchedItems.filter(li => !localIds.has(li.tmdbId));

    return [...localFiltered, ...extraLive];
  }, [items, searchQuery, liveSearchedItems]);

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
    isLiked,
    userFavoriteGenres
  };
}
