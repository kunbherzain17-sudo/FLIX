import React, { useState, useEffect, useRef, useCallback } from 'react';
import Hls from 'hls.js';
import {
  X,
  Play,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Keyboard,
  Check,
  Info,
  Subtitles,
  Volume2,
  VolumeX,
  Radio,
  Settings,
  RefreshCw,
  Languages,
  Search,
  Share2,
  Download,
  Film,
  Users,
  SkipForward,
  Upload
} from 'lucide-react';
import { MediaItem, Episode, Season } from '../types/media';
import { YouTubePlayerHud } from './YouTubePlayerHud';
import { PlayerAdOverlay, PlayerAdMode } from './PlayerAdOverlay';
import { PauseScreenAdCard } from './PauseScreenAdCard';
import { lazyWithRetry } from '../utils/lazyWithRetry';
const ShareModal = lazyWithRetry(() =>
  import('./ShareModal').then((m) => ({ default: m.ShareModal }))
);
const WatchPartyPanel = lazyWithRetry(() =>
  import('./WatchPartyPanel').then((m) => ({ default: m.WatchPartyPanel }))
);
import { EndOfSeriesOverlay } from './EndOfSeriesOverlay';
import {
  buildDefaultEpisodeSkipSegments,
  EpisodeSkipSegments,
  fetchSkipSegments,
  getActiveSkipPrompt,
  shouldTriggerUpNextCountdown
} from '../utils/skipSegments';
import {
  clampSubtitleOffset,
  getStartupWatchdogMs,
  loadPlaybackPreferences,
  savePlaybackPreferences,
  STREAM_FAILOVER_CONFIG,
  SubtitleBgStyle,
  SubtitleFontSize
} from '../utils/playbackPreferences';
import {
  appendPartyMessageIdempotent,
  canUserControlPlayback,
  createWatchPartyRoom,
  fetchWatchPartyRoom,
  getOrCreateWatchPartyUserId,
  getWatchPartyUserName,
  normalizePartyRoomCode,
  sendWatchPartyAction,
  shouldApplyRemoteSeek,
  subscribeWatchPartyEvents,
  WatchPartyChatMessage,
  WatchPartyMediaRef,
  WatchPartyMember,
  WatchPartyRoomSnapshot,
  WatchPartyTyper
} from '../utils/watchParty';
import { MONETIZATION_CONFIG } from '../config/monetization';
import {
  consumeCappedDirectLinkIfEligible,
  formatPriorityPassRemaining,
  getNextSeriesEpisodeNumber,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  grantPriorityPass,
  isPriorityPassActive,
  PRIORITY_PASS_DURATION_MS,
  PRIORITY_PASS_EVENT,
  PriorityPassState,
  shouldTriggerInPlayerAd
} from '../utils/monetizationEngine';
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
import {
  computeAutoQualityFloor,
  prioritizeBestQualityStreams,
  QualitySourceMap,
  resolveStreamHeightHint
} from '../utils/vidqueenEngine';
import {
  buildEpisodeCoalesceKey,
  buildStreamCacheKey,
  findAnyCachedResolvedStreamForEpisode,
  getCachedResolvedStream,
  getInflightClientResolve,
  setCachedResolvedStream,
  prewarmMediaStream,
  prefetchBackupStreamToClientCache
} from '../utils/streamPrewarmer';
import { loadStardustySettings, setAdsDisabledSetting, StardustySettings } from '../utils/stardustySettings';
import {
  computeShiftedCueTimes,
  createSubtitleBlobUrl,
  findPreferredSubtitleIndex
} from '../utils/subtitleLoader';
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
import { canonicalizeDubLanguage, deduplicateDubTracks, SUPPORTED_DUB_LANGUAGES } from '../utils/dubDeduplicator';
import { isComingSoonMedia } from '../utils/catalogRules';
import {
  DOWNLOAD_QUALITY_OPTIONS,
  DownloadQualityOption,
  OfflineDownloadRecord,
  buildLocalVodM3u8ForBlob,
  buildOfflineRecordKey,
  cancelBackgroundDownload,
  formatDownloadSize,
  getAvailableDownloadQualityOptions,
  getOfflineBlobByUrl,
  pickDownloadUrlForQuality,
  startBackgroundDownload,
  subscribeOfflineState
} from '../utils/offlineLibrary';
import {
  exitDocumentFullscreen,
  isFullscreenActive,
  isPipActive as checkPipActive,
  isPipSupported as checkPipSupported,
  onFullscreenChange,
  requestElementFullscreen,
  togglePictureInPicture
} from '../utils/browserCompat';
import {
  formatServerHealthBadge,
  recordServerOutcome,
  shouldSkipServerInAutoFailover
} from '../utils/streamHealth';
import {
  STREAM_RELIABILITY_CONFIG,
  mergeFallbackSubtitles,
  pickHotBackupServer,
  pickInitialServer,
  pickNextHealthyFailoverServer,
  raceHedgedStreamResolvers,
  rankServersByHealth,
  shouldAutoTriggerSubtitleFallback,
  shouldSwapOnSustainedStall
} from '../utils/streamReliability';
import { recordVerifiedStreamResolution } from '../utils/fourKRegistry';

function lockScreenToLandscape(): void {
  try {
    const orientation = window.screen?.orientation as (ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    }) | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      void orientation.lock('landscape').catch(() => {
        // Browsers on desktop or iOS Safari reject orientation.lock gracefully
      });
    }
  } catch {
    // ignore unsupported orientation lock
  }
}

function unlockScreenOrientation(): void {
  try {
    const orientation = window.screen?.orientation as (ScreenOrientation & {
      unlock?: () => void;
    }) | undefined;
    if (orientation && typeof orientation.unlock === 'function') {
      orientation.unlock();
    }
  } catch {
    // ignore unsupported orientation unlock
  }
}

function createOfflineFragmentLoaderClass(blob: Blob, blobUrl: string) {
  const DefaultLoader = Hls.DefaultConfig.loader as unknown as {
    new (config: unknown): {
      load: (context: any, config: any, callbacks: any) => void;
      abort: () => void;
      destroy: () => void;
      stats: any;
      context: any;
    };
  };

  return class OfflineFragmentLoader {
    private delegate: InstanceType<typeof DefaultLoader>;
    private abortedFlag = false;
    public stats: any;
    public context: any;

    constructor(config: unknown) {
      this.delegate = new DefaultLoader(config);
      this.stats = this.delegate.stats;
      this.context = this.delegate.context;
    }

    abort = (): void => {
      this.abortedFlag = true;
      this.delegate.abort?.();
    };

    destroy = (): void => {
      this.abortedFlag = true;
      this.delegate.destroy?.();
    };

    load = (context: any, config: any, callbacks: any): void => {
      if (context?.url === blobUrl && blob) {
        this.context = context;
        this.abortedFlag = false;
        const start = typeof context.rangeStart === 'number' && context.rangeStart >= 0 ? context.rangeStart : 0;
        const end = typeof context.rangeEnd === 'number' && context.rangeEnd > start ? context.rangeEnd : blob.size;
        const sliced = blob.slice(start, end);
        const t0 = performance.now();

        sliced.arrayBuffer().then(
          (buf) => {
            if (this.abortedFlag) return;
            const now = performance.now();
            const stats = this.stats || {
              aborted: false,
              loaded: 0,
              retry: 0,
              total: 0,
              chunkCount: 0,
              bwEstimate: 0,
              loading: { start: t0, first: t0, end: now },
              parsing: { start: 0, end: 0 },
              buffering: { start: 0, first: 0, end: 0 }
            };
            stats.loaded = buf.byteLength;
            stats.total = buf.byteLength;
            stats.chunkCount = 1;
            stats.loading = { start: t0, first: now, end: now };
            this.stats = stats;
            callbacks.onSuccess(
              { url: context.url, data: buf, code: 200 },
              stats,
              context,
              null
            );
          },
          (err) => {
            if (this.abortedFlag) return;
            callbacks.onError(
              { code: 500, text: err?.message || 'Offline slice read error' },
              context,
              null,
              this.stats
            );
          }
        );
        return;
      }
      this.delegate.load(context, config, callbacks);
      this.stats = this.delegate.stats;
      this.context = this.delegate.context;
    };
  };
}

