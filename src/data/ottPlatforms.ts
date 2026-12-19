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
  logoSurface?: 'dark' | 'light' | 'screen' | 'invert';
  category: 'global' | 'indian' | 'anime' | 'documentary' | 'regional' | 'free';
}

export const OTT_PLATFORMS: OttPlatform[] = [
  // Top Recognizable Global & Regional Giants
  {
    id: 'netflix',
    name: 'Netflix',
    tagline: 'Global Leader in Originals, K-Dramas & Blockbusters',
    bgColor: '#E50914',
    textColor: '#ffffff',
    badgeColor: 'bg-[#E50914] text-white',
    logoText: 'NETFLIX',
    iconType: 'netflix',
    category: 'global'
  },
  {
    id: 'prime_video',
    name: 'Amazon Prime Video',
    tagline: 'Top Movies, Award Winners & Regional Hits',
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
    name: 'HBO Max',
    tagline: 'Flagship HBO Series, DC Cinema & Warner Hits',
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
    tagline: 'Marvel, Star Wars, Pixar, Animation & K-Dramas',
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
    tagline: 'Critically Acclaimed Originals in 4K HDR',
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
    tagline: 'Blockbuster Films, Star Trek & Showtime Originals',
    bgColor: '#F8FAFC',
    textColor: '#0b0b0d',
    badgeColor: 'bg-[#0064FF] text-white',
    logoText: 'Paramount+',
    iconType: 'paramount',
    logoUrl: '/assets/aistudio/Paramount_Pictures_Corporation_logo_0662dfe2.png',
    logoSurface: 'light',
    category: 'global'
  },
  {
    id: 'peacock',
    name: 'Peacock',
    tagline: 'NBCUniversal Hits, Live Sports & Comedy Classics',
    bgColor: '#FFFFFF',
    textColor: '#0b0b0d',
    badgeColor: 'bg-white text-black',
    logoText: 'peacock',
    iconType: 'peacock',
    logoUrl: '/assets/aistudio/NBCUniversal_Peacock_Logo__2020_2026__371a1356.png',
    logoSurface: 'light',
    category: 'global'
  },
  {
    id: 'amc_plus',
    name: 'AMC+',
    tagline: 'Prestige Dramas, Thrillers & Walking Dead Universe',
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
    tagline: 'Best in Horror, Thriller & Supernatural Cinema',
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
    tagline: 'Bold Series, Action Epics & Mature Originals',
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
    id: 'hulu',
    name: 'Hulu',
    tagline: 'Trending US TV Series, Anime & Exclusive Originals',
    bgColor: '#0B1F1C',
    textColor: '#1CE783',
    badgeColor: 'bg-[#10B981] text-black',
    logoText: 'hulu',
    iconType: 'hulu',
    category: 'global'
  },
  {
    id: 'crunchyroll',
    name: 'Crunchyroll',
    tagline: 'The World’s Largest Anime & Manga Library',
    bgColor: '#1A110A',
    textColor: '#ffffff',
    badgeColor: 'bg-[#F47521] text-white',
    logoText: 'Crunchyroll',
    iconType: 'crunchyroll',
    logoUrl: '/assets/aistudio/Crunchyroll-Logo_9ecb88ac.png',
    logoSurface: 'dark',
    category: 'anime'
  },
  {
    id: 'jio_hotstar',
    name: 'JioHotstar',
    tagline: 'Disney, HBO, Blockbuster Cinema & Live Sports',
    bgColor: '#0C2054',
    textColor: '#ffffff',
    badgeColor: 'bg-[#15347A] text-white',
    logoText: 'JioHotstar',
    iconType: 'hotstar',
    category: 'indian'
  },
  {
    id: 'zee5',
    name: 'Zee5',
    tagline: 'Top Indian Originals, Movies & Web Series',
    bgColor: '#6D28D9',
    textColor: '#ffffff',
    badgeColor: 'bg-[#8230C6] text-white',
    logoText: 'ZEE5',
    iconType: 'zee5',
    category: 'indian'
  },
  {
    id: 'sony_liv',
    name: 'Sony LIV',
    tagline: 'Scam Series, Hindi Cinema & Premium Sports',
    bgColor: '#1E293B',
    textColor: '#ffffff',
    badgeColor: 'bg-[#1F2937] text-white',
    logoText: 'SONY LIV',
    iconType: 'sonyliv',
    category: 'indian'
  },
  {
    id: 'apple_tv_store',
    name: 'Apple TV Store',
    tagline: 'Latest Releases & Premium Digital Rentals',
    bgColor: '#18181b',
    textColor: '#ffffff',
    badgeColor: 'bg-[#27272a] text-white',
    logoText: 'tv STORE',
    iconType: 'appletv',
    category: 'global'
  },
  {
    id: 'sun_nxt',
    name: 'Sun Nxt',
    tagline: 'Kollywood, Tollywood & South Indian Powerhouse',
    bgColor: '#C5221F',
    textColor: '#ffffff',
    badgeColor: 'bg-[#C5221F] text-white',
    logoText: 'SUN NXT',
    iconType: 'sunnxt',
    category: 'regional'
  },
  {
    id: 'aha',
    name: 'aha',
    tagline: '100% Telugu & Tamil Original Entertainment',
    bgColor: '#FF5722',
    textColor: '#ffffff',
    badgeColor: 'bg-[#FF5722] text-white',
    logoText: 'aha',
    iconType: 'aha',
    category: 'regional'
  },
  {
    id: 'hoichoi',
    name: 'Hoichoi',
    tagline: 'Premier Bengali Movies & Thriller Series',
    bgColor: '#D90429',
    textColor: '#ffffff',
    badgeColor: 'bg-[#D90429] text-white',
    logoText: 'hoichoi',
    iconType: 'hoichoi',
    category: 'regional'
  },
  {
    id: 'mx_player',
    name: 'MX Player',
    tagline: 'Binge-worthy Desi Dramas & Web Shows',
    bgColor: '#0070F3',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0070F3] text-white',
    logoText: 'MX',
    iconType: 'mxplayer',
    category: 'indian'
  },
  {
    id: 'lionsgate_play',
    name: 'Lionsgate Play',
    tagline: 'Hollywood Franchises & Action Thrillers',
    bgColor: '#111827',
    textColor: '#ffffff',
    badgeColor: 'bg-[#111827] text-white',
    logoText: 'LIONSGATE',
    iconType: 'lionsgate',
    category: 'global'
  },
  {
    id: 'shemaroome',
    name: 'ShemarooMe',
    tagline: 'Classic & Modern Bollywood, Gujarati, Marathi Cinema',
    bgColor: '#E65100',
    textColor: '#ffffff',
    badgeColor: 'bg-[#E65100] text-white',
    logoText: 'me',
    iconType: 'shemaroo',
    category: 'indian'
  },
  {
    id: 'tata_play',
    name: 'Tata Play',
    tagline: 'Streaming, Movies & TV Shows',
    bgColor: '#6A1B9A',
    textColor: '#ffffff',
    badgeColor: 'bg-[#6A1B9A] text-white',
    logoText: 'TATA PLAY',
    iconType: 'tataplay',
    category: 'indian'
  },
  {
    id: 'chaupal',
    name: 'Chaupal',
    tagline: 'Punjabi, Haryanvi & Bhojpuri Mega Hits',
    bgColor: '#B71C1C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#B71C1C] text-white',
    logoText: 'CHAUPAL',
    iconType: 'chaupal',
    category: 'regional'
  },
  {
    id: 'manoramamax',
    name: 'ManoramaMAX',
    tagline: 'Finest Malayalam Cinema & Mollywood Shows',
    bgColor: '#4A148C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#4A148C] text-white',
    logoText: 'MAX',
    iconType: 'manorama',
    category: 'regional'
  },
  {
    id: 'discovery_plus',
    name: 'Discovery+',
    tagline: 'Wildlife, Science, Adventure & Real Stories',
    bgColor: '#1E3A8A',
    textColor: '#ffffff',
    badgeColor: 'bg-[#1E3A8A] text-white',
    logoText: 'D+',
    iconType: 'discovery',
    category: 'documentary'
  },
  {
    id: 'curiosity_stream',
    name: 'Curiosity Stream',
    tagline: 'World-Leading Documentaries on Space & Nature',
    bgColor: '#F59E0B',
    textColor: '#000000',
    badgeColor: 'bg-[#F59E0B] text-black',
    logoText: 'U',
    iconType: 'curiosity',
    category: 'documentary'
  },
  {
    id: 'mubi',
    name: 'MUBI',
    tagline: 'Hand-picked Cult & Independent Cinema',
    bgColor: '#1E293B',
    textColor: '#ffffff',
    badgeColor: 'bg-[#1E293B] text-white',
    logoText: 'MUBI',
    iconType: 'mubi',
    category: 'global'
  },
  {
    id: 'tubi_tv',
    name: 'Tubi TV',
    tagline: '100% Free Streaming Movies & TV Episodes',
    bgColor: '#7C3AED',
    textColor: '#ffffff',
    badgeColor: 'bg-[#7C3AED] text-white',
    logoText: 'tubi',
    iconType: 'tubi',
    category: 'free'
  },
  {
    id: 'plex',
    name: 'Plex',
    tagline: 'Free Movies & Series On Demand',
    bgColor: '#E5A00D',
    textColor: '#000000',
    badgeColor: 'bg-[#E5A00D] text-black',
    logoText: 'plex',
    iconType: 'plex',
    category: 'free'
  },
  {
    id: 'youtube',
    name: 'YouTube',
    tagline: 'Full-length Free Cinema & Indie Channels',
    bgColor: '#FF0000',
    textColor: '#ffffff',
    badgeColor: 'bg-[#FF0000] text-white',
    logoText: 'YT',
    iconType: 'youtube',
    category: 'free'
  },
  {
    id: 'epic_on',
    name: 'EPIC ON',
    tagline: 'Indian History, Mythology & Cultural Epics',
    bgColor: '#880E4F',
    textColor: '#ffffff',
    badgeColor: 'bg-[#880E4F] text-white',
    logoText: 'EPIC ON',
    iconType: 'epicon',
    category: 'indian'
  },
  {
    id: 'hungama_play',
    name: 'Hungama Play',
    tagline: 'Bollywood Hits, Short Films & Music Cinema',
    bgColor: '#00838F',
    textColor: '#ffffff',
    badgeColor: 'bg-[#00838F] text-white',
    logoText: 'Play',
    iconType: 'hungama',
    category: 'indian'
  },
  {
    id: 'goldmines_play',
    name: 'Goldmines Play',
    tagline: 'South Indian Blockbusters Dubbed in Hindi',
    bgColor: '#D97706',
    textColor: '#ffffff',
    badgeColor: 'bg-[#D97706] text-white',
    logoText: 'GOLDMINES',
    iconType: 'goldmines',
    category: 'indian'
  },
  {
    id: 'shahid_vip',
    name: 'Shahid VIP',
    tagline: 'The Top Arabic Series & Global Cinema Hub',
    bgColor: '#059669',
    textColor: '#ffffff',
    badgeColor: 'bg-[#059669] text-white',
    logoText: 'SHAHID',
    iconType: 'shahid',
    category: 'global'
  },
  {
    id: 'tencent_video',
    name: 'Tencent Video',
    tagline: 'Premier Asian Dramas, Wuxia & C-Dramas',
    bgColor: '#0284C7',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0284C7] text-white',
    logoText: 'WeTV',
    iconType: 'tencent',
    category: 'regional'
  },
  {
    id: 'guidedoc',
    name: 'GuideDoc',
    tagline: 'Award-Winning International Documentaries',
    bgColor: '#0284C7',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0284C7] text-white',
    logoText: 'GD',
    iconType: 'guidedoc',
    category: 'documentary'
  },
  {
    id: 'jolt_film',
    name: 'Jolt Film',
    tagline: 'Underground, Indie & Festival Cinema',
    bgColor: '#171717',
    textColor: '#ffffff',
    badgeColor: 'bg-[#262626] text-white',
    logoText: 'JOLT',
    iconType: 'jolt',
    category: 'global'
  },
  {
    id: 'netflix_kids',
    name: 'Netflix Kids',
    tagline: 'Animation, Family Movies & Kids Series',
    bgColor: '#E50914',
    textColor: '#ffffff',
    badgeColor: 'bg-[#E50914] text-white',
    logoText: 'KIDS',
    iconType: 'netflix',
    category: 'global'
  },
  {
    id: 'docsville',
    name: 'DOCSVILLE',
    tagline: 'Real Life Dramas, Society & Culture',
    bgColor: '#BE123C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#BE123C] text-white',
    logoText: 'DOCS',
    iconType: 'docsville',
    category: 'documentary'
  },
  {
    id: 'magellan_tv',
    name: 'Magellan TV',
    tagline: 'Deep History, Science & Nature Documentaries',
    bgColor: '#0F766E',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0F766E] text-white',
    logoText: 'M',
    iconType: 'magellan',
    category: 'documentary'
  },
  {
    id: 'broadway_hd',
    name: 'BroadwayHD',
    tagline: 'Live Theater, Musical Performances & Plays',
    bgColor: '#059669',
    textColor: '#ffffff',
    badgeColor: 'bg-[#059669] text-white',
    logoText: 'BHD',
    iconType: 'broadway',
    category: 'global'
  },
  {
    id: 'filmzie',
    name: 'Filmzie',
    tagline: 'Free Indie Cinema & Hidden Gems',
    bgColor: '#B45309',
    textColor: '#ffffff',
    badgeColor: 'bg-[#B45309] text-white',
    logoText: 'FILMZIE',
    iconType: 'filmzie',
    category: 'free'
  },
  {
    id: 'dekkoo',
    name: 'Dekkoo',
    tagline: 'Independent Cinema & World Stories',
    bgColor: '#4F46E5',
    textColor: '#ffffff',
    badgeColor: 'bg-[#4F46E5] text-white',
    logoText: 'dekkoo',
    iconType: 'dekkoo',
    category: 'global'
  },
  {
    id: 'justwatch',
    name: 'JustWatch TV Beta',
    tagline: 'Comprehensive Streaming Search & Watchlist',
    bgColor: '#F59E0B',
    textColor: '#000000',
    badgeColor: 'bg-[#F59E0B] text-black',
    logoText: 'JW',
    iconType: 'justwatch',
    category: 'global'
  },
  {
    id: 'true_story',
    name: 'True Story',
    tagline: 'Biographies, Memoirs & Unfiltered Reality',
    bgColor: '#78350F',
    textColor: '#ffffff',
    badgeColor: 'bg-[#78350F] text-white',
    logoText: 'TRUE',
    iconType: 'truestory',
    category: 'documentary'
  },
  {
    id: 'docalliance',
    name: 'DocAlliance Films',
    tagline: 'European Festival Documentaries & Art Cinema',
    bgColor: '#18181B',
    textColor: '#ffffff',
    badgeColor: 'bg-[#27272A] text-white',
    logoText: 'dafilms',
    iconType: 'docalliance',
    category: 'documentary'
  },
  {
    id: 'eventive',
    name: 'Eventive',
    tagline: 'Film Festival Premieres & Director Q&As',
    bgColor: '#0284C7',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0284C7] text-white',
    logoText: 'e',
    iconType: 'eventive',
    category: 'global'
  },
  {
    id: 'cultpix',
    name: 'Cultpix',
    tagline: 'Retro Horror, Sci-Fi Classics & Grindhouse',
    bgColor: '#991B1B',
    textColor: '#ffffff',
    badgeColor: 'bg-[#991B1B] text-white',
    logoText: 'CULTPIX',
    iconType: 'cultpix',
    category: 'global'
  },
  {
    id: 'takflix',
    name: 'Takflix',
    tagline: 'Eastern European & International New Wave',
    bgColor: '#4338CA',
    textColor: '#ffffff',
    badgeColor: 'bg-[#4338CA] text-white',
    logoText: 'T',
    iconType: 'takflix',
    category: 'regional'
  },
  {
    id: 'brew',
    name: 'Brew',
    tagline: 'Micro-Cinema, Indie Comedy & Shorts',
    bgColor: '#EA580C',
    textColor: '#ffffff',
    badgeColor: 'bg-[#EA580C] text-white',
    logoText: 'brew',
    iconType: 'brew',
    category: 'free'
  },
  {
    id: 'bookmyshow',
    name: 'Bookmyshow Stream',
    tagline: 'Direct-from-Cinema Premieres & Global Festivals',
    bgColor: '#DC2626',
    textColor: '#ffffff',
    badgeColor: 'bg-[#DC2626] text-white',
    logoText: 'my',
    iconType: 'bookmyshow',
    category: 'indian'
  },
  {
    id: 'eros_now',
    name: 'Eros Now',
    tagline: 'Evergreen Hindi Cinema & Musical Masterpieces',
    bgColor: '#0284C7',
    textColor: '#ffffff',
    badgeColor: 'bg-[#0284C7] text-white',
    logoText: 'EROS',
    iconType: 'erosnow',
    category: 'indian'
  }
];

export const getOttPlatformById = (id?: string): OttPlatform | undefined => {
  if (!id) return undefined;
  return OTT_PLATFORMS.find((p) => p.id === id.toLowerCase() || p.id.replace(/_/g, '') === id.toLowerCase().replace(/_/g, ''));
};
