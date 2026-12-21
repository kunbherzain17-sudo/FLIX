export const TELEGRAM_CHANNEL_URL =
  import.meta.env?.VITE_TELEGRAM_URL || 'https://t.me/StarDustyMovies';

export const DISCORD_INVITE_URL =
  (import.meta.env?.VITE_DISCORD_URL || 'https://discord.gg/PBEc55568').trim();

export const GITHUB_REPO_URL =
  (import.meta.env?.VITE_GITHUB_URL || '').trim();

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
