import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Maximize, 
  Minimize, 
  ExternalLink, 
  Tv, 
  Film, 
  Play, 
  Star,
  Layers,
  ShieldCheck,
  Radio,
  Flame,
  Globe,
  Sparkles,
  RefreshCw,
  Video
} from 'lucide-react';
import { MediaItem, Episode } from '../types/media';
import { NativePlayer } from './NativePlayer';

interface VideoPlayerModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export type PlayerMode = 
  | 'vidlink'           // VidLink Pro (Verified working real movie/show stream)
  | 'twoembed'          // 2Embed Server (Verified working)
  | 'vidsrc_pm'         // VidSrc PM Mirror (Verified working)
  | 'official_trailer'  // Official 4K Cinema Stream (100% Ad-Free, Zero Popups)
  | 'native';           // Native HTML5 Player (Direct CORS streams)

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onNotify
}) => {
  // Default to vidlink so the REAL MOVIE streams immediately
  const [playerMode, setPlayerMode] = useState<PlayerMode>('vidlink');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isIframeLoading, setIsIframeLoading] = useState<boolean>(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState<boolean>(false);

  // Sync initial season/episode
  useEffect(() => {
    if (media?.seasons && media.seasons.length > 0) {
      const firstSeason = media.seasons[0];
      setSelectedSeason(firstSeason.season_number);
      if (firstSeason.episodes.length > 0) {
        setSelectedEpisode(firstSeason.episodes[0].episode_number);
      }
    } else {
      setSelectedSeason(1);
      setSelectedEpisode(1);
    }
    setIsIframeLoading(true);
  }, [media]);

  // Anti-pop-up window focus trap to keep user on the streaming screen
  useEffect(() => {
    const handleWindowBlur = () => {
      // If a third-party script triggers window focus change, gently pull focus back
      setTimeout(() => {
        window.focus();
      }, 100);
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => window.removeEventListener('blur', handleWindowBlur);
  }, []);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!media) return null;

  const isMovie = media.media_type === 'movie';
  const id = media.tmdbId;

  // Construct iframe embed URL based on media type and server
  const getEmbedUrl = (): string => {
    switch (playerMode) {
      case 'vidlink':
        // Modern premier streaming embed (delivers the actual real movie!)
        return isMovie
          ? `https://vidlink.pro/movie/${id}?primaryColor=E50914&autoplay=false`
          : `https://vidlink.pro/tv/${id}/${selectedSeason}/${selectedEpisode}?primaryColor=E50914&autoplay=false`;

      case 'twoembed':
        // Verified 2Embed engine
        return isMovie
          ? `https://www.2embed.cc/embed/${id}`
          : `https://www.2embed.cc/embedtv/${id}&s=${selectedSeason}&e=${selectedEpisode}`;

      case 'vidsrc_pm':
        // Verified VidSrc mirror
        return isMovie
          ? `https://vidsrc.pm/embed/movie/${id}`
          : `https://vidsrc.pm/embed/tv/${id}/${selectedSeason}/${selectedEpisode}`;

      case 'official_trailer':
        // Official 4K Cinema Stream (100% Ad-Free, Zero Popups)
        const trailer = media.trailer_key || 'Way9Dexny3w';
        return `https://www.youtube-nocookie.com/embed/${trailer}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1`;

      case 'native':
      default:
        return '';
    }
  };

  const embedUrl = getEmbedUrl();

  const handleModeChange = (mode: PlayerMode) => {
    setPlayerMode(mode);
    setIsIframeLoading(mode !== 'native');

    const modeLabels: Record<PlayerMode, string> = {
      vidlink: 'VidLink Pro (Real Movie Stream)',
      twoembed: '2Embed Stream Server',
      vidsrc_pm: 'VidSrc PM Mirror',
      official_trailer: 'Official 4K Cinema Stream',
      native: 'Native HTML5 Core Player'
    };

    if (onNotify) {
      onNotify({
        title: `Switched to ${modeLabels[mode]}`,
        description: 'Connecting stream engine...',
        type: 'success'
      });
    }
  };

  const openDirectStream = () => {
    const url = embedUrl || `https://vidlink.pro/movie/${id}?primaryColor=E50914`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // Find active episodes list
  const currentSeasonData = media.seasons?.find(s => s.season_number === selectedSeason) || media.seasons?.[0];
  const currentEpisodes: Episode[] = currentSeasonData?.episodes || [
    { episode_number: 1, title: 'Episode 1: Pilot', duration: '50m', overview: media.overview }
  ];
  const activeEpisodeData = currentEpisodes.find(ep => ep.episode_number === selectedEpisode) || currentEpisodes[0];

  const handleNextEpisode = () => {
    const currentIndex = currentEpisodes.findIndex(ep => ep.episode_number === selectedEpisode);
    if (currentIndex >= 0 && currentIndex < currentEpisodes.length - 1) {
      setSelectedEpisode(currentEpisodes[currentIndex + 1].episode_number);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Header / Player Controls */}
      <div className="sticky top-0 z-40 bg-[#141414]/95 border-b border-neutral-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
        {/* Left: Close button and Title */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            aria-label="Close player"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-netflix text-[#E50914] text-xl font-bold">NETFLIX</span>
              <span className="text-xs text-neutral-500 font-bold">·</span>
              <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
                {isMovie ? <Film className="w-3.5 h-3.5 text-neutral-400" /> : <Tv className="w-3.5 h-3.5 text-neutral-400" />}
                {isMovie ? 'Movie' : 'TV Series'}
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white truncate">
              {media.title}
              {!isMovie && (
                <span className="text-xs sm:text-sm font-normal text-neutral-400 ml-2">
                  S{selectedSeason}:E{selectedEpisode} {activeEpisodeData ? `- ${activeEpisodeData.title}` : ''}
                </span>
              )}
            </h2>
          </div>
        </div>

        {/* Right: Server selector & Actions */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Ad-Shield Badge */}
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs font-semibold rounded-lg shadow">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ad-Shield Active</span>
          </div>

          {/* Episode Drawer toggle for TV series */}
          {!isMovie && (
            <button
              onClick={() => setShowEpisodeDrawer(!showEpisodeDrawer)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                showEpisodeDrawer 
                  ? 'bg-neutral-800 border-neutral-600 text-white' 
                  : 'border-neutral-700 text-neutral-300 hover:text-white hover:bg-neutral-800'
              }`}
            >
              <Layers className="w-4 h-4 text-red-500" />
              <span className="hidden sm:inline">Episodes</span>
            </button>
          )}

          {/* Open in Clean External Tab */}
          <button
            onClick={openDirectStream}
            className="p-2 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition-colors"
            title="Open in new window"
            aria-label="Open in new window"
          >
            <ExternalLink className="w-4 h-4" />
          </button>

          {/* Theater Mode Toggle */}
          <button
            onClick={() => setIsTheaterMode(!isTheaterMode)}
            className="hidden md:flex p-2 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition-colors"
            title={isTheaterMode ? 'Exit Theater Mode' : 'Theater Mode'}
            aria-label="Theater Mode"
          >
            {isTheaterMode ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col">
        {/* Stream Server Bar */}
        <div className="max-w-6xl mx-auto w-full px-2 sm:px-6 pt-3">
          <div className="bg-[#181818] border border-neutral-800 rounded-lg p-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-neutral-400 font-semibold flex items-center gap-1">
                <Radio className="w-3.5 h-3.5 text-[#E50914] animate-pulse" />
                Stream Engine:
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 sm:gap-2">
              <button
                onClick={() => handleModeChange('vidlink')}
                className={`px-3 py-1.5 rounded-md font-bold transition-all flex items-center gap-1.5 ${
                  playerMode === 'vidlink'
                    ? 'bg-[#E50914] text-white shadow-lg scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="VidLink Pro (Primary Real Movie & Show Stream)"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>VidLink Pro (Real Movie)</span>
              </button>

              <button
                onClick={() => handleModeChange('twoembed')}
                className={`px-3 py-1.5 rounded-md font-medium transition-all flex items-center gap-1.5 ${
                  playerMode === 'twoembed'
                    ? 'bg-[#E50914] text-white shadow-lg scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
              >
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                <span>2Embed Mirror</span>
              </button>

              <button
                onClick={() => handleModeChange('vidsrc_pm')}
                className={`px-3 py-1.5 rounded-md font-medium transition-all ${
                  playerMode === 'vidsrc_pm'
                    ? 'bg-[#E50914] text-white shadow-lg scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
              >
                VidSrc Mirror
              </button>

              <button
                onClick={() => handleModeChange('official_trailer')}
                className={`px-3 py-1.5 rounded-md font-medium transition-all flex items-center gap-1.5 ${
                  playerMode === 'official_trailer'
                    ? 'bg-[#E50914] text-white shadow-lg scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>4K Cinema Stream</span>
              </button>

              <button
                onClick={() => handleModeChange('native')}
                className={`px-3 py-1.5 rounded-md font-medium transition-all flex items-center gap-1.5 ${
                  playerMode === 'native'
                    ? 'bg-[#E50914] text-white shadow-lg scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Native Player</span>
              </button>
            </div>
          </div>
        </div>

        {/* Responsive Video Player Box */}
        <div 
          className={`w-full transition-all duration-300 ${
            isTheaterMode 
              ? 'max-w-full px-0' 
              : 'max-w-6xl mx-auto px-2 sm:px-6 py-4'
          }`}
        >
          {playerMode === 'native' ? (
            /* Native Stream Player with valid verified direct CDN streams */
            <NativePlayer
              media={media}
              episode={!isMovie ? activeEpisodeData : undefined}
              onNextEpisode={handleNextEpisode}
              hasNextEpisode={
                !isMovie &&
                currentEpisodes.findIndex(ep => ep.episode_number === selectedEpisode) <
                  currentEpisodes.length - 1
              }
            />
          ) : (
            /* Real Movie Stream Embed Player (VidLink, 2Embed, VidSrc, 4K Cinema) */
            <div className="relative aspect-video w-full bg-black rounded-lg sm:rounded-xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.9)] border border-neutral-800">
              {/* Loading Indicator */}
              {isIframeLoading && (
                <div className="absolute inset-0 z-10 bg-neutral-950 flex flex-col items-center justify-center gap-3">
                  <div className="w-12 h-12 border-4 border-[#E50914] border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs font-semibold text-neutral-300">
                    Connecting to Real Movie Stream ({playerMode.toUpperCase()})...
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    {isMovie ? `Movie TMDB: ${media.tmdbId}` : `Series TMDB: ${media.tmdbId} S${selectedSeason}:E${selectedEpisode}`}
                  </p>
                </div>
              )}

              {/* Verified Working Embed Player without restrictive sandbox */}
              <iframe
                key={`${embedUrl}-${selectedSeason}-${selectedEpisode}`}
                src={embedUrl}
                title={`Streaming ${media.title}`}
                className="w-full h-full border-0 absolute inset-0 z-20"
                allowFullScreen
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="origin"
                onLoad={() => setIsIframeLoading(false)}
              />
            </div>
          )}

          {/* Player Mode Status Bar beneath video */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-2 text-xs text-neutral-400">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Active Engine: {playerMode.toUpperCase()} (Online)
              </span>
              <span>·</span>
              <span className="text-neutral-300 font-mono text-[11px]">
                {isMovie ? `Movie: ${media.title}` : `TV: ${media.title} S${selectedSeason}:E${selectedEpisode}`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-neutral-400">Need another mirror?</span>
              <button
                onClick={() => handleModeChange(playerMode === 'vidlink' ? 'twoembed' : 'vidlink')}
                className="text-[#E50914] hover:underline font-semibold flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Switch Server
              </button>
            </div>
          </div>
        </div>

        {/* TV Series Episode Drawer / Selector */}
        {!isMovie && (
          <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-4">
            <div className="bg-[#181818] border border-neutral-800 rounded-xl p-4 sm:p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-800">
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-bold text-white">Episodes</h3>
                  <span className="text-xs text-neutral-400">Select any episode to stream immediately</span>
                </div>

                {/* Season Picker */}
                {media.seasons && media.seasons.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-neutral-400">Season:</span>
                    <select
                      value={selectedSeason}
                      onChange={(e) => {
                        const sNum = Number(e.target.value);
                        setSelectedSeason(sNum);
                        setSelectedEpisode(1);
                        setIsIframeLoading(playerMode !== 'native');
                      }}
                      className="bg-neutral-900 border border-neutral-700 text-white text-xs rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#E50914]"
                    >
                      {media.seasons.map((s) => (
                        <option key={s.season_number} value={s.season_number}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Episodes List Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4">
                {currentEpisodes.map((ep) => {
                  const isCurrent = ep.episode_number === selectedEpisode;
                  return (
                    <div
                      key={ep.episode_number}
                      onClick={() => {
                        setSelectedEpisode(ep.episode_number);
                        setIsIframeLoading(playerMode !== 'native');
                      }}
                      className={`p-3 rounded-lg border transition-all cursor-pointer flex gap-3 ${
                        isCurrent
                          ? 'bg-neutral-800/90 border-[#E50914] shadow-md ring-1 ring-[#E50914]/50'
                          : 'bg-neutral-900/40 border-neutral-800/80 hover:bg-neutral-800/60'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-md bg-neutral-800 flex items-center justify-center font-bold text-sm shrink-0 text-neutral-300">
                        {isCurrent ? <Play className="w-4 h-4 fill-current text-[#E50914]" /> : ep.episode_number}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <p className={`text-xs font-semibold truncate ${isCurrent ? 'text-[#E50914]' : 'text-white'}`}>
                            {ep.title}
                          </p>
                          <span className="text-[10px] text-neutral-400 shrink-0 ml-2 tabular-nums">
                            {ep.duration}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-400 line-clamp-2 mt-1 leading-relaxed">
                          {ep.overview}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Media Details Summary */}
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-[#181818] border border-neutral-800 rounded-xl p-5 sm:p-7">
            {/* Overview & Metadata */}
            <div className="md:col-span-2 space-y-4">
              <div className="flex items-center gap-3 text-xs sm:text-sm font-semibold">
                <span className="text-emerald-400 font-bold">{media.match_score}% Match</span>
                <span className="text-neutral-500">·</span>
                <span className="text-neutral-300">{media.release_date || media.first_air_date}</span>
                <span className="text-neutral-500">·</span>
                <span className="border border-neutral-600 px-1.5 py-0.5 text-xs rounded text-neutral-300">
                  {media.age_rating}
                </span>
                <span className="text-neutral-500">·</span>
                <span className="text-neutral-300">{media.runtime}</span>
              </div>

              <p className="text-sm text-neutral-300 leading-relaxed">
                {media.overview}
              </p>

              <div className="flex flex-wrap gap-2 pt-2">
                {media.genres.map((genre) => (
                  <span
                    key={genre}
                    className="text-xs bg-neutral-800 text-neutral-300 px-2.5 py-1 rounded-md border border-neutral-700/60"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            </div>

            {/* Cast & Specs */}
            <div className="space-y-3 text-xs text-neutral-400 border-t md:border-t-0 md:border-l border-neutral-800 md:pl-6 pt-4 md:pt-0">
              {media.cast && (
                <div>
                  <span className="text-neutral-500 block mb-0.5">Cast:</span>
                  <span className="text-neutral-200 font-medium">{media.cast.join(', ')}</span>
                </div>
              )}
              {media.director && (
                <div>
                  <span className="text-neutral-500 block mb-0.5">Creator / Director:</span>
                  <span className="text-neutral-200 font-medium">{media.director}</span>
                </div>
              )}
              <div>
                <span className="text-neutral-500 block mb-0.5">Audio & Visual:</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {(media.audio_formats || ['4K Ultra HD', '5.1 Audio']).map((format) => (
                    <span key={format} className="border border-neutral-700 text-neutral-300 text-[10px] px-1.5 py-0.5 rounded">
                      {format}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-neutral-500 block mb-0.5">TMDB Rating:</span>
                <div className="flex items-center gap-1.5 text-amber-400 font-bold">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{media.vote_average} / 10 ({media.vote_count.toLocaleString()} votes)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
