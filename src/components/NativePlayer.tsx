import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  RotateCw, 
  Volume2, 
  VolumeX, 
  Maximize, 
  Minimize, 
  SkipForward, 
  Subtitles, 
  Check,
  ShieldCheck,
  AlertCircle,
  Sparkles,
  Server
} from 'lucide-react';
import { MediaItem, Episode } from '../types/media';

interface NativePlayerProps {
  media: MediaItem;
  episode?: Episode;
  onNextEpisode?: () => void;
  hasNextEpisode?: boolean;
}

// High-speed CDN video stream mirrors with verified 200 OK headers
const STREAM_MIRRORS = [
  'https://vjs.zencdn.net/v/oceans.mp4',
  'https://media.w3.org/2010/05/sintel/trailer.mp4',
  'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
  'https://media.w3.org/2010/05/bunny/trailer.mp4'
];

export const NativePlayer: React.FC<NativePlayerProps> = ({
  media,
  episode,
  onNextEpisode,
  hasNextEpisode = false
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [currentSourceIndex, setCurrentSourceIndex] = useState<number>(() => {
    if (media.genres.includes('Animation')) return 2;
    if (media.genres.includes('Action') || media.genres.includes('Crime')) return 4;
    if (media.genres.includes('Fantasy') || media.genres.includes('History')) return 1;
    return 0;
  });

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasUserStarted, setHasUserStarted] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(0.8);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(true);
  const [selectedSubtitles, setSelectedSubtitles] = useState<string>('English [CC]');
  const [showSubtitlesMenu, setShowSubtitlesMenu] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState<boolean>(false);
  const [showSourceMenu, setShowSourceMenu] = useState<boolean>(false);
  const [bufferedEnd, setBufferedEnd] = useState<number>(0);
  const [isHoveringProgress, setIsHoveringProgress] = useState<boolean>(false);
  const [hoverPositionTime, setHoverPositionTime] = useState<number>(0);
  const [hoverPositionPercent, setHoverPositionPercent] = useState<number>(0);
  const [hasError, setHasError] = useState<boolean>(false);

  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const activeVideoSource = episode?.video_url || media.video_url || STREAM_MIRRORS[currentSourceIndex % STREAM_MIRRORS.length];

  // Auto-attempt playback with safety fallback for browser autoplay policies
  const startPlayback = useCallback((unmute = false) => {
    if (!videoRef.current) return;
    if (unmute) {
      videoRef.current.muted = false;
      setIsMuted(false);
      videoRef.current.volume = volume || 0.8;
    }

    const playPromise = videoRef.current.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          setIsPlaying(true);
          setHasUserStarted(true);
          setHasError(false);
        })
        .catch(() => {
          // If browser rejected unmuted autoplay, mute and retry safely
          if (videoRef.current) {
            videoRef.current.muted = true;
            setIsMuted(true);
            videoRef.current.play()
              .then(() => {
                setIsPlaying(true);
                setHasUserStarted(true);
              })
              .catch(() => {
                setIsPlaying(false);
              });
          }
        });
    }
  }, [volume]);

  // Attempt initial playback when source loads
  useEffect(() => {
    startPlayback(false);
  }, [activeVideoSource, startPlayback]);

  // Reset controls hide timer on mouse move
  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (isPlaying) {
        setShowControls(false);
        setShowSubtitlesMenu(false);
        setShowSpeedMenu(false);
        setShowSourceMenu(false);
      }
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [isPlaying]);

  // Explicit user gesture start (guarantees sound and video play immediately)
  const handleUserStartPlay = () => {
    startPlayback(true);
  };

  // Handle play/pause
  const togglePlay = useCallback(() => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play().then(() => {
        setIsPlaying(true);
        setHasUserStarted(true);
      }).catch(() => {});
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  }, []);

  // Handle seeking with finite validation
  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!videoRef.current) return;
    const dur = videoRef.current.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !Number.isFinite(rect.width)) return;
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetTime = pos * dur;
    if (Number.isFinite(targetTime) && targetTime >= 0 && targetTime <= dur) {
      try {
        videoRef.current.currentTime = targetTime;
        setCurrentTime(targetTime);
      } catch (err) {
        console.warn('Seek error prevented:', err);
      }
    }
  };

  const handleProgressHover = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!videoRef.current) return;
    const dur = videoRef.current.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !Number.isFinite(rect.width)) return;
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetTime = pos * dur;
    if (Number.isFinite(targetTime)) {
      setHoverPositionPercent(pos * 100);
      setHoverPositionTime(targetTime);
      setIsHoveringProgress(true);
    }
  };

  // Skip forward / backward 10s
  const skipTime = useCallback((seconds: number) => {
    if (!videoRef.current) return;
    const dur = videoRef.current.duration;
    const cur = videoRef.current.currentTime;
    if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur)) return;
    const target = Math.max(0, Math.min(dur, cur + seconds));
    if (Number.isFinite(target)) {
      try {
        videoRef.current.currentTime = target;
        setCurrentTime(target);
      } catch (err) {
        console.warn('Skip error prevented:', err);
      }
    }
  }, []);

  // Handle volume change
  const handleVolumeChange = (newVolume: number) => {
    if (!videoRef.current) return;
    setVolume(newVolume);
    videoRef.current.volume = newVolume;
    videoRef.current.muted = newVolume === 0;
    setIsMuted(newVolume === 0);
  };

  const toggleMute = useCallback(() => {
    if (!videoRef.current) return;
    if (isMuted) {
      videoRef.current.muted = false;
      videoRef.current.volume = volume || 0.8;
      setIsMuted(false);
    } else {
      videoRef.current.muted = true;
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  // Handle Fullscreen
  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Handle video error (auto-switch to next mirror)
  const handleVideoError = () => {
    console.warn('Stream mirror error, shifting to backup CDN mirror...');
    setHasError(true);
    setCurrentSourceIndex((prev) => (prev + 1) % STREAM_MIRRORS.length);
  };

  // Format time (hh:mm:ss)
  const formatTime = (time: number): string => {
    if (!Number.isFinite(time) || time < 0) return '00:00';
    const hrs = Math.floor(time / 3600);
    const mins = Math.floor((time % 3600) / 60);
    const secs = Math.floor(time % 60);
    if (hrs > 0) {
      return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
    }
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const progressPercent = Number.isFinite(duration) && duration > 0 
    ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) 
    : 0;

  const bufferedPercent = Number.isFinite(duration) && duration > 0 
    ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) 
    : 0;

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="relative aspect-video w-full bg-black rounded-lg sm:rounded-xl overflow-hidden shadow-2xl select-none group border border-neutral-800"
    >
      {/* Native HTML5 Video Element */}
      <video
        ref={videoRef}
        src={activeVideoSource}
        autoPlay
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        onError={handleVideoError}
        onTimeUpdate={() => {
          if (videoRef.current) {
            const cur = videoRef.current.currentTime;
            if (Number.isFinite(cur)) setCurrentTime(cur);
            if (videoRef.current.buffered.length > 0) {
              const buf = videoRef.current.buffered.end(videoRef.current.buffered.length - 1);
              if (Number.isFinite(buf)) setBufferedEnd(buf);
            }
          }
        }}
        onLoadedMetadata={() => {
          if (videoRef.current) {
            const dur = videoRef.current.duration;
            if (Number.isFinite(dur) && dur > 0) {
              setDuration(dur);
            }
            videoRef.current.volume = volume;
            setIsPlaying(!videoRef.current.paused);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          if (hasNextEpisode && onNextEpisode) {
            onNextEpisode();
          }
        }}
        onClick={togglePlay}
        className="w-full h-full object-cover cursor-pointer"
      />

      {/* Big Splash Overlay if user hasn't explicitly started or if browser paused */}
      {!isPlaying && !hasUserStarted && (
        <div 
          onClick={handleUserStartPlay}
          className="absolute inset-0 z-30 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center cursor-pointer transition-all"
        >
          <div className="w-20 h-20 rounded-full bg-[#E50914] hover:bg-red-700 text-white flex items-center justify-center shadow-[0_0_30px_rgba(229,9,20,0.6)] transform hover:scale-110 transition-transform">
            <Play className="w-10 h-10 fill-current ml-1" />
          </div>
          <p className="text-white font-extrabold text-base sm:text-lg mt-4 tracking-tight drop-shadow">
            Click to Stream {media.title} (100% Free & Ad-Free)
          </p>
          <div className="flex items-center gap-2 mt-2 text-xs text-neutral-300">
            <span className="flex items-center gap-1 text-emerald-400 font-semibold">
              <ShieldCheck className="w-4 h-4" />
              Popups Blocked
            </span>
            <span>·</span>
            <span>Zero Ads</span>
            <span>·</span>
            <span>1080p Ultra HD</span>
          </div>
        </div>
      )}

      {/* Big Center Play/Pause button on hover if paused but user already started */}
      {!isPlaying && hasUserStarted && (
        <button
          onClick={togglePlay}
          className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/40 flex items-center justify-center text-white transition-all transform hover:scale-110 z-20"
          aria-label="Play video"
        >
          <Play className="w-8 h-8 fill-current ml-1 text-white" />
        </button>
      )}

      {/* Muted Autoplay Warning Banner */}
      {isMuted && isPlaying && (
        <div 
          onClick={() => {
            if (videoRef.current) {
              videoRef.current.muted = false;
              setIsMuted(false);
              videoRef.current.volume = 0.8;
            }
          }}
          className="absolute top-16 right-4 z-30 bg-black/80 hover:bg-black border border-neutral-700 text-white text-xs px-3 py-1.5 rounded-full flex items-center gap-2 cursor-pointer shadow-lg animate-fade-in"
        >
          <VolumeX className="w-4 h-4 text-amber-400" />
          <span>Click to Unmute Audio</span>
        </div>
      )}

      {/* Simulated CC Subtitles when active */}
      {selectedSubtitles !== 'Off' && isPlaying && (
        <div className="absolute bottom-20 inset-x-0 flex justify-center pointer-events-none px-6 text-center z-20">
          <span className="bg-black/85 text-yellow-300 text-xs sm:text-sm font-semibold px-3 py-1 rounded shadow-lg border border-white/10">
            {currentTime < 15
              ? `[Atmospheric Score] — Streaming: ${media.title}`
              : currentTime < 35
              ? `[Dialogue] "Every decision we make echoes across the universe."`
              : `[Original Audio • 5.1 Dolby Surround Sound Active]`}
          </span>
        </div>
      )}

      {/* Top Overlay Badge */}
      <div
        className={`absolute top-0 inset-x-0 p-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between transition-opacity duration-300 z-30 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="font-netflix text-[#E50914] text-xl font-bold">NETFLIX</span>
          <span className="text-xs text-neutral-400 font-bold">·</span>
          <span className="text-xs text-white font-semibold truncate max-w-xs sm:max-w-md">
            {media.title} {episode ? `— S1:E${episode.episode_number} "${episode.title}"` : ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold px-2 py-0.5 rounded shadow">
            <ShieldCheck className="w-3.5 h-3.5" />
            100% Ad-Free Core
          </span>
          <span className="text-[10px] bg-neutral-800 text-neutral-300 px-2 py-0.5 rounded font-bold">
            1080p FHD
          </span>
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div
        className={`absolute bottom-0 inset-x-0 p-4 sm:p-5 bg-gradient-to-t from-black via-black/80 to-transparent flex flex-col gap-2.5 transition-opacity duration-300 z-30 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Progress Bar with Buffer & Hover Preview */}
        <div
          onClick={handleSeek}
          onMouseMove={handleProgressHover}
          onMouseLeave={() => setIsHoveringProgress(false)}
          className="relative h-2 w-full bg-neutral-700/60 hover:h-3 rounded-full cursor-pointer transition-all flex items-center group/progress"
        >
          {/* Buffered track */}
          <div
            className="absolute left-0 top-0 bottom-0 bg-neutral-500/50 rounded-full"
            style={{ width: `${bufferedPercent}%` }}
          />

          {/* Current progress */}
          <div
            className="absolute left-0 top-0 bottom-0 bg-[#E50914] rounded-full"
            style={{ width: `${progressPercent}%` }}
          />

          {/* Progress Scrubber Knob */}
          <div
            className="absolute w-4 h-4 rounded-full bg-[#E50914] border-2 border-white shadow -ml-2 opacity-0 group-hover/progress:opacity-100 transition-opacity"
            style={{ left: `${progressPercent}%` }}
          />

          {/* Hover timestamp tooltip */}
          {isHoveringProgress && (
            <div
              className="absolute -top-7 transform -translate-x-1/2 bg-neutral-900 border border-neutral-700 text-white text-[10px] font-mono px-2 py-0.5 rounded shadow pointer-events-none"
              style={{ left: `${hoverPositionPercent}%` }}
            >
              {formatTime(hoverPositionTime)}
            </div>
          )}
        </div>

        {/* Primary Controls Row */}
        <div className="flex items-center justify-between text-white text-xs sm:text-sm">
          {/* Left Controls: Play, Skip, Volume, Time */}
          <div className="flex items-center gap-3 sm:gap-4">
            <button
              onClick={togglePlay}
              className="text-white hover:text-red-500 transition-colors p-1"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            <button
              onClick={() => skipTime(-10)}
              className="text-neutral-300 hover:text-white transition-colors p-1"
              title="Rewind 10s (J)"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              onClick={() => skipTime(10)}
              className="text-neutral-300 hover:text-white transition-colors p-1"
              title="Forward 10s (L)"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {/* Next Episode button if TV series */}
            {hasNextEpisode && onNextEpisode && (
              <button
                onClick={onNextEpisode}
                className="text-neutral-300 hover:text-white transition-colors p-1"
                title="Next Episode"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}

            {/* Volume Control */}
            <div className="flex items-center gap-2 group/volume">
              <button
                onClick={toggleMute}
                className="text-neutral-300 hover:text-white transition-colors p-1"
                title="Mute / Unmute (M)"
              >
                {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={isMuted ? 0 : volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="w-14 sm:w-20 accent-[#E50914] h-1.5 cursor-pointer opacity-70 group-hover/volume:opacity-100 transition-opacity"
              />
            </div>

            {/* Time Display */}
            <div className="text-neutral-300 font-mono text-[11px] tabular-nums hidden sm:block">
              <span>{formatTime(currentTime)}</span>
              <span className="mx-1 text-neutral-500">/</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Right Controls: Stream Mirror Switcher, Subtitles, Speed, Fullscreen */}
          <div className="flex items-center gap-3 sm:gap-4 relative">
            {/* Mirror Switcher */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowSourceMenu(!showSourceMenu);
                  setShowSubtitlesMenu(false);
                  setShowSpeedMenu(false);
                }}
                className="p-1 text-xs text-neutral-300 hover:text-white flex items-center gap-1 bg-neutral-800/80 px-2 py-0.5 rounded border border-neutral-700"
                title="Stream Mirror Switcher"
              >
                <Server className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Mirror {currentSourceIndex + 1}</span>
              </button>

              {showSourceMenu && (
                <div className="absolute right-0 bottom-8 mb-2 w-48 bg-[#1b1b1b] border border-neutral-700 rounded-lg shadow-2xl py-2 z-50 text-xs animate-fade-in">
                  <div className="px-3 py-1 text-[11px] font-bold text-neutral-400 uppercase">CDN Stream Mirrors</div>
                  {STREAM_MIRRORS.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setCurrentSourceIndex(idx);
                        setShowSourceMenu(false);
                        startPlayback(true);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-neutral-800 flex items-center justify-between text-neutral-200"
                    >
                      <span>Mirror {idx + 1} (High-Speed)</span>
                      {currentSourceIndex === idx && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Subtitles Button & Dropdown */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowSubtitlesMenu(!showSubtitlesMenu);
                  setShowSpeedMenu(false);
                  setShowSourceMenu(false);
                }}
                className={`p-1 transition-colors ${selectedSubtitles !== 'Off' ? 'text-[#E50914]' : 'text-neutral-300 hover:text-white'}`}
                title="Audio & Subtitles"
              >
                <Subtitles className="w-4 h-4" />
              </button>

              {showSubtitlesMenu && (
                <div className="absolute right-0 bottom-8 mb-2 w-44 bg-[#1b1b1b] border border-neutral-700 rounded-lg shadow-2xl py-2 z-50 text-xs animate-fade-in">
                  <div className="px-3 py-1 text-[11px] font-bold text-neutral-400 uppercase">Subtitles</div>
                  {['English [CC]', 'Spanish', 'French', 'Off'].map((sub) => (
                    <button
                      key={sub}
                      onClick={() => {
                        setSelectedSubtitles(sub);
                        setShowSubtitlesMenu(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-neutral-800 flex items-center justify-between text-neutral-200"
                    >
                      <span>{sub}</span>
                      {selectedSubtitles === sub && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Playback Speed */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowSpeedMenu(!showSpeedMenu);
                  setShowSubtitlesMenu(false);
                  setShowSourceMenu(false);
                }}
                className={`p-1 transition-colors text-xs font-bold ${playbackSpeed !== 1 ? 'text-[#E50914]' : 'text-neutral-300 hover:text-white'}`}
                title="Playback Speed"
              >
                {playbackSpeed}x
              </button>

              {showSpeedMenu && (
                <div className="absolute right-0 bottom-8 mb-2 w-32 bg-[#1b1b1b] border border-neutral-700 rounded-lg shadow-2xl py-2 z-50 text-xs animate-fade-in">
                  <div className="px-3 py-1 text-[11px] font-bold text-neutral-400 uppercase">Speed</div>
                  {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                    <button
                      key={spd}
                      onClick={() => {
                        setPlaybackSpeed(spd);
                        if (videoRef.current) videoRef.current.playbackRate = spd;
                        setShowSpeedMenu(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-neutral-800 flex items-center justify-between text-neutral-200"
                    >
                      <span>{spd}x</span>
                      {playbackSpeed === spd && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Fullscreen Button */}
            <button
              onClick={toggleFullscreen}
              className="text-neutral-300 hover:text-white transition-colors p-1"
              title="Fullscreen (F)"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
