export type SubtitleFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type SubtitleBgStyle = 'solid' | 'glass' | 'shadow';

export interface StickyPlaybackPreferences {
  preferredQualityHeight: number | null;
  preferredDubLang: string | null;
  preferredSubtitleLang: string | null;
  subtitleOffsetSec: number;
  subtitleFontSize: SubtitleFontSize;
  subtitleBgStyle: SubtitleBgStyle;
  userWantsSound: boolean;
}

export const PLAYBACK_PREFS_STORAGE_KEY = 'stardusty_playback_prefs_v1';

export const DEFAULT_PLAYBACK_PREFERENCES: StickyPlaybackPreferences = {
  preferredQualityHeight: null,
  preferredDubLang: null,
  preferredSubtitleLang: null,
  subtitleOffsetSec: 0,
  subtitleFontSize: 'md',
  subtitleBgStyle: 'solid',
  userWantsSound: true
};

/**
 * Tightened dead-mirror failover timings so broken CDNs never stall playback
 * for 20+ seconds before switching to a healthy mirror.
 */
export const STREAM_FAILOVER_CONFIG = {
  offlineWatchdogMs: 12000,
  desktopStartupWatchdogMs: 9000,
  mobileStartupWatchdogMs: 12000,
  maxStallRecoveriesBeforeSwitch: 2,
  maxMediaRecoveries: 2,
  maxFailoverServers: 12
} as const;

export function getStartupWatchdogMs(options: {
  isOffline: boolean;
  isMobileOrNativeHls: boolean;
}): number {
  if (options.isOffline) return STREAM_FAILOVER_CONFIG.offlineWatchdogMs;
  if (options.isMobileOrNativeHls) return STREAM_FAILOVER_CONFIG.mobileStartupWatchdogMs;
  return STREAM_FAILOVER_CONFIG.desktopStartupWatchdogMs;
}

export function clampSubtitleOffset(offsetSec: number): number {
  if (!Number.isFinite(offsetSec)) return 0;
  const rounded = Math.round(offsetSec * 2) / 2;
  return Math.max(-10, Math.min(10, rounded));
}

export function normalizeSubtitleFontSize(value: unknown): SubtitleFontSize {
  if (value === 'sm' || value === 'md' || value === 'lg' || value === 'xl') return value;
  return 'md';
}

export function normalizeSubtitleBgStyle(value: unknown): SubtitleBgStyle {
  if (value === 'solid' || value === 'glass' || value === 'shadow') return value;
  return 'solid';
}

function getSafeStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadPlaybackPreferences(storage?: Storage): StickyPlaybackPreferences {
  const store = getSafeStorage(storage);
  if (!store) return { ...DEFAULT_PLAYBACK_PREFERENCES };
  try {
    const raw = store.getItem(PLAYBACK_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PLAYBACK_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<StickyPlaybackPreferences>;
    const rawHeight = parsed.preferredQualityHeight;
    const preferredQualityHeight =
      typeof rawHeight === 'number' && Number.isFinite(rawHeight) && rawHeight >= 360 && rawHeight <= 4320
        ? rawHeight
        : null;
    const preferredDubLang =
      typeof parsed.preferredDubLang === 'string' && parsed.preferredDubLang.trim()
        ? parsed.preferredDubLang.trim().toLowerCase()
        : null;
    const preferredSubtitleLang =
      typeof parsed.preferredSubtitleLang === 'string' && parsed.preferredSubtitleLang.trim()
        ? parsed.preferredSubtitleLang.trim().toLowerCase()
        : null;
    return {
      preferredQualityHeight,
      preferredDubLang,
      preferredSubtitleLang,
      subtitleOffsetSec: clampSubtitleOffset(Number(parsed.subtitleOffsetSec ?? 0)),
      subtitleFontSize: normalizeSubtitleFontSize(parsed.subtitleFontSize),
      subtitleBgStyle: normalizeSubtitleBgStyle(parsed.subtitleBgStyle),
      userWantsSound: parsed.userWantsSound !== false
    };
  } catch {
    return { ...DEFAULT_PLAYBACK_PREFERENCES };
  }
}

export function savePlaybackPreferences(
  patch: Partial<StickyPlaybackPreferences>,
  storage?: Storage
): StickyPlaybackPreferences {
  const current = loadPlaybackPreferences(storage);
  const next: StickyPlaybackPreferences = {
    preferredQualityHeight:
      patch.preferredQualityHeight !== undefined
        ? patch.preferredQualityHeight
        : current.preferredQualityHeight,
    preferredDubLang:
      patch.preferredDubLang !== undefined
        ? patch.preferredDubLang
        : current.preferredDubLang,
    preferredSubtitleLang:
      patch.preferredSubtitleLang !== undefined
        ? patch.preferredSubtitleLang
        : current.preferredSubtitleLang,
    subtitleOffsetSec:
      patch.subtitleOffsetSec !== undefined
        ? clampSubtitleOffset(patch.subtitleOffsetSec)
        : current.subtitleOffsetSec,
    subtitleFontSize:
      patch.subtitleFontSize !== undefined
        ? normalizeSubtitleFontSize(patch.subtitleFontSize)
        : current.subtitleFontSize,
    subtitleBgStyle:
      patch.subtitleBgStyle !== undefined
        ? normalizeSubtitleBgStyle(patch.subtitleBgStyle)
        : current.subtitleBgStyle,
    userWantsSound:
      patch.userWantsSound !== undefined
        ? Boolean(patch.userWantsSound)
        : current.userWantsSound
  };
  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(PLAYBACK_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
