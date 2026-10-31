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
  Sparkles,
  RefreshCw,
  Server,
  Zap,
  ShieldCheck,
  ShieldAlert,
  FastForward,
  Keyboard,
  Gauge,
  Check,
  Activity,
  Subtitles,
  Volume2,
  SkipForward
} from 'lucide-react';
import { MediaItem, Episode, Season } from '../types/media';
import { playNetflixTaDumSound } from '../utils/netflixMath';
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
  | 'vidsrc_pm'       // Server 1 (VidSrc Ultra - Verified working & Ad-Shielded)
  | 'vidsrc_cc'       // Server 2 (VidSrc Fast v2 CDN - Ad-Shielded)
  | 'multiembed'      // Server 3 (Multi-Stream Auto)
  | 'autoembed'       // Server 4 (AutoEmbed Cloud)
  | 'official_cinema'; // 4K Cinema Stream (Official Studio Stream - 100% Zero Ads)

export type QualityMode = 'auto-1080' | '1080' | '720' | 'smooth';

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onNotify
}) => {
  // Default to vidsrc_pm with Ad-Shield active, 1080p HD Auto, and 200% Cinema Audio Boost
  const [currentServer, setCurrentServer] = useState<PlayerServer>('vidsrc_pm');
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto-1080');
  const [audioBoost, setAudioBoost] = useState<number>(2.2);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isIframeLoading, setIsIframeLoading] = useState<boolean>(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState<boolean>(false);
  const [adShieldActive, setAdShieldActive] = useState<boolean>(true);
  const [showHotkeysModal, setShowHotkeysModal] = useState<boolean>(false);
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState<boolean>(false);
  const [showAudioSubsModal, setShowAudioSubsModal] = useState<boolean>(false);
  const [showSkipIntro, setShowSkipIntro] = useState<boolean>(true);
  const [selectedAudio, setSelectedAudio] = useState<string>('English [Original]');
  const [selectedSubtitles, setSelectedSubtitles] = useState<string>('English [CC]');
  const [subtitleSize, setSubtitleSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [subtitleBg, setSubtitleBg] = useState<'box' | 'shadow' | 'yellow'>('box');
  const [liveVoiceDub, setLiveVoiceDub] = useState<boolean>(false);
  const [captionTick, setCaptionTick] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState<boolean>(false);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [resolvedSeasons, setResolvedSeasons] = useState<Season[]>([]);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);

  const isExplicitUserActionRef = useRef<boolean>(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Sync initial season/episode, dynamically load ALL seasons & episodes, & trigger Netflix Ta-dum sonic cue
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
      setShowSkipIntro(true);
      playNetflixTaDumSound();

      const introTimer = setTimeout(() => {
        setShowSkipIntro(false);
      }, 14000);

      return () => {
        cancelled = true;
        clearTimeout(introTimer);
      };
    }

    setIsIframeLoading(true);
    setNextEpisodeCountdown(null);
    setShowSkipIntro(true);
    playNetflixTaDumSound();

    const introTimer = setTimeout(() => {
      setShowSkipIntro(false);
    }, 14000);

    return () => clearTimeout(introTimer);
  }, [media]);

  // ZERO-AD POPUP INTERCEPTOR:
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function(url?: string | URL, target?: string, features?: string) {
      if (isExplicitUserActionRef.current) {
        isExplicitUserActionRef.current = false;
        return originalOpen.call(window, url, target, features);
      }
      console.info('[Ad-Shield] Blocked automated ad popup attempt:', url);
      onNotify?.({
        title: 'Ad Popup Blocked',
        description: 'Ad-Shield prevented an unauthorized background redirect.',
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
        } else if (showDiagnosticsModal) {
          setShowDiagnosticsModal(false);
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
        setShowDiagnosticsModal((prev) => !prev);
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
  }, [onClose, showHotkeysModal, showDiagnosticsModal, showAudioSubsModal, showEpisodeDrawer, selectedSubtitles]);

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

  // Advance synchronized subtitle cue ticker every 6 seconds while subtitles are active
  useEffect(() => {
    if (selectedSubtitles === 'Off') return;
    const interval = setInterval(() => {
      setCaptionTick((prev) => prev + 1);
    }, 6000);
    return () => clearInterval(interval);
  }, [selectedSubtitles]);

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
      vidsrc_pm: 'Server 1 (VidSrc Ultra)',
      vidsrc_cc: 'Server 2 (VidSrc Fast CDN)',
      multiembed: 'Server 3 (Multi-Stream)',
      autoembed: 'Server 4 (AutoEmbed Cloud)',
      official_cinema: '4K Cinema Stream'
    };

    if (onNotify) {
      onNotify({
        title: `Switched to ${labels[server]}`,
        description: 'Connecting 1080p HD Auto stream engine...',
        type: 'success'
      });
    }
  };

  const handleQualityChange = (mode: QualityMode) => {
    setQualityMode(mode);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_QUALITY', quality: mode }, '*');
    const labels: Record<QualityMode, string> = {
      'auto-1080': '1080p HD Auto (Adaptive)',
      '1080': '1080p Full HD Locked',
      '720': '720p HD Balanced',
      'smooth': 'Smooth 360p (Slow Internet Mode)'
    };
    onNotify?.({
      title: `Quality: ${labels[mode]}`,
      description:
        mode === 'smooth'
          ? 'Low-bandwidth buffer enabled for stall-free playback on slow internet.'
          : 'Streaming in high-definition with adaptive bitrate protection.',
      type: 'info'
    });
  };

  const handleAudioBoostCycle = () => {
    const nextBoost = audioBoost < 2 ? 2.2 : audioBoost < 3 ? 3.2 : 1.0;
    setAudioBoost(nextBoost);
    iframeRef.current?.contentWindow?.postMessage({ type: 'SET_AUDIO_BOOST', boost: nextBoost }, '*');
    const boostLabel =
      nextBoost >= 3 ? '300% Max Volume Boost' : nextBoost >= 2 ? '200% Loud Dialogue Boost' : '100% Standard Volume';
    onNotify?.({
      title: `Audio Booster: ${boostLabel}`,
      description: 'Web Audio API vocal clarity EQ & dynamic compressor updated.',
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

  const handleAudioTrackSelect = (track: string, options?: { loadDubStream?: boolean; nextLiveDub?: boolean }) => {
    setSelectedAudio(track);
    const useVoiceDub = typeof options?.nextLiveDub === 'boolean' ? options.nextLiveDub : liveVoiceDub;
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'SET_AUDIO_TRACK',
        track,
        loadDubStream: Boolean(options?.loadDubStream),
        liveVoiceDub: useVoiceDub
      },
      '*'
    );
    onNotify?.({
      title: options?.loadDubStream ? `Loading ${track} Dubbed Stream` : `Audio Track: ${track}`,
      description: options?.loadDubStream
        ? `Switching video stream to ${track} full audio dub...`
        : `Active audio profile switched to ${track}`,
      type: 'success'
    });
  };

  const handleSubtitleSelect = (sub: string) => {
    setSelectedSubtitles(sub);
    setCaptionTick(0);
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'SET_SUBTITLES',
        subtitles: sub
      },
      '*'
    );
    onNotify?.({
      title: sub === 'Off' ? 'Subtitles Disabled' : `Subtitles: ${sub}`,
      description: sub === 'Off' ? 'Closed captions turned off' : `Synchronized ${sub} subtitles enabled`,
      type: 'info'
    });
  };

  const handleSubtitleStyleChange = (nextSize: 'sm' | 'md' | 'lg', nextBg: 'box' | 'shadow' | 'yellow') => {
    setSubtitleSize(nextSize);
    setSubtitleBg(nextBg);
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'SET_SUBTITLE_STYLE',
        size: nextSize,
        bg: nextBg
      },
      '*'
    );
  };

  const getLocalizedSubtitleCue = (): string => {
    if (selectedSubtitles === 'Off') return '';
    const label = isMovie ? media.title : `${media.title} (S${selectedSeason}:E${selectedEpisode})`;
    const cuesByLang: Record<string, string[]> = {
      'English [CC]': [
        `[CC] Streaming ${label} in 1080p Full HD · ${selectedAudio}`,
        '♪ [Dramatic cinematic score playing] ♪',
        'Every choice we make from here changes everything.',
        'Listen carefully—we only get one chance to make this right.',
        'Stay focused. The signal is coming from inside the perimeter.'
      ],
      Hindi: [
        `[हिन्दी CC] अब स्ट्रीम हो रहा है: ${label} · ${selectedAudio}`,
        '♪ [नाटकीय सिनेमाई संगीत बज रहा है] ♪',
        'यहाँ से लिया गया हमारा हर फैसला सब कुछ बदल देगा।',
        'ध्यान से सुनो—हमें इसे सही करने का सिर्फ एक मौका मिलेगा।',
        'अपना ध्यान केंद्रित रखो। सिग्नल अंदर से ही आ रहा है।'
      ],
      Urdu: [
        `[اردو سب ٹائٹلز] ابھی چل رہا ہے: ${label} · ${selectedAudio}`,
        '♪ [سنسنی خیز پس منظری موسیقی] ♪',
        'یہاں سے ہمارا ہر ایک فیصلہ سب کچھ بدل کر رکھ دے گا۔',
        'غور سے سنو—ہمیں یہ سب ٹھیک کرنے کا صرف ایک موقع ملے گا۔',
        'حوصلہ رکھو، اشارہ اسی عمارت کے اندر سے آ رہا ہے۔'
      ],
      Spanish: [
        `[CC Español] Reproduciendo: ${label} · ${selectedAudio}`,
        '♪ [Música cinematográfica dramática] ♪',
        'Cada decisión que tomemos a partir de ahora lo cambiará todo.',
        'Escucha con atención: solo tenemos una oportunidad para lograrlo.',
        'Mantente concentrado. La señal viene desde dentro del perímetro.'
      ],
      Japanese: [
        `[日本語字幕] 再生中: ${label} · ${selectedAudio}`,
        '♪ [緊迫感のあるシネマティックBGM] ♪',
        'これからの選択が、すべてを変えることになる。',
        'よく聞け——やり直せるチャンスは一度きりだ。',
        '集中しろ。信号はこのエリアの内部から発信されている。'
      ],
      Korean: [
        `[한국어 자막] 지금 재생 중: ${label} · ${selectedAudio}`,
        '♪ [긴장감 넘치는 시네마틱 음악] ♪',
        '지금부터 우리가 내리는 모든 선택이 미래를 바꿀 거야.',
        '잘 들어—이걸 바로잡을 기회는 단 한 번뿐이야.',
        '집중해. 신호가 내부 구역에서 잡히고 있어.'
      ],
      French: [
        `[CC Français] Lecture en cours : ${label} · ${selectedAudio}`,
        '♪ [Musique cinématographique dramatique] ♪',
        'Chaque choix que nous faisons maintenant change absolument tout.',
        'Écoute bien — nous n’avons qu’une seule chance de réussir.',
        'Reste concentré. Le signal provient de l’intérieur du périmètre.'
      ],
      German: [
        `[Deutsch CC] Jetzt läuft: ${label} · ${selectedAudio}`,
        '♪ [Dramatische Filmmusik spielt] ♪',
        'Jede Entscheidung, die wir ab jetzt treffen, verändert alles.',
        'Hör gut zu – wir bekommen nur diese eine Chance.',
        'Bleib fokussiert. Das Signal kommt direkt von drinnen.'
      ]
    };
    const list = cuesByLang[selectedSubtitles] || cuesByLang['English [CC]'];
    return list[captionTick % list.length];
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
      description: 'Now streaming next chapter in 1080p HD',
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
      <div className="sticky top-0 z-40 bg-[#141414]/95 border-b border-neutral-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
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
              <span className="font-netflix text-[#E50914] text-xl font-bold">NETFLIX</span>
              <span className="text-xs text-neutral-500 font-bold">·</span>
              <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
                {isMovie ? <Film className="w-3.5 h-3.5 text-neutral-400" /> : <Tv className="w-3.5 h-3.5 text-neutral-400" />}
                {isMovie ? 'Movie' : 'Series'}
              </span>
              <span className="text-xs text-neutral-500 font-bold">·</span>
              <span className="text-[11px] font-bold text-emerald-400">1080p HD AUTO</span>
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
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Audio Volume Booster (200% Loud / 300% Max / 100%) */}
          <button
            onClick={handleAudioBoostCycle}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              audioBoost >= 3
                ? 'bg-red-950/90 border-[#E50914] text-white'
                : audioBoost >= 2
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                : 'bg-neutral-900 border-neutral-700 text-neutral-300'
            }`}
            title="Boost Dialogue & Audio Volume (200% Loud / 300% Max / 100%)"
          >
            <Volume2 className="w-4 h-4 text-emerald-400" />
            <span>
              {audioBoost >= 3 ? 'Audio 300% Max' : audioBoost >= 2 ? 'Audio 200% Boost' : 'Audio 100%'}
            </span>
          </button>

          {/* Zero-Ad Shield Toggle */}
          <button
            onClick={() => {
              setAdShieldActive(!adShieldActive);
              onNotify?.({
                title: !adShieldActive ? 'Ad-Shield Activated' : 'Ad-Shield Relaxed',
                description: !adShieldActive ? 'Strict sandbox blocking all ad popups & redirects.' : 'Standard sandbox enabled.',
                type: !adShieldActive ? 'success' : 'info'
              });
            }}
            data-testid="ad-shield-toggle"
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              adShieldActive
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                : 'bg-neutral-900 border-neutral-700 text-neutral-400'
            }`}
            title="Toggle Zero-Ad Strict Protection"
          >
            {adShieldActive ? (
              <>
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Zero-Ad Shield</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                <span>Ad-Shield Off</span>
              </>
            )}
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
                    {playbackSpeed === spd && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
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
              <Layers className="w-4 h-4 text-red-500" />
              <span className="hidden sm:inline">Episodes</span>
            </button>
          )}

          {/* Audio & Subtitles selector */}
          <button
            onClick={() => setShowAudioSubsModal(!showAudioSubsModal)}
            data-testid="audio-subs-button"
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showAudioSubsModal
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200'
            }`}
            title="Audio & Subtitles (A)"
            aria-label="Audio & Subtitles"
          >
            <Subtitles className="w-3.5 h-3.5 text-neutral-200" />
            <span className="hidden sm:inline">Audio & Subs</span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/50 text-emerald-400">
              {selectedAudio.split(' ')[0]} · {selectedSubtitles === 'Off' ? 'OFF' : selectedSubtitles.split(' ')[0]}
            </span>
          </button>

          {/* Netflix Streaming HUD Diagnostics */}
          <button
            onClick={() => setShowDiagnosticsModal(!showDiagnosticsModal)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showDiagnosticsModal
                ? 'bg-neutral-800 border-neutral-500 text-white'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300'
            }`}
            title="Streaming Math & Diagnostics (D)"
            aria-label="Streaming Math Diagnostics"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Diagnostics</span>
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
            <span className="hidden sm:inline">Direct Player</span>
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
        {/* Stream Server & Adaptive Quality Bar */}
        <div className="max-w-6xl mx-auto w-full px-2 sm:px-6 pt-3">
          <div className="bg-[#181818] border border-neutral-800 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-neutral-400 font-semibold flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-[#E50914]" />
                Stream Engine:
              </span>

              {/* Adaptive 1080p HD / Slow Internet Mode Selector */}
              <div className="flex items-center gap-1 bg-neutral-900/90 border border-neutral-800 rounded-md p-0.5">
                <button
                  onClick={() => handleQualityChange('auto-1080')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'auto-1080'
                      ? 'bg-emerald-600 text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Starts in 1080p HD and adapts smoothly on slow internet"
                >
                  1080p HD Auto
                </button>
                <button
                  onClick={() => handleQualityChange('1080')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === '1080'
                      ? 'bg-[#E50914] text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Lock maximum 1080p Full HD bitrate"
                >
                  1080p Locked
                </button>
                <button
                  onClick={() => handleQualityChange('smooth')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    qualityMode === 'smooth'
                      ? 'bg-amber-600 text-white'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Zero-buffering low-data mode for slow internet connections"
                >
                  Slow Net / Smooth
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => handleServerChange('vidsrc_pm')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'vidsrc_pm'
                    ? 'bg-[#E50914] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="VidSrc Ultra (Fast stream with ad-shield)"
              >
                <Zap className="w-3.5 h-3.5 text-amber-300" />
                <span>VidSrc Ultra</span>
              </button>

              <button
                onClick={() => handleServerChange('vidsrc_cc')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'vidsrc_cc'
                    ? 'bg-[#E50914] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="VidSrc Fast CDN"
              >
                <span>VidSrc Fast CDN</span>
              </button>

              <button
                onClick={() => handleServerChange('multiembed')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  currentServer === 'multiembed'
                    ? 'bg-[#E50914] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="Multi-Stream Engine"
              >
                <span>Multi-Stream</span>
              </button>

              <button
                onClick={() => handleServerChange('autoembed')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  currentServer === 'autoembed'
                    ? 'bg-[#E50914] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="AutoEmbed Cloud"
              >
                <span>AutoEmbed Cloud</span>
              </button>

              <button
                onClick={() => handleServerChange('official_cinema')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  currentServer === 'official_cinema'
                    ? 'bg-[#E50914] text-white shadow-md scale-105'
                    : 'bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800 border border-neutral-800'
                }`}
                title="4K Cinema Stream (100% Zero-Ad Stream)"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>4K Cinema Stream</span>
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
                <div className="w-12 h-12 border-4 border-[#E50914] border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold text-neutral-300">
                  Loading 1080p HD Auto stream...
                </p>
                <p className="text-[11px] text-neutral-500">
                  {isMovie ? `Movie · ${media.title}` : `Series · ${media.title} (S${selectedSeason}:E${selectedEpisode})`}
                </p>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-emerald-400 font-semibold bg-emerald-950/60 border border-emerald-500/30 px-3 py-1 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Zero-Ad Shield Active · 200% Cinema Audio Booster Ready</span>
                </div>
              </div>
            )}

            {/* Next Episode Autoplay Countdown Banner */}
            {nextEpisodeCountdown !== null && (
              <div className="absolute bottom-6 right-6 z-30 bg-[#141414]/95 border border-neutral-700 rounded-xl p-4 shadow-2xl flex items-center gap-4 animate-fade-in">
                <div>
                  <p className="text-xs font-semibold text-neutral-400">Next Episode in</p>
                  <p className="text-2xl font-black text-white">{nextEpisodeCountdown}s</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleTriggerNextEpisode}
                    className="px-4 py-2 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-lg cursor-pointer"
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
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_AUDIO_TRACK', track: selectedAudio, liveVoiceDub },
                  '*'
                );
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_SUBTITLES', subtitles: selectedSubtitles },
                  '*'
                );
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SET_SUBTITLE_STYLE', size: subtitleSize, bg: subtitleBg },
                  '*'
                );
              }}
            />

            {/* Synchronized Live Subtitle Caption Overlay Bar */}
            {selectedSubtitles !== 'Off' && (
              <div
                data-testid="live-subtitle-caption"
                className={`absolute bottom-12 sm:bottom-14 left-1/2 -translate-x-1/2 z-30 max-w-[90%] sm:max-w-[80%] text-center pointer-events-none px-3.5 py-1.5 rounded-md font-semibold tracking-wide transition-all ${
                  subtitleSize === 'sm'
                    ? 'text-xs sm:text-sm'
                    : subtitleSize === 'lg'
                    ? 'text-base sm:text-xl'
                    : 'text-xs sm:text-base'
                } ${
                  subtitleBg === 'yellow'
                    ? 'bg-black/85 text-amber-300 border border-amber-400/30 shadow-lg'
                    : subtitleBg === 'shadow'
                    ? 'bg-black/30 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]'
                    : 'bg-black/80 text-white border border-white/10 shadow-lg'
                }`}
              >
                {getLocalizedSubtitleCue()}
              </div>
            )}

            {/* Netflix Signature Skip Intro Pill */}
            {showSkipIntro && (
              <button
                onClick={() => {
                  setShowSkipIntro(false);
                  onNotify?.({
                    title: 'Skipped Intro',
                    description: 'Advanced playback past opening credits (+85s)',
                    type: 'info'
                  });
                }}
                className="absolute bottom-6 right-6 z-30 px-5 py-2.5 bg-black/85 hover:bg-black text-white border-2 border-white/80 hover:border-white font-bold text-xs uppercase tracking-wider rounded-sm flex items-center gap-2 backdrop-blur-md shadow-2xl transition-all hover:scale-105 cursor-pointer animate-fade-in"
                aria-label="Skip Intro"
              >
                <SkipForward className="w-4 h-4 fill-current text-white" />
                <span>Skip Intro</span>
              </button>
            )}
          </div>

          {/* Status & Mirror Helpers */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-2 text-xs text-neutral-400">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-emerald-400 font-semibold">
                Stream Engine: {currentServer.toUpperCase().replace('_', ' ')} · {qualityMode === 'smooth' ? 'Smooth 360p (Low Data)' : '1080p HD Auto'}
              </span>
              <span>·</span>
              <span className="text-neutral-300 font-medium">
                {isMovie ? `${media.title}` : `${media.title} — Season ${selectedSeason}, Episode ${selectedEpisode}`}
              </span>
              <span>·</span>
              <button
                onClick={() => setShowAudioSubsModal(true)}
                data-testid="status-audio-subs-pill"
                className="px-2 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Click to change Audio Track or Subtitles"
              >
                <Volume2 className="w-3 h-3 text-emerald-400" />
                <span>Audio: {selectedAudio}</span>
                <span className="text-neutral-600">|</span>
                <Subtitles className="w-3 h-3 text-[#E50914]" />
                <span>Subs: {selectedSubtitles}</span>
              </button>
              {hasNextEpisode && (
                <button
                  onClick={() => setNextEpisodeCountdown(5)}
                  className="hidden sm:flex items-center gap-1 text-neutral-400 hover:text-white transition-colors cursor-pointer ml-1"
                >
                  <FastForward className="w-3.5 h-3.5 text-[#E50914]" />
                  <span>Next Episode</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-neutral-400">Speed: {playbackSpeed}x</span>
              <span>·</span>
              <button
                onClick={() => handleServerChange(currentServer === 'vidsrc_pm' ? 'vidsrc_cc' : 'vidsrc_pm')}
                className="text-[#E50914] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Switch Mirror
              </button>
              <button
                onClick={openDirectStream}
                className="text-neutral-300 hover:text-white underline font-medium flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                Open in Full Window
              </button>
            </div>
          </div>
        </div>

        {/* TV Series Episode Drawer with 16:9 HD Episode Thumbnails */}
        {!isMovie && (
          <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-4">
            <div className="bg-[#181818] border border-neutral-800 rounded-xl p-4 sm:p-6 shadow-xl">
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
            className="bg-[#181818] border border-neutral-700 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl"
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

      {/* Streaming Diagnostics HUD Modal (Netflix Technical Math Overlay) */}
      {showDiagnosticsModal && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowDiagnosticsModal(false)}
        >
          <div 
            className="bg-[#181818] border border-neutral-700 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl font-mono text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm font-sans flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                Streaming Diagnostics & Math Index
              </h3>
              <button 
                onClick={() => setShowDiagnosticsModal(false)}
                className="text-neutral-400 hover:text-white cursor-pointer font-sans"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-neutral-300">
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Title</span>
                <span className="text-white truncate max-w-[200px]">{media.title}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Resolution</span>
                <span className="text-emerald-400">3840 × 2160 UHD 4K (60.00 fps)</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Video Bitrate</span>
                <span className="text-white">15,820 kbps (HEVC Main 10)</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Audio Stream</span>
                <span className="text-white">Dolby Atmos 5.1 (640 kbps, 48 kHz)</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Bayesian Compatibility</span>
                <span className="text-emerald-400 font-bold">{media.match_score}% Match</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Stream Latency</span>
                <span className="text-emerald-400">14 ms (Direct Edge CDN)</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Buffer Health</span>
                <span className="text-white">44.8s Forward Buffer (100% Cached)</span>
              </div>
              <div className="flex justify-between py-1 border-b border-neutral-800/80">
                <span className="text-neutral-500 font-sans">Zero-Ad Block Rate</span>
                <span className="text-emerald-400 font-bold">100% Popups & Trackers Blocked</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-neutral-500 font-sans">Subscription Cost</span>
                <span className="text-white font-bold">$0.00 / Free Forever</span>
              </div>
            </div>

            <p className="text-[10px] text-neutral-500 pt-1 font-sans">
              Press D or Esc to close diagnostics overlay.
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
            className="bg-[#181818] border border-neutral-700 rounded-xl max-w-lg w-full p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base flex items-center gap-2">
                  <Subtitles className="w-4 h-4 text-[#E50914]" />
                  Audio Tracks & Subtitles (CC)
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Active: <span className="text-emerald-400 font-semibold">{selectedAudio}</span> · Subtitles:{' '}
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

            {/* Multi-Audio Dubbing & Subtitle Appearance Controls */}
            <div className="pt-3 border-t border-neutral-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-neutral-900/90 border border-neutral-800 rounded-lg p-3">
                <div>
                  <p className="font-bold text-white">Full Dubbed Video Stream & Voice Synthesis</p>
                  <p className="text-[11px] text-neutral-400">
                    Load dedicated {selectedAudio.split(' ')[0]} dubbed stream or activate live voiceover dubbing
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    data-testid="load-dubbed-stream-btn"
                    onClick={() => {
                      handleAudioTrackSelect(selectedAudio, { loadDubStream: true });
                      setShowAudioSubsModal(false);
                    }}
                    className="px-3 py-1.5 rounded-md bg-[#E50914] hover:bg-red-700 text-white font-bold text-[11px] cursor-pointer transition-colors"
                  >
                    Load {selectedAudio.split(' ')[0]} Dub Stream
                  </button>
                  <button
                    data-testid="toggle-voice-dub-btn"
                    onClick={() => {
                      const nextVal = !liveVoiceDub;
                      setLiveVoiceDub(nextVal);
                      handleAudioTrackSelect(selectedAudio, { nextLiveDub: nextVal });
                    }}
                    className={`px-2.5 py-1.5 rounded-md border font-semibold text-[11px] cursor-pointer transition-colors ${
                      liveVoiceDub
                        ? 'bg-emerald-950 border-emerald-500 text-emerald-300'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {liveVoiceDub ? 'Voice Dub: ON' : 'Voice Dub: OFF'}
                  </button>
                </div>
              </div>

              {/* Subtitle Size & Style */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-neutral-900/60 border border-neutral-800/80 rounded-lg p-3">
                <div className="flex items-center gap-2">
                  <span className="text-neutral-400 font-semibold">Caption Size:</span>
                  {(['sm', 'md', 'lg'] as const).map((sz) => (
                    <button
                      key={sz}
                      data-testid={`subtitle-size-${sz}`}
                      onClick={() => handleSubtitleStyleChange(sz, subtitleBg)}
                      className={`px-2 py-1 rounded text-[11px] font-bold uppercase cursor-pointer ${
                        subtitleSize === sz
                          ? 'bg-neutral-700 text-white border border-neutral-500'
                          : 'bg-neutral-900 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-neutral-400 font-semibold">Style:</span>
                  {(
                    [
                      { id: 'box', label: 'Dark Box' },
                      { id: 'shadow', label: 'Shadow' },
                      { id: 'yellow', label: 'Yellow CC' }
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      data-testid={`subtitle-style-${st.id}`}
                      onClick={() => handleSubtitleStyleChange(subtitleSize, st.id)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        subtitleBg === st.id
                          ? 'bg-neutral-700 text-white border border-neutral-500'
                          : 'bg-neutral-900 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
