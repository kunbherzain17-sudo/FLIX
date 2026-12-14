import React, { useState, useEffect, useRef, useCallback } from 'react';
import Hls from 'hls.js';
import {
  X,
  Play,
  Pause,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Star,
  FastForward,
  Keyboard,
  Check,
  Info,
  Subtitles,
  Volume2,
  VolumeX,
  Radio,
  Settings,
  Captions,
  RefreshCw,
  Maximize2,
  Languages,
  Search,
  SlidersHorizontal,
  Share2,
  Download,
  Lock,
  Gauge,
  MessageCircle
} from 'lucide-react';
import { MediaItem, Episode, Season } from '../types/media';
import { ShareModal } from './ShareModal';
import {
  buildFallbackSeasons,
  fetchAllSeasonsForMedia,
  fetchSeasonEpisodesOnDemand,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  VERIFIED_CINEMA_BACKDROPS
} from '../utils/mediaEnricher';
import {
  API_PATHS,
  endpointRegistry,
  getBrowserOrigin
} from '../ha/endpointRegistry';
import { haFetchJson } from '../ha/failoverNetwork';
import { pickBestInitialHlsLevel } from '../utils/mediaPlaybackIntegrity';
import { computeAutoQualityFloor, QualitySourceMap } from '../utils/vidqueenEngine';
import {
  buildStreamCacheKey,
  getCachedResolvedStream,
  setCachedResolvedStream,
  prewarmMediaStream
} from '../utils/streamPrewarmer';
import { loadStardustySettings, StardustySettings } from './SettingsModal';
import {
  getResumeTimestampForItem,
  getWatchProgress,
  saveWatchProgress
} from '../utils/watchProgress';
import {
  getShareUnlockState,
  is1080pUnlocked,
  is4KUnlocked,
  isQualityHeightLocked,
  REQUIRED_SHARES_FOR_UNLOCK,
  SHARE_UNLOCK_EVENT,
  ShareUnlockState
} from '../utils/growthAndMonetization';
import { deduplicateDubTracks, SUPPORTED_DUB_LANGUAGES } from '../utils/dubDeduplicator';
import { isComingSoonMedia } from '../utils/catalogRules';
import {
  DOWNLOAD_QUALITY_OPTIONS,
  DownloadQualityOption,
  OfflineDownloadRecord,
  buildLocalVodM3u8ForBlob,
  buildOfflineRecordKey,
  cancelBackgroundDownload,
  formatDownloadSize,
  startBackgroundDownload,
  subscribeOfflineState
} from '../utils/offlineLibrary';

interface VideoPlayerModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onWatchTrailer?: (media: MediaItem) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
  similarItems?: MediaItem[];
  onSelectMedia?: (media: MediaItem) => void;
  isWatchlisted?: boolean;
  onToggleWatchlist?: (id: number | string) => void;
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
  | 'autoembed'
  | 'vidgold'
  | 'vidrift'
  | 'cinezo'
  | 'vidcine'
  | 'vidmario'
  | 'vidbolt'
  | 'vidora'
  | 'vidlink_pro'
  | 'vidup'
  | 'vsembed'
  | 'vidqueen_auto'
  | 'vidqueen_bloodstone'
  | 'vidqueen_blackhole'
  | 'vidqueen_obsidian'
  | 'vidqueen_garnet'
  | 'vidqueen_ruby'
  | 'vidqueen_jet';

export interface ServerOption {
  id: PlayerServer;
  name: string;
  status: string;
  badge?: string;
  group?: 'vidqueen' | 'primary' | 'backup';
  isMultiLang?: boolean;
  hasSettings?: boolean;
}

export const VIDQUEEN_CORE_SERVERS: ServerOption[] = [
  { id: 'vidqueen_auto', name: 'Auto', status: 'Fastest server, picked for you', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_bloodstone', name: 'Bloodstone', status: 'Tried first', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_blackhole', name: 'Blackhole', status: 'Tried first', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_obsidian', name: 'Obsidian', status: 'Tried first', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_garnet', name: 'Garnet', status: 'Tried first', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_ruby', name: 'Ruby', status: 'Tried first', group: 'vidqueen', isMultiLang: true },
  { id: 'vidqueen_jet', name: 'Jet', status: 'Tried first', group: 'vidqueen', isMultiLang: true }
];

export const VIDQUEEN_PRIMARY_SERVERS: ServerOption[] = [
  { id: 'vidgold', name: 'VidGold', status: 'Best quality', badge: '4K', group: 'primary', isMultiLang: true },
  { id: 'vidrift', name: 'VidRift', status: 'Skip intro, subtitles', group: 'primary', isMultiLang: true },
  { id: 'cinezo', name: 'Cinezo', status: 'Backup server', group: 'primary' },
  { id: 'vidcine', name: 'VidCine', status: 'Classic films', group: 'primary' },
  { id: 'vidmario', name: 'VidMario', status: 'Skip intro', badge: '4K', group: 'primary', isMultiLang: true },
  { id: 'vidbolt', name: 'VidBolt', status: 'Skip intro, multi-audio', group: 'primary', isMultiLang: true },
  { id: 'vidora', name: 'Vidora', status: 'Backup server', group: 'primary' },
  { id: 'vidlink_pro', name: 'Vidlink Pro', status: 'Backup server', group: 'primary' },
  { id: 'vidup', name: 'Vidup', status: 'Backup server', group: 'primary' },
  { id: 'vsembed', name: 'VsEmbed', status: 'Backup server', group: 'primary' }
];

export const LEGACY_BACKUP_SERVERS: ServerOption[] = [
  { id: 'nitro', name: 'Nitro', status: 'Multi-Lang direct HLS', group: 'backup', isMultiLang: true },
  { id: 'mahalala', name: 'Mahalala', status: 'Multi-Lang mirror', group: 'backup', isMultiLang: true },
  { id: 'multibill', name: 'Multi-bill', status: 'Multi-Lang mirror', group: 'backup', isMultiLang: true },
  { id: 'awsply', name: 'AwsPly', status: 'Multi-Lang mirror', group: 'backup', isMultiLang: true },
  { id: 'castvid', name: 'CastVid', status: 'Backup server', group: 'backup' },
  { id: 'stremfx', name: 'StremFx', status: 'Backup server', group: 'backup' },
  { id: 'purewave', name: 'PureWave', status: 'Backup server', group: 'backup' },
  { id: 'citadel', name: 'Citadel', status: 'Backup server', group: 'backup' },
  { id: 'vixo', name: 'Vixo', status: 'Backup server', group: 'backup' },
  { id: 'prvibd', name: 'Prvibd', status: 'Backup server', group: 'backup' },
  { id: 'ophm', name: 'Ophm', status: 'Backup server', group: 'backup' },
  { id: 'vidstpm', name: 'VidStpM', status: 'Backup server', group: 'backup' },
  { id: 'shownitro', name: 'ShowNitro', status: 'Add Febbox cookie', group: 'backup', hasSettings: true },
  { id: 'vidhindi', name: 'VidHindi', status: 'Hindi & Multi-audio', group: 'backup', isMultiLang: true },
  { id: 'videmd', name: 'VidEmd', status: 'Backup server', group: 'backup' },
  { id: 'videmt', name: 'VidEmt', status: 'Backup server', group: 'backup' },
  { id: 'vidfk', name: 'VidFk', status: 'Backup server', group: 'backup' },
  { id: 'vidmv', name: 'VidMv', status: 'Backup server', group: 'backup' },
  { id: 'vidpro', name: 'VidPro', status: 'Backup server', group: 'backup' },
  { id: 'vidbo', name: 'VidBo', status: 'Backup server', group: 'backup' }
];

export const STREAMING_SERVERS: ServerOption[] = [
  ...VIDQUEEN_CORE_SERVERS,
  ...VIDQUEEN_PRIMARY_SERVERS,
  ...LEGACY_BACKUP_SERVERS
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
  autoembed: 'AutoEmbed',
  vidgold: 'VidGold',
  vidrift: 'VidRift',
  cinezo: 'Cinezo',
  vidcine: 'VidCine',
  vidmario: 'VidMario',
  vidbolt: 'VidBolt',
  vidora: 'Vidora',
  vidlink_pro: 'Vidlink Pro',
  vidup: 'Vidup',
  vsembed: 'VsEmbed',
  vidqueen_auto: 'Auto',
  vidqueen_bloodstone: 'Bloodstone',
  vidqueen_blackhole: 'Blackhole',
  vidqueen_obsidian: 'Obsidian',
  vidqueen_garnet: 'Garnet',
  vidqueen_ruby: 'Ruby',
  vidqueen_jet: 'Jet'
};

const AUTO_FAILOVER_ORDER: PlayerServer[] = [
  'vidqueen_auto',
  'vidgold',
  'vidmario',
  'vidbolt',
  'vidrift',
  'vidqueen_bloodstone',
  'vidqueen_blackhole',
  'vidqueen_obsidian',
  'vidqueen_garnet',
  'vidqueen_ruby',
  'vidqueen_jet',
  'cinezo',
  'vidcine',
  'vidora',
  'vidlink_pro',
  'vidup',
  'vsembed',
  'nitro',
  'mahalala',
  'multibill',
  'awsply',
  'stremfx',
  'citadel',
  'vidhindi',
  'castvid',
  'purewave',
  'vidpro'
];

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
  badge: string;
}

interface DecodedResolution {
  width: number;
  height: number;
  label: string;
}

const CANONICAL_QUALITY_TIERS: Array<{ height: number; label: string; badge: string }> = [
  { height: 2160, label: '4K', badge: 'Ultra HD' },
  { height: 1080, label: '1080p', badge: 'Full HD' },
  { height: 720, label: '720p', badge: 'HD' },
  { height: 480, label: '480p', badge: 'SD' },
  { height: 360, label: '360p', badge: 'Low Data' }
];

function inferLevelHeight(level: { height?: number; name?: string; attrs?: { RESOLUTION?: string } }): number {
  if (Number(level?.height) > 0) return Number(level.height);
  const resAttr = String(level?.attrs?.RESOLUTION || '');
  const resMatch = resAttr.match(/x(\d{3,4})/i);
  if (resMatch) return Number(resMatch[1]);
  const nameMatch = String(level?.name || '').match(/(\d{3,4})/);
  if (nameMatch) {
    const n = Number(nameMatch[1]);
    if (n === 380) return 360;
    if (n >= 144 && n <= 4320) return n;
  }
  return 0;
}

function resolveClosestHlsLevel(
  levels: Array<{ height?: number; bitrate?: number; name?: string; attrs?: { RESOLUTION?: string } }>,
  targetHeight: number
): number {
  if (!levels || levels.length === 0) return -1;
  const indexed = levels
    .map((l, index) => ({
      index,
      height: inferLevelHeight(l),
      bitrate: Number(l?.bitrate) || 0
    }))
    .filter((l) => l.height > 0 || levels.length === 1);

  if (indexed.length === 0) return 0;

  // Exact height match (highest bitrate first)
  const exact = indexed
    .filter((l) => (targetHeight >= 2160 ? l.height >= 2160 : l.height === targetHeight))
    .sort((a, b) => b.bitrate - a.bitrate);
  if (exact.length > 0) return exact[0].index;

  const sortedAsc = [...indexed].sort((a, b) => a.height - b.height || a.bitrate - b.bitrate);
  const sortedDesc = [...sortedAsc].reverse();

  // For SD / Low Data (<= 480p), prefer highest variant <= targetHeight, otherwise lowest available
  if (targetHeight <= 480) {
    const capped = sortedDesc.find((l) => l.height > 0 && l.height <= targetHeight);
    return capped ? capped.index : sortedAsc[0].index;
  }

  // For HD / Full HD / 4K (>= 720p), prefer closest height or highest available
  const atOrBelow = sortedDesc.find((l) => l.height > 0 && l.height <= targetHeight);
  if (atOrBelow) return atOrBelow.index;
  return sortedAsc[0].index;
}

function getQualityPresentation(height: number, width = 0): { label: string; badge: string } {
  if (width >= 3840 || height >= 2160) return { label: height >= 4320 ? '8K' : '4K', badge: 'Ultra HD' };
  if (width >= 2560 || height >= 1440) return { label: '1440p', badge: 'QHD' };
  if (width >= 1900 || height >= 1080) return { label: '1080p', badge: 'Full HD' };
  const canonical = CANONICAL_QUALITY_TIERS.find((tier) => tier.height === height);
  if (canonical) return canonical;
  if (height >= 720) return { label: `${height}p`, badge: 'HD' };
  if (height >= 480) return { label: `${height}p`, badge: 'SD' };
  return { label: `${height}p`, badge: 'Low Data' };
}

interface ExternalSubtitleTrack {
  label: string;
  lang: string;
  url: string;
}

