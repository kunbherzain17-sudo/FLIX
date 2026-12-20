export const TELEGRAM_CHANNEL_URL =
  import.meta.env?.VITE_TELEGRAM_URL || 'https://t.me/StarDustyMovies';

const extractedHandle = (() => {
  try {
    const u = new URL(TELEGRAM_CHANNEL_URL);
    const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
    return seg ? `@${seg.replace(/^@/, '')}` : '@StarDustyMovies';
  } catch {
    return '@StarDustyMovies';
  }
})();

export const TELEGRAM_HANDLE = extractedHandle;
