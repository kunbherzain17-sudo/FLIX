import React, { useState, useEffect } from 'react';
import { X, Flag, CheckCircle2, Send } from 'lucide-react';
import { TELEGRAM_CHANNEL_URL } from '../config/community';
import { endpointRegistry } from '../ha/endpointRegistry';

interface ReportProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  contextTitle?: string;
  contextMediaType?: 'movie' | 'tv';
  contextSeason?: number;
  contextEpisode?: number;
}

const ISSUE_CATEGORIES = [
  'Video not playing / broken source',
  'Wrong movie or episode',
  'Audio / dub language issue',
  'Missing or out-of-sync subtitles',
  'Download issue',
  'App bug or other'
] as const;

export const ReportProblemModal: React.FC<ReportProblemModalProps> = ({
  isOpen,
  onClose,
  contextTitle,
  contextMediaType,
  contextSeason,
  contextEpisode
}) => {
  const [category, setCategory] = useState<string>(ISSUE_CATEGORIES[0]);
  const [details, setDetails] = useState('');
  const [contact, setContact] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [telegramDelivered, setTelegramDelivered] = useState(false);
  const [telegramDirectUrl, setTelegramDirectUrl] = useState<string>(TELEGRAM_CHANNEL_URL);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCategory(ISSUE_CATEGORIES[0]);
    setDetails('');
    setTicketId(null);
    setTelegramDelivered(false);
    setTelegramDirectUrl(TELEGRAM_CHANNEL_URL);
    setErrorText(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    if (!details.trim()) {
      setErrorText('Please briefly describe what went wrong.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch(endpointRegistry.resolveApiUrl('/api/reports'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          details: details.trim(),
          contact: contact.trim(),
          title: contextTitle || '',
          mediaType: contextMediaType || '',
          season: contextSeason || undefined,
          episode: contextEpisode || undefined,
          pageUrl: typeof window !== 'undefined' ? window.location.href : '',
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorText(typeof data?.error === 'string' ? data.error : 'Could not submit report.');
        return;
      }
      setTelegramDelivered(Boolean(data.telegramDelivered));
      if (typeof data.telegramDirectUrl === 'string' && data.telegramDirectUrl) {
        setTelegramDirectUrl(data.telegramDirectUrl);
      }
      setTicketId(String(data.ticketId || 'RECEIVED'));
    } catch {
      setErrorText('Network error. Please try again in a moment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Report a problem"
      data-testid="report-problem-modal"
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/82 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111218] p-5 sm:p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/10">
              <Flag className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">Report a Problem</h2>
              {contextTitle && (
                <p className="text-[11px] text-white/55 truncate max-w-[260px]">
                  {contextTitle}
                  {contextMediaType === 'tv' && contextSeason && contextEpisode
                    ? ` · S${contextSeason} E${contextEpisode}`
                    : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="grid h-8 w-8 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {ticketId ? (
          <div className="py-7 text-center space-y-3" data-testid="report-success-state">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <h3 className="text-base font-bold">
              {telegramDelivered ? 'Sent to Telegram' : 'Report Saved'}
            </h3>
            <p className="text-xs text-white/60 leading-relaxed">
              Ticket <span className="font-mono text-white font-semibold">{ticketId}</span>
              {telegramDelivered
                ? ' was forwarded straight to Telegram.'
                : ' is saved. Send it directly to Telegram below for instant support.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <a
                href={telegramDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="report-telegram-direct-link"
                className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2 text-xs font-bold text-[#0b0b0d]"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send on Telegram</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/12 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {errorText && (
              <p className="rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {errorText}
              </p>
            )}
            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">
                What happened?
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#0c0d13] px-3 py-2.5 text-xs text-white focus:border-white/40 focus:outline-none"
              >
                {ISSUE_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">
                Details
              </label>
              <textarea
                data-testid="report-details-input"
                rows={4}
                maxLength={800}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Tell us the server, error message, or minute mark..."
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">
                Telegram or Email (optional)
              </label>
              <input
                type="text"
                maxLength={120}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="@username or email if you want a reply"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/80 hover:bg-white/12 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="report-submit-button"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {isSubmitting ? 'Sending...' : 'Send Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
