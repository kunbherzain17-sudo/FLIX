import React, { useEffect, useState } from 'react';
import { X, Copy, Check, Gift, Sparkles } from 'lucide-react';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { haFetch } from '../ha/failoverNetwork';
import {
  applyServerReferralStats,
  buildReferralInviteUrl,
  loadReferralState,
  MAX_REFERRAL_REWARD_DAYS,
  normalizeReferralCode,
  REFERRAL_EVENT,
  saveReferralState
} from '../utils/referralRewards';
import { grantPriorityPass, PRIORITY_PASS_DURATION_MS } from '../utils/monetizationEngine';

interface ReferralRewardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export const ReferralRewardsModal: React.FC<ReferralRewardsModalProps> = ({
  isOpen,
  onClose,
  onNotify
}) => {
  const [account, setAccount] = useState(() => loadReferralState());
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [redeemInput, setRedeemInput] = useState(() => loadReferralState().pendingRefCode || '');
  const [redeeming, setRedeeming] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const current = loadReferralState();
    setAccount(current);
    if (current.pendingRefCode && !current.redeemedCode) {
      setRedeemInput(current.pendingRefCode);
    }
    setFeedback(null);

    haFetch(endpointRegistry.resolveApiUrl(`${API_PATHS.referral}/${encodeURIComponent(current.myCode)}`), {
      timeoutMs: 6000
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          const updated = applyServerReferralStats({
            invitesCount: Number(data.invitesCount) || 0,
            daysEarned: Number(data.daysEarned) || 0,
            points: Number(data.points) || 0
          });
          setAccount(updated);
        }
      })
      .catch(() => {});

    const syncRef = () => setAccount(loadReferralState());
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener(REFERRAL_EVENT, syncRef);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener(REFERRAL_EVENT, syncRef);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const inviteUrl = buildReferralInviteUrl(account.myCode);

  const copyText = async (text: string, which: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'link') {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      }
      onNotify?.({
        title: which === 'link' ? 'Invite link copied' : 'Invite code copied',
        description: 'Share with a friend — both of you earn 1 Day Free Premium.',
        type: 'success'
      });
    } catch {
      setFeedback({ type: 'err', text: 'Copy failed — copy the link manually below.' });
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeReferralCode(redeemInput);
    if (!cleaned || cleaned.length < 4) {
      setFeedback({ type: 'err', text: 'Enter a valid friend invite code.' });
      return;
    }
    if (cleaned === account.myCode) {
      setFeedback({ type: 'err', text: 'You cannot redeem your own invite code.' });
      return;
    }

    setRedeeming(true);
    setFeedback(null);
    try {
      const response = await haFetch(endpointRegistry.resolveApiUrl(API_PATHS.referralRedeem), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviterCode: cleaned,
          redeemerId: account.myDeviceId
        }),
        timeoutMs: 8000
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setFeedback({
          type: 'err',
          text: payload?.error || 'Could not redeem invite code.'
        });
        return;
      }

      grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'share');
      const nextAccount = saveReferralState({
        ...account,
        points: account.points + 100,
        daysEarned: Math.min(MAX_REFERRAL_REWARD_DAYS, account.daysEarned + 1),
        redeemedCode: cleaned,
        pendingRefCode: null
      });
      setAccount(nextAccount);
      setFeedback({
        type: 'ok',
        text: 'Code redeemed! 1 Day Free Premium & 100 points activated.'
      });
      onNotify?.({
        title: '1 Day Free Premium Unlocked',
        description: 'Ad-free 4K streaming active for 24 hours.',
        type: 'success'
      });
    } catch {
      setFeedback({ type: 'err', text: 'Network error while redeeming code.' });
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="referral-modal-title"
      data-testid="referral-rewards-modal"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/82 backdrop-blur-md p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-3xl border border-white/15 bg-[#0e1318] p-5 sm:p-6 text-white shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close invite and earn dialog"
          className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2.5 mb-4 pr-10">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-400">
            <Gift className="h-4 w-4" />
          </span>
          <div>
            <h2 id="referral-modal-title" className="text-base sm:text-lg font-extrabold tracking-tight text-white">
              Invite &amp; Earn Free Premium
            </h2>
            <p className="text-[11px] text-white/60 tabular-nums">
              {account.points} pts · {account.invitesCount} invite{account.invitesCount === 1 ? '' : 's'} earned
            </p>
          </div>
        </div>

        {/* HOW TO EARN card matching MovieBox layout */}
        <div className="rounded-2xl border border-white/12 bg-[#0b1015] p-4 sm:p-5 space-y-4">
          <p className="text-xs font-extrabold uppercase tracking-wider text-white">
            HOW TO EARN
          </p>

          <div className="relative space-y-4">
            <div className="flex items-start gap-3">
              <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-dashed border-[#4ade80] bg-[#0b1015] text-xs font-extrabold text-[#4ade80]">
                1
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white">
                  Invite a <span className="text-[#4ade80]">NEW USER</span>
                </p>
                <p className="text-[11px] text-white/60 mt-0.5 leading-relaxed">
                  Share your invite link with a friend who is <span className="text-[#4ade80] font-semibold">NEW</span> to Stardusty.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-dashed border-[#4ade80] bg-[#0b1015] text-xs font-extrabold text-[#4ade80]">
                2
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white">
                  <span className="text-[#4ade80]">NEW USER</span> Gets 1 Day Free Premium
                </p>
                <p className="text-[11px] text-white/60 mt-0.5 leading-relaxed">
                  Your friend opens Stardusty and redeems your invite code.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-dashed border-[#4ade80] bg-[#0b1015] text-xs font-extrabold text-[#4ade80]">
                3
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white">
                  You Get 1 Day Free Premium
                </p>
                <p className="text-[11px] text-white/60 mt-0.5 leading-relaxed">
                  Your friend gets Premium —{' '}
                  <span className="text-[#4ade80] font-semibold">You get 1 Day Premium + 100 pts!</span>
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-xl border border-amber-400/20 bg-gradient-to-br from-amber-500/15 to-transparent px-3.5 py-2.5 flex items-center gap-2.5">
              <span className="text-2xl font-black text-[#facc15] tabular-nums leading-none">
                {MAX_REFERRAL_REWARD_DAYS}
              </span>
              <span className="text-[11px] font-semibold text-white/80 leading-tight">
                Days max<br />reward
              </span>
            </div>
            <div className="rounded-xl border border-emerald-400/20 bg-gradient-to-br from-emerald-500/15 to-transparent px-3.5 py-2.5 flex items-center gap-2.5">
              <span className="text-2xl font-black text-[#4ade80] tabular-nums leading-none">
                1
              </span>
              <span className="text-[11px] font-semibold text-white/80 leading-tight">
                Day per<br />invite
              </span>
            </div>
          </div>
        </div>

        {/* Shareable Invite Code & Link */}
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">
                Your Invite Code
              </p>
              <p data-testid="my-referral-code" className="text-sm font-black tracking-wider text-white">
                {account.myCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyText(account.myCode, 'code')}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 cursor-pointer shrink-0"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="copy-invite-link-button"
            onClick={() => void copyText(inviteUrl, 'link')}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#4ade80] hover:bg-[#5ce88e] py-2.5 text-xs sm:text-sm font-extrabold text-[#07140d] transition-colors cursor-pointer"
          >
            {copiedLink ? <Check className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            <span>{copiedLink ? 'Invite Link Copied!' : 'Copy Invite Link & Earn Free Premium'}</span>
          </button>
        </div>

        {/* Redeem a friend's code */}
        <form onSubmit={handleRedeem} className="mt-4 pt-4 border-t border-white/10 space-y-2">
          <label htmlFor="redeem-referral-input" className="block text-[11px] font-semibold text-white/75">
            {account.redeemedCode
              ? `Redeemed friend code: ${account.redeemedCode}`
              : 'Have a friend’s invite code? Redeem for 1 Day Free Premium:'}
          </label>
          {!account.redeemedCode && (
            <div className="flex items-center gap-2">
              <input
                id="redeem-referral-input"
                data-testid="redeem-referral-input"
                type="text"
                value={redeemInput}
                maxLength={24}
                onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                placeholder="Enter invite code (e.g. SD8X2K9M)"
                className="min-w-0 flex-1 rounded-full border border-white/15 bg-[#151820] px-3.5 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-white/45"
              />
              <button
                type="submit"
                data-testid="redeem-referral-submit"
                disabled={redeeming}
                className="rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] disabled:opacity-60 cursor-pointer shrink-0"
              >
                {redeeming ? 'Applying…' : 'Redeem'}
              </button>
            </div>
          )}
          {feedback && (
            <p
              role="status"
              className={`text-xs font-semibold ${
                feedback.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>
      </div>
    </div>
  );
};

export default ReferralRewardsModal;
