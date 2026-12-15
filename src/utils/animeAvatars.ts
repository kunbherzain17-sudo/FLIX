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
