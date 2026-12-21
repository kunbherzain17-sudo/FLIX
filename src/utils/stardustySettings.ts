export interface StardustySettings {
  ambienceGlow: boolean;
  playerAmbientGlow: boolean;
  fancyAnimations: boolean;
  heroAutoAdvance: boolean;
  autoplayNextEpisode: boolean;
  disableAds: boolean;
  preferredAudio: string;
  preferredSubtitle: string;
}

const SETTINGS_STORAGE_KEY = 'stardusty_settings_v1';

export const DEFAULT_STARDUSTY_SETTINGS: StardustySettings = {
  ambienceGlow: false,
  playerAmbientGlow: false,
  fancyAnimations: false,
  heroAutoAdvance: true,
  autoplayNextEpisode: true,
  disableAds: false,
  preferredAudio: 'Original',
  preferredSubtitle: 'Off'
};

export function applyFancyAnimationsAttribute(enabled: boolean): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.dataset.fancyAnimations = enabled ? 'true' : 'false';
}

export function loadStardustySettings(): StardustySettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_STARDUSTY_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ambienceGlow: typeof parsed.ambienceGlow === 'boolean' ? parsed.ambienceGlow : false,
      playerAmbientGlow:
        typeof parsed.playerAmbientGlow === 'boolean' ? parsed.playerAmbientGlow : false,
      fancyAnimations:
        typeof parsed.fancyAnimations === 'boolean' ? parsed.fancyAnimations : false,
      heroAutoAdvance: typeof parsed.heroAutoAdvance === 'boolean' ? parsed.heroAutoAdvance : true,
      autoplayNextEpisode:
        typeof parsed.autoplayNextEpisode === 'boolean' ? parsed.autoplayNextEpisode : true,
      disableAds: typeof parsed.disableAds === 'boolean' ? parsed.disableAds : false,
      preferredAudio:
        typeof parsed.preferredAudio === 'string' && parsed.preferredAudio.trim()
          ? parsed.preferredAudio
          : 'Original',
      preferredSubtitle:
        typeof parsed.preferredSubtitle === 'string' && parsed.preferredSubtitle.trim()
          ? parsed.preferredSubtitle
          : 'Off'
    };
  } catch {
    return DEFAULT_STARDUSTY_SETTINGS;
  }
}

export function saveStardustySettings(next: StardustySettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    applyFancyAnimationsAttribute(Boolean(next.fancyAnimations));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('stardusty:settings-changed', { detail: next }));
    }
  } catch {
    // ignore storage failures
  }
}

export function setAdsDisabledSetting(disabled: boolean): StardustySettings {
  const current = loadStardustySettings();
  const next = { ...current, disableAds: Boolean(disabled) };
  saveStardustySettings(next);
  return next;
}
