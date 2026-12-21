import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeShiftedCueTimes,
  convertSrtToVtt,
  deriveSubtitleMetadata,
  findPreferredSubtitleIndex,
  formatSubtitleOffsetLabel,
  isSupportedSubtitleFilename,
  normalizeVttText,
  parseSubtitleFileContent
} from './subtitleLoader';

test('isSupportedSubtitleFilename accepts .srt and .vtt regardless of case', () => {
  assert.equal(isSupportedSubtitleFilename('movie.srt'), true);
  assert.equal(isSupportedSubtitleFilename('Episode.01.VTT'), true);
  assert.equal(isSupportedSubtitleFilename('captions.ass'), false);
  assert.equal(isSupportedSubtitleFilename('script.js'), false);
});

test('convertSrtToVtt transforms comma timestamps and strips sequence indices cleanly', () => {
  const srt = `\uFEFF1\r\n00:00:01,500 --> 00:00:04,200\r\nHello world!\r\n\r\n2\r\n00:01:05,000 --> 00:01:08,50\r\nLine two\r\nLine three`;
  const vtt = convertSrtToVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n'));
  assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.200\nHello world!'));
  assert.ok(vtt.includes('00:01:05.000 --> 00:01:08.500\nLine two\nLine three'));
  assert.equal(/\n1\n/.test(vtt), false);
});

test('convertSrtToVtt throws readable error on empty or invalid subtitle input', () => {
  assert.throws(() => convertSrtToVtt('   '), /empty/i);
  assert.throws(() => convertSrtToVtt('plain text without timestamps'), /timestamps/i);
});

test('normalizeVttText preserves valid WebVTT and prepends WEBVTT header when missing', () => {
  const alreadyValid = normalizeVttText('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHi');
  assert.ok(alreadyValid.startsWith('WEBVTT\n'));

  const cueOnly = normalizeVttText('00:00:01.000 --> 00:00:03.000\nHi');
  assert.ok(cueOnly.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.000'));
});

test('deriveSubtitleMetadata and parseSubtitleFileContent detect language hints', () => {
  const meta = deriveSubtitleMetadata('Dune.Part.Two.2024.en.srt');
  assert.equal(meta.lang, 'en');
  assert.equal(meta.label, 'Dune.Part.Two.2024.en (SRT)');

  const parsed = parseSubtitleFileContent(
    'subs.srt',
    '1\n00:00:02,000 --> 00:00:05,000\nTest subtitle'
  );
  assert.ok(parsed.vttContent.includes('00:00:02.000 --> 00:00:05.000'));
});

test('findPreferredSubtitleIndex matches English, Hindi, Spanish, and Off cleanly', () => {
  const tracks = [
    { index: 0, label: 'Spanish (Latin America)', language: 'es-419' },
    { index: 1, label: 'English (CC)', language: 'en' },
    { index: 2, label: 'Hindi', language: 'hi' }
  ];
  assert.equal(findPreferredSubtitleIndex(tracks, 'Off'), -1);
  assert.equal(findPreferredSubtitleIndex(tracks, 'English'), 1);
  assert.equal(findPreferredSubtitleIndex(tracks, 'Hindi'), 2);
  assert.equal(findPreferredSubtitleIndex(tracks, 'Spanish'), 0);
  assert.equal(findPreferredSubtitleIndex(tracks, 'Arabic'), -1);
});

test('computeShiftedCueTimes shifts cue timestamps and clamps to valid playback bounds', () => {
  assert.deepEqual(computeShiftedCueTimes(10, 13, 1.5), { startTime: 11.5, endTime: 14.5 });
  assert.deepEqual(computeShiftedCueTimes(1, 3, -5), { startTime: 0, endTime: 0.05 });
  assert.deepEqual(computeShiftedCueTimes(98, 100, 5, 100), { startTime: 98, endTime: 100 });
  assert.deepEqual(computeShiftedCueTimes(95, 99, 3, 100), { startTime: 98, endTime: 100 });
});

test('formatSubtitleOffsetLabel formats zero, positive, and negative offsets consistently', () => {
  assert.equal(formatSubtitleOffsetLabel(0), '0.0s');
  assert.equal(formatSubtitleOffsetLabel(-0.001), '0.0s');
  assert.equal(formatSubtitleOffsetLabel(1.5), '+1.5s');
  assert.equal(formatSubtitleOffsetLabel(-0.5), '-0.5s');
});

