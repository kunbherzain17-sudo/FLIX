export interface SkipSegment {
  start: number;
  end: number;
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

/**
 * Generates sensible Skip Intro / Skip Outro windows for TV series & anime episodes
 * when frame-accurate external timestamps aren't available.
 */
export function buildDefaultEpisodeSkipSegments(
  durationSec: number,
  mediaType: 'movie' | 'tv'
): EpisodeSkipSegments {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { intro: null, outro: null };
  }
  if (mediaType === 'movie') {
    // Movies only offer Skip Outro during the final end credits (~4% or 3.5 min, whichever is smaller)
    if (durationSec >= 3600) {
      const creditLen = Math.min(240, Math.round(durationSec * 0.04));
      return {
        intro: null,
        outro: { start: Math.max(60, durationSec - creditLen), end: durationSec }
      };
    }
    return { intro: null, outro: null };
  }

  // TV series / anime episode:
  if (durationSec < 600) {
    return { intro: null, outro: null };
  }
  const introEnd = durationSec <= 1800 ? 85 : 75;
  const outroLen = durationSec <= 1800 ? 95 : 115;
  return {
    intro: { start: 4, end: Math.min(introEnd, Math.floor(durationSec * 0.14)) },
    outro: {
      start: Math.max(introEnd + 60, Math.floor(durationSec - outroLen)),
      end: durationSec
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
      label: 'Skip Outro',
      targetSec: Math.max(0, durationSec - 1)
    };
  }
  return null;
}

export async function fetchAnimeSkipSegments(
  title: string,
  episodeNumber: number
): Promise<EpisodeSkipSegments | null> {
  if (!title.trim() || episodeNumber < 1) return null;
  try {
    const res = await fetch(
      `/api/skip-times?title=${encodeURIComponent(title.trim())}&episode=${encodeURIComponent(String(episodeNumber))}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<EpisodeSkipSegments>;
    const intro =
      data.intro && Number.isFinite(data.intro.start) && Number.isFinite(data.intro.end) && data.intro.end > data.intro.start
        ? { start: data.intro.start, end: data.intro.end }
        : null;
    const outro =
      data.outro && Number.isFinite(data.outro.start) && Number.isFinite(data.outro.end) && data.outro.end > data.outro.start
        ? { start: data.outro.start, end: data.outro.end }
        : null;
    if (!intro && !outro) return null;
    return { intro, outro };
  } catch {
    return null;
  }
}