export interface DubLanguageTrack {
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

interface PlayerOptions {
  qualities: PlayerQuality[];
  decodedResolution: DecodedResolution | null;
  audioTracks: PlayerTrack[];
  subtitleTracks: PlayerTrack[];
  qualityIndex: number;
  audioIndex: number;
  subtitleIndex: number;
  source: 'hls' | 'mp4';
}

const EMPTY_PLAYER_OPTIONS: PlayerOptions = {
  qualities: [],
  decodedResolution: null,
  audioTracks: [],
  subtitleTracks: [],
  qualityIndex: -1,
  audioIndex: -1,
  subtitleIndex: -1,
  source: 'hls'
};

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  onClose,
  onWatchTrailer,
  onNotify,
  similarItems = [],
  onSelectMedia,
  isWatchlisted = false,
  onToggleWatchlist
}) => {
  const [currentServer, setCurrentServer] = useState<PlayerServer>('nitro');
  const [autoServerSwitch, setAutoServerSwitch] = useState<boolean>(true);
  const [showServerDrawer, setShowServerDrawer] = useState<boolean>(false);
  const [playerOptions, setPlayerOptions] = useState<PlayerOptions>(EMPTY_PLAYER_OPTIONS);
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const [playbackDuration, setPlaybackDuration] = useState<number>(0);
  const [audioBoost, setAudioBoost] = useState<number>(1.0);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isStreamLoading, setIsStreamLoading] = useState<boolean>(true);
  const [loadingStatusText, setLoadingStatusText] = useState<string>('Securing direct HLS stream...');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamLinks, setStreamLinks] = useState<string[]>([]);
  const [activeStreamIndex, setActiveStreamIndex] = useState<number>(0);
  const [externalSubtitles, setExternalSubtitles] = useState<ExternalSubtitleTrack[]>([]);
  const [dubTracks, setDubTracks] = useState<DubLanguageTrack[]>([]);
  const [activeDubId, setActiveDubId] = useState<string | null>(null);
  const [isScanningDubs, setIsScanningDubs] = useState<boolean>(false);
  const [dubSearchQuery, setDubSearchQuery] = useState<string>('');
  const [resolveNonce, setResolveNonce] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showHotkeysModal, setShowHotkeysModal] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [shareUnlockReason, setShareUnlockReason] = useState<string | null>(null);
  const [shareUnlockState, setShareUnlockState] = useState<ShareUnlockState>(() => getShareUnlockState());
  const [showDownloadQualityModal, setShowDownloadQualityModal] = useState<boolean>(false);
  const [offlineRecords, setOfflineRecords] = useState<OfflineDownloadRecord[]>([]);
  const [showTitleInfoModal, setShowTitleInfoModal] = useState<boolean>(false);
  const [showAudioSubsModal, setShowAudioSubsModal] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [showQualityMenu, setShowQualityMenu] = useState<boolean>(false);
  const [selectedQualityHeight, setSelectedQualityHeight] = useState<number | null>(null);
  const [resolvedQualitySources, setResolvedQualitySources] = useState<QualitySourceMap | null>(null);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [resolvedSeasons, setResolvedSeasons] = useState<Season[]>([]);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);
  const [playerAmbientGlow, setPlayerAmbientGlow] = useState<boolean>(
    () => loadStardustySettings().playerAmbientGlow
  );
  const [activeStudioVideoId, setActiveStudioVideoId] = useState<string | null>(null);
  const [isMarkedWatched, setIsMarkedWatched] = useState<boolean>(false);
  const [isDescExpanded, setIsDescExpanded] = useState<boolean>(false);
  const [activeWatchReaction, setActiveWatchReaction] = useState<string | null>(null);
  const [watchCommentDraft, setWatchCommentDraft] = useState<string>('');
  const [watchComments, setWatchComments] = useState<Array<{ id: string; text: string; createdAt: string }>>([]);

  useEffect(() => {
    return subscribeOfflineState((records) => {
      setOfflineRecords(records);
    });
  }, []);

  useEffect(() => {
    setPlayerAmbientGlow(loadStardustySettings().playerAmbientGlow);
    const handleSettingsChange = (event: Event) => {
      const detail = (event as CustomEvent<StardustySettings>).detail;
      if (detail && typeof detail.playerAmbientGlow === 'boolean') {
        setPlayerAmbientGlow(detail.playerAmbientGlow);
        return;
      }
      setPlayerAmbientGlow(loadStardustySettings().playerAmbientGlow);
    };
    const handleStorage = () => {
      setPlayerAmbientGlow(loadStardustySettings().playerAmbientGlow);
      setShareUnlockState(getShareUnlockState());
    };
    const handleShareUnlock = () => {
      const latest = getShareUnlockState();
      setShareUnlockState(latest);
      if (is1080pUnlocked(latest) && hlsRef.current && selectedQualityHeightRef.current === null) {
        hlsRef.current.autoLevelCapping = -1;
      }
    };
    window.addEventListener('stardusty:settings-changed', handleSettingsChange);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(SHARE_UNLOCK_EVENT, handleShareUnlock);
    return () => {
      window.removeEventListener('stardusty:settings-changed', handleSettingsChange);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(SHARE_UNLOCK_EVENT, handleShareUnlock);
    };
  }, [media?.id]);

  useEffect(() => {
    setIsDescExpanded(false);
    setActiveWatchReaction(null);
    setIsMarkedWatched(false);
    setWatchCommentDraft('');
    if (!media) {
      setWatchComments([]);
      return;
    }
    const key = `stardusty_watch_notes_${media.media_type}_${media.id}_s${selectedSeason}_e${selectedEpisode}`;
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      setWatchComments(Array.isArray(parsed) ? parsed : []);
    } catch {
      setWatchComments([]);
    }
  }, [media, selectedSeason, selectedEpisode]);

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const playerModalRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const boostGainNodeRef = useRef<GainNode | null>(null);
  const mediaSourceAttachedRef = useRef<boolean>(false);
  const triedServersRef = useRef<Set<PlayerServer>>(new Set());
  const pendingResumeTimeRef = useRef<number>(0);
  const playbackTimeRef = useRef<number>(0);
  const playbackDurationRef = useRef<number>(0);
  const lastSavedProgressTimeRef = useRef<number>(0);
  const preferredDubLangRef = useRef<string | null>(null);
  const pendingAudioTrackIndexRef = useRef<number | null>(null);
  const hasBufferedMediaRef = useRef<boolean>(false);
  const selectedQualityHeightRef = useRef<number | null>(null);
  const activeMediaItemKeyRef = useRef<string>('');

  const flushWatchProgress = useCallback(
    (completedOverride?: boolean) => {
      if (!media || media.isLive || media.category === 'livetv') return;
      const video = videoRef.current;
      const liveTime = Number.isFinite(video?.currentTime) ? Number(video!.currentTime) : 0;
      const currentTime = Math.max(liveTime, playbackTimeRef.current);
      const duration =
        Number.isFinite(video?.duration) && (video?.duration || 0) > 0
          ? Number(video!.duration)
          : playbackDurationRef.current;
      if (!completedOverride && currentTime < 1) return;
      saveWatchProgress({
        item: media,
        currentTime,
        duration,
        season: media.media_type === 'tv' ? selectedSeason : undefined,
        episode: media.media_type === 'tv' ? selectedEpisode : undefined,
        completed: completedOverride
      });
      lastSavedProgressTimeRef.current = currentTime;
    },
    [media, selectedSeason, selectedEpisode]
  );

  const handleClosePlayer = useCallback(() => {
    flushWatchProgress();
    setShowDownloadQualityModal(false);
    onClose();
  }, [flushWatchProgress, onClose]);

  useEffect(() => {
    if (!media) return;
    const onPageHide = () => flushWatchProgress();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      flushWatchProgress();
    };
  }, [media, flushWatchProgress]);

  const captureResumeTimestamp = useCallback((): number => {
    const livePos = videoRef.current?.currentTime;
    const validLive = typeof livePos === 'number' && Number.isFinite(livePos) && livePos > 0 ? livePos : 0;
    const best = Math.max(validLive, playbackTimeRef.current, pendingResumeTimeRef.current);
    return Number.isFinite(best) && best > 0.25 ? best : 0;
  }, []);

  const applyPendingResumeSeek = useCallback((video: HTMLVideoElement | null): boolean => {
    if (!video) return false;
    const target = pendingResumeTimeRef.current;
    if (!(target > 0.25)) return false;
    const dur = video.duration;
    if (!Number.isFinite(dur) || dur <= 0) return false;

    const maxSeek = dur > 2 ? dur - 1.5 : Math.max(0, dur * 0.9);
    const clamped = Math.max(0, Math.min(target, maxSeek));
    try {
      video.currentTime = clamped;
    } catch {
      return false;
    }
    playbackTimeRef.current = clamped;
    setPlaybackTime(clamped);
    pendingResumeTimeRef.current = 0;
    return true;
  }, []);

  const normalizeServerId = (srv: PlayerServer): PlayerServer => {
    if (srv === 'vidsrc_pm' || srv === 'vidsrc_xyz') return 'nitro';
    if (srv === 'vidsrc_cc') return 'stremfx';
    if (srv === 'multiembed') return 'multibill';
    if (srv === 'autoembed') return 'castvid';
    return srv;
  };

  // Sync player options cleanly from the active Hls instance and native tracks
  const syncPlayerOptions = useCallback(() => {
    const hls = hlsRef.current;
    const video = videoRef.current;
    if (!video) return;

    const qualities: PlayerQuality[] = [];
    let audioTracks: PlayerTrack[] = [];
    let subtitleTracks: PlayerTrack[] = [];
    const decodedHeight = Math.round(video.videoHeight);
    const decodedWidth = Math.round(video.videoWidth);
    const decodedResolution =
      decodedWidth > 0 && decodedHeight > 0
        ? { width: decodedWidth, height: decodedHeight, label: getQualityPresentation(decodedHeight, decodedWidth).label }
        : null;

    const bestByHeight = new Map<number, { index: number; height: number; bitrate: number }>();
    if (hls) {
      (hls.levels || []).forEach((level, index) => {
        const height = inferLevelHeight(level);
        if (!height) return;
        const existing = bestByHeight.get(height);
        const bitrate = Number(level.bitrate) || 0;
        if (!existing || bitrate > existing.bitrate) {
          bestByHeight.set(height, { index, height, bitrate });
        }
      });

      Array.from(bestByHeight.values())
        .sort((a, b) => b.height - a.height)
        .forEach(({ index, height }) => {
          qualities.push({
            index,
            height,
            ...getQualityPresentation(height)
          });
        });

      audioTracks = (hls.audioTracks || []).map((track, index) => ({
        index,
        label: String(track.name || track.lang || `Audio ${index + 1}`),
        language: String(track.lang || ''),
        isOriginal: Boolean(track.default)
      }));

      subtitleTracks = (hls.subtitleTracks || []).map((track, index) => ({
        index,
        label: String(track.name || track.lang || `Subtitles ${index + 1}`),
        language: String(track.lang || '')
      }));
    }

    if (subtitleTracks.length === 0 && video.textTracks && video.textTracks.length > 0) {
      for (let i = 0; i < video.textTracks.length; i++) {
        const t = video.textTracks[i];
        if (!t || t.kind === 'metadata') continue;
        const label = String(t.label || t.language || '');
        if (!label) continue;
        subtitleTracks.push({
          index: i,
          label,
          language: String(t.language || '')
        });
      }
    }

    let activeSubIndex = hls ? hls.subtitleTrack : -1;
    if (activeSubIndex < 0 && video.textTracks) {
      for (let i = 0; i < video.textTracks.length; i++) {
        if (video.textTracks[i]?.mode === 'showing') {
          activeSubIndex = i;
          break;
        }
      }
    }

    const activeSrc = streamLinks[activeStreamIndex] || '';
    const isMp4Source =
      endpointRegistry.extractPath(activeSrc).startsWith(API_PATHS.mp4Proxy) ||
      /\.mp4(?:$|[?#&%])/i.test(activeSrc);
    setPlayerOptions({
      qualities,
      decodedResolution,
      audioTracks,
      subtitleTracks,
      qualityIndex: hls ? hls.currentLevel : -1,
      audioIndex: hls ? hls.audioTrack : -1,
      subtitleIndex: activeSubIndex,
      source: isMp4Source ? 'mp4' : 'hls'
    });
  }, [streamLinks, activeStreamIndex]);

  // Sync external WebVTT <track> elements immediately as they attach to <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onTrackChange = () => syncPlayerOptions();
    video.addEventListener('loadedmetadata', onTrackChange);
    video.addEventListener('loadeddata', onTrackChange);
    video.addEventListener('resize', onTrackChange);
    video.textTracks?.addEventListener?.('addtrack', onTrackChange);
    syncPlayerOptions();
    return () => {
      video.removeEventListener('loadedmetadata', onTrackChange);
      video.removeEventListener('loadeddata', onTrackChange);
      video.removeEventListener('resize', onTrackChange);
      video.textTracks?.removeEventListener?.('addtrack', onTrackChange);
    };
  }, [externalSubtitles, syncPlayerOptions]);

  // Reset state cleanly only when opening a genuinely different media item
  useEffect(() => {
    if (!media) return;
    const nextMediaKey = `${media.media_type}:${media.id}:${media.tmdbId}`;
    activeMediaItemKeyRef.current = nextMediaKey;
    triedServersRef.current = new Set();
    lastSavedProgressTimeRef.current = 0;
    playbackDurationRef.current = 0;
    const savedProgress = !media.isLive ? getWatchProgress(media.media_type, media.id) : null;
    const isKoreanOnOpen = media.category === 'kdrama' || media.original_language === 'ko';
    preferredDubLangRef.current = isKoreanOnOpen ? 'ko' : null;
    pendingAudioTrackIndexRef.current = null;
    hasBufferedMediaRef.current = false;
    selectedQualityHeightRef.current = null;
    setSelectedQualityHeight(null);
    setResolvedQualitySources(null);
    setShareUnlockReason(null);
    setShareUnlockState(getShareUnlockState());
    setShowQualityMenu(false);
    setShowSettingsMenu(false);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setExternalSubtitles([]);
    setDubTracks([]);
    setActiveDubId(null);
    setIsScanningDubs(false);
    setDubSearchQuery('');
    setStreamError(null);
    setPlaybackDuration(0);
    const isOfflineOpen = Boolean(media.isOffline || media.video_url?.startsWith('blob:'));
    setIsStreamLoading(!isOfflineOpen);
    setLoadingStatusText(
      isOfflineOpen ? 'Playing Offline Download' : 'Securing direct HLS stream...'
    );
    setIsPlaying(true);
    setNextEpisodeCountdown(null);

    const initialSeasons =
      media.seasons && media.seasons.length > 0 && media.seasons.some((s) => s.episodes.length > 1)
        ? media.seasons
        : media.media_type === 'tv' && !media.isLive && !isOfflineOpen
          ? buildFallbackSeasons(media)
          : media.seasons || [];

    let targetSeasonNum = media.initialSeason || (savedProgress && !savedProgress.completed ? savedProgress.season : undefined) || 1;
    let targetEpisodeNum = media.initialEpisode || (savedProgress && !savedProgress.completed ? savedProgress.episode : undefined) || 1;

    if (initialSeasons.length > 0) {
      setResolvedSeasons(initialSeasons);
      if (!media.initialSeason && (!savedProgress || savedProgress.completed || !savedProgress.season)) {
        targetSeasonNum = initialSeasons[0].season_number;
      }
      const targetSeason =
        initialSeasons.find((s) => s.season_number === targetSeasonNum) || initialSeasons[0];
      targetSeasonNum = targetSeason.season_number;
      setSelectedSeason(targetSeasonNum);
      if (!media.initialEpisode && (!savedProgress || savedProgress.completed || !savedProgress.episode)) {
        targetEpisodeNum = targetSeason.episodes[0]?.episode_number || 1;
      }
      setSelectedEpisode(targetEpisodeNum);
    } else {
      setResolvedSeasons([]);
      setSelectedSeason(targetSeasonNum);
      setSelectedEpisode(targetEpisodeNum);
    }

    const resumeSec = !media.isLive
      ? getResumeTimestampForItem(media, targetSeasonNum, targetEpisodeNum)
      : 0;
    pendingResumeTimeRef.current = resumeSec;
    playbackTimeRef.current = resumeSec;
    setPlaybackTime(resumeSec);
    if (resumeSec >= 1) {
      lastSavedProgressTimeRef.current = resumeSec;
    }

    if (media.media_type === 'tv' && !media.isLive && !isOfflineOpen) {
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
      return () => {
        cancelled = true;
      };
    }
    setIsLoadingSeasons(false);
  }, [media]);

  // Automatic failover across servers whenever a server returns no playable direct stream or all mirrors fail
  const triggerAutoServerFailover = useCallback(
    (reason: string) => {
      if (media?.isOffline || media?.video_url?.startsWith('blob:')) {
        setIsStreamLoading(false);
        setStreamError('Unable to play this offline video in the browser.');
        return;
      }
      const normalized = normalizeServerId(currentServer);
      triedServersRef.current.add(normalized);

      if (!autoServerSwitch || triedServersRef.current.size >= 12) {
        setIsStreamLoading(false);
        setStreamError(reason);
        return;
      }

      const nextServer = AUTO_FAILOVER_ORDER.find((srv) => !triedServersRef.current.has(srv));
      if (!nextServer) {
        setIsStreamLoading(false);
        setStreamError(reason);
        return;
      }

      const resumePos = captureResumeTimestamp();
      if (resumePos > 0.25) {
        pendingResumeTimeRef.current = resumePos;
        playbackTimeRef.current = resumePos;
        setPlaybackTime(resumePos);
      }

      const nextLabel = SERVER_LABELS[nextServer] || nextServer;
      setLoadingStatusText(`Auto-switching to ${nextLabel}...`);
      setStreamError(null);
      setIsStreamLoading(true);
      setStreamLinks([]);
      setActiveStreamIndex(0);
      setCurrentServer(nextServer);

      onNotify?.({
        title: `Auto-switching to ${nextLabel}`,
        description: reason,
        type: 'info'
      });
    },
    [autoServerSwitch, captureResumeTimestamp, currentServer, onNotify]
  );

  // Resolve direct .m3u8 / .mp4 streams (or instant offline blob playback)
  useEffect(() => {
    if (!media) return;
    setActiveStudioVideoId(null);
    if (media.isOffline && media.video_url) {
      setIsStreamLoading(false);
      setStreamError(null);
      setDubTracks([]);
      setActiveDubId(null);
      setIsScanningDubs(false);
      setExternalSubtitles([]);
      setResolvedQualitySources(null);
      setLoadingStatusText('Playing Offline Download');
      setStreamLinks([media.video_url]);
      setActiveStreamIndex(0);
      return;
    }
    const isMovie = media.media_type === 'movie';
    const hasRealImdbId = Boolean(
      media.imdbId &&
        /^tt\d{6,10}$/.test(media.imdbId) &&
        media.imdbId !== `tt${media.tmdbId}` &&
        !/^tt9\d{7,}$/.test(media.imdbId)
    );
    const hasRealTmdbId = Boolean(media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000);

    const controller = new AbortController();
    setIsStreamLoading(true);
    setStreamError(null);
    setDubTracks([]);
    setActiveDubId(null);
    setIsScanningDubs(false);
    const activeLabel = SERVER_LABELS[currentServer] || currentServer;
    setLoadingStatusText(`Connecting to ${activeLabel} (Direct HLS)...`);

    const params = new URLSearchParams({
      type: isMovie ? 'movie' : 'tv',
      imdbId: hasRealImdbId ? String(media.imdbId) : '',
      tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
      season: String(selectedSeason),
      episode: String(selectedEpisode),
      title: media.title,
      category: media.category || '',
      server: currentServer,
      isLive: media.isLive ? '1' : '',
      comingSoon: isComingSoonMedia(media) ? '1' : '0',
      streamUrls: (media.liveStreamUrls || []).join('|')
    });

    const clientCacheKey =
      !media.isLive && media.category !== 'livetv'
        ? buildStreamCacheKey(media, selectedSeason, selectedEpisode, currentServer)
        : '';
    const cachedClientPayload =
      clientCacheKey && resolveNonce === 0 ? getCachedResolvedStream(clientCacheKey) : null;

    const resolvePromise = cachedClientPayload
      ? Promise.resolve(cachedClientPayload)
      : haFetchJson<any>(
          endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${params.toString()}`),
          {
            signal: controller.signal,
            timeoutMs: 20000
          }
        ).then((payload) => {
          if (clientCacheKey && payload && Array.isArray(payload.proxiedStreams) && payload.proxiedStreams.length > 0) {
            setCachedResolvedStream(clientCacheKey, payload);
          }
          return payload;
        });

    resolvePromise
      .then((data) => {
        if (controller.signal.aborted) return;
        const resolvedUrls: string[] = Array.isArray(data?.proxiedStreams)
          ? data.proxiedStreams
              .filter((u: unknown): u is string => typeof u === 'string' && u.length > 0)
              .map((u: string) => endpointRegistry.resolveMediaAssetUrl(u))
          : [];
        const rawQualSources = data?.qualitySources as QualitySourceMap | undefined;
        if (rawQualSources && Array.isArray(rawQualSources.availableHeights)) {
          const resolveOpt = (u?: string) => (u ? endpointRegistry.resolveMediaAssetUrl(u) : undefined);
          setResolvedQualitySources({
            auto: resolveOpt(rawQualSources.auto),
            '2160': resolveOpt(rawQualSources['2160']),
            '1080': resolveOpt(rawQualSources['1080']),
            '720': resolveOpt(rawQualSources['720']),
            '480': resolveOpt(rawQualSources['480']),
            availableHeights: rawQualSources.availableHeights
          });
        } else {
          setResolvedQualitySources(null);
        }
        const subs: ExternalSubtitleTrack[] = Array.isArray(data?.subtitles)
          ? data.subtitles.map((s: ExternalSubtitleTrack) => ({
              ...s,
              url: endpointRegistry.resolveMediaAssetUrl(s.url)
            }))
          : [];
        const initialDubs: DubLanguageTrack[] = Array.isArray(data?.dubTracks)
          ? deduplicateDubTracks(
              data.dubTracks.map((d: DubLanguageTrack) => ({
                ...d,
                streamUrl: d.streamUrl ? endpointRegistry.resolveMediaAssetUrl(d.streamUrl) : d.streamUrl
              }))
            )
          : [];
        const serverStudioYtId =
          typeof data?.youtubeId === 'string' && /^[\w-]{11}$/.test(data.youtubeId)
            ? data.youtubeId
            : null;

        if (typeof data?.unavailableReason === 'string' && data.unavailableReason.trim()) {
          if (serverStudioYtId) {
            setActiveStudioVideoId(serverStudioYtId);
            setIsStreamLoading(false);
            setStreamError(null);
            setLoadingStatusText('Playing Studio HD Presentation');
            return;
          }
          setIsStreamLoading(false);
          setStreamError(data.unavailableReason.trim());
          return;
        }

        const playableFallbackUrls = Array.from(
          new Set(
            initialDubs
              .map((d) => d.streamUrl)
              .filter((u): u is string => typeof u === 'string' && u.length > 0)
          )
        );
        let effectiveStreamUrls = resolvedUrls.length > 0 ? resolvedUrls : playableFallbackUrls;

        setExternalSubtitles(subs);
        const isKoreanMedia = media.category === 'kdrama' || media.original_language === 'ko';
        const wantedLang =
          preferredDubLangRef.current ||
          (currentServer === 'vidhindi' ? 'hi' : isKoreanMedia ? 'ko' : null);

        if (initialDubs.length > 0) {
          setDubTracks(initialDubs);
          const preferredMatch = wantedLang
            ? initialDubs.find((d) => d.lang === wantedLang && (Boolean(d.streamUrl) || typeof d.audioTrackIndex === 'number'))
            : undefined;
          const defaultDub =
            preferredMatch ||
            (isKoreanMedia ? initialDubs.find((d) => d.lang === 'ko' || d.isOriginal) : null) ||
            initialDubs.find((d) => d.isOriginal) ||
            initialDubs.find((d) => d.streamUrl === effectiveStreamUrls[0]) ||
            initialDubs[0];
          if (defaultDub) {
            setActiveDubId(defaultDub.id);
            if (typeof defaultDub.audioTrackIndex === 'number') {
              pendingAudioTrackIndexRef.current = defaultDub.audioTrackIndex;
            }
            if (defaultDub.streamUrl && effectiveStreamUrls[0] !== defaultDub.streamUrl) {
              effectiveStreamUrls = [
                defaultDub.streamUrl,
                ...effectiveStreamUrls.filter((u) => u !== defaultDub.streamUrl)
              ];
            }
          }
        }

        if (effectiveStreamUrls.length === 0) {
          if (serverStudioYtId) {
            setActiveStudioVideoId(serverStudioYtId);
            setIsStreamLoading(false);
            setStreamError(null);
            setLoadingStatusText('Playing Studio HD Presentation');
            return;
          }

          const fallbackTmdbId = hasRealTmdbId ? String(media.tmdbId) : '';
          if (fallbackTmdbId) {
            haFetchJson<{ key?: string }>(
              endpointRegistry.resolveApiUrl(`${API_PATHS.trailer}?type=${isMovie ? 'movie' : 'tv'}&id=${fallbackTmdbId}`),
              { signal: controller.signal, timeoutMs: 3500 }
            )
              .then((trailerRes) => {
                if (controller.signal.aborted) return;
                if (trailerRes?.key && /^[\w-]{11}$/.test(trailerRes.key)) {
                  setActiveStudioVideoId(trailerRes.key);
                  setIsStreamLoading(false);
                  setStreamError(null);
                  setLoadingStatusText('Playing Studio HD Presentation');
                } else if (data?.unavailableReason) {
                  setIsStreamLoading(false);
                  setStreamError(data.unavailableReason);
                } else {
                  triggerAutoServerFailover(`No direct .m3u8 / .mp4 source returned by ${activeLabel}.`);
                }
              })
              .catch(() => {
                if (controller.signal.aborted) return;
                if (data?.unavailableReason) {
                  setIsStreamLoading(false);
                  setStreamError(data.unavailableReason);
                } else {
                  triggerAutoServerFailover(`No direct .m3u8 / .mp4 source returned by ${activeLabel}.`);
                }
              });
            return;
          }

          triggerAutoServerFailover(`No direct .m3u8 / .mp4 source returned by ${activeLabel}.`);
          return;
        }

        setStreamLinks(effectiveStreamUrls);
        setActiveStreamIndex(0);

        if (!isMovie && !media.isLive && media.category !== 'livetv') {
          globalThis.setTimeout(() => {
            if (!controller.signal.aborted) {
              prewarmMediaStream(media, selectedSeason, selectedEpisode + 1, currentServer);
            }
          }, 1500);
        }

        // Background scan for ALL dubbed audio languages (Hindi, French, Spanish, Urdu, Arabic, etc.)
        if (!media.isLive && media.category !== 'livetv') {
          setIsScanningDubs(true);
          const dubParams = new URLSearchParams({
            type: isMovie ? 'movie' : 'tv',
            imdbId: hasRealImdbId ? String(media.imdbId) : '',
            tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
            season: String(selectedSeason),
            episode: String(selectedEpisode),
            title: media.title,
            category: media.category || '',
            existingStreams: effectiveStreamUrls.join('|')
          });
          haFetchJson<any>(endpointRegistry.resolveApiUrl(`${API_PATHS.dubLanguages}?${dubParams.toString()}`), {
            signal: controller.signal,
            timeoutMs: 12000
          })
            .then((dubData) => {
              if (controller.signal.aborted || !dubData) return;
              const discovered: DubLanguageTrack[] = Array.isArray(dubData?.dubTracks)
                ? dubData.dubTracks.map((d: DubLanguageTrack) => ({
                    ...d,
                    streamUrl: d.streamUrl ? endpointRegistry.resolveMediaAssetUrl(d.streamUrl) : d.streamUrl
                  }))
                : [];
              if (discovered.length > 0) {
                const mergedList = deduplicateDubTracks([...initialDubs, ...discovered]);
                setDubTracks(mergedList);

                const activeLangWanted =
                  preferredDubLangRef.current || (currentServer === 'vidhindi' ? 'hi' : null);
                if (activeLangWanted) {
                  const matchedTrack = mergedList.find(
                    (d) =>
                      d.lang === activeLangWanted &&
                      (Boolean(d.streamUrl) || typeof d.audioTrackIndex === 'number')
                  );
                  if (matchedTrack) {
                    const currentActiveUrl = effectiveStreamUrls[0] || '';
                    if (
                      matchedTrack.sourceType === 'hls-audio' &&
                      typeof matchedTrack.audioTrackIndex === 'number' &&
                      (!matchedTrack.streamUrl || matchedTrack.streamUrl === currentActiveUrl)
                    ) {
                      pendingAudioTrackIndexRef.current = matchedTrack.audioTrackIndex;
                      if (
                        hlsRef.current &&
                        matchedTrack.audioTrackIndex < (hlsRef.current.audioTracks?.length || 0)
                      ) {
                        hlsRef.current.audioTrack = matchedTrack.audioTrackIndex;
                      }
                      setActiveDubId(matchedTrack.id);
                    } else if (matchedTrack.streamUrl && matchedTrack.streamUrl !== currentActiveUrl) {
                      const resumeNow = captureResumeTimestamp();
                      if (resumeNow > 0.25) {
                        pendingResumeTimeRef.current = resumeNow;
                        playbackTimeRef.current = resumeNow;
                        setPlaybackTime(resumeNow);
                      }
                      pendingAudioTrackIndexRef.current =
                        typeof matchedTrack.audioTrackIndex === 'number'
                          ? matchedTrack.audioTrackIndex
                          : null;
                      setActiveDubId(matchedTrack.id);
                      setStreamLinks((prev) => [
                        matchedTrack.streamUrl!,
                        ...prev.filter((u) => u !== matchedTrack.streamUrl)
                      ]);
                      setActiveStreamIndex(0);
                    }
                  }
                } else {
                  setActiveDubId((prevId) => prevId || discovered[0]?.id || null);
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              if (!controller.signal.aborted) setIsScanningDubs(false);
            });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err?.name === 'AbortError') return;
        triggerAutoServerFailover(`Stream lookup timed out on ${activeLabel}.`);
      });

    return () => {
      controller.abort();
    };
  }, [media, currentServer, selectedSeason, selectedEpisode, resolveNonce, captureResumeTimestamp, triggerAutoServerFailover]);

  // Mount active direct stream (.m3u8 via Hls.js or .mp4 via native <video>) with mirror retry & fast chunk preloading
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !media) return;

    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // ignore cleanup error
      }
      hlsRef.current = null;
    }

    const activeUrl = streamLinks[activeStreamIndex];
    if (!activeUrl) return;

    let cancelled = false;
    let started = false;
    let localM3u8BlobUrl: string | null = null;
    const isOfflineBlob = Boolean(media.isOffline || activeUrl.startsWith('blob:'));
    const isOfflineTsBlob =
      isOfflineBlob &&
      (media.offlineMime === 'video/mp2t' || (!media.offlineMime && activeUrl.startsWith('blob:')));
    hasBufferedMediaRef.current = false;
    setIsStreamLoading(true);
    setStreamError(null);
    setLoadingStatusText(
      isOfflineBlob
        ? 'Loading offline download...'
        : `Buffering ${SERVER_LABELS[currentServer] || currentServer}...`
    );

    const advanceMirrorOrFailover = (reason: string) => {
      if (cancelled) return;
      if (isOfflineBlob) {
        setIsStreamLoading(false);
        setStreamError(reason || 'Offline download could not be decoded in this browser.');
        return;
      }
      if (activeStreamIndex + 1 < streamLinks.length) {
        const nextUrl = streamLinks[activeStreamIndex + 1];
        const currentSelectedDub = dubTracks.find((d) => d.id === activeDubId);
        const matchingNextDub =
          dubTracks.find((d) => d.streamUrl === nextUrl && d.lang === preferredDubLangRef.current) ||
          dubTracks.find((d) => d.streamUrl === nextUrl);

        if (
          preferredDubLangRef.current &&
          currentSelectedDub &&
          matchingNextDub &&
          matchingNextDub.lang !== preferredDubLangRef.current
        ) {
          preferredDubLangRef.current = matchingNextDub.lang;
          setActiveDubId(matchingNextDub.id);
          onNotify?.({
            title: `${currentSelectedDub.languageName} source unavailable`,
            description: `Switched to ${matchingNextDub.languageName} (${matchingNextDub.label}) mirror.`,
            type: 'warning'
          });
        }

        setLoadingStatusText(`Switching mirror (${activeStreamIndex + 2}/${streamLinks.length})...`);
        setActiveStreamIndex((prev) => prev + 1);
      } else {
        triggerAutoServerFailover(reason);
      }
    };

    const startPlaybackSafe = () => {
      if (cancelled || !video) return;
      video.playbackRate = playbackSpeed;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (!cancelled) {
              setIsPlaying(true);
              setIsMuted(video.muted);
            }
          })
          .catch(() => {
            if (cancelled) return;
            video.muted = true;
            setIsMuted(true);
            video.play()
              .then(() => {
                if (!cancelled) setIsPlaying(true);
              })
              .catch(() => {
                if (!cancelled) setIsPlaying(false);
              });
          });
      }
    };

    const markReady = () => {
      if (cancelled) return;
      started = true;
      setIsStreamLoading(false);
      syncPlayerOptions();
    };

    const stallWatchdog = window.setTimeout(() => {
      if (!cancelled && !started && video.readyState < 2) {
        advanceMirrorOrFailover(
          isOfflineBlob
            ? 'Offline video timed out before initial frame decoded.'
            : 'Stream timed out before initial frame loaded.'
        );
      }
    }, isOfflineBlob ? 10000 : 7500);

    const isDirectVideoFile =
      !isOfflineTsBlob &&
      (activeUrl.startsWith('blob:') ||
        endpointRegistry.extractPath(activeUrl).startsWith(API_PATHS.mp4Proxy) ||
        /\.mp4(?:$|[?#&%])/i.test(activeUrl));

    if (!isDirectVideoFile && Hls.isSupported()) {
      const isLiveChannel = Boolean(media.isLive || media.category === 'livetv');
      let hlsSourceUrl = activeUrl;
      if (isOfflineTsBlob && typeof URL !== 'undefined') {
        const localPlaylist = buildLocalVodM3u8ForBlob(activeUrl, media.offlineDurationSec);
        localM3u8BlobUrl = URL.createObjectURL(
          new Blob([localPlaylist], { type: 'application/vnd.apple.mpegurl' })
        );
        hlsSourceUrl = localM3u8BlobUrl;
      }

      const hls = new Hls({
        enableWorker: true,
        startFragPrefetch: true,
        capLevelToPlayerSize: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: isLiveChannel ? 14_000_000 : 35_000_000,
        abrBandWidthFactor: 0.92,
        abrBandWidthUpFactor: 0.85,
        maxBufferLength: isLiveChannel ? 14 : 40,
        maxMaxBufferLength: isLiveChannel ? 30 : 100,
        backBufferLength: isLiveChannel ? 10 : 30,
        maxBufferHole: 0.4,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.15,
        nudgeMaxRetry: 3,
        manifestLoadingTimeOut: isOfflineBlob ? 5000 : 7000,
        manifestLoadingMaxRetry: 2,
        levelLoadingTimeOut: isOfflineBlob ? 5000 : 7000,
        levelLoadingMaxRetry: 2,
        fragLoadingTimeOut: isOfflineBlob ? 20000 : 9000,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 200,
        xhrSetup: (xhr, reqUrl) => {
          if (isOfflineBlob || reqUrl.startsWith('blob:')) return;
          const pathAndQuery = endpointRegistry.extractPath(reqUrl);
          if (endpointRegistry.isHeavyMediaPath(pathAndQuery)) {
            const routed = endpointRegistry.resolveMediaAssetUrl(pathAndQuery);
            const mediaBase = endpointRegistry.getMediaCdnBase();
            const browserOrigin = getBrowserOrigin();
            if (routed !== reqUrl && mediaBase && browserOrigin && mediaBase !== browserOrigin) {
              xhr.open('GET', routed, true);
            }
          }
        },
        ...(isLiveChannel
          ? {
              liveSyncDurationCount: 3,
              liveMaxLatencyDurationCount: 7
            }
          : {})
      });
      hlsRef.current = hls;

      const applyPreferredHlsAudio = () => {
        if (!hls.audioTracks || hls.audioTracks.length === 0) return;
        const desiredIdx = pendingAudioTrackIndexRef.current;
        if (desiredIdx !== null && hls.audioTracks.length > desiredIdx) {
          hls.audioTrack = desiredIdx;
          pendingAudioTrackIndexRef.current = null;
          return;
        }
        const wanted = preferredDubLangRef.current?.toLowerCase();
        if (desiredIdx === null && wanted && hls.audioTracks.length > 1) {
          const matchedIdx = hls.audioTracks.findIndex((t) => {
            const lang = String(t.lang || '').toLowerCase();
            const name = String(t.name || '').toLowerCase();
            if (lang.startsWith(wanted)) return true;
            if (wanted === 'ko' && /kor|korean|한국/.test(`${lang} ${name}`)) return true;
            if (wanted === 'hi' && /hin|hindi/.test(`${lang} ${name}`)) return true;
            return false;
          });
          if (matchedIdx >= 0 && hls.audioTrack !== matchedIdx) {
            hls.audioTrack = matchedIdx;
          }
        }
      };

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        const currentUnlock = getShareUnlockState();
        const hdUnlocked = is1080pUnlocked(currentUnlock);
        if (
          selectedQualityHeightRef.current !== null &&
          !isQualityHeightLocked(selectedQualityHeightRef.current, currentUnlock) &&
          hls.levels &&
          hls.levels.length > 0
        ) {
          const matchedIdx = resolveClosestHlsLevel(hls.levels, selectedQualityHeightRef.current);
          if (matchedIdx >= 0) {
            hls.autoLevelCapping = matchedIdx;
            hls.currentLevel = matchedIdx;
            hls.nextLevel = matchedIdx;
            hls.loadLevel = matchedIdx;
          }
        } else if (hls.levels && hls.levels.length > 0) {
          if (!hdUnlocked) {
            const cap720 = resolveClosestHlsLevel(hls.levels, 720);
            if (cap720 >= 0) {
              hls.autoLevelCapping = cap720;
            }
          }
          const bounds = computeAutoQualityFloor(hls.levels);
          const bestLevel = pickBestInitialHlsLevel(hls.levels);
          const targetStart = hdUnlocked
            ? bounds.startLevel >= 0 ? bounds.startLevel : bestLevel
            : resolveClosestHlsLevel(hls.levels, 720);
          const floorBitrate = Number(hls.levels[bounds.minAutoLevel]?.bitrate) || 0;
          if (hdUnlocked && bounds.minAutoLevel > 0 && floorBitrate > 0) {
            hls.config.minAutoBitrate = Math.max(0, floorBitrate - 1);
          }
          if (targetStart >= 0) {
            hls.startLevel = targetStart;
            hls.loadLevel = targetStart;
            hls.nextAutoLevel = targetStart;
          }
        }
        applyPreferredHlsAudio();
        applyPendingResumeSeek(video);
        markReady();
        startPlaybackSafe();
      });
      hls.on(Hls.Events.LEVEL_LOADED, (_ev, data) => {
        if (cancelled) return;
        if ((data?.details?.fragments?.length || 0) > 0 || Number(data?.details?.totalduration || 0) > 0) {
          hasBufferedMediaRef.current = true;
          applyPendingResumeSeek(video);
          syncPlayerOptions();
        }
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, syncPlayerOptions);
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        applyPreferredHlsAudio();
        syncPlayerOptions();
      });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncPlayerOptions);
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        hasBufferedMediaRef.current = true;
        applyPendingResumeSeek(video);
        if (!started && (video.readyState >= 2 || video.buffered.length > 0)) {
          markReady();
          startPlaybackSafe();
        } else {
          syncPlayerOptions();
        }
      });

      let mediaRecoveries = 0;
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (cancelled || !data) return;
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) return;

        const httpStatus = data.response?.code;
        const isHttpFailure = httpStatus === 401 || httpStatus === 403 || httpStatus === 404 || (httpStatus && httpStatus >= 500);
        const isFatalManifest =
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
          data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT;

        if (data.fatal || isHttpFailure || isFatalManifest) {
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 1) {
            mediaRecoveries += 1;
            hls.recoverMediaError();
            return;
          }
          clearTimeout(stallWatchdog);
          advanceMirrorOrFailover(`HLS playback error (${data.details || 'network'}).`);
        }
      });

      hls.loadSource(hlsSourceUrl);
      hls.attachMedia(video);
    } else {
      video.src = activeUrl;
      video.load();
      const onLoadedData = () => {
        clearTimeout(stallWatchdog);
        applyPendingResumeSeek(video);
        markReady();
        startPlaybackSafe();
      };
      const onNativeError = () => {
        clearTimeout(stallWatchdog);
        advanceMirrorOrFailover(
          isOfflineBlob
            ? 'Offline video format could not be decoded in this browser.'
            : 'Direct video source failed to load.'
        );
      };
      video.addEventListener('loadeddata', onLoadedData, { once: true });
      video.addEventListener('canplay', onLoadedData, { once: true });
      video.addEventListener('error', onNativeError, { once: true });

      return () => {
        cancelled = true;
        clearTimeout(stallWatchdog);
        if (localM3u8BlobUrl && typeof URL !== 'undefined') {
          URL.revokeObjectURL(localM3u8BlobUrl);
        }
        video.removeEventListener('loadeddata', onLoadedData);
        video.removeEventListener('canplay', onLoadedData);
        video.removeEventListener('error', onNativeError);
      };
    }

    return () => {
      cancelled = true;
      clearTimeout(stallWatchdog);
      if (localM3u8BlobUrl && typeof URL !== 'undefined') {
        URL.revokeObjectURL(localM3u8BlobUrl);
      }
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // ignore cleanup
        }
        hlsRef.current = null;
      }
    };
  }, [media, streamLinks, activeStreamIndex, currentServer, playbackSpeed, applyPendingResumeSeek, syncPlayerOptions, triggerAutoServerFailover]);

  const handleTogglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          video.muted = true;
          setIsMuted(true);
          video.play().then(() => setIsPlaying(true)).catch(() => {});
        });
    } else {
      video.pause();
      setIsPlaying(false);
    }
  }, []);

  const handleSeekRelative = useCallback((deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    const target = Math.max(0, (video.currentTime || 0) + deltaSeconds);
    video.currentTime = dur > 0 ? Math.min(dur, target) : target;
    setPlaybackTime(video.currentTime);
  }, []);

  const handleSeekTo = (time: number) => {
    const video = videoRef.current;
    if (!video) return;
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, time) : time);
    video.currentTime = clamped;
    setPlaybackTime(clamped);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      playerContainerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleServerChange = (server: PlayerServer, isManual = true) => {
    if (isManual) {
      setAutoServerSwitch(false);
      triedServersRef.current = new Set([normalizeServerId(server)]);
    }
    const resumePos = captureResumeTimestamp();
    if (resumePos > 0.25) {
      pendingResumeTimeRef.current = resumePos;
      playbackTimeRef.current = resumePos;
      setPlaybackTime(resumePos);
    }
    if (server === 'vidhindi') {
      preferredDubLangRef.current = 'hi';
    }
    setCurrentServer(server);
    hasBufferedMediaRef.current = false;
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setDubTracks([]);
    setActiveDubId('');
    setDubSearchQuery('');
    setShowSettingsMenu(false);
    setShowQualityMenu(false);
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setStreamError(null);
    setIsStreamLoading(true);
    setLoadingStatusText(`Switching to ${SERVER_LABELS[server] || server}...`);
    setIsPlaying(true);
    setNextEpisodeCountdown(null);

    const label = SERVER_LABELS[server] || server;
    onNotify?.({
      title: `Switched to Server: ${label}`,
      description: resumePos > 1
        ? `Resuming at ${Math.floor(resumePos / 60)}:${String(Math.floor(resumePos % 60)).padStart(2, '0')} on selected server.`
        : 'Loading direct HLS stream from selected server.',
      type: 'success'
    });
  };

  const handleQualityChange = (targetHeight: number | null) => {
    const currentUnlock = getShareUnlockState();
    setShareUnlockState(currentUnlock);

    if (targetHeight !== null && isQualityHeightLocked(targetHeight, currentUnlock)) {
      const remaining = Math.max(0, REQUIRED_SHARES_FOR_UNLOCK - currentUnlock.shareCount);
      const reason =
        targetHeight >= 2160
          ? remaining > 0
            ? `Share with ${remaining} more ${remaining === 1 ? 'friend' : 'friends'} on WhatsApp or Telegram to unlock a 24-hour 4K UHD Pass & 1080p Lifetime.`
            : 'Your 24-hour 4K UHD Pass has expired. Share once via WhatsApp or Telegram to renew 4K access for 24 hours.'
          : `Share with ${remaining} more ${remaining === 1 ? 'friend' : 'friends'} on WhatsApp or Telegram to unlock 1080p Full HD forever.`;
      setShareUnlockReason(reason);
      setShowSettingsMenu(false);
      setShowQualityMenu(false);
      setShowShareModal(true);
      onNotify?.({
        title: targetHeight >= 2160 ? '4K UHD Locked' : '1080p Full HD Locked',
        description: reason,
        type: 'warning'
      });
      return;
    }

    selectedQualityHeightRef.current = targetHeight;
    setSelectedQualityHeight(targetHeight);
    const hls = hlsRef.current;
    const isLiveChannel = Boolean(media?.isLive || media?.category === 'livetv');
    const activeUrl = streamLinks[activeStreamIndex] || '';
    const hdUnlocked = is1080pUnlocked(currentUnlock);

    const switchToQualityMirror = (nextUrl: string) => {
      const resumePos = captureResumeTimestamp();
      if (resumePos > 0.25) {
        pendingResumeTimeRef.current = resumePos;
        playbackTimeRef.current = resumePos;
        setPlaybackTime(resumePos);
      }
      setIsStreamLoading(true);
      setLoadingStatusText(
        targetHeight
          ? `Switching stream to ${targetHeight >= 2160 ? '4K' : `${targetHeight}p`}...`
          : 'Switching to Auto (Best Quality)...'
      );
      setStreamLinks((prev) => [nextUrl, ...prev.filter((u) => u !== nextUrl)]);
      setActiveStreamIndex(0);
    };

    if (targetHeight === null) {
      const autoMirror = resolvedQualitySources?.auto;
      if (hdUnlocked && autoMirror && autoMirror !== activeUrl && streamLinks.length > 0) {
        switchToQualityMirror(autoMirror);
      } else if (hls) {
        if (!hdUnlocked) {
          const cap720 = resolveClosestHlsLevel(hls.levels || [], 720);
          hls.autoLevelCapping = cap720 >= 0 ? cap720 : -1;
          hls.currentLevel = -1;
          hls.nextLevel = -1;
          hls.loadLevel = cap720 >= 0 ? cap720 : -1;
        } else {
          const bounds = computeAutoQualityFloor(hls.levels || []);
          const floorBitrate = Number(hls.levels?.[bounds.minAutoLevel]?.bitrate) || 0;
          hls.autoLevelCapping = -1;
          hls.config.minAutoBitrate = bounds.minAutoLevel > 0 && floorBitrate > 0 ? Math.max(0, floorBitrate - 1) : 0;
          hls.currentLevel = -1;
          hls.nextLevel = -1;
          hls.loadLevel = bounds.startLevel >= 0 ? bounds.startLevel : -1;
          if (bounds.startLevel >= 0) {
            hls.nextAutoLevel = bounds.startLevel;
          }
        }
        hls.config.maxBufferLength = isLiveChannel ? 14 : 40;
      }
    } else {
      const levels = hls?.levels || [];
      const hasExactHlsLevel = levels.some((l) => {
        const h = inferLevelHeight(l);
        return targetHeight >= 2160 ? h >= 2160 : h === targetHeight;
      });
      const tierKey = String(targetHeight) as '2160' | '1080' | '720' | '480';
      const dedicatedMirror = resolvedQualitySources?.[tierKey];

      if (!hasExactHlsLevel && dedicatedMirror && dedicatedMirror !== activeUrl) {
        switchToQualityMirror(dedicatedMirror);
      } else if (hls) {
        const matchedIdx = resolveClosestHlsLevel(levels, targetHeight);
        if (matchedIdx >= 0) {
          hls.config.minAutoBitrate = 0;
          hls.autoLevelCapping = matchedIdx;
          hls.currentLevel = matchedIdx;
          hls.nextLevel = matchedIdx;
          hls.loadLevel = matchedIdx;
        }
        hls.config.maxBufferLength = targetHeight <= 480 ? 14 : targetHeight >= 1080 ? 45 : 28;
      }
    }

    syncPlayerOptions();
    setShowSettingsMenu(false);
    setShowQualityMenu(false);
    const tierInfo = targetHeight ? getQualityPresentation(targetHeight) : null;
    onNotify?.({
      title: tierInfo ? `Quality target: ${tierInfo.label} (${tierInfo.badge})` : 'Quality: Auto (Adaptive HLS)',
      description: tierInfo
        ? `Delivering ${tierInfo.label} playback. Active output resolution is shown in controls.`
        : 'Adaptive bitrate updated.',
      type: 'success'
    });
  };

  const applyAudioBoostValue = (nextBoost: number) => {
    setAudioBoost(nextBoost);
    const video = videoRef.current;
    if (video) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx && (!audioCtxRef.current || !mediaSourceAttachedRef.current)) {
          const ctx = audioCtxRef.current || new AudioCtx();
          audioCtxRef.current = ctx;
          if (!mediaSourceAttachedRef.current) {
            const source = ctx.createMediaElementSource(video);
            mediaSourceAttachedRef.current = true;
            const gain = ctx.createGain();
            gain.gain.value = nextBoost;
            boostGainNodeRef.current = gain;
            source.connect(gain);
            gain.connect(ctx.destination);
          }
        }
        if (audioCtxRef.current?.state === 'suspended') {
          void audioCtxRef.current.resume();
        }
        if (boostGainNodeRef.current && audioCtxRef.current) {
          boostGainNodeRef.current.gain.setTargetAtTime(nextBoost, audioCtxRef.current.currentTime, 0.05);
        }
      } catch {
        // Fallback silently if Web Audio graph is restricted
      }
    }
    onNotify?.({
      title: `Audio boost: ${nextBoost.toFixed(1)}x`,
      description: nextBoost > 1 ? 'Loudness enhanced directly for speakers & headphones.' : 'Standard volume level.',
      type: 'success'
    });
  };

  const handleAudioBoostCycle = () => {
    const nextBoost = audioBoost < 1.4 ? 1.5 : audioBoost < 2.1 ? 2.2 : audioBoost < 3.0 ? 3.2 : 1.0;
    applyAudioBoostValue(nextBoost);
  };

  const handleSpeedSelect = (speed: number) => {
    setPlaybackSpeed(speed);
    setShowSettingsMenu(false);
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    onNotify?.({
      title: `Playback Speed: ${speed}x`,
      description: speed === 1 ? 'Standard speed' : `Playing at ${speed}x rate`,
      type: 'info'
    });
  };

  const handleAudioTrackSelect = (index: number) => {
    if (hlsRef.current && index >= 0 && index < (hlsRef.current.audioTracks?.length || 0)) {
      hlsRef.current.audioTrack = index;
    }
    const matchingDub = dubTracks.find(
      (d) =>
        d.sourceType === 'hls-audio' &&
        d.audioTrackIndex === index &&
        (!d.streamUrl || d.streamUrl === streamLinks[activeStreamIndex])
    );
    if (matchingDub) {
      setActiveDubId(matchingDub.id);
    }
    syncPlayerOptions();
  };

  const handleDubTrackSelect = (dub: DubLanguageTrack) => {
    const activeUrl = streamLinks[activeStreamIndex] || '';
    setActiveDubId(dub.id);
    preferredDubLangRef.current = dub.lang;

    // Case 1: Embedded multi-audio track on currently active HLS stream
    if (
      dub.sourceType === 'hls-audio' &&
      typeof dub.audioTrackIndex === 'number' &&
      (!dub.streamUrl || dub.streamUrl === activeUrl)
    ) {
      if (hlsRef.current && dub.audioTrackIndex < (hlsRef.current.audioTracks?.length || 0)) {
        hlsRef.current.audioTrack = dub.audioTrackIndex;
      }
      syncPlayerOptions();
      onNotify?.({
        title: `Dub Language: ${dub.languageName}`,
        description: dub.label,
        type: 'success'
      });
      return;
    }

    // Case 2: Switch seamlessly to the dubbed HLS / MP4 stream while preserving playback timestamp
    if (dub.streamUrl) {
      const currentPos = captureResumeTimestamp();
      if (currentPos > 0.25) {
        pendingResumeTimeRef.current = currentPos;
        playbackTimeRef.current = currentPos;
        setPlaybackTime(currentPos);
      }
      pendingAudioTrackIndexRef.current =
        typeof dub.audioTrackIndex === 'number' ? dub.audioTrackIndex : null;

      if (dub.streamUrl !== activeUrl) {
        const isDemuxedPidUrl = /[?&]apid=\d+/i.test(dub.streamUrl);
        const sameLangUrls = Array.from(
          new Set(
            [
              dub.streamUrl,
              ...dubTracks
                .filter((d) => {
                  if (d.lang !== dub.lang || !d.streamUrl || d.streamUrl === dub.streamUrl) {
                    return false;
                  }
                  if (isDemuxedPidUrl && !/[?&]apid=\d+/i.test(d.streamUrl) && d.provider !== 'VidRock') {
                    return false;
                  }
                  return true;
                })
                .map((d) => d.streamUrl!)
            ].filter(Boolean)
          )
        );
        setStreamLinks(sameLangUrls);
        setActiveStreamIndex(0);
        setIsStreamLoading(true);
        setLoadingStatusText(`Loading ${dub.languageName} audio stream...`);
      }
      onNotify?.({
        title: `Dub Language: ${dub.languageName}`,
        description: `Switching playback to ${dub.label}`,
        type: 'success'
      });
    }
  };

  const handleSubtitleSelect = useCallback(
    (index: number) => {
      if (hlsRef.current && (hlsRef.current.subtitleTracks?.length || 0) > 0) {
        hlsRef.current.subtitleTrack = index;
        hlsRef.current.subtitleDisplay = index >= 0;
      }
      const video = videoRef.current;
      if (video?.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          const track = video.textTracks[i];
          if (!track || track.kind === 'metadata') continue;
          track.mode = i === index ? 'showing' : 'disabled';
        }
      }
      syncPlayerOptions();
      onNotify?.({
        title: index < 0 ? 'Subtitles Off' : 'Subtitles Enabled',
        description:
          index < 0
            ? 'Closed captions turned off.'
            : playerOptions.subtitleTracks.find((s) => s.index === index)?.label || 'Active subtitle track',
        type: 'info'
      });
    },
    [playerOptions.subtitleTracks, syncPlayerOptions, onNotify]
  );

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        if (showDownloadQualityModal) {
          setShowDownloadQualityModal(false);
        } else if (showShareModal) {
          setShowShareModal(false);
          setShareUnlockReason(null);
        } else if (showQualityMenu) {
          setShowQualityMenu(false);
        } else if (showSettingsMenu) {
          setShowSettingsMenu(false);
        } else if (showHotkeysModal) {
          setShowHotkeysModal(false);
        } else if (showServerDrawer) {
          setShowServerDrawer(false);
        } else if (showTitleInfoModal) {
          setShowTitleInfoModal(false);
        } else if (showAudioSubsModal) {
          setShowAudioSubsModal(false);
        } else {
          handleClosePlayer();
        }
      } else if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleTogglePlayPause();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const video = videoRef.current;
        if (video) {
          video.muted = !video.muted;
          setIsMuted(video.muted);
          onNotify?.({
            title: video.muted ? 'Muted' : 'Unmuted',
            type: 'info'
          });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const video = videoRef.current;
        if (video) {
          const nextVol = Math.min(1, Math.round((video.volume + 0.1) * 10) / 10);
          video.volume = nextVol;
          if (nextVol > 0 && video.muted) {
            video.muted = false;
            setIsMuted(false);
          }
          onNotify?.({
            title: `Volume ${Math.round(nextVol * 100)}%`,
            type: 'info'
          });
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const video = videoRef.current;
        if (video) {
          const nextVol = Math.max(0, Math.round((video.volume - 0.1) * 10) / 10);
          video.volume = nextVol;
          if (nextVol === 0) {
            video.muted = true;
            setIsMuted(true);
          }
          onNotify?.({
            title: `Volume ${Math.round(nextVol * 100)}%`,
            type: 'info'
          });
        }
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
        handleServerChange('vidqueen_auto');
      } else if (e.key === '2') {
        handleServerChange('vidgold');
      } else if (e.key === '3') {
        handleServerChange('vidmario');
      } else if (e.key === '4') {
        handleServerChange('vidbolt');
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        const nextTrackIndex =
          playerOptions.subtitleIndex < 0 ? (playerOptions.subtitleTracks[0]?.index ?? -1) : -1;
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
  }, [
    handleClosePlayer,
    onNotify,
    showShareModal,
    showQualityMenu,
    showSettingsMenu,
    showHotkeysModal,
    showServerDrawer,
    showTitleInfoModal,
    showAudioSubsModal,
    playerOptions,
    handleTogglePlayPause,
    handleSeekRelative,
    handleSubtitleSelect
  ]);

  const isMovie = media?.media_type === 'movie';
  const isLiveMedia = Boolean(media?.isLive || media?.category === 'livetv');
  const isOfflineMedia = Boolean(media?.isOffline || media?.video_url?.startsWith('blob:'));
  const effectiveSeasons = resolvedSeasons.length > 0 ? resolvedSeasons : media?.seasons || [];
  const currentSeasonData =
    effectiveSeasons.find((s) => s.season_number === selectedSeason) || effectiveSeasons[0];
  const currentEpisodes: Episode[] = currentSeasonData?.episodes || [
    { episode_number: 1, title: 'Episode 1', duration: '50m', overview: media?.overview || '' }
  ];
  const activeEpisodeData =
    currentEpisodes.find((ep) => ep.episode_number === selectedEpisode) || currentEpisodes[0];

  const nextEpisodeTarget = React.useMemo(() => {
    if (isMovie || isLiveMedia) return null;
    const sameSeasonNext = currentEpisodes.find((ep) => ep.episode_number > selectedEpisode);
    if (sameSeasonNext) {
      return { season: selectedSeason, episode: sameSeasonNext.episode_number };
    }
    const nextSeason = effectiveSeasons.find(
      (s) => s.season_number > selectedSeason && s.episodes.length > 0
    );
    if (nextSeason) {
      return {
        season: nextSeason.season_number,
        episode: nextSeason.episodes[0].episode_number
      };
    }
    return null;
  }, [isMovie, isLiveMedia, currentEpisodes, selectedEpisode, selectedSeason, effectiveSeasons]);

  const hasNextEpisode = Boolean(nextEpisodeTarget);

  const handleTriggerNextEpisode = useCallback(() => {
    if (!nextEpisodeTarget) return;
    flushWatchProgress();
    const { season: nextSeason, episode: nextEp } = nextEpisodeTarget;
    const nextResumeSec = media
      ? getResumeTimestampForItem(media, nextSeason, nextEp)
      : 0;
    triedServersRef.current = new Set();
    pendingResumeTimeRef.current = nextResumeSec;
    playbackTimeRef.current = nextResumeSec;
    lastSavedProgressTimeRef.current = nextResumeSec;
    setSelectedSeason(nextSeason);
    setSelectedEpisode(nextEp);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setDubTracks([]);
    setActiveDubId('');
    setDubSearchQuery('');
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setStreamError(null);
    setPlaybackTime(nextResumeSec);
    setPlaybackDuration(0);
    setIsStreamLoading(true);
    setNextEpisodeCountdown(null);
    onNotify?.({
      title: `Playing S${nextSeason}:E${nextEp}`,
      description: `Loading Season ${nextSeason}, Episode ${nextEp}.`,
      type: 'info'
    });
  }, [nextEpisodeTarget, flushWatchProgress, media, onNotify]);

  const handleSpeedCycle = () => {
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const idx = speeds.indexOf(playbackSpeed);
    const nextSpeed = speeds[(idx + 1) % speeds.length];
    handleSpeedSelect(nextSpeed);
  };

  const currentOfflineKey = media
    ? buildOfflineRecordKey(media, !isMovie ? selectedSeason : 1, !isMovie ? selectedEpisode : 1)
    : '';
  const activeOfflineRecord = offlineRecords.find((r) => r.key === currentOfflineKey) || null;
  const offlineDownloadProgress =
    activeOfflineRecord && activeOfflineRecord.status === 'downloading'
      ? activeOfflineRecord.percent
      : null;

  const handleOpenDownloadOptions = () => {
    if (!media || isLiveMedia) return;
    if (activeOfflineRecord?.status === 'downloading') {
      cancelBackgroundDownload(activeOfflineRecord.key);
      onNotify?.({ title: 'Download canceled', type: 'info' });
      return;
    }
    if (activeStudioVideoId) {
      onNotify?.({
        title: 'Theatrical Release',
        description: 'Offline download will become available once this title arrives on digital streaming platforms.',
        type: 'info'
      });
      return;
    }
    const activeUrl = streamLinks[activeStreamIndex] || resolvedQualitySources?.auto || '';
    if (!activeUrl) {
      onNotify?.({
        title: 'Stream connecting…',
        description: 'Wait a moment for the stream to connect, then pick download quality.',
        type: 'warning'
      });
      return;
    }
    setShowDownloadQualityModal(true);
  };

  const handleStartQualityDownload = (qualityOption: DownloadQualityOption) => {
    if (!media || isLiveMedia) return;
    const activeUrl = streamLinks[activeStreamIndex] || resolvedQualitySources?.auto || '';
    if (!activeUrl) {
      onNotify?.({ title: 'Stream not ready yet', type: 'warning' });
      return;
    }
    setShowDownloadQualityModal(false);
    const qualityMap: Partial<Record<string, string[]>> = {};
    if (resolvedQualitySources?.['2160']) qualityMap['2160p'] = [resolvedQualitySources['2160']];
    if (resolvedQualitySources?.['1080']) qualityMap['1080p'] = [resolvedQualitySources['1080']];
    if (resolvedQualitySources?.['720']) qualityMap['720p'] = [resolvedQualitySources['720']];
    if (resolvedQualitySources?.['480']) qualityMap['480p'] = [resolvedQualitySources['480']];

    onNotify?.({
      title: `Downloading ${qualityOption.label} in background`,
      description: 'You can close this player or browse other movies while it downloads.',
      type: 'info'
    });

    void startBackgroundDownload({
      media,
      season: !isMovie ? selectedSeason : undefined,
      episode: !isMovie ? selectedEpisode : undefined,
      streamUrl: activeUrl,
      qualitySources: qualityMap,
      qualityOption
    })
      .then((saved) => {
        onNotify?.({
          title: 'Saved to Offline Downloads',
          description: `${saved.title} (${saved.qualityLabel} · ${formatDownloadSize(saved.sizeBytes)}) is ready to watch offline.`,
          type: 'success'
        });
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          onNotify?.({
            title: 'Download failed',
            description: err instanceof Error ? err.message : 'Unable to save this stream.',
            type: 'warning'
          });
        }
      });
  };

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
  }, [nextEpisodeCountdown, handleTriggerNextEpisode]);

  // Build unified list of ALL available dubbed languages (embedded HLS audio tracks + server-discovered dubbed streams)
  // Placed before early return so React Hook call order never varies across renders.
  const allDubOptions: DubLanguageTrack[] = React.useMemo(() => {
    const out: DubLanguageTrack[] = [...dubTracks];
    const activeUrl = streamLinks[activeStreamIndex] || '';
    for (const hlsTrack of playerOptions.audioTracks) {
      const alreadyExists = out.some(
        (d) =>
          d.sourceType === 'hls-audio' &&
          d.audioTrackIndex === hlsTrack.index &&
          (!d.streamUrl || d.streamUrl === activeUrl)
      );
      if (!alreadyExists) {
        out.push({
          id: `live-hls-audio:${hlsTrack.index}:${hlsTrack.language || hlsTrack.label}`,
          lang: (hlsTrack.language || 'en').toLowerCase(),
          languageName: hlsTrack.label,
          label: hlsTrack.label,
          sourceType: 'hls-audio',
          streamUrl: activeUrl || undefined,
          audioTrackIndex: hlsTrack.index,
          isOriginal: hlsTrack.isOriginal,
          provider: 'Embedded HLS Audio'
        });
      }
    }
    return deduplicateDubTracks(out);
  }, [dubTracks, playerOptions.audioTracks, streamLinks, activeStreamIndex]);

  const filteredDubOptions = React.useMemo(() => {
    const q = dubSearchQuery.trim().toLowerCase();
    if (!q) return allDubOptions;
    return allDubOptions.filter(
      (d) =>
        d.languageName.toLowerCase().includes(q) ||
        d.label.toLowerCase().includes(q) ||
        (d.nativeName || '').toLowerCase().includes(q) ||
        d.lang.toLowerCase().includes(q)
    );
  }, [allDubOptions, dubSearchQuery]);

  const [searchingDubLangCode, setSearchingDubLangCode] = useState<string | null>(null);

  const handleRequestSpecificDubLanguage = useCallback(
    async (langCode: string, langName: string) => {
      if (!media || isOfflineMedia || isLiveMedia) return;
      const existing = allDubOptions.find((d) => d.lang === langCode);
      if (existing) {
        handleDubTrackSelect(existing);
        return;
      }
      setSearchingDubLangCode(langCode);
      preferredDubLangRef.current = langCode;
      try {
        const hasRealImdbId = Boolean(
          media.imdbId &&
            /^tt\d{6,10}$/.test(media.imdbId) &&
            media.imdbId !== `tt${media.tmdbId}` &&
            !/^tt9\d{7,}$/.test(media.imdbId)
        );
        const hasRealTmdbId = Boolean(media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000);
        const dubParams = new URLSearchParams({
          type: media.media_type === 'movie' ? 'movie' : 'tv',
          imdbId: hasRealImdbId ? String(media.imdbId) : '',
          tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
          season: String(selectedSeason),
          episode: String(selectedEpisode),
          title: media.title,
          category: media.category || '',
          preferredLang: langCode,
          existingStreams: streamLinks.join('|')
        });
        const dubData = await haFetchJson<any>(
          endpointRegistry.resolveApiUrl(`${API_PATHS.dubLanguages}?${dubParams.toString()}`),
          { timeoutMs: 12000 }
        );
        const found: DubLanguageTrack[] = Array.isArray(dubData?.dubTracks)
          ? dubData.dubTracks.map((d: DubLanguageTrack) => ({
              ...d,
              streamUrl: d.streamUrl ? endpointRegistry.resolveMediaAssetUrl(d.streamUrl) : d.streamUrl
            }))
          : [];
        if (found.length > 0) {
          setDubTracks((prev) => deduplicateDubTracks([...prev, ...found]));
          const match = found.find(
            (d) => d.lang === langCode && (Boolean(d.streamUrl) || typeof d.audioTrackIndex === 'number')
          );
          if (match) {
            handleDubTrackSelect(match);
            return;
          }
        }
        onNotify?.({
          title: `${langName} dub unavailable`,
          description: `No genuine ${langName} audio track was returned for this title yet.`,
          type: 'info'
        });
      } catch {
        onNotify?.({
          title: `${langName} scan timed out`,
          description: 'Try again or switch server for another audio pool.',
          type: 'warning'
        });
      } finally {
        setSearchingDubLangCode(null);
      }
    },
    [media, isOfflineMedia, isLiveMedia, allDubOptions, selectedSeason, selectedEpisode, streamLinks, handleDubTrackSelect, onNotify]
  );

  if (!media) return null;

  const formatPlaybackTime = (time: number) => {
    const totalSeconds = Math.max(0, Math.floor(time));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${minutes}:${String(seconds).padStart(2, '0')}`;
  };

  const activeAudio =
    playerOptions.audioTracks.find((track) => track.index === playerOptions.audioIndex) ||
    playerOptions.audioTracks.find((track) => track.isOriginal);
  const activeSubtitle = playerOptions.subtitleTracks.find(
    (track) => track.index === playerOptions.subtitleIndex
  );

  const activeDubTrack =
    allDubOptions.find((d) => d.id === activeDubId) ||
    allDubOptions.find(
      (d) => d.sourceType === 'hls-audio' && d.audioTrackIndex === playerOptions.audioIndex
    ) ||
    null;

  const audioStatusLabel = activeDubTrack
    ? activeDubTrack.languageName
    : activeAudio?.label ?? 'Source default';

  const activeQualityTier =
    selectedQualityHeight !== null
      ? playerOptions.qualities.find((q) => q.height === selectedQualityHeight) ||
        getQualityPresentation(selectedQualityHeight)
      : null;
  const qualityButtonLabel = activeQualityTier
    ? `Target ${activeQualityTier.label}`
    : playerOptions.decodedResolution && (playerOptions.decodedResolution.height >= 1080 || playerOptions.decodedResolution.width >= 1900)
      ? `Auto · ${playerOptions.decodedResolution.label}`
      : 'Auto';

  const unlocked1080 = is1080pUnlocked(shareUnlockState);
  const unlocked4K = is4KUnlocked(shareUnlockState);

  const has4KAvailable =
    !unlocked4K ||
    playerOptions.qualities.some((q) => q.height >= 2160) ||
    Boolean(resolvedQualitySources?.['2160']) ||
    Boolean(playerOptions.decodedResolution && (playerOptions.decodedResolution.height >= 2160 || playerOptions.decodedResolution.width >= 3840));
  const has1080Available =
    !unlocked1080 ||
    playerOptions.qualities.some((q) => q.height >= 1080 && q.height < 2160) ||
    Boolean(resolvedQualitySources?.['1080']) ||
    Boolean(playerOptions.decodedResolution && (playerOptions.decodedResolution.height >= 1080 || playerOptions.decodedResolution.width >= 1900)) ||
    isStreamLoading ||
    playerOptions.qualities.length === 0;

  const activeServerChipLabel =
    currentServer === 'vidqueen_auto'
      ? 'VidQueen Auto'
      : SERVER_LABELS[currentServer] || currentServer;

  const handleSeasonPick = async (sNum: number) => {
    flushWatchProgress();
    const resumeSec = getResumeTimestampForItem(media, sNum, 1);
    triedServersRef.current = new Set();
    pendingResumeTimeRef.current = resumeSec;
    playbackTimeRef.current = resumeSec;
    lastSavedProgressTimeRef.current = resumeSec;
    setSelectedSeason(sNum);
    setSelectedEpisode(1);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setDubTracks([]);
    setActiveDubId('');
    setDubSearchQuery('');
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setStreamError(null);
    setPlaybackTime(resumeSec);
    setPlaybackDuration(0);
    setIsStreamLoading(true);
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

  const posterBackdrop = getOptimizedImageUrl(media.backdrop_path || media.poster_path, 'original');
  const isCoreDirectServer =
    currentServer === 'vidqueen_auto' || currentServer.startsWith('vidqueen_');
  const currentEpisodeIndex = currentEpisodes.findIndex(
    (ep) => ep.episode_number === selectedEpisode
  );
  const hasPrevEpisodeInSeason = currentEpisodeIndex > 0;
  const hasNextEpisodeInSeason =
    currentEpisodeIndex >= 0 && currentEpisodeIndex < currentEpisodes.length - 1;

  const handleSelectEpisodeInDock = (epNumber: number) => {
    flushWatchProgress();
    const epResumeSec = getResumeTimestampForItem(media, selectedSeason, epNumber);
    triedServersRef.current = new Set();
    pendingResumeTimeRef.current = epResumeSec;
    playbackTimeRef.current = epResumeSec;
    lastSavedProgressTimeRef.current = epResumeSec;
    setSelectedEpisode(epNumber);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setStreamError(null);
    setPlaybackTime(epResumeSec);
    setPlaybackDuration(0);
    setIsStreamLoading(true);
    setNextEpisodeCountdown(null);
    playerModalRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const watchDiscussionStorageKey = `stardusty_watch_notes_${media.media_type}_${media.id}_s${selectedSeason}_e${selectedEpisode}`;

  const handlePostWatchComment = (event: React.FormEvent) => {
    event.preventDefault();
    const text = watchCommentDraft.trim();
    if (!text) return;
    const nextEntry = {
      id: `${Date.now()}`,
      text,
      createdAt: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    };
    setWatchComments((prev) => {
      const updated = [nextEntry, ...prev].slice(0, 25);
      try {
        localStorage.setItem(watchDiscussionStorageKey, JSON.stringify(updated));
      } catch {
        // Ignore storage quota issues
      }
      return updated;
    });
    setWatchCommentDraft('');
  };

  return (
    <div
      ref={playerModalRef}
      data-testid="video-player-modal"
      className="flix-player-modal fixed inset-0 z-50 h-dvh max-h-dvh min-h-0 flex flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      {/* Floating Back Button matching SweetFox Watch Detail */}
      <button
        type="button"
        onClick={handleClosePlayer}
        className="fixed top-[68px] left-3.5 md:top-[24px] md:left-8 z-[65] w-10 h-10 rounded-full border border-white/15 bg-[#121216]/85 hover:bg-white/20 text-white backdrop-blur-xl flex items-center justify-center transition-colors cursor-pointer shadow-lg"
        aria-label="Close player"
        title="Back to browse (Esc)"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>

      {/* Main SweetFox 2-Column Watch Layout */}
      <div className="flix-player-main flex-1 flex flex-col">
        <div
          id="watch-layout"
          className={`Watch-module__4kHh8W__watch ${isTheaterMode ? 'is-theater' : ''}`}
        >
          {/* Left Main Column: Player + Transport + Title + Split Server/Actions Bar + Dubs + Desc + Comments */}
          <div className="Watch-module__4kHh8W__main">
            <div
              ref={playerContainerRef}
              data-ambient-glow={playerAmbientGlow ? 'on' : 'off'}
              className={`Watch-module__4kHh8W__screen ${playerAmbientGlow ? 'is-ambient-glow' : ''}`}
            >
              {playerAmbientGlow && (
                <>
                  <div
                    aria-hidden="true"
                    data-testid="player-ambient-glow-backdrop"
                    className="kglow flix-player-ambient-backdrop"
                  >
                    {posterBackdrop && (
                      <img src={posterBackdrop} alt="" className="kglow-img" aria-hidden="true" />
                    )}
                  </div>
                  <div
                    aria-hidden="true"
                    className="kglow-rim"
                    style={{
                      background:
                        'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.22), rgba(255,255,255,0.04) 70%, transparent 100%)'
                    }}
                  />
                </>
              )}
              <div className="Watch-module__4kHh8W__frame">
                {activeStudioVideoId ? (
              <div className="relative w-full h-full bg-black flex flex-col" data-testid="studio-hd-container">
                <iframe
                  key={activeStudioVideoId}
                  data-testid="studio-hd-player"
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeStudioVideoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
                  title={`${media.title} - Official Studio HD Presentation`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
                <div className="absolute top-3 left-3 z-20 pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded bg-black/85 backdrop-blur-md border border-amber-500/30 text-amber-300 text-[11px] font-semibold tracking-wide shadow-md">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>Theatrical / Studio HD Presentation</span>
                </div>
              </div>
            ) : (
              <>
                {/* Native HTML5 Video Element consuming direct .m3u8 / .mp4 streams */}
                <video
                  ref={videoRef}
                  data-testid="native-video-player"
                  poster={posterBackdrop}
                  autoPlay
                  playsInline
                  controls
                  preload="auto"
                  crossOrigin={isOfflineMedia ? undefined : 'anonymous'}
                  onPlay={() => {
                    setIsPlaying(true);
                    setIsMuted(Boolean(videoRef.current?.muted));
                  }}
                  onPause={() => {
                    setIsPlaying(false);
                    flushWatchProgress();
                  }}
                  onLoadedMetadata={() => {
                    if (videoRef.current) {
                      if (Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0) {
                        playbackDurationRef.current = videoRef.current.duration;
                        setPlaybackDuration(videoRef.current.duration);
                      }
                      applyPendingResumeSeek(videoRef.current);
                    }
                    syncPlayerOptions();
                  }}
                  onCanPlay={() => {
                    if (videoRef.current) {
                      applyPendingResumeSeek(videoRef.current);
                    }
                    setIsStreamLoading(false);
                    setStreamError(null);
                    syncPlayerOptions();
                  }}
                  onDurationChange={() => {
                    if (videoRef.current) {
                      if (Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0) {
                        playbackDurationRef.current = videoRef.current.duration;
                        setPlaybackDuration(videoRef.current.duration);
                      }
                      applyPendingResumeSeek(videoRef.current);
                    }
                  }}
                  onTimeUpdate={() => {
                    if (!videoRef.current) return;
                    const t = videoRef.current.currentTime;
                    const dur = videoRef.current.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      playbackDurationRef.current = dur;
                      setPlaybackDuration(dur);
                    }
                    if (Number.isFinite(t)) {
                      if (t > 0.25 && pendingResumeTimeRef.current === 0) {
                        playbackTimeRef.current = t;
                      }
                      if (pendingResumeTimeRef.current === 0 || t > 0.25) {
                        setPlaybackTime(t);
                      }
                      if (
                        pendingResumeTimeRef.current === 0 &&
                        t >= 1 &&
                        Math.abs(t - lastSavedProgressTimeRef.current) >= 2
                      ) {
                        flushWatchProgress();
                      }
                    }
                  }}
                  onWaiting={() => {
                    if (videoRef.current && videoRef.current.readyState < 3) {
                      setLoadingStatusText('Buffering adaptive HLS...');
                    }
                  }}
                  onPlaying={() => {
                    setIsStreamLoading(false);
                    setStreamError(null);
                    setIsPlaying(true);
                  }}
                  onEnded={() => {
                    setIsPlaying(false);
                    if (!hasNextEpisode) {
                      flushWatchProgress(true);
                      return;
                    }
                    if (loadStardustySettings().autoplayNextEpisode !== false) {
                      setNextEpisodeCountdown(5);
                    }
                  }}
                  className="w-full h-full object-contain bg-black"
                >
                  {externalSubtitles.map((sub, idx) => (
                    <track
                      key={`${sub.lang}-${idx}`}
                      kind="subtitles"
                      label={sub.label}
                      srcLang={sub.lang}
                      src={sub.url}
                    />
                  ))}
                </video>

                {/* Unmute prompt if browser blocked unmuted autoplay */}
                {isMuted && isPlaying && !isStreamLoading && !streamError && (
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) {
                        videoRef.current.muted = false;
                        videoRef.current.volume = 1.0;
                        setIsMuted(false);
                      }
                    }}
                    className="absolute top-3 right-3 z-20 px-3 py-1.5 rounded-full bg-black/80 hover:bg-white hover:text-[#0b0b0d] border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
                  >
                    <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                    <span>Tap to Unmute</span>
                  </button>
                )}
              </>
            )}

            {/* Loading / Buffering Overlay */}
            {isStreamLoading && !streamError && !activeStudioVideoId && (
              <div
                data-testid="native-player-loading"
                className="absolute inset-0 z-10 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 pointer-events-none"
              >
                <div className="w-10 h-10 border-[3px] border-white border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold text-white/85">{loadingStatusText}</p>
              </div>
            )}

            {/* Non-breaking Native Error & Retry Overlay */}
            {streamError && !activeStudioVideoId && (
              <div
                data-testid="native-player-error"
                className="absolute inset-0 z-20 bg-[#080a10]/95 flex flex-col items-center justify-center gap-2.5 sm:gap-4 p-4 sm:p-6 text-center overflow-y-auto"
              >
                <p className="text-base font-bold text-white">
                  {isOfflineMedia
                    ? 'Offline playback error'
                    : /theatrical|exclusive|coming soon|not yet released/i.test(streamError) || isComingSoonMedia(media)
                      ? 'Theatrical / Studio Exclusive'
                      : 'This source could not start'}
                </p>
                <p className="text-xs text-[#a5a5b0] max-w-md">
                  {isOfflineMedia
                    ? streamError
                    : /theatrical|exclusive|coming soon|not yet released/i.test(streamError) || isComingSoonMedia(media)
                      ? streamError
                      : 'Try automatic retry or choose another server.'}
                </p>
                {!isOfflineMedia && (
                  <details className="w-full max-w-md text-left text-xs text-[#a5a5b0]">
                    <summary className="cursor-pointer text-[#d7cbd0] hover:text-white">
                      Technical details
                    </summary>
                    <p className="mt-2 break-words">{streamError}</p>
                  </details>
                )}
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {isOfflineMedia ? (
                    <button
                      type="button"
                      onClick={handleClosePlayer}
                      className="px-4 py-2 rounded-full bg-white hover:bg-white/90 text-[#0b0b0d] text-xs font-bold cursor-pointer"
                    >
                      Back to Downloads
                    </button>
                  ) : (
                    <>
                      {(/theatrical|exclusive|coming soon|not yet released/i.test(streamError) || isComingSoonMedia(media)) && onWatchTrailer && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onWatchTrailer(media);
                          }}
                          className="px-4 py-2 rounded-full bg-white hover:bg-white/90 text-[#0b0b0d] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Watch Official Presentation</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triedServersRef.current = new Set();
                          setStreamError(null);
                          setIsStreamLoading(true);
                          setCurrentServer('vidqueen_auto');
                          setResolveNonce((n) => n + 1);
                        }}
                        className="px-4 py-2 rounded-full bg-white hover:bg-white/90 text-[#0b0b0d] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry Auto-Switch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowServerDrawer(true)}
                        className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold cursor-pointer"
                      >
                        Choose Server ({STREAMING_SERVERS.length} Online)
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Next Episode Autoplay Countdown Banner */}
            {nextEpisodeCountdown !== null && (
              <div className="absolute bottom-14 right-6 z-30 bg-[#0a0a0a]/95 border border-white/15 rounded-xl p-4 shadow-2xl flex items-center gap-4 animate-fade-in">
                <div>
                  <p className="text-xs font-semibold text-white/60">Next Episode in</p>
                  <p className="text-2xl font-black text-white">{nextEpisodeCountdown}s</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleTriggerNextEpisode}
                    className="px-4 py-2 bg-white hover:bg-white/90 text-[#0b0b0d] text-xs font-bold rounded-full flex items-center gap-1.5 shadow-lg cursor-pointer"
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
              </div>
            </div>

          <div className="flix-player-transport flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-white/80">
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
              className="text-white hover:text-white/80 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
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
              className="flex-1 min-w-[110px] accent-white disabled:opacity-40"
            />
            <span data-testid="playback-time" className="tabular-nums whitespace-nowrap">
              {formatPlaybackTime(playbackTime)} / {formatPlaybackTime(playbackDuration)}
            </span>

            {/* Direct On-Screen Essential Controls (No digging in Settings!) */}
            <button
              type="button"
              onClick={handleAudioBoostCycle}
              data-testid="quick-audio-boost-button"
              aria-label={`Audio boost ${audioBoost.toFixed(1)}x`}
              aria-pressed={audioBoost > 1}
              title="Tap to boost volume (1.0x → 1.5x → 2.2x → 3.2x)"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 border transition-colors cursor-pointer ${
                audioBoost > 1
                  ? 'bg-white border-white text-[#0b0b0d] font-bold'
                  : 'bg-[#18181d] border-white/15 text-white/85 hover:text-white'
              }`}
            >
              <Volume2 className={`w-3.5 h-3.5 ${audioBoost > 1 ? 'text-[#0b0b0d]' : 'text-white/75'}`} />
              <span>Boost {audioBoost.toFixed(1)}x</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (playerOptions.subtitleTracks.length > 0) {
                  const nextSub =
                    playerOptions.subtitleIndex < 0 ? playerOptions.subtitleTracks[0].index : -1;
                  handleSubtitleSelect(nextSub);
                } else {
                  setShowAudioSubsModal(true);
                }
              }}
              data-testid="quick-cc-button"
              aria-label={`Subtitles ${activeSubtitle ? activeSubtitle.label : 'Off'}`}
              aria-pressed={Boolean(activeSubtitle)}
              title="Toggle Subtitles / Captions"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 border transition-colors cursor-pointer ${
                activeSubtitle
                  ? 'bg-white border-white text-[#0b0b0d] font-bold'
                  : 'bg-[#18181d] border-white/15 text-white/85 hover:text-white'
              }`}
            >
              <Captions className={`w-3.5 h-3.5 ${activeSubtitle ? 'text-[#0b0b0d]' : 'text-white/75'}`} />
              <span>{activeSubtitle ? 'CC On' : 'CC'}</span>
            </button>

            <button
              type="button"
              onClick={handleSpeedCycle}
              data-testid="quick-speed-button"
              aria-label={`Playback speed: ${playbackSpeed}x`}
              title="Cycle playback speed (0.5x – 2x)"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 bg-[#18181d] border border-white/15 text-white/85 hover:text-white tabular-nums cursor-pointer"
            >
              <Gauge className="w-3.5 h-3.5 text-white/75" />
              <span>{playbackSpeed}x</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowSettingsMenu(true);
                setShowQualityMenu(true);
              }}
              data-testid="quick-quality-trigger"
              aria-label={`Quality: ${selectedQualityHeight ? (selectedQualityHeight >= 2160 ? '4K' : `${selectedQualityHeight}p`) : 'Auto'}`}
              title="Switch resolution (4K / 1080p / 720p)"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 bg-[#18181d] border border-white/15 text-white/85 hover:text-white cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-white/75" />
              <span>
                {selectedQualityHeight ? (selectedQualityHeight >= 2160 ? '4K' : `${selectedQualityHeight}p`) : 'Quality'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsTheaterMode((prev) => !prev)}
              className={`hidden md:inline-flex items-center gap-1 rounded-full px-2.5 py-1 border transition-colors cursor-pointer ${
                isTheaterMode
                  ? 'bg-white border-white text-[#0b0b0d] font-bold'
                  : 'bg-[#18181d] border-white/15 text-white/85 hover:text-white'
              }`}
              aria-pressed={isTheaterMode}
              title="Toggle theater mode (T)"
            >
              <span>{isTheaterMode ? 'Standard' : 'Theater'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHotkeysModal(true)}
              className="hidden sm:inline-flex items-center justify-center rounded-full p-1.5 bg-[#18181d] border border-white/15 text-white/85 hover:text-white cursor-pointer"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center justify-center rounded-full p-1.5 bg-[#18181d] border border-white/15 text-white/85 hover:text-white cursor-pointer"
              aria-label="Fullscreen"
              title="Fullscreen (F)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {hasNextEpisode && (
              <button
                type="button"
                data-testid="next-episode-button"
                onClick={handleTriggerNextEpisode}
                className="flex items-center gap-1.5 rounded-full px-2.5 py-1 bg-white border border-white text-[#0b0b0d] font-bold hover:bg-white/90 transition-colors cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 text-[#0b0b0d]" />
                <span>Next Ep</span>
              </button>
            )}
          </div>

            {/* Title & Episode Header (SweetFox Watch-module__4kHh8W__head) */}
            <div className="Watch-module__4kHh8W__head">
              <h1 className="Watch-module__4kHh8W__title">
                <span>{media.title}</span>
                {isOfflineMedia && (
                  <span
                    data-testid="player-offline-badge"
                    className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold uppercase tracking-wider shrink-0"
                  >
                    Offline
                  </span>
                )}
                {isLiveMedia && (
                  <span
                    data-testid="player-live-badge"
                    className="px-2 py-0.5 rounded-full bg-white text-[#0b0b0d] text-[10px] font-extrabold uppercase tracking-wider shrink-0"
                  >
                    LIVE
                  </span>
                )}
                {!isMovie && !isLiveMedia && !isOfflineMedia && (
                  <span className="Watch-module__4kHh8W__epLine">
                    S{selectedSeason} E{selectedEpisode}
                    {activeEpisodeData?.title ? ` ${activeEpisodeData.title}` : ''}
                  </span>
                )}
              </h1>
            </div>

            {/* SweetFox Split Server + Action Pills Bar */}
            <div className="Watch-module__4kHh8W__bar">
              <div className="kw-acts" role="group" aria-label="Streaming sources and watch actions">
                {!isOfflineMedia && (
                  <div className="kw-src">
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu(false);
                        setShowServerDrawer(true);
                      }}
                      data-testid="player-server-button"
                      aria-label={`Servers: ${activeServerChipLabel}`}
                      aria-expanded={showServerDrawer}
                      title="Direct HLS VidQueen servers"
                      className={`kw-src-opt ${isCoreDirectServer ? 'is-on' : ''}`}
                    >
                      <small>DIRECT</small>
                      <span>{activeServerChipLabel}</span>
                      <span className="kino-4k-tag">4K</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu(false);
                        setShowServerDrawer(true);
                      }}
                      title="Choose embed & backup servers"
                      className={`kw-src-opt is-embed ${!isCoreDirectServer ? 'is-on' : ''}`}
                    >
                      <span>Embeds</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    </button>
                  </div>
                )}

                {onToggleWatchlist && (
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(media.id)}
                    aria-pressed={isWatchlisted}
                    className={`kw-act ${isWatchlisted ? 'is-hot' : ''}`}
                  >
                    {isWatchlisted ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    <span>{isWatchlisted ? 'Watchlisted' : 'Watchlist'}</span>
                  </button>
                )}

                {!isLiveMedia && !isOfflineMedia && (
                  <button
                    type="button"
                    data-watch-action="Mark watched"
                    aria-pressed={isMarkedWatched}
                    onClick={() => {
                      const nextVal = !isMarkedWatched;
                      setIsMarkedWatched(nextVal);
                      if (nextVal) flushWatchProgress(true);
                    }}
                    className="kw-act"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isMarkedWatched ? 'Watched' : 'Mark watched'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShareUnlockReason(null);
                    setShowShareModal(true);
                  }}
                  data-testid="player-share-button"
                  className="kw-act"
                  aria-label="Share video"
                  title="Share video link & unlock 1080p/4K"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>

                {!isLiveMedia && !isOfflineMedia && (
                  <button
                    type="button"
                    onClick={handleOpenDownloadOptions}
                    data-testid="offline-download-button"
                    className={`kw-act ${offlineDownloadProgress !== null || activeOfflineRecord?.status === 'ready' ? 'is-hot' : ''}`}
                    aria-label={
                      offlineDownloadProgress !== null
                        ? `Cancel background download (${offlineDownloadProgress}%)`
                        : activeOfflineRecord?.status === 'ready'
                          ? `Saved offline (${activeOfflineRecord.qualityLabel})`
                          : 'Choose quality & download for offline playback'
                    }
                    title="Download in 4K / 1080p / 720p (continues in background)"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {offlineDownloadProgress !== null
                        ? `Downloading ${offlineDownloadProgress}%`
                        : activeOfflineRecord?.status === 'ready'
                          ? 'Saved Offline'
                          : 'Download'}
                    </span>
                  </button>
                )}

                <div className="flix-player-settings-control relative shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettingsMenu((open) => !open);
                      setShowQualityMenu(false);
                    }}
                    data-testid="player-settings-button"
                    className={`kw-act flix-player-settings-button ${showSettingsMenu ? 'is-hot' : ''}`}
                    aria-label="Player settings"
                    aria-expanded={showSettingsMenu}
                  >
                    <Settings className="w-4 h-4" />
                    <span>Settings</span>
                    <span data-testid="quality-status" className="text-[11px] opacity-65 tabular-nums">
                      {qualityButtonLabel}
                    </span>
                  </button>

                  {showSettingsMenu && (
                    <div
                      data-testid="player-settings-menu"
                      className="flix-player-popover flix-player-settings-menu absolute left-0 sm:right-0 sm:left-auto top-[calc(100%+8px)] w-80 max-h-[70vh] overflow-y-auto rounded-xl shadow-2xl p-2 z-50 text-xs"
                    >
                      <p className="flix-player-settings-heading">Playback settings</p>
                      <button
                        onClick={() => {
                          setShowSettingsMenu(false);
                          setShowAudioSubsModal(true);
                        }}
                        data-testid="audio-subs-button"
                        className="flix-player-settings-row"
                        aria-label="Audio and subtitles"
                      >
                        <Languages className="w-4 h-4 shrink-0" />
                        <span className="flix-player-settings-row-copy">
                          <span>Audio &amp; subtitles</span>
                          <span className="flix-player-settings-row-status">
                            <span data-testid="audio-subs-status">{audioStatusLabel}</span>
                            <span aria-hidden="true"> · </span>
                            <span data-testid="captions-status">
                              CC {activeSubtitle?.label ?? 'Off'}
                            </span>
                          </span>
                        </span>
                        {allDubOptions.length > 1 && (
                          <span className="flix-player-count rounded px-1.5 py-0.5 text-[10px] font-bold">
                            {allDubOptions.length}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowQualityMenu((open) => !open)}
                        data-testid="player-quality-button"
                        className="flix-player-settings-row"
                        aria-label="Video quality"
                        aria-expanded={showQualityMenu}
                      >
                        <SlidersHorizontal className="w-4 h-4 shrink-0" />
                        <span className="flix-player-settings-row-copy">
                          <span>Video quality</span>
                          <span className="flix-player-settings-row-status">{qualityButtonLabel}</span>
                        </span>
                        {showQualityMenu
                          ? <ChevronDown className="w-4 h-4 shrink-0" />
                          : <ChevronRight className="w-4 h-4 shrink-0" />}
                      </button>

                      <div
                        data-testid="quick-quality-bar"
                        role="group"
                        aria-label="Choose video quality"
                        className="flix-quality-pills"
                      >
                        <button
                          type="button"
                          data-testid="quick-quality-auto"
                          aria-label="Auto quality"
                          aria-pressed={selectedQualityHeight === null}
                          onClick={() => handleQualityChange(null)}
                          className={`flix-quality-pill ${selectedQualityHeight === null ? 'is-selected' : ''}`}
                        >
                          <span>Auto</span>
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-720p"
                          aria-label="720p HD quality"
                          aria-pressed={selectedQualityHeight === 720}
                          onClick={() => handleQualityChange(720)}
                          title="Switch to 720p HD"
                          className={`flix-quality-pill ${selectedQualityHeight === 720 ? 'is-selected' : ''}`}
                        >
                          <span>720p</span>
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-1080p"
                          aria-label={unlocked1080 ? '1080p Full HD quality' : '1080p Full HD locked'}
                          disabled={unlocked1080 && !has1080Available}
                          aria-pressed={selectedQualityHeight === 1080}
                          onClick={() => handleQualityChange(1080)}
                          title={
                            !unlocked1080
                              ? 'Share with 3 friends to unlock 1080p Lifetime'
                              : has1080Available
                                ? 'Switch to 1080p Full HD'
                                : 'No 1080p stream on this server'
                          }
                          className={`flix-quality-pill ${selectedQualityHeight === 1080 ? 'is-selected' : ''} ${
                            !unlocked1080 ? 'is-locked' : !has1080Available ? 'is-unavailable' : ''
                          }`}
                        >
                          {!unlocked1080 && <Lock className="w-2.5 h-2.5 shrink-0" />}
                          <span>1080p</span>
                          {unlocked1080 && !has1080Available && <span className="flix-quality-na">N/A</span>}
                        </button>
                        <button
                          type="button"
                          data-testid="quick-quality-4k"
                          aria-label={unlocked4K ? '4K UHD quality' : '4K UHD locked'}
                          disabled={unlocked4K && !has4KAvailable}
                          aria-pressed={selectedQualityHeight === 2160}
                          onClick={() => handleQualityChange(2160)}
                          title={
                            !unlocked4K
                              ? 'Share with 3 friends for 24-hour 4K UHD Pass'
                              : has4KAvailable
                                ? 'Switch to 4K Ultra HD'
                                : 'Upstream source does not provide 2160p'
                          }
                          className={`flix-quality-pill ${selectedQualityHeight === 2160 ? 'is-selected' : ''} ${
                            !unlocked4K ? 'is-locked' : !has4KAvailable ? 'is-unavailable' : ''
                          }`}
                        >
                          {!unlocked4K && <Lock className="w-2.5 h-2.5 shrink-0" />}
                          <span>4K</span>
                          {unlocked4K && !has4KAvailable && <span className="flix-quality-na">N/A</span>}
                        </button>
                      </div>

                      {showQualityMenu && (
                        <div data-testid="player-quality-menu" className="flix-player-settings-submenu">
                          {playerOptions.decodedResolution && (
                            <p
                              data-testid="decoded-resolution"
                              className="flix-player-settings-row-status px-2 pb-2"
                              aria-label={`Decoded video resolution: ${playerOptions.decodedResolution.width} by ${playerOptions.decodedResolution.height} pixels`}
                              title="Decoded frame size; this does not verify the source's original detail level"
                            >
                              Decoded output: {playerOptions.decodedResolution.width}×{playerOptions.decodedResolution.height}
                              <span data-testid="settings-decoded-resolution">
                                {' '}({playerOptions.decodedResolution.label})
                              </span>
                            </p>
                          )}
                          {playerOptions.qualities.length > 0 ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQualityChange(null)}
                                data-testid="quality-option-auto"
                                className="flix-player-settings-option"
                              >
                                <span>Auto (Adaptive HLS)</span>
                                {selectedQualityHeight === null && (
                                  <Check className="w-3.5 h-3.5 text-white" />
                                )}
                              </button>
                              {playerOptions.qualities.map((quality) => {
                                const lockedTier = isQualityHeightLocked(quality.height, shareUnlockState);
                                return (
                                  <button
                                    type="button"
                                    key={quality.height}
                                    onClick={() => handleQualityChange(quality.height)}
                                    data-testid={`quality-option-${quality.label}`}
                                    className="flix-player-settings-option"
                                  >
                                    <span className="flex items-center gap-2">
                                      {lockedTier && <Lock className="w-3 h-3 text-[#e2b84a]" />}
                                      <span className="font-bold text-white">{quality.label}</span>
                                      <span className="text-[10px] text-neutral-400">
                                        {lockedTier ? 'Share 3x to unlock' : quality.badge}
                                      </span>
                                    </span>
                                    {selectedQualityHeight === quality.height && !lockedTier && (
                                      <Check className="w-3.5 h-3.5 text-white" />
                                    )}
                                  </button>
                                );
                              })}
                              {!playerOptions.qualities.some((q) => q.height >= 2160) && (
                                <button
                                  type="button"
                                  disabled={unlocked4K && !resolvedQualitySources?.['2160']}
                                  onClick={() => handleQualityChange(2160)}
                                  data-testid="quality-option-4K"
                                  className={`flix-player-settings-option ${unlocked4K && !resolvedQualitySources?.['2160'] ? 'is-unavailable' : ''}`}
                                >
                                  <span className="flex items-center gap-1.5 font-bold">
                                    {!unlocked4K && <Lock className="w-3 h-3 text-[#e2b84a]" />}
                                    <span>4K</span>
                                  </span>
                                  <span className="text-[10px]">
                                    {!unlocked4K
                                      ? 'Share 3x · 24h Pass'
                                      : resolvedQualitySources?.['2160']
                                        ? 'Ultra HD · Mirror'
                                        : 'Unavailable · no 2160p source'}
                                  </span>
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={unlocked4K && !resolvedQualitySources?.['2160']}
                                onClick={() => handleQualityChange(2160)}
                                data-testid="quality-option-4K"
                                className={`flix-player-settings-option ${unlocked4K && !resolvedQualitySources?.['2160'] ? 'is-unavailable' : ''}`}
                              >
                                <span className="flex items-center gap-1.5 font-bold">
                                  {!unlocked4K && <Lock className="w-3 h-3 text-[#e2b84a]" />}
                                  <span>4K</span>
                                </span>
                                <span className="text-[10px]">
                                  {!unlocked4K
                                    ? 'Share 3x · 24h Pass'
                                    : resolvedQualitySources?.['2160']
                                      ? 'Ultra HD · Mirror'
                                      : 'Unavailable · no 2160p source'}
                                </span>
                              </button>
                              <p data-testid="quality-unavailable" className="px-2 py-2 text-neutral-400">
                                This source has no selectable quality variants.
                              </p>
                            </>
                          )}
                          {streamLinks.length > 1 && (
                            <div className="mt-1 border-t border-white/10 pt-2">
                              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                                Stream mirror ({activeStreamIndex + 1}/{streamLinks.length})
                              </p>
                              {streamLinks.slice(0, 6).map((_, idx) => (
                                <button
                                  type="button"
                                  key={idx}
                                  onClick={() => {
                                    const pos = captureResumeTimestamp();
                                    if (pos > 0.25) {
                                      pendingResumeTimeRef.current = pos;
                                      playbackTimeRef.current = pos;
                                      setPlaybackTime(pos);
                                    }
                                    setActiveStreamIndex(idx);
                                    setShowQualityMenu(false);
                                    setShowSettingsMenu(false);
                                  }}
                                  data-testid={`mirror-option-${idx + 1}`}
                                  className="flix-player-settings-option"
                                >
                                  <span>Mirror {idx + 1}</span>
                                  {activeStreamIndex === idx && (
                                    <Check className="w-3.5 h-3.5 text-white" />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <details className="flix-player-settings-disclosure">
                        <summary data-testid="settings-speed-toggle">
                          <span className="flix-player-settings-row-copy">
                            <span>Playback speed</span>
                            <span className="flix-player-settings-row-status">Choose how fast it plays</span>
                          </span>
                          <span className="flix-player-status rounded px-1.5 py-0.5 text-[10px] font-bold">
                            {playbackSpeed}x
                          </span>
                          <ChevronDown className="w-4 h-4 shrink-0" />
                        </summary>
                        <div className="flix-player-settings-submenu">
                          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                            <button
                              key={speed}
                              onClick={() => handleSpeedSelect(speed)}
                              data-testid={`speed-option-${speed}x`}
                              className="flix-player-settings-option"
                            >
                              <span>{speed}x</span>
                              {playbackSpeed === speed && (
                                <Check className="w-3.5 h-3.5 text-white" />
                              )}
                            </button>
                          ))}
                        </div>
                      </details>

                      <button
                        onClick={handleAudioBoostCycle}
                        className="flix-player-settings-row"
                      >
                        <Volume2 className="w-4 h-4 shrink-0" />
                        <span className="flix-player-settings-row-copy">
                          <span>Audio boost</span>
                          <span className="flix-player-settings-row-status">Increase volume beyond the default level</span>
                        </span>
                        <span className="flix-player-status rounded px-1.5 py-0.5 text-[10px] font-bold">
                          {audioBoost.toFixed(1)}x
                        </span>
                      </button>

                      <div className="flix-player-settings-section">
                        <p className="flix-player-settings-heading">Connection</p>
                        <button
                          type="button"
                          onClick={() => setAutoServerSwitch((prev) => !prev)}
                          data-testid="auto-switch-toggle"
                          aria-pressed={autoServerSwitch}
                          className={`flix-player-settings-row ${autoServerSwitch ? 'is-selected' : ''}`}
                          title="Automatically switch servers when a stream fails"
                        >
                          <RefreshCw className="w-4 h-4 shrink-0" />
                          <span className="flix-player-settings-row-copy">
                            <span>Automatic server switching</span>
                            <span className="flix-player-settings-row-status">
                              Switch when the current source fails
                            </span>
                          </span>
                          <span className="flix-player-status rounded px-1.5 py-0.5 text-[10px] font-bold">
                            {autoServerSwitch ? 'On' : 'Off'}
                          </span>
                        </button>
                        <button
                          onClick={() => {
                            setShowSettingsMenu(false);
                            setShowServerDrawer(true);
                          }}
                          data-testid="player-server-drawer-btn"
                          className="flix-player-settings-row"
                          aria-label="Switch streaming server"
                        >
                          <Radio className="w-4 h-4 shrink-0" />
                          <span className="flix-player-settings-row-copy">
                            <span>Streaming server</span>
                            <span className="flix-player-settings-row-status">
                              {SERVER_LABELS[currentServer] || currentServer}
                            </span>
                          </span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* All Dubbed Audio Languages Quick Bar */}
            {(allDubOptions.length > 0 || isScanningDubs) && (
              <div
                data-testid="dub-languages-bar"
                className="flix-dub-bar mt-3 text-xs"
                role="region"
                aria-label="Available dubbed audio languages"
              >
                <div className="flix-dub-header">
                  <span className="flix-dub-title">
                    <Languages className="w-4 h-4" />
                    <span>Dub Languages</span>
                    {' '}
                    <span className="flix-dub-count">({allDubOptions.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAudioSubsModal(true)}
                    className="flix-dub-manage"
                  >
                    Audio &amp; subtitles
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div
                  className="flix-dub-options"
                  data-testid="dub-language-options"
                  role="group"
                  aria-label="Dub languages"
                >
                  {allDubOptions.map((dub) => {
                    const isActive = activeDubTrack?.id === dub.id;
                    return (
                      <button
                        key={dub.id}
                        type="button"
                        data-testid={`dub-chip-${dub.lang}-${dub.id}`}
                        onClick={() => handleDubTrackSelect(dub)}
                        aria-pressed={isActive}
                        title={dub.label}
                        className={`flix-dub-chip${isActive ? ' is-selected' : ''}`}
                      >
                        <span>{dub.languageName}</span>
                        {dub.nativeName && dub.nativeName.toLowerCase() !== dub.languageName.toLowerCase() && (
                          <span className="flix-dub-native">({dub.nativeName})</span>
                        )}
                        {dub.isOriginal && (
                          <span className="flix-dub-original">
                            Original
                          </span>
                        )}
                        {isActive && <Check className="flix-dub-check" />}
                      </button>
                    );
                  })}
                  {isScanningDubs && (
                    <span className="flix-dub-scanning">
                      Finding more languages…
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Expandable Description & Metadata Box (SweetFox Watch-module__4kHh8W__desc) */}
            <div
              onClick={() => setIsDescExpanded((v) => !v)}
              role="button"
              tabIndex={0}
              aria-expanded={isDescExpanded}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setIsDescExpanded((v) => !v);
                }
              }}
              className={`Watch-module__4kHh8W__desc ${isDescExpanded ? 'is-open' : ''}`}
            >
              <div className="Watch-module__4kHh8W__descStat">
                {(media.release_date || media.first_air_date) && (
                  <span>{media.release_date || media.first_air_date}</span>
                )}
                <span className="text-white/75">{media.age_rating}</span>
                <span className="text-white/75">{media.runtime}</span>
                <span className="text-[#f5c518]">★ {media.vote_average.toFixed(1)}</span>
              </div>
              <p className="Watch-module__4kHh8W__descText">
                {media.overview || activeEpisodeData?.overview}
              </p>
              {isDescExpanded && (
                <div className="mt-3 pt-3 border-t border-white/[0.08] space-y-2 text-[13px] text-white/70">
                  {media.genres.length > 0 && (
                    <p>
                      <span className="text-white/45 mr-1.5">Genres:</span>
                      <span className="text-white/90">{media.genres.join(', ')}</span>
                    </p>
                  )}
                  {media.cast && media.cast.length > 0 && (
                    <p>
                      <span className="text-white/45 mr-1.5">Cast:</span>
                      <span className="text-white/90">{media.cast.join(', ')}</span>
                    </p>
                  )}
                  {media.director && (
                    <p>
                      <span className="text-white/45 mr-1.5">Creator / Director:</span>
                      <span className="text-white/90">{media.director}</span>
                    </p>
                  )}
                </div>
              )}
              <div className="Watch-module__4kHh8W__descToggle">
                {isDescExpanded ? 'Show less' : '...more'}
              </div>
            </div>

            {/* SweetFox Comments & Emoji Reactions */}
            <section className="kcm-watch" aria-label="Comments and reactions">
              <h2 className="kcm-h flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-white/75" />
                <span>{isMovie ? 'Comments' : `Episode ${selectedEpisode} discussion`}</span>
              </h2>

              <div className="krx mb-4">
                {['🔥', '😂', '💀', '😭', '🤯', '😴'].map((emoji) => {
                  const active = activeWatchReaction === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setActiveWatchReaction(active ? null : emoji)}
                      aria-pressed={active}
                      className={`krx-chip ${active ? 'is-on' : ''}`}
                    >
                      <span>{emoji}</span>
                      {active && <span className="text-[11px]">1</span>}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handlePostWatchComment} className="flex items-center gap-2.5">
                <input
                  type="text"
                  value={watchCommentDraft}
                  onChange={(e) => setWatchCommentDraft(e.target.value)}
                  placeholder={isMovie ? 'Share your thoughts on this title...' : `Discuss S${selectedSeason} E${selectedEpisode}...`}
                  className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.1] text-[13.5px] text-white placeholder-white/40 focus:outline-none focus:border-white/30"
                />
                <button
                  type="submit"
                  disabled={!watchCommentDraft.trim()}
                  className="h-10 px-4 rounded-xl bg-white text-[#0b0b0d] text-[13px] font-bold disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer hover:bg-white/90 transition-colors"
                >
                  Post
                </button>
              </form>

              {watchComments.length > 0 && (
                <div className="mt-4 space-y-2.5">
                  {watchComments.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-xl bg-white/[0.05] border border-white/[0.08] px-3.5 py-2.5 text-[13px]"
                    >
                      <div className="flex items-center justify-between text-[11.5px] text-white/45 mb-1">
                        <span className="font-semibold text-white/75">You</span>
                        <span>{note.createdAt}</span>
                      </div>
                      <p className="text-white/90 leading-relaxed">{note.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Sidebar: TV Episode Dock + More Like This */}
          {!isTheaterMode && ((!isMovie && !isLiveMedia && !isOfflineMedia) || similarItems.length > 0) && (
            <aside className="Watch-module__4kHh8W__side">
              {!isMovie && !isLiveMedia && !isOfflineMedia && (
                <div
                  id="flix-player-episodes"
                  data-testid="always-visible-episodes"
                  role="region"
                  aria-label="Episode picker"
                  className="Watch-module__4kHh8W__dock"
                >
                  <div className="Watch-module__4kHh8W__dockHead">
                    {effectiveSeasons.length > 0 ? (
                      <select
                        value={selectedSeason}
                        onChange={(e) => handleSeasonPick(Number(e.target.value))}
                        data-testid="season-selector"
                        aria-label="Select season"
                        className="h-8 bg-transparent hover:bg-white/[0.08] text-white text-[15px] font-bold rounded-full px-2.5 outline-none cursor-pointer transition-colors"
                      >
                        {effectiveSeasons.map((s) => (
                          <option key={s.season_number} value={s.season_number} className="bg-[#121216] text-white font-semibold">
                            {s.name || `Season ${s.season_number}`}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[14px] font-bold text-white">
                        Season {selectedSeason}
                      </span>
                    )}

                    <span className="Watch-module__4kHh8W__dockCount">
                      {selectedEpisode} / {currentEpisodes.length}
                      {isLoadingSeasons ? ' ·' : ''}
                    </span>

                    <button
                      type="button"
                      disabled={!hasPrevEpisodeInSeason}
                      onClick={() => {
                        if (hasPrevEpisodeInSeason) {
                          handleSelectEpisodeInDock(currentEpisodes[currentEpisodeIndex - 1].episode_number);
                        }
                      }}
                      className="Watch-module__4kHh8W__dockStep"
                      aria-label="Previous episode"
                      title="Previous episode"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!hasNextEpisodeInSeason}
                      onClick={() => {
                        if (hasNextEpisodeInSeason) {
                          handleSelectEpisodeInDock(currentEpisodes[currentEpisodeIndex + 1].episode_number);
                        }
                      }}
                      className="Watch-module__4kHh8W__dockStep"
                      aria-label="Next episode"
                      title="Next episode"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                    {currentEpisodes.map((ep) => {
                      const isCurrent = ep.episode_number === selectedEpisode;
                      const epThumb = getOptimizedImageUrl(
                        ep.thumbnail || ep.still_path || media.backdrop_path || media.poster_path,
                        'original'
                      );
                      return (
                        <div
                          key={ep.episode_number}
                          onClick={() => handleSelectEpisodeInDock(ep.episode_number)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              handleSelectEpisodeInDock(ep.episode_number);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isCurrent}
                          aria-label={`Play ${ep.title}, episode ${ep.episode_number}`}
                          className={`EpisodePanel-module__epRow group ${isCurrent ? 'is-current' : ''}`}
                        >
                          <div className="relative w-[120px] h-[68px] rounded-[8px] overflow-hidden bg-white/[0.06] shrink-0">
                            {epThumb && (
                              <img
                                key={`${media.id}:${selectedSeason}:${ep.episode_number}:${epThumb}`}
                                src={epThumb}
                                srcSet={getResponsiveSrcSet(epThumb, 'backdrop')}
                                sizes="240px"
                                alt={ep.title}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  const fallback = getOptimizedImageUrl(
                                    media.backdrop_path || media.poster_path,
                                    'original'
                                  );
                                  if (fallback && target.src !== fallback && !target.dataset.epPrimaryFallback) {
                                    target.dataset.epPrimaryFallback = '1';
                                    const fallbackSrcSet = getResponsiveSrcSet(fallback, 'backdrop');
                                    target.srcset = fallbackSrcSet || '';
                                    target.src = fallback;
                                  } else {
                                    target.style.display = 'none';
                                  }
                                }}
                                className="w-full h-full object-cover hd-thumbnail text-transparent"
                              />
                            )}
                            {ep.duration && (
                              <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-semibold text-white px-1.5 py-0.5 rounded tabular-nums">
                                {ep.duration}
                              </span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0 py-0.5">
                            <p className="text-[13.5px] font-semibold text-white leading-snug line-clamp-2">
                              {ep.episode_number}. {ep.title}
                            </p>
                            <p className="text-[12px] text-white/55 mt-1 truncate">
                              {isCurrent ? `Now playing · ${ep.duration}` : ep.duration}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {similarItems.length > 0 && (
                <div>
                  <h3 className="Watch-module__4kHh8W__recHead">More like this</h3>
                  <div className="space-y-1.5">
                    {similarItems.slice(0, 10).map((item) => {
                      const thumbUrl = getOptimizedImageUrl(
                        item.backdrop_path || item.poster_path,
                        'w780'
                      );
                      const year = (item.release_date || item.first_air_date || '').slice(0, 4);
                      return (
                        <button
                          key={`${item.media_type}:${item.id}`}
                          type="button"
                          onClick={() => {
                            flushWatchProgress();
                            onSelectMedia?.(item);
                          }}
                          className="Watch-module__4kHh8W__rec w-full"
                        >
                          <div className="Watch-module__4kHh8W__recArt relative">
                            {thumbUrl && (
                              <img
                                src={thumbUrl}
                                alt={item.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 py-0.5">
                            <p className="text-[14px] font-semibold text-white leading-snug line-clamp-2">
                              {item.title}
                            </p>
                            <p className="text-[12.5px] text-white/55 mt-1 truncate">
                              {year ? `${year} · ` : ''}
                              {item.media_type === 'tv' ? 'Series' : 'Movie'}
                              {item.vote_average ? ` · ★ ${item.vote_average.toFixed(1)}` : ''}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* Keyboard Shortcuts Modal */}
      {showHotkeysModal && (
        <div
          className="flix-player-dialog-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowHotkeysModal(false)}
        >
          <div
            className="flix-player-dialog rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-white" />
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
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  Space / K
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Rewind 10s / Forward 10s</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  ← / → or J / L
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Volume Up / Down</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  ↑ / ↓
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Mute / Unmute</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  M
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Fullscreen</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  F
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Theater Mode</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  T
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Switch Servers</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  1 - 4
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-neutral-800/60">
                <span>Close Player</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  Esc
                </kbd>
              </div>
              <div className="flex justify-between items-center py-1">
                <span>Show Shortcuts</span>
                <kbd className="px-2 py-0.5 bg-neutral-800 rounded font-mono text-[11px] text-white">
                  ?
                </kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Title information */}
      {showTitleInfoModal && (
        <div
          className="flix-player-dialog-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowTitleInfoModal(false)}
        >
          <div
            className="flix-player-dialog rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm font-sans flex items-center gap-2">
                <Info className="w-4 h-4 text-white" />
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
                <span className="text-white">
                  {media.release_date?.slice(0, 4) || media.first_air_date?.slice(0, 4) || '—'}
                </span>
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

            <p className="text-[10px] text-neutral-500 pt-1 font-sans">Press D or Esc to close.</p>
          </div>
        </div>
      )}

      {/* Audio & Subtitles Selector Modal */}
      {showAudioSubsModal && (
        <div
          data-testid="audio-subs-modal"
          className="flix-player-dialog-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowAudioSubsModal(false)}
        >
          <div
            className="flix-player-dialog rounded-xl max-w-lg w-full p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base flex items-center gap-2">
                  <Languages className="w-4 h-4 text-white" />
                  Dub Languages, Audio Tracks &amp; Subtitles (CC)
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Audio:{' '}
                  <span className="text-neutral-200 font-semibold">
                    {audioStatusLabel}
                  </span>{' '}
                  · Captions:{' '}
                  <span className="text-white font-semibold">
                    {activeSubtitle?.label ?? 'Off'}
                  </span>
                </p>
              </div>
              <button
                onClick={() => setShowAudioSubsModal(false)}
                data-testid="close-audio-subs-modal"
                className="text-neutral-400 hover:text-white cursor-pointer min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center shrink-0"
                aria-label="Close Audio and Subtitles modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    Dub Languages ({allDubOptions.length})
                  </p>
                  {isScanningDubs && (
                    <span className="text-[10px] text-emerald-400 animate-pulse">Scanning all languages...</span>
                  )}
                </div>
                {allDubOptions.length >= 5 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={dubSearchQuery}
                      onChange={(e) => setDubSearchQuery(e.target.value)}
                      placeholder="Filter language (Hindi, French, Spanish...)"
                      className="w-full pl-8 pr-2.5 py-1.5 rounded bg-neutral-900 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/40"
                    />
                  </div>
                )}
                {filteredDubOptions.length > 0 ? (
                  <div className="space-y-1 max-h-64 overflow-y-auto pr-1 custom-scrollbar">
                    {filteredDubOptions.map((track, idx) => {
                      const isActive = activeDubTrack?.id === track.id;
                      return (
                        <button
                          key={track.id}
                          data-testid={`audio-option-${track.audioTrackIndex ?? idx}`}
                          onClick={() => {
                            handleDubTrackSelect(track);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-white/15 border border-white/45 text-white font-bold'
                              : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate">
                              {track.languageName}
                              {track.nativeName && track.nativeName.toLowerCase() !== track.languageName.toLowerCase()
                                ? ` · ${track.nativeName}`
                                : ''}
                            </div>
                            <div className="text-[10px] text-neutral-400 truncate">
                              {track.label}
                              {track.provider ? ` · ${track.provider}` : ''}
                            </div>
                          </div>
                          {isActive && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                ) : allDubOptions.length > 0 ? (
                  <p className="px-2.5 py-2 text-neutral-500">No dubbed language matched &ldquo;{dubSearchQuery}&rdquo;.</p>
                ) : (
                  <p data-testid="audio-unavailable" className="px-2.5 py-2 text-neutral-500">
                    No alternate audio tracks are reported by this source.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-1.5 flex items-center gap-1.5">
                  <Subtitles className="w-3.5 h-3.5 text-white/80" />
                  Subtitles / CC
                </p>
                <button
                  data-testid="subtitle-option-off"
                  onClick={() => handleSubtitleSelect(-1)}
                  className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                    playerOptions.subtitleIndex < 0
                      ? 'bg-white/15 border border-white/45 text-white font-bold'
                      : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                  }`}
                >
                  <span>Off</span>
                  {playerOptions.subtitleIndex < 0 && <Check className="w-3.5 h-3.5 text-white" />}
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
                        ? 'bg-white/15 border border-white/45 text-white font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80 border border-transparent'
                    }`}
                  >
                    <span>{sub.label}</span>
                    {playerOptions.subtitleIndex === sub.index && (
                      <Check className="w-3.5 h-3.5 text-white" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {!isOfflineMedia && (
              <div className="border-t border-neutral-800 pt-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                  All 24+ Dubbed Languages (Tap to Find / Switch)
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1 custom-scrollbar">
                  {SUPPORTED_DUB_LANGUAGES.map((lang) => {
                    const matched = allDubOptions.find((d) => d.lang === lang.code);
                    const isActive = Boolean(matched && activeDubTrack?.id === matched.id);
                    const isChecking = searchingDubLangCode === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        disabled={isChecking}
                        data-testid={`supported-dub-${lang.code}`}
                        onClick={() => handleRequestSpecificDubLanguage(lang.code, lang.name)}
                        className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-white border-white text-[#0b0b0d] font-bold'
                            : matched
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25'
                              : 'bg-neutral-900 border-neutral-700 text-neutral-300 hover:border-white/30 hover:text-white'
                        }`}
                        title={matched ? `Switch to ${lang.name}` : `Search genuine ${lang.name} dub track`}
                      >
                        {isChecking ? `${lang.name}…` : `${lang.name} · ${lang.nativeName}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[11px] text-neutral-500">
              Track choices come from the selected playback source.
            </p>
          </div>
        </div>
      )}

      {/* Server Drawer (SweetFox VidQueen Architecture) */}
      {showServerDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="server-drawer-title"
          data-testid="server-drawer"
          className="flix-player-dialog-backdrop fixed inset-0 z-[80] h-dvh max-h-dvh flex justify-end bg-black/75 backdrop-blur-sm"
          onClick={() => setShowServerDrawer(false)}
        >
          <div
            className="flix-player-server-drawer w-full max-w-[330px] sm:max-w-[360px] h-full max-h-dvh flex flex-col shadow-2xl overflow-hidden text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flix-player-drawer-header px-5 pt-5 pb-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="server-drawer-title"
                  className="text-[11px] font-bold uppercase tracking-[0.07em] text-zinc-200"
                >
                  VIDQUEEN SERVERS
                </h3>
                <p className="text-[12px] leading-snug text-zinc-400 mt-1">
                  20 sources listed · Your pick is tried first. If it has nothing, VidQueen tries the others for you.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowServerDrawer(false)}
                className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                aria-label="Close server drawer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2.5 custom-scrollbar">
              {/* Group 1: VidQueen Core Servers */}
              <div className="space-y-0.5" role="group" aria-label="VidQueen core servers">
                {VIDQUEEN_CORE_SERVERS.map((server) => {
                  const isSelected = currentServer === server.id;
                  return (
                    <button
                      key={server.id}
                      type="button"
                      data-testid={`server-card-${server.id}`}
                      onClick={() => {
                        handleServerChange(server.id, true);
                        setShowServerDrawer(false);
                      }}
                      aria-pressed={isSelected}
                      className={`flix-player-server-option w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isSelected ? 'is-selected' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-white leading-tight truncate">
                          {server.name}
                        </p>
                        <p className="flix-player-server-status text-[12px] text-zinc-400 mt-0.5 leading-snug">
                          {server.status}
                        </p>
                      </div>
                      {server.badge && (
                        <span className="flix-server-quality-badge shrink-0">{server.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="my-2.5 border-t border-white/[0.08]" />

              {/* Group 2: Primary Streaming Providers (VidGold 4K, VidRift, Cinezo, VidCine, VidMario 4K, VidBolt, Vidora, Vidlink Pro, Vidup, VsEmbed) */}
              <div className="space-y-0.5" role="group" aria-label="Primary streaming servers">
                {VIDQUEEN_PRIMARY_SERVERS.map((server) => {
                  const isSelected = currentServer === server.id;
                  return (
                    <button
                      key={server.id}
                      type="button"
                      data-testid={`server-card-${server.id}`}
                      onClick={() => {
                        handleServerChange(server.id, true);
                        setShowServerDrawer(false);
                      }}
                      aria-pressed={isSelected}
                      className={`flix-player-server-option w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isSelected ? 'is-selected' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-white leading-tight truncate">
                          {server.name}
                        </p>
                        <p className="flix-player-server-status text-[12px] text-zinc-400 mt-0.5 leading-snug">
                          {server.status}
                        </p>
                      </div>
                      {server.badge && (
                        <span className="flix-server-quality-badge shrink-0">{server.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="my-2.5 border-t border-white/[0.08]" />

              {/* Group 3: Additional Multi-Lang & Backup Sources */}
              <div className="space-y-0.5 pt-0.5" role="group" aria-label="Additional backup servers">
                <p className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">
                  MORE SERVERS
                </p>
                {LEGACY_BACKUP_SERVERS.map((server) => {
                  const isSelected =
                    currentServer === server.id ||
                    (server.id === 'nitro' && currentServer === 'vidsrc_pm');
                  return (
                    <button
                      key={server.id}
                      type="button"
                      data-testid={`server-card-${server.id}`}
                      onClick={() => {
                        handleServerChange(server.id, true);
                        setShowServerDrawer(false);
                      }}
                      aria-pressed={isSelected}
                      className={`flix-player-server-option w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isSelected ? 'is-selected' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-white leading-tight truncate">
                          {server.name}
                        </p>
                        <p className="flix-player-server-status text-[12px] text-zinc-400 mt-0.5 leading-snug">
                          {server.status}
                        </p>
                      </div>
                      {server.hasSettings && (
                        <span
                          className={`flix-player-server-settings p-1.5 rounded-lg border shrink-0 ${
                            isSelected ? 'is-selected' : ''
                          }`}
                          title="Server Settings"
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Download Quality Picker Modal */}
      {showDownloadQualityModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-quality-title"
          data-testid="download-quality-modal"
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          onClick={() => setShowDownloadQualityModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121216] p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
              <div>
                <h3 id="download-quality-title" className="text-lg font-extrabold text-white">
                  Choose Download Quality
                </h3>
                <p className="text-xs text-white/55 mt-0.5">
                  Downloads run smoothly in the background so you can keep browsing &amp; watch offline anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDownloadQualityModal(false)}
                className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Close download options"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {DOWNLOAD_QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`download-quality-${opt.id}`}
                  onClick={() => handleStartQualityDownload(opt)}
                  className="w-full rounded-xl border border-white/12 bg-[#18181e] hover:bg-[#22222a] hover:border-white/30 px-4 py-3 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-bold text-white">{opt.label}</p>
                    <p className="text-xs text-white/55 mt-0.5">{opt.sublabel}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#0b0b0d]">
                    <Download className="w-3.5 h-3.5" />
                    Save
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showShareModal && (
        <ShareModal
          media={media}
          isOpen={showShareModal}
          onClose={() => {
            setShowShareModal(false);
            setShareUnlockReason(null);
          }}
          unlockReason={shareUnlockReason}
          options={{
            season: selectedSeason,
            episode: selectedEpisode
          }}
        />
      )}
    </div>
  );
};

export default VideoPlayerModal;
