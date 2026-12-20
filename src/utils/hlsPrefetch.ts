export interface SegmentPrefetchLink {
  cacheKey: string;
  targetUrl: string;
  apid: number;
  strictHd: boolean;
}

/**
 * Parses a rewritten VOD /api/hls-proxy media playlist and builds a map of
 * segment cacheKey -> ordered upcoming segment targets (for background read-ahead).
 */
export function buildSegmentReadAheadMap(
  rewrittenM3u8: string,
  readAheadCount = 2
): Map<string, SegmentPrefetchLink[]> {
  const result = new Map<string, SegmentPrefetchLink[]>();
  if (!rewrittenM3u8 || readAheadCount <= 0) return result;
  // Skip master playlists (variants) and live sliding-window playlists
  if (rewrittenM3u8.includes('#EXT-X-STREAM-INF')) return result;
  if (!rewrittenM3u8.includes('#EXT-X-ENDLIST')) return result;

  const segments: SegmentPrefetchLink[] = [];
  const lines = rewrittenM3u8.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (!line.startsWith('/api/hls-proxy?')) continue;
    try {
      const parsed = new URL(line, 'http://localhost');
      const targetUrl = String(parsed.searchParams.get('url') || '');
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) continue;
      const apidRaw = Number(parsed.searchParams.get('apid'));
      const apid = Number.isInteger(apidRaw) && apidRaw > 0 && apidRaw < 8192 ? apidRaw : 0;
      const strictHd = parsed.searchParams.get('strictHd') === '1';
      const cacheKey = `${targetUrl}${apid > 0 ? `|apid=${apid}` : ''}${strictHd ? '|strictHd=1' : ''}`;
      segments.push({ cacheKey, targetUrl, apid, strictHd });
    } catch {
      // skip malformed line
    }
  }

  for (let i = 0; i < segments.length; i++) {
    const next: SegmentPrefetchLink[] = [];
    for (let offset = 1; offset <= readAheadCount && i + offset < segments.length; offset++) {
      next.push(segments[i + offset]);
    }
    if (next.length > 0) {
      result.set(segments[i].cacheKey, next);
    }
  }
  return result;
}

/**
 * Computes the HLS proxy upstream fetch timeout:
 * tighter for playlists so dead mirrors fail over rapidly without freezing playback.
 */
export function resolveHlsUpstreamTimeoutMs(isLikelyPlaylist: boolean): number {
  return isLikelyPlaylist ? 6500 : 9000;
}

/**
 * Returns VOD vs Live playlist cache TTL in milliseconds.
 * Finished VOD playlists are immutable and safely cached for 15 minutes.
 */
export function resolveM3u8CacheTtlMs(rawM3u8: string): number {
  const isLiveMediaPlaylist =
    !rawM3u8.includes('#EXT-X-ENDLIST') && !rawM3u8.includes('#EXT-X-STREAM-INF');
  return isLiveMediaPlaylist ? 1500 : 15 * 60 * 1000;
}
