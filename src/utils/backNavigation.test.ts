import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BackNavSnapshot,
  getActiveBackLayers,
  getTopmostBackLayer
} from './backNavigation';

function makeSnapshot(overrides: Partial<BackNavSnapshot> = {}): BackNavSnapshot {
  return {
    showEroticGate: false,
    isConfirmingClearContinue: false,
    hasShareTarget: false,
    isReportOpen: false,
    hasPlayer: false,
    hasTrailer: false,
    hasDetail: false,
    isAiMoodOpen: false,
    isPickOneOpen: false,
    isProfilesOpen: false,
    isSettingsOpen: false,
    isOttModalOpen: false,
    isSearchOpen: false,
    hasOttPlatformFilter: false,
    showAllContinueWatching: false,
    activeTab: 'home',
    ...overrides
  };
}

test('getActiveBackLayers returns empty stack at home root and pushes one layer per open view', () => {
  assert.deepEqual(getActiveBackLayers(makeSnapshot()), []);
  assert.equal(getTopmostBackLayer(makeSnapshot()), null);

  const stack = getActiveBackLayers(
    makeSnapshot({
      activeTab: '4k',
      hasDetail: true,
      hasPlayer: true
    })
  );
  assert.deepEqual(stack, ['tab', 'detail', 'player']);
  assert.equal(getTopmostBackLayer(makeSnapshot({ activeTab: '4k', hasDetail: true, hasPlayer: true })), 'player');
});

test('getTopmostBackLayer closes overlays before returning from search or non-home tab', () => {
  assert.equal(
    getTopmostBackLayer(makeSnapshot({ activeTab: 'movies', isSearchOpen: true, isSettingsOpen: true })),
    'settings'
  );
  assert.equal(
    getTopmostBackLayer(makeSnapshot({ activeTab: 'movies', isSearchOpen: true })),
    'search'
  );
  assert.equal(getTopmostBackLayer(makeSnapshot({ activeTab: 'movies' })), 'tab');
});
