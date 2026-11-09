import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Play, 
  Pause,
  Star,
  Layers,
  FastForward,
  Keyboard,
  Check,
  Info,
  Subtitles,
  Volume2,
  Radio,
  Settings,
  Captions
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

interface PlayerTrack {
  index: number;
  label: string;
  language?: string;
  isOriginal?: boolean;
}

interface PlayerQuality {
  index: number;
  height: number;
  label: string;
}

interface PlayerOptions {
  qualities: PlayerQuality[];
  audioTracks: PlayerTrack[];
  subtitleTracks: PlayerTrack[];
  qualityIndex: number;
  audioIndex: number;
  subtitleIndex: number;
  source: 'hls' | 'provider';
}

const EMPTY_PLAYER_OPTIONS: PlayerOptions = {
  qualities: [],
  audioTracks: [],
  subtitleTracks: [],
  qualityIndex: -1,
  audioIndex: -1,
  subtitleIndex: -1,
  source: 'provider'
};

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onNotify
}) => {
  // Default to Nitro - [Multi-Lang] (vidsrc_pm) matching user reference screenshot 5
  const [currentServer, setCurrentServer] = useState<PlayerServer>('vidsrc_pm');
  const [showServerDrawer, setShowServerDrawer] = useState<boolean>(false);
  const [playerOptions, setPlayerOptions] = useState<PlayerOptions>(EMPTY_PLAYER_OPTIONS);
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const [playbackDuration, setPlaybackDuration] = useState<number>(0);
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
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [resolvedSeasons, setResolvedSeasons] = useState<Season[]>([]);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);

  const isExplicitUserActionRef = useRef<boolean>(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Sync initial season/episode and dynamically load available episodes.
  useEffect(() => {
    if (!media) return;
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setPlaybackTime(0);
    setPlaybackDuration(0);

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
        const nextTrackIndex = playerOptions.subtitleIndex < 0
          ? playerOptions.subtitleTracks[0]?.index ?? -1
          : -1;
        handleSubtitleSelect(nextTrackIndex);
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setShowAudioSubsModal((prev) => !prev);
      } else if (e.key === '?') {
        setShowHotkeysModal((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, showHotkeysModal, showTitleInfoModal, showAudioSubsModal, showEpisodeDrawer, playerOptions]);

  // Embedded player reports only tracks and qualities exposed by its active source.
  useEffect(() => {
    const handlePlayerMessage = (ev: MessageEvent) => {
      if (!ev?.data || typeof ev.data !== 'object') return;
      if (ev.source !== iframeRef.current?.contentWindow || ev.origin !== window.location.origin) return;
      if (ev.data.type === 'PLAYER_OPTIONS') {
        const data = ev.data as Partial<PlayerOptions>;
        if (!Array.isArray(data.qualities) || !Array.isArray(data.audioTracks) || !Array.isArray(data.subtitleTracks)) return;
        setPlayerOptions({
          qualities: data.qualities.filter((quality): quality is PlayerQuality =>
            Number.isInteger(quality?.index) && Number.isFinite(quality?.height) && typeof quality?.label === 'string'
          ),
          audioTracks: data.audioTracks.filter((track): track is PlayerTrack =>
            Number.isInteger(track?.index) && typeof track?.label === 'string'
          ),
          subtitleTracks: data.subtitleTracks.filter((track): track is PlayerTrack =>
            Number.isInteger(track?.index) && typeof track?.label === 'string'
          ),
          qualityIndex: Number.isInteger(data.qualityIndex) ? data.qualityIndex! : -1,
          audioIndex: Number.isInteger(data.audioIndex) ? data.audioIndex! : -1,
          subtitleIndex: Number.isInteger(data.subtitleIndex) ? data.subtitleIndex! : -1,
          source: data.source === 'hls' ? 'hls' : 'provider'
        });
      } else if (ev.data.type === 'PLAYER_PLAYBACK_STATE') {
        if (typeof ev.data.paused === 'boolean') {
          setIsPlaying(!ev.data.paused);
        }
        if (typeof ev.data.currentTime === 'number' && Number.isFinite(ev.data.currentTime)) {
          setPlaybackTime(ev.data.currentTime);
        }
        if (typeof ev.data.duration === 'number' && Number.isFinite(ev.data.duration)) {
          setPlaybackDuration(ev.data.duration);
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

  const embedUrl = getEmbedUrl();

  const handleServerChange = (server: PlayerServer) => {
    setCurrentServer(server);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setShowSettingsMenu(false);
    setPlaybackTime(0);
    setPlaybackDuration(0);
    setIsIframeLoading(true);
    setIsPlaying(true);
    setNextEpisodeCountdown(null);

    const label = SERVER_LABELS[server] || server;
    if (onNotify) {
      onNotify({
        title: `Switched to Server: ${label}`,
        description: 'Trying the selected playback source.',
        type: 'success'
      });
    }
  };

  const handleQualityChange = (index: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_QUALITY', index }, '*');
    setShowSettingsMenu(false);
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
    setShowSettingsMenu(false);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SPEED', speed }, '*');
    onNotify?.({
      title: `Playback Speed: ${speed}x`,
      description: speed === 1 ? 'Standard speed' : `Playing at ${speed}x rate`,
      type: 'info'
    });
  };

  const handleAudioTrackSelect = (index: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_TRACK', index }, '*');
  };

  const handleSubtitleSelect = (index: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SUBTITLE_TRACK', index }, '*');
  };

  const handleSeekTo = (time: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'SEEK_TO', time }, '*');
  };

  const formatPlaybackTime = (time: number) => {
    const totalSeconds = Math.max(0, Math.floor(time));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${minutes}:${String(seconds).padStart(2, '0')}`;
  };

  const activeAudio = playerOptions.audioTracks.find((track) => track.index === playerOptions.audioIndex)
    || playerOptions.audioTracks.find((track) => track.isOriginal);
  const activeSubtitle = playerOptions.subtitleTracks.find((track) => track.index === playerOptions.subtitleIndex);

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
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setPlaybackTime(0);
    setPlaybackDuration(0);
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
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setPlaybackTime(0);
    setPlaybackDuration(0);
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
      {/* Player header */}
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
            title="Audio tracks"
            aria-label="Audio"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#e5e5e5]" />
            <span>Audio</span>
            <span data-testid="audio-subs-status" className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded-[2px] bg-black/60 whitespace-nowrap">
              {activeAudio?.label ?? 'Source default'}
            </span>
          </button>

          <button
            onClick={() => setShowAudioSubsModal(true)}
            data-testid="captions-button"
            className="px-2.5 py-1 rounded-[4px] border text-[11px] sm:text-xs font-medium flex items-center gap-1.5 bg-[#181818] hover:bg-[#2a2a2a] border-white/15 text-[#e5e5e5] cursor-pointer shrink-0"
            aria-label="Captions"
          >
            <Captions className="w-3.5 h-3.5" />
            <span>Captions</span>
            <span data-testid="captions-status" className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded-[2px] bg-black/60 whitespace-nowrap">
              {activeSubtitle?.label ?? 'Off'}
            </span>
          </button>

          <div className="relative shrink-0">
            <button
              onClick={() => setShowSettingsMenu((open) => !open)}
              data-testid="player-settings-button"
              className="p-2 rounded-[4px] bg-[#181818] hover:bg-[#2a2a2a] border border-white/15 text-[#e5e5e5] cursor-pointer"
              aria-label="Player settings"
              aria-expanded={showSettingsMenu}
            >
              <Settings className="w-4 h-4" />
            </button>
            {showSettingsMenu && (
              <div
                data-testid="player-settings-menu"
                className="fixed right-4 top-[72px] w-56 max-h-[70vh] overflow-y-auto bg-[#181818] border border-white/15 rounded-md shadow-2xl p-2 z-50 text-xs"
              >
                <p className="px-2 py-1 text-[10px] uppercase font-bold tracking-wider text-neutral-500">Quality</p>
                {playerOptions.qualities.length > 0 ? playerOptions.qualities.map((quality) => (
                  <button
                    key={quality.index}
                    onClick={() => handleQualityChange(quality.index)}
                    data-testid={`quality-option-${quality.label}`}
                    className="w-full text-left px-2 py-2 hover:bg-white/10 rounded flex items-center justify-between text-neutral-200 cursor-pointer"
                  >
                    <span>{quality.label}</span>
                    {playerOptions.qualityIndex === quality.index && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                )) : (
                  <p data-testid="quality-unavailable" className="px-2 py-2 text-neutral-500">Not available from this source</p>
                )}
                <p className="px-2 py-1 mt-2 border-t border-white/10 text-[10px] uppercase font-bold tracking-wider text-neutral-500">Playback speed</p>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                  <button
                    key={speed}
                    onClick={() => handleSpeedSelect(speed)}
                    data-testid={`speed-option-${speed}x`}
                    className="w-full text-left px-2 py-2 hover:bg-white/10 rounded flex items-center justify-between text-neutral-200 cursor-pointer"
                  >
                    <span>{speed}x</span>
                    {playbackSpeed === speed && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                ))}
                <button
                  onClick={handleAudioBoostCycle}
                  className="w-full text-left px-2 py-2 mt-2 border-t border-white/10 hover:bg-white/10 rounded text-neutral-200 cursor-pointer"
                >
                  Audio boost · {audioBoost.toFixed(1)}x
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col">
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
                if (playbackSpeed !== 1) {
                  iframeRef.current?.contentWindow?.postMessage({ type: 'SET_SPEED', speed: playbackSpeed }, '*');
                }
                if (audioBoost > 1.0) {
                  iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_BOOST', boost: audioBoost }, '*');
                }
              }}
            />

          </div>

          <div className="mt-2 flex flex-wrap items-center gap-3 px-2 text-xs text-neutral-300">
            <button
              onClick={() => handleSeekRelative(-10)}
              data-testid="player-rewind-10-button"
              aria-label="Rewind 10 seconds"
              className="hover:text-white cursor-pointer"
            >
              -10s
            </button>
            <button
              onClick={handleTogglePlayPause}
              data-testid="player-play-pause-button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="text-white hover:text-[#E50914] cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            </button>
            <button
              onClick={() => handleSeekRelative(10)}
              data-testid="player-forward-10-button"
              aria-label="Forward 10 seconds"
              className="hover:text-white cursor-pointer"
            >
              +10s
            </button>
            <input
              type="range"
              min={0}
              max={playbackDuration || 0}
              step="1"
              value={Math.min(playbackTime, playbackDuration || 0)}
              onChange={(event) => handleSeekTo(Number(event.target.value))}
              aria-label="Playback position"
              data-testid="player-seekbar"
              disabled={!playbackDuration}
              className="flex-1 accent-[#E50914] disabled:opacity-40"
            />
            <span data-testid="playback-time" className="tabular-nums whitespace-nowrap">
              {formatPlaybackTime(playbackTime)} / {formatPlaybackTime(playbackDuration)}
            </span>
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
                        setPlayerOptions(EMPTY_PLAYER_OPTIONS);
                        setPlaybackTime(0);
                        setPlaybackDuration(0);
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
                  Audio: <span className="text-neutral-200 font-semibold">{activeAudio?.label ?? 'Source default'}</span> · Captions:{' '}
                  <span className="text-white font-semibold">{activeSubtitle?.label ?? 'Off'}</span>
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
                {playerOptions.audioTracks.length > 0 ? playerOptions.audioTracks.map((track) => (
                  <button
                    key={track.index}
                    data-testid={`audio-option-${track.index}`}
                    onClick={() => handleAudioTrackSelect(track.index)}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                      playerOptions.audioIndex === track.index
                        ? 'bg-[#E50914]/20 border border-[#E50914] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{track.label}{track.isOriginal ? ' · Original' : ''}</span>
                    {playerOptions.audioIndex === track.index && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                )) : (
                  <p data-testid="audio-unavailable" className="px-2.5 py-2 text-neutral-500">
                    No alternate audio tracks are reported by this source.
                  </p>
                )}
              </div>

              {/* Subtitles */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-1.5 flex items-center gap-1.5">
                  <Subtitles className="w-3.5 h-3.5 text-[#E50914]" />
                  Subtitles / CC
                </p>
                <button
                  data-testid="subtitle-option-off"
                  onClick={() => handleSubtitleSelect(-1)}
                  className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                    playerOptions.subtitleIndex < 0
                      ? 'bg-[#E50914]/20 border border-[#E50914] text-white font-bold'
                      : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                  }`}
                >
                  <span>Off</span>
                  {playerOptions.subtitleIndex < 0 && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                </button>
                {playerOptions.subtitleTracks.length === 0 && (
                  <p data-testid="captions-unavailable" className="px-2.5 py-2 text-neutral-500">
                    No caption tracks are reported by this source.
                  </p>
                )}
                {playerOptions.subtitleTracks.map((sub) => (
                  <button
                    key={sub.index}
                    data-testid={`subtitle-option-${sub.index}`}
                    onClick={() => handleSubtitleSelect(sub.index)}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                      playerOptions.subtitleIndex === sub.index
                        ? 'bg-[#E50914]/20 border border-[#E50914] text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{sub.label}</span>
                    {playerOptions.subtitleIndex === sub.index && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-neutral-500">
              Track choices come from the selected playback source.
            </p>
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
              <span>Playback options</span>
              <span>{STREAMING_SERVERS.length} sources listed</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
