import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDefaultEpisodeSkipSegments, getActiveSkipPrompt } from './skipSegments';

test('buildDefaultEpisodeSkipSegments and getActiveSkipPrompt detect intro and outro windows', () => {
  const segs = buildDefaultEpisodeSkipSegments(2700, 'tv');
  assert.ok(segs.intro);
  assert.ok(segs.outro);

  const intro = getActiveSkipPrompt(12, 2700, segs);
  assert.equal(intro?.kind, 'intro');
  assert.equal(intro?.label, 'Skip Intro');

  assert.equal(getActiveSkipPrompt(600, 2700, segs), null);

  const outro = getActiveSkipPrompt(2620, 2700, segs);
  assert.equal(outro?.kind, 'outro');
  assert.equal(outro?.label, 'Skip Outro');
});

test('movies only offer Skip Outro during final end credits', () => {
  const segs = buildDefaultEpisodeSkipSegments(7200, 'movie');
  assert.equal(segs.intro, null);
  assert.ok(segs.outro);
  assert.equal(getActiveSkipPrompt(30, 7200, segs), null);
  assert.equal(getActiveSkipPrompt(7100, 7200, segs)?.kind, 'outro');
});
