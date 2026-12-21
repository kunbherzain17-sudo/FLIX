import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultEpisodeSkipSegments,
  getActiveSkipPrompt,
  parseSkipTimesPayload,
  shouldTriggerUpNextCountdown
} from './skipSegments';

test('non-anime TV episodes never guess an intro window and label unverified outro as Skip Credits', () => {
  const segs = buildDefaultEpisodeSkipSegments(2700, 'tv');
  assert.equal(segs.intro, null);
  assert.ok(segs.outro);
  assert.equal(segs.outro?.verified, false);
  assert.equal(segs.outro?.start, 2655);

  assert.equal(getActiveSkipPrompt(12, 2700, segs), null);
  assert.equal(getActiveSkipPrompt(600, 2700, segs), null);

  const outro = getActiveSkipPrompt(2670, 2700, segs);
  assert.equal(outro?.kind, 'outro');
  assert.equal(outro?.label, 'Skip Credits');
});

test('anime TV episodes include an intro window and shorter episodes use 30s credits window', () => {
  const animeSegs = buildDefaultEpisodeSkipSegments(1440, 'tv', { isAnime: true });
  assert.ok(animeSegs.intro);
  assert.equal(getActiveSkipPrompt(12, 1440, animeSegs)?.label, 'Skip Intro');
  assert.equal(animeSegs.outro?.start, 1440 - 85);

  const shortTvSegs = buildDefaultEpisodeSkipSegments(900, 'tv');
  assert.equal(shortTvSegs.intro, null);
  assert.equal(shortTvSegs.outro?.start, 870);

  assert.deepEqual(buildDefaultEpisodeSkipSegments(300, 'tv'), { intro: null, outro: null });
});

test('verified outro segments display Skip Outro label', () => {
  const verifiedSegs = {
    intro: { start: 10, end: 90, verified: true },
    outro: { start: 1350, end: 1435, verified: true }
  };
  assert.equal(getActiveSkipPrompt(1360, 1440, verifiedSegs)?.label, 'Skip Outro');
  assert.equal(getActiveSkipPrompt(25, 1440, verifiedSegs)?.label, 'Skip Intro');
});

test('movies only offer Skip Credits during final end credits', () => {
  const segs = buildDefaultEpisodeSkipSegments(7200, 'movie');
  assert.equal(segs.intro, null);
  assert.ok(segs.outro);
  assert.equal(getActiveSkipPrompt(30, 7200, segs), null);
  const prompt = getActiveSkipPrompt(7100, 7200, segs);
  assert.equal(prompt?.kind, 'outro');
  assert.equal(prompt?.label, 'Skip Credits');
});

test('shouldTriggerUpNextCountdown triggers in last 20s or verified outro capped to 60s and respects guards', () => {
  const base = {
    durationSec: 2700,
    segments: buildDefaultEpisodeSkipSegments(2700, 'tv'),
    hasNextEpisode: true,
    autoplayEnabled: true,
    alreadyCountdownActive: false,
    dismissedForEpisode: false
  };

  assert.equal(shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2675 }), false);
  assert.equal(shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2680 }), true);
  assert.equal(shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2699.7 }), false);

  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2685, dismissedForEpisode: true }),
    false
  );
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2685, alreadyCountdownActive: true }),
    false
  );
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2685, autoplayEnabled: false }),
    false
  );
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, currentTimeSec: 2685, hasNextEpisode: false }),
    false
  );
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, durationSec: 120, currentTimeSec: 110 }),
    false
  );

  const verifiedOutroSegs = {
    intro: null,
    outro: { start: 2600, end: 2700, verified: true }
  };
  // Capped to final 60s even when verified outro starts 100s before the end
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, segments: verifiedOutroSegs, currentTimeSec: 2620 }),
    false
  );
  assert.equal(
    shouldTriggerUpNextCountdown({ ...base, segments: verifiedOutroSegs, currentTimeSec: 2645 }),
    true
  );
});

test('parseSkipTimesPayload marks valid API intervals verified and rejects invalid entries', () => {
  assert.equal(parseSkipTimesPayload(null), null);
  assert.equal(parseSkipTimesPayload({ intro: null, outro: null }), null);
  assert.equal(parseSkipTimesPayload({ intro: { start: 80, end: 50 }, outro: null }), null);

  const parsed = parseSkipTimesPayload({
    intro: { start: 42, end: 118 },
    outro: { start: 2580, end: 2660 }
  });
  assert.deepEqual(parsed, {
    intro: { start: 42, end: 118, verified: true },
    outro: { start: 2580, end: 2660, verified: true }
  });
});


