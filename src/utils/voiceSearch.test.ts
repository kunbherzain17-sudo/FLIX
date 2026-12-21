import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanVoiceSearchTranscript,
  extractTranscriptFromRecognitionEvent,
  formatVoiceSearchError,
  getSpeechRecognitionConstructor,
  isVoiceSearchSupported
} from './voiceSearch';

test('cleanVoiceSearchTranscript trims whitespace and strips trailing dictation punctuation', () => {
  assert.equal(cleanVoiceSearchTranscript('  Inception.  '), 'Inception');
  assert.equal(cleanVoiceSearchTranscript('Spider-Man: Brand New Day?!'), 'Spider-Man: Brand New Day');
  assert.equal(cleanVoiceSearchTranscript('  queen   of   tears  ۔ '), 'queen of tears');
  assert.equal(cleanVoiceSearchTranscript(''), '');
});

test('extractTranscriptFromRecognitionEvent combines interim and final results cleanly', () => {
  const extracted = extractTranscriptFromRecognitionEvent({
    results: {
      length: 2,
      0: { isFinal: true, length: 1, 0: { transcript: 'Project Hail' } },
      1: { isFinal: false, length: 1, 0: { transcript: 'Mary.' } }
    }
  });
  assert.equal(extracted.transcript, 'Project Hail Mary');
  assert.equal(extracted.isFinal, true);
});

test('getSpeechRecognitionConstructor supports standard and webkit prefixes', () => {
  class MockSpeech {}
  class MockWebkitSpeech {}

  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: MockSpeech }), MockSpeech);
  assert.equal(getSpeechRecognitionConstructor({ webkitSpeechRecognition: MockWebkitSpeech }), MockWebkitSpeech);
  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(isVoiceSearchSupported({ webkitSpeechRecognition: MockWebkitSpeech }), true);
  assert.equal(isVoiceSearchSupported(null), false);
});

test('formatVoiceSearchError returns clear non-intrusive guidance', () => {
  assert.match(formatVoiceSearchError('not-allowed'), /permission denied/i);
  assert.match(formatVoiceSearchError('no-speech'), /No speech detected/i);
  assert.match(formatVoiceSearchError('audio-capture'), /No microphone/i);
  assert.equal(formatVoiceSearchError('aborted'), '');
});
