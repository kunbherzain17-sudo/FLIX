import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendPartyMessageIdempotent,
  buildPartyInviteUrl,
  formatVoiceDuration,
  isValidWatchPartyAudioDataUrl,
  normalizePartyRoomCode,
  parsePartyCodeFromSearch,
  shouldApplyRemoteSeek
} from './watchParty';

test('normalizePartyRoomCode strips invalid chars and uppercases', () => {
  assert.equal(normalizePartyRoomCode('ab-12!cd'), 'AB12CD');
  assert.equal(normalizePartyRoomCode('  xy9z  '), 'XY9Z');
});

test('parsePartyCodeFromSearch extracts ?party=ROOM cleanly', () => {
  assert.equal(parsePartyCodeFromSearch('?party=k7m9p2&foo=1'), 'K7M9P2');
  assert.equal(parsePartyCodeFromSearch('?party=x'), null);
  assert.equal(parsePartyCodeFromSearch(''), null);
});

test('buildPartyInviteUrl creates clean shareable room link', () => {
  assert.equal(buildPartyInviteUrl('https://stardusty.net/', 'abc123'), 'https://stardusty.net/?party=ABC123');
});

test('shouldApplyRemoteSeek avoids micro jitter and corrects real drift', () => {
  assert.equal(shouldApplyRemoteSeek(120.0, 121.4, 2.2), false);
  assert.equal(shouldApplyRemoteSeek(120.0, 123.5, 2.2), true);
  assert.equal(shouldApplyRemoteSeek(120.0, 115.0, 2.2), true);
  assert.equal(shouldApplyRemoteSeek(10, -2, 2.2), false);
});

test('appendPartyMessageIdempotent prevents duplicate text and voice messages on reconnect', () => {
  const m1 = { id: 'm1', senderId: 'u1', senderName: 'Ali', text: 'Hey!', kind: 'text' as const, createdAt: 1 };
  const m2 = {
    id: 'v1',
    senderId: 'u2',
    senderName: 'Sara',
    text: 'Voice message',
    kind: 'voice' as const,
    audioDataUrl: 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////',
    audioDurationSec: 4,
    createdAt: 2
  };
  const once = appendPartyMessageIdempotent([m1], m2);
  assert.equal(once.length, 2);
  const twice = appendPartyMessageIdempotent(once, m2);
  assert.equal(twice.length, 2);
});

test('isValidWatchPartyAudioDataUrl validates safe audio data URLs only', () => {
  assert.equal(
    isValidWatchPartyAudioDataUrl('data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibQ=='),
    true
  );
  assert.equal(isValidWatchPartyAudioDataUrl('data:audio/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yAAAAIGZ0eXA='), true);
  assert.equal(isValidWatchPartyAudioDataUrl('https://evil.example/a.mp3'), false);
  assert.equal(isValidWatchPartyAudioDataUrl('data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4='), false);
});

test('formatVoiceDuration formats voice lengths cleanly', () => {
  assert.equal(formatVoiceDuration(0), '0:01');
  assert.equal(formatVoiceDuration(5.4), '0:05');
  assert.equal(formatVoiceDuration(65), '1:05');
});
