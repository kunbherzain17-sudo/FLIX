import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Users,
  X,
  Copy,
  Check,
  CheckCheck,
  SendHorizonal,
  RefreshCw,
  LogOut,
  Link2,
  Mic,
  Square,
  Play,
  Pause,
  Trash2,
  Smile,
  Lock,
  Unlock,
  ChevronLeft,
  ChevronRight,
  UserCheck
} from 'lucide-react';
import {
  buildPartyInviteUrl,
  dataUrlToAudioBlobUrl,
  formatTypingIndicatorText,
  formatVoiceDuration,
  formatWhatsAppTime,
  getMemberInitials,
  getMemberWhatsAppColor,
  getWatchPartyUserName,
  MAX_WATCH_PARTY_AUDIO_DATA_LENGTH,
  normalizePartyRoomCode,
  pickSupportedAudioRecorderMimeType,
  setWatchPartyUserName,
  WatchPartyChatMessage,
  WatchPartyMember,
  WatchPartyRoomSnapshot,
  WatchPartyTyper
} from '../utils/watchParty';

interface WatchPartyPanelProps {
  isOpen: boolean;
  onClose: () => void;
  room: WatchPartyRoomSnapshot | null;
  members: WatchPartyMember[];
  messages: WatchPartyChatMessage[];
  typers?: WatchPartyTyper[];
  userId: string;
  isConnecting: boolean;
  errorText: string | null;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => Promise<void>;
  onSendVoice: (audioDataUrl: string, durationSec: number) => Promise<void>;
  onManualSync: () => Promise<void>;
  onTypingChange?: (isTyping: boolean) => void;
  onToggleHostControl?: () => Promise<void>;
  onUpdateDisplayName?: (name: string) => Promise<void>;
}

const QUICK_REACTIONS = ['🔥', '❤️', '😂', '😱', '🍿', '👏'] as const;
const EXTRA_EMOJIS = ['😭', '🤯', '🙌', '🎉', '💯', '👀', '😍', '💀'] as const;
const VOICE_SPEEDS = [1, 1.5, 2] as const;
const MAX_VOICE_RECORD_SEC = 30;
const VOICE_WAVEFORM_HEIGHTS = [32, 62, 88, 48, 78, 42, 94, 58, 74, 38, 84, 54, 70, 44, 66, 40];

// Subtle dark-mode WhatsApp doodle wallpaper encoded inline so zero external image requests fail
const WHATSAPP_DARK_WALLPAPER_URL = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="rgba(255,255,255,0.032)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="7"/><path d="M72 18l8 12H64z"/><rect x="116" y="16" width="14" height="10" rx="2"/><path d="M18 76c4-6 12-6 16 0"/><circle cx="80" cy="78" r="9"/><path d="M124 70l10 10m0-10l-10 10"/><rect x="20" y="122" width="12" height="12" rx="3"/><path d="M74 128c4-5 10 5 14 0"/><circle cx="130" cy="128" r="6"/></svg>`
)}")`;

