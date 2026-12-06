import { MediaItem } from '../types/media';

export interface ShareMediaOptions {
  season?: number;
  episode?: number;
  server?: string;
}

export interface ShareResult {
  success: boolean;
  method: 'native' | 'clipboard';
  url: string;
}

export function getShareableMediaUrl(item: MediaItem, options?: ShareMediaOptions): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const id = item.id ?? item.tmdbId ?? item.imdbId;
  const params = new URLSearchParams();
  params.set('watch', String(id));

  if (options?.season && options.season > 0) {
    params.set('s', String(options.season));
  }
  if (options?.episode && options.episode > 0) {
    params.set('e', String(options.episode));
  }

  return `${origin}/?${params.toString()}`;
}

export interface SocialShareLink {
  id: 'whatsapp' | 'telegram' | 'twitter' | 'facebook' | 'reddit' | 'email';
  name: string;
  url: string;
  color: string;
  bgColor: string;
}

export function getSocialShareLinks(item: MediaItem, options?: ShareMediaOptions): {
  shareUrl: string;
  title: string;
  text: string;
  links: SocialShareLink[];
} {
  const url = getShareableMediaUrl(item, options);
  const mediaLabel = item.media_type === 'tv'
    ? options?.season && options?.episode
      ? `${item.title} (Season ${options.season}, Episode ${options.episode})`
      : item.title
    : item.title;

  const title = `Watch ${mediaLabel} on Stardusty`;
  const text = `Stream "${mediaLabel}" in 4K / HD quality on Stardusty!`;

  const links: SocialShareLink[] = [
    {
      id: 'whatsapp',
      name: 'WhatsApp',
      url: `https://api.whatsapp.com/send?text=${encodeURIComponent(text + ' ' + url)}`,
      color: '#25D366',
      bgColor: 'rgba(37, 211, 102, 0.12)'
    },
    {
      id: 'telegram',
      name: 'Telegram',
      url: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
      color: '#229ED9',
      bgColor: 'rgba(34, 158, 217, 0.12)'
    },
    {
      id: 'twitter',
      name: 'X (Twitter)',
      url: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      color: '#1DA1F2',
      bgColor: 'rgba(29, 161, 242, 0.12)'
    },
    {
      id: 'facebook',
      name: 'Facebook',
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      color: '#1877F2',
      bgColor: 'rgba(24, 119, 242, 0.12)'
    },
    {
      id: 'reddit',
      name: 'Reddit',
      url: `https://reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(text)}`,
      color: '#FF4500',
      bgColor: 'rgba(255, 69, 0, 0.12)'
    },
    {
      id: 'email',
      name: 'Email',
      url: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text + '\n\nWatch here: ' + url)}`,
      color: '#e297ad',
      bgColor: 'rgba(226, 151, 173, 0.12)'
    }
  ];

  return { shareUrl: url, title, text, links };
}

export async function shareMedia(
  item: MediaItem,
  options?: ShareMediaOptions
): Promise<ShareResult> {
  const url = getShareableMediaUrl(item, options);
  const mediaLabel = item.media_type === 'tv'
    ? options?.season && options?.episode
      ? `${item.title} (S${options.season} E${options.episode})`
      : item.title
    : item.title;

  const shareData: ShareData = {
    title: `Watch ${mediaLabel} on Stardusty`,
    text: `Stream ${mediaLabel} in crisp 4K / HD quality on Stardusty!`,
    url
  };

  // 1. Try native Web Share API if supported and permitted
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(shareData);
      return { success: true, method: 'native', url };
    } catch (err: unknown) {
      // AbortError means user cancelled native share sheet - treat as resolved
      if (err instanceof Error && err.name === 'AbortError') {
        return { success: true, method: 'native', url };
      }
      // If permission denied or iframe blocked, fallback to clipboard
    }
  }

  // 2. Fallback to clipboard
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return { success: true, method: 'clipboard', url };
    }
  } catch (err) {
    console.warn('Clipboard write failed:', err);
  }

  // 3. Fallback to execCommand for older environments
  try {
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      return { success: true, method: 'clipboard', url };
    }
  } catch {
    // Ignore
  }

  return { success: false, method: 'clipboard', url };
}

export function parseMediaDeepLink(searchString: string): {
  mediaId: string | null;
  season: number | null;
  episode: number | null;
} {
  try {
    const params = new URLSearchParams(searchString);
    const mediaId = params.get('watch') || params.get('play') || null;
    const sRaw = params.get('s') || params.get('season');
    const eRaw = params.get('e') || params.get('episode');

    const season = sRaw && !isNaN(Number(sRaw)) ? Math.max(1, parseInt(sRaw, 10)) : null;
    const episode = eRaw && !isNaN(Number(eRaw)) ? Math.max(1, parseInt(eRaw, 10)) : null;

    return { mediaId, season, episode };
  } catch {
    return { mediaId: null, season: null, episode: null };
  }
}
