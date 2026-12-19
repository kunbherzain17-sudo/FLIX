export interface WatchPartyMember {
  id: string;
  name: string;
  isHost: boolean;
}

export interface WatchPartyChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
  kind?: 'text' | 'voice' | 'system';
  createdAt: number;
  system?: boolean;
}

export interface WatchPartyMediaRef {
  id: string;
  tmdbId?: number;
  imdbId?: string;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path?: string;
  backdrop_path?: string;
  season?: number;
  episode?: number;
}

export interface WatchPartyRoomSnapshot {
  code: string;
  hostId: string;
  media: WatchPartyMediaRef | null;
  isPlaying: boolean;
  currentTime: number;
  playbackUpdatedAt: number;
  members: WatchPartyMember[];
  messages: WatchPartyChatMessage[];
  updatedAt: number;
}

export interface WatchPartyPlaybackEvent {
  type: 'play' | 'pause' | 'seek';
  senderId: string;
  senderName: string;
  isPlaying: boolean;
  currentTime: number;
  playbackUpdatedAt: number;
}

const USER_ID_KEY = 'stardusty_watch_party_user_id_v1';

export function getOrCreateWatchPartyUserId(): string {
  try {
    const existing = localStorage.getItem(USER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = `wp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(USER_ID_KEY, created);
    return created;
  } catch {
    return `wp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function getWatchPartyUserName(): string {
  try {
    return (localStorage.getItem('flix_profile_name') || 'Viewer').trim().slice(0, 24) || 'Viewer';
  } catch {
    return 'Viewer';
  }
}

export function normalizePartyRoomCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function parsePartyCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const code = normalizePartyRoomCode(params.get('party') || '');
    return code.length >= 4 ? code : null;
  } catch {
    return null;
  }
}

export function buildPartyInviteUrl(origin: string, roomCode: string): string {
  const code = normalizePartyRoomCode(roomCode);
  return `${origin.replace(/\/$/, '')}/?party=${encodeURIComponent(code)}`;
}

export function shouldApplyRemoteSeek(
  localTime: number,
  remoteTime: number,
  driftThresholdSec: number = 2.2
): boolean {
  if (!Number.isFinite(localTime) || !Number.isFinite(remoteTime) || remoteTime < 0) return false;
  return Math.abs(localTime - remoteTime) >= driftThresholdSec;
}

export const MAX_WATCH_PARTY_AUDIO_DATA_LENGTH = 550_000;

export function isValidWatchPartyAudioDataUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 40 || trimmed.length > MAX_WATCH_PARTY_AUDIO_DATA_LENGTH) return false;
  return /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*;base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
}

export function formatVoiceDuration(seconds?: number): string {
  if (!Number.isFinite(seconds) || (seconds || 0) <= 0) return '0:01';
  const clamped = Math.min(300, Math.max(1, Math.round(seconds || 1)));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function pickSupportedAudioRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4'
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
}

export function appendPartyMessageIdempotent(
  messages: readonly WatchPartyChatMessage[],
  incoming: WatchPartyChatMessage,
  maxMessages: number = 80
): WatchPartyChatMessage[] {
  if (messages.some((m) => m.id === incoming.id)) {
    return [...messages];
  }
  const next = [...messages, incoming];
  return next.length > maxMessages ? next.slice(next.length - maxMessages) : next;
}

export async function createWatchPartyRoom(params: {
  userId: string;
  userName: string;
  media: WatchPartyMediaRef | null;
  currentTime?: number;
}): Promise<WatchPartyRoomSnapshot> {
  const res = await fetch('/api/watch-party/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  if (!res.ok) {
    throw new Error('Could not create Watch Party room.');
  }
  return (await res.json()) as WatchPartyRoomSnapshot;
}

export async function fetchWatchPartyRoom(code: string): Promise<WatchPartyRoomSnapshot | null> {
  const clean = normalizePartyRoomCode(code);
  if (!clean) return null;
  const res = await fetch(`/api/watch-party/${encodeURIComponent(clean)}`);
  if (!res.ok) return null;
  return (await res.json()) as WatchPartyRoomSnapshot;
}

export async function sendWatchPartyAction(
  code: string,
  payload: Record<string, unknown>
): Promise<WatchPartyRoomSnapshot | null> {
  const clean = normalizePartyRoomCode(code);
  if (!clean) return null;
  try {
    const res = await fetch(`/api/watch-party/${encodeURIComponent(clean)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    return (await res.json()) as WatchPartyRoomSnapshot;
  } catch {
    return null;
  }
}

export function subscribeWatchPartyEvents(params: {
  code: string;
  userId: string;
  userName: string;
  onState: (snapshot: WatchPartyRoomSnapshot) => void;
  onPlayback: (event: WatchPartyPlaybackEvent) => void;
  onChat: (msg: WatchPartyChatMessage) => void;
  onPresence: (members: WatchPartyMember[]) => void;
  onMedia?: (payload: { senderId: string; senderName: string; media: WatchPartyMediaRef }) => void;
  onError?: () => void;
}): () => void {
  const clean = normalizePartyRoomCode(params.code);
  if (!clean || typeof EventSource === 'undefined') return () => {};
  const qs = new URLSearchParams({
    userId: params.userId,
    userName: params.userName
  }).toString();
  const es = new EventSource(`/api/watch-party/${encodeURIComponent(clean)}/events?${qs}`);

  es.addEventListener('state', (e) => {
    try {
      params.onState(JSON.parse((e as MessageEvent).data));
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('playback', (e) => {
    try {
      params.onPlayback(JSON.parse((e as MessageEvent).data));
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('chat', (e) => {
    try {
      params.onChat(JSON.parse((e as MessageEvent).data));
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('presence', (e) => {
    try {
      const parsed = JSON.parse((e as MessageEvent).data) as { members?: WatchPartyMember[] };
      if (Array.isArray(parsed.members)) params.onPresence(parsed.members);
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('media', (e) => {
    try {
      const parsed = JSON.parse((e as MessageEvent).data);
      if (parsed?.media && params.onMedia) params.onMedia(parsed);
    } catch {
      // ignore malformed event
    }
  });
  es.onerror = () => {
    params.onError?.();
  };

  return () => {
    es.close();
  };
}
