import React, { useState, useEffect } from 'react';
import { X, Gift, Copy, Check, Share2, Sparkles, Crown } from 'lucide-react';
import {
  buildReferralInviteUrl,
  loadReferralState,
  redeemFriendReferralCode,
  REFERRAL_MAX_REWARD_DAYS,
  ReferralState,
  syncReferralWithServer
} from '../utils/referrals';
import {
  formatPriorityPassRemaining,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  grantPriorityPass,
  isPriorityPassActive,
  PRIORITY_PASS_DURATION_MS
} from '../utils/monetizationEngine';

interface EarnPremiumModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export const EarnPremiumModal: React.FC<EarnPremiumModalProps> = ({
  isOpen,
  onClose,
  onNotify
}) => {
  const [state, setState] = useState<ReferralState>(() => loadReferralState());
  const [friendCode, setFriendCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const local = loadReferralState();
    setState(local);
    setStatusMessage(null);
    void syncReferralWithServer(local.code).then((synced) => {
      if (synced) setState(synced);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const inviteUrl =
    typeof window !== 'undefined'
      ? buildReferralInviteUrl(window.location.origin, state.code)
      : `https://stardusty.net/?ref=${state.code}`;
  const passState = getPriorityPassState();
  const passActive = isPriorityPassActive(passState);
  const remainingLabel = formatPriorityPassRemaining(getPriorityPassRemainingMs(passState));
  const progressPct = Math.min(100, Math.round((state.rewardDaysEarned / REFERRAL_MAX_REWARD_DAYS) * 100));

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      onNotify?.({
        title: 'Invite link copied!',
        description: 'Share with a friend — both get 1 Day Free Ad-Free Premium.',
        type: 'success'
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusMessage({ ok: true, text: `Share this link: ${inviteUrl}` });
    }
  };

  const handleShareNative = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Stardusty — Free 4K Movies & Shows',
          text: `Use my invite code ${state.code} on Stardusty and we both unlock 1 Day Free Ad-Free 4K Premium!`,
          url: inviteUrl
        });
        return;
      } catch {
        // user cancelled or unavailable, fall through to copy
      }
    }
    await handleCopyInvite();
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMessage(null);
    const result = await redeemFriendReferralCode(friendCode);
    setState(result.state);
    setStatusMessage({ ok: result.ok, text: result.message });
    if (result.grantedDay) {
      grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'share');
      setFriendCode('');
      onNotify?.({
        title: '1 Day Free Premium Unlocked!',
        description: 'All ads skipped for 24 hours · +100 points earned.',
        type: 'success'
      });
    }
    setSubmitting(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Invite Friends & Earn Free Premium"
      data-testid="earn-premium-modal"
      className="fixed inset-0 z-[165] flex items-center justify-center bg-black/84 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0e1016] text-white shadow-[0_28px_72px_rgba(0,0,0,0.94)] max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Banner */}
        <div className="relative px-5 pt-5 pb-4 bg-[radial-gradient(ellipse_at_top,rgba(255,215,120,0.16),rgba(14,16,22,0)_72%)] border-b border-white/10">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Earn Premium"
            className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/12 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-amber-200">
            <Crown className="h-3 w-3" />
            <span>Free Premium Rewards</span>
          </div>
          <h2 className="mt-2.5 text-xl sm:text-2xl font-extrabold tracking-tight leading-tight">
            Invite 1 New User,
            <br />
            Get 1 Day Free Premium
          </h2>
          <p className="mt-1.5 text-xs text-white/60">
            {passActive
              ? `Active now · Ads skipped for ${remainingLabel} · ${state.points} pts`
              : `${state.points} pts earned · 100 pts = 1 Day Ad-Free 4K`}
          </p>

          <button
            type="button"
            data-testid="invite-and-get-premium-cta"
            onClick={handleShareNative}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#f5df9c] hover:bg-[#fae8b0] px-5 py-3 text-sm font-black tracking-wide text-[#11100a] shadow-[0_12px_30px_rgba(245,223,156,0.22)] cursor-pointer transition-colors"
          >
            <Share2 className="h-4 w-4" />
            <span>INVITE &amp; GET PREMIUM</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* How To Earn 3-Step Card */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-3">
            <p className="text-xs font-extrabold uppercase tracking-wider text-white/85">
              How to earn
            </p>
            {[
              {
                step: '1',
                title: 'Invite a NEW FRIEND',
                desc: 'Share your personal invite link or code.'
              },
              {
                step: '2',
                title: 'Friend Gets 1 Day Free Premium',
                desc: 'They open your link or enter your code.'
              },
              {
                step: '3',
                title: 'You Get 1 Day Free Premium',
                desc: 'Both unlock ad-free 4K streaming & +100 pts automatically.'
              }
            ].map((row) => (
              <div key={row.step} className="flex items-start gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-emerald-400/45 bg-emerald-500/12 text-[11px] font-bold text-emerald-300">
                  {row.step}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white leading-snug">{row.title}</p>
                  <p className="text-[11px] text-white/55">{row.desc}</p>
                </div>
              </div>
            ))}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="rounded-xl border border-amber-300/20 bg-amber-300/[0.06] px-3 py-2.5 flex items-center gap-2">
                <span className="text-2xl font-black text-amber-200 leading-none">
                  {REFERRAL_MAX_REWARD_DAYS}
                </span>
                <span className="text-[11px] leading-tight text-white/75 font-medium">
                  Days max
                  <br />
                  reward
                </span>
              </div>
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2.5 flex items-center gap-2">
                <span className="text-2xl font-black text-emerald-300 leading-none">1</span>
                <span className="text-[11px] leading-tight text-white/75 font-medium">
                  Day per
                  <br />
                  invite
                </span>
              </div>
            </div>

            {/* Tiered Loyalty Milestones */}
            <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Tiered Loyalty Milestones
              </p>
              <div className="space-y-1.5">
                {[
                  { count: 1, reward: '+1 Day Ad-Free Pass', unlocked: state.rewardDaysEarned >= 1 },
                  { count: 3, reward: '+7 Days VIP Pass &amp; 4K Badge', unlocked: state.rewardDaysEarned >= 3 },
                  { count: 5, reward: '30-Day Stardusty Plus Pass', unlocked: state.rewardDaysEarned >= 5 }
                ].map((tier) => (
                  <div key={tier.count} className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs border ${tier.unlocked ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 font-semibold' : 'border-white/10 bg-white/[0.03] text-white/60'}`}>
                    <span>{tier.count} Invite{tier.count > 1 ? 's' : ''}: {tier.reward}</span>
                    <span className="text-[10px]">{tier.unlocked ? 'Unlocked' : 'Locked'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Your Personal Code + Progress */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white/80">Your Invite Code</span>
              <span className="text-[11px] font-semibold text-white/55 tabular-nums">
                {state.rewardDaysEarned}/{REFERRAL_MAX_REWARD_DAYS} days earned
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-2 font-mono text-sm font-bold tracking-widest text-white">
                {state.code}
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-[#eaeaea] px-3.5 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Redeem Friend Code */}
          {!state.redeemedFriendCode ? (
            <form onSubmit={handleRedeem} className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-white/75">
                <Gift className="h-3.5 w-3.5 text-amber-200" />
                Have a friend&apos;s invite code?
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  data-testid="redeem-referral-input"
                  value={friendCode}
                  onChange={(e) => setFriendCode(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. SD8K4M9Q)"
                  maxLength={10}
                  className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-xs font-mono uppercase text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="redeem-referral-submit"
                  disabled={submitting || friendCode.trim().length < 5}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 hover:bg-white hover:text-[#0b0b0d] px-3.5 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-45 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Redeem</span>
                </button>
              </div>
            </form>
          ) : (
            <p className="text-[11px] text-emerald-300/90 text-center">
              Invited with code <span className="font-mono font-bold">{state.redeemedFriendCode}</span>
            </p>
          )}

          {statusMessage && (
            <p
              className={`rounded-xl px-3 py-2 text-xs border ${
                statusMessage.ok
                  ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                  : 'border-red-400/25 bg-red-500/10 text-red-200'
              }`}
            >
              {statusMessage.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
