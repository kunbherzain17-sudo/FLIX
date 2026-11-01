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
  FastForward,
  Keyboard,
  Gauge,
  Check,
  Info,
  Subtitles,
  Volume2
} from 'lucide-react';
import { MediaItem, Episode, Season } from '../types/media';
import {
  fetchAllSeasonsForMedia,
  fetchSeasonEpisodesOnDemand,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  VERIFIED_CINEMA_BACKDROPS
} from '../utils/mediaEnricher';

interface VideoPlayerModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export type PlayerServer = 
  | 'vidsrc_pm'
  | 'vidsrc_cc'
  | 'multiembed'
  | 'autoembed'
  | 'official_cinema';

export type QualityMode = 'auto-1080' | '1080' | '720' | 'smooth';

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onNotify
}) => {
  // Keep the existing default stream selection and playback preferences.
  const [currentServer, setCurrentServer] = useState<PlayerServer>('vidsrc_pm');
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto-1080');
  const [audioBoost, setAudioBoost] = useState<number>(2.2);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isIframeLoading, setIsIframeLoading] = useState<boolean>(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState<boolean>(false);
  const [showHotkeysModal, setShowHotkeysModal] = useState<boolean>(false);
  const [showTitleInfoModal, setShowTitleInfoModal] = useState<boolean>(false);
  const [showAudioSubsModal, setShowAudioSubsModal] = useState<boolean>(false);
  const [selectedAudio, setSelectedAudio] = useState<string>('English [Original]');
  const [selectedSubtitles, setSelectedSubtitles] = useState<string>('Off');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState<boolean>(false);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [resolvedSeasons, setResolvedSeasons] = useState<Season[]>([]);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);

  const isExplicitUserActionRef = useRef<boolean>(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Sync initial season/episode and dynamically load available episodes.
  useEffect(() => {
    if (!media) return;

    if (media.seasons && media.seasons.length > 0) {
      setResolvedSeasons(media.seasons);
      const firstSeason = media.seasons[0];
      setSelectedSeason(firstSeason.season_number);
      if (firstSeason.episodes.length > 0) {
        setSelectedEpisode(firstSeason.episodes[0].episode_number);
      }
    } else {
      setResolvedSeasons([]);
      setSelectedSeason(1);
      setSelectedEpisode(1);
    }

    if (media.media_type === 'tv') {
      let cancelled = false;
      setIsLoadingSeasons(true);
      fetchAllSeasonsForMedia(media)
        .then((allSeasons) => {
          if (cancelled || allSeasons.length === 0) return;
          setResolvedSeasons(allSeasons);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingSeasons(false);
        });
      setIsIframeLoading(true);
      setNextEpisodeCountdown(null);

      return () => {
        cancelled = true;
      };
    }

    setIsIframeLoading(true);
    setNextEpisodeCountdown(null);
  }, [media]);

  // ZERO-AD POPUP INTERCEPTOR:
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function(url?: string | URL, target?: string, features?: string) {
      if (isExplicitUserActionRef.current) {
        isExplicitUserActionRef.current = false;
        return originalOpen.call(window, url, target, features);
      }
      console.info('[FLIX] Blocked background pop-up request:', url);
      onNotify?.({
        title: 'Pop-up blocked',
        description: 'A background window was prevented.',
        type: 'info'
      });
      return null;
    };

    return () => {
      window.open = originalOpen;
    };
  }, [onNotify]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        if (showHotkeysModal) {
          setShowHotkeysModal(false);
        } else if (showTitleInfoModal) {
          setShowTitleInfoModal(false);
        } else if (showAudioSubsModal) {
          setShowAudioSubsModal(false);
        } else if (showEpisodeDrawer) {
          setShowEpisodeDrawer(false);
        } else {
          onClose();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setIsTheaterMode((prev) => !prev);
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setShowTitleInfoModal((prev) => !prev);
      } else if (e.key === '1') {
        handleServerChange('vidsrc_pm');
      } else if (e.key === '2') {
        handleServerChange('vidsrc_cc');
      } else if (e.key === '3') {
        handleServerChange('multiembed');
      } else if (e.key === '4') {
        handleServerChange('autoembed');
      } else if (e.key === '5') {
        handleServerChange('official_cinema');
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        const nextSub = selectedSubtitles === 'Off' ? 'English [CC]' : 'Off';
        setSelectedSubtitles(nextSub);
        iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SUBTITLES', subtitles: nextSub }, '*');
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setShowAudioSubsModal((prev) => !prev);
      } else if (e.key === '?') {
        setShowHotkeysModal((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, showHotkeysModal, showTitleInfoModal, showAudioSubsModal, showEpisodeDrawer, selectedSubtitles]);

  // Listen for Audio/Subtitles changes initiated inside the embedded player's native controls
  useEffect(() => {
    const handlePlayerMessage = (ev: MessageEvent) => {
      if (!ev?.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'PLAYER_AUDIO_SUBS_CHANGED') {
        if (ev.data.audio) setSelectedAudio(String(ev.data.audio));
        if (ev.data.subtitles) setSelectedSubtitles(String(ev.data.subtitles));
      }
    };
    window.addEventListener('message', handlePlayerMessage);
    return () => window.removeEventListener('message', handlePlayerMessage);
  }, []);

  // Next Episode Countdown Timer
  useEffect(() => {
    if (nextEpisodeCountdown === null) return;
    if (nextEpisodeCountdown <= 0) {
      handleTriggerNextEpisode();
      setNextEpisodeCountdown(null);
      return;
    }

    const timer = setTimeout(() => {
      setNextEpisodeCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);

    return () => clearTimeout(timer);
  }, [nextEpisodeCountdown]);

  if (!media) return null;

  const isMovie = media.media_type === 'movie';
  const hasRealImdbId = Boolean(
    media.imdbId &&
      /^tt\d{6,10}$/.test(media.imdbId) &&
      media.imdbId !== `tt${media.tmdbId}` &&
      !/^tt9\d{7,}$/.test(media.imdbId)
  );
  const hasRealTmdbId = Boolean(media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000);
  const streamId = hasRealTmdbId
    ? media.tmdbId
    : hasRealImdbId
    ? media.imdbId
    : media.imdbId || media.tmdbId;
  const isImdb = typeof streamId === 'string' && streamId.startsWith('tt');

  const getEmbedUrl = (): string => {
    const params = new URLSearchParams({
      type: isMovie ? 'movie' : 'tv',
      imdbId: hasRealImdbId ? String(media.imdbId) : '',
      tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
      season: String(selectedSeason),
      episode: String(selectedEpisode),
      title: media.title,
      category: media.category || '',
      trailerKey: media.trailer_key || '',
      server: currentServer,
      backdrop: media.backdrop_path || media.poster_path || ''
    });
    return `/api/embed?${params.toString()}`;
  };

  const getExternalStreamUrl = (): string => {
    const isPakistani =
      media.category === 'pakistani' ||
      /parizaad|tere bin|kabhi main kabhi tum|ishq murshid|humsafar|meray paas tum ho|zindagi gulzar hai/i.test(
        media.title
      );
    if (isPakistani || currentServer === 'official_cinema') {
      const q = isMovie
        ? `${media.title} Full Movie 1080p HD`
        : `${media.title} Episode ${selectedEpisode} Full Episode 1080p HD`;
      return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    }
    switch (currentServer) {
      case 'vidsrc_pm':
        return isMovie
          ? `https://vidsrc.mov/embed/movie/${streamId}`
          : `https://vidsrc.mov/embed/tv/${streamId}/${selectedSeason}/${selectedEpisode}`;
      case 'vidsrc_cc':
        return isMovie
          ? `https://vidsrc.cc/v2/embed/movie/${streamId}`
          : `https://vidsrc.cc/v2/embed/tv/${streamId}/${selectedSeason}/${selectedEpisode}`;
      case 'multiembed':
        return isMovie
          ? `https://multiembed.mov/?video_id=${streamId}${isImdb ? '' : '&tmdb=1'}`
          : `https://multiembed.mov/?video_id=${streamId}${isImdb ? '' : '&tmdb=1'}&s=${selectedSeason}&e=${selectedEpisode}`;
      case 'autoembed':
        return isMovie
          ? `https://player.autoembed.cc/embed/movie/${streamId}`
          : `https://player.autoembed.cc/embed/tv/${streamId}/${selectedSeason}/${selectedEpisode}`;
      default:
        return isMovie
          ? `https://vidsrc.mov/embed/movie/${streamId}`
          : `https://vidsrc.mov/embed/tv/${streamId}/${selectedSeason}/${selectedEpisode}`;
    }
  };

  const embedUrl = getEmbedUrl();

  const handleServerChange = (server: PlayerServer) => {
    setCurrentServer(server);
    setIsIframeLoading(true);
    setNextEpisodeCountdown(null);

    const labels: Record<PlayerServer, string> = {
      vidsrc_pm: 'VidSrc',
      vidsrc_cc: 'VidSrc v2',
      multiembed: 'MultiEmbed',
      autoembed: 'AutoEmbed',
      official_cinema: 'YouTube'
    };

    if (onNotify) {
      onNotify({
        title: `Switched to ${labels[server]}`,
        description: 'Loading the selected source.',
        type: 'success'
      });
    }
  };

  const handleQualityChange = (mode: QualityMode) => {
    setQualityMode(mode);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_QUALITY', quality: mode }, '*');
    const labels: Record<QualityMode, string> = {
      'auto-1080': 'Auto',
      '1080': 'Standard',
      '720': 'Balanced',
      'smooth': 'Data saver'
    };
    onNotify?.({
      title: `Playback preference: ${labels[mode]}`,
      description: 'The selected preference was sent to the player.',
      type: 'info'
    });
  };

  const handleAudioBoostCycle = () => {
    const nextBoost = audioBoost < 2 ? 2.2 : audioBoost < 3 ? 3.2 : 1.0;
    setAudioBoost(nextBoost);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_BOOST', boost: nextBoost }, '*');
    onNotify?.({
      title: `Audio boost: ${nextBoost.toFixed(1)}x`,
      description: 'The selected preference was sent to the player.',
      type: 'success'
    });
  };

  const handleSpeedSelect = (speed: number) => {
    setPlaybackSpeed(speed);
    setShowSpeedMenu(false);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SPEED', speed }, '*');
    onNotify?.({
      title: `Playback Speed: ${speed}x`,
      description: speed === 1 ? 'Standard speed' : `Playing at ${speed}x rate`,
      type: 'info'
    });
  };

  const handleAudioTrackSelect = (track: string, options?: { loadDubStream?: boolean }) => {
    setSelectedAudio(track);
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'SET_AUDIO_TRACK',
        track,
        loadDubStream: Boolean(options?.loadDubStream)
      },
      '*'
    );
    onNotify?.({
      title: `Audio track: ${track}`,
      description: 'The selected preference was sent to the player.',
      type: 'success'
    });
  };

  const handleSubtitleSelect = (sub: string) => {
    setSelectedSubtitles(sub);
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'SET_SUBTITLES',
        subtitles: sub
      },
      '*'
    );
    onNotify?.({
      title: sub === 'Off' ? 'Subtitles Disabled' : `Subtitles: ${sub}`,
      description: sub === 'Off' ? 'Subtitle preference set to off.' : 'The selected preference was sent to the player.',
      type: 'info'
    });
  };

  const openDirectStream = () => {
    isExplicitUserActionRef.current = true;
    window.open(getExternalStreamUrl(), '_blank', 'noopener,noreferrer');
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      playerContainerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const effectiveSeasons =
    resolvedSeasons.length > 0 ? resolvedSeasons : media.seasons || [];
  const currentSeasonData =
    effectiveSeasons.find((s) => s.season_number === selectedSeason) ||
    effectiveSeasons[0];
  const currentEpisodes: Episode[] = currentSeasonData?.episodes || [
    { episode_number: 1, title: 'Episode 1', duration: '50m', overview: media.overview }
  ];
  const activeEpisodeData =
    currentEpisodes.find((ep) => ep.episode_number === selectedEpisode) ||
    currentEpisodes[0];

  const hasNextEpisode =
    !isMovie && currentEpisodes.some((ep) => ep.episode_number === selectedEpisode + 1);

  const handleSeasonPick = async (sNum: number) => {
    setSelectedSeason(sNum);
    setSelectedEpisode(1);
    setIsIframeLoading(true);
    setNextEpisodeCountdown(null);

    if (media.tmdbId && media.tmdbId < 90000000) {
      const eps = await fetchSeasonEpisodesOnDemand(
        media.tmdbId,
        sNum,
        media.title,
        media.backdrop_path
      );
      if (eps && eps.length > 0) {
        setResolvedSeasons((prev) =>
          prev.map((s) => (s.season_number === sNum ? { ...s, episodes: eps } : s))
        );
      }
    }
  };

  const handleTriggerNextEpisode = () => {
    const nextEp = selectedEpisode + 1;
    setSelectedEpisode(nextEp);
    setIsIframeLoading(true);
    setNextEpisodeCountdown(null);
    onNotify?.({
      title: `Starting Episode ${nextEp}`,
      description: `Loading episode ${nextEp}.`,
      type: 'info'
    });
  };

  return (
    <div 
      data-testid="video-player-modal"
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Header / Player Controls */}
      <div className="sticky top-0 z-40 bg-[#0a0a0a]/95 border-b border-neutral-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
        {/* Left: Close button and Title */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="Close player"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flix-wordmark text-sm tracking-[0.1em]">
                <span className="flix-symbol h-6 w-6 rounded-md text-[0.65rem]">F</span>
                <span>FLIX</span>
              </span>
              <span className="text-xs text-neutral-500 font-bold">·</span>
              <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
                {isMovie ? <Film className="w-3.5 h-3.5 text-neutral-400" /> : <Tv className="w-3.5 h-3.5 text-neutral-400" />}
                {isMovie ? 'Movie' : 'Series'}
              </span>
              <span className="text-xs text-neutral-500 font-bold">·</span>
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

        {/* Right: Quick actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 max-w-full overflow-x-auto no-scrollbar">
          <button
            onClick={handleAudioBoostCycle}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              audioBoost >= 3
                ? 'bg-[#36171a]/90 border-[#f04452] text-white'
                : audioBoost >= 2
                ? 'bg-neutral-800 border-neutral-600 text-neutral-200'
                : 'bg-neutral-900 border-neutral-700 text-neutral-300'
            }`}
            title={`Audio boost ${audioBoost.toFixed(1)}x`}
            aria-label={`Audio boost ${audioBoost.toFixed(1)}x`}
          >
            <Volume2 className="w-4 h-4" />
            <span className="hidden lg:inline">{audioBoost.toFixed(1)}x</span>
          </button>

          {/* Playback Speed Selector */}
          <div className="relative">
            <button
              onClick={() => setShowSpeedMenu(!showSpeedMenu)}
              data-testid="playback-speed-button"
              className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              title="Playback Speed"
            >
              <Gauge className="w-3.5 h-3.5 text-neutral-300" />
              <span>{playbackSpeed}x</span>
            </button>

            {showSpeedMenu && (
              <div 
                data-testid="speed-dropdown-menu"
                className="absolute right-0 mt-2 w-36 bg-[#1a1a1a] border border-neutral-700 rounded-lg shadow-2xl py-1.5 z-50 text-xs animate-fade-in"
              >
                <div className="px-3 py-1 text-[10px] uppercase font-bold text-neutral-400 border-b border-neutral-800">
                  Playback Speed
                </div>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => handleSpeedSelect(spd)}
                    data-testid={`speed-option-${spd}x`}
                    className="w-full text-left px-3 py-1.5 hover:bg-neutral-800 flex items-center justify-between text-neutral-200 cursor-pointer"
                  >
                    <span>{spd}x {spd === 1 ? '(Normal)' : ''}</span>
                    {playbackSpeed === spd && <Check className="w-3.5 h-3.5 text-[#f04452]" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Episode Drawer toggle for TV series */}
          {!isMovie && (
            <button
              onClick={() => setShowEpisodeDrawer(!showEpisodeDrawer)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                showEpisodeDrawer 
                  ? 'bg-neutral-800 border-neutral-600 text-white' 
                  : 'border-neutral-700 text-neutral-300 hover:text-white hover:bg-neutral-800'
              }`}
            >
              <Layers className="w-4 h-4 text-[#f04452]" />
              <span className="hidden sm:inline">Episodes</span>
            </button>
          )}

          {/* Audio & Subtitles selector */}
          <button
            onClick={() => setShowAudioSubsModal(!showAudioSubsModal)}
            data-testid="audio-subs-button"
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showAudioSubsModal
                ? 'bg-[#d93444] border-[#f04452] text-white'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200'
            }`}
            title="Audio & Subtitles (A)"
            aria-label="Audio & Subtitles"
          >
            <Subtitles className="w-3.5 h-3.5 text-neutral-200" />
            <span className="hidden sm:inline">Audio & Subs</span>
            <span data-testid="audio-subs-status" className="text-[10px] font-bold text-neutral-300 px-1.5 py-0.5 rounded bg-black/50">
              {selectedAudio.split(' ')[0]} · {selectedSubtitles === 'Off' ? 'Off' : selectedSubtitles.split(' ')[0]}
            </span>
          </button>

          {/* Title information */}
          <button
            onClick={() => setShowTitleInfoModal(!showTitleInfoModal)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showTitleInfoModal
                ? 'bg-neutral-800 border-neutral-500 text-white'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300'
            }`}
            title="Title information (D)"
            aria-label="Title information"
          >
            <Info className="w-3.5 h-3.5 text-neutral-300" />
            <span className="hidden sm:inline">Title info</span>
          </button>

          {/* Hotkeys helper */}
          <button
            onClick={() => setShowHotkeysModal(true)}
            className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition-colors cursor-pointer"
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          {/* Open Direct Window */}
          <button
            onClick={openDirectStream}
            className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Open in Full Browser Window"
            aria-label="Open in Full Browser Window"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Open externally</span>
          </button>

          {/* Theater Mode Toggle */}
          <button
            onClick={() => setIsTheaterMode(!isTheaterMode)}
            className="hidden md:flex p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition-colors cursor-pointer"
            title={isTheaterMode ? 'Exit Theater Mode' : 'Theater Mode'}
            aria-label="Theater Mode"
          >
            {isTheaterMode ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col">
        {/* Playback source and quality controls */}
        <div className="max-w-6xl mx-auto w-full px-2 sm:px-6 pt-3">
          <div className="bg-[#171717] border border-neutral-800 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-neutral-400 font-semibold flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-[#f04452]" />
                Quality:
              </span>

              {/* Playback preference */}
              <div className="flex items-center gap-1 bg-neutral-900/90 border border-neutral-800 rounded-md p-0.5">
                <button
                  onClick={() => handleQualityChange('auto-1080')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'auto-1080'
                      ? 'bg-[#d93444] text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Use the player's automatic quality setting"
                >
                  Auto
                </button>
                <button
                  onClick={() => handleQualityChange('1080')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === '1080'
                      ? 'bg-[#d93444] text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Use the player's fixed quality setting"
                >
                  Fixed
                </button>
                <button
                  onClick={() => handleQualityChange('smooth')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'smooth'
                      ? 'bg-amber-600 text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Request the player's lower-data setting"
                >
                  Data saver
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => handleServerChange('vidsrc_pm')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'vidsrc_pm'
                    ? 'bg-[#d93444] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="VidSrc"
                aria-pressed={currentServer === 'vidsrc_pm'}
              >
                <span>VidSrc</span>
              </button>

              <button
                onClick={() => handleServerChange('vidsrc_cc')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'vidsrc_cc'
                    ? 'bg-[#d93444] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="VidSrc v2"
                aria-pressed={currentServer === 'vidsrc_cc'}
              >
                <span>VidSrc v2</span>
              </button>

              <button
                onClick={() => handleServerChange('multiembed')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  currentServer === 'multiembed'
                    ? 'bg-[#d93444] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="MultiEmbed"
                aria-pressed={currentServer === 'multiembed'}
              >
                <span>MultiEmbed</span>
              </button>

              <button
                onClick={() => handleServerChange('autoembed')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  currentServer === 'autoembed'
                    ? 'bg-[#d93444] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="AutoEmbed"
                aria-pressed={currentServer === 'autoembed'}
              >
                <span>AutoEmbed</span>
              </button>

              <button
                onClick={() => handleServerChange('official_cinema')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'official_cinema'
                    ? 'bg-[#d93444] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="YouTube"
                aria-pressed={currentServer === 'official_cinema'}
              >
                <span>YouTube</span>
              </button>
            </div>
          </div>
        </div>

        {/* Video Player Display */}
        <div 
          ref={playerContainerRef}
          className={`w-full transition-all duration-300 ${
            isTheaterMode 
              ? 'max-w-full px-0' 
              : 'max-w-6xl mx-auto px-2 sm:px-6 py-4'
          }`}
        >
          <div className="relative aspect-video w-full bg-black rounded-lg sm:rounded-xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.9)] border border-neutral-800">
            {/* Loading Indicator */}
            {isIframeLoading && (
              <div className="absolute inset-0 z-10 bg-neutral-950 flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 border-4 border-[#f04452] border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold text-neutral-300">
                  Loading {media.title}...
                </p>
                <p className="text-[11px] text-neutral-500">
                  {isMovie ? 'Movie' : `Series · S${selectedSeason}:E${selectedEpisode}`}
                </p>
              </div>
            )}

            {/* Next Episode Autoplay Countdown Banner */}
            {nextEpisodeCountdown !== null && (
              <div className="absolute bottom-6 right-6 z-30 bg-[#0a0a0a]/95 border border-neutral-700 rounded-xl p-4 shadow-2xl flex items-center gap-4 animate-fade-in">
                <div>
                  <p className="text-xs font-semibold text-neutral-400">Next Episode in</p>
                  <p className="text-2xl font-black text-white">{nextEpisodeCountdown}s</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleTriggerNextEpisode}
                    className="px-4 py-2 bg-[#d93444] hover:bg-[#b92736] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <FastForward className="w-4 h-4 fill-current" />
                    Play Now
                  </button>
                  <button
                    onClick={() => setNextEpisodeCountdown(null)}
                    className="px-3 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Video Player iframe — NO sandbox attribute */}
            <iframe
              ref={iframeRef}
              key={`${embedUrl}-${selectedSeason}-${selectedEpisode}`}
              src={embedUrl}
              title={`Streaming ${media.title}`}
              className="w-full h-full border-0 absolute inset-0 z-20"
              allowFullScreen
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              referrerPolicy="origin"
              onLoad={() => {
                setIsIframeLoading(false);
                if (qualityMode !== 'auto-1080') {
                  iframeRef.current?.contentWindow?.postMessage({ type: 'SET_QUALITY', quality: qualityMode }, '*');
                }
                if (playbackSpeed !== 1) {
                  iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SPEED', speed: playbackSpeed }, '*');
                }
                iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_BOOST', boost: audioBoost }, '*');
                iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_TRACK', track: selectedAudio }, '*');
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_SUBTITLES', subtitles: selectedSubtitles },
                  '*'
                );
              }}
            />

          </div>

          <div className="mt-2 flex items-center justify-end px-2 text-xs">
            {hasNextEpisode && (
              <button
                onClick={() => setNextEpisodeCountdown(5)}
                className="flex items-center gap-1.5 text-neutral-300 hover:text-white transition-colors cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 text-[#f04452]" />
                <span>Next episode</span>
              </button>
            )}
          </div>
        </div>

        {/* TV Series Episode Drawer with 16:9 HD Episode Thumbnails */}
        {!isMovie && (
          <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-4">
            <div className="bg-[#171717] border border-neutral-800 rounded-xl p-4 sm:p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-800">
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-bold text-white">
                    Episodes · Season {selectedSeason}
                  </h3>
                  <span className="text-xs text-neutral-400">
                    ({currentEpisodes.length} Episodes Available
                    {isLoadingSeasons ? ' · Syncing seasons...' : ''})
                  </span>
                </div>

                {/* Season Picker */}
                {effectiveSeasons.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-neutral-400">Season:</span>
                    <select
                      value={selectedSeason}
                      onChange={(e) => handleSeasonPick(Number(e.target.value))}
                      data-testid="season-selector"
                      className="bg-neutral-900 border border-neutral-700 text-white text-xs rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#f04452] cursor-pointer"
                    >
                      {effectiveSeasons.map((s) => (
                        <option key={s.season_number} value={s.season_number}>
                          {s.name} ({s.episodes.length} Episodes)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Episodes List Grid with Crisp 16:9 HD Stills */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 max-h-[420px] overflow-y-auto pr-1">
                {currentEpisodes.map((ep) => {
                  const isCurrent = ep.episode_number === selectedEpisode;
                  const epThumb = getOptimizedImageUrl(
                    ep.thumbnail || ep.still_path || media.backdrop_path || media.poster_path,
                    'w780'
                  );
                  return (
                    <div
                      key={ep.episode_number}
                      onClick={() => {
                        setSelectedEpisode(ep.episode_number);
                        setIsIframeLoading(true);
                        setNextEpisodeCountdown(null);
                      }}
                      className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center gap-3.5 group ${
                        isCurrent
                          ? 'bg-neutral-800/90 border-[#f04452] shadow-md ring-1 ring-[#f04452]/50'
                          : 'bg-neutral-900/40 border-neutral-800/80 hover:bg-neutral-800/60'
                      }`}
                    >
                      <div className="relative w-28 sm:w-32 aspect-video rounded-md overflow-hidden bg-neutral-950 shrink-0 border border-white/10">
                        <img
                          src={epThumb}
                          srcSet={getResponsiveSrcSet(epThumb, 'backdrop')}
                          sizes="128px"
                          alt={ep.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const target = e.currentTarget;
                            const fallback = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'w780');
                            if (target.src !== fallback) {
                              target.src = fallback;
                            } else {
                              target.src = VERIFIED_CINEMA_BACKDROPS[0];
                            }
                          }}
                          className="w-full h-full object-cover hd-thumbnail filter brightness-90 group-hover:brightness-110 transition-all"
                        />
                        <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center ${
                            isCurrent ? 'bg-[#d93444] text-white' : 'bg-black/75 border border-white/70 text-white'
                          }`}>
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </div>
                        </div>
                        <span className="absolute bottom-1 left-1.5 bg-black/80 text-[10px] font-bold text-white px-1.5 py-0.2 rounded tabular-nums">
                          E{ep.episode_number}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className={`text-xs sm:text-sm font-bold truncate ${isCurrent ? 'text-[#f04452]' : 'text-white'}`}>
                            {ep.title}
                          </p>
                          <span className="text-[10px] text-neutral-400 shrink-0 tabular-nums">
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-[#171717] border border-neutral-800 rounded-xl p-5 sm:p-7">
            {/* Overview & Metadata */}
            <div className="md:col-span-2 space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold">
                {(media.release_date || media.first_air_date) && (
                  <>
                    <span className="text-neutral-300">{media.release_date || media.first_air_date}</span>
                    <span className="text-neutral-500">·</span>
                  </>
                )}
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
                <span className="text-neutral-500 block mb-0.5">Rating:</span>
                <div className="flex items-center gap-1.5 text-amber-400 font-bold">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{media.vote_average} / 10 ({media.vote_count.toLocaleString()} ratings)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts Modal */}
      {showHotkeysModal && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowHotkeysModal(false)}
        >
          <div 
            className="bg-[#171717] border border-neutral-700 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#f04452]" />
                Keyboard Shortcuts
              </h3>
              <button 
                onClick={() => setShowHotkeysModal(false)}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-neutral-300">
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Fullscreen</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">F</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Theater Mode</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">T</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Switch Servers</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">1 - 5</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Close Player</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">Esc</kbd>
              </div>
              <div className="flex justify-between items-center py-1">
                <span>Show Shortcuts</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">?</kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Title information */}
      {showTitleInfoModal && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowTitleInfoModal(false)}
        >
          <div 
            className="bg-[#171717] border border-neutral-700 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm font-sans flex items-center gap-2">
                <Info className="w-4 h-4 text-[#f04452]" />
                Title information
              </h3>
              <button 
                onClick={() => setShowTitleInfoModal(false)}
                className="text-neutral-400 hover:text-white cursor-pointer font-sans"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-neutral-300">
              <div className="flex justify-between gap-4 py-2 border-b border-neutral-800/80">
                <span className="text-neutral-500">Title</span>
                <span className="text-white text-right">{media.title}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800/80">
                <span className="text-neutral-500">Type</span>
                <span className="text-white">{isMovie ? 'Film' : 'Series'}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800/80">
                <span className="text-neutral-500">Year</span>
                <span className="text-white">{media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4) || '—'}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800/80">
                <span className="text-neutral-500">Rating</span>
                <span className="text-white">{media.age_rating}</span>
              </div>
              {media.genres.length > 0 && (
                <div className="flex justify-between gap-4 py-2">
                  <span className="text-neutral-500 shrink-0">Genres</span>
                  <span className="text-white text-right">{media.genres.join(' · ')}</span>
                </div>
              )}
            </div>

            <p className="text-[10px] text-neutral-500 pt-1 font-sans">
              Press D or Esc to close.
            </p>
          </div>
        </div>
      )}

      {/* Audio & Subtitles Selector Modal */}
      {showAudioSubsModal && (
        <div
          data-testid="audio-subs-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowAudioSubsModal(false)}
        >
          <div
            className="bg-[#171717] border border-neutral-700 rounded-xl max-w-lg w-full p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base flex items-center gap-2">
                  <Subtitles className="w-4 h-4 text-[#f04452]" />
                  Audio Tracks & Subtitles (CC)
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Selected: <span className="text-neutral-200 font-semibold">{selectedAudio}</span> · Subtitles:{' '}
                  <span className="text-white font-semibold">{selectedSubtitles}</span>
                </p>
              </div>
              <button
                onClick={() => setShowAudioSubsModal(false)}
                data-testid="close-audio-subs-modal"
                className="text-neutral-400 hover:text-white cursor-pointer p-1"
                aria-label="Close Audio and Subtitles modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {/* Audio Tracks */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-1.5 flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  Audio Track
                </p>
                {[
                  'English [Original]',
                  'Hindi [5.1]',
                  'Urdu [Stereo]',
                  'Spanish [5.1]',
                  'Japanese [Original]',
                  'Korean [Original]',
                  'French [5.1]',
                  'German [5.1]'
                ].map((track) => (
                  <button
                    key={track}
                    data-testid={`audio-option-${track}`}
                    onClick={() => handleAudioTrackSelect(track)}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                      selectedAudio === track
                        ? 'bg-[#d93444]/20 border border-[#f04452] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{track}</span>
                    {selectedAudio === track && <Check className="w-3.5 h-3.5 text-[#f04452]" />}
                  </button>
                ))}
              </div>

              {/* Subtitles */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-1.5 flex items-center gap-1.5">
                  <Subtitles className="w-3.5 h-3.5 text-[#f04452]" />
                  Subtitles / CC
                </p>
                {[
                  'Off',
                  'English [CC]',
                  'Hindi',
                  'Urdu',
                  'Spanish',
                  'Japanese',
                  'Korean',
                  'French',
                  'German'
                ].map((sub) => (
                  <button
                    key={sub}
                    data-testid={`subtitle-option-${sub}`}
                    onClick={() => handleSubtitleSelect(sub)}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                      selectedSubtitles === sub
                        ? 'bg-[#d93444]/20 border border-[#f04452] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{sub}</span>
                    {selectedSubtitles === sub && <Check className="w-3.5 h-3.5 text-[#f04452]" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Audio source */}
            <div className="pt-3 border-t border-neutral-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-neutral-900/90 border border-neutral-800 rounded-lg p-3">
                <div>
                  <p className="font-bold text-white">Find another audio version</p>
                  <p className="text-[11px] text-neutral-400">
                    Search for a separate {selectedAudio.split(' ')[0]} version. Available audio depends on the source.
                  </p>
                </div>
                <button
                  data-testid="load-dubbed-stream-btn"
                  onClick={() => {
                    handleAudioTrackSelect(selectedAudio, { loadDubStream: true });
                    setShowAudioSubsModal(false);
                  }}
                  className="px-3 py-1.5 rounded-md bg-[#d93444] hover:bg-[#b92736] text-white font-bold text-[11px] cursor-pointer transition-colors"
                >
                  Search audio version
                </button>
              </div>
              <p className="text-[11px] text-neutral-400">Subtitles appear only when the selected source provides them.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
