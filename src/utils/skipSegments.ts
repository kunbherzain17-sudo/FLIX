export interface SkipSegment {
  start: number;
  end: number;
  verified?: boolean;
}

export interface EpisodeSkipSegments {
  intro: SkipSegment | null;
  outro: SkipSegment | null;
}

export interface ActiveSkipPrompt {
  kind: 'intro' | 'outro';
  label: string;
  targetSec: number;
}

export interface BuildSkipSegmentsOptions {
  isAnime?: boolean;
}

/**
 * Generates safe Skip Intro / Skip Outro windows.
 * - For non-anime TV series without verified chapter timestamps, NEVER guess an intro
 *   window (to avoid skipping cold opens like Breaking Bad / Stranger Things).
 * - Only expose a conservative end-credits window near the very end of the episode/movie.
 */
export function buildDefaultEpisodeSkipSegments(
  durationSec: number,
  mediaType: 'movie' | 'tv',
  options?: BuildSkipSegmentsOptions
): EpisodeSkipSegments {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { intro: null, outro: null };
  }

  if (mediaType === 'movie') {
    if (durationSec >= 3600) {
      const creditLen = Math.min(200, Math.round(durationSec * 0.035));
      return {
        intro: null,
        outro: {
          start: Math.max(60, durationSec - creditLen),
          end: durationSec,
          verified: false
        }
      };
    }
    return { intro: null, outro: null };
  }

  if (durationSec < 600) {
    return { intro: null, outro: null };
  }

  const isAnime = Boolean(options?.isAnime);
  const intro: SkipSegment | null = isAnime
    ? {
        start: 5,
        end: Math.min(85, Math.floor(durationSec * 0.1)),
        verified: false
      }
    : null;

  const conservativeCreditsLen = isAnime
    ? 85
    : durationSec >= 1200
      ? 45
      : 30;

  return {
    intro,
    outro: {
      start: Math.max(intro ? intro.end + 60 : 60, Math.floor(durationSec - conservativeCreditsLen)),
      end: durationSec,
      verified: false
    }
  };
}

export function getActiveSkipPrompt(
  currentTimeSec: number,
  durationSec: number,
  segments: EpisodeSkipSegments | null
): ActiveSkipPrompt | null {
  if (!segments || !Number.isFinite(currentTimeSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  if (
    segments.intro &&
    currentTimeSec >= segments.intro.start &&
    currentTimeSec < segments.intro.end - 1.5
  ) {
    return {
      kind: 'intro',
      label: 'Skip Intro',
      targetSec: segments.intro.end
    };
  }
  if (
    segments.outro &&
    currentTimeSec >= segments.outro.start &&
    currentTimeSec < Math.max(segments.outro.start + 1, durationSec - 2)
  ) {
    return {
      kind: 'outro',
      label: segments.outro.verified ? 'Skip Outro' : 'Skip Credits',
      targetSec: Math.max(0, durationSec - 1)
    };
  }
  return null;
}

/**
 * Determines whether the "Next Episode in Xs" countdown should auto-trigger
 * before hard black-screen `onEnded`. Triggers when entering a verified outro
 * window (capped to the final 45s) or the last 20s of a TV episode.
 */
export function shouldTriggerUpNextCountdown(params: {
  currentTimeSec: number;
  durationSec: number;
  segments: EpisodeSkipSegments | null;
  hasNextEpisode: boolean;
  autoplayEnabled: boolean;
  alreadyCountdownActive: boolean;
  dismissedForEpisode: boolean;
}): boolean {
  const {
    currentTimeSec,
    durationSec,
    segments,
    hasNextEpisode,
    autoplayEnabled,
    alreadyCountdownActive,
    dismissedForEpisode
  } = params;
  if (!hasNextEpisode || !autoplayEnabled || alreadyCountdownActive || dismissedForEpisode) {
    return false;
  }
  if (!Number.isFinite(currentTimeSec) || !Number.isFinite(durationSec) || durationSec < 180) {
    return false;
  }

  const remaining = durationSec - currentTimeSec;
  if (remaining <= 0.5) return false;

  if (segments?.outro?.verified) {
    const outroStart = Math.max(durationSec - 60, segments.outro.start);
    return currentTimeSec >= outroStart && remaining <= 60;
  }

  return remaining <= 20;
}

export function parseSkipTimesPayload(data: Partial<EpisodeSkipSegments> | null | undefined): EpisodeSkipSegments | null {
  if (!data) return null;
  const intro =
    data.intro &&
    Number.isFinite(data.intro.start) &&
    Number.isFinite(data.intro.end) &&
    data.intro.end > data.intro.start
      ? { start: data.intro.start, end: data.intro.end, verified: true }
      : null;
  const outro =
    data.outro &&
    Number.isFinite(data.outro.start) &&
    Number.isFinite(data.outro.end) &&
    data.outro.end > data.outro.start
      ? { start: data.outro.start, end: data.outro.end, verified: true }
      : null;
  if (!intro && !outro) return null;
  return { intro, outro };
}

export interface FetchSkipSegmentsParams {
  title: string;
  season?: number;
  episode: number;
  imdbId?: string;
  tmdbId?: number;
  isAnime?: boolean;
}

export async function fetchSkipSegments(
  params: FetchSkipSegmentsParams
): Promise<EpisodeSkipSegments | null> {
  const { title, season = 1, episode, imdbId, tmdbId, isAnime = false } = params;
  const cleanTitle = title.trim();
  const cleanImdb = imdbId && /^tt\d{6,10}$/.test(imdbId) ? imdbId : '';
  const cleanTmdb = tmdbId && Number.isSafeInteger(tmdbId) && tmdbId > 0 ? String(tmdbId) : '';
  if ((!cleanTitle && !cleanImdb && !cleanTmdb) || episode < 1) return null;

  try {
    const query = new URLSearchParams({
      title: cleanTitle,
      season: String(Math.max(1, season)),
      episode: String(Math.max(1, episode)),
      isAnime: isAnime ? '1' : '0'
    });
    if (cleanImdb) query.set('imdbId', cleanImdb);
    if (cleanTmdb) query.set('tmdbId', cleanTmdb);
    const res = await fetch(`/api/skip-times?${query.toString()}`);
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<EpisodeSkipSegments>;
    return parseSkipTimesPayload(data);
  } catch {
    return null;
  }
}

export async function fetchAnimeSkipSegments(
  title: string,
  episodeNumber: number
): Promise<EpisodeSkipSegments | null> {
  return fetchSkipSegments({ title, episode: episodeNumber, isAnime: true });
}

