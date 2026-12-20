import React, { useState, useEffect } from 'react';
import {
  Download,
  Bookmark,
  History,
  Bell,
  Play,
  Trash2,
  Film,
  X,
  Clock
} from 'lucide-react';
import { MediaItem } from '../types/media';
import {
  OfflineDownloadRecord,
  subscribeOfflineState,
  ensureOfflineLibraryLoaded,
  cancelBackgroundDownload,
  deleteOfflineDownload,
  resolveOfflinePlaybackSource,
  buildOfflineMediaItem,
  formatDownloadSize
} from '../utils/offlineLibrary';
import { loadReminders, toggleReminder, REMINDERS_EVENT, MediaReminder } from '../utils/reminders';
import {
  getContinueWatchingEntries,
  formatPlaybackClock,
  removeWatchProgress,
  WATCH_PROGRESS_EVENT,
  WatchProgressRecord
} from '../utils/watchProgress';
import { getOptimizedImageUrl } from '../utils/mediaEnricher';
import { NavTab } from './Navbar';

interface LibraryViewProps {
  onPlayMedia: (item: MediaItem) => void;
  onShowDetails: (item: MediaItem) => void;
  onSelectTab: (tab: NavTab) => void;
  watchlistItems: MediaItem[];
  onToggleWatchlist: (id: number | string) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

type LibrarySubTab = 'downloads' | 'watchlist' | 'continue' | 'history' | 'reminders';

export const LibraryView: React.FC<LibraryViewProps> = ({
  onPlayMedia,
  onShowDetails,
  onSelectTab,
  watchlistItems,
  onToggleWatchlist,
  onNotify
}) => {
  const [activeSubTab, setActiveSubTab] = useState<LibrarySubTab>('downloads');
  const [offlineRecords, setOfflineRecords] = useState<OfflineDownloadRecord[]>([]);
  const [reminders, setReminders] = useState(() => loadReminders());
  const [continueEntries, setContinueEntries] = useState<WatchProgressRecord[]>(() =>
    getContinueWatchingEntries()
  );
  const [historyItems, setHistoryItems] = useState<MediaItem[]>([]);
  const [openingKey, setOpeningKey] = useState<string | null>(null);

  useEffect(() => {
    void ensureOfflineLibraryLoaded();
    const unsubOffline = subscribeOfflineState(setOfflineRecords);
    const syncRem = () => setReminders(loadReminders());
    window.addEventListener(REMINDERS_EVENT, syncRem);

    const syncProgressAndHistory = () => {
      setContinueEntries(getContinueWatchingEntries());
      try {
        const raw = JSON.parse(localStorage.getItem('flix_watch_history') || '[]');
        if (Array.isArray(raw)) setHistoryItems(raw);
      } catch {
        setHistoryItems([]);
      }
    };
    syncProgressAndHistory();
    window.addEventListener(WATCH_PROGRESS_EVENT, syncProgressAndHistory);

    return () => {
      unsubOffline();
      window.removeEventListener(REMINDERS_EVENT, syncRem);
      window.removeEventListener(WATCH_PROGRESS_EVENT, syncProgressAndHistory);
    };
  }, []);

  const handleWatchOffline = async (record: OfflineDownloadRecord) => {
    setOpeningKey(record.key);
    try {
      const source = await resolveOfflinePlaybackSource(record.key);
      if (!source) {
        onNotify?.({ title: 'Offline file unavailable', type: 'warning' });
        return;
      }
      const item = buildOfflineMediaItem(record, source.url, source.mime, source.durationSec, source.segments);
      onPlayMedia(item);
    } finally {
      setOpeningKey(null);
    }
  };

  const handleOpenProgressItem = (entry: WatchProgressRecord) => {
    if (entry.mediaSnapshot) {
      onShowDetails({
        ...entry.mediaSnapshot,
        initialSeason: entry.season,
        initialEpisode: entry.episode
      });
      return;
    }
    onShowDetails({
      id: entry.id,
      tmdbId: entry.tmdbId || (typeof entry.id === 'number' ? entry.id : 0),
      imdbId: '',
      title: entry.title || 'Saved Title',
      overview: '',
      poster_path: entry.poster_path || '',
      backdrop_path: entry.backdrop_path || entry.poster_path || '',
      media_type: entry.mediaType,
      vote_average: 0,
      vote_count: 0,
      genres: [],
      age_rating: 'PG-13',
      match_score: 90,
      initialSeason: entry.season,
      initialEpisode: entry.episode
    });
  };

  const subTabs: Array<{
    id: LibrarySubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'downloads', label: `Downloads (${offlineRecords.length})`, icon: Download },
    { id: 'watchlist', label: `Watch Later (${watchlistItems.length})`, icon: Bookmark },
    { id: 'continue', label: `Continue (${continueEntries.length})`, icon: Clock },
    { id: 'history', label: `History (${historyItems.length})`, icon: History },
    { id: 'reminders', label: `Reminders (${reminders.length})`, icon: Bell }
  ];

