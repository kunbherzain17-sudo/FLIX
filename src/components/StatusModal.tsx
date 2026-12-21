import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, RefreshCw, Send, ShieldCheck, X } from 'lucide-react';
import {
  DISCORD_INVITE_URL,
  GITHUB_REPO_URL,
  TELEGRAM_CHANNEL_URL,
  TELEGRAM_HANDLE
} from '../config/community';
import { getServerHealth, getServerHealthStatus, ServerHealthStatus } from '../utils/streamHealth';

interface StatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface HealthCheckState {
  loading: boolean;
  ok: boolean;
  latencyMs: number | null;
  uptimeSec: number | null;
  checkedAt: number | null;
  error: string | null;
}

const MONITORED_SERVERS: ReadonlyArray<{ id: string; name: string; role: string }> = [
  { id: 'vidqueen_auto', name: 'VidQueen Auto', role: 'Smart auto-failover router' },
  { id: 'vidqueen_bloodstone', name: 'Bloodstone', role: 'Direct HLS primary' },
  { id: 'vidqueen_blackhole', name: 'Blackhole', role: 'Direct HLS primary' },
  { id: 'vidqueen_obsidian', name: 'Obsidian', role: 'Multi-audio HLS' },
  { id: 'vidgold', name: 'VidGold 4K', role: '4K & HDR streams' },
  { id: 'vidrift', name: 'VidRift', role: 'Subtitles & dual audio' },
  { id: 'vidmario', name: 'VidMario 4K', role: '4K & skip intro' },
  { id: 'vidbolt', name: 'VidBolt', role: 'Multi-audio mirror' },
  { id: 'nitro', name: 'Nitro', role: 'Direct HLS mirror' }
];

function formatUptime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return '—';
  const totalMin = Math.floor(sec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${Math.floor(sec % 60)}s`;
  return `${Math.floor(sec)}s`;
}

function getStatusPill(status: ServerHealthStatus): { label: string; cls: string } {
  if (status === 'fast') {
    return {
      label: 'Fast',
      cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
    };
  }
  if (status === 'verified') {
    return {
      label: 'Verified',
      cls: 'border-sky-400/35 bg-sky-500/15 text-sky-300'
    };
  }
  if (status === 'degraded') {
    return {
      label: 'Slow',
      cls: 'border-amber-400/35 bg-amber-500/15 text-amber-300'
    };
  }
  if (status === 'offline') {
    return {
      label: 'Cooldown',
      cls: 'border-rose-400/35 bg-rose-500/15 text-rose-300'
    };
  }
  return {
    label: 'Standby',
    cls: 'border-white/15 bg-white/[0.06] text-white/70'
  };
}

export const StatusModal: React.FC<StatusModalProps> = ({ isOpen, onClose }) => {
  const [health, setHealth] = useState<HealthCheckState>({
    loading: true,
    ok: false,
    latencyMs: null,
    uptimeSec: null,
    checkedAt: null,
    error: null
  });

  const runHealthCheck = useCallback(async () => {
    setHealth((prev) => ({ ...prev, loading: true, error: null }));
    const started = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { status?: string; uptime?: number };
      setHealth({
        loading: false,
        ok: data?.status === 'ok',
        latencyMs,
        uptimeSec: typeof data?.uptime === 'number' ? data.uptime : null,
        checkedAt: Date.now(),
        error: null
      });
    } catch (err) {
      setHealth({
        loading: false,
        ok: false,
        latencyMs: null,
        uptimeSec: null,
        checkedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Unable to reach /api/health'
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void runHealthCheck();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, runHealthCheck]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-status-modal-title"
      data-testid="system-status-modal"
      className="fixed inset-0 z-[155] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#101116] text-white shadow-[0_24px_70px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 id="system-status-modal-title" className="text-base font-extrabold tracking-tight">
                System Status
              </h2>
              <p className="text-[11px] text-white/55">
                Live servers &amp; mirrors
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void runHealthCheck()}
              aria-label="Refresh status"
              className="grid h-8 w-8 place-items-center rounded-full border border-white/12 bg-white/[0.05] text-white/75 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${health.loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close system status"
              className="grid h-8 w-8 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Live API Health */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  health.loading
                    ? 'bg-amber-400 animate-pulse'
                    : health.ok
                      ? 'bg-emerald-400'
                      : 'bg-rose-400'
                }`}
              />
              <div>
                <p className="text-sm font-bold text-white" data-testid="status-api-state">
                  {health.loading
                    ? 'Checking…'
                    : health.ok
                      ? 'All Systems Operational'
                      : 'Degraded'}
                </p>
                <p className="text-[11px] text-white/55">
                  {health.error
                    ? health.error
                    : `${health.latencyMs ?? '—'} ms · Uptime ${formatUptime(health.uptimeSec)}`}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Guest Mode</span>
            </span>
          </div>

          {/* Core Stream Mirrors Matrix */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white/60">
              Stream Mirrors
            </h3>
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-white/[0.02]">
              {MONITORED_SERVERS.map((srv) => {
                const status = getServerHealthStatus(srv.id);
                const stats = getServerHealth(srv.id);
                const pill = getStatusPill(status);
                return (
                  <div
                    key={srv.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{srv.name}</p>
                      <p className="text-[11px] text-white/50 truncate">
                        {srv.role}
                        {stats?.avgLatencyMs ? ` · ${stats.avgLatencyMs}ms avg` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${pill.cls}`}
                    >
                      {pill.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Player & Safety Guarantees */}
          <div className="grid grid-cols-2 gap-2 text-[11px] text-white/75">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Custom HLS &amp; Failover</span>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>.SRT &amp; .VTT Subtitles</span>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Ad-Free Mode</span>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Movies, Series &amp; Anime</span>
            </div>
          </div>

          {/* Community & Verification Links */}
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-white/55">Community</span>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={TELEGRAM_CHANNEL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
              >
                <Send className="h-3 w-3 text-[#38bdf8]" />
                <span>{TELEGRAM_HANDLE}</span>
              </a>
              {DISCORD_INVITE_URL && (
                <a
                  href={DISCORD_INVITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
                >
                  <span>Discord</span>
                </a>
              )}
              {GITHUB_REPO_URL && (
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
                >
                  <span>GitHub</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