export const WatchPartyPanel: React.FC<WatchPartyPanelProps> = ({
  isOpen,
  onClose,
  room,
  members,
  messages,
  typers = [],
  userId,
  isConnecting,
  errorText,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSendChat,
  onSendVoice,
  onManualSync,
  onTypingChange,
  onToggleHostControl,
  onUpdateDisplayName
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [displayName, setDisplayName] = useState(() => getWatchPartyUserName());
  const [nameSavedFlash, setNameSavedFlash] = useState(false);
  const [chatText, setChatText] = useState('');
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSendingVoice, setIsSendingVoice] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTogglingLock, setIsTogglingLock] = useState(false);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceProgressPct, setVoiceProgressPct] = useState<number>(0);
  const [voiceSpeed, setVoiceSpeed] = useState<(typeof VOICE_SPEEDS)[number]>(1);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartMsRef = useRef<number>(0);
  const recordCancelledRef = useRef<boolean>(false);
  const recordTimerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioCleanupRef = useRef<(() => void) | null>(null);

  const typingActiveRef = useRef<boolean>(false);
  const typingHeartbeatAtRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<number | null>(null);

  const clearTypingState = useCallback(() => {
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      typingHeartbeatAtRef.current = 0;
      onTypingChange?.(false);
    }
  }, [onTypingChange]);

  const stopActiveVoicePlayback = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (activeAudioCleanupRef.current) {
      activeAudioCleanupRef.current();
      activeAudioCleanupRef.current = null;
    }
    setPlayingVoiceId(null);
    setVoiceProgressPct(0);
  }, []);

  const cleanupRecordingTracks = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const typingBannerText = useMemo(
    () => formatTypingIndicatorText(typers, userId),
    [typers, userId]
  );

  const activeOtherTypers = useMemo(() => {
    const seen = new Set<string>();
    return typers.filter((t) => {
      if (!t?.id || t.id === userId || seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [typers, userId]);

  useEffect(() => {
    if (!showGroupInfo && isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, typingBannerText, isOpen, showGroupInfo]);

  useEffect(() => {
    if (!isOpen || !room) {
      clearTypingState();
      setShowGroupInfo(false);
    }
  }, [isOpen, room, clearTypingState]);

  useEffect(() => {
    return () => {
      clearTypingState();
      recordCancelledRef.current = true;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      cleanupRecordingTracks();
      stopActiveVoicePlayback();
    };
  }, [clearTypingState, cleanupRecordingTracks, stopActiveVoicePlayback]);

  const stopRecordingAndSend = useCallback(
    (cancel = false) => {
      recordCancelledRef.current = cancel;
      setIsRecording(false);
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          cleanupRecordingTracks();
        }
      } else {
        cleanupRecordingTracks();
      }
    },
    [cleanupRecordingTracks]
  );

  const handleStartVoiceRecord = async () => {
    setVoiceError(null);
    clearTypingState();
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      recordCancelledRef.current = false;

      const mimeType = pickSupportedAudioRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream);
      } catch {
        try {
          recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
      }

      mediaRecorderRef.current = recorder;
      recordStartMsRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = recordCancelledRef.current;
        const durationSec = Math.max(1, (Date.now() - recordStartMsRef.current) / 1000);
        const chunks = audioChunksRef.current;
        const outType = recorder.mimeType || mimeType || 'audio/webm';
        cleanupRecordingTracks();
        if (wasCancelled || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: outType });
        if (blob.size < 120) {
          setVoiceError('Recording was too short. Tap mic and speak briefly.');
          return;
        }
        const reader = new FileReader();
        setIsSendingVoice(true);
        reader.onerror = () => {
          setIsSendingVoice(false);
          setVoiceError('Could not read recorded audio.');
        };
        reader.onloadend = async () => {
          try {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUrl || dataUrl.length > MAX_WATCH_PARTY_AUDIO_DATA_LENGTH) {
              setVoiceError('Voice clip too long. Keep under 25 seconds.');
              return;
            }
            await onSendVoice(dataUrl, Number(durationSec.toFixed(1)));
          } catch (err) {
            setVoiceError(err instanceof Error ? err.message : 'Could not send voice note.');
          } finally {
            setIsSendingVoice(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordingSec(elapsed);
        if (elapsed >= MAX_VOICE_RECORD_SEC) {
          stopRecordingAndSend(false);
        }
      }, 250);
    } catch {
      cleanupRecordingTracks();
      setIsRecording(false);
      setVoiceError('Allow microphone permission to record voice notes.');
    }
  };

  const handleTogglePlayVoice = (msg: WatchPartyChatMessage) => {
    if (!msg.audioDataUrl) return;
    if (playingVoiceId === msg.id && activeAudioRef.current) {
      stopActiveVoicePlayback();
      return;
    }

    stopActiveVoicePlayback();
    setVoiceError(null);

    const { url: playableUrl, revoke } = dataUrlToAudioBlobUrl(msg.audioDataUrl);
    const audio = new Audio(playableUrl);
    audio.playbackRate = voiceSpeed;
    activeAudioRef.current = audio;
    activeAudioCleanupRef.current = revoke;
    setPlayingVoiceId(msg.id);
    setVoiceProgressPct(0);

    audio.ontimeupdate = () => {
      if (activeAudioRef.current !== audio) return;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : msg.audioDurationSec || 1;
      setVoiceProgressPct(Math.min(100, Math.round((audio.currentTime / dur) * 100)));
    };
    audio.onended = () => {
      if (activeAudioRef.current !== audio) return;
      stopActiveVoicePlayback();
    };
    audio.onerror = () => {
      if (activeAudioRef.current !== audio) return;
      stopActiveVoicePlayback();
      setVoiceError('Audio format unavailable in this browser.');
    };
    audio.play().catch(() => {
      if (activeAudioRef.current !== audio) return;
      stopActiveVoicePlayback();
      setVoiceError('Tap play again to listen to this voice note.');
    });
  };

  const handleCycleVoiceSpeed = () => {
    const idx = VOICE_SPEEDS.indexOf(voiceSpeed);
    const nextSpeed = VOICE_SPEEDS[(idx + 1) % VOICE_SPEEDS.length];
    setVoiceSpeed(nextSpeed);
    if (activeAudioRef.current) {
      activeAudioRef.current.playbackRate = nextSpeed;
    }
  };

  if (!isOpen) return null;

  const isHost = Boolean(room && room.hostId === userId);
  const hostOnlyControl = Boolean(room?.hostOnlyControl);
  const inviteUrl =
    room && typeof window !== 'undefined'
      ? buildPartyInviteUrl(window.location.origin, room.code)
      : '';

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCommitDisplayName = async () => {
    const saved = setWatchPartyUserName(displayName);
    setDisplayName(saved);
    setNameSavedFlash(true);
    window.setTimeout(() => setNameSavedFlash(false), 1600);
    if (room && onUpdateDisplayName) {
      await onUpdateDisplayName(saved);
    }
  };

  const handleChatInputChange = (nextValue: string) => {
    setChatText(nextValue);
    if (!room) return;
    const trimmed = nextValue.trim();
    if (!trimmed) {
      clearTypingState();
      return;
    }
    const now = Date.now();
    if (!typingActiveRef.current || now - typingHeartbeatAtRef.current >= 2000) {
      typingActiveRef.current = true;
      typingHeartbeatAtRef.current = now;
      onTypingChange?.(true);
    }
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
    }
    typingIdleTimerRef.current = window.setTimeout(() => {
      clearTypingState();
    }, 2600);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    setChatText('');
    setShowEmojiPicker(false);
    setVoiceError(null);
    clearTypingState();
    await onSendChat(trimmed);
  };

  const handleManualSyncClick = async () => {
    setIsSyncing(true);
    try {
      await onManualSync();
    } finally {
      window.setTimeout(() => setIsSyncing(false), 350);
    }
  };

  const handleToggleLockClick = async () => {
    if (!isHost || !onToggleHostControl || isTogglingLock) return;
    setIsTogglingLock(true);
    try {
      await onToggleHostControl();
    } finally {
      setIsTogglingLock(false);
    }
  };

  const sortedMembers = [...members].sort((a, b) => {
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    if (a.id === userId) return -1;
    if (b.id === userId) return 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div
      role="dialog"
      aria-label="Watch Party"
      data-testid="watch-party-panel"
      className="fixed inset-x-2.5 bottom-2.5 sm:inset-auto sm:right-5 sm:bottom-5 z-[165] w-auto sm:w-[396px] h-[min(60dvh,460px)] sm:h-[560px] flex flex-col rounded-2xl border border-[#2a3942] bg-[#0b141a] shadow-[0_28px_80px_rgba(0,0,0,0.95)] text-[#e9edef] overflow-hidden animate-fade-in"
    >
      {/* WhatsApp Dark Mode Header */}
      <div className="px-3 py-2.5 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-1.5 shrink-0">
        {room && showGroupInfo ? (
          <button
            type="button"
            onClick={() => setShowGroupInfo(false)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:opacity-90"
          >
            <ChevronLeft className="h-5 w-5 text-[#aebac1] shrink-0" />
            <span className="text-[15px] font-semibold text-[#e9edef] truncate">
              Group info
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (room) setShowGroupInfo(true);
            }}
            className={`flex items-center gap-2.5 min-w-0 flex-1 text-left ${
              room ? 'cursor-pointer hover:opacity-95' : 'cursor-default'
            }`}
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[#00a884] text-[#0b141a] shrink-0 shadow-sm">
              <Users className="h-4.5 w-4.5 stroke-[2.2]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[14.5px] font-bold tracking-tight text-[#e9edef] truncate">
                  {room
                    ? room.media?.title
                      ? `${room.media.title}`
                      : `Room ${room.code}`
                    : 'Watch Party'}
                </h3>
                {room && (
                  <span className="shrink-0 rounded bg-[#00a884]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#25d366]">
                    {room.code}
                  </span>
                )}
              </div>
              {room ? (
                typingBannerText ? (
                  <p
                    data-testid="watch-party-typing-header"
                    className="text-[11.5px] font-medium text-[#25d366] leading-tight truncate animate-pulse"
                  >
                    {typingBannerText}
                  </p>
                ) : (
                  <p className="text-[11.5px] text-[#8696a0] leading-tight truncate">
                    {members.length} watching · {hostOnlyControl ? 'Host control' : 'Open control'} · tap for info
                  </p>
                )
              ) : (
                <p className="text-[11.5px] text-[#8696a0] leading-tight truncate">
                  Live watch group
                </p>
              )}
            </div>
          </button>
        )}

        <div className="flex items-center gap-0.5 shrink-0">
          {room && (
            <>
              <button
                type="button"
                onClick={handleCopyInvite}
                data-testid="watch-party-copy-invite"
                aria-label="Copy invite link"
                title={copied ? 'Invite link copied' : 'Copy invite link'}
                className="grid h-7 w-7 place-items-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#25d366]" /> : <Link2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void handleManualSyncClick()}
                aria-label="Sync playback time"
                title="Sync video time with room"
                className="grid h-7 w-7 place-items-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin text-[#25d366]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowGroupInfo((prev) => !prev)}
                data-testid="watch-party-members-toggle"
                aria-label="Group members and settings"
                title="Participants & Host Controls"
                className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  showGroupInfo
                    ? 'bg-[#00a884]/25 text-[#25d366]'
                    : 'text-[#aebac1] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span className="tabular-nums">{members.length}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Watch Party"
            className="grid h-7 w-7 place-items-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!room ? (
        /* Lobby View */
        <div
          className="flex-1 overflow-y-auto p-5 flex flex-col justify-center gap-4 bg-[#0b141a]"
          style={{ backgroundImage: WHATSAPP_DARK_WALLPAPER_URL }}
        >
          <div className="rounded-2xl bg-[#111b21]/95 border border-[#2a3942] p-4 space-y-4 shadow-lg">
            <div>
              <h4 className="text-sm font-bold text-[#e9edef]">Watch Together</h4>
              <p className="text-xs text-[#8696a0] mt-1 leading-relaxed">
                Create a group, share the link, and chat or send voice notes in sync.
              </p>
            </div>

            <div>
              <label
                htmlFor="wp-lobby-name"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#8696a0] mb-1.5"
              >
                Your Name
              </label>
              <input
                id="wp-lobby-name"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setWatchPartyUserName(e.target.value);
                }}
                placeholder="Enter your name"
                maxLength={24}
                data-testid="watch-party-name-input"
                className="w-full rounded-xl border border-[#2a3942] bg-[#2a3942] px-3.5 py-2.5 text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            </div>

            <button
              type="button"
              disabled={isConnecting}
              data-testid="watch-party-create-btn"
              onClick={() => {
                setWatchPartyUserName(displayName);
                void onCreateRoom();
              }}
              className="w-full rounded-full bg-[#00a884] hover:bg-[#06cf9c] disabled:opacity-50 py-2.5 text-xs font-extrabold text-[#0b141a] transition-colors cursor-pointer"
            >
              {isConnecting ? 'Creating…' : 'Create Group'}
            </button>

            <div className="flex items-center gap-2 text-[10.5px] font-semibold text-[#8696a0] uppercase tracking-wider">
              <span className="flex-1 h-px bg-[#2a3942]" />
              <span>or join</span>
              <span className="flex-1 h-px bg-[#2a3942]" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setWatchPartyUserName(displayName);
                const clean = normalizePartyRoomCode(joinCode);
                if (clean.length >= 4) void onJoinRoom(clean);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(normalizePartyRoomCode(e.target.value))}
                placeholder="Room code"
                aria-label="Watch Party room code"
                maxLength={8}
                className="flex-1 min-w-0 rounded-full border border-[#2a3942] bg-[#2a3942] px-3.5 py-2 text-xs font-mono tracking-wider uppercase text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
              <button
                type="submit"
                disabled={isConnecting || normalizePartyRoomCode(joinCode).length < 4}
                data-testid="watch-party-join-btn"
                className="rounded-full bg-[#202c33] border border-[#00a884]/50 hover:bg-[#00a884] hover:text-[#0b141a] disabled:opacity-40 px-4 py-2 text-xs font-bold text-[#25d366] transition-colors cursor-pointer shrink-0"
              >
                Join
              </button>
            </form>

            {errorText && (
              <p className="text-xs text-[#f15c6d] bg-[#f15c6d]/12 border border-[#f15c6d]/30 rounded-xl px-3 py-2">
                {errorText}
              </p>
            )}
          </div>
        </div>
      ) : showGroupInfo ? (
        /* WhatsApp Group Info / Participants Drawer */
        <div
          data-testid="watch-party-group-info"
          className="flex-1 overflow-y-auto bg-[#111b21] divide-y divide-[#222e35]"
        >
          {/* Room Code & Share */}
          <div className="p-4 space-y-3 bg-[#111b21]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-[#8696a0] uppercase tracking-wider font-semibold">
                  Room Invite Code
                </p>
                <p className="text-base font-mono font-extrabold tracking-widest text-[#e9edef]">
                  {room.code}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(room.code).catch(() => {});
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 1500);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#202c33] hover:bg-[#2a3942] px-3 py-1.5 text-[11px] font-semibold text-[#e9edef] cursor-pointer"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-[#25d366]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#00a884] hover:bg-[#06cf9c] px-3 py-1.5 text-[11px] font-bold text-[#0b141a] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Host Playback Permission Lock */}
          <div className="p-4 bg-[#111b21]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#202c33] text-[#00a884] shrink-0 mt-0.5">
                  {hostOnlyControl ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#e9edef]">
                    Host-only playback control
                  </p>
                  <p className="text-[11px] text-[#8696a0] leading-snug">
                    {hostOnlyControl
                      ? 'Only the host can pause, play, or seek so large groups stay synced.'
                      : 'Everyone in the group can play, pause, or seek.'}
                  </p>
                </div>
              </div>
              {isHost ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={hostOnlyControl}
                  disabled={isTogglingLock}
                  data-testid="watch-party-host-lock-toggle"
                  onClick={() => void handleToggleLockClick()}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    hostOnlyControl ? 'bg-[#00a884]' : 'bg-[#374045]'
                  }`}
                >
                  <span
                    className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white transition-transform ${
                      hostOnlyControl ? 'translate-x-5.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              ) : (
                <span className="shrink-0 rounded-full bg-[#202c33] px-2.5 py-1 text-[10.5px] font-semibold text-[#8696a0]">
                  {hostOnlyControl ? 'Locked' : 'Open'}
                </span>
              )}
            </div>
          </div>

          {/* Update Your Name */}
          <div className="p-4 bg-[#111b21]">
            <label
              htmlFor="wp-drawer-name"
              className="block text-[11px] font-semibold text-[#8696a0] mb-1.5"
            >
              Your Display Name
            </label>
            <div className="flex gap-2">
              <input
                id="wp-drawer-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={24}
                className="flex-1 min-w-0 rounded-xl bg-[#2a3942] px-3 py-1.5 text-xs text-[#e9edef] focus:outline-none focus:ring-1 focus:ring-[#00a884]"
              />
              <button
                type="button"
                onClick={() => void handleCommitDisplayName()}
                className="inline-flex items-center gap-1 rounded-xl bg-[#202c33] hover:bg-[#2a3942] px-3 py-1.5 text-xs font-semibold text-[#25d366] cursor-pointer shrink-0"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{nameSavedFlash ? 'Saved' : 'Update'}</span>
              </button>
            </div>
          </div>

          {/* Participants List */}
          <div className="p-4 space-y-2.5 bg-[#111b21]">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-[#8696a0]">
                {members.length} {members.length === 1 ? 'participant' : 'participants'} watching
              </span>
              <button
                type="button"
                onClick={() => setShowGroupInfo(false)}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#00a884] hover:underline cursor-pointer"
              >
                <span>Back to chat</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
              {sortedMembers.map((member) => {
                const avatarColor = getMemberWhatsAppColor(member.id);
                const isSelf = member.id === userId;
                return (
                  <div
                    key={member.id}
                    data-testid="watch-party-member-row"
                    className="flex items-center justify-between gap-2.5 py-1"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{ backgroundColor: `${avatarColor}28`, color: avatarColor }}
                        className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-bold shrink-0"
                      >
                        {getMemberInitials(member.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#e9edef] truncate">
                          {member.name}
                          {isSelf && <span className="text-[#8696a0] font-normal"> (You)</span>}
                        </p>
                        <p className="text-[10.5px] text-[#8696a0]">Watching in sync</p>
                      </div>
                    </div>
                    {member.isHost && (
                      <span className="shrink-0 rounded border border-[#00a884]/40 bg-[#00a884]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#25d366]">
                        Group Host
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Leave Group */}
          <div className="p-3 bg-[#111b21]">
            <button
              type="button"
              onClick={onLeaveRoom}
              data-testid="watch-party-leave-btn"
              className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold text-[#f15c6d] hover:bg-[#f15c6d]/10 cursor-pointer transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span>Exit Group</span>
            </button>
          </div>
        </div>
      ) : (
        /* WhatsApp Group Chat View */
        <>
          <div
            data-testid="watch-party-chat-feed"
            className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-1.5 bg-[#0b141a]"
            style={{ backgroundImage: WHATSAPP_DARK_WALLPAPER_URL }}
          >
            {/* Date / Live Room Banner Pill */}
            <div className="flex justify-center py-1">
              <span className="rounded-lg bg-[#182229] px-2.5 py-1 text-[10.5px] font-medium text-[#8696a0] shadow-sm">
                LIVE WATCH PARTY · {hostOnlyControl ? 'HOST CONTROLS PLAYBACK' : 'OPEN PLAYBACK'}
              </span>
            </div>

            {messages.map((msg, idx) => {
              if (msg.system) {
                return (
                  <div key={msg.id} className="flex justify-center py-0.5">
                    <span className="rounded-lg bg-[#182229]/95 px-2.5 py-1 text-[11px] text-[#8696a0] text-center max-w-[90%]">
                      {msg.text}
                    </span>
                  </div>
                );
              }

              const isMine = msg.senderId === userId;
              const isVoice = msg.kind === 'voice' || Boolean(msg.audioDataUrl);
              const isPlayingThis = playingVoiceId === msg.id;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const isFirstInStreak =
                !prevMsg || prevMsg.system || prevMsg.senderId !== msg.senderId;
              const senderColor = getMemberWhatsAppColor(msg.senderId);
              const isSenderHost = msg.senderId === room.hostId;
              const timeStr = formatWhatsAppTime(msg.createdAt);

              return (
                <div
                  key={msg.id}
                  data-testid={isVoice ? 'watch-party-voice-bubble' : 'watch-party-text-bubble'}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
                    isFirstInStreak ? 'mt-1.5' : 'mt-0.5'
                  }`}
                >
                  <div
                    className={`relative max-w-[85%] rounded-lg px-2.5 py-1.5 shadow-sm ${
                      isMine
                        ? `bg-[#005c4b] text-[#e9edef] ${isFirstInStreak ? 'rounded-tr-none' : ''}`
                        : `bg-[#202c33] text-[#e9edef] ${isFirstInStreak ? 'rounded-tl-none' : ''}`
                    }`}
                  >
                    {/* WhatsApp Speech Tail on first message in streak */}
                    {isFirstInStreak && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-0 w-2 h-2.5 ${
                          isMine
                            ? '-right-1.5 bg-[#005c4b] [clip-path:polygon(0_0,100%_0,0_100%)]'
                            : '-left-1.5 bg-[#202c33] [clip-path:polygon(0_0,100%_0,100%_100%)]'
                        }`}
                      />
                    )}

                    {/* Group Sender Name (for others, first bubble in streak) */}
                    {!isMine && isFirstInStreak && (
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span
                          style={{ color: senderColor }}
                          className="text-[11px] font-semibold leading-tight"
                        >
                          {msg.senderName}
                        </span>
                        {isSenderHost && (
                          <span className="text-[9.5px] font-semibold text-[#8696a0]">
                            ~ Host
                          </span>
                        )}
                      </div>
                    )}

                    {isVoice && msg.audioDataUrl ? (
                      <div className="flex items-center gap-2.5 min-w-[200px] pt-0.5">
                        <button
                          type="button"
                          data-testid="watch-party-voice-play"
                          onClick={() => handleTogglePlayVoice(msg)}
                          aria-label={isPlayingThis ? 'Pause voice message' : 'Play voice message'}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#00a884] text-[#0b141a] hover:bg-[#06cf9c] cursor-pointer transition-colors"
                        >
                          {isPlayingThis ? (
                            <Pause className="h-3.5 w-3.5 fill-current" />
                          ) : (
                            <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-[2px] h-5" aria-hidden="true">
                            {VOICE_WAVEFORM_HEIGHTS.map((pct, barIdx) => {
                              const barProgress =
                                ((barIdx + 1) / VOICE_WAVEFORM_HEIGHTS.length) * 100;
                              const filled = isPlayingThis && voiceProgressPct >= barProgress;
                              return (
                                <span
                                  key={barIdx}
                                  style={{ height: `${Math.round((pct / 100) * 18)}px` }}
                                  className={`w-[2.5px] rounded-full transition-colors ${
                                    filled
                                      ? 'bg-[#53bdeb]'
                                      : isMine
                                        ? 'bg-white/45'
                                        : 'bg-[#8696a0]/55'
                                  }`}
                                />
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <span className="text-[10px] text-[#aebac1] tabular-nums">
                              {formatVoiceDuration(msg.audioDurationSec)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={handleCycleVoiceSpeed}
                                title="Playback speed"
                                className="rounded-full bg-black/25 px-1.5 py-0.2 text-[9.5px] font-bold text-[#e9edef] hover:bg-black/40 cursor-pointer tabular-nums"
                              >
                                {voiceSpeed}x
                              </button>
                              <span className="text-[9.5px] text-[#aebac1]/85 tabular-nums">
                                {timeStr}
                              </span>
                              {isMine && <CheckCheck className="h-3 w-3 text-[#53bdeb]" />}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-end gap-x-2 gap-y-0.5 text-[12.5px] leading-[1.38] break-words">
                        <span className="whitespace-pre-wrap break-words">{msg.text}</span>
                        <span className="ml-auto inline-flex items-center gap-1 text-[9.5px] text-[#aebac1]/80 select-none shrink-0 translate-y-[1px]">
                          <span className="tabular-nums">{timeStr}</span>
                          {isMine && <CheckCheck className="h-3 w-3 text-[#53bdeb]" />}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Live Typing Bubble ("typing .....") */}
            {typingBannerText && (
              <div
                data-testid="watch-party-typing-bubble"
                className="flex items-start pt-1"
              >
                <div className="relative rounded-lg rounded-tl-none bg-[#202c33] px-3 py-2 shadow-sm max-w-[85%]">
                  <span
                    aria-hidden="true"
                    className="absolute top-0 -left-1.5 w-2 h-2.5 bg-[#202c33] [clip-path:polygon(0_0,100%_0,100%_100%)]"
                  />
                  {activeOtherTypers.length > 0 && (
                    <p
                      style={{ color: getMemberWhatsAppColor(activeOtherTypers[0].id) }}
                      className="text-[10.5px] font-semibold leading-tight mb-1"
                    >
                      {activeOtherTypers.length === 1
                        ? activeOtherTypers[0].name
                        : `${activeOtherTypers.length} people`}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#25d366] animate-bounce [animation-delay:0ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#25d366] animate-bounce [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#25d366] animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span className="text-[11px] font-medium text-[#8696a0]">
                      {typingBannerText}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {voiceError && (
            <p className="mx-3 my-1.5 text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/25 rounded-lg px-3 py-1.5 shrink-0">
              {voiceError}
            </p>
          )}

          {/* Quick Live Reactions Strip */}
          <div className="px-2.5 py-1.5 border-t border-[#202c33] flex items-center justify-between gap-1 bg-[#111b21] shrink-0">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8696a0] pl-1">
              Quick React
            </span>
            <div className="flex items-center gap-1">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => void onSendChat(emoji)}
                  aria-label={`Send reaction ${emoji}`}
                  className="grid h-7 w-7 place-items-center rounded-full bg-[#202c33] hover:bg-[#2a3942] text-xs transition-colors cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Expandable Extra Emoji Row */}
          {showEmojiPicker && !isRecording && (
            <div className="px-3 py-2 border-t border-[#202c33] bg-[#182229] flex flex-wrap items-center gap-1.5 shrink-0">
              {EXTRA_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleChatInputChange(`${chatText}${emoji}`)}
                  className="grid h-7 w-7 place-items-center rounded-lg hover:bg-[#2a3942] text-sm cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* WhatsApp Bottom Composer Bar */}
          {isRecording ? (
            <div
              data-testid="watch-party-recording-bar"
              className="px-3 py-2.5 border-t border-[#2a3942] flex items-center gap-2.5 shrink-0 bg-[#202c33]"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#f15c6d] animate-pulse shrink-0" />
              <span className="text-xs font-semibold text-[#e9edef] tabular-nums flex-1">
                Recording {formatVoiceDuration(recordingSec)} / 0:30
              </span>
              <button
                type="button"
                data-testid="watch-party-voice-cancel"
                onClick={() => stopRecordingAndSend(true)}
                aria-label="Cancel voice message"
                className="grid h-9 w-9 place-items-center rounded-full bg-[#2a3942] text-[#aebac1] hover:text-[#f15c6d] cursor-pointer shrink-0 transition-colors"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-testid="watch-party-voice-send"
                onClick={() => stopRecordingAndSend(false)}
                aria-label="Send voice message"
                className="grid h-9 w-9 place-items-center rounded-full bg-[#00a884] text-[#0b141a] hover:bg-[#06cf9c] cursor-pointer shrink-0 transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleChatSubmit}
              className="px-2.5 py-2 border-t border-[#2a3942] flex items-center gap-2 shrink-0 bg-[#202c33]"
            >
              <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-full bg-[#2a3942] px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  aria-label="Toggle emoji reactions"
                  className={`grid h-6 w-6 place-items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    showEmojiPicker ? 'text-[#00a884]' : 'text-[#8696a0] hover:text-[#e9edef]'
                  }`}
                >
                  <Smile className="h-4.5 w-4.5" />
                </button>
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => handleChatInputChange(e.target.value)}
                  onBlur={() => {
                    if (!chatText.trim()) clearTypingState();
                  }}
                  placeholder={isSendingVoice ? 'Sending voice message…' : 'Type a message'}
                  aria-label="Watch Party message"
                  maxLength={280}
                  data-testid="watch-party-chat-input"
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
                />
              </div>

              {chatText.trim().length > 0 ? (
                <button
                  type="submit"
                  data-testid="watch-party-send-btn"
                  aria-label="Send message"
                  className="grid h-10 w-10 place-items-center rounded-full bg-[#00a884] text-[#0b141a] hover:bg-[#06cf9c] cursor-pointer shrink-0 shadow-sm transition-colors"
                >
                  <SendHorizonal className="h-4.5 w-4.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSendingVoice}
                  data-testid="watch-party-mic-btn"
                  onClick={() => void handleStartVoiceRecord()}
                  aria-label="Record voice message"
                  title="Tap to record voice note (up to 30s)"
                  className="grid h-10 w-10 place-items-center rounded-full bg-[#00a884] text-[#0b141a] hover:bg-[#06cf9c] disabled:opacity-45 cursor-pointer shrink-0 shadow-sm transition-colors"
                >
                  <Mic className="h-4.5 w-4.5" />
                </button>
              )}
            </form>
          )}
        </>
      )}
    </div>
  );
};
