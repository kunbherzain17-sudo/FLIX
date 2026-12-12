import React, { useEffect, useState } from 'react';
import {
  Download,
  Play,
  Trash2,
  Send,
  HardDrive,
  X,
  CheckCircle2,
  AlertCircle,
  Film
} from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  OfflineDownloadRecord,
  subscribeOfflineState,
  cancelBackgroundDownload,
  deleteOfflineDownload,
  resolveOfflinePlaybackUrl,
  buildOfflineMediaItem,
  formatDownloadSize
} from '../utils/offlineLibrary';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from '../config/community';
import { NavTab } from './Navbar';

interface DownloadsViewProps {
  onPlayMedia: (item: MediaItem) => void;
  onSelectTab: (tab: NavTab) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  onPlayMedia,
  onSelectTab,
  onNotify
}) => {
  const [records, setRecords] = useState<OfflineDownloadRecord[]>([]);
  const [openingKey, setOpeningKey] = useState<string | null>(null);

  useEffect(() => {
    return subscribeOfflineState(setRecords);
  }, []);

  const activeDownloads = records.filter((r) => r.status === 'downloading');
  const readyDownloads = records.filter((r) => r.status === 'ready');
  const failedDownloads = records.filter((r) => r.status === 'error');
  const totalBytes = readyDownloads.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);

  const handleWatchOffline = async (record: OfflineDownloadRecord) => {
    setOpeningKey(record.key);
    try {
      const objectUrl = await resolveOfflinePlaybackUrl(record.key);
      if (!objectUrl) {
        onNotify?.({
          title: 'Offline file unavailable',
          description: 'Please re-download this title to restore offline playback.',
          type: 'warning'
        });
        return;
      }
      const offlineMedia = buildOfflineMediaItem(record, objectUrl);
      onPlayMedia(offlineMedia);
    } finally {
      setOpeningKey(null);
    }
  };

  const handleDelete = async (record: OfflineDownloadRecord) => {
    await deleteOfflineDownload(record.key);
    onNotify?.({
      title: 'Removed from Offline Library',
      description: record.title,
      type: 'info'
    });
  };

  return (
    <section
      data-testid="downloads-library-view"
      className="flix-page-gutter pt-28 sm:pt-32 pb-16 min-h-[75vh]"
    >
      {/* Header & Storage Summary */}
      <div className="mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#e6537a]/22 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#f3b8c8]">
            <HardDrive className="h-4 w-4 text-[#e6537a]" />
            <span>In-App Offline Library</span>
          </div>
          <h1 className="flix-display text-3xl sm:text-5xl text-white mt-1.5">
            Downloads
          </h1>
          <p className="mt-1.5 text-sm text-[#d6c0ca]">
            Watch your downloaded movies, series, anime &amp; K-Dramas offline inside Stardusty — stored privately in-app just like YouTube Downloads (never appears in phone gallery).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-2xl border border-[#e6537a]/24 bg-[#271823] px-4 py-2.5 text-xs">
            <span className="text-[#d6c0ca]">Offline storage: </span>
            <strong className="text-white">
              {readyDownloads.length} {readyDownloads.length === 1 ? 'title' : 'titles'} ·{' '}
              {formatDownloadSize(totalBytes)}
            </strong>
          </div>

          <a
            href={TELEGRAM_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="downloads-telegram-link"
            className="inline-flex items-center gap-2 rounded-full border border-[#38bdf8]/40 bg-[#172c3c] px-4 py-2.5 text-xs font-bold text-[#e0f2fe] hover:bg-[#1e3a52] transition-colors"
          >
            <Send className="h-3.5 w-3.5 text-[#38bdf8]" />
            <span>Join Telegram ({TELEGRAM_HANDLE})</span>
          </a>
        </div>
      </div>

      {/* Active Background Downloads */}
      {activeDownloads.length > 0 && (
        <div className="mb-8 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Download className="h-4 w-4 text-[#e6537a] animate-bounce" />
            <span>Downloading in Background ({activeDownloads.length})</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {activeDownloads.map((item) => (
              <div
                key={item.key}
                data-testid={`active-download-${item.key}`}
                className="flex items-center gap-3.5 rounded-2xl border border-[#e6537a]/35 bg-[#271823] p-3.5 shadow-lg"
              >
                <img
                  src={getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w780')}
                  alt={item.title}
                  className="h-16 w-28 rounded-xl object-cover bg-[#1c1119] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white truncate">
                      {item.title}
                      {item.season && item.episode ? ` (S${item.season}:E${item.episode})` : ''}
                    </p>
                    <span className="rounded-md bg-[#4c243a] px-2 py-0.5 text-[10px] font-bold text-[#ffd7e2] shrink-0">
                      {item.qualityLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#d6c0ca] truncate mt-0.5">{item.message}</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#150c12]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#ff476c] to-[#e6537a] transition-all duration-300"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => cancelBackgroundDownload(item.key)}
                  aria-label={`Cancel download for ${item.title}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1c1119] text-[#d6c0ca] hover:bg-[#4c243a] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ready Offline Library */}
      {readyDownloads.length > 0 ? (
        <div className="space-y-4">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Saved for Offline Playback</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {readyDownloads.map((record) => (
              <article
                key={record.key}
                data-testid={`offline-item-${record.key}`}
                className="group overflow-hidden rounded-2xl border border-[#e6537a]/22 bg-[#271823] shadow-lg transition-all hover:border-[#e6537a]/55 hover:-translate-y-1 flex flex-col"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-[#1c1119]">
                  {record.backdrop_path || record.poster_path ? (
                    <img
                      src={getOptimizedImageUrl(record.backdrop_path || record.poster_path, 'w780')}
                      alt={record.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#d6c0ca]">
                      <Film className="h-8 w-8" />
                    </div>
                  )}
                  <span className="absolute left-2.5 top-2.5 rounded-md border border-emerald-400/35 bg-[#150d13]/85 px-2 py-0.5 text-[10px] font-bold text-emerald-300 backdrop-blur-md">
                    {record.qualityLabel}
                  </span>
                  <span className="absolute right-2.5 top-2.5 rounded-md bg-[#150d13]/85 px-2 py-0.5 text-[10px] font-semibold text-[#faf2f6] backdrop-blur-md">
                    {formatDownloadSize(record.sizeBytes)}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">
                      {record.title}
                    </h3>
                    <p className="text-xs text-[#d6c0ca] mt-0.5">
                      {record.media_type === 'tv' && record.season && record.episode
                        ? `Season ${record.season} · Episode ${record.episode}`
                        : record.genres[0] || 'Movie'}
                      {' · '}
                      Ready offline
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid={`watch-offline-${record.key}`}
                      onClick={() => handleWatchOffline(record)}
                      disabled={openingKey === record.key}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#e6537a] to-[#a9264c] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 cursor-pointer disabled:opacity-60"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>{openingKey === record.key ? 'Loading…' : 'Watch Offline'}</span>
                    </button>


                    <button
                      type="button"
                      onClick={() => handleDelete(record)}
                      aria-label={`Delete ${record.title} from offline library`}
                      title="Remove offline download"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1c1119] text-[#d6c0ca] hover:bg-red-900/50 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : activeDownloads.length === 0 ? (
        <div className="rounded-3xl border border-[#e6537a]/22 bg-[#271823]/75 px-6 py-16 text-center max-w-xl mx-auto">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-[#e6537a]/30 bg-[#35212f] text-[#f3b8c8]">
            <Download className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">No offline downloads yet</h2>
          <p className="mt-2 text-sm text-[#d6c0ca] leading-relaxed">
            Open any movie, series episode, K-Drama, or anime, tap <strong className="text-white">Download</strong>, and pick <strong className="text-white">4K</strong>, <strong className="text-white">1080p</strong>, <strong className="text-white">720p</strong>, or <strong className="text-white">480p</strong>. Downloads continue smoothly in the background while you keep browsing.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onSelectTab('movies')}
              className="rounded-full bg-gradient-to-r from-[#e6537a] to-[#a9264c] px-5 py-2.5 text-xs font-bold text-white hover:brightness-110 cursor-pointer"
            >
              Browse Movies
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('kdrama')}
              className="rounded-full border border-[#e6537a]/35 bg-[#35212f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#4c243a] cursor-pointer"
            >
              Explore K-Drama
            </button>
          </div>
        </div>
      ) : null}

      {/* Interrupted / Failed Downloads */}
      {failedDownloads.length > 0 && (
        <div className="mt-8 space-y-3">
          <h2 className="text-sm font-bold text-[#f5b53f] flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span>Incomplete Downloads</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {failedDownloads.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-[#271823] px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{item.title}</p>
                  <p className="text-[#d6c0ca] truncate">{item.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(item)}
                  className="rounded-full border border-white/15 bg-[#1c1119] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#35212f] cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default DownloadsView;
