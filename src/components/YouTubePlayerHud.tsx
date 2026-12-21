import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Captions,
  Settings,
  Maximize2,
  Minimize2,
  RectangleHorizontal,
  ChevronRight,
  ChevronLeft,
  Check,
  Lock,
  Languages,
  SlidersHorizontal,
  Gauge,
  Radio,
  Sparkles,
  FastForward,
  RefreshCw,
  Search,
  PictureInPicture2,
  Loader2,
  Upload,
  LockOpen
} from 'lucide-react';
import { ShareUnlockState } from '../utils/growthAndMonetization';
import { QualitySourceMap } from '../utils/vidqueenEngine';
import { formatSubtitleOffsetLabel } from '../utils/subtitleLoader';
import { SubtitleBgStyle, SubtitleFontSize } from '../utils/playbackPreferences';

export interface HudQualityOption {
  index: number;
  height: number;
  label: string;
  badge: string;
}

export interface HudTrackOption {
  index: number;
  label: string;
  language?: string;
  isOriginal?: boolean;
}

export interface HudDubOption {
  id: string;
  lang: string;
  languageName: string;
  nativeName?: string;
  label: string;
  sourceType: 'hls-audio' | 'provider-stream' | 'hls-dub' | 'mp4-dub';
  streamUrl?: string;
  audioTrackIndex?: number;
  mirrorIndex?: number;
  isOriginal?: boolean;
  provider?: string;
}

export interface HudServerOption {
  id: string;
  name: string;
  status: string;
  badge?: string;
}

type SettingsPanelView = 'root' | 'audio' | 'boost' | 'captions' | 'quality' | 'speed' | 'server';

