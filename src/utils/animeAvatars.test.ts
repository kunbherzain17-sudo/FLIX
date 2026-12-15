import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ANIME_AVATARS, isAnimeAvatarId, resolveAnimeAvatar } from './animeAvatars';

test('provides exactly 7 unique straight-on front-profile anime character avatars', () => {
  assert.equal(ANIME_AVATARS.length, 7);
  const ids = new Set(ANIME_AVATARS.map((a) => a.id));
  assert.equal(ids.size, 7);
  for (const avatar of ANIME_AVATARS) {
    assert.equal(avatar.orientation, 'front-profile');
  }
});

test('covers both aggressive fighters and varied personalities', () => {
  const aggressiveCount = ANIME_AVATARS.filter((a) => a.attitude === 'aggressive').length;
  const nonAggressiveAttitudes = new Set(
    ANIME_AVATARS.filter((a) => a.attitude !== 'aggressive').map((a) => a.attitude)
  );
  assert.ok(aggressiveCount >= 2 && aggressiveCount <= 4);
  assert.ok(nonAggressiveAttitudes.size >= 3);
});

test('all 7 avatar assets exist in public/avatars', () => {
  for (const avatar of ANIME_AVATARS) {
    const filePath = path.join(process.cwd(), 'public', avatar.src.replace(/^\//, ''));
    assert.equal(fs.existsSync(filePath), true, `Missing avatar file: ${filePath}`);
    assert.ok(fs.statSync(filePath).size > 5000, `Avatar file too small: ${filePath}`);
  }
});

test('resolveAnimeAvatar handles valid IDs and safely falls back for removed IDs', () => {
  assert.equal(resolveAnimeAvatar('berserker').label, 'Berserker');
  assert.equal(resolveAnimeAvatar('empress').label, 'Empress');
  assert.equal(resolveAnimeAvatar('knight').id, 'cyber');
  assert.equal(resolveAnimeAvatar(null).id, 'cyber');
  assert.equal(isAnimeAvatarId('chill'), true);
  assert.equal(isAnimeAvatarId('sorceress'), false);
});
