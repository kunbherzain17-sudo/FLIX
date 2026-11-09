import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Maximize, 
  Minimize, 
  ExternalLink, 
  Play, 
  Pause,
  RotateCcw,
  RotateCw,
  Star,
  Layers,
  FastForward,
  Keyboard,
  Gauge,
  Check,
  Info,
  Subtitles,
  Volume2,
  ShieldCheck,
  Radio,
  Settings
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
  | 'nitro'
  | 'mahalala'
  | 'multibill'
  | 'awsply'
  | 'castvid'
  | 'stremfx'
  | 'purewave'
  | 'citadel'
  | 'vixo'
  | 'prvibd'
  | 'ophm'
  | 'vidstpm'
  | 'shownitro'
  | 'vidhindi'
  | 'videmd'
  | 'videmt'
  | 'vidfk'
  | 'vidmv'
  | 'vidpro'
  | 'vidbo'
  | 'vidsrc_pm'
  | 'vidsrc_xyz'
  | 'vidsrc_cc'
  | 'multiembed'
  | 'autoembed';

export interface ServerOption {
  id: PlayerServer;
  name: string;
  status: string;
  isMultiLang?: boolean;
  hasSettings?: boolean;
}

export const STREAMING_SERVERS: ServerOption[] = [
  { id: 'nitro', name: 'Nitro - [Multi-Lang]', status: 'Ready', isMultiLang: true },
  { id: 'mahalala', name: 'Mahalala - [Multi-Lang]', status: 'Ready', isMultiLang: true },
  { id: 'multibill', name: 'Multi-bill-[Multi-Lang]', status: 'Ready', isMultiLang: true },
  { id: 'awsply', name: 'AwsPly-[Multi-Lang]', status: 'Ready', isMultiLang: true },
  { id: 'castvid', name: 'CastVid', status: 'Ready' },
  { id: 'stremfx', name: 'StremFx', status: 'Ready' },
  { id: 'purewave', name: 'PureWave', status: 'Ready' },
  { id: 'citadel', name: 'Citadel', status: 'Ready' },
  { id: 'vixo', name: 'Vixo', status: 'Ready' },
  { id: 'prvibd', name: 'Prvibd', status: 'Ready' },
  { id: 'ophm', name: 'Ophm', status: 'Ready' },
  { id: 'vidstpm', name: 'VidStpM', status: 'Ready' },
  { id: 'shownitro', name: 'ShowNitro', status: 'Add Febbox cookie', hasSettings: true },
  { id: 'vidhindi', name: 'VidHindi', status: 'Ready', isMultiLang: true },
  { id: 'videmd', name: 'VidEmd', status: 'Ready' },
  { id: 'videmt', name: 'VidEmt', status: 'Ready' },
  { id: 'vidfk', name: 'VidFk', status: 'Ready' },
  { id: 'vidmv', name: 'VidMv', status: 'Ready' },
  { id: 'vidpro', name: 'VidPro', status: 'Ready' },
  { id: 'vidbo', name: 'VidBo', status: 'Ready' }
];

export const SERVER_LABELS: Record<PlayerServer, string> = {
  nitro: 'Nitro',
  mahalala: 'Mahalala',
  multibill: 'Multi-bill',
  awsply: 'AwsPly',
  castvid: 'CastVid',
  stremfx: 'StremFx',
  purewave: 'PureWave',
  citadel: 'Citadel',
  vixo: 'Vixo',
  prvibd: 'Prvibd',
  ophm: 'Ophm',
  vidstpm: 'VidStpM',
  shownitro: 'ShowNitro',
  vidhindi: 'VidHindi',
  videmd: 'VidEmd',
  videmt: 'VidEmt',
  vidfk: 'VidFk',
  vidmv: 'VidMv',
  vidpro: 'VidPro',
  vidbo: 'VidBo',
  vidsrc_pm: 'Nitro',
  vidsrc_xyz: 'VidSrc v2',
  vidsrc_cc: 'VidSrc v2',
  multiembed: 'MultiEmbed',
  autoembed: 'AutoEmbed'
};