interface YouTubePlayerHudProps {
  title: string;
  episodeSubtitle?: string;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  playbackTime: number;
  playbackDuration: number;
  bufferedFraction?: number;
  playbackSpeed: number;
  audioBoost: number;
  isTheaterMode: boolean;
  isFullscreen: boolean;
  playerAmbientGlow: boolean;
  isLiveMedia: boolean;
  isOfflineMedia: boolean;
  isStreamLoading?: boolean;
  hasNextEpisode: boolean;
  showSettingsMenu: boolean;
  onSetShowSettingsMenu: (open: boolean | ((prev: boolean) => boolean)) => void;
  audioStatusLabel: string;
  activeSubtitleLabel: string;
  activeSubtitleIndex: number;
  subtitleTracks: HudTrackOption[];
  allDubOptions: HudDubOption[];
  activeDubId: string | null;
  qualities: HudQualityOption[];
  decodedResolution: { width: number; height: number; label: string } | null;
  selectedQualityHeight: number | null;
  qualityButtonLabel: string;
  shareUnlockState: ShareUnlockState;
  resolvedQualitySources: QualitySourceMap | null;
  streamLinksCount: number;
  activeStreamIndex: number;
  mirrorLabels?: ReadonlyArray<string | null>;
  currentServer: string;
  activeServerLabel: string;
  autoServerSwitch: boolean;
  quickServers: HudServerOption[];
  formatTime: (sec: number) => string;
  onTogglePlayPause: () => void;
  onSeekRelative: (delta: number) => void;
  onSeekTo: (time: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (nextVol: number) => void;
  onSelectBoost: (boost: number) => void;
  onSelectSubtitle: (index: number) => void;
  onSelectDub: (dub: HudDubOption) => void;
  onSelectQuality: (height: number | null) => void;
  onSelectMirror: (index: number) => void;
  onSelectSpeed: (speed: number) => void;
  onSelectServer: (serverId: string) => void;
  onToggleAutoServerSwitch: () => void;
  onToggleTheater: () => void;
  onToggleFullscreen: () => void;
  onTogglePip?: () => void;
  isPipSupported?: boolean;
  isPipActive?: boolean;
  onToggleAmbientGlow: () => void;
  onNextEpisode: () => void;
  onOpenAllAudioSubsModal: () => void;
  onOpenAllServersDrawer: () => void;
  onUploadSubtitleFile?: (file: File) => void;
  subtitleOffsetSec?: number;
  onChangeSubtitleOffset?: (offsetSec: number) => void;
  subtitleFontSize?: SubtitleFontSize;
  onChangeSubtitleFontSize?: (size: SubtitleFontSize) => void;
  subtitleBgStyle?: SubtitleBgStyle;
  onChangeSubtitleBgStyle?: (style: SubtitleBgStyle) => void;
  isControlsLocked?: boolean;
  onToggleControlsLocked?: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const BOOST_OPTIONS = [
  { value: 1.0, label: '1x', note: 'Standard volume' },
  { value: 2.0, label: '2x', note: 'Clear dialogue' },
  { value: 3.0, label: '3x', note: 'Cinema punch' },
  { value: 4.0, label: '4x', note: 'Maximum boost' }
];

export const YouTubePlayerHud: React.FC<YouTubePlayerHudProps> = ({
  title,
  episodeSubtitle,
  isPlaying,
  isMuted,
  volume,
  playbackTime,
  playbackDuration,
  bufferedFraction = 0,
  playbackSpeed,
  audioBoost,
  isTheaterMode,
  isFullscreen,
  playerAmbientGlow,
  isLiveMedia,
  isOfflineMedia,
  isStreamLoading = false,
  hasNextEpisode,
  showSettingsMenu,
  onSetShowSettingsMenu,
  audioStatusLabel,
  activeSubtitleLabel,
  activeSubtitleIndex,
  subtitleTracks,
  allDubOptions,
  activeDubId,
  qualities,
  decodedResolution,
  selectedQualityHeight,
  qualityButtonLabel,
  shareUnlockState,
  resolvedQualitySources,
  streamLinksCount,
  activeStreamIndex,
  mirrorLabels,
  currentServer,
  activeServerLabel,
  autoServerSwitch,
  quickServers,
  formatTime,
  onTogglePlayPause,
  onSeekRelative,
  onSeekTo,
  onToggleMute,
  onVolumeChange,
  onSelectBoost,
  onSelectSubtitle,
  onSelectDub,
  onSelectQuality,
  onSelectMirror,
  onSelectSpeed,
  onSelectServer,
  onToggleAutoServerSwitch,
  onToggleTheater,
  onToggleFullscreen,
  onTogglePip,
  isPipSupported = false,
  isPipActive = false,
  onToggleAmbientGlow,
  onNextEpisode,
  onOpenAllAudioSubsModal,
  onOpenAllServersDrawer,
  onUploadSubtitleFile,
  subtitleOffsetSec = 0,
  onChangeSubtitleOffset,
  subtitleFontSize = 'md',
  onChangeSubtitleFontSize,
  subtitleBgStyle = 'solid',
  onChangeSubtitleBgStyle,
  isControlsLocked = false,
  onToggleControlsLocked
}) => {
  const [settingsPanel, setSettingsPanel] = useState<SettingsPanelView>('root');
  const [dubFilter, setDubFilter] = useState<string>('');
  const [isHudVisible, setIsHudVisible] = useState<boolean>(true);
  const [hoverSeekRatio, setHoverSeekRatio] = useState<number | null>(null);
  const [skipFeedback, setSkipFeedback] = useState<{ side: 'left' | 'right'; seconds: number; key: number } | null>(null);
  const [actionPulse, setActionPulse] = useState<{ kind: 'play' | 'pause'; key: number } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'center' | 'right' } | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');
  const settingsAnchorRef = useRef<HTMLDivElement>(null);

  const triggerActionPulse = useCallback((kind: 'play' | 'pause') => {
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    setActionPulse({ kind, key: Date.now() });
    pulseTimerRef.current = window.setTimeout(() => {
      setActionPulse(null);
    }, 520);
  }, []);

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!isPlaying || showSettingsMenu) {
      setIsHudVisible(true);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setIsHudVisible(false);
    }, 3000);
  }, [isPlaying, showSettingsMenu]);

  const revealHud = useCallback(() => {
    setIsHudVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const hideHudImmediate = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (isPlaying && !showSettingsMenu) {
      setIsHudVisible(false);
    }
  }, [isPlaying, showSettingsMenu]);

  const triggerSkipWithFeedback = useCallback(
    (side: 'left' | 'right') => {
      if (isLiveMedia) return;
      const delta = side === 'left' ? -10 : 10;
      onSeekRelative(delta);
      revealHud();
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
      setSkipFeedback((prev) => ({
        side,
        seconds: prev && prev.side === side ? prev.seconds + 10 : 10,
        key: Date.now()
      }));
      skipTimerRef.current = window.setTimeout(() => {
        setSkipFeedback(null);
      }, 720);
    },
    [isLiveMedia, onSeekRelative, revealHud]
  );

  const handleSurfaceTap = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (showSettingsMenu) {
        onSetShowSettingsMenu(false);
        return;
      }

      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      const side: 'left' | 'center' | 'right' =
        ratio <= 0.35 ? 'left' : ratio >= 0.65 ? 'right' : 'center';
      const now = Date.now();
      const prev = lastTapRef.current;

      if (!isLiveMedia && side !== 'center' && prev && prev.side === side && now - prev.time < 340) {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = { time: now, side };
        triggerSkipWithFeedback(side);
        return;
      }

      if (
        lastPointerTypeRef.current === 'mouse' &&
        side === 'center' &&
        prev &&
        prev.side === 'center' &&
        now - prev.time < 320
      ) {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = null;
        onToggleFullscreen();
        revealHud();
        return;
      }

      lastTapRef.current = { time: now, side };
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }

      // YouTube-like desktop mouse behavior: single click toggles play/pause (delay slightly for double-click)
      if (lastPointerTypeRef.current === 'mouse') {
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          triggerActionPulse(isPlaying ? 'pause' : 'play');
          onTogglePlayPause();
          revealHud();
        }, 210);
        return;
      }

      if (!isHudVisible) {
        revealHud();
        return;
      }

      if (side === 'center' || isLiveMedia) {
        hideHudImmediate();
        return;
      }

      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        hideHudImmediate();
      }, 260);
    },
    [
      showSettingsMenu,
      onSetShowSettingsMenu,
      isLiveMedia,
      isHudVisible,
      isPlaying,
      onTogglePlayPause,
      onToggleFullscreen,
      triggerActionPulse,
      revealHud,
      hideHudImmediate,
      triggerSkipWithFeedback
    ]
  );

  useEffect(() => {
    if (!showSettingsMenu) {
      setSettingsPanel('root');
      setDubFilter('');
    } else {
      setIsHudVisible(true);
    }
    scheduleHide();
  }, [showSettingsMenu, isPlaying, scheduleHide]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!showSettingsMenu) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        settingsAnchorRef.current &&
        !settingsAnchorRef.current.contains(event.target as Node)
      ) {
        onSetShowSettingsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showSettingsMenu, onSetShowSettingsMenu]);

  const has4KAvailable =
    qualities.some((q) => q.height >= 2000) ||
    Boolean(resolvedQualitySources?.['2160']) ||
    Boolean(decodedResolution && (decodedResolution.height >= 2000 || decodedResolution.width >= 3600));
  const has1080Available =
    qualities.some((q) => q.height >= 900 && q.height < 2000) ||
    Boolean(resolvedQualitySources?.['1080']) ||
    Boolean(decodedResolution && (decodedResolution.height >= 900 || decodedResolution.width >= 1800)) ||
    (qualities.length === 0 && !decodedResolution);

  const progressFraction =
    playbackDuration > 0 ? Math.min(1, Math.max(0, playbackTime / playbackDuration)) : 0;
  const hoverSeconds =
    hoverSeekRatio !== null && playbackDuration > 0
      ? Math.round(hoverSeekRatio * playbackDuration)
      : null;

  const filteredDubs = dubFilter.trim()
    ? allDubOptions.filter((d) => {
        const q = dubFilter.trim().toLowerCase();
        return (
          d.languageName.toLowerCase().includes(q) ||
          d.label.toLowerCase().includes(q) ||
          (d.nativeName || '').toLowerCase().includes(q) ||
          d.lang.toLowerCase().includes(q)
        );
      })
    : allDubOptions;

  const shortQualityTag = selectedQualityHeight
    ? selectedQualityHeight >= 2160
      ? '4K'
      : `${selectedQualityHeight}p`
    : decodedResolution?.label || 'HD';

  if (isControlsLocked && onToggleControlsLocked) {
    return (
      <div
        data-testid="yt-player-hud-locked"
        className="absolute inset-0 z-[35] select-none"
        onClick={(e) => {
          e.stopPropagation();
          revealHud();
        }}
      >
        <button
          type="button"
          data-testid="player-unlock-controls-button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleControlsLocked();
            revealHud();
          }}
          aria-label="Unlock player controls"
          className={`absolute left-1/2 bottom-6 -translate-x-1/2 inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/80 hover:bg-white hover:text-[#0b0b0d] px-4 py-2 text-xs font-bold text-white shadow-xl backdrop-blur-md transition-opacity duration-200 cursor-pointer ${
            isHudVisible ? 'opacity-100' : 'opacity-45 hover:opacity-100'
          }`}
        >
          <LockOpen className="w-3.5 h-3.5" />
          <span>Controls locked · Tap to unlock</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="yt-player-hud"
      onMouseMove={revealHud}
      onMouseEnter={revealHud}
      onMouseLeave={() => {
        if (isPlaying && !showSettingsMenu) {
          setIsHudVisible(false);
        }
      }}
      className={`yt-hud-root ${isHudVisible || showSettingsMenu || !isPlaying ? 'is-visible' : ''}`}
    >
      {/* Interactive Surface Hit Area: desktop click plays/pauses, double-click center fullscreen; touch tap toggles HUD; double-tap sides skip ±10s */}
      <button
        type="button"
        data-testid="player-surface-hitarea"
        aria-label={isPlaying ? 'Pause or show controls' : 'Play or show controls'}
        onPointerDown={(e) => {
          lastPointerTypeRef.current = e.pointerType || 'mouse';
        }}
        onClick={handleSurfaceTap}
        className="yt-hud-hitarea"
      />

      {/* Prominent one-tap Unmute pill when browser autoplay muted the stream */}
      {isMuted && isPlaying && !isStreamLoading && (
        <button
          type="button"
          data-testid="hud-unmute-banner"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
            revealHud();
          }}
          aria-label="Tap to unmute audio"
          className="pointer-events-auto absolute top-14 right-4 z-[32] inline-flex items-center gap-2 rounded-full border border-amber-400/45 bg-black/85 hover:bg-amber-400 hover:text-[#0b0b0d] px-3.5 py-2 text-xs font-bold text-white shadow-xl backdrop-blur-md transition-colors cursor-pointer animate-fade-in"
        >
          <VolumeX className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Tap to Unmute</span>
        </button>
      )}

      {/* YouTube-style centered Play/Pause action pulse */}
      {actionPulse && (
        <div
          key={actionPulse.key}
          className="pointer-events-none absolute left-1/2 top-1/2 z-[15] -translate-x-1/2 -translate-y-1/2 grid h-16 w-16 place-items-center rounded-full bg-black/65 text-white shadow-xl animate-ping"
          style={{ animationDuration: '480ms', animationIterationCount: 1 }}
          aria-hidden="true"
        >
          {actionPulse.kind === 'pause' ? (
            <Pause className="w-7 h-7 fill-current" />
          ) : (
            <Play className="w-7 h-7 fill-current ml-0.5" />
          )}
        </div>
      )}

      {/* Loading/Buffering spinner is rendered once by VideoPlayerModal's native-player-loading overlay */}

      {/* Double-tap Seek Visual Ripple Feedback */}
      {skipFeedback && (
        <div
          key={skipFeedback.key}
          data-testid={`player-skip-feedback-${skipFeedback.side}`}
          className={`yt-hud-skip-feedback ${skipFeedback.side === 'left' ? 'is-left' : 'is-right'}`}
          aria-live="polite"
        >
          {skipFeedback.side === 'left' ? (
            <RotateCcw className="w-6 h-6" />
          ) : (
            <RotateCw className="w-6 h-6" />
          )}
          <span>{skipFeedback.side === 'left' ? `-${skipFeedback.seconds}s` : `+${skipFeedback.seconds}s`}</span>
        </div>
      )}

      {/* Center Touch Controls Overlay: visible with HUD, explicit buttons for -10s, Play/Pause, +10s */}
      {!isStreamLoading && (
        <div
          className="yt-hud-center-controls"
          onClick={(e) => e.stopPropagation()}
        >
          {!isLiveMedia && (
            <button
              type="button"
              data-testid="player-center-rewind-10"
              onClick={() => triggerSkipWithFeedback('left')}
              aria-label="Rewind 10 seconds"
              title="Rewind 10s"
              className="yt-hud-center-skip-btn"
            >
              <RotateCcw className="w-5 h-5" />
              <span className="text-[10px] font-extrabold leading-none">10</span>
            </button>
          )}

          <button
            type="button"
            data-testid="player-center-play-pause-button"
            onClick={() => {
              revealHud();
              onTogglePlayPause();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause' : 'Play'}
            className="yt-hud-center-play-btn"
          >
            {isPlaying ? (
              <Pause className="w-7 h-7 fill-current" />
            ) : (
              <Play className="w-7 h-7 fill-current ml-0.5" />
            )}
          </button>

          {!isLiveMedia && (
            <button
              type="button"
              data-testid="player-center-forward-10"
              onClick={() => triggerSkipWithFeedback('right')}
              aria-label="Forward 10 seconds"
              title="Forward 10s"
              className="yt-hud-center-skip-btn"
            >
              <RotateCw className="w-5 h-5" />
              <span className="text-[10px] font-extrabold leading-none">10</span>
            </button>
          )}
        </div>
      )}

      {/* Top Gradient Title Bar (especially handy in Fullscreen & Theater) */}
      <div className="yt-hud-top">
        <div className="min-w-0">
          <p className="truncate text-xs sm:text-sm font-bold text-white drop-shadow">
            {title}
          </p>
          {episodeSubtitle && (
            <p className="truncate text-[11px] text-white/75 drop-shadow">
              {episodeSubtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleControlsLocked && (
            <button
              type="button"
              data-testid="player-lock-controls-button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleControlsLocked();
              }}
              aria-label="Lock player controls"
              title="Lock touch controls"
              className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/60 hover:bg-white/20 px-2 py-1 text-[10px] font-bold text-white/90 backdrop-blur-sm transition-colors cursor-pointer"
            >
              <Lock className="w-3 h-3" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          )}
          {!isOfflineMedia && (
            <span className="rounded bg-black/55 border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/85 backdrop-blur-sm">
              {activeServerLabel}
            </span>
          )}
          <span className="rounded bg-black/65 border border-white/20 px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
            {shortQualityTag}
          </span>
        </div>
      </div>

      {/* Bottom YouTube Controls Overlay */}
      <div
        className="yt-hud-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Scrubbing Bar */}
        {!isLiveMedia && (
          <div
            className="yt-hud-progress-wrap"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
              setHoverSeekRatio(ratio);
            }}
            onMouseLeave={() => setHoverSeekRatio(null)}
          >
            {hoverSeconds !== null && hoverSeekRatio !== null && (
              <span
                className="yt-hud-seek-tooltip"
                style={{ left: `${Math.min(94, Math.max(6, hoverSeekRatio * 100))}%` }}
              >
                {formatTime(hoverSeconds)}
              </span>
            )}
            <div className="yt-hud-track-bg">
              <div
                className="yt-hud-track-buffer"
                style={{ width: `${Math.min(100, Math.max(0, bufferedFraction * 100))}%` }}
              />
              <div
                className="yt-hud-track-fill"
                style={{ width: `${progressFraction * 100}%` }}
              />
              <span
                className="yt-hud-track-thumb"
                style={{ left: `${progressFraction * 100}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={playbackDuration || 0}
              step="1"
              value={Math.min(playbackTime, playbackDuration || 0)}
              onChange={(event) => onSeekTo(Number(event.target.value))}
              aria-label="Seek video timeline"
              data-testid="player-seekbar"
              disabled={!playbackDuration}
              className="yt-hud-seek-input"
            />
          </div>
        )}

        {/* Controls Row */}
        <div className="yt-hud-controls">
          <div className="yt-hud-group">
            <button
              type="button"
              onClick={onTogglePlayPause}
              data-testid="player-play-pause-button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (K)' : 'Play (K)'}
              className="yt-hud-btn"
            >
              {isPlaying ? (
                <Pause className="w-[18px] h-[18px] fill-current" />
              ) : (
                <Play className="w-[18px] h-[18px] fill-current" />
              )}
            </button>

            {!isLiveMedia && (
              <>
                <button
                  type="button"
                  onClick={() => triggerSkipWithFeedback('left')}
                  data-testid="player-rewind-10-button"
                  aria-label="Rewind 10 seconds"
                  title="Rewind 10s (J)"
                  className="yt-hud-btn"
                >
                  <RotateCcw className="w-[16px] h-[16px]" />
                </button>
                <button
                  type="button"
                  onClick={() => triggerSkipWithFeedback('right')}
                  data-testid="player-forward-10-button"
                  aria-label="Forward 10 seconds"
                  title="Forward 10s (L)"
                  className="yt-hud-btn"
                >
                  <RotateCw className="w-[16px] h-[16px]" />
                </button>
              </>
            )}

            {/* Mute + Expandable Volume Slider */}
            <div className="yt-hud-volume-group">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
                className="yt-hud-btn"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-[18px] h-[18px]" />
                ) : (
                  <Volume2 className="w-[18px] h-[18px]" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Volume"
                data-testid="player-volume-slider"
                className="yt-hud-volume-slider hidden sm:block"
              />
            </div>

            {isLiveMedia ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white pl-1">
                <span className="h-2 w-2 rounded-full bg-[#ff2e38]" />
                LIVE
              </span>
            ) : (
              <span
                data-testid="playback-time"
                className="yt-hud-time tabular-nums"
              >
                {formatTime(playbackTime)} <span className="opacity-55">/</span> {formatTime(playbackDuration)}
              </span>
            )}
          </div>

          {/* Right Controls: Next Episode, CC, Settings Gear, Theater, Fullscreen */}
          <div className="yt-hud-group relative" ref={settingsAnchorRef}>
            {hasNextEpisode && (
              <button
                type="button"
                data-testid="next-episode-button"
                onClick={onNextEpisode}
                aria-label="Next episode"
                title="Play next episode"
                className="yt-hud-btn-pill"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Next Ep</span>
              </button>
            )}

            {audioBoost > 1 && (
              <button
                type="button"
                onClick={() => {
                  setSettingsPanel('boost');
                  onSetShowSettingsMenu(true);
                }}
                data-testid="hud-boost-badge"
                aria-label={`Audio boost ${audioBoost.toFixed(1)}x`}
                className="yt-hud-btn-pill hidden md:inline-flex"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{audioBoost.toFixed(1)}x</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (subtitleTracks.length > 0) {
                  const nextSub = activeSubtitleIndex < 0 ? subtitleTracks[0].index : -1;
                  onSelectSubtitle(nextSub);
                } else {
                  setSettingsPanel('captions');
                  onSetShowSettingsMenu(true);
                }
              }}
              data-testid="quick-cc-button"
              aria-label={`Subtitles ${activeSubtitleIndex >= 0 ? activeSubtitleLabel : 'Off'}`}
              aria-pressed={activeSubtitleIndex >= 0}
              title="Subtitles/closed captions (C)"
              className={`yt-hud-btn ${activeSubtitleIndex >= 0 ? 'has-cc-active' : ''}`}
            >
              <Captions className="w-[18px] h-[18px]" />
            </button>

            {/* YouTube Settings Gear Button */}
            <button
              type="button"
              onClick={() => {
                setSettingsPanel('root');
                onSetShowSettingsMenu((open) => !open);
              }}
              data-testid="player-settings-button"
              aria-label="Player settings"
              aria-expanded={showSettingsMenu}
              title="Settings"
              className={`yt-hud-btn ${showSettingsMenu ? 'is-gear-open' : ''}`}
            >
              <Settings className={`w-[18px] h-[18px] transition-transform duration-200 ${showSettingsMenu ? 'rotate-45' : ''}`} />
              {(selectedQualityHeight === 2160 || decodedResolution?.label === '4K') && (
                <span className="yt-hud-gear-tag">4K</span>
              )}
            </button>

            {isPipSupported && onTogglePip && (
              <button
                type="button"
                onClick={onTogglePip}
                data-testid="player-pip-button"
                aria-label={isPipActive ? 'Exit Picture in Picture' : 'Picture in Picture'}
                aria-pressed={isPipActive}
                title="Miniplayer / Picture in Picture (I)"
                className={`yt-hud-btn hidden sm:inline-flex ${isPipActive ? 'has-cc-active' : ''}`}
              >
                <PictureInPicture2 className="w-[18px] h-[18px]" />
              </button>
            )}

            {!isFullscreen && (
              <button
                type="button"
                onClick={onToggleTheater}
                aria-label={isTheaterMode ? 'Default view' : 'Theater mode'}
                aria-pressed={isTheaterMode}
                title="Theater mode (T)"
                className="yt-hud-btn yt-hud-md-only"
              >
                <RectangleHorizontal className="w-[18px] h-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleFullscreen}
              data-testid="player-fullscreen-button"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="yt-hud-btn"
            >
              {isFullscreen ? (
                <Minimize2 className="w-[18px] h-[18px]" />
              ) : (
                <Maximize2 className="w-[18px] h-[18px]" />
              )}
            </button>

            {/* Inside-Screen YouTube Settings Popover */}
            {showSettingsMenu && (
              <div
                data-testid="player-settings-menu"
                role="dialog"
                aria-label="YouTube style player settings"
                className="yt-settings-menu"
              >
                {settingsPanel === 'root' && (
                  <div className="yt-settings-list">
                    <button
                      type="button"
                      data-testid="audio-subs-button"
                      onClick={() => setSettingsPanel('audio')}
                      className="yt-settings-row"
                    >
                      <Languages className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Audio track</span>
                      <span className="yt-settings-value" data-testid="audio-subs-status">
                        {audioStatusLabel}
                        {allDubOptions.length > 1 ? ` (${allDubOptions.length})` : ''}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                    </button>

                    <button
                      type="button"
                      data-testid="quick-audio-boost-button"
                      onClick={() => setSettingsPanel('boost')}
                      className="yt-settings-row"
                    >
                      <Volume2 className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Audio boost</span>
                      <span className="yt-settings-value">{audioBoost.toFixed(1)}x</span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                    </button>

                    <button
                      type="button"
                      data-testid="yt-settings-captions-row"
                      onClick={() => setSettingsPanel('captions')}
                      className="yt-settings-row"
                    >
                      <Captions className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Subtitles / CC</span>
                      <span className="yt-settings-value" data-testid="captions-status">
                        {activeSubtitleIndex >= 0 ? activeSubtitleLabel : 'Off'}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                    </button>

                    <button
                      type="button"
                      data-testid="player-quality-button"
                      onClick={() => setSettingsPanel('quality')}
                      className="yt-settings-row"
                    >
                      <SlidersHorizontal className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Quality</span>
                      <span className="yt-settings-value" data-testid="quality-status">
                        {qualityButtonLabel}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                    </button>

                    <button
                      type="button"
                      data-testid="quick-speed-button"
                      onClick={() => setSettingsPanel('speed')}
                      className="yt-settings-row"
                    >
                      <Gauge className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Playback speed</span>
                      <span className="yt-settings-value">
                        {playbackSpeed === 1 ? 'Normal' : `${playbackSpeed}x`}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                    </button>

                    {!isOfflineMedia && (
                      <button
                        type="button"
                        data-testid="player-server-drawer-btn"
                        onClick={() => setSettingsPanel('server')}
                        className="yt-settings-row"
                      >
                        <Radio className="w-4 h-4 shrink-0 text-white/80" />
                        <span className="yt-settings-label">Server</span>
                        <span className="yt-settings-value">{activeServerLabel}</span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-white/55" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onToggleAmbientGlow}
                      aria-pressed={playerAmbientGlow}
                      className="yt-settings-row"
                    >
                      <Sparkles className="w-4 h-4 shrink-0 text-white/80" />
                      <span className="yt-settings-label">Ambient mode</span>
                      <span
                        className={`yt-settings-switch ${playerAmbientGlow ? 'is-on' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                )}

                {settingsPanel === 'audio' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Audio track</span>
                    </button>
                    {allDubOptions.length >= 5 && (
                      <div className="px-3 py-2 border-b border-white/10">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={dubFilter}
                            onChange={(e) => setDubFilter(e.target.value)}
                            placeholder="Search language…"
                            className="w-full rounded-md bg-white/[0.08] pl-8 pr-2.5 py-1 text-xs text-white placeholder-white/45 focus:outline-none focus:ring-1 focus:ring-white/35"
                          />
                        </div>
                      </div>
                    )}
                    <div className="yt-settings-scroll">
                      {filteredDubs.length > 0 ? (
                        filteredDubs.map((dub, idx) => {
                          const isSelected = activeDubId === dub.id;
                          return (
                            <button
                              key={dub.id}
                              type="button"
                              data-testid={`audio-option-${dub.audioTrackIndex ?? idx}`}
                              onClick={() => {
                                onSelectDub(dub);
                                onSetShowSettingsMenu(false);
                              }}
                              className="yt-settings-option"
                            >
                              <span className="w-4 shrink-0 flex items-center justify-center">
                                {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                              </span>
                              <span className="flex-1 truncate text-left">
                                {dub.languageName}
                                {dub.nativeName && dub.nativeName.toLowerCase() !== dub.languageName.toLowerCase()
                                  ? ` · ${dub.nativeName}`
                                  : ''}
                              </span>
                              {dub.isOriginal && (
                                <span className="text-[10px] text-white/55">Original</span>
                              )}
                            </button>
                          );
                        })
                      ) : (
                        <p className="px-4 py-3 text-xs text-white/55">
                          No alternate embedded audio tracks reported yet.
                        </p>
                      )}
                      {!isOfflineMedia && (
                        <button
                          type="button"
                          onClick={() => {
                            onSetShowSettingsMenu(false);
                            onOpenAllAudioSubsModal();
                          }}
                          className="yt-settings-footer-btn"
                        >
                          All Languages →
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {settingsPanel === 'boost' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Audio boost</span>
                    </button>
                    <div className="yt-settings-scroll">
                      {BOOST_OPTIONS.map((opt) => {
                        const isSelected = Math.abs(audioBoost - opt.value) < 0.08;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`boost-option-${opt.value}`}
                            onClick={() => {
                              onSelectBoost(opt.value);
                              onSetShowSettingsMenu(false);
                            }}
                            className="yt-settings-option"
                          >
                            <span className="w-4 shrink-0 flex items-center justify-center">
                              {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                            </span>
                            <span className="font-semibold text-white">{opt.label}</span>
                            <span className="ml-auto text-[11px] text-white/55">{opt.note}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {settingsPanel === 'captions' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Subtitles / CC</span>
                    </button>
                    <div className="yt-settings-scroll">
                      <button
                        type="button"
                        data-testid="subtitle-option-off"
                        onClick={() => {
                          onSelectSubtitle(-1);
                          onSetShowSettingsMenu(false);
                        }}
                        className="yt-settings-option"
                      >
                        <span className="w-4 shrink-0 flex items-center justify-center">
                          {activeSubtitleIndex < 0 && <Check className="w-3.5 h-3.5 text-white" />}
                        </span>
                        <span>Off</span>
                      </button>
                      {subtitleTracks.map((sub) => (
                        <button
                          key={sub.index}
                          type="button"
                          data-testid={`subtitle-option-${sub.index}`}
                          onClick={() => {
                            onSelectSubtitle(sub.index);
                            onSetShowSettingsMenu(false);
                          }}
                          className="yt-settings-option"
                        >
                          <span className="w-4 shrink-0 flex items-center justify-center">
                            {activeSubtitleIndex === sub.index && (
                              <Check className="w-3.5 h-3.5 text-white" />
                            )}
                          </span>
                          <span className="truncate">{sub.label}</span>
                        </button>
                      ))}
                      {subtitleTracks.length === 0 && (
                        <p className="px-4 py-2 text-xs text-white/55">
                          No subtitle tracks reported for this server yet.
                        </p>
                      )}
                      {onUploadSubtitleFile && (
                        <label
                          data-testid="hud-upload-subtitle-btn"
                          className="yt-settings-option cursor-pointer text-emerald-300 hover:text-emerald-200"
                        >
                          <span className="w-4 shrink-0 flex items-center justify-center">
                            <Upload className="w-3.5 h-3.5" />
                          </span>
                          <span className="truncate font-semibold">Load .SRT / .VTT file</span>
                          <input
                            type="file"
                            accept=".srt,.vtt,text/vtt"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) {
                                onUploadSubtitleFile(file);
                                onSetShowSettingsMenu(false);
                              }
                            }}
                          />
                        </label>
                      )}
                      {(onChangeSubtitleOffset || onChangeSubtitleFontSize || onChangeSubtitleBgStyle) && (
                        <div className="mt-1 border-t border-white/[0.1] px-3.5 py-2.5 space-y-2.5">
                          {onChangeSubtitleOffset && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/50">
                                <span>Timing Sync</span>
                                <span
                                  data-testid="subtitle-offset-value"
                                  className="tabular-nums text-white/85"
                                >
                                  {formatSubtitleOffsetLabel(subtitleOffsetSec)}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  data-testid="subtitle-offset-minus"
                                  onClick={() => onChangeSubtitleOffset(subtitleOffsetSec - 0.5)}
                                  className="yt-quality-chip flex-1"
                                >
                                  -0.5s
                                </button>
                                <button
                                  type="button"
                                  data-testid="subtitle-offset-reset"
                                  onClick={() => onChangeSubtitleOffset(0)}
                                  className={`yt-quality-chip flex-1 ${Math.abs(subtitleOffsetSec) < 0.01 ? 'is-selected' : ''}`}
                                >
                                  Reset
                                </button>
                                <button
                                  type="button"
                                  data-testid="subtitle-offset-plus"
                                  onClick={() => onChangeSubtitleOffset(subtitleOffsetSec + 0.5)}
                                  className="yt-quality-chip flex-1"
                                >
                                  +0.5s
                                </button>
                              </div>
                            </div>
                          )}

                          {onChangeSubtitleFontSize && (
                            <div className="space-y-1.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                                Text Size
                              </p>
                              <div className="flex items-center gap-1">
                                {([
                                  { id: 'sm', label: 'S' },
                                  { id: 'md', label: 'M' },
                                  { id: 'lg', label: 'L' },
                                  { id: 'xl', label: 'XL' }
                                ] as const).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    data-testid={`subtitle-size-${opt.id}`}
                                    onClick={() => onChangeSubtitleFontSize(opt.id)}
                                    className={`yt-quality-chip flex-1 ${subtitleFontSize === opt.id ? 'is-selected' : ''}`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {onChangeSubtitleBgStyle && (
                            <div className="space-y-1.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                                Background
                              </p>
                              <div className="flex items-center gap-1">
                                {([
                                  { id: 'solid', label: 'Box' },
                                  { id: 'glass', label: 'Soft' },
                                  { id: 'shadow', label: 'Outline' }
                                ] as const).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    data-testid={`subtitle-bg-${opt.id}`}
                                    onClick={() => onChangeSubtitleBgStyle(opt.id)}
                                    className={`yt-quality-chip flex-1 ${subtitleBgStyle === opt.id ? 'is-selected' : ''}`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      {!isOfflineMedia && (
                        <button
                          type="button"
                          onClick={() => {
                            onSetShowSettingsMenu(false);
                            onOpenAllAudioSubsModal();
                          }}
                          className="yt-settings-footer-btn"
                        >
                          Audio &amp; Subtitles →
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {settingsPanel === 'quality' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Quality</span>
                    </button>
                    <div className="yt-settings-scroll">
                      {decodedResolution && (
                        <p
                          data-testid="decoded-resolution"
                          className="px-4 py-1.5 text-[11px] text-white/55 border-b border-white/[0.08]"
                        >
                          Playing at {decodedResolution.width}×{decodedResolution.height} ({decodedResolution.label})
                        </p>
                      )}

                      <div className="px-3 py-2 flex flex-wrap gap-1.5 border-b border-white/[0.08]" data-testid="quick-quality-bar">
                        <button
                          type="button"
                          data-testid="quick-quality-auto"
                          onClick={() => onSelectQuality(null)}
                          className={`yt-quality-chip ${selectedQualityHeight === null ? 'is-selected' : ''}`}
                        >
                          Auto
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-720p"
                          onClick={() => onSelectQuality(720)}
                          className={`yt-quality-chip ${selectedQualityHeight === 720 ? 'is-selected' : ''}`}
                        >
                          720p
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-1080p"
                          disabled={!has1080Available}
                          onClick={() => onSelectQuality(1080)}
                          className={`yt-quality-chip ${selectedQualityHeight === 1080 ? 'is-selected' : ''}`}
                        >
                          <span>1080p</span>
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-4k"
                          disabled={!has4KAvailable}
                          onClick={() => onSelectQuality(2160)}
                          className={`yt-quality-chip ${selectedQualityHeight === 2160 ? 'is-selected' : ''}`}
                        >
                          <span>4K</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        data-testid="quality-option-auto"
                        onClick={() => onSelectQuality(null)}
                        className="yt-settings-option"
                      >
                        <span className="w-4 shrink-0 flex items-center justify-center">
                          {selectedQualityHeight === null && <Check className="w-3.5 h-3.5 text-white" />}
                        </span>
                        <span>Auto</span>
                        <span className="ml-auto text-[10px] text-white/50">Adaptive HLS</span>
                      </button>

                      {qualities.map((q) => {
                        return (
                          <button
                            key={q.height}
                            type="button"
                            data-testid={`quality-option-${q.label}`}
                            onClick={() => onSelectQuality(q.height)}
                            className="yt-settings-option"
                          >
                            <span className="w-4 shrink-0 flex items-center justify-center">
                              {selectedQualityHeight === q.height && (
                                <Check className="w-3.5 h-3.5 text-white" />
                              )}
                            </span>
                            <span className="font-semibold text-white">{q.label}</span>
                            <span className="ml-auto text-[10px] text-white/55">
                              {q.badge}
                            </span>
                          </button>
                        );
                      })}

                      {streamLinksCount > 1 && (
                        <div className="border-t border-white/[0.08] mt-1 pt-1">
                          <p className="px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                            Mirrors ({activeStreamIndex + 1}/{streamLinksCount})
                          </p>
                          {Array.from({ length: Math.min(6, streamLinksCount) }).map((_, idx) => {
                            const hint = mirrorLabels?.[idx] || null;
                            return (
                              <button
                                key={idx}
                                type="button"
                                data-testid={`mirror-option-${idx + 1}`}
                                onClick={() => {
                                  onSelectMirror(idx);
                                  onSetShowSettingsMenu(false);
                                }}
                                className="yt-settings-option"
                              >
                                <span className="w-4 shrink-0 flex items-center justify-center">
                                  {activeStreamIndex === idx && <Check className="w-3.5 h-3.5 text-white" />}
                                </span>
                                <span>Mirror {idx + 1}</span>
                                {hint && (
                                  <span className="ml-auto text-[10px] font-semibold text-white/55">
                                    {hint}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {settingsPanel === 'speed' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Playback speed</span>
                    </button>
                    <div className="yt-settings-scroll">
                      {SPEED_OPTIONS.map((speed) => (
                        <button
                          key={speed}
                          type="button"
                          data-testid={`speed-option-${speed}x`}
                          onClick={() => {
                            onSelectSpeed(speed);
                            onSetShowSettingsMenu(false);
                          }}
                          className="yt-settings-option"
                        >
                          <span className="w-4 shrink-0 flex items-center justify-center">
                            {playbackSpeed === speed && <Check className="w-3.5 h-3.5 text-white" />}
                          </span>
                          <span>{speed === 1 ? 'Normal (1x)' : `${speed}x`}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {settingsPanel === 'server' && (
                  <div className="yt-settings-subpanel">
                    <button
                      type="button"
                      onClick={() => setSettingsPanel('root')}
                      className="yt-settings-header"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                      <span>Streaming server</span>
                    </button>
                    <div className="yt-settings-scroll">
                      <button
                        type="button"
                        data-testid="auto-switch-toggle"
                        aria-pressed={autoServerSwitch}
                        onClick={onToggleAutoServerSwitch}
                        className="yt-settings-option border-b border-white/[0.08]"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0 text-white/75" />
                        <span className="flex-1 text-left">Auto-switch failover</span>
                        <span className="text-[11px] font-bold text-white/80">
                          {autoServerSwitch ? 'On' : 'Off'}
                        </span>
                      </button>
                      {quickServers.map((srv) => (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => {
                            onSelectServer(srv.id);
                            onSetShowSettingsMenu(false);
                          }}
                          className="yt-settings-option"
                        >
                          <span className="w-4 shrink-0 flex items-center justify-center">
                            {currentServer === srv.id && <Check className="w-3.5 h-3.5 text-white" />}
                          </span>
                          <span className="truncate">{srv.name}</span>
                          {srv.badge && (
                            <span className="ml-auto text-[10px] font-bold text-[#e2b84a]">
                              {srv.badge}
                            </span>
                          )}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          onSetShowSettingsMenu(false);
                          onOpenAllServersDrawer();
                        }}
                        className="yt-settings-footer-btn"
                      >
                        All Servers →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
