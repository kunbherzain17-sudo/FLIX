import { OfflineSegmentMeta } from '../types/media';

export interface ParsedPlaylistSegment {
  url: string;
  duration: number;
  isInit?: boolean;
}

export function sanitizeDownloadFilename(
  title: string,
  season?: number,
  episode?: number,
  ext = 'mp4'
): string {
  const cleanTitle = (title || 'Stardusty-Video')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72) || 'Stardusty-Video';

  const episodeTag =
    typeof season === 'number' && typeof episode === 'number' && season > 0 && episode > 0
      ? `-S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
      : '';

  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  return `${cleanTitle}${episodeTag}-Stardusty.${safeExt}`;
}

export function resolvePlaylistUrl(baseUrl: string, line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

export function pickVariantForQuality(
  m3u8Text: string,
  masterUrl: string,
  targetHeight?: number
): string | null {
  if (!m3u8Text || !m3u8Text.includes('#EXT-X-STREAM-INF')) return null;
  const lines = m3u8Text.split(/\r?\n/);
  const variants: { url: string; height: number; bandwidth: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF')) continue;

    let height = 0;
    const resMatch = line.match(/RESOLUTION=\d+x(\d+)/i);
    if (resMatch) height = Number(resMatch[1]) || 0;

    let bandwidth = 0;
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    if (bwMatch) bandwidth = Number(bwMatch[1]) || 0;

    let uriLine = '';
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j].trim();
      if (!candidate) continue;
      if (candidate.startsWith('#')) continue;
      uriLine = candidate;
      break;
    }

    if (!uriLine) continue;
    variants.push({
      url: resolvePlaylistUrl(masterUrl, uriLine),
      height,
      bandwidth
    });
  }

  if (variants.length === 0) return null;

  if (targetHeight && targetHeight > 0) {
    const knownHeights = variants.filter((v) => v.height > 0);
    if (knownHeights.length > 0) {
      const underOrEqual = knownHeights
        .filter((v) => v.height <= targetHeight)
        .sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));
      if (underOrEqual.length > 0) {
        return underOrEqual[0].url;
      }
      const smallestAbove = knownHeights.sort((a, b) => (a.height - b.height) || (b.bandwidth - a.bandwidth));
      return smallestAbove[0].url;
    }
  }

  variants.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));
  return variants[0].url;
}

export function pickBestVariantFromMasterM3u8(m3u8Text: string, masterUrl: string): string | null {
  return pickVariantForQuality(m3u8Text, masterUrl);
}

export function parseMediaSegmentsWithDurationsFromM3u8(
  m3u8Text: string,
  playlistUrl: string
): ParsedPlaylistSegment[] {
  if (!m3u8Text) return [];
  const lines = m3u8Text.split(/\r?\n/);
  const segments: ParsedPlaylistSegment[] = [];
  let pendingDuration = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const match = line.match(/^#EXTINF:\s*([\d.]+)/i);
      const val = match ? Number(match[1]) : 0;
      if (Number.isFinite(val) && val > 0) {
        pendingDuration = val;
      }
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const uriMatch = line.match(/URI="([^"]+)"/i);
      if (uriMatch?.[1]) {
        const resolved = resolvePlaylistUrl(playlistUrl, uriMatch[1]);
        if (resolved) segments.push({ url: resolved, duration: 0, isInit: true });
      }
      continue;
    }
    if (line.startsWith('#')) continue;
    const resolved = resolvePlaylistUrl(playlistUrl, line);
    if (resolved) {
      segments.push({
        url: resolved,
        duration: pendingDuration > 0 ? pendingDuration : 6,
        isInit: false
      });
      pendingDuration = 0;
    }
  }

  return segments;
}

export function parseMediaSegmentsFromM3u8(m3u8Text: string, playlistUrl: string): string[] {
  return parseMediaSegmentsWithDurationsFromM3u8(m3u8Text, playlistUrl).map((s) => s.url);
}

export interface OfflineDownloadProgress {
  percent: number;
  downloadedBytes: number;
  completedSegments?: number;
  totalSegments?: number;
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  globalThis.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
}

export async function downloadStreamOffline(params: {
  streamUrl: string;
  title: string;
  season?: number;
  episode?: number;
  targetHeight?: number;
  autoSaveFile?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: OfflineDownloadProgress) => void;
}): Promise<{
  filename: string;
  bytes: number;
  blob: Blob;
  mime: string;
  durationSec?: number;
  segments?: OfflineSegmentMeta[];
}> {
  const { streamUrl, title, season, episode, targetHeight, autoSaveFile = true, signal, onProgress } = params;
  if (!streamUrl) {
    throw new Error('No playable stream is ready to download yet.');
  }

  const isMp4 = /\.mp4(?:$|[?#&%])/i.test(streamUrl) || streamUrl.includes('/api/mp4-proxy');
  onProgress?.({ percent: 1, downloadedBytes: 0 });

  if (isMp4) {
    const response = await fetch(streamUrl, { signal, credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Download failed (HTTP ${response.status})`);
    }
    const contentLength = Number(response.headers.get('content-length') || 0);
    const reader = response.body?.getReader();

    let downloadedBytes = 0;
    const chunks: Uint8Array[] = [];

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          downloadedBytes += value.byteLength;
          const percent = contentLength > 0
            ? Math.min(99, Math.max(2, Math.round((downloadedBytes / contentLength) * 100)))
            : Math.min(95, Math.max(5, Math.round((downloadedBytes / (10 * 1024 * 1024)) * 100)));
          onProgress?.({ percent, downloadedBytes });
        }
      }
    } else {
      const buf = new Uint8Array(await response.arrayBuffer());
      chunks.push(buf);
      downloadedBytes = buf.byteLength;
    }

    const mime = 'video/mp4';
    const blob = new Blob(chunks as unknown as BlobPart[], { type: mime });
    const filename = sanitizeDownloadFilename(title, season, episode, 'mp4');
    if (autoSaveFile) {
      triggerBrowserBlobDownload(blob, filename);
    }
    onProgress?.({ percent: 100, downloadedBytes });
    return { filename, bytes: downloadedBytes, blob, mime };
  }

  // HLS (.m3u8) direct blob assembly
  let activePlaylistUrl = streamUrl;
  const initialRes = await fetch(activePlaylistUrl, { signal, credentials: 'same-origin' });
  if (!initialRes.ok) {
    throw new Error(`Playlist request failed (HTTP ${initialRes.status})`);
  }
  let playlistText = await initialRes.text();

  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const pickedVariant = pickVariantForQuality(playlistText, activePlaylistUrl, targetHeight);
    if (!pickedVariant) {
      throw new Error('Could not find a downloadable stream variant.');
    }
    activePlaylistUrl = pickedVariant;
    const variantRes = await fetch(activePlaylistUrl, { signal, credentials: 'same-origin' });
    if (!variantRes.ok) {
      throw new Error(`Variant playlist failed (HTTP ${variantRes.status})`);
    }
    playlistText = await variantRes.text();
  }

  let totalDurationSec = 0;
  for (const line of playlistText.split(/\r?\n/)) {
    const match = line.trim().match(/^#EXTINF:\s*([\d.]+)/i);
    if (match) {
      const val = Number(match[1]);
      if (Number.isFinite(val) && val > 0) totalDurationSec += val;
    }
  }

  const parsedSegments = parseMediaSegmentsWithDurationsFromM3u8(playlistText, activePlaylistUrl);
  if (parsedSegments.length === 0) {
    throw new Error('No downloadable media segments were found.');
  }

  const segmentBuffers = new Array<Uint8Array>(parsedSegments.length);
  let completed = 0;
  let downloadedBytes = 0;
  let cursor = 0;
  const concurrency = Math.min(4, parsedSegments.length);

  const worker = async () => {
    while (cursor < parsedSegments.length) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const idx = cursor++;
      const segEntry = parsedSegments[idx];
      const segRes = await fetch(segEntry.url, { signal, credentials: 'same-origin' });
      if (!segRes.ok) {
        throw new Error(`Segment ${idx + 1} failed (HTTP ${segRes.status})`);
      }
      const bytes = new Uint8Array(await segRes.arrayBuffer());
      segmentBuffers[idx] = bytes;
      downloadedBytes += bytes.byteLength;
      completed += 1;
      onProgress?.({
        percent: Math.min(99, Math.max(2, Math.round((completed / parsedSegments.length) * 100))),
        downloadedBytes,
        completedSegments: completed,
        totalSegments: parsedSegments.length
      });
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const segmentIndex: OfflineSegmentMeta[] = [];
  let runningOffset = 0;
  for (let i = 0; i < parsedSegments.length; i++) {
    const len = segmentBuffers[i]?.byteLength || 0;
    segmentIndex.push({
      offset: runningOffset,
      length: len,
      duration: parsedSegments[i].duration,
      ...(parsedSegments[i].isInit ? { isInit: true } : {})
    });
    runningOffset += len;
  }

  const isFmp4 = parsedSegments.some((s) => /\.m4s|\.mp4/i.test(s.url) || s.isInit);
  const mime = isFmp4 ? 'video/mp4' : 'video/mp2t';
  const ext = isFmp4 ? 'mp4' : 'ts';
  const blob = new Blob(segmentBuffers as unknown as BlobPart[], { type: mime });
  const filename = sanitizeDownloadFilename(title, season, episode, ext);
  if (autoSaveFile) {
    triggerBrowserBlobDownload(blob, filename);
  }
  onProgress?.({
    percent: 100,
    downloadedBytes,
    completedSegments: parsedSegments.length,
    totalSegments: parsedSegments.length
  });

  return {
    filename,
    bytes: downloadedBytes,
    blob,
    mime,
    durationSec: totalDurationSec > 0 ? Math.round(totalDurationSec) : undefined,
    segments: segmentIndex
  };
}
