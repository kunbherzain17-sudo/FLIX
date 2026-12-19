import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Play,
  Trash2,
  HardDrive,
  X,
  CheckCircle2,
  AlertCircle,
  Film,
  Zap,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  ListVideo
} from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  OfflineDownloadRecord,
  subscribeOfflineState,
  cancelBackgroundDownload,
  deleteOfflineDownload,
  resolveOfflinePlaybackSource,
  buildOfflineMediaItem,
  formatDownloadSize
} from '../utils/offlineLibrary';
import {
  groupOfflineDownloadsIntoPlaylists,
  OfflinePlaylistGroup
} from '../utils/offlinePlaylists';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { NavTab } from './Navbar';
import { StardustyPlusModal } from './StardustyPlusModal';
import {
  formatPriorityPassRemaining,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  isPriorityPassActive,
  PRIORITY_PASS_EVENT
} from '../utils/monetizationEngine';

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
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<OfflineDownloadRecord | null>(null);
  const [pendingDeletePlaylist, setPendingDeletePlaylist] = useState<OfflinePlaylistGroup | null>(null);
  const [expandedPlaylists, setExpandedPlaylists] = useState<Record<string, boolean>>({});
  const [isPlusModalOpen, setIsPlusModalOpen] = useState<boolean>(false);
  const [passState, setPassState] = useState(() => getPriorityPassState());

  useEffect(() => {
    const syncPass = () => setPassState(getPriorityPassState());
    window.addEventListener(PRIORITY_PASS_EVENT, syncPass);
    const unsubOffline = subscribeOfflineState(setRecords);
    return () => {
      window.removeEventListener(PRIORITY_PASS_EVENT, syncPass);
      unsubOffline();
    };
  }, []);

  const activeDownloads = useMemo(() => records.filter((r) => r.status === 'downloading'), [records]);
  const readyDownloads = useMemo(() => records.filter((r) => r.status === 'ready'), [records]);
  const failedDownloads = useMemo(() => records.filter((r) => r.status === 'error'), [records]);
  const totalBytes = useMemo(
    () => readyDownloads.reduce((sum, r) => sum + (r.sizeBytes || 0), 0),
    [readyDownloads]
  );
  const { playlists, standalone } = useMemo(
    () => groupOfflineDownloadsIntoPlaylists(readyDownloads),
    [readyDownloads]
  );

  const togglePlaylist = (id: string) => {
    setExpandedPlaylists((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleWatchOffline = async (record: OfflineDownloadRecord) => {
    setOpeningKey(record.key);
    try {
      const source = await resolveOfflinePlaybackSource(record.key);
      if (!source) {
        onNotify?.({
          title: 'Offline file unavailable',
          description: 'Please re-download to restore offline playback.',
          type: 'warning'
        });
        return;
      }
      const offlineMedia = buildOfflineMediaItem(
        record,
        source.url,
        source.mime,
        source.durationSec,
        source.segments
      );
      onPlayMedia(offlineMedia);
    } finally {
      setOpeningKey(null);
    }
  };

  const confirmDelete = async () => {
    if (pendingDeletePlaylist) {
      const targetPlaylist = pendingDeletePlaylist;
      setPendingDeletePlaylist(null);
      for (const item of targetPlaylist.items) {
        await deleteOfflineDownload(item.key);
      }
      onNotify?.({
        title: 'Removed playlist folder',
        description: `${targetPlaylist.title} (${targetPlaylist.itemCount} items)`,
        type: 'info'
      });
      return;
    }
    if (!pendingDeleteRecord) return;
    const target = pendingDeleteRecord;
    setPendingDeleteRecord(null);
    await deleteOfflineDownload(target.key);
    onNotify?.({
      title: 'Removed from Offline Library',
      description: target.title,
      type: 'info'
    });
  };

  return (
    <section
      data-testid="downloads-library-view"
      className="flix-page-gutter pt-20 sm:pt-32 pb-28 sm:pb-16 min-h-[75vh]"
    >
      {/* Header & Storage Summary */}
      <div className="mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/65">
            <HardDrive className="h-4 w-4 text-white/80" />
            <span>In-App Offline Library</span>
          </div>
          <h1 className="flix-display text-3xl sm:text-5xl text-white mt-1.5">
            Downloads
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="downloads-priority-pass-button"
            onClick={() => setIsPlusModalOpen(true)}
            className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
              isPriorityPassActive(passState)
                ? 'border-white/25 bg-[#19191f] text-white'
                : 'border-white/15 bg-white text-[#0b0b0d] hover:bg-[#e8e8ea]'
            }`}
          >
            <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isPriorityPassActive(passState)
                ? `4K Priority Pass · ${formatPriorityPassRemaining(getPriorityPassRemainingMs(passState))}`
                : 'Unlock 24h 4K Priority Pass'}
            </span>
          </button>

          <div className="rounded-2xl border border-white/12 bg-[#141418] px-4 py-2.5 text-xs">
            <span className="text-white/55">Offline storage: </span>
            <strong className="text-white">
              {formatDownloadSize(totalBytes)}
            </strong>
          </div>
        </div>
      </div>

      {/* Active Background Downloads */}
      {activeDownloads.length > 0 && (
        <div className="mb-8 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Download className="h-4 w-4 text-white/85 animate-bounce" />
            <span>Downloading in Background ({activeDownloads.length})</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {activeDownloads.map((item) => (
              <div
                key={item.key}
                data-testid={`active-download-${item.key}`}
                className="flex items-center gap-3.5 rounded-2xl border border-white/12 bg-[#141418] p-3.5 shadow-lg"
              >
                <img
                  src={getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w780')}
                  alt={item.title}
                  className="h-16 w-28 rounded-xl object-cover bg-[#0f0f12] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white truncate">
                      {item.title}
                      {item.season && item.episode ? ` (S${item.season}:E${item.episode})` : ''}
                    </p>
                    <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                      {item.qualityLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/55 truncate mt-0.5">{item.message}</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#ff8a3d] transition-all duration-300"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => cancelBackgroundDownload(item.key)}
                  aria-label={`Cancel download for ${item.title}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1a1a20] text-white/65 hover:bg-white/15 hover:text-white cursor-pointer"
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
        <div className="space-y-8">
          {/* Playlists & Collections Folders (Multi-episode TV shows & multi-part movies) */}
          {playlists.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-white/85" />
                <span>Playlists & Folders ({playlists.length})</span>
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {playlists.map((playlist) => {
                  const isOpen = expandedPlaylists[playlist.id] ?? true;
                  const firstItem = playlist.items[0];
                  return (
                    <article
                      key={playlist.id}
                      data-testid={`offline-playlist-${playlist.id}`}
                      className="overflow-hidden rounded-2xl border border-white/12 bg-[#141418] shadow-lg flex flex-col"
                    >
                      <div className="flex items-center gap-4 p-4 border-b border-white/8">
                        <div className="relative h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-[#0f0f12]">
                          {playlist.backdrop_path || playlist.poster_path ? (
                            <img
                              src={getOptimizedImageUrl(playlist.backdrop_path || playlist.poster_path, 'w780')}
                              alt={playlist.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/45">
                              <ListVideo className="h-7 w-7" />
                            </div>
                          )}
                          <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {playlist.itemCount} {playlist.kind === 'tv' ? 'eps' : 'parts'}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/55">
                            <ListVideo className="h-3.5 w-3.5" />
                            <span>{playlist.kind === 'tv' ? 'Series Playlist' : 'Multi-Part Collection'}</span>
                          </div>
                          <h3 className="text-base font-bold text-white truncate mt-0.5">
                            {playlist.title}
                          </h3>
                          <p className="text-xs text-white/55 mt-0.5">
                            {playlist.itemCount} downloaded · {formatDownloadSize(playlist.totalSizeBytes)}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => firstItem && handleWatchOffline(firstItem)}
                              disabled={!firstItem || openingKey === firstItem.key}
                              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer disabled:opacity-60"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              <span>
                                {playlist.kind === 'tv' && firstItem?.season && firstItem?.episode
                                  ? `Play S${firstItem.season}:E${firstItem.episode}`
                                  : 'Play Part 1'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => togglePlaylist(playlist.id)}
                              aria-expanded={isOpen}
                              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#1a1a20] px-3 py-1.5 text-[11px] font-semibold text-white/85 hover:bg-white/15 cursor-pointer"
                            >
                              <span>{isOpen ? 'Hide' : 'Show'} list</span>
                              {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeletePlaylist(playlist)}
                              aria-label={`Delete playlist ${playlist.title}`}
                              title="Delete entire playlist"
                              className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1a1a20] text-white/60 hover:bg-red-900/50 hover:text-white cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isOpen && (
                        <ul className="divide-y divide-white/8 bg-[#101014]">
                          {playlist.items.map((item, idx) => (
                            <li
                              key={item.key}
                              data-testid={`offline-item-${item.key}`}
                              className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.03] transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="text-[11px] font-bold text-white/40 w-5 text-right shrink-0">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {playlist.kind === 'tv' && item.season && item.episode
                                      ? `S${item.season}:E${item.episode} · ${item.title}`
                                      : item.title}
                                  </p>
                                  <p className="text-[11px] text-white/50">
                                    {item.qualityLabel}
                                    {item.audioLanguageLabel ? ` · ${item.audioLanguageLabel}` : ''}
                                    {' · '}
                                    {formatDownloadSize(item.sizeBytes)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  data-testid={`watch-offline-${item.key}`}
                                  onClick={() => handleWatchOffline(item)}
                                  disabled={openingKey === item.key}
                                  className="inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1 text-[11px] font-bold text-[#0b0b0d] hover:bg-white cursor-pointer disabled:opacity-60"
                                >
                                  <Play className="h-2.5 w-2.5 fill-current" />
                                  <span>{openingKey === item.key ? '…' : 'Play'}</span>
                                </button>
                                <button
                                  type="button"
                                  data-testid={`delete-offline-${item.key}`}
                                  onClick={() => setPendingDeleteRecord(item)}
                                  aria-label={`Delete ${item.title}`}
                                  className="grid h-7 w-7 place-items-center rounded-full border border-white/12 bg-[#1a1a20] text-white/60 hover:bg-red-900/50 hover:text-white cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Standalone Downloads */}
          {standalone.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{playlists.length > 0 ? 'Individual Downloads' : 'Saved for Offline Playback'}</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {standalone.map((record) => (
                  <article
                    key={record.key}
                    data-testid={`offline-item-${record.key}`}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-lg transition-all hover:border-white/30 hover:-translate-y-1 flex flex-col"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0f0f12]">
                      {record.backdrop_path || record.poster_path ? (
                        <img
                          src={getOptimizedImageUrl(record.backdrop_path || record.poster_path, 'w780')}
                          alt={record.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/45">
                          <Film className="h-8 w-8" />
                        </div>
                      )}
                      <span className="absolute left-2.5 top-2.5 rounded-md border border-emerald-400/35 bg-[#101014]/90 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        {record.qualityLabel}
                      </span>
                      <span className="absolute right-2.5 top-2.5 rounded-md bg-[#101014]/90 px-2 py-0.5 text-[10px] font-semibold text-white/85">
                        {formatDownloadSize(record.sizeBytes)}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4 gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-white line-clamp-1">
                          {record.title}
                        </h3>
                        <p className="text-xs text-white/55 mt-0.5">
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
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer disabled:opacity-60"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>{openingKey === record.key ? 'Loading…' : 'Watch Offline'}</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`delete-offline-${record.key}`}
                          onClick={() => setPendingDeleteRecord(record)}
                          aria-label={`Delete ${record.title} from offline library`}
                          title="Remove offline download"
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1a1a20] text-white/65 hover:bg-red-900/50 hover:text-white cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : activeDownloads.length === 0 ? (
        <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-white/12 bg-[#1a1a20] text-white/80">
            <Download className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">No offline downloads yet</h2>
          <p className="mt-2 text-sm text-white/55 leading-relaxed">
            Open any movie, series episode, K-Drama, or anime, tap <strong className="text-white">Download</strong>, and choose from the real available qualities (up to <strong className="text-white">4K</strong> when the source supports it). Multiple episodes and movie parts auto-group into clean playlists.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onSelectTab('movies')}
              className="rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer"
            >
              Browse Movies
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('kdrama')}
              className="rounded-full border border-white/14 bg-[#18181d] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#222229] cursor-pointer"
            >
              Explore K-Drama
            </button>
          </div>
        </div>
      ) : null}

      {/* Interrupted / Failed Downloads */}
      {failedDownloads.length > 0 && (
        <div className="mt-8 space-y-3">
          <h2 className="text-sm font-bold text-[#e2b84a] flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span>Incomplete Downloads</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {failedDownloads.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-[#141418] px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{item.title}</p>
                  <p className="text-white/55 truncate">{item.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDeleteRecord(item)}
                  className="rounded-full border border-white/15 bg-[#1a1a20] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {(pendingDeleteRecord || pendingDeletePlaylist) && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-offline-heading"
          data-testid="delete-confirm-modal"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          onClick={() => {
            setPendingDeleteRecord(null);
            setPendingDeletePlaylist(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/14 bg-[#121216] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-offline-heading" className="text-lg font-bold text-white">
              {pendingDeletePlaylist ? 'Remove playlist folder?' : 'Remove download?'}
            </h2>
            <p className="mt-2 text-sm text-white/65 leading-relaxed">
              {pendingDeletePlaylist ? (
                <>
                  Delete all <strong className="text-white">{pendingDeletePlaylist.itemCount}</strong> items in{' '}
                  <strong className="text-white">{pendingDeletePlaylist.title}</strong> from your offline library?
                </>
              ) : (
                <>
                  Delete <strong className="text-white">{pendingDeleteRecord?.title}</strong>
                  {pendingDeleteRecord?.season && pendingDeleteRecord?.episode
                    ? ` (S${pendingDeleteRecord.season}:E${pendingDeleteRecord.episode})`
                    : ''}{' '}
                  from your offline library?
                </>
              )}
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="cancel-delete-offline"
                onClick={() => {
                  setPendingDeleteRecord(null);
                  setPendingDeletePlaylist(null);
                }}
                className="rounded-full border border-white/15 bg-[#1a1a20] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/15 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-offline"
                onClick={() => void confirmDelete()}
                className="rounded-full bg-red-600 hover:bg-red-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <StardustyPlusModal
        isOpen={isPlusModalOpen}
        onClose={() => setIsPlusModalOpen(false)}
        onUnlocked={() => {
          onNotify?.({
            title: '24h 4K Priority Pass Activated',
            description: 'Zero pre-rolls & mid-rolls unlocked for 24 hours.',
            type: 'success'
          });
        }}
      />
    </section>
  );
};

export default DownloadsView;
