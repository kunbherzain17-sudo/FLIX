export interface ParsedExternalSubtitle {
  label: string;
  lang: string;
  vttContent: string;
}

export interface SubtitleTrackLike {
  index: number;
  label: string;
  language?: string;
}

const SUBTITLE_LANG_MAP: ReadonlyArray<{
  setting: string;
  codes: readonly string[];
  names: readonly string[];
}> = [
  { setting: 'english', codes: ['en', 'eng', 'en-us', 'en-gb'], names: ['english', 'eng'] },
  { setting: 'hindi', codes: ['hi', 'hin', 'hi-in'], names: ['hindi', 'hin', 'हिन्दी'] },
  { setting: 'spanish', codes: ['es', 'spa', 'es-es', 'es-419'], names: ['spanish', 'español', 'espanol'] },
  { setting: 'arabic', codes: ['ar', 'ara'], names: ['arabic', 'العربية'] },
  { setting: 'french', codes: ['fr', 'fre', 'fra'], names: ['french', 'français', 'francais'] },
  { setting: 'japanese', codes: ['ja', 'jpn'], names: ['japanese', '日本語'] },
  { setting: 'korean', codes: ['ko', 'kor'], names: ['korean', '한국어'] }
];

export function isSupportedSubtitleFilename(filename: string): boolean {
  return /\.(srt|vtt)$/i.test(filename.trim());
}

/**
 * Normalizes comma-separated SRT timestamps (00:01:23,456) and short timestamps
 * (01:23,456 or 00:01:23) into valid WebVTT cues (00:01:23.456).
 */
function normalizeSrtTimingLine(line: string): string | null {
  const match = line
    .trim()
    .match(
      /^(\d{1,2}:)?(\d{2}):(\d{2})(?:[,.](\d{1,3}))?\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})(?:[,.](\d{1,3}))?(.*)$/
    );
  if (!match) return null;

  const pad2 = (v?: string) => (v ? v.replace(':', '').padStart(2, '0') : '00');
  const padMs = (v?: string) => (v ? v.padEnd(3, '0').slice(0, 3) : '000');

  const start = `${pad2(match[1])}:${match[2]}:${match[3]}.${padMs(match[4])}`;
  const end = `${pad2(match[5])}:${match[6]}:${match[7]}.${padMs(match[8])}`;
  const settingsSuffix = match[9] ? match[9].trimEnd() : '';
  return `${start} --> ${end}${settingsSuffix}`;
}

export function convertSrtToVtt(rawSrt: string): string {
  const cleaned = String(rawSrt || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!cleaned) {
    throw new Error('Subtitle file is empty.');
  }

  const lines = cleaned.split('\n');
  const output: string[] = ['WEBVTT', ''];
  let cueCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const timing = normalizeSrtTimingLine(trimmed);
    if (timing) {
      // Remove preceding pure numeric cue index if we emitted it
      if (output.length >= 2 && /^\d+$/.test(output[output.length - 1])) {
        output.pop();
      }
      output.push(timing);
      cueCount += 1;
      continue;
    }

    if (/^\d+$/.test(trimmed) && i + 1 < lines.length && normalizeSrtTimingLine(lines[i + 1])) {
      continue;
    }

    output.push(lines[i]);
  }

  if (cueCount === 0) {
    throw new Error('No valid subtitle timestamps found in .srt file.');
  }

  return `${output.join('\n').trimEnd()}\n`;
}

export function normalizeVttText(rawVtt: string): string {
  const cleaned = String(rawVtt || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!cleaned) {
    throw new Error('Subtitle file is empty.');
  }

  if (/^WEBVTT\b/i.test(cleaned)) {
    return `${cleaned}\n`;
  }

  if (/-->/.test(cleaned)) {
    return `WEBVTT\n\n${cleaned}\n`;
  }

  throw new Error('Invalid .vtt subtitle file.');
}

const KNOWN_LANG_TOKENS = new Set([
  'en', 'eng', 'es', 'spa', 'fr', 'fra', 'fre', 'de', 'deu', 'ger',
  'it', 'ita', 'pt', 'por', 'ru', 'rus', 'hi', 'hin', 'ar', 'ara',
  'ja', 'jpn', 'ko', 'kor', 'zh', 'chi', 'zho', 'tr', 'tur', 'nl',
  'pl', 'sv', 'da', 'fi', 'no', 'cs', 'el', 'he', 'id', 'ms', 'th',
  'vi', 'uk', 'ur', 'fa', 'bn', 'ta', 'te'
]);

