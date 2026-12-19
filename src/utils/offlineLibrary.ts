import { MediaItem, OfflineSegmentMeta } from '../types/media';

export interface DownloadQualityOption {
  id: '2160p' | '1080p' | '720p' | '480p';
  label: string;
  sublabel: string;
  targetHeight: number;
}

export const DOWNLOAD_QUALITY_OPTIONS: DownloadQualityOption[] = [
  { id: '2160p', label: '4K Ultra HD', sublabel: 'Best crispness · Large file', targetHeight: 2160 },
  { id: '1080p', label: '1080p Full HD', sublabel: 'Recommended · Sharp & fast', targetHeight: 1080 },
  { id: '720p', label: '720p HD', sublabel: 'Balanced data usage', targetHeight: 720 },
  { id: '480p', label: '480p Data Saver', sublabel: 'Fastest mobile download', targetHeight: 480 }
];

export type OfflineDownloadStatus = 'downloading' | 'ready' | 'error';

export interface OfflineDownloadRecord {
  key: string;
  mediaId: number | string;
  tmdbId: number;
  imdbId: string;
  media_type: 'movie' | 'tv';
  category?: MediaItem['category'];
  title: string;
  poster_path: string;
  backdrop_path: string;
  overview: string;
  genres: string[];
  vote_average: number;
  release_date?: string;
  season?: number;
  episode?: number;
  qualityLabel: string;
  targetHeight: number;
  audioLanguage?: string;
  audioLanguageLabel?: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  durationSec?: number;
  segments?: OfflineSegmentMeta[];
  percent: number;
  phase: 'playlist' | 'downloading' | 'saving' | 'done' | 'error';
  message: string;
  status: OfflineDownloadStatus;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineBlobEntry {
  key: string;
  blob: Blob;
}

export function buildOfflineRecordKey(media: Pick<MediaItem, 'id' | 'media_type'>, season = 1, episode = 1): string {
  return media.media_type === 'tv'
    ? `tv:${media.id}:s${season}:e${episode}`
    : `movie:${media.id}`;
}

export function formatDownloadSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  if (mb >= 10) {
    return `${Math.round(mb)} MB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function pickDownloadUrlForQuality(
  qualitySources: Partial<Record<string, string[]>> | undefined,
  fallbackStreamUrl: string,
  targetHeight: number
): string {
  const candidates: Array<{ height: number; key: string }> = [
    { height: 2160, key: '4K' },
    { height: 2160, key: '2160p' },
    { height: 1080, key: '1080p' },
    { height: 720, key: '720p' },
    { height: 480, key: '480p' },
    { height: 360, key: '360p' }
  ];

  if (qualitySources && typeof qualitySources === 'object') {
    const exactMatch = candidates.find(
      (c) => c.height === targetHeight && Array.isArray(qualitySources[c.key]) && (qualitySources[c.key]?.length || 0) > 0
    );
    if (exactMatch && qualitySources[exactMatch.key]?.[0]) {
      return qualitySources[exactMatch.key]![0];
    }

    // Otherwise choose closest available quality <= targetHeight, else smallest > targetHeight
    const available = candidates
      .filter((c) => Array.isArray(qualitySources[c.key]) && (qualitySources[c.key]?.length || 0) > 0)
      .sort((a, b) => {
        const diffA = Math.abs(a.height - targetHeight);
        const diffB = Math.abs(b.height - targetHeight);
        return diffA - diffB;
      });
    if (available[0] && qualitySources[available[0].key]?.[0]) {
      return qualitySources[available[0].key]![0];
    }
  }

  return fallbackStreamUrl;
}

/**
 * Returns ONLY download quality options backed by genuinely available stream
 * resolutions. Never advertises 4K when the source caps at 1080p or 720p, and
 * never advertises 1080p when the source caps at 720p.
 */
export function getAvailableDownloadQualityOptions(params: {
  qualitySources?: Partial<Record<string, string[]>>;
  levelHeights?: readonly number[];
  decodedHeight?: number;
  maxKnownHeight?: number;
}): DownloadQualityOption[] {
  const detectedHeights = new Set<number>();

  const registerHeight = (h: number) => {
    if (!Number.isFinite(h) || h < 240) return;
    if (h >= 2000) detectedHeights.add(2160);
    else if (h >= 900) detectedHeights.add(1080);
    else if (h >= 600) detectedHeights.add(720);
    else detectedHeights.add(480);
  };

  if (params.qualitySources && typeof params.qualitySources === 'object') {
    for (const [label, urls] of Object.entries(params.qualitySources)) {
      if (!Array.isArray(urls) || urls.length === 0) continue;
      const lower = label.toLowerCase();
      if (lower.includes('4k') || lower.includes('2160')) registerHeight(2160);
      else if (lower.includes('1080')) registerHeight(1080);
      else if (lower.includes('720')) registerHeight(720);
      else if (lower.includes('480') || lower.includes('360')) registerHeight(480);
    }
  }

  if (Array.isArray(params.levelHeights)) {
    for (const h of params.levelHeights) registerHeight(h);
  }

  if (typeof params.decodedHeight === 'number' && params.decodedHeight > 0) {
    registerHeight(params.decodedHeight);
  }

  if (typeof params.maxKnownHeight === 'number' && params.maxKnownHeight > 0) {
    registerHeight(params.maxKnownHeight);
  }

  if (detectedHeights.size === 0) {
    return [];
  }

  const maxDetected = Math.max(...Array.from(detectedHeights));
  return DOWNLOAD_QUALITY_OPTIONS.filter((opt) => {
    // Never show a quality higher than what actually exists in the stream
    if (opt.targetHeight > maxDetected) return false;
    // Always allow 480p as a downscaled/mobile saver when >= 720p exists, or if explicitly present
    if (detectedHeights.has(opt.targetHeight)) return true;
    // Allow lower tiers below the verified max only if HLS/downscale makes sense,
    // except never invent 2160p or 1080p unless explicitly detected.
    if (opt.targetHeight === 480 && maxDetected >= 720) return true;
    if (opt.targetHeight === 720 && maxDetected >= 1080) return true;
    return false;
  });
}

export function detectOfflineVideoMime(
  headerBytes: Uint8Array,
  declaredMime?: string
): 'video/mp2t' | 'video/mp4' {
  // Check ISO BMFF / MP4 'ftyp' box at bytes 4..7 first
  if (
    headerBytes.length >= 8 &&
    headerBytes[4] === 0x66 &&
    headerBytes[5] === 0x74 &&
    headerBytes[6] === 0x79 &&
    headerBytes[7] === 0x70
  ) {
    return 'video/mp4';
  }
  // MPEG-TS sync byte 0x47 at start (and at byte 188 when >= 189 bytes are available)
  if (headerBytes.length >= 1 && headerBytes[0] === 0x47) {
    if (headerBytes.length < 189 || headerBytes[188] === 0x47) {
      return 'video/mp2t';
    }
  }
  if (declaredMime && declaredMime.toLowerCase().includes('mp2t')) {
    return 'video/mp2t';
  }
  return 'video/mp4';
}

export function buildLocalVodM3u8ForBlob(
  segmentBlobUrl: string,
  durationSec?: number,
  segments?: OfflineSegmentMeta[]
): string {
  const validSegments = Array.isArray(segments)
    ? segments.filter((s) => s.length > 0 && Number.isFinite(s.offset) && s.offset >= 0)
    : [];

  if (validSegments.length > 1) {
    const initSeg = validSegments.find((s) => s.isInit);
    const mediaSegs = validSegments.filter((s) => !s.isInit);
    if (mediaSegs.length > 0) {
      const maxDur = Math.max(
        1,
        Math.ceil(mediaSegs.reduce((m, s) => Math.max(m, s.duration || 6), 6))
      );
      const lines = [
        '#EXTM3U',
        '#EXT-X-VERSION:4',
        `#EXT-X-TARGETDURATION:${maxDur}`,
        '#EXT-X-MEDIA-SEQUENCE:0',
        '#EXT-X-PLAYLIST-TYPE:VOD'
      ];
      if (initSeg) {
        lines.push(`#EXT-X-MAP:URI="${segmentBlobUrl}",BYTERANGE="${initSeg.length}@${initSeg.offset}"`);
      }
      for (const seg of mediaSegs) {
        const dur = Number.isFinite(seg.duration) && seg.duration > 0 ? seg.duration : 6;
        lines.push(`#EXTINF:${dur.toFixed(3)},`);
        lines.push(`#EXT-X-BYTERANGE:${seg.length}@${seg.offset}`);
        lines.push(segmentBlobUrl);
      }
      lines.push('#EXT-X-ENDLIST', '');
      return lines.join('\n');
    }
  }

  const safeDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? Math.max(1, Math.ceil(durationSec))
      : 7200;
  return [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${safeDuration}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXTINF:${safeDuration}.0,`,
    segmentBlobUrl,
    '#EXT-X-ENDLIST',
    ''
  ].join('\n');
}

export function extractTsSegmentRangesFromBytes(
  bytes: Uint8Array,
  totalDurationSec?: number
): OfflineSegmentMeta[] {
  const PACKET_SIZE = 188;
  if (bytes.length < PACKET_SIZE * 2 || bytes[0] !== 0x47) return [];

  const boundaries: Array<{ offset: number; pts: number | null }> = [];
  let currentPts: number | null = null;
  let lastBoundaryPts: number | null = null;
  let lastBoundaryOffset = 0;

  for (let pos = 0; pos + PACKET_SIZE <= bytes.length; pos += PACKET_SIZE) {
    if (bytes[pos] !== 0x47) continue;
    const pusi = (bytes[pos + 1] & 0x40) !== 0;
    const pid = ((bytes[pos + 1] & 0x1f) << 8) | bytes[pos + 2];

    if (pusi && pid >= 0x0020 && pid < 0x1fff) {
      const afc = (bytes[pos + 3] >> 4) & 0x03;
      let payloadStart = pos + 4;
      if (afc === 3 || afc === 2) {
        const adaptLen = bytes[pos + 4];
        payloadStart = pos + 5 + adaptLen;
      }
      if (
        payloadStart + 14 <= pos + PACKET_SIZE &&
        bytes[payloadStart] === 0x00 &&
        bytes[payloadStart + 1] === 0x00 &&
        bytes[payloadStart + 2] === 0x01
      ) {
        const streamId = bytes[payloadStart + 3];
        if ((streamId >= 0xe0 && streamId <= 0xef) || (streamId >= 0xc0 && streamId <= 0xdf)) {
          const ptsFlag = bytes[payloadStart + 7] & 0x80;
          if (ptsFlag) {
            const p0 = bytes[payloadStart + 9];
            const p1 = bytes[payloadStart + 10];
            const p2 = bytes[payloadStart + 11];
            const p3 = bytes[payloadStart + 12];
            const p4 = bytes[payloadStart + 13];
            const pts90k =
              ((p0 & 0x0e) * 536870912) +
              ((p1 & 0xff) << 22) +
              ((p2 & 0xfe) << 14) +
              ((p3 & 0xff) << 7) +
              ((p4 & 0xfe) >> 1);
            currentPts = pts90k / 90000;
          }
        }
      }
    }

    if (pid === 0x0000 && pusi) {
      const enoughBytes = pos - lastBoundaryOffset >= 512 * 1024;
      const enoughTime =
        currentPts !== null && lastBoundaryPts !== null && currentPts - lastBoundaryPts >= 4;
      if (pos === 0 || (enoughBytes && (enoughTime || currentPts === null))) {
        boundaries.push({ offset: pos, pts: currentPts });
        lastBoundaryOffset = pos;
        lastBoundaryPts = currentPts;
      }
    }
  }

  if (boundaries.length <= 1) return [];

  const totalBytes = bytes.length;
  const fallbackTotalDur =
    typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0
      ? totalDurationSec
      : Math.max(boundaries.length * 6, 12);

  const segments: OfflineSegmentMeta[] = [];
  for (let i = 0; i < boundaries.length; i++) {
    const start = boundaries[i].offset;
    const end = i + 1 < boundaries.length ? boundaries[i + 1].offset : totalBytes;
    const length = end - start;
    if (length <= 0) continue;

    let dur = 0;
    const curPts = boundaries[i].pts;
    const nextPts = i + 1 < boundaries.length ? boundaries[i + 1].pts : currentPts;
    if (curPts !== null && nextPts !== null && nextPts > curPts && nextPts - curPts < 60) {
      dur = nextPts - curPts;
    } else {
      dur = Math.max(1, (length / totalBytes) * fallbackTotalDur);
    }
    segments.push({ offset: start, length, duration: Number(dur.toFixed(3)) });
  }
  return segments;
}

export function buildOfflineMediaItem(
  record: OfflineDownloadRecord,
  objectUrl?: string,
  detectedMime?: 'video/mp2t' | 'video/mp4',
  durationSec?: number,
  segments?: OfflineSegmentMeta[]
): MediaItem {
  return {
    id: record.mediaId,
    tmdbId: record.tmdbId,
    imdbId: record.imdbId,
    title:
      record.media_type === 'tv' && record.season && record.episode
        ? `${record.title} (S${record.season}:E${record.episode})`
        : record.title,
    overview: record.overview || 'Downloaded for instant offline viewing on Stardusty.',
    backdrop_path: record.backdrop_path || record.poster_path,
    poster_path: record.poster_path || record.backdrop_path,
    media_type: record.media_type,
    category: record.category,
    release_date: record.release_date,
    vote_average: record.vote_average || 8.5,
    vote_count: 100,
    genres: record.genres.length > 0 ? record.genres : ['Offline Download'],
    runtime: record.qualityLabel,
    age_rating: 'Offline',
    match_score: 100,
    badge: `${record.qualityLabel} · Offline`,
    initialSeason: record.season,
    initialEpisode: record.episode,
    video_url: objectUrl,
    isOffline: true,
    offlineMime: detectedMime || (record.mime?.includes('mp2t') ? 'video/mp2t' : 'video/mp4'),
    offlineDurationSec: durationSec ?? record.durationSec,
    offlineSegments: segments ?? record.segments
  };
}

// IndexedDB + In-Memory Background Download Manager
const DB_NAME = 'stardusty_offline_library_v1';
const META_STORE = 'records';
const BLOB_STORE = 'blobs';

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function idbGetAllRecords(): Promise<OfflineDownloadRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as OfflineDownloadRecord[]) : []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function idbPutRecord(record: OfflineDownloadRecord): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

async function idbPutBlob(key: string, blob: Blob): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    tx.objectStore(BLOB_STORE).put({ key, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save offline video'));
  });
}

async function idbGetBlob(key: string): Promise<Blob | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(BLOB_STORE, 'readonly');
      const req = tx.objectStore(BLOB_STORE).get(key);
      req.onsuccess = () => {
        const res = req.result as OfflineBlobEntry | undefined;
        resolve(res?.blob || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbDeleteEntry(key: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
      tx.objectStore(META_STORE).delete(key);
      tx.objectStore(BLOB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore delete errors
  }
}

type OfflineListener = (records: OfflineDownloadRecord[]) => void;

const listeners = new Set<OfflineListener>();
const recordsMap = new Map<string, OfflineDownloadRecord>();
const activeControllers = new Map<string, AbortController>();
const objectUrlCache = new Map<string, string>();
const blobUrlToBlobMap = new Map<string, Blob>();
let initialized = false;

export function getOfflineBlobByUrl(url: string): Blob | undefined {
  return blobUrlToBlobMap.get(url);
}

function getSortedRecords(): OfflineDownloadRecord[] {
  return Array.from(recordsMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function notifyListeners(): void {
  const snapshot = getSortedRecords();
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export async function ensureOfflineLibraryLoaded(): Promise<OfflineDownloadRecord[]> {
  if (!initialized) {
    initialized = true;
    const saved = await idbGetAllRecords();
    for (const rec of saved) {
      // If browser reloaded mid-download, mark interrupted tasks cleanly
      if (rec.status === 'downloading' && !activeControllers.has(rec.key)) {
        const updated: OfflineDownloadRecord = {
          ...rec,
          status: 'error',
          phase: 'error',
          message: 'Interrupted by reload — retry download'
        };
        recordsMap.set(rec.key, updated);
      } else {
        recordsMap.set(rec.key, rec);
      }
    }
    notifyListeners();
  }
  return getSortedRecords();
}

export function subscribeOfflineState(listener: OfflineListener): () => void {
  listeners.add(listener);
  void ensureOfflineLibraryLoaded().then(() => {
    listener(getSortedRecords());
  });
  return () => {
    listeners.delete(listener);
  };
}

export function getOfflineRecordSnapshot(key: string): OfflineDownloadRecord | undefined {
  return recordsMap.get(key);
}

export function cancelBackgroundDownload(key: string): void {
  const controller = activeControllers.get(key);
  if (controller) {
    controller.abort();
    activeControllers.delete(key);
  }
  const existing = recordsMap.get(key);
  if (existing && existing.status === 'downloading') {
    recordsMap.delete(key);
    void idbDeleteEntry(key);
    notifyListeners();
  }
}

export async function deleteOfflineDownload(key: string): Promise<void> {
  const controller = activeControllers.get(key);
  if (controller) {
    controller.abort();
    activeControllers.delete(key);
  }
  const cachedUrl = objectUrlCache.get(key);
  if (cachedUrl && typeof URL !== 'undefined') {
    blobUrlToBlobMap.delete(cachedUrl);
    URL.revokeObjectURL(cachedUrl);
    objectUrlCache.delete(key);
  }
  recordsMap.delete(key);
  await idbDeleteEntry(key);
  notifyListeners();
}

export async function resolveOfflinePlaybackSource(
  key: string
): Promise<{
  url: string;
  mime: 'video/mp2t' | 'video/mp4';
  durationSec?: number;
  segments?: OfflineSegmentMeta[];
} | null> {
  const blob = await idbGetBlob(key);
  if (!blob || typeof URL === 'undefined') return null;
  const rec = recordsMap.get(key);
  let headerBytes = new Uint8Array(0);
  try {
    const slice = blob.slice(0, 256);
    headerBytes = new Uint8Array(await slice.arrayBuffer());
  } catch {
    headerBytes = new Uint8Array(0);
  }
  const detectedMime = detectOfflineVideoMime(headerBytes, blob.type || rec?.mime);

  let segments = rec?.segments;
  if (detectedMime === 'video/mp2t' && (!segments || segments.length <= 1) && blob.size > 0) {
    try {
      const fullBytes = new Uint8Array(await blob.arrayBuffer());
      const extracted = extractTsSegmentRangesFromBytes(fullBytes, rec?.durationSec);
      if (extracted.length > 1) {
        segments = extracted;
        if (rec) {
          const updatedRec: OfflineDownloadRecord = { ...rec, segments: extracted };
          recordsMap.set(key, updatedRec);
          void idbPutRecord(updatedRec);
        }
      }
    } catch {
      // ignore fallback scan errors on oversized blobs
    }
  }

  let url = objectUrlCache.get(key);
  if (!url) {
    url = URL.createObjectURL(blob);
    objectUrlCache.set(key, url);
  }
  blobUrlToBlobMap.set(url, blob);
  return { url, mime: detectedMime, durationSec: rec?.durationSec, segments };
}

export async function resolveOfflinePlaybackUrl(key: string): Promise<string | null> {
  const resolved = await resolveOfflinePlaybackSource(key);
  return resolved?.url || null;
}

export async function saveOfflineItemToDevice(key: string): Promise<boolean> {
  const rec = recordsMap.get(key);
  const blob = await idbGetBlob(key);
  if (!rec || !blob || typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = rec.filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 5000);
  return true;
}

export async function startBackgroundDownload(params: {
  media: MediaItem;
  season?: number;
  episode?: number;
  streamUrl: string;
  qualitySources?: Partial<Record<string, string[]>>;
  qualityOption: DownloadQualityOption;
  audioLanguage?: string;
  audioLanguageLabel?: string;
}): Promise<OfflineDownloadRecord> {
  const { downloadStreamOffline, sanitizeDownloadFilename } = await import('./offlineDownload');
  const season = params.season ?? 1;
  const episode = params.episode ?? 1;
  const key = buildOfflineRecordKey(params.media, season, episode);

  // Cancel existing download for same key if restarting
  const prevController = activeControllers.get(key);
  if (prevController) {
    prevController.abort();
    activeControllers.delete(key);
  }

  const controller = new AbortController();
  activeControllers.set(key, controller);

  const selectedStreamUrl = pickDownloadUrlForQuality(
    params.qualitySources,
    params.streamUrl,
    params.qualityOption.targetHeight
  );

  const baseName = sanitizeDownloadFilename(
    params.media.title,
    params.media.media_type === 'tv' ? season : undefined,
    params.media.media_type === 'tv' ? episode : undefined,
    'mp4'
  );

  const initialRecord: OfflineDownloadRecord = {
    key,
    mediaId: params.media.id,
    tmdbId: params.media.tmdbId,
    imdbId: params.media.imdbId,
    media_type: params.media.media_type,
    category: params.media.category,
    title: params.media.title,
    poster_path: params.media.poster_path,
    backdrop_path: params.media.backdrop_path,
    overview: params.media.overview,
    genres: params.media.genres || [],
    vote_average: params.media.vote_average,
    release_date: params.media.release_date || params.media.first_air_date,
    season: params.media.media_type === 'tv' ? season : undefined,
    episode: params.media.media_type === 'tv' ? episode : undefined,
    qualityLabel: params.qualityOption.label,
    targetHeight: params.qualityOption.targetHeight,
    audioLanguage: params.audioLanguage,
    audioLanguageLabel: params.audioLanguageLabel,
    filename: baseName,
    mime: 'video/mp4',
    sizeBytes: 0,
    percent: 4,
    phase: 'playlist',
    message: `Starting ${params.qualityOption.label} download in background…`,
    status: 'downloading',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  recordsMap.set(key, initialRecord);
  notifyListeners();

  try {
    const result = await downloadStreamOffline({
      streamUrl: selectedStreamUrl,
      title: `${params.media.title} ${params.qualityOption.id}`,
      season: params.media.media_type === 'tv' ? season : undefined,
      episode: params.media.media_type === 'tv' ? episode : undefined,
      signal: controller.signal,
      targetHeight: params.qualityOption.targetHeight,
      autoSaveFile: false,
      onProgress: (p) => {
        const current = recordsMap.get(key) || initialRecord;
        const statusMsg = p.completedSegments && p.totalSegments
          ? `Downloading ${p.completedSegments}/${p.totalSegments} (${formatDownloadSize(p.downloadedBytes)})`
          : `Downloading ${formatDownloadSize(p.downloadedBytes)}…`;
        const updated: OfflineDownloadRecord = {
          ...current,
          sizeBytes: p.downloadedBytes || current.sizeBytes,
          percent: Math.max(4, Math.min(98, p.percent)),
          phase: p.percent >= 98 ? 'saving' : 'downloading',
          message: statusMsg,
          updatedAt: Date.now()
        };
        recordsMap.set(key, updated);
        notifyListeners();
      }
    });

    await idbPutBlob(key, result.blob);
    const oldUrl = objectUrlCache.get(key);
    if (oldUrl && typeof URL !== 'undefined') {
      blobUrlToBlobMap.delete(oldUrl);
      URL.revokeObjectURL(oldUrl);
    }
    if (typeof URL !== 'undefined') {
      const freshUrl = URL.createObjectURL(result.blob);
      objectUrlCache.set(key, freshUrl);
      blobUrlToBlobMap.set(freshUrl, result.blob);
    }

    const doneRecord: OfflineDownloadRecord = {
      ...(recordsMap.get(key) || initialRecord),
      filename: result.filename,
      mime: result.mime,
      sizeBytes: result.bytes,
      durationSec: result.durationSec,
      segments: result.segments,
      percent: 100,
      phase: 'done',
      status: 'ready',
      message: `Saved offline (${formatDownloadSize(result.bytes)})`,
      updatedAt: Date.now()
    };

    recordsMap.set(key, doneRecord);
    await idbPutRecord(doneRecord);
    notifyListeners();
    return doneRecord;
  } catch (err) {
    if (controller.signal.aborted) {
      throw err;
    }
    const errMessage = err instanceof Error ? err.message : 'Download failed';
    const failRecord: OfflineDownloadRecord = {
      ...(recordsMap.get(key) || initialRecord),
      status: 'error',
      phase: 'error',
      message: errMessage,
      updatedAt: Date.now()
    };
    recordsMap.set(key, failRecord);
    notifyListeners();
    throw err;
  } finally {
    if (activeControllers.get(key) === controller) {
      activeControllers.delete(key);
    }
  }
}
