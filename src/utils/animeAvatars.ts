export interface AnimeAvatarOption {
  id: 'cyber' | 'berserker' | 'shinobi' | 'rogue' | 'empress' | 'chill' | 'stargazer';
  label: string;
  archetype: string;
  attitude: 'aggressive' | 'confident' | 'stoic' | 'relaxed' | 'mystical';
  orientation: 'front-profile';
  src: string;
}

export const ANIME_AVATARS: readonly AnimeAvatarOption[] = [
  {
    id: 'cyber',
    label: 'Cyber',
    archetype: 'Fierce Striker',
    attitude: 'aggressive',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_cyber.jpg',
  },
  {
    id: 'berserker',
    label: 'Berserker',
    archetype: 'Crimson Rage',
    attitude: 'aggressive',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_berserker.jpg',
  },
  {
    id: 'shinobi',
    label: 'Shinobi',
    archetype: 'Shadow Assassin',
    attitude: 'aggressive',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_shinobi.jpg',
  },
  {
    id: 'rogue',
    label: 'Rogue',
    archetype: 'Smirking Rebel',
    attitude: 'confident',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_rogue.jpg',
  },
  {
    id: 'empress',
    label: 'Empress',
    archetype: 'Ice Valkyrie',
    attitude: 'stoic',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_empress.jpg',
  },
  {
    id: 'chill',
    label: 'Chill',
    archetype: 'Lo-Fi Beatmaker',
    attitude: 'relaxed',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_chill.jpg',
  },
  {
    id: 'stargazer',
    label: 'Stargazer',
    archetype: 'Cosmic Mystic',
    attitude: 'mystical',
    orientation: 'front-profile',
    src: '/avatars/anime_avatar_stargazer.jpg',
  },
] as const;

export type AnimeAvatarId = AnimeAvatarOption['id'];

export function isAnimeAvatarId(value: string | null | undefined): value is AnimeAvatarId {
  return typeof value === 'string' && ANIME_AVATARS.some((item) => item.id === value);
}

export function resolveAnimeAvatar(avatarId?: string | null): AnimeAvatarOption {
  return ANIME_AVATARS.find((item) => item.id === avatarId) || ANIME_AVATARS[0];
}

export const DEFAULT_AVATAR_SRC = '/assets/aistudio/WhatsApp_Image_2026-12-20_at_03.59.24_0c2e2da1.jpeg';

export function getStoredCustomAvatar(): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('flix_custom_avatar') || null;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveStoredCustomAvatar(dataUrl: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('flix_custom_avatar', dataUrl);
      window.dispatchEvent(new Event('stardusty:avatar-changed'));
    }
  } catch {
    // ignore
  }
}

export function clearStoredCustomAvatar(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('flix_custom_avatar');
      window.dispatchEvent(new Event('stardusty:avatar-changed'));
    }
  } catch {
    // ignore
  }
}
