import React, { useEffect, useRef, useState } from 'react';
import { X, Users, Copy, Check, Send, Play, Link2 } from 'lucide-react';
import { MediaItem } from '../types/media';
import { API_PATHS, endpointRegistry } from '../ha/endpointRegistry';
import { haFetch } from '../ha/failoverNetwork';

export interface WatchPartyMember {
  clientId: string;
  name: string;
  isHost: boolean;
}

export interface WatchPartyChatMessage {
  sender: string;
  text: string;
  at: number;
}

interface WatchPartyModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeMedia?: MediaItem | null;
  profileName?: string;
  activeRoomId: string | null;
  onRoomJoined: (roomId: string, media?: Partial<MediaItem> | null) => void;
  onLeaveRoom: () => void;
  onPlayMedia?: (item: MediaItem) => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export const WatchPartyModal: React.FC<WatchPartyModalProps> = ({
  isOpen,
  onClose,
  activeMedia,
  profileName = 'Viewer',
  activeRoomId,
  onRoomJoined,
  onLeaveRoom,
  onNotify
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [roomInfo, setRoomInfo] = useState<{
    roomId: string;
    title: string;
    members: WatchPartyMember[];
    chat: WatchPartyChatMessage[];
  } | null>(null);
  const [chatText, setChatText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !activeRoomId) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/watch-party?roomId=${encodeURIComponent(activeRoomId)}&name=${encodeURIComponent(profileName)}`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'room-state' || msg.type === 'sync-state' || msg.type === 'members') {
            setRoomInfo((prev) => ({
              roomId: activeRoomId,
              title: msg.media?.title || prev?.title || activeMedia?.title || 'Watch Party',
              members: Array.isArray(msg.members) ? msg.members : prev?.members || [],
              chat: Array.isArray(msg.chat) ? msg.chat : prev?.chat || []
            }));
          } else if (msg.type === 'chat' && msg.message) {
            setRoomInfo((prev) =>
              prev
                ? { ...prev, chat: [...prev.chat.slice(-49), msg.message] }
                : prev
            );
          }
        } catch {
          // ignore malformed frames
        }
      };

      return () => {
        cancelled = true;
        ws.close();
        wsRef.current = null;
      };
    } catch {
      return undefined;
    }
  }, [isOpen, activeRoomId, profileName, activeMedia?.title]);

  if (!isOpen) return null;

  const handleCreateRoom = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await haFetch(endpointRegistry.resolveApiUrl(API_PATHS.watchParty), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName: profileName,
          media: activeMedia
            ? {
                id: activeMedia.id,
                tmdbId: activeMedia.tmdbId,
                media_type: activeMedia.media_type,
                title: activeMedia.title,
                poster_path: activeMedia.poster_path,
                backdrop_path: activeMedia.backdrop_path
              }
            : {
                id: 550,
                tmdbId: 550,
                media_type: 'movie',
                title: 'Stardusty Watch Party Room'
              }
        }),
        timeoutMs: 8000
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.roomId) {
        setErrorMsg(payload?.error || 'Could not create watch party room.');
        return;
      }
      setRoomInfo({
        roomId: payload.roomId,
        title: payload.media?.title || activeMedia?.title || 'Watch Party',
        members: payload.members || [],
        chat: payload.chat || []
      });
      onRoomJoined(payload.roomId, payload.media);
      onNotify?.({
        title: `Watch Party ${payload.roomId} Created`,
        description: 'Share the room code or link with friends.',
        type: 'success'
      });
    } catch {
      setErrorMsg('Failed to connect to Watch Party server.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4) {
      setErrorMsg('Enter a valid Watch Party room code.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await haFetch(
        endpointRegistry.resolveApiUrl(`${API_PATHS.watchParty}/${encodeURIComponent(cleaned)}`),
        { timeoutMs: 8000 }
      );
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.roomId) {
        setErrorMsg(payload?.error || 'Room not found or expired.');
        return;
      }
      setRoomInfo({
        roomId: payload.roomId,
        title: payload.media?.title || 'Watch Party',
        members: payload.members || [],
        chat: payload.chat || []
      });
      onRoomJoined(payload.roomId, payload.media);
      onNotify?.({
        title: `Joined Watch Party ${payload.roomId}`,
        description: 'Playback is synced with the room host.',
        type: 'success'
      });
    } catch {
      setErrorMsg('Could not join room right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatText.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'chat', text: clean }));
    setChatText('');
  };

  const copyPartyUrl = async (roomId: string) => {
    const shareUrl = `${window.location.origin}/?party=${encodeURIComponent(roomId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onNotify?.({
        title: 'Watch Party link copied',
        description: `Code ${roomId} ready to share.`,
        type: 'success'
      });
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="watch-party-heading"
      data-testid="watch-party-modal"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/82 backdrop-blur-md p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl border border-white/15 bg-[#111218] p-6 text-white shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close watch party dialog"
          className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 mb-5 pr-10">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-purple-400/30 bg-purple-500/15 text-purple-300">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <h2 id="watch-party-heading" className="text-lg font-extrabold text-white">
              Remote Watch Party
            </h2>
            <p className="text-xs text-white/55">
              Watch together in sync with friends anywhere via private room
            </p>
          </div>
        </div>

        {activeRoomId ? (
          <div className="space-y-4" data-testid="watch-party-active-room">
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">
                  Private Room Code
                </p>
                <p data-testid="watch-party-room-code" className="text-xl font-black tracking-widest text-white">
                  {activeRoomId}
                </p>
                <p className="text-xs text-white/65 truncate max-w-[240px]">
                  {roomInfo?.title || activeMedia?.title || 'Synced Playback'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyPartyUrl(activeRoomId)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Invite'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLeaveRoom();
                    setRoomInfo(null);
                  }}
                  className="rounded-full border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-200 hover:bg-red-500/25 cursor-pointer"
                >
                  Leave
                </button>
              </div>
            </div>

            {roomInfo?.members && roomInfo.members.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {roomInfo.members.map((m) => (
                  <span
                    key={m.clientId}
                    className="rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-white/85"
                  >
                    {m.name}
                    {m.isHost ? ' · Host' : ''}
                  </span>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-3 space-y-2.5">
              <div className="h-36 overflow-y-auto space-y-1.5 text-xs pr-1">
                {!roomInfo?.chat?.length ? (
                  <p className="text-white/45 text-center pt-10">
                    Room chat ready — say hi to your watch party!
                  </p>
                ) : (
                  roomInfo.chat.map((msg, i) => (
                    <div key={`${msg.at}-${i}`} className="text-white/85">
                      <strong className="text-white mr-1.5">{msg.sender}:</strong>
                      <span className="text-white/75">{msg.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendChat} className="flex items-center gap-2 pt-1 border-t border-white/10">
                <input
                  type="text"
                  value={chatText}
                  maxLength={240}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Send message to room..."
                  className="min-w-0 flex-1 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="grid h-8 w-8 place-items-center rounded-full bg-white text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-white">Start a Private Watch Party</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  {activeMedia
                    ? `Create a synced room for ${activeMedia.title}`
                    : 'Create a private room and invite friends with one link'}
                </p>
              </div>
              <button
                type="button"
                data-testid="create-watch-party-button"
                disabled={loading}
                onClick={() => void handleCreateRoom()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs sm:text-sm font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] disabled:opacity-60 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{loading ? 'Creating Room…' : 'Create Watch Party Room'}</span>
              </button>
            </div>

            <form onSubmit={handleJoinRoom} className="space-y-2.5">
              <label htmlFor="join-party-code" className="block text-xs font-semibold text-white/80">
                Or join with a friend&apos;s room code
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="join-party-code"
                  data-testid="join-watch-party-input"
                  type="text"
                  maxLength={12}
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase());
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Enter 6-char code (e.g. A7K9P2)"
                  className="min-w-0 flex-1 rounded-full border border-white/15 bg-[#181a22] px-4 py-2.5 text-xs sm:text-sm text-white placeholder-white/35 focus:outline-none focus:border-white/45"
                />
                <button
                  type="submit"
                  data-testid="join-watch-party-submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/10 hover:bg-white/20 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Join</span>
                </button>
              </div>
            </form>

            {errorMsg && (
              <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {errorMsg}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default WatchPartyModal;
