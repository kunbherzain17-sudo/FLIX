import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deduplicateDubTracks,
  canonicalizeDubLanguage,
  buildGenuineDetailAudioOptions,
  DubTrackCandidate,
  SUPPORTED_DUB_LANGUAGES
} from './dubDeduplicator';

test('canonicalizeDubLanguage maps language aliases to a single canonical code', () => {
  assert.equal(canonicalizeDubLanguage('eng', 'English').code, 'en');
  assert.equal(canonicalizeDubLanguage('en-US', 'English (US)').code, 'en');
  assert.equal(canonicalizeDubLanguage('hin', 'Hindi').code, 'hi');
  assert.equal(canonicalizeDubLanguage('kor', 'Korean').code, 'ko');
  assert.equal(canonicalizeDubLanguage('ckb', 'Sorani Kurdish').code, 'ku');
  assert.equal(canonicalizeDubLanguage('kur', 'Kurdish').code, 'ku');
  assert.equal(canonicalizeDubLanguage('ben', 'Bangla').code, 'bn');
  assert.equal(canonicalizeDubLanguage('tha', 'Thai').code, 'th');
  assert.equal(canonicalizeDubLanguage('vie', 'Vietnamese').code, 'vi');
  assert.equal(canonicalizeDubLanguage('kan', 'Kannada').code, 'kn');
  assert.equal(canonicalizeDubLanguage('mal', 'Malayalam').code, 'ml');
  assert.equal(canonicalizeDubLanguage('pan', 'Punjabi').code, 'pa');
  assert.equal(canonicalizeDubLanguage('urd', 'Urdu').code, 'ur');
  assert.equal(canonicalizeDubLanguage('cmn', 'Mandarin Chinese').code, 'zh');
  assert.equal(canonicalizeDubLanguage('ind', 'Bahasa Indonesia').code, 'id');
});

test('deduplicateDubTracks merges multiple English, Hindi, Kurdish, and Chinese dub entries into one per language', () => {
  const input: DubTrackCandidate[] = [
    {
      id: 'stream:en:primary',
      lang: 'en',
      languageName: 'English',
      label: 'English Dub / Stream',
      sourceType: 'provider-stream',
      streamUrl: '/api/hls-proxy?url=https://mirror1.com/master.m3u8',
      isOriginal: false
    },
    {
      id: 'hls-audio:0:0:eng',
      lang: 'eng',
      languageName: 'English',
      label: 'English · Track 1',
      sourceType: 'hls-audio',
      streamUrl: '/api/hls-proxy?url=https://mirror1.com/master.m3u8',
      audioTrackIndex: 0,
      isOriginal: true
    },
    {
      id: 'dub:vjej:en',
      lang: 'en-US',
      languageName: 'English',
      label: 'English (US)',
      sourceType: 'hls-dub',
      streamUrl: '/api/hls-proxy?url=https://mirror2.com/master.m3u8',
      isOriginal: false
    },
    {
      id: 'dub:dm:hi',
      lang: 'hin',
      languageName: 'Hindi',
      label: 'Hindi Dub',
      sourceType: 'hls-dub',
      streamUrl: '/api/hls-proxy?url=https://dm.example/hi.m3u8'
    },
    {
      id: 'dub:mp4:hi',
      lang: 'hi',
      languageName: 'Hindi',
      nativeName: 'हिन्दी',
      label: 'Hindi Archive',
      sourceType: 'mp4-dub',
      streamUrl: '/api/stream-proxy?url=https://arch.example/hi.mp4'
    },
    {
      id: 'dub:ku:sorani',
      lang: 'ckb',
      languageName: 'Sorani',
      label: 'Kurdish Sorani Dub',
      sourceType: 'provider-stream',
      streamUrl: '/api/hls-proxy?url=https://ku.example/1.m3u8'
    },
    {
      id: 'dub:ku:kur',
      lang: 'kur',
      languageName: 'Kurdish',
      label: 'Kurdish Dub',
      sourceType: 'mp4-dub',
      streamUrl: '/api/stream-proxy?url=https://ku.example/2.mp4'
    },
    {
      id: 'dub:zh:cmn',
      lang: 'cmn',
      languageName: 'Mandarin',
      label: 'Chinese Mandarin',
      sourceType: 'hls-dub',
      streamUrl: '/api/hls-proxy?url=https://zh.example/1.m3u8'
    }
  ];

  const deduped = deduplicateDubTracks(input);
  assert.equal(deduped.length, 4);
  assert.equal(deduped[0].lang, 'en');
  assert.equal(deduped[0].isOriginal, true);
  assert.equal(deduped[0].sourceType, 'hls-audio');
  assert.equal(deduped[1].lang, 'zh');
  assert.equal(deduped[2].lang, 'hi');
  assert.equal(deduped[2].nativeName, 'हिन्दी');
  assert.equal(deduped[2].sourceType, 'hls-dub');
  assert.equal(deduped[3].lang, 'ku');
  assert.equal(deduped[3].nativeName, 'Kurdî');
});

