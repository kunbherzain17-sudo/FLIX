import { endpointRegistry } from '../ha/endpointRegistry';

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

export const MAX_WATCH_PARTY_AUDIO_DATA_LENGTH = 950_000;

export function isValidWatchPartyAudioDataUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 40 || trimmed.length > MAX_WATCH_PARTY_AUDIO_DATA_LENGTH) return false;
  return /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*;base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
}

/**
 * Converts a base64 audio data URL into a Blob object URL for reliable playback
 * across Chrome, Android WebView, and iOS Safari (which often fail on long data: URLs).
 */
export function dataUrlToAudioBlobUrl(dataUrl: string): { url: string; revoke: () => void } {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1 || typeof atob !== 'function' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return { url: dataUrl, revoke: () => {} };
    }
    const header = dataUrl.slice(5, commaIdx);
    const mimeMatch = header.match(/^([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'audio/webm';
    const b64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    return {
      url: objectUrl,
      revoke: () => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // ignore revoke error
        }
      }
    };
  } catch {
    return { url: dataUrl, revoke: () => {} };
  }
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
  const url = endpointRegistry.resolveApiUrl('/api/watch-party/create');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    throw new Error(
      typeof errPayload?.error === 'string' && errPayload.error
        ? errPayload.error
        : 'Could not create Watch Party room.'
    );
  }
  return (await res.json()) as WatchPartyRoomSnapshot;
}

export async function fetchWatchPartyRoom(code: string): Promise<WatchPartyRoomSnapshot | null> {
  const clean = normalizePartyRoomCode(code);
  if (!clean) return null;
  const res = await fetch(endpointRegistry.resolveApiUrl(`/api/watch-party/${encodeURIComponent(clean)}`));
  if (!res.ok) return null;
  return (await res.json()) as WatchPartyRoomSnapshot;
}

export async function sendWatchPartyAction(
  code: string,
  payload: Record<string, unknown>,
  options?: { throwOnError?: boolean }
): Promise<WatchPartyRoomSnapshot | null> {
  const clean = normalizePartyRoomCode(code);
  if (!clean) {
    if (options?.throwOnError) throw new Error('Invalid Watch Party room code.');
    return null;
  }
  try {
    const res = await fetch(
      endpointRegistry.resolveApiUrl(`/api/watch-party/${encodeURIComponent(clean)}/action`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );
    if (!res.ok) {
      if (options?.throwOnError) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string' && errBody.error
            ? errBody.error
            : res.status === 413
              ? 'Voice clip is too large. Record a shorter message.'
              : 'Could not deliver message to Watch Party room.'
        );
      }
      return null;
    }
    const snapshot = (await res.json()) as WatchPartyRoomSnapshot;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(`stardusty-wp-${clean}`);
        ch.postMessage({ type: 'snapshot', snapshot });
        ch.close();
      }
    } catch {
      // ignore broadcast errors
    }
    return snapshot;
  } catch (err) {
    if (options?.throwOnError) {
      throw err instanceof Error ? err : new Error('Network error while sending message.');
    }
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
  if (!clean) return () => {};
  const qs = new URLSearchParams({
    userId: params.userId,
    userName: params.userName
  }).toString();

  let closed = false;
  let sseHealthy = false;
  let es: EventSource | null = null;
  let channel: BroadcastChannel | null = null;
  let lastPolledUpdatedAt = 0;

  if (typeof EventSource !== 'undefined') {
    es = new EventSource(
      endpointRegistry.resolveApiUrl(`/api/watch-party/${encodeURIComponent(clean)}/events?${qs}`)
    );

    es.onopen = () => {
      sseHealthy = true;
    };

    es.addEventListener('state', (e) => {
      sseHealthy = true;
      try {
        const snapshot = JSON.parse((e as MessageEvent).data) as WatchPartyRoomSnapshot;
        lastPolledUpdatedAt = snapshot.updatedAt || Date.now();
        params.onState(snapshot);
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
      sseHealthy = false;
      params.onError?.();
    };
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`stardusty-wp-${clean}`);
      channel.onmessage = (event) => {
        const data = event.data as { type?: string; snapshot?: WatchPartyRoomSnapshot } | null;
        if (data?.type === 'snapshot' && data.snapshot) {
          lastPolledUpdatedAt = Math.max(lastPolledUpdatedAt, data.snapshot.updatedAt || 0);
          params.onState(data.snapshot);
        }
      };
    }
  } catch {
    channel = null;
  }

  // Adaptive background HTTP poll ensures playback, voice notes & chat still sync even if Cloudflare buffers SSE
  const pollTimer = window.setInterval(async () => {
    if (closed) return;
    if (sseHealthy && document.visibilityState === 'hidden') return;
    try {
      const snapshot = await fetchWatchPartyRoom(clean);
      if (!snapshot || closed) return;
      if (snapshot.updatedAt > lastPolledUpdatedAt || !sseHealthy) {
        lastPolledUpdatedAt = snapshot.updatedAt || Date.now();
        params.onState(snapshot);
      }
    } catch {
      // transient poll hiccup; ignore
    }
  }, 2400);

  return () => {
    closed = true;
    window.clearInterval(pollTimer);
    if (es) es.close();
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore close error
      }
    }
  };
}