export function deriveSubtitleMetadata(filename: string): { label: string; lang: string } {
  const baseName = filename
    .trim()
    .replace(/^.*[\\/]/, '')
    .replace(/\.(srt|vtt)$/i, '')
    .trim();

  const extMatch = filename.trim().match(/\.(srt|vtt)$/i);
  const extTag = extMatch ? extMatch[1].toUpperCase() : 'CC';

  const tokens = baseName.toLowerCase().split(/[._\-\s\[\]()]+/).filter(Boolean);
  let lang = 'en';
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (KNOWN_LANG_TOKENS.has(tokens[i])) {
      lang = tokens[i];
      break;
    }
  }

  const displayName = baseName ? `${baseName} (${extTag})` : `Custom Subtitles (${extTag})`;
  return {
    label: displayName.slice(0, 64),
    lang
  };
}

export function parseSubtitleFileContent(
  filename: string,
  rawText: string
): ParsedExternalSubtitle {
  if (!isSupportedSubtitleFilename(filename)) {
    throw new Error('Please choose a valid .srt or .vtt subtitle file.');
  }
  const lower = filename.trim().toLowerCase();
  const vttContent = lower.endsWith('.srt')
    ? convertSrtToVtt(rawText)
    : normalizeVttText(rawText);
  const meta = deriveSubtitleMetadata(filename);
  return {
    ...meta,
    vttContent
  };
}

export function createSubtitleBlobUrl(
  filename: string,
  rawText: string
): { label: string; lang: string; url: string } {
  const parsed = parseSubtitleFileContent(filename, rawText);
  if (typeof URL === 'undefined' || typeof Blob === 'undefined') {
    throw new Error('Browser Blob URLs are not available.');
  }
  const blob = new Blob([parsed.vttContent], { type: 'text/vtt;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  return {
    label: parsed.label,
    lang: parsed.lang,
    url
  };
}

export function findPreferredSubtitleIndex(
  tracks: readonly SubtitleTrackLike[],
  preferredSubtitle: string
): number {
  const pref = preferredSubtitle.trim().toLowerCase();
  if (!pref || pref === 'off' || tracks.length === 0) return -1;

  const entry = SUBTITLE_LANG_MAP.find((item) => item.setting === pref);
  const codes = entry ? entry.codes : [pref.slice(0, 2)];
  const names = entry ? entry.names : [pref];

  for (const track of tracks) {
    const lang = (track.language || '').trim().toLowerCase();
    const label = (track.label || '').trim().toLowerCase();
    if (codes.some((c) => lang === c || lang.startsWith(`${c}-`))) {
      return track.index;
    }
    if (names.some((n) => label.includes(n))) {
      return track.index;
    }
  }

  return -1;
}

export function computeShiftedCueTimes(
  baseStartSec: number,
  baseEndSec: number,
  offsetSec: number,
  maxDurationSec?: number
): { startTime: number; endTime: number } {
  const safeStart = Number.isFinite(baseStartSec) ? baseStartSec : 0;
  const safeEnd = Number.isFinite(baseEndSec) ? Math.max(safeStart, baseEndSec) : safeStart;
  const safeOffset = Number.isFinite(offsetSec) ? offsetSec : 0;
  const duration = Math.max(0.05, safeEnd - safeStart);

  let nextStart = Math.max(0, safeStart + safeOffset);
  let nextEnd = Math.max(nextStart + 0.05, safeEnd + safeOffset);
  if (typeof maxDurationSec === 'number' && Number.isFinite(maxDurationSec) && maxDurationSec > 0) {
    if (nextStart >= maxDurationSec) {
      nextStart = Math.max(0, maxDurationSec - duration);
      nextEnd = maxDurationSec;
    } else if (nextEnd > maxDurationSec) {
      nextEnd = maxDurationSec;
    }
  }

  return {
    startTime: Math.round(nextStart * 1000) / 1000,
    endTime: Math.round(nextEnd * 1000) / 1000
  };
}

export function formatSubtitleOffsetLabel(offsetSec: number): string {
  if (!Number.isFinite(offsetSec) || Math.abs(offsetSec) < 0.01) return '0.0s';
  const sign = offsetSec > 0 ? '+' : '';
  return `${sign}${offsetSec.toFixed(1)}s`;
}

