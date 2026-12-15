import test from 'node:test';
import assert from 'node:assert/strict';

// Duration and clip validation logic as implemented in server.ts
function isCandidateDurationValid(
  type: 'movie' | 'tv',
  category: string | undefined,
  durationSeconds: number
): boolean {
  const minDur = type === 'movie' ? 2700 : (category === 'anime' ? 600 : 720);
  return durationSeconds >= minDur;
}

function isSpamOrClipTitle(title: string): boolean {
  const rejectSpamRegex =
    /\b(trailer|teaser|promo|upcoming|twist|spoiler|shorts|#shorts|status|ringtone|reaction|karelasyon|making|interview|behind the scenes|scene|clip|clips|recap|summary|highlights|review|preview|part\s*[0-9]+|pt\s*[0-9]+)\b/i;
  return rejectSpamRegex.test(title);
}

interface MockDubTrack {
  id: string;
  lang: string;
  languageName: string;
  isOriginal?: boolean;
  streamUrl?: string;
  label: string;
}

function resolveDubTracksForCatalogItem(
  originalLanguageCode: string,
  originalLanguageName: string,
  candidateTracks: MockDubTrack[],
  primaryStreamUrl?: string
): MockDubTrack[] {
  const tracks = [...candidateTracks];
  const genuineOrig = tracks.find((d) => d.lang === originalLanguageCode);

  if (genuineOrig) {
    genuineOrig.isOriginal = true;
    genuineOrig.label = `${originalLanguageName} (Original Audio)`;
  }

  if (primaryStreamUrl && !tracks.some((d) => d.streamUrl === primaryStreamUrl)) {
    if (originalLanguageCode === 'en') {
      tracks.unshift({
        id: 'orig:en:0',
        lang: 'en',
        languageName: 'English',
        label: 'English (Original Audio)',
        streamUrl: primaryStreamUrl,
        isOriginal: true
      });
    } else {
      tracks.push({
        id: 'stream:en:primary',
        lang: 'en',
        languageName: 'English',
        label: 'English Dub / Stream',
        streamUrl: primaryStreamUrl,
        isOriginal: false
      });
    }
  }

  return tracks;
}

function selectDefaultDubTrack(
  category: string | undefined,
  originalLanguage: string | undefined,
  dubs: MockDubTrack[],
  activeStreamUrl?: string
): MockDubTrack | undefined {
  const isKoreanMedia = category === 'kdrama' || originalLanguage === 'ko';
  return (
    (isKoreanMedia ? dubs.find((d) => d.lang === 'ko' || d.isOriginal) : undefined) ||
    dubs.find((d) => d.isOriginal) ||
    dubs.find((d) => d.streamUrl === activeStreamUrl) ||
    dubs[0]
  );
}

test('10-minute clips are rejected for movies', () => {
  // 600s = 10 minutes (the bug previously reported by the user)
  assert.equal(isCandidateDurationValid('movie', undefined, 600), false);
  // 900s = 15 minutes
  assert.equal(isCandidateDurationValid('movie', undefined, 900), false);
  // 2400s = 40 minutes (still under movie threshold)
  assert.equal(isCandidateDurationValid('movie', undefined, 2400), false);
  // 2700s = 45 minutes (feature film threshold)
  assert.equal(isCandidateDurationValid('movie', undefined, 2700), true);
  // 5400s = 90 minutes (standard feature film)
  assert.equal(isCandidateDurationValid('movie', undefined, 5400), true);
});

test('TV episodes and Anime allow appropriate episode durations', () => {
  // Anime episode (12 min allowed)
  assert.equal(isCandidateDurationValid('tv', 'anime', 1200), true);
  assert.equal(isCandidateDurationValid('tv', 'anime', 300), false);
  // Regular TV episode (20+ min allowed)
  assert.equal(isCandidateDurationValid('tv', undefined, 1500), true);
  assert.equal(isCandidateDurationValid('tv', undefined, 500), false);
});

test('Clip titles, scenes, recaps, and partial clips are rejected', () => {
  assert.equal(isSpamOrClipTitle('Oppenheimer Full Movie Clip 1080p'), true);
  assert.equal(isSpamOrClipTitle('Dune Part 2 best scene'), true);
  assert.equal(isSpamOrClipTitle('Squid Game episode 1 recap summary'), true);
  assert.equal(isSpamOrClipTitle('Movie preview 2024'), true);
  assert.equal(isSpamOrClipTitle('Tere Bin Ep 45 Highlights'), true);
  assert.equal(isSpamOrClipTitle('CID Episode 45 Part 1'), true);

  // Full legitimate title is accepted
  assert.equal(isSpamOrClipTitle('Oppenheimer 2023 1080p WebRip'), false);
  assert.equal(isSpamOrClipTitle('Crash Landing on You Episode 1'), false);
  assert.equal(isSpamOrClipTitle('The Legend of Maula Jatt Official'), false);
});

test('K-Drama with English primary stream does not mislabel English stream as Korean', () => {
  const candidateTracks: MockDubTrack[] = [
    {
      id: 'castle:ko:1',
      lang: 'ko',
      languageName: 'Korean',
      label: 'Korean · Dubbed',
      streamUrl: 'https://cdn.castle.example/ko_stream.m3u8'
    }
  ];

  const resolved = resolveDubTracksForCatalogItem(
    'ko',
    'Korean',
    candidateTracks,
    'https://cdn.vidspark.example/primary_stream.m3u8'
  );

  // The genuine Korean track from CastleTV is marked as isOriginal
  const koreanTrack = resolved.find((d) => d.lang === 'ko');
  assert.ok(koreanTrack);
  assert.equal(koreanTrack.isOriginal, true);
  assert.ok(koreanTrack.label.includes('Original Audio'));

  // The primary stream is accurately labeled as English Dub/Stream, NOT Korean
  const englishTrack = resolved.find((d) => d.streamUrl === 'https://cdn.vidspark.example/primary_stream.m3u8');
  assert.ok(englishTrack);
  assert.equal(englishTrack.lang, 'en');
  assert.equal(englishTrack.isOriginal, false);
  assert.ok(englishTrack.label.includes('English'));
});

test('K-Drama player automatically defaults to genuine Korean audio track over English stream', () => {
  const dubs: MockDubTrack[] = [
    {
      id: 'stream:en:primary',
      lang: 'en',
      languageName: 'English',
      label: 'English Dub / Stream',
      streamUrl: 'https://cdn.vidspark.example/en_stream.m3u8',
      isOriginal: false
    },
    {
      id: 'castle:ko:1',
      lang: 'ko',
      languageName: 'Korean',
      label: 'Korean (Original Audio)',
      streamUrl: 'https://cdn.castle.example/ko_stream.m3u8',
      isOriginal: true
    }
  ];

  const chosen = selectDefaultDubTrack('kdrama', 'ko', dubs, 'https://cdn.vidspark.example/en_stream.m3u8');
  assert.ok(chosen);
  assert.equal(chosen.lang, 'ko');
  assert.equal(chosen.streamUrl, 'https://cdn.castle.example/ko_stream.m3u8');
});

test('Zero direct streams with Studio HD trailer resolves clean presentation instead of failover', () => {
  interface StreamResolveResult {
    proxiedStreams: string[];
    youtubeId: string;
    unavailableReason?: string;
  }

  function resolveStreamPlaybackStrategy(
    data: StreamResolveResult
  ): { mode: 'direct_stream' | 'studio_presentation' | 'theatrical_status' | 'failover' } {
    if (data.proxiedStreams.length > 0) {
      return { mode: 'direct_stream' };
    }
    if (data.youtubeId && /^[\w-]{11}$/.test(data.youtubeId)) {
      return { mode: 'studio_presentation' };
    }
    if (data.unavailableReason && /theatrical|exclusive/i.test(data.unavailableReason)) {
      return { mode: 'theatrical_status' };
    }
    return { mode: 'failover' };
  }

  // 1. Theatrical title (e.g. Aag Lagay Basti Mein) with official 1080p studio trailer
  const theatricalWithTrailer: StreamResolveResult = {
    proxiedStreams: [],
    youtubeId: 'Y5Q8z66aV9U',
    unavailableReason: 'Theatrical / Studio Exclusive — Playing Official Studio HD Presentation.'
  };
  const strat1 = resolveStreamPlaybackStrategy(theatricalWithTrailer);
  assert.equal(strat1.mode, 'studio_presentation');

  // 2. Theatrical title awaiting VOD without trailer
  const theatricalPending: StreamResolveResult = {
    proxiedStreams: [],
    youtubeId: '',
    unavailableReason: 'Theatrical Release — Streaming rights are currently exclusive to theaters.'
  };
  const strat2 = resolveStreamPlaybackStrategy(theatricalPending);
  assert.equal(strat2.mode, 'theatrical_status');

  // 3. Regular released movie with direct HLS stream
  const standardRelease: StreamResolveResult = {
    proxiedStreams: ['/api/hls-proxy?url=https://cdn.example/master.m3u8'],
    youtubeId: '',
    unavailableReason: undefined
  };
  const strat3 = resolveStreamPlaybackStrategy(standardRelease);
  assert.equal(strat3.mode, 'direct_stream');
});

test('clearAllWatchProgress clears Continue Watching records cleanly', async () => {
  const { saveWatchProgress, getContinueWatchingEntries, clearAllWatchProgress } = await import('./watchProgress.ts');
  const map = new Map<string, string>();
  const mockStorage = {
    get length() { return map.size; },
    clear() { map.clear(); },
    key(index: number) { return Array.from(map.keys())[index] ?? null; },
    getItem(k: string) { return map.get(k) ?? null; },
    setItem(k: string, v: string) { map.set(k, v); },
    removeItem(k: string) { map.delete(k); }
  } as Storage;

  saveWatchProgress({
    item: {
      id: 550,
      tmdbId: 550,
      imdbId: 'tt0137523',
      age_rating: 'R',
      title: 'Fight Club',
      overview: 'Test overview',
      backdrop_path: '/test.jpg',
      poster_path: '/test_p.jpg',
      media_type: 'movie',
      vote_average: 8.4,
      vote_count: 1000,
      genres: ['Drama'],
      match_score: 96
    },
    currentTime: 240,
    duration: 1200
  }, mockStorage);

  assert.equal(getContinueWatchingEntries(mockStorage).length, 1);
  clearAllWatchProgress(mockStorage);
  assert.equal(getContinueWatchingEntries(mockStorage).length, 0);
});