test('SUPPORTED_DUB_LANGUAGES supports 45+ global & regional languages cleanly', () => {
  assert.ok(SUPPORTED_DUB_LANGUAGES.length >= 45);
  assert.equal(canonicalizeDubLanguage('fas', 'Persian').code, 'fa');
  assert.equal(canonicalizeDubLanguage('pol', 'Polish').code, 'pl');
  assert.equal(canonicalizeDubLanguage('nld', 'Dutch').code, 'nl');
  assert.equal(canonicalizeDubLanguage('tgl', 'Filipino').code, 'tl');
  assert.equal(canonicalizeDubLanguage('pus', 'Pashto').code, 'ps');
  assert.equal(canonicalizeDubLanguage('guj', 'Gujarati').code, 'gu');
  assert.equal(canonicalizeDubLanguage('ukr', 'Ukrainian').code, 'uk');
  assert.equal(canonicalizeDubLanguage('swa', 'Swahili').code, 'sw');
});

test('buildGenuineDetailAudioOptions shows only verified tracks and falls back cleanly to original', () => {
  const emptyFallback = buildGenuineDetailAudioOptions([], 'ko');
  assert.deepEqual(emptyFallback, [
    {
      code: 'original',
      label: 'Korean (Original)',
      nativeName: '한국어',
      isOriginal: true
    }
  ]);

  const unplayableOnly = buildGenuineDetailAudioOptions(
    [
      {
        id: 'fake-no-url',
        lang: 'ml',
        languageName: 'Malayalam',
        label: 'Malayalam',
        sourceType: 'hls-dub'
      }
    ],
    'en'
  );
  assert.equal(unplayableOnly.length, 1);
  assert.equal(unplayableOnly[0].code, 'original');
  assert.equal(unplayableOnly[0].label, 'English (Original)');

  const genuine = buildGenuineDetailAudioOptions(
    [
      {
        id: 'orig:eng',
        lang: 'eng',
        languageName: 'English',
        label: 'English',
        sourceType: 'hls-audio',
        audioTrackIndex: 0,
        isOriginal: true
      },
      {
        id: 'dub:hin',
        lang: 'hin',
        languageName: 'Hindi',
        label: 'Hindi Dub',
        sourceType: 'hls-dub',
        streamUrl: '/api/hls-proxy?url=https://example.com/hi.m3u8'
      },
      {
        id: 'dub:hi-dup',
        lang: 'hi',
        languageName: 'Hindi',
        label: 'Hindi Duplicate',
        sourceType: 'mp4-dub',
        streamUrl: '/api/stream-proxy?url=https://example.com/hi.mp4'
      }
    ],
    'en'
  );
  assert.equal(genuine.length, 2);
  assert.equal(genuine[0].code, 'original');
  assert.equal(genuine[0].label, 'English (Original)');
  assert.equal(genuine[1].code, 'hi');
  assert.equal(genuine[1].label, 'Hindi');
});