export type QualityMode = 'auto-1080' | '1080' | '720' | 'smooth';

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onNotify
}) => {
  // Default to Nitro - [Multi-Lang] (vidsrc_pm) matching user reference screenshot 5
  const [currentServer, setCurrentServer] = useState<PlayerServer>('vidsrc_pm');
  const [showServerDrawer, setShowServerDrawer] = useState<boolean>(false);
  const [qualityMode, setQualityMode] = useState<QualityMode>('1080');
  const [audioBoost, setAudioBoost] = useState<number>(1.0);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isIframeLoading, setIsIframeLoading] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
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
      const targetSeasonNum = media.initialSeason || media.seasons[0].season_number;
      const targetSeason =
        media.seasons.find((s) => s.season_number === targetSeasonNum) || media.seasons[0];
      setSelectedSeason(targetSeason.season_number);
      if (media.initialEpisode) {
        setSelectedEpisode(media.initialEpisode);
      } else if (targetSeason.episodes.length > 0) {
        setSelectedEpisode(targetSeason.episodes[0].episode_number);
      }
    } else {
      setResolvedSeasons([]);
      setSelectedSeason(media.initialSeason || 1);
      setSelectedEpisode(media.initialEpisode || 1);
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
      setIsPlaying(true);
      setNextEpisodeCountdown(null);

      return () => {
        cancelled = true;
      };
    }

    setIsIframeLoading(true);
    setIsPlaying(true);
    setNextEpisodeCountdown(null);
  }, [media]);

  // ZERO-AD POPUP & CLICK INTERCEPTOR:
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function(url?: string | URL, target?: string, features?: string) {
      if (isExplicitUserActionRef.current) {
        isExplicitUserActionRef.current = false;
        return originalOpen.call(window, url, target, features);
      }
      console.info('[FLIX ZERO-AD SHIELD] Blocked background pop-up request:', url);
      return null;
    };

    const handleGlobalClick = (e: MouseEvent) => {
      let target = e.target as HTMLElement | null;
      while (target && target !== document.body) {
        if (target.tagName === 'A') {
          const anchor = target as HTMLAnchorElement;
          const href = anchor.href || '';
          if (anchor.target === '_blank' && !href.startsWith('https://www.youtube') && !href.startsWith('mailto:')) {
            if (/ads|traffic|popunder|onclick|track|doubleclick|betting|casino/i.test(href)) {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              console.warn('[FLIX ZERO-AD SHIELD] Intercepted ad redirect in modal:', href);
              return;
            }
          }
        }
        target = target.parentElement;
      }
    };
    window.addEventListener('click', handleGlobalClick, true);

    return () => {
      window.open = originalOpen;
      window.removeEventListener('click', handleGlobalClick, true);
    };
  }, []);

  const handleTogglePlayPause = () => {
    setIsPlaying((prev) => !prev);
    iframeRef.current?.contentWindow?.postMessage({ type: 'TOGGLE_PLAY' }, '*');
  };

  const handleSeekRelative = (deltaSeconds: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'SEEK_RELATIVE', delta: deltaSeconds }, '*');
  };

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        if (showHotkeysModal) {
          setShowHotkeysModal(false);
        } else if (showServerDrawer) {
          setShowServerDrawer(false);
        } else if (showTitleInfoModal) {
          setShowTitleInfoModal(false);
        } else if (showAudioSubsModal) {
          setShowAudioSubsModal(false);
        } else if (showEpisodeDrawer) {
          setShowEpisodeDrawer(false);
        } else {
          onClose();
        }
      } else if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleTogglePlayPause();
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        handleSeekRelative(-10);
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleSeekRelative(10);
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

  // Listen for Audio/Subtitles & Playback State changes initiated inside the embedded player's native controls
  useEffect(() => {
    const handlePlayerMessage = (ev: MessageEvent) => {
      if (!ev?.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'PLAYER_AUDIO_SUBS_CHANGED') {
        if (ev.data.audio) setSelectedAudio(String(ev.data.audio));
        if (ev.data.subtitles) setSelectedSubtitles(String(ev.data.subtitles));
      } else if (ev.data.type === 'PLAYER_PLAYBACK_STATE') {
        if (typeof ev.data.paused === 'boolean') {
          setIsPlaying(!ev.data.paused);
        }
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

  const getEmbedUrl = (): string => {
    const params = new URLSearchParams({
      type: isMovie ? 'movie' : 'tv',
      imdbId: hasRealImdbId ? String(media.imdbId) : '',
      tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
      season: String(selectedSeason),
      episode: String(selectedEpisode),
      title: media.title,
      category: media.category || '',
      server: currentServer,
      backdrop: media.backdrop_path || media.poster_path || ''
    });
    return `/api/embed?${params.toString()}`;
  };

  const getExternalStreamUrl = (): string => {
    return getEmbedUrl();
  };

  const embedUrl = getEmbedUrl();

  const handleServerChange = (server: PlayerServer) => {
    setCurrentServer(server);
    setIsIframeLoading(true);
    setIsPlaying(true);
    setNextEpisodeCountdown(null);

    const label = SERVER_LABELS[server] || server;
    if (onNotify) {
      onNotify({
        title: `Switched to Server: ${label}`,
        description: 'Loading 1080p Ultra HD stream with Zero Ads.',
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
      className="fixed inset-0 z-50 bg-[#141414] flex flex-col overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      {/* Clean Netflix Top Cinema Header */}
      <div className="sticky top-0 z-40 bg-[#141414]/95 backdrop-blur-md border-b border-white/10 px-3 sm:px-6 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4">
        {/* Left: Back/Close button and Title */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            onClick={onClose}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#2a2a2a] hover:bg-[#3a3a3a] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="Close player"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <div className="min-w-0 flex-1 flex flex-wrap sm:flex-nowrap items-baseline gap-2">
            <span className="flix-wordmark text-lg sm:text-xl shrink-0">FLIX</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-1.5 py-0.5 rounded-[3px] bg-[#E50914] text-white text-[9px] font-black tracking-wider shadow-sm">
                1080p ULTRA HD
              </span>
              <span className="px-1.5 py-0.5 rounded-[3px] bg-[#46d369]/15 border border-[#46d369]/40 text-[#46d369] text-[9px] font-bold tracking-wider flex items-center gap-0.5">
                <ShieldCheck className="w-3 h-3 text-[#46d369]" />
                ZERO ADS
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              {media.title}
              {!isMovie && (
                <span className="text-xs font-normal text-[#b3b3b3] ml-2">
                  S{selectedSeason}:E{selectedEpisode} {activeEpisodeData ? `· ${activeEpisodeData.title}` : ''}
                </span>
              )}
            </h2>
          </div>
        </div>

        {/* Right: Clean Pill Actions */}
        <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-start sm:justify-end overflow-x-auto no-scrollbar">
          {/* -10s Rewind Button */}
          <button
            onClick={() => handleSeekRelative(-10)}
            data-testid="player-rewind-10-button"
            className="px-2.5 py-1 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] hover:text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Rewind 10 seconds (Left Arrow / J)"
            aria-label="Rewind 10 seconds"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#E50914]" />
            <span>-10s</span>
          </button>

          {/* Play / Pause Button */}
          <button
            onClick={handleTogglePlayPause}
            data-testid="player-play-pause-button"
            className="px-2.5 py-1 rounded-[4px] bg-[#E50914] hover:bg-[#b92736] border border-[#E50914] text-white text-[11px] sm:text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={isPlaying ? 'Pause (Space / K)' : 'Play (Space / K)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          {/* +10s Forward Button */}
          <button
            onClick={() => handleSeekRelative(10)}
            data-testid="player-forward-10-button"
            className="px-2.5 py-1 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] hover:text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Forward 10 seconds (Right Arrow / L)"
            aria-label="Forward 10 seconds"
          >
            <RotateCw className="w-3.5 h-3.5 text-[#E50914]" />
            <span>+10s</span>
          </button>

          <button
            onClick={handleAudioBoostCycle}
            className={`px-2.5 py-1 rounded-[4px] border text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              audioBoost >= 3
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : audioBoost >= 2
                ? 'bg-[#2a2a2a] border-white/30 text-white'
                : 'bg-[#181818] border-white/15 text-[#e5e5e5] hover:bg-[#2a2a2a]'
            }`}
            title={`Audio boost ${audioBoost.toFixed(1)}x`}
            aria-label={`Audio boost ${audioBoost.toFixed(1)}x`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{audioBoost.toFixed(1)}x</span>
          </button>

          {/* Playback Speed Selector */}
          <div className="relative shrink-0">
            <button
              onClick={() => setShowSpeedMenu(!showSpeedMenu)}
              data-testid="playback-speed-button"
              className="px-2.5 py-1 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] text-[11px] sm:text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="Playback Speed"
            >
              <Gauge className="w-3.5 h-3.5 text-[#b3b3b3]" />
              <span>{playbackSpeed}x</span>
            </button>

            {showSpeedMenu && (
              <div 
                data-testid="speed-dropdown-menu"
                className="fixed sm:absolute left-4 sm:left-auto sm:right-0 mt-2 w-36 bg-[#181818] border border-white/15 rounded-[4px] shadow-2xl py-1.5 z-50 text-xs animate-fade-in"
              >
                <div className="px-3 py-1 text-[10px] uppercase font-bold text-[#808080] border-b border-white/10">
                  Playback Speed
                </div>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => handleSpeedSelect(spd)}
                    data-testid={`speed-option-${spd}x`}
                    className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center justify-between text-[#e5e5e5] cursor-pointer"
                  >
                    <span>{spd}x {spd === 1 ? '(Normal)' : ''}</span>
                    {playbackSpeed === spd && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Server Drawer Toggle Button */}
          <button
            onClick={() => setShowServerDrawer(true)}
            data-testid="player-server-drawer-btn"
            className="px-2.5 py-1 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-[#F5C518]/50 hover:border-[#F5C518] text-white text-[11px] sm:text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title="Switch Streaming Server (20 Online)"
            aria-label="Switch Streaming Server"
          >
            <Radio className="w-3.5 h-3.5 text-[#F5C518]" />
            <span className="hidden sm:inline text-neutral-400 font-normal">Server:</span>
            <span className="text-[#F5C518] font-bold">{SERVER_LABELS[currentServer] || currentServer}</span>
          </button>

          {/* Episode Drawer toggle for TV series */}
          {!isMovie && (
            <button
              onClick={() => setShowEpisodeDrawer(!showEpisodeDrawer)}
              className={`px-2.5 py-1 rounded-[4px] border text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                showEpisodeDrawer 
                  ? 'bg-[#2a2a2a] border-white/40 text-white' 
                  : 'bg-[#181818] border-white/15 text-[#e5e5e5] hover:text-white hover:bg-[#2a2a2a]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#E50914]" />
              <span className="hidden sm:inline">Episodes</span>
            </button>
          )}

          {/* Audio & Subtitles selector */}
          <button
            onClick={() => setShowAudioSubsModal(!showAudioSubsModal)}
            data-testid="audio-subs-button"
            className={`px-2.5 py-1 rounded-[4px] border text-[11px] sm:text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
              showAudioSubsModal
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : 'bg-[#181818] hover:bg-[#2a2a2a] border-white/15 text-[#e5e5e5]'
            }`}
            title="Audio & Subtitles (A)"
            aria-label="Audio & Subtitles"
          >
            <Subtitles className="w-3.5 h-3.5 text-[#e5e5e5]" />
            <span className="hidden sm:inline">Audio & Subs</span>
            <span data-testid="audio-subs-status" className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded-[2px] bg-black/60 whitespace-nowrap">
              {selectedAudio.split(' ')[0]} · {selectedSubtitles === 'Off' ? 'Off' : selectedSubtitles.split(' ')[0]}
            </span>
          </button>

          {/* Title information */}
          <button
            onClick={() => setShowTitleInfoModal(!showTitleInfoModal)}
            className={`p-1.5 sm:px-2.5 sm:py-1 rounded-[4px] border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
              showTitleInfoModal
                ? 'bg-[#2a2a2a] border-white/40 text-white'
                : 'bg-[#181818] hover:bg-[#2a2a2a] border-white/15 text-[#e5e5e5]'
            }`}
            title="Title information (D)"
            aria-label="Title information"
          >
            <Info className="w-3.5 h-3.5 text-[#e5e5e5]" />
            <span className="hidden sm:inline">Title info</span>
          </button>

          {/* Hotkeys helper */}
          <button
            onClick={() => setShowHotkeysModal(true)}
            className="p-1.5 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] hover:text-white transition-colors cursor-pointer shrink-0"
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          {/* Open Direct Window */}
          <button
            onClick={openDirectStream}
            className="p-1.5 sm:px-2.5 sm:py-1 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title="Open in Full Browser Window"
            aria-label="Open in Full Browser Window"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Open externally</span>
          </button>

          {/* Theater Mode Toggle */}
          <button
            onClick={() => setIsTheaterMode(!isTheaterMode)}
            className="hidden md:flex p-1.5 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] hover:text-white transition-colors cursor-pointer shrink-0"
            title={isTheaterMode ? 'Exit Theater Mode' : 'Theater Mode'}
            aria-label="Theater Mode"
          >
            {isTheaterMode ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col">
        {/* Compact Single-Line Server & Quality Bar */}
        <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-1">
            {/* Quick Server Switcher Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              {[
                { id: 'vidsrc_pm' as PlayerServer, label: 'VidSrc', isPressed: currentServer === 'vidsrc_pm' || currentServer === 'nitro' },
                { id: 'vidsrc_xyz' as PlayerServer, label: 'VidSrc v2', isPressed: currentServer === 'vidsrc_xyz' },
                { id: 'multiembed' as PlayerServer, label: 'MultiEmbed', isPressed: currentServer === 'multiembed' },
                { id: 'autoembed' as PlayerServer, label: 'AutoEmbed', isPressed: currentServer === 'autoembed' },
                { id: 'vidhindi' as PlayerServer, label: 'VidHindi', isPressed: currentServer === 'vidhindi' },
                { id: 'mahalala' as PlayerServer, label: 'Mahalala', isPressed: currentServer === 'mahalala' },
              ].map((srv) => (
                <button
                  key={srv.id}
                  onClick={() => handleServerChange(srv.id)}
                  aria-pressed={srv.isPressed ? 'true' : 'false'}
                  className={`px-3 py-1 rounded-full text-[11px] sm:text-xs transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    srv.isPressed
                      ? 'bg-[#E50914] text-white font-extrabold shadow-sm'
                      : 'bg-[#262626] text-[#e5e5e5] hover:text-white hover:bg-[#333333] font-medium'
                  }`}
                >
                  <span>{srv.label}</span>
                </button>
              ))}

              <button
                onClick={() => setShowServerDrawer(true)}
                data-testid="player-open-all-servers"
                className="px-3 py-1 rounded-full text-[11px] sm:text-xs font-bold bg-[#1a1a1a] hover:bg-[#262626] text-[#F5C518] border border-[#F5C518]/50 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 shadow-sm transition-all"
              >
                <span>All 20 Servers...</span>
              </button>
            </div>

            {/* Quality Selector */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[#b3b3b3] text-[11px] font-semibold hidden sm:inline">
                Quality:
              </span>

              <div className="flex items-center gap-1 bg-[#181818] border border-white/10 rounded-full p-0.5">
                <button
                  onClick={() => handleQualityChange('auto-1080')}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'auto-1080'
                      ? 'bg-[#E50914] text-white'
                      : 'text-[#b3b3b3] hover:text-white'
                  }`}
                  title="Use the player's automatic quality setting"
                >
                  Auto
                </button>
                <button
                  onClick={() => handleQualityChange('1080')}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === '1080'
                      ? 'bg-[#E50914] text-white'
                      : 'text-[#b3b3b3] hover:text-white'
                  }`}
                  title="Use the player's fixed quality setting"
                >
                  Fixed
                </button>
                <button
                  onClick={() => handleQualityChange('smooth')}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'smooth'
                      ? 'bg-[#E50914] text-white'
                      : 'text-[#b3b3b3] hover:text-white'
                  }`}
                  title="Request the player's lower-data setting"
                >
                  Data saver
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Video Player Display */}
        <div 
          ref={playerContainerRef}
          className={`w-full transition-all duration-300 ${
            isTheaterMode 
              ? 'max-w-full px-0' 
              : 'max-w-6xl mx-auto px-2 sm:px-6 py-2'
          }`}
        >
          <div className="relative aspect-video w-full bg-black rounded-[4px] overflow-hidden shadow-[0_14px_44px_rgba(0,0,0,0.95)] border border-white/10">
            {/* Loading Indicator */}
            {isIframeLoading && (
              <div className="absolute inset-0 z-10 bg-black flex flex-col items-center justify-center gap-3">
                <div className="w-11 h-11 border-4 border-[#E50914] border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold text-[#e5e5e5]">
                  Loading {media.title}...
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
                    className="px-4 py-2 bg-[#E50914] hover:bg-[#b92736] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-lg cursor-pointer"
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
                if (audioBoost > 1.0) {
                  iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_BOOST', boost: audioBoost }, '*');
                }
                iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_TRACK', track: selectedAudio, silent: true }, '*');
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_SUBTITLES', subtitles: selectedSubtitles, silent: true },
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
                <FastForward className="w-3.5 h-3.5 text-[#E50914]" />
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
                      className="bg-neutral-900 border border-neutral-700 text-white text-xs rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#E50914] cursor-pointer"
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
                          ? 'bg-neutral-800/90 border-[#E50914] shadow-md ring-1 ring-[#E50914]/50'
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
                            isCurrent ? 'bg-[#E50914] text-white' : 'bg-black/75 border border-white/70 text-white'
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
                          <p className={`text-xs sm:text-sm font-bold truncate ${isCurrent ? 'text-[#E50914]' : 'text-white'}`}>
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
                <Keyboard className="w-4 h-4 text-[#E50914]" />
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
                <span>Play / Pause</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">Space / K</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Rewind 10s / Forward 10s</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">← / → or J / L</kbd>
              </div>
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
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">1 - 4</kbd>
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
                <Info className="w-4 h-4 text-[#E50914]" />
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
                  <Subtitles className="w-4 h-4 text-[#E50914]" />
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
                        ? 'bg-[#E50914]/20 border border-[#E50914] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{track}</span>
                    {selectedAudio === track && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                ))}
              </div>

              {/* Subtitles */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-1.5 flex items-center gap-1.5">
                  <Subtitles className="w-3.5 h-3.5 text-[#E50914]" />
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
                        ? 'bg-[#E50914]/20 border border-[#E50914] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{sub}</span>
                    {selectedSubtitles === sub && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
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
                  className="px-3 py-1.5 rounded-md bg-[#E50914] hover:bg-[#b92736] text-white font-bold text-[11px] cursor-pointer transition-colors"
                >
                  Search audio version
                </button>
              </div>
              <p className="text-[11px] text-neutral-400">Subtitles appear only when the selected source provides them.</p>
            </div>
          </div>
        </div>
      )}

      {/* 1:1 Server Drawer matching web.nxsha.app Screenshots 5, 6, 7 */}
      {showServerDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="server-drawer-title"
          className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowServerDrawer(false)}
        >
          <div
            className="w-full max-w-sm sm:max-w-md h-full bg-[#0d0d0d] border-l border-neutral-800 flex flex-col shadow-2xl overflow-hidden text-white animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-neutral-800 bg-[#121212]">
              <h3 id="server-drawer-title" className="text-xl font-black text-white tracking-wide">
                Server
              </h3>
              <button
                onClick={() => setShowServerDrawer(false)}
                className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close server drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Server Items List matching Screenshots 5, 6, 7 */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
              {STREAMING_SERVERS.map((server) => {
                const isSelected = currentServer === server.id || (server.id === 'nitro' && currentServer === 'vidsrc_pm');
                return (
                  <button
                    key={server.id}
                    data-testid={`server-card-${server.id}`}
                    onClick={() => {
                      handleServerChange(server.id);
                      setShowServerDrawer(false);
                    }}
                    className={`w-full rounded-2xl p-4 flex items-center justify-between text-left transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'bg-[#F5C518] text-black shadow-lg font-bold'
                        : 'bg-[#141414] hover:bg-[#1f1f1f] border border-neutral-800/80 text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Radio Circle */}
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-black text-[#F5C518]'
                            : 'border-2 border-neutral-500'
                        }`}
                      >
                        {isSelected && <Check className="w-4 h-4 stroke-[3]" />}
                      </div>

                      <div className="min-w-0">
                        <p className={`text-sm sm:text-base font-bold truncate leading-snug ${isSelected ? 'text-black font-extrabold' : 'text-white'}`}>
                          {server.name}
                        </p>
                        <p className={`text-xs mt-0.5 ${isSelected ? 'text-neutral-800 font-semibold' : 'text-neutral-400'}`}>
                          {server.status}
                        </p>
                      </div>
                    </div>

                    {server.hasSettings && (
                      <div
                        className={`p-2 rounded-xl border shrink-0 ${
                          isSelected
                            ? 'bg-black/10 border-black/20 text-black'
                            : 'bg-neutral-900 border-neutral-800 text-neutral-400'
                        }`}
                        title="Server Settings"
                      >
                        <Settings className="w-4 h-4" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer info strip */}
            <div className="p-4 border-t border-neutral-800 bg-[#121212] text-xs text-neutral-400 flex items-center justify-between">
              <span>20 Streaming Servers Online</span>
              <span className="text-[#F5C518] font-bold">1080p Ultra HD</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
