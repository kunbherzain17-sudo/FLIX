import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Users,
  X,
  Copy,
  Check,
  Send,
  RefreshCw,
  LogOut,
  Link2,
  Mic,
  Square,
  Play,
  Pause,
  Trash2,
  Radio
} from 'lucide-react';
import {
  buildPartyInviteUrl,
  dataUrlToAudioBlobUrl,
  formatVoiceDuration,
  MAX_WATCH_PARTY_AUDIO_DATA_LENGTH,
  normalizePartyRoomCode,
  pickSupportedAudioRecorderMimeType,
  WatchPartyChatMessage,
  WatchPartyMember,
  WatchPartyRoomSnapshot
} from '../utils/watchParty';

interface WatchPartyPanelProps {
  isOpen: boolean;
  onClose: () => void;
  room: WatchPartyRoomSnapshot | null;
  members: WatchPartyMember[];
  messages: WatchPartyChatMessage[];
  userId: string;
  isConnecting: boolean;
  errorText: string | null;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => Promise<void>;
  onSendVoice: (audioDataUrl: string, durationSec: number) => Promise<void>;
  onManualSync: () => Promise<void>;
}

const QUICK_REACTIONS = ['🔥', '❤️', '😂', '😱', '🍿'] as const;
const MAX_VOICE_RECORD_SEC = 30;
const VOICE_WAVEFORM_HEIGHTS = [35, 65, 90, 50, 80, 45, 95, 60, 75, 40, 85, 55, 70, 45];

