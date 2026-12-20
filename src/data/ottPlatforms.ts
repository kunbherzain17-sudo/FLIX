export interface OttPlatform {
  id: string;
  name: string;
  tagline: string;
  bgColor: string;
  textColor: string;
  badgeColor: string;
  logoText: string;
  iconType: string;
  logoUrl?: string;
  logoSurface?: 'dark' | 'light' | 'screen' | 'invert' | 'peacock-dark';
  category: 'global' | 'indian' | 'anime' | 'documentary' | 'regional' | 'free';
}

export const OTT_PLATFORMS: OttPlatform[] = [
  {
    id: 'netflix',
    name: 'Netflix',
    tagline: 'Originals, K-Dramas & Series',
    bgColor: '#0A0A0D',
    textColor: '#ffffff',
    badgeColor: 'bg-[#E50914] text-white',
    logoText: 'NETFLIX',
    iconType: 'netflix',
    logoUrl: '/assets/aistudio/netflix-seeklogo__1__9cac4138.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'prime_video',
    name: 'Prime Video',
    tagline: 'Movies & Originals',
    bgColor: '#0B263C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#00A8E1] text-white',
    logoText: 'prime video',
    iconType: 'prime',
    logoUrl: '/assets/aistudio/Logo_4f843ef7.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'hbo_max',
    name: 'Max',
    tagline: 'HBO Series & DC Cinema',
    bgColor: '#161124',
    textColor: '#ffffff',
    badgeColor: 'bg-[#6D28D9] text-white',
    logoText: 'HBO max',
    iconType: 'hbomax',
    logoUrl: '/assets/aistudio/_CITYPNG.COM_HBO_Max_White_Logo_PNG_-_3000x3000_fc2eece5.png',
    logoSurface: 'screen',
    category: 'global'
  },
  {
    id: 'disney_plus',
    name: 'Disney+',
    tagline: 'Marvel, Pixar & Star Wars',
    bgColor: '#071B3D',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0284C7] text-white',
    logoText: 'Disney+',
    iconType: 'disneyplus',
    logoUrl: '/assets/aistudio/PngItem_6759751_7a8a7a9f.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'apple_tv',
    name: 'Apple TV+',
    tagline: 'Apple Originals in 4K',
    bgColor: '#141418',
    textColor: '#ffffff',
    badgeColor: 'bg-[#27272a] text-white',
    logoText: 'tv+',
    iconType: 'appletv',
    logoUrl: '/assets/aistudio/Apple_TV__logo_05ec48ba.png',
    logoSurface: 'invert',
    category: 'global'
  },
  {
    id: 'paramount_plus',
    name: 'Paramount+',
    tagline: 'Films & Originals',
    bgColor: '#0E1726',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0064FF] text-white',
    logoText: 'Paramount+',
    iconType: 'paramount',
    logoUrl: '/assets/aistudio/Paramount_Pictures_Corporation_logo_0662dfe2.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'peacock',
    name: 'Peacock',
    tagline: 'Series, Comedy & Sports',
    bgColor: '#111218',
    textColor: '#ffffff',
    badgeColor: 'bg-[#181922] text-white',
    logoText: 'peacock',
    iconType: 'peacock',
    logoUrl: '/assets/aistudio/NBCUniversal_Peacock_Logo__2020_2026__371a1356.png',
    logoSurface: 'peacock-dark',
    category: 'global'
  },
  {
    id: 'amc_plus',
    name: 'AMC+',
    tagline: 'Prestige Dramas & Thrillers',
    bgColor: '#0E191C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#06B6D4] text-black',
    logoText: 'AMC+',
    iconType: 'amcplus',
    logoUrl: '/assets/aistudio/AMC__logo_a7e7b7bb.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'shudder',
    name: 'Shudder',
    tagline: 'Horror & Supernatural',
    bgColor: '#190A0B',
    textColor: '#ffffff',
    badgeColor: 'bg-[#DC2626] text-white',
    logoText: 'SHUDDER',
    iconType: 'shudder',
    logoUrl: '/assets/aistudio/Shudder_2017_42b40ed5.png',
    logoSurface: 'dark',
    category: 'global'
  },
  {
    id: 'starz',
    name: 'STARZ',
    tagline: 'Bold Series & Action',
    bgColor: '#121216',
    textColor: '#ffffff',
    badgeColor: 'bg-[#18181b] text-white',
    logoText: 'STARZ',
    iconType: 'starz',
    logoUrl: '/assets/aistudio/Starz-Logo-2016_845b9189.png',
    logoSurface: 'invert',
    category: 'global'
  },
  {
    id: 'crunchyroll',
    name: 'Crunchyroll',
    tagline: 'Anime & Simulcasts',
    bgColor: '#1A110A',
    textColor: '#ffffff',
    badgeColor: 'bg-[#F47521] text-white',
    logoText: 'Crunchyroll',
    iconType: 'crunchyroll',
    logoUrl: '/assets/aistudio/Crunchyroll-Logo_9ecb88ac.png',
    logoSurface: 'dark',
    category: 'anime'
  }
];

export const getOttPlatformById = (id?: string): OttPlatform | undefined => {
  if (!id) return undefined;
  return OTT_PLATFORMS.find(
    (p) => p.id === id.toLowerCase() || p.id.replace(/_/g, '') === id.toLowerCase().replace(/_/g, '')
  );
};