interface VideoPlayerModalProps {
  media: MediaItem | null;
  onClose: () => void;
  onWatchTrailer?: (media: MediaItem) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
  similarItems?: MediaItem[];
  onSelectMedia?: (media: MediaItem) => void;
  isWatchlisted?: boolean;
  onToggleWatchlist?: (id: number | string) => void;
  initialWatchPartyCode?: string | null;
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
  isCustomUpload?: boolean;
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
  onToggleWatchlist,
  initialWatchPartyCode = null
}) => {
  const initialPrefsRef = useRef(loadPlaybackPreferences());
  const [currentServer, setCurrentServer] = useState<PlayerServer>(() =>
    pickInitialServer(AUTO_FAILOVER_ORDER, 'vidqueen_auto')
  );
  const [autoServerSwitch, setAutoServerSwitch] = useState<boolean>(true);
  const [showServerDrawer, setShowServerDrawer] = useState<boolean>(false);
  const [playerOptions, setPlayerOptions] = useState<PlayerOptions>(EMPTY_PLAYER_OPTIONS);
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const [playbackDuration, setPlaybackDuration] = useState<number>(0);
  const [audioBoost, setAudioBoost] = useState<number>(1.0);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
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
  const [playerVolume, setPlayerVolume] = useState<number>(1);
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
  const [selectedQualityHeight, setSelectedQualityHeight] = useState<number | null>(null);
  const [resolvedQualitySources, setResolvedQualitySources] = useState<QualitySourceMap | null>(null);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);
  const [resolvedSeasons, setResolvedSeasons] = useState<Season[]>([]);
  const [isLoadingSeasons, setIsLoadingSeasons] = useState<boolean>(false);
  const [playerAmbientGlow, setPlayerAmbientGlow] = useState<boolean>(
    () => loadStardustySettings().playerAmbientGlow
  );
  const [adsDisabled, setAdsDisabled] = useState<boolean>(
    () => loadStardustySettings().disableAds
  );
  const [activeStudioVideoId, setActiveStudioVideoId] = useState<string | null>(null);
  const [isDescExpanded, setIsDescExpanded] = useState<boolean>(false);
  const [activeAdMode, setActiveAdMode] = useState<PlayerAdMode | null>(null);
  const [rewardAction, setRewardAction] = useState<'priority_pass' | 'batch_season' | null>(null);
  const [priorityPassState, setPriorityPassState] = useState<PriorityPassState>(() =>
    getPriorityPassState()
  );
  const [showPauseAd, setShowPauseAd] = useState<boolean>(false);
  const [pauseAdDismissed, setPauseAdDismissed] = useState<boolean>(false);
  const [pauseAdOfferIndex, setPauseAdOfferIndex] = useState<number>(0);
  const [isPipActive, setIsPipActive] = useState<boolean>(false);
  const [isWatchPartyOpen, setIsWatchPartyOpen] = useState<boolean>(Boolean(initialWatchPartyCode));
  const [partyRoom, setPartyRoom] = useState<WatchPartyRoomSnapshot | null>(null);
  const [partyMembers, setPartyMembers] = useState<WatchPartyMember[]>([]);
  const [partyMessages, setPartyMessages] = useState<WatchPartyChatMessage[]>([]);
  const [partyTypers, setPartyTypers] = useState<WatchPartyTyper[]>([]);
  const [partyConnecting, setPartyConnecting] = useState<boolean>(false);
  const [partyError, setPartyError] = useState<string | null>(null);
  const [unreadPartyCount, setUnreadPartyCount] = useState<number>(0);
  const isWatchPartyOpenRef = useRef<boolean>(isWatchPartyOpen);
  isWatchPartyOpenRef.current = isWatchPartyOpen;
  const partyUserIdRef = useRef<string>(getOrCreateWatchPartyUserId());
  const isRemotePartyActionRef = useRef<boolean>(false);
  const lastRemoteSeekAtRef = useRef<number>(0);
  const lastSyncedPlaybackAtRef = useRef<number>(0);
  const autoJoinedPartyCodeRef = useRef<string | null>(null);
  const [selectedDownloadLang, setSelectedDownloadLang] = useState<{ code: string; label: string; streamUrl?: string }>({
    code: 'orig',
    label: 'Original Audio'
  });
  const [customSkipSegments, setCustomSkipSegments] = useState<EpisodeSkipSegments | null>(null);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number>(
    () => initialPrefsRef.current.subtitleOffsetSec
  );
  const [subtitleFontSize, setSubtitleFontSize] = useState<SubtitleFontSize>(
    () => initialPrefsRef.current.subtitleFontSize
  );
  const [subtitleBgStyle, setSubtitleBgStyle] = useState<SubtitleBgStyle>(
    () => initialPrefsRef.current.subtitleBgStyle
  );
  const [isControlsLocked, setIsControlsLocked] = useState<boolean>(false);
  const [showEndOfSeries, setShowEndOfSeries] = useState<boolean>(false);

  useEffect(() => {
    return subscribeOfflineState((records) => {
      setOfflineRecords(records);
    });
  }, []);

  useEffect(() => {
    const initial = loadStardustySettings();
    setPlayerAmbientGlow(initial.playerAmbientGlow);
    setAdsDisabled(initial.disableAds);
    const handleSettingsChange = (event: Event) => {
      const detail = (event as CustomEvent<StardustySettings>).detail;
      const resolved = detail || loadStardustySettings();
      setPlayerAmbientGlow(Boolean(resolved.playerAmbientGlow));
      setAdsDisabled(Boolean(resolved.disableAds));
      if (resolved.disableAds) {
        setShowPauseAd(false);
        setActiveAdMode((prev) => (prev === 'preroll' || prev === 'midroll' ? null : prev));
      }
    };
    const handleStorage = () => {
      const latestSettings = loadStardustySettings();
      setPlayerAmbientGlow(latestSettings.playerAmbientGlow);
      setAdsDisabled(latestSettings.disableAds);
      if (latestSettings.disableAds) {
        setShowPauseAd(false);
        setActiveAdMode((prev) => (prev === 'preroll' || prev === 'midroll' ? null : prev));
      }
      setShareUnlockState(getShareUnlockState());
    };
    const handleShareUnlock = () => {
      const latest = getShareUnlockState();
      setShareUnlockState(latest);
      if (is1080pUnlocked(latest) && hlsRef.current && selectedQualityHeightRef.current === null) {
        hlsRef.current.autoLevelCapping = -1;
      }
    };
    const handlePriorityPassChange = () => {
      const nextPass = getPriorityPassState();
      setPriorityPassState(nextPass);
      if (isPriorityPassActive(nextPass)) {
        setShowPauseAd(false);
        setActiveAdMode((prev) => (prev === 'preroll' || prev === 'midroll' ? null : prev));
      }
    };
    window.addEventListener('stardusty:settings-changed', handleSettingsChange);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(SHARE_UNLOCK_EVENT, handleShareUnlock);
    window.addEventListener(PRIORITY_PASS_EVENT, handlePriorityPassChange);
    return () => {
      window.removeEventListener('stardusty:settings-changed', handleSettingsChange);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(SHARE_UNLOCK_EVENT, handleShareUnlock);
      window.removeEventListener(PRIORITY_PASS_EVENT, handlePriorityPassChange);
    };
  }, [media?.id]);

  useEffect(() => {
    setIsDescExpanded(false);
  }, [media, selectedSeason, selectedEpisode]);

  useEffect(() => {
    const onFsChange = () => {
      const fsActive = isFullscreenActive(document, videoRef.current);
      setIsFullscreen(fsActive);
      if (fsActive) {
        lockScreenToLandscape();
      } else {
        unlockScreenOrientation();
      }
    };
    const cleanupFs = onFullscreenChange(onFsChange, document);
    const vEl = videoRef.current;
    const onEnterPip = () => setIsPipActive(true);
    const onLeavePip = () => setIsPipActive(false);
    vEl?.addEventListener('enterpictureinpicture', onEnterPip);
    vEl?.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      cleanupFs();
      vEl?.removeEventListener('enterpictureinpicture', onEnterPip);
      vEl?.removeEventListener('leavepictureinpicture', onLeavePip);
      if (isFullscreenActive(document, videoRef.current)) {
        unlockScreenOrientation();
      }
    };
  }, []);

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
  const manualMirrorSelectedRef = useRef<boolean>(false);
  const autoUpgradedUrlsRef = useRef<Set<string>>(new Set());
  const resolvedQualitySourcesRef = useRef<QualitySourceMap | null>(null);
  const activeMediaItemKeyRef = useRef<string>('');
  const activeAdModeRef = useRef<PlayerAdMode | null>(null);
  activeAdModeRef.current = activeAdMode;
  const lastAdPlayedAtRef = useRef<number>(0);
  const hasStartedPlaybackRef = useRef<boolean>(false);
  const customSubtitleBlobUrlsRef = useRef<string[]>([]);
  const pendingSubtitleLabelRef = useRef<string | null>(null);
  const userManualSubtitleChoiceRef = useRef<boolean>(false);
  const preferredSubtitleLangRef = useRef<string | null>(
    initialPrefsRef.current.preferredSubtitleLang
  );
  const userWantsSoundRef = useRef<boolean>(initialPrefsRef.current.userWantsSound);
  const nextEpisodeDismissedRef = useRef<boolean>(false);
  const subtitleOffsetRef = useRef<number>(initialPrefsRef.current.subtitleOffsetSec);
  subtitleOffsetRef.current = subtitleOffsetSec;
  const cueOriginalTimesRef = useRef<WeakMap<TextTrackCue, { start: number; end: number }>>(
    new WeakMap()
  );
  const subtitleFallbackKeysRef = useRef<Set<string>>(new Set());
  const subtitleEpisodeKeyRef = useRef<string>('');
  const stallHotSwapTimerRef = useRef<number | null>(null);
  const stallStartedAtRef = useRef<number | null>(null);
  const stallHotSwapsRef = useRef<number>(0);

  const clearSustainedStallTimer = useCallback(() => {
    if (stallHotSwapTimerRef.current !== null) {
      window.clearTimeout(stallHotSwapTimerRef.current);
      stallHotSwapTimerRef.current = null;
    }
    stallStartedAtRef.current = null;
  }, []);

  useEffect(() => clearSustainedStallTimer, [clearSustainedStallTimer]);

  const applySubtitleOffsetToVideo = useCallback((offsetSec: number) => {
    const video = videoRef.current;
    if (!video?.textTracks) return;
    const dur =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : playbackDurationRef.current || undefined;
    for (let i = 0; i < video.textTracks.length; i++) {
      const track = video.textTracks[i];
      if (!track || track.kind === 'metadata' || !track.cues) continue;
      for (let j = 0; j < track.cues.length; j++) {
        const cue = track.cues[j];
        if (!cue) continue;
        let base = cueOriginalTimesRef.current.get(cue);
        if (!base) {
          base = { start: cue.startTime, end: cue.endTime };
          cueOriginalTimesRef.current.set(cue, base);
        }
        const shifted = computeShiftedCueTimes(base.start, base.end, offsetSec, dur);
        try {
          cue.startTime = shifted.startTime;
          cue.endTime = shifted.endTime;
        } catch {
          // Some browsers expose read-only cues on native HLS tracks
        }
      }
    }
  }, []);

  const handleSubtitleOffsetChange = useCallback(
    (nextRaw: number) => {
      const clamped = clampSubtitleOffset(nextRaw);
      setSubtitleOffsetSec(clamped);
      subtitleOffsetRef.current = clamped;
      savePlaybackPreferences({ subtitleOffsetSec: clamped });
      applySubtitleOffsetToVideo(clamped);
    },
    [applySubtitleOffsetToVideo]
  );

  const handleSubtitleFontSizeChange = useCallback((size: SubtitleFontSize) => {
    setSubtitleFontSize(size);
    savePlaybackPreferences({ subtitleFontSize: size });
  }, []);

  const handleSubtitleBgStyleChange = useCallback((style: SubtitleBgStyle) => {
    setSubtitleBgStyle(style);
    savePlaybackPreferences({ subtitleBgStyle: style });
  }, []);

  useEffect(() => {
    return () => {
      for (const url of customSubtitleBlobUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore revoke errors
        }
      }
      customSubtitleBlobUrlsRef.current = [];
    };
  }, []);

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
    if (video.readyState < 1) return false;
    const dur = video.duration;
    if (!Number.isFinite(dur) || dur <= 0) return false;

    const maxSeek = dur > 2 ? dur - 1.5 : Math.max(0, dur * 0.9);
    const clamped = Math.max(0, Math.min(target, maxSeek));
    if (Math.abs((video.currentTime || 0) - clamped) <= 1.25) {
      pendingResumeTimeRef.current = 0;
      return true;
    }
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

    if (subtitleTracks.length > 0) {
      const pendingLabel = pendingSubtitleLabelRef.current;
      let autoSelectIndex = -1;

      if (pendingLabel) {
        const uploaded = subtitleTracks.find((t) => t.label === pendingLabel);
        if (uploaded) {
          autoSelectIndex = uploaded.index;
          pendingSubtitleLabelRef.current = null;
        }
      } else if (activeSubIndex < 0 && !userManualSubtitleChoiceRef.current) {
        const stickySub = preferredSubtitleLangRef.current;
        if (stickySub === 'off') {
          autoSelectIndex = -1;
        } else {
          const prefSub = stickySub || loadStardustySettings().preferredSubtitle;
          autoSelectIndex = findPreferredSubtitleIndex(subtitleTracks, prefSub);
        }
      }

      if (autoSelectIndex >= 0) {
        if (hls && (hls.subtitleTracks?.length || 0) > 0) {
          hls.subtitleTrack = autoSelectIndex;
          hls.subtitleDisplay = true;
        } else if (video.textTracks) {
          for (let i = 0; i < video.textTracks.length; i++) {
            const track = video.textTracks[i];
            if (!track || track.kind === 'metadata') continue;
            track.mode = i === autoSelectIndex ? 'showing' : 'disabled';
          }
        }
        activeSubIndex = autoSelectIndex;
      }
    }

    if (Math.abs(subtitleOffsetRef.current) >= 0.01) {
      applySubtitleOffsetToVideo(subtitleOffsetRef.current);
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
    const explicitInitialDub =
      media.initialAudioLanguage && media.initialAudioLanguage !== 'original'
        ? media.initialAudioLanguage.trim().toLowerCase()
        : null;
    const savedPrefs = loadPlaybackPreferences();
    preferredDubLangRef.current =
      explicitInitialDub || (isKoreanOnOpen ? 'ko' : savedPrefs.preferredDubLang);
    pendingAudioTrackIndexRef.current = null;
    hasBufferedMediaRef.current = false;
    selectedQualityHeightRef.current = savedPrefs.preferredQualityHeight;
    manualMirrorSelectedRef.current = false;
    autoUpgradedUrlsRef.current.clear();
    resolvedQualitySourcesRef.current = null;
    setSelectedQualityHeight(savedPrefs.preferredQualityHeight);
    setResolvedQualitySources(null);
    setShareUnlockReason(null);
    setShareUnlockState(getShareUnlockState());
    setShowSettingsMenu(false);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setExternalSubtitles([]);
    subtitleEpisodeKeyRef.current = '';
    subtitleFallbackKeysRef.current.clear();
    pendingSubtitleLabelRef.current = null;
    userManualSubtitleChoiceRef.current = false;
    preferredSubtitleLangRef.current = savedPrefs.preferredSubtitleLang;
    nextEpisodeDismissedRef.current = false;
    stallHotSwapsRef.current = 0;
    clearSustainedStallTimer();
    const bestInitialServer = pickInitialServer(AUTO_FAILOVER_ORDER, 'vidqueen_auto');
    if (shouldSkipServerInAutoFailover(currentServer)) {
      setCurrentServer(bestInitialServer);
    }
    setShowEndOfSeries(false);
    setIsControlsLocked(false);
    for (const url of customSubtitleBlobUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore revoke errors
      }
    }
    customSubtitleBlobUrlsRef.current = [];
    setDubTracks([]);
    setActiveDubId(null);
    setIsScanningDubs(false);
    setDubSearchQuery('');
    setStreamError(null);
    setPlaybackDuration(0);
    const isOfflineOpen = Boolean(media.isOffline || media.video_url?.startsWith('blob:'));
    const passSnapshot = getPriorityPassState();
    setPriorityPassState(passSnapshot);
    hasStartedPlaybackRef.current = false;
    setShowPauseAd(false);
    setPauseAdDismissed(false);
    setRewardAction(null);
    const currentAdsDisabled = loadStardustySettings().disableAds;
    const shouldShowPreRoll = shouldTriggerInPlayerAd({
      enabled: MONETIZATION_CONFIG.vastPreRoll.enabled,
      adsDisabled: currentAdsDisabled,
      isOffline: isOfflineOpen,
      isLive: Boolean(media.isLive || media.category === 'livetv'),
      isTrailerOnly: isComingSoonMedia(media),
      passActive: isPriorityPassActive(passSnapshot),
      lastAdPlayedAt: lastAdPlayedAtRef.current,
      cooldownSec: MONETIZATION_CONFIG.vastPreRoll.cooldownSec,
      mediaType: media.media_type,
      seriesEpisodeCount: media.media_type === 'tv' ? getNextSeriesEpisodeNumber() : undefined
    });
    if (shouldShowPreRoll) {
      lastAdPlayedAtRef.current = Date.now();
      setActiveAdMode('preroll');
    } else {
      setActiveAdMode(null);
    }
    setIsStreamLoading(!isOfflineOpen);
    setLoadingStatusText(
      isOfflineOpen ? 'Playing Offline Download' : 'Securing direct HLS stream...'
    );
    setIsPlaying(!shouldShowPreRoll);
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
      recordServerOutcome(normalized, { ok: false });

      if (!autoServerSwitch || triedServersRef.current.size >= 12) {
        setIsStreamLoading(false);
        setStreamError(reason);
        return;
      }

      const nextServer = pickNextHealthyFailoverServer(
        AUTO_FAILOVER_ORDER,
        triedServersRef.current
      );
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
      preferredLang: preferredDubLangRef.current || '',
      isLive: media.isLive ? '1' : '',
      comingSoon: isComingSoonMedia(media) ? '1' : '0',
      streamUrls: (media.liveStreamUrls || []).join('|')
    });

    const clientCacheKey =
      !media.isLive && media.category !== 'livetv' && !preferredDubLangRef.current
        ? buildStreamCacheKey(media, selectedSeason, selectedEpisode, currentServer)
        : '';
    const cachedClientHit =
      clientCacheKey && resolveNonce === 0
        ? findAnyCachedResolvedStreamForEpisode(media, selectedSeason, selectedEpisode, [
            currentServer,
            'vidqueen_auto',
            ...AUTO_FAILOVER_ORDER
          ])
        : null;
    const cachedClientPayload = cachedClientHit?.payload ?? null;

    // Launch /api/subtitles immediately in parallel so English/Spanish tracks are ready by first frame
    const parallelSubKey = `${media.id}:${selectedSeason}:${selectedEpisode}`;
    if (subtitleEpisodeKeyRef.current !== parallelSubKey) {
      subtitleEpisodeKeyRef.current = parallelSubKey;
      setExternalSubtitles((prev) => prev.filter((item) => item.isCustomUpload));
    }
    if (
      shouldAutoTriggerSubtitleFallback({
        embeddedOrServerTrackCount: 0,
        preferredSubtitleLang: preferredSubtitleLangRef.current,
        alreadyAttemptedForKey: subtitleFallbackKeysRef.current.has(parallelSubKey),
        isLiveMedia: Boolean(media.isLive || media.category === 'livetv'),
        isOfflineMedia: Boolean(media.isOffline),
        hasIdentifier: hasRealTmdbId || hasRealImdbId
      })
    ) {
      subtitleFallbackKeysRef.current.add(parallelSubKey);
      const subParams = new URLSearchParams({
        type: isMovie ? 'movie' : 'tv',
        tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
        imdbId: hasRealImdbId ? String(media.imdbId) : '',
        season: String(selectedSeason),
        episode: String(selectedEpisode)
      });
      void haFetchJson<{ subtitles?: ExternalSubtitleTrack[] }>(
        endpointRegistry.resolveApiUrl(`/api/subtitles?${subParams.toString()}`),
        {
          signal: controller.signal,
          timeoutMs: STREAM_RELIABILITY_CONFIG.subtitleFallbackTimeoutMs
        }
      )
        .then((subData) => {
          if (controller.signal.aborted || !Array.isArray(subData?.subtitles)) return;
          const fetchedSubs: ExternalSubtitleTrack[] = subData.subtitles
            .filter((item) => Boolean(item?.url))
            .map((item) => ({
              ...item,
              url: endpointRegistry.resolveMediaAssetUrl(item.url)
            }));
          if (fetchedSubs.length === 0) return;
          setExternalSubtitles((prev) => mergeFallbackSubtitles(prev, fetchedSubs));
        })
        .catch(() => {
          // Silent best-effort parallel subtitle lookup
        });
    }

    const resolveStartedAt = Date.now();
    const fetchServerPayload = (serverId: PlayerServer, signal: AbortSignal) => {
      const serverParams = new URLSearchParams(params);
      serverParams.set('server', serverId);
      const serverCacheKey =
        !media.isLive && media.category !== 'livetv' && !preferredDubLangRef.current
          ? buildStreamCacheKey(media, selectedSeason, selectedEpisode, serverId)
          : '';
      const cachedForServer =
        serverCacheKey && resolveNonce === 0 ? getCachedResolvedStream(serverCacheKey) : null;
      if (cachedForServer) {
        return Promise.resolve(cachedForServer);
      }
      return haFetchJson<any>(
        endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${serverParams.toString()}`),
        {
          signal,
          timeoutMs: 8500
        }
      ).then((payload) => {
        if (
          serverCacheKey &&
          payload &&
          Array.isArray(payload.proxiedStreams) &&
          payload.proxiedStreams.length > 0
        ) {
          setCachedResolvedStream(serverCacheKey, payload);
        }
        return payload;
      });
    };

    const isPlayablePayload = (payload: any) =>
      Boolean(
        (Array.isArray(payload?.proxiedStreams) && payload.proxiedStreams.length > 0) ||
          (typeof payload?.unavailableReason === 'string' && payload.unavailableReason.trim())
      );

    const canUseHedgedRace =
      !cachedClientPayload &&
      resolveNonce === 0 &&
      !media.isLive &&
      media.category !== 'livetv' &&
      !preferredDubLangRef.current &&
      !isComingSoonMedia(media);

    const hedgePool = canUseHedgedRace
      ? rankServersByHealth(
          (['vidbolt', 'vidmario', 'nitro'] as PlayerServer[]).filter(
            (srv) => srv !== currentServer && !triedServersRef.current.has(srv)
          )
        ).slice(0, 1)
      : [];

    let resolvedWinnerServerId: PlayerServer = (cachedClientHit?.serverId as PlayerServer) || currentServer;
    let resolvedWinnerLatencyMs: number | null = null;

    const inflightSharedResolve =
      !cachedClientPayload &&
      resolveNonce === 0 &&
      !media.isLive &&
      media.category !== 'livetv' &&
      !preferredDubLangRef.current &&
      !isComingSoonMedia(media)
        ? getInflightClientResolve(buildEpisodeCoalesceKey(media, selectedSeason, selectedEpisode))
        : null;

    const runFreshResolve = () =>
      canUseHedgedRace && hedgePool.length > 0
        ? raceHedgedStreamResolvers<any>({
            primary: {
              serverId: currentServer,
              run: () => fetchServerPayload(currentServer, controller.signal)
            },
            hedges: hedgePool.map((srv) => ({
              serverId: srv,
              run: () => fetchServerPayload(srv, controller.signal)
            })),
            isPlayable: isPlayablePayload,
            hedgeDelayMs: 1400,
            maxTotalMs: 8500,
            onLateResult: (lateServerId, latePayload) => {
              if (controller.signal.aborted) return;
              const lateKey = buildStreamCacheKey(media, selectedSeason, selectedEpisode, lateServerId as PlayerServer);
              if (latePayload && Array.isArray(latePayload.proxiedStreams) && latePayload.proxiedStreams.length > 0) {
                setCachedResolvedStream(lateKey, latePayload);
              }
            }
          }).then((winner) => {
            if (!winner) {
              throw new Error(`All fast mirrors timed out for ${media.title}.`);
            }
            resolvedWinnerServerId = winner.serverId as PlayerServer;
            resolvedWinnerLatencyMs = winner.latencyMs;
            if (clientCacheKey && Array.isArray(winner.payload?.proxiedStreams) && winner.payload.proxiedStreams.length > 0) {
              setCachedResolvedStream(clientCacheKey, winner.payload);
            }
            return winner.payload;
          })
        : fetchServerPayload(currentServer, controller.signal);

    const resolvePromise = cachedClientPayload
      ? Promise.resolve(cachedClientPayload)
      : inflightSharedResolve
        ? inflightSharedResolve.then((shared) => {
            if (shared && isPlayablePayload(shared)) {
              if (clientCacheKey && Array.isArray(shared.proxiedStreams) && shared.proxiedStreams.length > 0) {
                setCachedResolvedStream(clientCacheKey, shared);
              }
              return shared;
            }
            return runFreshResolve();
          })
        : runFreshResolve();

    resolvePromise
      .then((data) => {
        if (controller.signal.aborted) return;
        const resolveLatencyMs = resolvedWinnerLatencyMs ?? (Date.now() - resolveStartedAt);
        const resolvedUrls: string[] = Array.isArray(data?.proxiedStreams)
          ? data.proxiedStreams
              .filter((u: unknown): u is string => typeof u === 'string' && u.length > 0)
              .map((u: string) => endpointRegistry.resolveMediaAssetUrl(u))
          : [];
        const rawQualSources = data?.qualitySources as QualitySourceMap | undefined;
        let normalizedQualSources: QualitySourceMap | null = null;
        if (rawQualSources && Array.isArray(rawQualSources.availableHeights)) {
          const resolveOpt = (u?: string) => (u ? endpointRegistry.resolveMediaAssetUrl(u) : undefined);
          normalizedQualSources = {
            auto: resolveOpt(rawQualSources.auto),
            '2160': resolveOpt(rawQualSources['2160']),
            '1080': resolveOpt(rawQualSources['1080']),
            '720': resolveOpt(rawQualSources['720']),
            '480': resolveOpt(rawQualSources['480']),
            availableHeights: rawQualSources.availableHeights
          };
          resolvedQualitySourcesRef.current = normalizedQualSources;
          setResolvedQualitySources(normalizedQualSources);
        } else {
          resolvedQualitySourcesRef.current = null;
          setResolvedQualitySources(null);
        }
        const detectedMaxHeight = (() => {
          let maxH = 0;
          if (normalizedQualSources?.['2160']) maxH = Math.max(maxH, 2160);
          if (normalizedQualSources?.['1080']) maxH = Math.max(maxH, 1080);
          if (normalizedQualSources?.['720']) maxH = Math.max(maxH, 720);
          if (normalizedQualSources?.['480']) maxH = Math.max(maxH, 480);
          if (Array.isArray(normalizedQualSources?.availableHeights)) {
            for (const h of normalizedQualSources.availableHeights) {
              if (typeof h === 'number' && h > maxH) maxH = h;
            }
          }
          return maxH;
        })();
        if (resolvedUrls.length > 0) {
          recordServerOutcome(normalizeServerId(resolvedWinnerServerId), {
            ok: true,
            latencyMs: cachedClientPayload ? 180 : resolveLatencyMs,
            maxHeight: detectedMaxHeight || undefined
          });
          if (detectedMaxHeight > 0 && !media.isLive && !media.isOffline) {
            recordVerifiedStreamResolution(media.media_type, media.tmdbId || media.id, detectedMaxHeight);
          }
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
          const isGenuineUnreleased = /coming soon|not aired|scheduled/i.test(data.unavailableReason);
          if (!isGenuineUnreleased && !isComingSoonMedia(media) && triedServersRef.current.size < 2) {
            triggerAutoServerFailover(`Checking backup mirror for ${media.title}...`);
            return;
          }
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
        let effectiveStreamUrls = prioritizeBestQualityStreams(
          resolvedUrls.length > 0 ? resolvedUrls : playableFallbackUrls,
          normalizedQualSources
        );

        setExternalSubtitles((prev) => mergeFallbackSubtitles(prev, subs));

        // Automatically query /api/subtitles in the background if this server returned zero tracks
        const subFallbackKey = `${media.id}:${selectedSeason}:${selectedEpisode}`;
        if (
          shouldAutoTriggerSubtitleFallback({
            embeddedOrServerTrackCount: subs.length,
            preferredSubtitleLang: preferredSubtitleLangRef.current,
            alreadyAttemptedForKey: subtitleFallbackKeysRef.current.has(subFallbackKey),
            isLiveMedia: Boolean(media.isLive || media.category === 'livetv'),
            isOfflineMedia: Boolean(media.isOffline),
            hasIdentifier: hasRealTmdbId || hasRealImdbId
          })
        ) {
          subtitleFallbackKeysRef.current.add(subFallbackKey);
          const subParams = new URLSearchParams({
            type: isMovie ? 'movie' : 'tv',
            tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
            imdbId: hasRealImdbId ? String(media.imdbId) : '',
            season: String(selectedSeason),
            episode: String(selectedEpisode)
          });
          void haFetchJson<{ subtitles?: ExternalSubtitleTrack[] }>(
            endpointRegistry.resolveApiUrl(`/api/subtitles?${subParams.toString()}`),
            {
              signal: controller.signal,
              timeoutMs: STREAM_RELIABILITY_CONFIG.subtitleFallbackTimeoutMs
            }
          )
            .then((subData) => {
              if (controller.signal.aborted || !Array.isArray(subData?.subtitles)) return;
              const fetchedSubs: ExternalSubtitleTrack[] = subData.subtitles
                .filter((item) => Boolean(item?.url))
                .map((item) => ({
                  ...item,
                  url: endpointRegistry.resolveMediaAssetUrl(item.url)
                }));
              if (fetchedSubs.length === 0) return;
              setExternalSubtitles((prev) => mergeFallbackSubtitles(prev, fetchedSubs));
            })
            .catch(() => {
              // Silent best-effort fallback
            });
        }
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
              effectiveStreamUrls = prioritizeBestQualityStreams(
                [defaultDub.streamUrl, ...effectiveStreamUrls],
                normalizedQualSources,
                preferredMatch ? defaultDub.streamUrl : null
              );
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

        manualMirrorSelectedRef.current = false;
        autoUpgradedUrlsRef.current.clear();
        setStreamLinks(effectiveStreamUrls);
        setActiveStreamIndex(0);

        // Pre-warm the healthiest backup server for the CURRENT episode + next episode for zero-stall swaps
        if (!media.isLive && media.category !== 'livetv') {
          globalThis.setTimeout(() => {
            if (controller.signal.aborted) return;
            const hotBackup = pickHotBackupServer(
              AUTO_FAILOVER_ORDER,
              normalizeServerId(currentServer),
              triedServersRef.current
            );
            if (hotBackup) {
              prewarmMediaStream(media, selectedSeason, selectedEpisode, hotBackup);
              prefetchBackupStreamToClientCache(
                media,
                selectedSeason,
                selectedEpisode,
                hotBackup,
                controller.signal
              );
            }
            if (!isMovie) {
              prewarmMediaStream(media, selectedSeason, selectedEpisode + 1, currentServer);
            }
          }, 900);
        }

        // Background scan for ALL dubbed audio languages (Hindi, Malayalam, Indonesian, French, Spanish, Urdu, A-Z)
        if (!media.isLive && media.category !== 'livetv') {
          setIsScanningDubs(true);
          const wantedDubAtStart =
            preferredDubLangRef.current || (currentServer === 'vidhindi' ? 'hi' : null);
          const dubParams = new URLSearchParams({
            type: isMovie ? 'movie' : 'tv',
            imdbId: hasRealImdbId ? String(media.imdbId) : '',
            tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
            season: String(selectedSeason),
            episode: String(selectedEpisode),
            title: media.title,
            category: media.category || '',
            ...(wantedDubAtStart ? { priorityLang: wantedDubAtStart } : {}),
            existingStreams: effectiveStreamUrls.join('|')
          });
          const applyDiscoveredDubMatch = (mergedList: DubLanguageTrack[], langWanted: string): boolean => {
            const matchedTrack = mergedList.find(
              (d) =>
                d.lang === langWanted &&
                (Boolean(d.streamUrl) || typeof d.audioTrackIndex === 'number')
            );
            if (!matchedTrack) return false;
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
              return true;
            }
            if (matchedTrack.streamUrl && matchedTrack.streamUrl !== currentActiveUrl) {
              const nextQualityOrdered = prioritizeBestQualityStreams(
                [matchedTrack.streamUrl, ...effectiveStreamUrls],
                resolvedQualitySourcesRef.current,
                matchedTrack.streamUrl
              );
              if (nextQualityOrdered[0] !== currentActiveUrl) {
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
                setStreamLinks(nextQualityOrdered);
                setActiveStreamIndex(0);
              }
            }
            return true;
          };

          haFetchJson<any>(endpointRegistry.resolveApiUrl(`${API_PATHS.dubLanguages}?${dubParams.toString()}`), {
            signal: controller.signal,
            timeoutMs: 12000
          })
            .then(async (dubData) => {
              if (controller.signal.aborted) return;
              const discovered: DubLanguageTrack[] = Array.isArray(dubData?.dubTracks)
                ? dubData.dubTracks.map((d: DubLanguageTrack) => ({
                    ...d,
                    streamUrl: d.streamUrl ? endpointRegistry.resolveMediaAssetUrl(d.streamUrl) : d.streamUrl
                  }))
                : [];
              let mergedList = deduplicateDubTracks([...initialDubs, ...discovered]);
              if (discovered.length > 0) {
                setDubTracks(mergedList);
              }

              const activeLangWanted =
                preferredDubLangRef.current || (currentServer === 'vidhindi' ? 'hi' : null);
              if (activeLangWanted) {
                const matchedInGeneral = applyDiscoveredDubMatch(mergedList, activeLangWanted);
                if (!matchedInGeneral) {
                  // Run dedicated fast single-language lookup (e.g. Malayalam, Indonesian, or rare A-Z dub)
                  const targetedParams = new URLSearchParams({
                    type: isMovie ? 'movie' : 'tv',
                    imdbId: hasRealImdbId ? String(media.imdbId) : '',
                    tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
                    season: String(selectedSeason),
                    episode: String(selectedEpisode),
                    title: media.title,
                    category: media.category || '',
                    audioLang: activeLangWanted
                  });
                  try {
                    const targetedData = await haFetchJson<any>(
                      endpointRegistry.resolveApiUrl(`/api/resolve-dub?${targetedParams.toString()}`),
                      { signal: controller.signal, timeoutMs: 9000 }
                    );
                    if (controller.signal.aborted) return;
                    const targetedTracks: DubLanguageTrack[] = Array.isArray(targetedData?.dubTracks)
                      ? targetedData.dubTracks.map((d: DubLanguageTrack) => ({
                          ...d,
                          streamUrl: d.streamUrl
                            ? endpointRegistry.resolveMediaAssetUrl(d.streamUrl)
                            : d.streamUrl
                        }))
                      : [];
                    if (targetedTracks.length > 0) {
                      mergedList = deduplicateDubTracks([...mergedList, ...targetedTracks]);
                      setDubTracks(mergedList);
                      applyDiscoveredDubMatch(mergedList, activeLangWanted);
                    }
                  } catch {
                    // ignore optional targeted dub failure
                  }
                }
              } else if (discovered.length > 0) {
                setActiveDubId((prevId) => prevId || discovered[0]?.id || null);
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
      if (activeAdModeRef.current) {
        try {
          video.pause();
        } catch {
          // ignore pause failure
        }
        setIsPlaying(false);
        return;
      }
      video.playbackRate = playbackSpeed;
      if (userWantsSoundRef.current) {
        video.muted = false;
      }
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

    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
    const isMobileDevice =
      typeof navigator !== 'undefined' &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(nav?.userAgent || '');
    const isLowSpecDevice =
      isMobileDevice ||
      (typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 4) ||
      (typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4);
    const useNativeHlsPath = !Hls.isSupported();

    let stallWatchdog: number | null = null;
    const clearStallWatchdog = () => {
      if (stallWatchdog !== null) {
        window.clearTimeout(stallWatchdog);
        stallWatchdog = null;
      }
    };
    const scheduleStallWatchdog = (delayMs: number) => {
      clearStallWatchdog();
      stallWatchdog = window.setTimeout(() => {
        if (cancelled || started || video.readyState >= 2) return;
        // Never time out or switch mirrors while a pre-roll / mid-roll / rewarded ad is holding the video paused
        if (activeAdModeRef.current) {
          scheduleStallWatchdog(2000);
          return;
        }
        advanceMirrorOrFailover(
          isOfflineBlob
            ? 'Offline video timed out before initial frame decoded.'
            : 'Stream timed out before initial frame loaded.'
        );
      }, delayMs);
    };
    scheduleStallWatchdog(
      getStartupWatchdogMs({
        isOffline: isOfflineBlob,
        isMobileOrNativeHls: isMobileDevice || useNativeHlsPath
      })
    );

    const isDirectVideoFile =
      !isOfflineTsBlob &&
      !(isOfflineBlob && Boolean(media.offlineSegments && media.offlineSegments.length > 1)) &&
      (activeUrl.startsWith('blob:') ||
        endpointRegistry.extractPath(activeUrl).startsWith(API_PATHS.mp4Proxy) ||
        /\.mp4(?:$|[?#&%])/i.test(activeUrl));

    // Only apply anonymous CORS on desktop MSE or when Web Audio boost (>1.05x) requires CORS access;
    // leaving it unset on iOS Safari / direct MP4 / Android WebViews prevents unnecessary CORS stalls.
    if (isOfflineBlob || isDirectVideoFile || useNativeHlsPath) {
      video.removeAttribute('crossorigin');
    } else if (audioBoost > 1.05) {
      video.crossOrigin = 'anonymous';
    } else {
      video.removeAttribute('crossorigin');
    }

    if (!isDirectVideoFile && Hls.isSupported()) {
      const isLiveChannel = Boolean(media.isLive || media.category === 'livetv');
      let hlsSourceUrl = activeUrl;
      const offlineBlob = isOfflineBlob ? getOfflineBlobByUrl(activeUrl) : undefined;
      const useOfflineSegmentedVod = isOfflineTsBlob || Boolean(isOfflineBlob && media.offlineSegments?.length);
      if (useOfflineSegmentedVod && typeof URL !== 'undefined') {
        const localPlaylist = buildLocalVodM3u8ForBlob(
          activeUrl,
          media.offlineDurationSec,
          media.offlineSegments
        );
        localM3u8BlobUrl = URL.createObjectURL(
          new Blob([localPlaylist], { type: 'application/vnd.apple.mpegurl' })
        );
        hlsSourceUrl = localM3u8BlobUrl;
      }

      const initialStartPosition =
        pendingResumeTimeRef.current > 0.25 && !isLiveChannel ? pendingResumeTimeRef.current : -1;

      const hls = new Hls({
        enableWorker: typeof Worker !== 'undefined',
        lowLatencyMode: false,
        startPosition: initialStartPosition,
        startFragPrefetch: true,
        capLevelToPlayerSize: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: isLiveChannel ? 8_000_000 : isMobileDevice ? 8_000_000 : 16_000_000,
        abrBandWidthFactor: 0.85,
        abrBandWidthUpFactor: 0.72,
        maxBufferLength: isLiveChannel ? 14 : isLowSpecDevice ? 28 : 54,
        maxMaxBufferLength: isLiveChannel ? 28 : isLowSpecDevice ? 60 : 120,
        backBufferLength: isLiveChannel ? 10 : isLowSpecDevice ? 30 : 60,
        maxBufferSize: isLowSpecDevice ? 55 * 1000 * 1000 : 120 * 1000 * 1000,
        maxBufferHole: 0.5,
        maxFragLookUpTolerance: 0.25,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.18,
        nudgeMaxRetry: 4,
        manifestLoadingTimeOut: isOfflineBlob ? 5000 : 7000,
        manifestLoadingMaxRetry: 2,
        manifestLoadingRetryDelay: 250,
        levelLoadingTimeOut: isOfflineBlob ? 5000 : 7000,
        levelLoadingMaxRetry: 2,
        levelLoadingRetryDelay: 250,
        fragLoadingTimeOut: isOfflineBlob ? 20000 : 9500,
        fragLoadingMaxRetry: isOfflineBlob ? 4 : 3,
        fragLoadingRetryDelay: 250,
        fragLoadingMaxRetryTimeout: 18000,
        ...(offlineBlob && useOfflineSegmentedVod
          ? { fLoader: createOfflineFragmentLoaderClass(offlineBlob, activeUrl) as any }
          : {}),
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
          const wantedCanonical = canonicalizeDubLanguage(wanted, wanted).code;
          const matchedIdx = hls.audioTracks.findIndex((t) => {
            const langRaw = String(t.lang || '').trim();
            const nameRaw = String(t.name || '').trim();
            const resolvedCode = canonicalizeDubLanguage(langRaw || nameRaw, nameRaw || langRaw).code;
            if (resolvedCode === wantedCanonical) return true;
            const combined = `${langRaw} ${nameRaw}`.toLowerCase();
            return combined.startsWith(wanted) || canonicalizeDubLanguage(nameRaw, nameRaw).code === wantedCanonical;
          });
          if (matchedIdx >= 0 && hls.audioTrack !== matchedIdx) {
            hls.audioTrack = matchedIdx;
          }
        }
      };

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;

        // If the current mirror caps below a higher-resolution untried mirror (e.g. 720p vs 1080p/4K),
        // automatically promote the higher-quality mirror by default unless user chose this mirror manually.
        if (
          !isOfflineBlob &&
          !manualMirrorSelectedRef.current &&
          selectedQualityHeightRef.current === null &&
          hls.levels &&
          hls.levels.length > 0
        ) {
          const maxParsedHeight = Math.max(0, ...hls.levels.map((l) => inferLevelHeight(l)));
          const qs = resolvedQualitySourcesRef.current;
          const candidatePool = Array.from(
            new Set([qs?.['2160'], qs?.['1080'], qs?.auto, ...streamLinks].filter((u): u is string => Boolean(u)))
          );
          const higherMirror = candidatePool.find((u) => {
            if (u === activeUrl || autoUpgradedUrlsRef.current.has(u)) return false;
            const hintedHeight = resolveStreamHeightHint(u, qs);
            return maxParsedHeight > 0 && hintedHeight > maxParsedHeight;
          });
          if (higherMirror) {
            autoUpgradedUrlsRef.current.add(activeUrl);
            autoUpgradedUrlsRef.current.add(higherMirror);
            const resumePos = captureResumeTimestamp();
            if (resumePos > 0.25) {
              pendingResumeTimeRef.current = resumePos;
              playbackTimeRef.current = resumePos;
              setPlaybackTime(resumePos);
            }
            const nextOrder = [higherMirror, ...streamLinks.filter((u) => u !== higherMirror)];
            setStreamLinks(nextOrder);
            setActiveStreamIndex(0);
            return;
          }
        }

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
      let mediaRecoveries = 0;
      let stallRecoveries = 0;
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        hasBufferedMediaRef.current = true;
        stallRecoveries = 0;
        mediaRecoveries = 0;
        applyPendingResumeSeek(video);
        if (!started && (video.readyState >= 2 || video.buffered.length > 0)) {
          markReady();
          startPlaybackSafe();
        } else {
          syncPlayerOptions();
        }
      });

      const handleOnlineResume = () => {
        if (cancelled || !hlsRef.current || activeAdModeRef.current) return;
        if (video.readyState < 3 && !video.paused && !video.seeking) {
          try {
            hlsRef.current.startLoad();
          } catch {
            // ignore resume attempt failure
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('online', handleOnlineResume);
      }

      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (cancelled || !data) return;
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
          if (video.seeking) return;
          stallRecoveries += 1;
          if (!video.paused && video.buffered.length > 0 && stallRecoveries < STREAM_FAILOVER_CONFIG.maxStallRecoveriesBeforeSwitch) {
            try {
              video.currentTime = Math.max(0, (video.currentTime || 0) + 0.14);
              if (hlsRef.current) hlsRef.current.startLoad();
            } catch {
              // ignore nudge failure
            }
            return;
          }
          if (
            stallRecoveries >= STREAM_FAILOVER_CONFIG.maxStallRecoveriesBeforeSwitch &&
            !isOfflineBlob &&
            activeStreamIndex + 1 < streamLinks.length
          ) {
            clearStallWatchdog();
            advanceMirrorOrFailover('Buffer stalled on current mirror; switching to faster mirror.');
          }
          return;
        }

        const httpStatus = data.response?.code;
        const isHardHttpFailure = httpStatus === 401 || httpStatus === 403 || httpStatus === 404;
        const isFatalManifest =
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
          data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT;

        if (data.fatal || isHardHttpFailure || (isFatalManifest && data.fatal)) {
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
            mediaRecoveries += 1;
            if (mediaRecoveries === 2) {
              try {
                hls.swapAudioCodec();
              } catch {
                // ignore codec swap unsupported
              }
            }
            hls.recoverMediaError();
            return;
          }
          clearStallWatchdog();
          advanceMirrorOrFailover(`HLS playback error (${data.details || 'network'}).`);
        }
      });

      hls.loadSource(hlsSourceUrl);
      hls.attachMedia(video);

      return () => {
        cancelled = true;
        clearStallWatchdog();
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', handleOnlineResume);
        }
        if (localM3u8BlobUrl && typeof URL !== 'undefined') {
          URL.revokeObjectURL(localM3u8BlobUrl);
        }
        if (hlsRef.current) {
          try {
            hlsRef.current.detachMedia();
            hlsRef.current.destroy();
          } catch {
            // ignore cleanup
          }
          hlsRef.current = null;
        }
      };
    } else {
      // iOS Safari native HLS & direct MP4 playback: ensure CORS attribute never blocks playback
      video.removeAttribute('crossorigin');
      video.src = activeUrl;
      video.load();
      let retriedWithoutCors = false;
      const onLoadedData = () => {
        clearStallWatchdog();
        applyPendingResumeSeek(video);
        markReady();
        startPlaybackSafe();
      };
      const onNativeError = () => {
        if (!retriedWithoutCors && video.hasAttribute('crossorigin')) {
          retriedWithoutCors = true;
          video.removeAttribute('crossorigin');
          video.src = activeUrl;
          video.load();
          return;
        }
        clearStallWatchdog();
        advanceMirrorOrFailover(
          isOfflineBlob
            ? 'Offline video format could not be decoded in this browser.'
            : 'Direct video source failed to load.'
        );
      };
      video.addEventListener('loadeddata', onLoadedData, { once: true });
      video.addEventListener('canplay', onLoadedData, { once: true });
      video.addEventListener('error', onNativeError);

      return () => {
        cancelled = true;
        clearStallWatchdog();
        if (localM3u8BlobUrl && typeof URL !== 'undefined') {
          URL.revokeObjectURL(localM3u8BlobUrl);
        }
        video.removeEventListener('loadeddata', onLoadedData);
        video.removeEventListener('canplay', onLoadedData);
        video.removeEventListener('error', onNativeError);
      };
    }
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
    pendingResumeTimeRef.current = 0;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : playbackDurationRef.current;
    const baseTime = Number.isFinite(video.currentTime) ? video.currentTime : playbackTimeRef.current;
    const maxTarget = dur > 1 ? dur - 0.5 : dur;
    const rawTarget = Math.max(0, baseTime + deltaSeconds);
    const clamped = maxTarget > 0 ? Math.min(maxTarget, rawTarget) : rawTarget;
    try {
      video.currentTime = clamped;
    } catch {
      // ignore if media not yet seekable
    }
    playbackTimeRef.current = clamped;
    setPlaybackTime(clamped);
  }, []);

  const handleSeekTo = (time: number) => {
    const video = videoRef.current;
    if (!video) return;
    pendingResumeTimeRef.current = 0;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : playbackDurationRef.current;
    const maxTarget = dur > 1 ? dur - 0.5 : dur;
    const clamped = Math.max(0, maxTarget > 0 ? Math.min(maxTarget, time) : time);
    try {
      video.currentTime = clamped;
    } catch {
      // ignore if media not yet seekable
    }
    playbackTimeRef.current = clamped;
    setPlaybackTime(clamped);
  };

  const handleToggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    userWantsSoundRef.current = !nextMuted;
    savePlaybackPreferences({ userWantsSound: !nextMuted });
    setIsMuted(nextMuted);
    if (!nextMuted && video.volume === 0) {
      video.volume = 1;
      setPlayerVolume(1);
    }
  }, []);

  const handleVolumeChange = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setPlayerVolume(clamped);
    userWantsSoundRef.current = clamped > 0;
    savePlaybackPreferences({ userWantsSound: clamped > 0 });
    const video = videoRef.current;
    if (video) {
      video.volume = clamped;
      video.muted = clamped === 0;
    }
    setIsMuted(clamped === 0);
  }, []);

  const toggleFullscreen = async () => {
    const container = playerContainerRef.current;
    const videoEl = videoRef.current;
    if (!isFullscreenActive(document, videoEl)) {
      const entered = await requestElementFullscreen(container, videoEl);
      if (entered) {
        lockScreenToLandscape();
      }
    } else {
      unlockScreenOrientation();
      await exitDocumentFullscreen(document, videoEl);
    }
  };

  const togglePip = useCallback(async () => {
    const active = await togglePictureInPicture(videoRef.current);
    setIsPipActive(active || checkPipActive(videoRef.current));
  }, []);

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
    manualMirrorSelectedRef.current = false;
    autoUpgradedUrlsRef.current.clear();
    resolvedQualitySourcesRef.current = null;
    selectedQualityHeightRef.current = null;
    setSelectedQualityHeight(null);
    setResolvedQualitySources(null);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setDubTracks([]);
    setActiveDubId('');
    setDubSearchQuery('');
    setShowSettingsMenu(false);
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

    selectedQualityHeightRef.current = targetHeight;
    setSelectedQualityHeight(targetHeight);
    savePlaybackPreferences({ preferredQualityHeight: targetHeight });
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
        // Bypass Web Audio completely at default 1x so iOS Safari and Android WebViews
        // never route hardware-decoded audio through createMediaElementSource unnecessarily.
        if (nextBoost <= 1.05) {
          if (boostGainNodeRef.current && audioCtxRef.current) {
            boostGainNodeRef.current.gain.setTargetAtTime(1, audioCtxRef.current.currentTime, 0.05);
          }
        } else {
          if (Hls.isSupported() && video.crossOrigin !== 'anonymous') {
            video.crossOrigin = 'anonymous';
          }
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
        }
      } catch {
        // Fallback silently if Web Audio graph is restricted
      }
    }
    onNotify?.({
      title: `Audio boost: ${Math.round(nextBoost)}x`,
      description: nextBoost > 1 ? 'Loudness enhanced directly for speakers & headphones.' : 'Standard volume level.',
      type: 'success'
    });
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
    savePlaybackPreferences({ preferredDubLang: dub.lang });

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
      userManualSubtitleChoiceRef.current = true;
      if (index < 0) {
        preferredSubtitleLangRef.current = 'off';
        savePlaybackPreferences({ preferredSubtitleLang: 'off' });
      } else {
        const chosen = playerOptions.subtitleTracks.find((s) => s.index === index);
        const prefToken = (chosen?.language || chosen?.label || '').trim().toLowerCase() || null;
        preferredSubtitleLangRef.current = prefToken;
        savePlaybackPreferences({ preferredSubtitleLang: prefToken });
      }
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

  const handleUploadSubtitleFile = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        const created = createSubtitleBlobUrl(file.name, rawText);
        customSubtitleBlobUrlsRef.current.push(created.url);
        pendingSubtitleLabelRef.current = created.label;
        userManualSubtitleChoiceRef.current = true;
        setExternalSubtitles((prev) => [
          ...prev,
          {
            label: created.label,
            lang: created.lang,
            url: created.url,
            isCustomUpload: true
          }
        ]);
        window.setTimeout(() => {
          const video = videoRef.current;
          if (video?.textTracks) {
            let matchedIdx = -1;
            for (let i = 0; i < video.textTracks.length; i++) {
              const t = video.textTracks[i];
              if (!t || t.kind === 'metadata') continue;
              const match = t.label === created.label;
              t.mode = match ? 'showing' : 'disabled';
              if (match) matchedIdx = i;
            }
            if (matchedIdx >= 0) {
              pendingSubtitleLabelRef.current = null;
            }
          }
          syncPlayerOptions();
        }, 60);
        onNotify?.({
          title: 'Subtitles Loaded',
          description: `${created.label} is now active.`,
          type: 'success'
        });
      } catch (err) {
        onNotify?.({
          title: 'Subtitle Load Failed',
          description: err instanceof Error ? err.message : 'Choose a valid .srt or .vtt subtitle file.',
          type: 'warning'
        });
      }
    },
    [syncPlayerOptions, onNotify]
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
          handleVolumeChange(nextVol);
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
          handleVolumeChange(nextVol);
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
        void toggleFullscreen();
      } else if (e.key === 'i' || e.key === 'I') {
        if (checkPipSupported(videoRef.current)) {
          e.preventDefault();
          void togglePip();
        }
      } else if (e.key === '0' && !isLiveMedia) {
        e.preventDefault();
        handleSeekTo(0);
      } else if (e.key === '>') {
        e.preventDefault();
        const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
        const idx = speeds.findIndex((s) => s >= playbackSpeed);
        const nextSpeed = speeds[Math.min(speeds.length - 1, idx < 0 ? 3 : idx + 1)];
        handleSpeedSelect(nextSpeed);
        onNotify?.({ title: `Speed ${nextSpeed}x`, type: 'info' });
      } else if (e.key === '<') {
        e.preventDefault();
        const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
        const idx = speeds.findIndex((s) => s >= playbackSpeed);
        const prevSpeed = speeds[Math.max(0, (idx < 0 ? 2 : idx) - 1)];
        handleSpeedSelect(prevSpeed);
        onNotify?.({ title: `Speed ${prevSpeed}x`, type: 'info' });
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
    showDownloadQualityModal,
    showShareModal,
    showSettingsMenu,
    showHotkeysModal,
    showServerDrawer,
    showTitleInfoModal,
    showAudioSubsModal,
    playerOptions,
    handleTogglePlayPause,
    handleSeekRelative,
    handleSubtitleSelect,
    handleVolumeChange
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

  useEffect(() => {
    if (!nextEpisodeTarget || !media || isOfflineMedia || isLiveMedia) return;
    if (playbackDuration <= 30) return;
    const steadyPlayback = playbackTime >= 25;
    const nearEnd =
      playbackTime >= playbackDuration * 0.75 || playbackDuration - playbackTime <= 90;
    if (!steadyPlayback && !nearEnd) return;
    prewarmMediaStream(media, nextEpisodeTarget.season, nextEpisodeTarget.episode, currentServer);
    prefetchBackupStreamToClientCache(media, nextEpisodeTarget.season, nextEpisodeTarget.episode, currentServer);
  }, [nextEpisodeTarget, media, isOfflineMedia, isLiveMedia, playbackDuration, playbackTime, currentServer]);

  const handleTriggerNextEpisode = useCallback(() => {
    if (!nextEpisodeTarget) return;
    flushWatchProgress();
    const { season: nextSeason, episode: nextEp } = nextEpisodeTarget;
    const nextResumeSec = media
      ? getResumeTimestampForItem(media, nextSeason, nextEp)
      : 0;
    const passSnapshot = getPriorityPassState();
    const shouldShowMidRoll = shouldTriggerInPlayerAd({
      enabled: MONETIZATION_CONFIG.vastMidRoll.enabled,
      adsDisabled: loadStardustySettings().disableAds,
      isOffline: isOfflineMedia,
      isLive: isLiveMedia,
      isTrailerOnly: media ? isComingSoonMedia(media) : false,
      passActive: isPriorityPassActive(passSnapshot),
      lastAdPlayedAt: lastAdPlayedAtRef.current,
      cooldownSec: MONETIZATION_CONFIG.vastMidRoll.cooldownSec,
      isEpisodeTransition: true,
      mediaType: media?.media_type,
      seriesEpisodeCount: media?.media_type === 'tv' ? getNextSeriesEpisodeNumber() : undefined
    });
    triedServersRef.current = new Set();
    pendingResumeTimeRef.current = nextResumeSec;
    playbackTimeRef.current = nextResumeSec;
    lastSavedProgressTimeRef.current = nextResumeSec;
    hasStartedPlaybackRef.current = false;
    setShowPauseAd(false);
    setPauseAdDismissed(false);
    if (shouldShowMidRoll) {
      lastAdPlayedAtRef.current = Date.now();
      setActiveAdMode('midroll');
    }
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
    setShowEndOfSeries(false);
    nextEpisodeDismissedRef.current = false;
    userManualSubtitleChoiceRef.current = false;
    onNotify?.({
      title: `Playing S${nextSeason}:E${nextEp}`,
      description: `Loading Season ${nextSeason}, Episode ${nextEp}.`,
      type: 'info'
    });
  }, [nextEpisodeTarget, flushWatchProgress, media, onNotify, isOfflineMedia, isLiveMedia]);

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
    const directCap = consumeCappedDirectLinkIfEligible({
      enabled: MONETIZATION_CONFIG.directLinkCap.enabled,
      adsDisabled: loadStardustySettings().disableAds,
      url: MONETIZATION_CONFIG.directLinkCap.url,
      passActive: isPriorityPassActive(getPriorityPassState())
    });
    if (directCap.triggered && directCap.url && typeof document !== 'undefined') {
      const linkEl = document.createElement('a');
      linkEl.href = directCap.url;
      linkEl.target = '_blank';
      linkEl.rel = 'noopener noreferrer';
      linkEl.style.display = 'none';
      document.body.appendChild(linkEl);
      linkEl.click();
      linkEl.remove();
    }
    const qualityMap: Partial<Record<string, string[]>> = {};
    if (resolvedQualitySources?.['2160']) qualityMap['2160p'] = [resolvedQualitySources['2160']];
    if (resolvedQualitySources?.['1080']) qualityMap['1080p'] = [resolvedQualitySources['1080']];
    if (resolvedQualitySources?.['720']) qualityMap['720p'] = [resolvedQualitySources['720']];
    if (resolvedQualitySources?.['480']) qualityMap['480p'] = [resolvedQualitySources['480']];

    const chosenStreamUrl = selectedDownloadLang.streamUrl || activeUrl;
    onNotify?.({
      title: `Downloading ${qualityOption.label} (${selectedDownloadLang.label})`,
      description: 'You can close this player or browse other movies while it downloads.',
      type: 'info'
    });

    void startBackgroundDownload({
      media,
      season: !isMovie ? selectedSeason : undefined,
      episode: !isMovie ? selectedEpisode : undefined,
      streamUrl: chosenStreamUrl,
      qualitySources: selectedDownloadLang.streamUrl ? undefined : qualityMap,
      qualityOption,
      audioLanguage: selectedDownloadLang.code,
      audioLanguageLabel: selectedDownloadLang.label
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

  const handleBatchSeasonDownload = async () => {
    if (!media || isMovie || isLiveMedia) return;
    const seasonEpisodes = currentEpisodes.slice(0, 6);
    if (seasonEpisodes.length === 0) return;

    setShowDownloadQualityModal(false);
    const activeUrl = streamLinks[activeStreamIndex] || resolvedQualitySources?.auto || '';
    const hasRealImdbId = Boolean(
      media.imdbId &&
        /^tt\d{6,10}$/.test(media.imdbId) &&
        media.imdbId !== `tt${media.tmdbId}` &&
        !/^tt9\d{7,}$/.test(media.imdbId)
    );
    const hasRealTmdbId = Boolean(media.tmdbId && media.tmdbId > 0 && media.tmdbId < 90000000);

    onNotify?.({
      title: `Batch Season ${selectedSeason} queued`,
      description: `Detecting best real quality for ${seasonEpisodes.length} episode${seasonEpisodes.length > 1 ? 's' : ''} in background.`,
      type: 'success'
    });

    for (const ep of seasonEpisodes) {
      let epUrl = ep.episode_number === selectedEpisode ? activeUrl : '';
      let epQualityMap: Partial<Record<string, string[]>> = {};
      let epHeights: number[] = [];

      if (ep.episode_number === selectedEpisode && resolvedQualitySources) {
        if (resolvedQualitySources['2160']) epQualityMap['2160p'] = [resolvedQualitySources['2160']];
        if (resolvedQualitySources['1080']) epQualityMap['1080p'] = [resolvedQualitySources['1080']];
        if (resolvedQualitySources['720']) epQualityMap['720p'] = [resolvedQualitySources['720']];
        if (resolvedQualitySources['480']) epQualityMap['480p'] = [resolvedQualitySources['480']];
        epHeights = resolvedQualitySources.availableHeights || [];
      }

      if (!epUrl) {
        try {
          const epParams = new URLSearchParams({
            type: 'tv',
            imdbId: hasRealImdbId ? String(media.imdbId) : '',
            tmdbId: hasRealTmdbId ? String(media.tmdbId) : '',
            season: String(selectedSeason),
            episode: String(ep.episode_number),
            title: media.title,
            category: media.category || '',
            server: currentServer
          });
          const resolved = await haFetchJson<any>(
            endpointRegistry.resolveApiUrl(`${API_PATHS.resolveStream}?${epParams.toString()}`),
            { timeoutMs: 12000 }
          );
          if (Array.isArray(resolved?.proxiedStreams) && resolved.proxiedStreams[0]) {
            epUrl = endpointRegistry.resolveMediaAssetUrl(resolved.proxiedStreams[0]);
          }
          const qs = resolved?.qualitySources as Record<string, unknown> | undefined;
          if (qs) {
            if (typeof qs['2160'] === 'string' && qs['2160']) epQualityMap['2160p'] = [endpointRegistry.resolveMediaAssetUrl(qs['2160'])];
            if (typeof qs['1080'] === 'string' && qs['1080']) epQualityMap['1080p'] = [endpointRegistry.resolveMediaAssetUrl(qs['1080'])];
            if (typeof qs['720'] === 'string' && qs['720']) epQualityMap['720p'] = [endpointRegistry.resolveMediaAssetUrl(qs['720'])];
            if (typeof qs['480'] === 'string' && qs['480']) epQualityMap['480p'] = [endpointRegistry.resolveMediaAssetUrl(qs['480'])];
            if (Array.isArray(qs.availableHeights)) epHeights = qs.availableHeights as number[];
          }
        } catch {
          // continue resolving remaining episodes
        }
      }
      if (!epUrl) continue;
      const realOptions = getAvailableDownloadQualityOptions({
        qualitySources: epQualityMap,
        levelHeights: epHeights,
        decodedHeight: ep.episode_number === selectedEpisode ? playerOptions.decodedResolution?.height : undefined
      });
      const batchQuality =
        realOptions.find((o) => o.targetHeight === 1080) ||
        realOptions.find((o) => o.targetHeight === 720) ||
        realOptions[0] ||
        DOWNLOAD_QUALITY_OPTIONS[2];
      const finalEpUrl = pickDownloadUrlForQuality(epQualityMap, epUrl, batchQuality.targetHeight);
      void startBackgroundDownload({
        media,
        season: selectedSeason,
        episode: ep.episode_number,
        streamUrl: finalEpUrl,
        qualitySources: epQualityMap,
        qualityOption: batchQuality
      }).catch(() => {});
    }
  };

  const handleOpenRewardedPass = (action: 'priority_pass' | 'batch_season') => {
    const passActiveNow = isPriorityPassActive(getPriorityPassState());
    if (action === 'batch_season' && passActiveNow) {
      void handleBatchSeasonDownload();
      return;
    }
    setShowDownloadQualityModal(false);
    setRewardAction(action);
    setShowPauseAd(false);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    setActiveAdMode('rewarded');
  };

  const handleAdOverlayFinish = (completed: boolean) => {
    const finishedMode = activeAdModeRef.current ?? activeAdMode;
    const pendingReward = rewardAction;
    lastAdPlayedAtRef.current = Date.now();
    activeAdModeRef.current = null;
    setActiveAdMode(null);
    setRewardAction(null);

    if (finishedMode === 'rewarded') {
      if (completed) {
        const nextPass = grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'rewarded');
        setPriorityPassState(nextPass);
        onNotify?.({
          title: '24h 4K Priority Pass Activated',
          description: 'Ad-free 4K streaming and batch downloads unlocked for 24 hours.',
          type: 'success'
        });
        if (pendingReward === 'batch_season') {
          void handleBatchSeasonDownload();
        }
      } else {
        onNotify?.({
          title: 'Rewarded spot canceled',
          description: 'Finish the short spot anytime to unlock your 24h Priority Pass.',
          type: 'info'
        });
      }
    }

    const activeVideo = videoRef.current;
    if (activeVideo && !streamError && !activeStudioVideoId) {
      if (activeVideo.readyState >= 2) {
        setIsStreamLoading(false);
      } else if (hlsRef.current) {
        try {
          hlsRef.current.startLoad(-1);
        } catch {
          // ignore if HLS is already loading
        }
      }
      if (userWantsSoundRef.current) {
        activeVideo.muted = false;
      }
      activeVideo.play().then(() => {
        setIsPlaying(true);
        setIsMuted(activeVideo.muted);
      }).catch(() => {
        const fallbackVideo = videoRef.current;
        if (!fallbackVideo) return;
        fallbackVideo.muted = true;
        setIsMuted(true);
        fallbackVideo.play().then(() => {
          setIsPlaying(true);
        }).catch(() => {
          setIsPlaying(false);
          setIsStreamLoading(false);
        });
      });
    }
  };

  // Pause-Screen Frosted-Glass Ad (triggers cleanly 2s after genuine playback pause)
  useEffect(() => {
    if (
      adsDisabled ||
      !MONETIZATION_CONFIG.pauseAd.enabled ||
      isPlaying ||
      isStreamLoading ||
      Boolean(activeAdMode) ||
      Boolean(streamError) ||
      isOfflineMedia ||
      isLiveMedia ||
      Boolean(activeStudioVideoId) ||
      !hasStartedPlaybackRef.current ||
      showEndOfSeries ||
      pauseAdDismissed
    ) {
      setShowPauseAd(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setShowPauseAd(true);
    }, MONETIZATION_CONFIG.pauseAd.delayMs);
    return () => window.clearTimeout(timer);
  }, [
    adsDisabled,
    isPlaying,
    isStreamLoading,
    activeAdMode,
    streamError,
    isOfflineMedia,
    isLiveMedia,
    activeStudioVideoId,
    showEndOfSeries,
    pauseAdDismissed
  ]);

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
    setShowEndOfSeries(false);
    nextEpisodeDismissedRef.current = false;
    userManualSubtitleChoiceRef.current = false;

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
    const passSnapshot = getPriorityPassState();
    const shouldShowMidRoll = shouldTriggerInPlayerAd({
      enabled: MONETIZATION_CONFIG.vastMidRoll.enabled,
      adsDisabled: loadStardustySettings().disableAds,
      isOffline: isOfflineMedia,
      isLive: isLiveMedia,
      isTrailerOnly: isComingSoonMedia(media),
      passActive: isPriorityPassActive(passSnapshot),
      lastAdPlayedAt: lastAdPlayedAtRef.current,
      cooldownSec: MONETIZATION_CONFIG.vastMidRoll.cooldownSec,
      isEpisodeTransition: true,
      mediaType: media.media_type,
      seriesEpisodeCount: media.media_type === 'tv' ? getNextSeriesEpisodeNumber() : undefined
    });
    triedServersRef.current = new Set();
    pendingResumeTimeRef.current = epResumeSec;
    playbackTimeRef.current = epResumeSec;
    lastSavedProgressTimeRef.current = epResumeSec;
    hasStartedPlaybackRef.current = false;
    setShowPauseAd(false);
    setPauseAdDismissed(false);
    if (shouldShowMidRoll) {
      lastAdPlayedAtRef.current = Date.now();
      setActiveAdMode('midroll');
    }
    setSelectedEpisode(epNumber);
    setPlayerOptions(EMPTY_PLAYER_OPTIONS);
    setStreamLinks([]);
    setActiveStreamIndex(0);
    setStreamError(null);
    setPlaybackTime(epResumeSec);
    setPlaybackDuration(0);
    setIsStreamLoading(true);
    setNextEpisodeCountdown(null);
    setShowEndOfSeries(false);
    nextEpisodeDismissedRef.current = false;
    userManualSubtitleChoiceRef.current = false;
    playerModalRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildCurrentPartyMediaRef = useCallback((): WatchPartyMediaRef => {
    return {
      id: String(media.id),
      tmdbId: media.tmdbId,
      imdbId: media.imdbId,
      media_type: media.media_type,
      title: media.title,
      poster_path: media.poster_path,
      backdrop_path: media.backdrop_path,
      season: media.media_type === 'tv' ? selectedSeason : undefined,
      episode: media.media_type === 'tv' ? selectedEpisode : undefined
    };
  }, [media, selectedSeason, selectedEpisode]);

  // Fetch verified intro/outro timestamps (AniSkip for anime, IntroDB / TheIntroDB for live-action TV)
  useEffect(() => {
    setCustomSkipSegments(null);
    if (!media || media.media_type !== 'tv' || isOfflineMedia || isLiveMedia) return;
    const isAnime =
      media.category === 'anime' ||
      media.genres.some((g) => g.toLowerCase() === 'anime');
    let cancelled = false;
    void fetchSkipSegments({
      title: media.title,
      season: selectedSeason,
      episode: selectedEpisode,
      imdbId: media.imdbId,
      tmdbId: media.tmdbId,
      isAnime
    }).then((res) => {
      if (!cancelled && res) setCustomSkipSegments(res);
    });
    return () => {
      cancelled = true;
    };
  }, [media, selectedSeason, selectedEpisode, isOfflineMedia, isLiveMedia]);

  const isAnimeMedia =
    media.category === 'anime' ||
    media.genres.some((g) => g.toLowerCase() === 'anime');
  const effectiveSkipSegments =
    customSkipSegments ||
    buildDefaultEpisodeSkipSegments(playbackDuration, media.media_type, {
      isAnime: isAnimeMedia
    });
  const activeSkipPrompt =
    !activeAdMode && !streamError && !isStreamLoading && !activeStudioVideoId && !showEndOfSeries
      ? getActiveSkipPrompt(playbackTime, playbackDuration, effectiveSkipSegments)
      : null;

  // Trigger Up Next countdown cleanly before hard black-screen onEnded (during verified credits or last 20s)
  useEffect(() => {
    if (isMovie || isLiveMedia || isOfflineMedia || activeAdMode || streamError || showEndOfSeries) return;
    const autoplayEnabled = loadStardustySettings().autoplayNextEpisode !== false;
    if (
      shouldTriggerUpNextCountdown({
        currentTimeSec: playbackTime,
        durationSec: playbackDuration,
        segments: effectiveSkipSegments,
        hasNextEpisode,
        autoplayEnabled,
        alreadyCountdownActive: nextEpisodeCountdown !== null,
        dismissedForEpisode: nextEpisodeDismissedRef.current
      })
    ) {
      setNextEpisodeCountdown(5);
    }
  }, [
    isMovie,
    isLiveMedia,
    isOfflineMedia,
    activeAdMode,
    streamError,
    showEndOfSeries,
    playbackTime,
    playbackDuration,
    effectiveSkipSegments,
    hasNextEpisode,
    nextEpisodeCountdown
  ]);

  const handleSkipSegmentClick = () => {
    if (!activeSkipPrompt) return;
    if (activeSkipPrompt.kind === 'outro' && hasNextEpisode) {
      handleTriggerNextEpisode();
      return;
    }
    handleSeekTo(activeSkipPrompt.targetSec);
    onNotify?.({
      title: activeSkipPrompt.kind === 'intro' ? 'Skipped Intro' : 'Skipped Outro',
      type: 'info'
    });
  };

  const applyRemotePartyPlayback = useCallback(
    (payload: { isPlaying: boolean; currentTime: number; playbackUpdatedAt?: number }) => {
      const video = videoRef.current;
      if (!video) return;
      isRemotePartyActionRef.current = true;
      const elapsedSec =
        payload.isPlaying && payload.playbackUpdatedAt
          ? Math.max(0, (Date.now() - payload.playbackUpdatedAt) / 1000)
          : 0;
      const targetTime = Math.max(0, payload.currentTime + elapsedSec);
      if (shouldApplyRemoteSeek(video.currentTime || 0, targetTime, 2.2)) {
        try {
          video.currentTime = targetTime;
        } catch {
          // ignore seek errors before metadata is ready
        }
      }
      if (payload.isPlaying && video.paused) {
        void video.play().catch(() => {});
      } else if (!payload.isPlaying && !video.paused) {
        video.pause();
      }
      window.setTimeout(() => {
        isRemotePartyActionRef.current = false;
      }, 650);
    },
    []
  );

  // Subscribe to SSE updates while joined to a Watch Party room
  const partyCode = partyRoom?.code || null;
  useEffect(() => {
    if (!partyCode) return;
    const userId = partyUserIdRef.current;
    const userName = getWatchPartyUserName();
    return subscribeWatchPartyEvents({
      code: partyCode,
      userId,
      userName,
      onState: (snapshot) => {
        setPartyRoom(snapshot);
        setPartyMembers(snapshot.members || []);
        setPartyMessages(snapshot.messages || []);
        setPartyTypers(snapshot.typers || []);
        if (
          snapshot.hostId !== userId &&
          snapshot.hostOnlyControl &&
          snapshot.playbackUpdatedAt > lastSyncedPlaybackAtRef.current &&
          !activeAdModeRef.current
        ) {
          lastSyncedPlaybackAtRef.current = snapshot.playbackUpdatedAt;
          applyRemotePartyPlayback(snapshot);
        }
      },
      onPlayback: (evt) => {
        if (evt.senderId === userId) return;
        lastSyncedPlaybackAtRef.current = Math.max(
          lastSyncedPlaybackAtRef.current,
          evt.playbackUpdatedAt || Date.now()
        );
        applyRemotePartyPlayback(evt);
      },
      onChat: (msg) => {
        setPartyMessages((prev) => appendPartyMessageIdempotent(prev, msg));
        if (!msg.system && msg.senderId !== userId && !isWatchPartyOpenRef.current) {
          setUnreadPartyCount((c) => c + 1);
          const isVoice = msg.kind === 'voice' || Boolean(msg.audioDataUrl);
          onNotify?.({
            title: isVoice ? `${msg.senderName} sent a voice message` : `${msg.senderName}`,
            description: isVoice ? 'Open Watch Party to listen.' : msg.text,
            type: 'info'
          });
        }
      },
      onPresence: (members) => {
        setPartyMembers(members);
      },
      onTyping: (typers) => {
        setPartyTypers(typers);
      },
      onError: () => {
        // SSE auto-reconnects; keep quiet UI
      }
    });
  }, [partyCode, applyRemotePartyPlayback]);

  const handleCreateWatchParty = useCallback(async () => {
    setPartyConnecting(true);
    setPartyError(null);
    try {
      const created = await createWatchPartyRoom({
        userId: partyUserIdRef.current,
        userName: getWatchPartyUserName(),
        media: buildCurrentPartyMediaRef(),
        currentTime: videoRef.current?.currentTime || playbackTimeRef.current || 0
      });
      setPartyRoom(created);
      setPartyMembers(created.members || []);
      setPartyMessages(created.messages || []);
      setPartyTypers(created.typers || []);
      lastSyncedPlaybackAtRef.current = created.playbackUpdatedAt || Date.now();
      onNotify?.({
        title: `Watch Party Created · ${created.code}`,
        description: 'Share the invite link so friends can watch in sync.',
        type: 'success'
      });
    } catch {
      setPartyError('Could not create room right now. Please try again.');
    } finally {
      setPartyConnecting(false);
    }
  }, [buildCurrentPartyMediaRef, onNotify]);

  const handleJoinWatchParty = useCallback(
    async (rawCode: string) => {
      const clean = normalizePartyRoomCode(rawCode);
      if (clean.length < 4) {
        setPartyError('Enter a valid room code.');
        return;
      }
      setPartyConnecting(true);
      setPartyError(null);
      try {
        const snapshot = await sendWatchPartyAction(clean, {
          type: 'join',
          userId: partyUserIdRef.current,
          userName: getWatchPartyUserName()
        });
        if (!snapshot) {
          setPartyError('Room not found or expired.');
          return;
        }
        setPartyRoom(snapshot);
        setPartyMembers(snapshot.members || []);
        setPartyMessages(snapshot.messages || []);
        setPartyTypers(snapshot.typers || []);
        lastSyncedPlaybackAtRef.current = snapshot.playbackUpdatedAt || Date.now();
        applyRemotePartyPlayback(snapshot);
        onNotify?.({
          title: `Joined Watch Party · ${snapshot.code}`,
          description: 'Playback is now synced with the room.',
          type: 'success'
        });
      } catch {
        setPartyError('Unable to join room right now.');
      } finally {
        setPartyConnecting(false);
      }
    },
    [applyRemotePartyPlayback, onNotify]
  );

  // Auto-join if opened from ?party=CODE invite link
  useEffect(() => {
    if (!initialWatchPartyCode) return;
    if (autoJoinedPartyCodeRef.current === initialWatchPartyCode) return;
    autoJoinedPartyCodeRef.current = initialWatchPartyCode;
    setIsWatchPartyOpen(true);
    void handleJoinWatchParty(initialWatchPartyCode);
  }, [initialWatchPartyCode, handleJoinWatchParty]);

  const handleLeaveWatchParty = useCallback(() => {
    if (partyRoom?.code) {
      void sendWatchPartyAction(partyRoom.code, {
        type: 'leave',
        userId: partyUserIdRef.current,
        userName: getWatchPartyUserName()
      });
    }
    setPartyRoom(null);
    setPartyMembers([]);
    setPartyMessages([]);
    setPartyTypers([]);
    setPartyError(null);
    lastSyncedPlaybackAtRef.current = 0;
  }, [partyRoom?.code]);

  const handleSendPartyChat = useCallback(
    async (text: string) => {
      if (!partyRoom?.code) return;
      const messageId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      await sendWatchPartyAction(partyRoom.code, {
        type: 'chat',
        userId: partyUserIdRef.current,
        userName: getWatchPartyUserName(),
        text,
        messageId
      });
    },
    [partyRoom?.code]
  );

  const handleSendPartyVoice = useCallback(
    async (audioDataUrl: string, audioDurationSec: number) => {
      if (!partyRoom?.code) {
        throw new Error('Join or create a Watch Party room first.');
      }
      const messageId = `voice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const snapshot = await sendWatchPartyAction(
        partyRoom.code,
        {
          type: 'voice',
          userId: partyUserIdRef.current,
          userName: getWatchPartyUserName(),
          audioDataUrl,
          audioDurationSec,
          messageId
        },
        { throwOnError: true }
      );
      if (snapshot) {
        setPartyRoom(snapshot);
        setPartyMembers(snapshot.members || []);
        setPartyMessages(snapshot.messages || []);
        setPartyTypers(snapshot.typers || []);
      }
    },
    [partyRoom?.code]
  );

  const handleSendPartyTyping = useCallback(
    (isTyping: boolean) => {
      if (!partyRoom?.code) return;
      void sendWatchPartyAction(partyRoom.code, {
        type: 'typing',
        userId: partyUserIdRef.current,
        userName: getWatchPartyUserName(),
        isTyping
      });
    },
    [partyRoom?.code]
  );

  const handleTogglePartyHostControl = useCallback(async () => {
    if (!partyRoom?.code) return;
    const snapshot = await sendWatchPartyAction(partyRoom.code, {
      type: 'host-lock',
      userId: partyUserIdRef.current,
      userName: getWatchPartyUserName(),
      hostOnlyControl: !partyRoom.hostOnlyControl
    });
    if (snapshot) {
      setPartyRoom(snapshot);
      setPartyMembers(snapshot.members || []);
      setPartyMessages(snapshot.messages || []);
      setPartyTypers(snapshot.typers || []);
    }
  }, [partyRoom?.code, partyRoom?.hostOnlyControl]);

  const handleUpdatePartyDisplayName = useCallback(
    async (name: string) => {
      if (!partyRoom?.code) return;
      const snapshot = await sendWatchPartyAction(partyRoom.code, {
        type: 'join',
        userId: partyUserIdRef.current,
        userName: name
      });
      if (snapshot) {
        setPartyRoom(snapshot);
        setPartyMembers(snapshot.members || []);
      }
    },
    [partyRoom?.code]
  );

  const handleManualPartySync = useCallback(async () => {
    if (!partyRoom?.code) return;
    const latest = await fetchWatchPartyRoom(partyRoom.code);
    if (!latest) {
      setPartyError('Room expired.');
      return;
    }
    setPartyRoom(latest);
    setPartyMembers(latest.members || []);
    setPartyMessages(latest.messages || []);
    setPartyTypers(latest.typers || []);
    lastSyncedPlaybackAtRef.current = latest.playbackUpdatedAt || Date.now();
    applyRemotePartyPlayback(latest);
  }, [partyRoom?.code, applyRemotePartyPlayback]);

  return (
    <div
      ref={playerModalRef}
      data-testid="video-player-modal"
      className="flix-player-modal fixed inset-0 z-[115] h-dvh max-h-dvh min-h-0 flex flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      {/* Floating Back Button matching SweetFox Watch Detail */}
      <button
        type="button"
        onClick={handleClosePlayer}
        className="fixed top-3.5 left-3.5 md:top-6 md:left-8 z-[65] w-10 h-10 rounded-full border border-white/15 bg-[#121216]/85 hover:bg-white/20 text-white backdrop-blur-xl flex items-center justify-center transition-colors cursor-pointer shadow-lg"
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
              data-sub-size={subtitleFontSize}
              data-sub-bg={subtitleBgStyle}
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
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
                <div className="absolute top-3 left-3 z-20 pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded bg-black/85 backdrop-blur-md border border-amber-500/30 text-amber-300 text-[11px] font-semibold tracking-wide shadow-md">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>
                    {isComingSoonMedia(media)
                      ? 'Upcoming Release · Official Preview'
                      : 'Theatrical / Studio HD Presentation'}
                  </span>
                </div>
                <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
                  <a
                    href={`https://www.youtube.com/watch?v=${encodeURIComponent(activeStudioVideoId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-white/20 bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white/90 hover:bg-white/15 backdrop-blur-md transition-colors"
                  >
                    Watch on YouTube
                  </a>
                  {!isComingSoonMedia(media) && (
                    <button
                      type="button"
                      data-testid="studio-fallback-retry-server"
                      onClick={() => {
                        setActiveStudioVideoId(null);
                        triggerAutoServerFailover('Switching to another direct mirror...');
                      }}
                      className="rounded-md border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25 backdrop-blur-md transition-colors cursor-pointer"
                    >
                      Try Another Server
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Native HTML5 Video Element consuming direct .m3u8 / .mp4 streams */}
                <video
                  ref={videoRef}
                  data-testid="native-video-player"
                  poster={posterBackdrop}
                  autoPlay={!activeAdMode}
                  playsInline
                  x-webkit-airplay="allow"
                  preload="auto"
                  crossOrigin={!isOfflineMedia && audioBoost > 1.05 && Hls.isSupported() ? 'anonymous' : undefined}
                  onPlay={() => {
                    if (activeAdModeRef.current) {
                      videoRef.current?.pause();
                      return;
                    }
                    setShowPauseAd(false);
                    setPauseAdDismissed(false);
                    setIsPlaying(true);
                    setIsMuted(Boolean(videoRef.current?.muted));
                    if (
                      partyRoom?.code &&
                      !isRemotePartyActionRef.current &&
                      canUserControlPlayback({ room: partyRoom, userId: partyUserIdRef.current })
                    ) {
                      void sendWatchPartyAction(partyRoom.code, {
                        type: 'play',
                        userId: partyUserIdRef.current,
                        userName: getWatchPartyUserName(),
                        currentTime: videoRef.current?.currentTime || 0
                      });
                    }
                  }}
                  onPause={() => {
                    setIsPlaying(false);
                    setPauseAdOfferIndex((prev) => prev + 1);
                    flushWatchProgress();
                    if (
                      partyRoom?.code &&
                      !isRemotePartyActionRef.current &&
                      !activeAdModeRef.current &&
                      canUserControlPlayback({ room: partyRoom, userId: partyUserIdRef.current })
                    ) {
                      void sendWatchPartyAction(partyRoom.code, {
                        type: 'pause',
                        userId: partyUserIdRef.current,
                        userName: getWatchPartyUserName(),
                        currentTime: videoRef.current?.currentTime || 0
                      });
                    }
                  }}
                  onSeeked={() => {
                    if (
                      partyRoom?.code &&
                      !isRemotePartyActionRef.current &&
                      !activeAdModeRef.current &&
                      canUserControlPlayback({ room: partyRoom, userId: partyUserIdRef.current })
                    ) {
                      const now = Date.now();
                      if (now - lastRemoteSeekAtRef.current >= 450) {
                        lastRemoteSeekAtRef.current = now;
                        void sendWatchPartyAction(partyRoom.code, {
                          type: 'seek',
                          userId: partyUserIdRef.current,
                          userName: getWatchPartyUserName(),
                          currentTime: videoRef.current?.currentTime || 0
                        });
                      }
                    }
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
                    const el = videoRef.current;
                    if (!el || el.readyState >= 3 || el.paused || activeAdModeRef.current) return;
                    setLoadingStatusText('Buffering…');
                    if (stallHotSwapTimerRef.current !== null || isOfflineMedia) return;
                    stallStartedAtRef.current = Date.now();
                    stallHotSwapTimerRef.current = window.setTimeout(() => {
                      stallHotSwapTimerRef.current = null;
                      const vid = videoRef.current;
                      const elapsed = stallStartedAtRef.current
                        ? Date.now() - stallStartedAtRef.current
                        : 0;
                      stallStartedAtRef.current = null;
                      if (!vid || vid.readyState >= 3 || vid.paused) return;
                      if (
                        !shouldSwapOnSustainedStall({
                          stallElapsedMs: elapsed,
                          swapsDoneForEpisode: stallHotSwapsRef.current,
                          isPaused: vid.paused,
                          isAdActive: Boolean(activeAdModeRef.current),
                          isLiveMedia,
                          isOfflineMedia
                        })
                      ) {
                        return;
                      }
                      stallHotSwapsRef.current += 1;
                      if (activeStreamIndex + 1 < streamLinks.length) {
                        const resumePos = captureResumeTimestamp();
                        if (resumePos > 0.25) {
                          pendingResumeTimeRef.current = resumePos;
                          playbackTimeRef.current = resumePos;
                          setPlaybackTime(resumePos);
                        }
                        setLoadingStatusText(
                          `Slow mirror detected · switching (${activeStreamIndex + 2}/${streamLinks.length})...`
                        );
                        setActiveStreamIndex((prev) => prev + 1);
                      } else if (autoServerSwitch) {
                        triggerAutoServerFailover('Stream stalled — switching to a faster server.');
                      }
                    }, STREAM_RELIABILITY_CONFIG.sustainedStallSwapMs);
                  }}
                  onPlaying={() => {
                    clearSustainedStallTimer();
                    if (activeAdModeRef.current) {
                      videoRef.current?.pause();
                      return;
                    }
                    hasStartedPlaybackRef.current = true;
                    setShowPauseAd(false);
                    setPauseAdDismissed(false);
                    setIsStreamLoading(false);
                    setStreamError(null);
                    setIsPlaying(true);
                  }}
                  onEnded={() => {
                    setIsPlaying(false);
                    if (!hasNextEpisode) {
                      flushWatchProgress(true);
                      if (!isLiveMedia && !isOfflineMedia) {
                        setShowPauseAd(false);
                        setShowEndOfSeries(true);
                      }
                      return;
                    }
                    if (
                      loadStardustySettings().autoplayNextEpisode !== false &&
                      !nextEpisodeDismissedRef.current
                    ) {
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



                {!streamError && (
                  <YouTubePlayerHud
                    title={media.title}
                    episodeSubtitle={
                      !isMovie && !isLiveMedia && !isOfflineMedia
                        ? `S${selectedSeason} E${selectedEpisode}${activeEpisodeData?.title ? ` · ${activeEpisodeData.title}` : ''}`
                        : undefined
                    }
                    isPlaying={isPlaying}
                    isMuted={isMuted}
                    volume={playerVolume}
                    playbackTime={playbackTime}
                    playbackDuration={playbackDuration}
                    bufferedFraction={
                      videoRef.current?.buffered?.length && playbackDuration > 0
                        ? videoRef.current.buffered.end(videoRef.current.buffered.length - 1) / playbackDuration
                        : 0
                    }
                    playbackSpeed={playbackSpeed}
                    audioBoost={audioBoost}
                    isTheaterMode={isTheaterMode}
                    isFullscreen={isFullscreen}
                    playerAmbientGlow={playerAmbientGlow}
                    isLiveMedia={isLiveMedia}
                    isOfflineMedia={isOfflineMedia}
                    isStreamLoading={isStreamLoading}
                    hasNextEpisode={hasNextEpisode}
                    showSettingsMenu={showSettingsMenu}
                    onSetShowSettingsMenu={setShowSettingsMenu}
                    audioStatusLabel={audioStatusLabel}
                    activeSubtitleLabel={activeSubtitle?.label ?? 'Off'}
                    activeSubtitleIndex={playerOptions.subtitleIndex}
                    subtitleTracks={playerOptions.subtitleTracks}
                    allDubOptions={allDubOptions}
                    activeDubId={activeDubTrack?.id ?? null}
                    qualities={playerOptions.qualities}
                    decodedResolution={playerOptions.decodedResolution}
                    selectedQualityHeight={selectedQualityHeight}
                    qualityButtonLabel={qualityButtonLabel}
                    shareUnlockState={shareUnlockState}
                    resolvedQualitySources={resolvedQualitySources}
                    streamLinksCount={streamLinks.length}
                    activeStreamIndex={activeStreamIndex}
                    mirrorLabels={streamLinks.map((url) => {
                      const h = resolveStreamHeightHint(url, resolvedQualitySources);
                      if (!h) return null;
                      return h >= 2160 ? '4K' : `${h}p`;
                    })}
                    currentServer={currentServer}
                    activeServerLabel={activeServerChipLabel}
                    autoServerSwitch={autoServerSwitch}
                    quickServers={[...VIDQUEEN_CORE_SERVERS.slice(0, 3), ...VIDQUEEN_PRIMARY_SERVERS.slice(0, 5)]}
                    formatTime={formatPlaybackTime}
                    onTogglePlayPause={handleTogglePlayPause}
                    onSeekRelative={handleSeekRelative}
                    onSeekTo={handleSeekTo}
                    onToggleMute={handleToggleMute}
                    onVolumeChange={handleVolumeChange}
                    onSelectBoost={applyAudioBoostValue}
                    onSelectSubtitle={handleSubtitleSelect}
                    onSelectDub={(dub) => handleDubTrackSelect(dub)}
                    onSelectQuality={handleQualityChange}
                    onSelectMirror={(idx) => {
                      manualMirrorSelectedRef.current = true;
                      selectedQualityHeightRef.current = null;
                      setSelectedQualityHeight(null);
                      const pos = captureResumeTimestamp();
                      if (pos > 0.25) {
                        pendingResumeTimeRef.current = pos;
                        playbackTimeRef.current = pos;
                        setPlaybackTime(pos);
                      }
                      setActiveStreamIndex(idx);
                    }}
                    onSelectSpeed={handleSpeedSelect}
                    onSelectServer={(serverId) => handleServerChange(serverId as PlayerServer, true)}
                    onToggleAutoServerSwitch={() => setAutoServerSwitch((prev) => !prev)}
                    onToggleTheater={() => setIsTheaterMode((prev) => !prev)}
                    onToggleFullscreen={toggleFullscreen}
                    onTogglePip={togglePip}
                    isPipSupported={checkPipSupported(videoRef.current)}
                    isPipActive={isPipActive}
                    onToggleAmbientGlow={() => setPlayerAmbientGlow((prev) => !prev)}
                    onNextEpisode={handleTriggerNextEpisode}
                    onOpenAllAudioSubsModal={() => {
                      if (document.fullscreenElement) {
                        void document.exitFullscreen?.().catch(() => {});
                      }
                      setShowAudioSubsModal(true);
                    }}
                    onOpenAllServersDrawer={() => {
                      if (document.fullscreenElement) {
                        void document.exitFullscreen?.().catch(() => {});
                      }
                      setShowServerDrawer(true);
                    }}
                    onUploadSubtitleFile={handleUploadSubtitleFile}
                    subtitleOffsetSec={subtitleOffsetSec}
                    onChangeSubtitleOffset={handleSubtitleOffsetChange}
                    subtitleFontSize={subtitleFontSize}
                    onChangeSubtitleFontSize={handleSubtitleFontSizeChange}
                    subtitleBgStyle={subtitleBgStyle}
                    onChangeSubtitleBgStyle={handleSubtitleBgStyleChange}
                    isControlsLocked={isControlsLocked}
                    onToggleControlsLocked={() => setIsControlsLocked((prev) => !prev)}
                  />
                )}
              </>
            )}

            {/* Loading / Buffering Overlay */}
            {isStreamLoading && !streamError && !activeStudioVideoId && !activeAdMode && (
              <div
                data-testid="native-player-loading"
                className="absolute inset-0 z-10 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 pointer-events-none"
              >
                <div className="w-10 h-10 border-[3px] border-white border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold text-white/85">{loadingStatusText}</p>
              </div>
            )}

            {/* Layer 1 & 4: In-Player VAST Pre-Roll / Mid-Roll / Rewarded Overlay */}
            {activeAdMode && (
              <PlayerAdOverlay
                mode={activeAdMode}
                rewardLabel={
                  rewardAction === 'batch_season'
                    ? `Season ${selectedSeason} Batch Download + 24h Pass`
                    : '24h 4K Ad-Free Priority Pass'
                }
                onComplete={() => handleAdOverlayFinish(true)}
                onSkip={() => handleAdOverlayFinish(false)}
                onDisableAds={() => {
                  setAdsDisabledSetting(true);
                  setAdsDisabled(true);
                  setShowPauseAd(false);
                  handleAdOverlayFinish(false);
                  onNotify?.({
                    title: 'Ads Disabled',
                    description: 'Pre-roll, pause, and feed ads are turned off in Settings.',
                    type: 'success'
                  });
                }}
              />
            )}

            {/* Layer 2: Monochrome Frosted-Glass Auto-Refreshing Pause-Screen Ad */}
            {!adsDisabled &&
              showPauseAd &&
              !activeAdMode &&
              !streamError &&
              !activeStudioVideoId &&
              MONETIZATION_CONFIG.pauseAd.offers.length > 0 && (
                <PauseScreenAdCard
                  offers={MONETIZATION_CONFIG.pauseAd.offers}
                  initialIndex={pauseAdOfferIndex}
                  refreshIntervalMs={MONETIZATION_CONFIG.pauseAd.refreshIntervalMs}
                  onDismiss={() => {
                    setShowPauseAd(false);
                    setPauseAdDismissed(true);
                  }}
                />
              )}

            {/* #20 Skip Intro / Skip Outro Floating Button */}
            {activeSkipPrompt && (
              <button
                type="button"
                data-testid="skip-intro-outro-button"
                onClick={handleSkipSegmentClick}
                className="absolute right-4 bottom-20 z-[32] inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#0e1017]/92 hover:bg-white hover:text-[#0b0b0d] px-4 py-2 text-xs font-bold text-white shadow-[0_12px_32px_rgba(0,0,0,0.72)] transition-colors cursor-pointer animate-fade-in"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>
                  {activeSkipPrompt.kind === 'outro' && hasNextEpisode
                    ? 'Next Episode'
                    : activeSkipPrompt.label}
                </span>
              </button>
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
                      ? 'Theatrical Exclusive'
                      : 'Source Unavailable'}
                </p>
                <p className="text-xs text-[#a5a5b0] max-w-md">
                  {isOfflineMedia
                    ? streamError
                    : /theatrical|exclusive|coming soon|not yet released/i.test(streamError) || isComingSoonMedia(media)
                      ? streamError
                      : 'Retry or choose another server.'}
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
                          <span>Watch Trailer</span>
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
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowServerDrawer(true)}
                        className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold cursor-pointer"
                      >
                        Choose Server ({STREAMING_SERVERS.length})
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
                    onClick={() => {
                      nextEpisodeDismissedRef.current = true;
                      setNextEpisodeCountdown(null);
                    }}
                    className="px-3 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* End-of-Series / Post-Play Up Next Overlay */}
            {showEndOfSeries && !activeAdMode && (
              <EndOfSeriesOverlay
                currentMedia={media}
                upNextMedia={similarItems[0] || null}
                isWatchlisted={isWatchlisted}
                onToggleWatchlist={onToggleWatchlist}
                onPlayUpNext={(nextItem) => {
                  setShowEndOfSeries(false);
                  flushWatchProgress(true);
                  onSelectMedia?.(nextItem);
                }}
                onReplaySeries={() => {
                  setShowEndOfSeries(false);
                  if (!isMovie) {
                    setSelectedSeason(effectiveSeasons[0]?.season_number || 1);
                    setSelectedEpisode(1);
                    pendingResumeTimeRef.current = 0;
                    playbackTimeRef.current = 0;
                    setPlaybackTime(0);
                    setStreamLinks([]);
                    setActiveStreamIndex(0);
                    setIsStreamLoading(true);
                    setResolveNonce((n) => n + 1);
                  } else {
                    handleSeekTo(0);
                    void videoRef.current?.play().catch(() => {});
                  }
                }}
                onDismiss={() => setShowEndOfSeries(false)}
                onClosePlayer={handleClosePlayer}
              />
            )}
              </div>
            </div>

            {/* Title & Episode Header (SweetFox Watch-module__4kHh8W__head) */}
            <div className="Watch-module__4kHh8W__head">
              <h1 className="Watch-module__4kHh8W__title">
                <span className="flex items-center gap-2.5 flex-wrap">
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
                </span>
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

                <button
                  type="button"
                  onClick={() => {
                    setShareUnlockReason(null);
                    setShowShareModal(true);
                  }}
                  data-testid="player-share-button"
                  className="kw-act"
                  aria-label="Share video"
                  title="Share video link"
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

                {!isLiveMedia && !isOfflineMedia && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsWatchPartyOpen((prev) => {
                        const next = !prev;
                        if (next) setUnreadPartyCount(0);
                        return next;
                      });
                    }}
                    data-testid="player-watch-party-button"
                    className={`kw-act relative ${partyRoom ? 'is-hot' : ''}`}
                    aria-label="Open Watch Party"
                    title="Watch together remotely in a private synced room"
                  >
                    <Users className="w-4 h-4" />
                    <span>{partyRoom ? `Party (${partyMembers.length})` : 'Watch Party'}</span>
                    {unreadPartyCount > 0 && (
                      <span className="ml-1 rounded-full bg-emerald-400 px-1.5 py-0.5 text-[9px] font-black text-[#0b0b0d] tabular-nums">
                        {unreadPartyCount}
                      </span>
                    )}
                  </button>
                )}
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
                                loading={ep.episode_number <= 8 ? 'eager' : 'lazy'}
                                decoding="async"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  const fallback = getOptimizedImageUrl(
                                    media.backdrop_path || media.poster_path,
                                    'w780'
                                  );
                                  const posterFallback = getOptimizedImageUrl(media.poster_path, 'w780');
                                  if (fallback && target.src !== fallback && !target.dataset.epPrimaryFallback) {
                                    target.dataset.epPrimaryFallback = '1';
                                    const fallbackSrcSet = getResponsiveSrcSet(fallback, 'backdrop');
                                    target.srcset = fallbackSrcSet || '';
                                    target.src = fallback;
                                  } else if (
                                    posterFallback &&
                                    target.src !== posterFallback &&
                                    target.dataset.epPrimaryFallback !== '2'
                                  ) {
                                    target.dataset.epPrimaryFallback = '2';
                                    target.srcset = '';
                                    target.src = posterFallback;
                                  } else {
                                    target.style.display = 'none';
                                  }
                                }}
                                className="w-full h-full object-cover hd-thumbnail text-transparent"
                              />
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
                    {similarItems.slice(0, 10).map((item, idx) => {
                      const thumbUrl = getOptimizedImageUrl(
                        item.backdrop_path || item.poster_path,
                        'w780'
                      );
                      const posterFallback = getOptimizedImageUrl(item.poster_path, 'w780');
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
                          <div className="Watch-module__4kHh8W__recArt relative flex items-center justify-center">
                            <Film className="w-5 h-5 text-white/25" aria-hidden="true" />
                            {thumbUrl && (
                              <img
                                src={thumbUrl}
                                alt={item.title}
                                loading={idx < 6 ? 'eager' : 'lazy'}
                                decoding="async"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  if (posterFallback && target.src !== posterFallback && !target.dataset.recFallback) {
                                    target.dataset.recFallback = '1';
                                    target.src = posterFallback;
                                  } else {
                                    target.style.display = 'none';
                                  }
                                }}
                                className="absolute inset-0 w-full h-full object-cover"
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
                            </p>
                            {item.vote_average ? (
                              <p className="text-[12.5px] text-white/55 mt-0.5 tabular-nums">
                                ★ {item.vote_average.toFixed(1)}
                              </p>
                            ) : null}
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
          className="flix-player-dialog-backdrop fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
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
          className="flix-player-dialog-backdrop fixed inset-0 z-[90] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowTitleInfoModal(false)}
        >
          <div
            className="flix-player-dialog rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="font-bold text-white text-sm font-sans flex items-center gap-2">
                <Info className="w-4 h-4 text-white" />
                Details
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
          className="flix-player-dialog-backdrop fixed inset-0 z-[90] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-fade-in"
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
                  Audio &amp; Subtitles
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
                    <span className="text-[10px] text-emerald-400 animate-pulse">Scanning…</span>
                  )}
                </div>
                {allDubOptions.length >= 5 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={dubSearchQuery}
                      onChange={(e) => setDubSearchQuery(e.target.value)}
                      placeholder="Filter languages…"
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
                    <span className="truncate">{sub.label}</span>
                    {playerOptions.subtitleIndex === sub.index && (
                      <Check className="w-3.5 h-3.5 text-white shrink-0" />
                    )}
                  </button>
                ))}
                <label
                  data-testid="upload-subtitle-btn"
                  className="mt-2 w-full text-left px-2.5 py-2 rounded-md flex items-center justify-center gap-2 border border-dashed border-emerald-400/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 hover:border-emerald-400/70 transition-colors cursor-pointer font-semibold"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Load .SRT / .VTT file</span>
                  <input
                    type="file"
                    accept=".srt,.vtt,text/vtt"
                    data-testid="upload-subtitle-input"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        void handleUploadSubtitleFile(file);
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {!isOfflineMedia && (
              <div className="border-t border-neutral-800 pt-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                  All Dubbed Languages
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
                  SERVERS
                </h3>
                <p className="text-[12px] leading-snug text-zinc-400 mt-1">
                  Pick a source. Auto-failover switches automatically if unavailable.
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
                  const health = formatServerHealthBadge(server.id);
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
                        <p className="text-[14px] font-semibold text-white leading-tight truncate flex items-center gap-1.5">
                          <span className="truncate">{server.name}</span>
                          {health && (
                            <span
                              className={`shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                health.status === 'fast' || health.status === 'verified'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : health.status === 'offline'
                                    ? 'bg-red-500/20 text-red-300'
                                    : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {health.label}
                            </span>
                          )}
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
                  const health = formatServerHealthBadge(server.id);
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
                        <p className="text-[14px] font-semibold text-white leading-tight truncate flex items-center gap-1.5">
                          <span className="truncate">{server.name}</span>
                          {health && (
                            <span
                              className={`shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                health.status === 'fast' || health.status === 'verified'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : health.status === 'offline'
                                    ? 'bg-red-500/20 text-red-300'
                                    : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {health.label}
                            </span>
                          )}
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
                  Download Quality
                </h3>
                <p className="text-xs text-white/55 mt-0.5">
                  Downloads continue in the background.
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
              {/* Layer 4: Rewarded 24h 4K Priority Pass & Batch Season Download (Strict Monochrome) */}
              {(() => {
                const passActiveNow = isPriorityPassActive(priorityPassState);
                const passRemaining = formatPriorityPassRemaining(
                  getPriorityPassRemainingMs(priorityPassState)
                );
                return (
                  <div className="space-y-2 pb-2 border-b border-white/10">
                    <button
                      type="button"
                      data-testid="download-rewarded-priority-pass"
                      onClick={() => handleOpenRewardedPass('priority_pass')}
                      className="w-full rounded-xl border border-white/20 bg-[#18181e] hover:bg-[#22222a] hover:border-white/35 px-4 py-3 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white">
                          4K Priority Pass · 24h Ad-Free
                        </p>
                        <p className="text-xs text-white/58 mt-0.5 truncate">
                          {passActiveNow
                            ? `Active · ${passRemaining} remaining · Zero player breaks`
                            : 'Watch 1 short 15s spot to skip all pre-rolls & mid-rolls for 24h'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                          passActiveNow
                            ? 'border border-white/20 bg-white/10 text-white'
                            : 'bg-white text-[#0b0b0d]'
                        }`}
                      >
                        {passActiveNow ? 'Active' : 'Watch 15s Ad'}
                      </span>
                    </button>

                    {!isMovie && currentEpisodes.length > 1 && (
                      <button
                        type="button"
                        data-testid="download-batch-season"
                        onClick={() => handleOpenRewardedPass('batch_season')}
                        className="w-full rounded-xl border border-white/14 bg-[#16161b] hover:bg-[#202028] hover:border-white/30 px-4 py-3 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">
                            Full-Season Batch Download
                          </p>
                          <p className="text-xs text-white/55 mt-0.5 truncate">
                            Save Season {selectedSeason} ({Math.min(6, currentEpisodes.length)} episodes) together
                          </p>
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-white/20 bg-white text-[#0b0b0d] px-3 py-1 text-xs font-bold">
                          <Download className="w-3.5 h-3.5" />
                          <span>{passActiveNow ? 'Save Season' : 'Unlock · 15s Ad'}</span>
                        </span>
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* #24 Ask Audio Language before Download */}
              <div className="rounded-xl border border-white/12 bg-[#16161b] p-3.5 space-y-2">
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Languages className="w-3.5 h-3.5 text-white/80" />
                  <span>Choose Audio Language</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { code: media.original_language || 'orig', label: 'Original Audio', streamUrl: undefined },
                    ...allDubOptions
                      .filter((d) => !d.isOriginal)
                      .slice(0, 8)
                      .map((d) => ({
                        code: d.lang,
                        label: d.languageName || d.label,
                        streamUrl: d.streamUrl
                      }))
                  ].map((opt) => {
                    const active = selectedDownloadLang.code === opt.code && selectedDownloadLang.label === opt.label;
                    return (
                      <button
                        key={`${opt.code}-${opt.label}`}
                        type="button"
                        data-testid={`download-lang-${opt.code}`}
                        onClick={() => setSelectedDownloadLang(opt)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-[#0b0b0d] border-white font-bold'
                            : 'bg-white/[0.05] text-white/75 border-white/12 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(() => {
                const qualityMapForCheck: Partial<Record<string, string[]>> = {};
                if (resolvedQualitySources?.['2160']) qualityMapForCheck['2160p'] = [resolvedQualitySources['2160']];
                if (resolvedQualitySources?.['1080']) qualityMapForCheck['1080p'] = [resolvedQualitySources['1080']];
                if (resolvedQualitySources?.['720']) qualityMapForCheck['720p'] = [resolvedQualitySources['720']];
                if (resolvedQualitySources?.['480']) qualityMapForCheck['480p'] = [resolvedQualitySources['480']];
                const realOptions = getAvailableDownloadQualityOptions({
                  qualitySources: qualityMapForCheck,
                  levelHeights: [
                    ...playerOptions.qualities.map((q) => q.height),
                    ...(resolvedQualitySources?.availableHeights || [])
                  ],
                  decodedHeight: playerOptions.decodedResolution?.height
                });

                if (realOptions.length === 0) {
                  return (
                    <div className="rounded-xl border border-white/10 bg-[#18181e] px-4 py-5 text-center">
                      <p className="text-sm font-semibold text-white">
                        {isStreamLoading ? 'Detecting real available qualities…' : 'Quality list not detected yet'}
                      </p>
                      <p className="text-xs text-white/55 mt-1">
                        Only genuinely available resolutions appear here — we never display fake 4K or 1080p.
                      </p>
                    </div>
                  );
                }

                const maxOpt = realOptions[0];
                return (
                  <>
                    <p className="text-[11px] text-white/55 px-1">
                      Verified source max: <strong className="text-white">{maxOpt.label}</strong>
                    </p>
                    {realOptions.map((opt) => (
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
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {showShareModal && (
        <React.Suspense fallback={null}>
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
        </React.Suspense>
      )}

      {isWatchPartyOpen && (
        <React.Suspense fallback={null}>
          <WatchPartyPanel
            isOpen={isWatchPartyOpen}
            onClose={() => setIsWatchPartyOpen(false)}
            room={partyRoom}
            members={partyMembers}
            messages={partyMessages}
            typers={partyTypers}
            userId={partyUserIdRef.current}
            isConnecting={partyConnecting}
            errorText={partyError}
            onCreateRoom={handleCreateWatchParty}
            onJoinRoom={handleJoinWatchParty}
            onLeaveRoom={handleLeaveWatchParty}
            onSendChat={handleSendPartyChat}
            onSendVoice={handleSendPartyVoice}
            onManualSync={handleManualPartySync}
            onTypingChange={handleSendPartyTyping}
            onToggleHostControl={handleTogglePartyHostControl}
            onUpdateDisplayName={handleUpdatePartyDisplayName}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default VideoPlayerModal;