export const WatchPartyPanel: React.FC<WatchPartyPanelProps> = ({
  isOpen,
  onClose,
  room,
  members,
  messages,
  userId,
  isConnecting,
  errorText,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSendChat,
  onSendVoice,
  onManualSync
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSendingVoice, setIsSendingVoice] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceProgressPct, setVoiceProgressPct] = useState<number>(0);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartMsRef = useRef<number>(0);
  const recordCancelledRef = useRef<boolean>(false);
  const recordTimerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioCleanupRef = useRef<(() => void) | null>(null);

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

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isOpen]);

  useEffect(() => {
    return () => {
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
  }, [cleanupRecordingTracks, stopActiveVoicePlayback]);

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
          setVoiceError('Recording was too short. Hold and speak briefly.');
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

  if (!isOpen) return null;

  const isHost = Boolean(room && room.hostId === userId);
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

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    setChatText('');
    setVoiceError(null);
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

  return (
    <div
      role="dialog"
      aria-label="Watch Party"
      data-testid="watch-party-panel"
      className="fixed inset-x-3 bottom-3 sm:inset-auto sm:right-5 sm:bottom-5 z-[165] w-auto sm:w-[376px] max-h-[82dvh] flex flex-col rounded-2xl border border-white/14 bg-[#0a0b0f] shadow-[0_28px_80px_rgba(0,0,0,0.94)] text-white overflow-hidden animate-fade-in"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-white/10 bg-[#0e1016] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-white text-[#0b0b0d] shrink-0">
            <Users className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-extrabold tracking-tight truncate">
                {room ? `Room ${room.code}` : 'Watch Party'}
              </h3>
              {room && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  <span>LIVE</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-white/55 leading-tight truncate">
              {room
                ? `${members.length} watching · ${isHost ? 'Host' : 'Synced'}`
                : 'Watch in sync with live chat'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Watch Party"
          className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-white/70 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!room ? (
        <div className="p-5 space-y-4">
          <p className="text-xs text-white/65 leading-relaxed">
            Start a private room and share the code to watch together in sync.
          </p>

          <button
            type="button"
            disabled={isConnecting}
            data-testid="watch-party-create-btn"
            onClick={() => void onCreateRoom()}
            className="w-full rounded-full bg-white hover:bg-[#e8e8ea] disabled:opacity-50 py-2.5 text-xs font-extrabold text-[#0b0b0d] transition-colors cursor-pointer"
          >
            {isConnecting ? 'Creating Room…' : 'Create Private Room'}
          </button>

          <div className="flex items-center gap-2 text-[10.5px] font-semibold text-white/40 uppercase tracking-wider">
            <span className="flex-1 h-px bg-white/10" />
            <span>or join with code</span>
            <span className="flex-1 h-px bg-white/10" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = normalizePartyRoomCode(joinCode);
              if (clean.length >= 4) void onJoinRoom(clean);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(normalizePartyRoomCode(e.target.value))}
              placeholder="Room code (e.g. K7M9P2)"
              aria-label="Watch Party room code"
              maxLength={8}
              className="flex-1 min-w-0 rounded-full border border-white/14 bg-[#121319] px-3.5 py-2 text-xs font-mono tracking-wider uppercase text-white placeholder-white/40 focus:outline-none focus:border-white/40"
            />
            <button
              type="submit"
              disabled={isConnecting || normalizePartyRoomCode(joinCode).length < 4}
              data-testid="watch-party-join-btn"
              className="rounded-full border border-white/15 bg-[#191b24] hover:bg-white hover:text-[#0b0b0d] disabled:opacity-40 px-4 py-2 text-xs font-bold text-white transition-colors cursor-pointer shrink-0"
            >
              Join
            </button>
          </form>

          {errorText && (
            <p className="text-xs text-red-300 bg-red-500/12 border border-red-400/25 rounded-xl px-3 py-2">
              {errorText}
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Room controls */}
          <div className="px-4 py-2.5 border-b border-white/[0.08] flex flex-wrap items-center gap-1.5 shrink-0 bg-[#0d0e14]">
            <button
              type="button"
              onClick={handleCopyInvite}
              data-testid="watch-party-copy-invite"
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#0b0b0d] px-3 py-1.5 text-[11px] font-bold hover:bg-[#e8e8ea] cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Invite Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleManualSyncClick()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-[#14161e] px-3 py-1.5 text-[11px] font-semibold text-white/90 hover:bg-white/12 cursor-pointer"
              title="Sync playback time with room"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Sync Time</span>
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Leave Watch Party"
            >
              <LogOut className="h-3 w-3" />
              <span>Leave</span>
            </button>
          </div>

          {/* Room Code & Members */}
          <div className="px-4 py-2 border-b border-white/[0.06] flex items-center justify-between gap-2 text-[11px] bg-[#0a0b0f] shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
              {members.map((m) => (
                <span
                  key={m.id}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#14151c] px-2 py-0.5 text-[10.5px] font-semibold text-white/85"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>{m.name}</span>
                  {m.isHost && <span className="text-white/45">Host</span>}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(room.code).catch(() => {});
                setCopiedCode(true);
                window.setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="shrink-0 inline-flex items-center gap-1 font-mono text-[11px] font-bold text-white/80 hover:text-white cursor-pointer"
              title="Copy room code"
            >
              <span>{copiedCode ? 'Copied' : room.code}</span>
              <Copy className="h-3 w-3 text-white/55" />
            </button>
          </div>

          {/* Chat Feed */}
          <div className="flex-1 min-h-[170px] max-h-[260px] overflow-y-auto px-4 py-3 space-y-2.5 bg-[#08090c]">
            {messages.map((msg) => {
              if (msg.system) {
                return (
                  <p key={msg.id} className="text-center text-[10.5px] text-white/40 py-0.5">
                    {msg.text}
                  </p>
                );
              }
              const isMine = msg.senderId === userId;
              const isVoice = msg.kind === 'voice' || Boolean(msg.audioDataUrl);
              const isPlayingThis = playingVoiceId === msg.id;

              return (
                <div
                  key={msg.id}
                  data-testid={isVoice ? 'watch-party-voice-bubble' : 'watch-party-text-bubble'}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[10px] text-white/45 mb-0.5 px-1">
                    {isMine ? 'You' : msg.senderName}
                  </span>

                  {isVoice && msg.audioDataUrl ? (
                    <div
                      className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 max-w-[88%] ${
                        isMine
                          ? 'bg-white text-[#0b0b0d]'
                          : 'bg-[#151720] border border-white/10 text-white'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid="watch-party-voice-play"
                        onClick={() => handleTogglePlayVoice(msg)}
                        aria-label={isPlayingThis ? 'Pause voice message' : 'Play voice message'}
                        className={`grid h-7 w-7 shrink-0 place-items-center rounded-full cursor-pointer transition-colors ${
                          isMine
                            ? 'bg-[#0b0b0d] text-white hover:bg-[#222]'
                            : 'bg-white text-[#0b0b0d] hover:bg-[#e8e8ea]'
                        }`}
                      >
                        {isPlayingThis ? (
                          <Pause className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                        )}
                      </button>

                      <div className="flex items-center gap-[2px] h-5 min-w-[96px]" aria-hidden="true">
                        {VOICE_WAVEFORM_HEIGHTS.map((pct, barIdx) => {
                          const barProgress = ((barIdx + 1) / VOICE_WAVEFORM_HEIGHTS.length) * 100;
                          const filled = isPlayingThis && voiceProgressPct >= barProgress;
                          return (
                            <span
                              key={barIdx}
                              style={{ height: `${Math.round((pct / 100) * 18)}px` }}
                              className={`w-[3px] rounded-full transition-colors ${
                                isMine
                                  ? filled
                                    ? 'bg-[#0b0b0d]'
                                    : 'bg-[#0b0b0d]/30'
                                  : filled
                                    ? 'bg-white'
                                    : 'bg-white/35'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <span
                        className={`text-[10.5px] font-bold tabular-nums shrink-0 ${
                          isMine ? 'text-[#0b0b0d]/75' : 'text-white/75'
                        }`}
                      >
                        {formatVoiceDuration(msg.audioDurationSec)}
                      </span>
                    </div>
                  ) : (
                    <div
                      className={`rounded-2xl px-3 py-1.5 text-xs leading-snug max-w-[85%] break-words ${
                        isMine
                          ? 'bg-white text-[#0b0b0d] font-medium'
                          : 'bg-[#151720] border border-white/10 text-white/95'
                      }`}
                    >
                      {msg.text}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {voiceError && (
            <p className="mx-3 mb-2 text-[11px] text-amber-200 bg-amber-400/10 border border-amber-300/20 rounded-xl px-3 py-1.5 shrink-0">
              {voiceError}
            </p>
          )}

          {/* Quick Live Reactions */}
          <div className="px-3 pt-2 pb-1 border-t border-white/[0.08] flex items-center justify-between gap-1 bg-[#0b0c10] shrink-0">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/40 pl-1">
              React
            </span>
            <div className="flex items-center gap-1">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => void onSendChat(emoji)}
                  aria-label={`Send reaction ${emoji}`}
                  className="grid h-7 w-7 place-items-center rounded-full bg-white/[0.05] hover:bg-white/[0.14] text-xs transition-colors cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Input Bar */}
          {isRecording ? (
            <div
              data-testid="watch-party-recording-bar"
              className="p-3 border-t border-white/10 flex items-center gap-2 shrink-0 bg-[#12141c]"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
              <span className="text-xs font-semibold text-white tabular-nums flex-1">
                Recording {formatVoiceDuration(recordingSec)} / 0:30
              </span>
              <button
                type="button"
                data-testid="watch-party-voice-cancel"
                onClick={() => stopRecordingAndSend(true)}
                aria-label="Cancel voice message"
                className="grid h-8 w-8 place-items-center rounded-full bg-white/[0.08] text-white/75 hover:text-white hover:bg-white/15 cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid="watch-party-voice-send"
                onClick={() => stopRecordingAndSend(false)}
                aria-label="Send voice message"
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] cursor-pointer shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Send</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleChatSubmit}
              className="p-3 pt-1.5 flex items-center gap-2 shrink-0 bg-[#0b0c10]"
            >
              <button
                type="button"
                disabled={isSendingVoice}
                data-testid="watch-party-mic-btn"
                onClick={() => void handleStartVoiceRecord()}
                aria-label="Record voice message"
                title="Record voice message (up to 30s)"
                className="grid h-8 w-8 place-items-center rounded-full border border-white/14 bg-[#14161e] text-white/85 hover:bg-white/15 hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Mic className="h-3.5 w-3.5" />
              </button>
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={isSendingVoice ? 'Sending voice note…' : 'Send message…'}
                aria-label="Watch Party message"
                maxLength={280}
                data-testid="watch-party-chat-input"
                className="flex-1 min-w-0 rounded-full border border-white/12 bg-[#14161e] px-3.5 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-white/40"
              />
              <button
                type="submit"
                disabled={!chatText.trim()}
                data-testid="watch-party-send-btn"
                aria-label="Send message"
                className="grid h-8 w-8 place-items-center rounded-full bg-white text-[#0b0b0d] hover:bg-[#e8e8ea] disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
};