  return (
    <section
      data-testid="library-hub-view"
      className="flix-page-gutter pt-20 sm:pt-32 pb-28 sm:pb-16 min-h-[calc(100vh-96px)]"
    >
      <div className="mb-7 flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-white/65">
            Personal Space
          </span>
          <h1 className="flix-display text-3xl sm:text-5xl text-white mt-1.5">
            My Library
          </h1>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`library-subtab-${tab.id}`}
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#0b0b0d] shadow-lg'
                    : 'border border-white/14 bg-[#141418] text-white/80 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeSubTab === 'downloads' && (
        <div className="space-y-6">
          {offlineRecords.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {offlineRecords.map((record) => {
                const thumbUrl = getOptimizedImageUrl(record.backdrop_path || record.poster_path, 'w780');
                const isDownloading = record.status === 'downloading';
                return (
                  <article
                    key={record.key}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-lg flex flex-col"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0f0f12] flex items-center justify-center">
                      <Film className="h-6 w-6 text-white/35" aria-hidden="true" />
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={record.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      )}
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-black/85 px-2 py-0.5 text-[10px] font-bold text-white">
                        {record.qualityLabel}
                        {record.audioLanguageLabel ? ` · ${record.audioLanguageLabel}` : ''}
                      </span>
                      {isDownloading && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                          <div
                            className="h-full bg-white transition-[width] duration-200"
                            style={{ width: `${Math.max(4, Math.min(100, record.percent))}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="p-4 flex flex-1 flex-col justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-white truncate">{record.title}</h3>
                        <p className="text-xs text-white/55 mt-0.5">
                          {record.media_type === 'tv' && record.season && record.episode
                            ? `S${record.season} · E${record.episode}`
                            : 'Offline Movie'}
                          {' · '}
                          {isDownloading
                            ? `${Math.round(record.percent)}%`
                            : record.status === 'error'
                              ? 'Failed'
                              : formatDownloadSize(record.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isDownloading ? (
                          <button
                            type="button"
                            onClick={() => cancelBackgroundDownload(record.key)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Cancel ({Math.round(record.percent)}%)</span>
                          </button>
                        ) : (
                          <>
                            {record.status === 'ready' && (
                              <button
                                type="button"
                                onClick={() => handleWatchOffline(record)}
                                disabled={openingKey === record.key}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer disabled:opacity-60"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                <span>Play Offline</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteOfflineDownload(record.key)}
                              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-[#1a1a20] text-white/70 hover:bg-red-900/50 hover:text-white cursor-pointer"
                              aria-label="Delete download"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
              <Download className="mx-auto h-12 w-12 text-white/40 mb-3" />
              <h2 className="text-lg font-bold text-white">No downloads in your library</h2>
              <p className="mt-1 text-xs text-white/55">
                Download movies or episodes in your preferred language to watch offline anytime.
              </p>
              <button
                type="button"
                onClick={() => onSelectTab('movies')}
                className="mt-5 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer"
              >
                Browse Movies
              </button>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'watchlist' && (
        <div className="space-y-6">
          {watchlistItems.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {watchlistItems.map((item) => {
                const thumbUrl = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w780');
                return (
                  <article
                    key={`${item.media_type}:${item.id}`}
                    onClick={() => onShowDetails(item)}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-lg cursor-pointer transition-all hover:border-white/30 hover:-translate-y-1 flex flex-col"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0f0f12] flex items-center justify-center">
                      <Film className="h-6 w-6 text-white/35" aria-hidden="true" />
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={item.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      )}
                      {item.vote_average > 0 && (
                        <span className="absolute top-2.5 left-2.5 text-[10px] font-semibold text-white bg-black/82 px-2 py-0.5 rounded-full">
                          ★ {item.vote_average.toFixed(1)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatchlist(item.id);
                        }}
                        aria-label={`Remove ${item.title} from Watch Later`}
                        className="absolute top-2 right-2 grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/75 text-white/80 hover:bg-red-900/70 hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="p-4 flex flex-1 flex-col justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white truncate">{item.title}</h3>
                        <p className="text-xs text-white/55 mt-0.5">
                          {item.media_type === 'tv' ? 'Series' : 'Movie'}
                          {(item.release_date || item.first_air_date)
                            ? ` · ${(item.release_date || item.first_air_date || '').slice(0, 4)}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
              <Bookmark className="mx-auto h-12 w-12 text-white/40 mb-3" />
              <h2 className="text-lg font-bold text-white">Your Watch Later list is empty</h2>
              <p className="mt-1 text-xs text-white/55">
                Tap the + button on any movie or series to save it here for later.
              </p>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'continue' && (
        <div className="space-y-6">
          {continueEntries.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {continueEntries.map((entry) => {
                const thumbUrl = getOptimizedImageUrl(entry.backdrop_path || entry.poster_path || '', 'w780');
                return (
                  <article
                    key={entry.key}
                    onClick={() => handleOpenProgressItem(entry)}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-lg cursor-pointer transition-all hover:border-white/30 flex flex-col"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0f0f12] flex items-center justify-center">
                      <Film className="h-6 w-6 text-white/35" aria-hidden="true" />
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={entry.title || 'Continue watching'}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeWatchProgress(entry.mediaType, entry.id);
                        }}
                        aria-label="Remove from Continue Watching"
                        className="absolute top-2 right-2 grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/75 text-white/80 hover:bg-red-900/70 hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                        <div
                          className="h-full bg-white"
                          style={{ width: `${Math.max(4, Math.min(100, entry.percent))}%` }}
                        />
                      </div>
                    </div>
                    <div className="p-4">
                      <h3 className="text-sm font-bold text-white truncate">
                        {entry.title || 'Saved Title'}
                      </h3>
                      <p className="text-xs text-white/55 mt-0.5 tabular-nums">
                        {entry.mediaType === 'tv' && entry.season && entry.episode
                          ? `S${entry.season}:E${entry.episode} · `
                          : ''}
                        {formatPlaybackClock(entry.currentTime)} ({entry.percent}%)
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
              <Clock className="mx-auto h-12 w-12 text-white/40 mb-3" />
              <h2 className="text-lg font-bold text-white">Nothing paused right now</h2>
              <p className="mt-1 text-xs text-white/55">
                Start watching any movie or episode and resume right where you left off.
              </p>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'history' && (
        <div className="space-y-6">
          {historyItems.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {historyItems.map((item) => {
                const thumbUrl = getOptimizedImageUrl(item.backdrop_path || item.poster_path, 'w780');
                return (
                  <article
                    key={`hist:${item.media_type}:${item.id}`}
                    onClick={() => onShowDetails(item)}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-lg cursor-pointer transition-all hover:border-white/30 flex flex-col"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0f0f12] flex items-center justify-center">
                      <Film className="h-6 w-6 text-white/35" aria-hidden="true" />
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={item.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      )}
                    </div>
                    <div className="p-4">
                      <h3 className="text-sm font-bold text-white truncate">{item.title}</h3>
                      <p className="text-xs text-white/55 mt-0.5">Recently Watched</p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
              <History className="mx-auto h-12 w-12 text-white/40 mb-3" />
              <h2 className="text-lg font-bold text-white">No watch history</h2>
              <p className="mt-1 text-xs text-white/55">Titles you watch will appear here.</p>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'reminders' && (
        <div className="space-y-6">
          {reminders.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {reminders.map((rem: MediaReminder) => {
                const openReminderItem = () =>
                  onShowDetails({
                    id: rem.id,
                    media_type: rem.media_type,
                    title: rem.title,
                    poster_path: rem.poster_path,
                    backdrop_path: rem.backdrop_path,
                    genres: [],
                    vote_average: 0,
                    vote_count: 0,
                    overview: '',
                    tmdbId: rem.tmdbId,
                    imdbId: '',
                    age_rating: 'PG',
                    match_score: 90
                  });
                return (
                  <div
                    key={`${rem.media_type}:${rem.id}`}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-white/12 bg-[#141418] p-4 shadow-lg"
                  >
                    <button
                      type="button"
                      onClick={openReminderItem}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <h3 className="text-sm font-bold text-white truncate hover:underline">{rem.title}</h3>
                      <p className="text-xs text-white/55 mt-0.5">
                        {rem.media_type === 'tv' ? 'Series Release Reminder' : 'Movie Reminder'}
                        {rem.targetDate ? ` · ${rem.targetDate}` : ''}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        toggleReminder({
                          id: rem.id,
                          media_type: rem.media_type,
                          title: rem.title,
                          poster_path: rem.poster_path,
                          backdrop_path: rem.backdrop_path,
                          genres: [],
                          vote_average: 0,
                          vote_count: 0,
                          overview: '',
                          tmdbId: rem.tmdbId,
                          imdbId: '',
                          age_rating: 'PG',
                          match_score: 90
                        })
                      }
                      className="rounded-full border border-white/15 bg-[#1a1a20] px-4 py-2 text-xs font-semibold text-white hover:bg-red-900/50 cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#121216] px-6 py-16 text-center max-w-xl mx-auto">
              <Bell className="mx-auto h-12 w-12 text-white/40 mb-3" />
              <h2 className="text-lg font-bold text-white">No active reminders</h2>
              <p className="mt-1 text-xs text-white/55">
                Set reminders on upcoming shows and movies to get notified.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default LibraryView;
