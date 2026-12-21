import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAYBACK_PREFERENCES,
  PLAYBACK_PREFS_STORAGE_KEY,
  STREAM_FAILOVER_CONFIG,
  clampSubtitleOffset,
  getStartupWatchdogMs,
  loadPlaybackPreferences,
  normalizeSubtitleBgStyle,
  normalizeSubtitleFontSize,
  savePlaybackPreferences
} from './playbackPreferences';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    }
  };
}

test('STREAM_FAILOVER_CONFIG and getStartupWatchdogMs enforce fast dead-mirror failover', () => {
  assert.equal(STREAM_FAILOVER_CONFIG.desktopStartupWatchdogMs, 9000);
  assert.equal(STREAM_FAILOVER_CONFIG.mobileStartupWatchdogMs, 12000);
  assert.equal(STREAM_FAILOVER_CONFIG.maxStallRecoveriesBeforeSwitch, 2);

  assert.equal(getStartupWatchdogMs({ isOffline: false, isMobileOrNativeHls: false }), 9000);
  assert.equal(getStartupWatchdogMs({ isOffline: false, isMobileOrNativeHls: true }), 12000);
  assert.equal(getStartupWatchdogMs({ isOffline: true, isMobileOrNativeHls: false }), 12000);
});

test('clampSubtitleOffset rounds to 0.5s increments and clamps to [-10, 10]', () => {
  assert.equal(clampSubtitleOffset(0), 0);
  assert.equal(clampSubtitleOffset(1.26), 1.5);
  assert.equal(clampSubtitleOffset(-0.74), -0.5);
  assert.equal(clampSubtitleOffset(14), 10);
  assert.equal(clampSubtitleOffset(-18), -10);
  assert.equal(clampSubtitleOffset(Number.NaN), 0);
});

test('normalizeSubtitleFontSize and normalizeSubtitleBgStyle fall back safely', () => {
  assert.equal(normalizeSubtitleFontSize('xl'), 'xl');
  assert.equal(normalizeSubtitleFontSize('huge'), 'md');
  assert.equal(normalizeSubtitleBgStyle('glass'), 'glass');
  assert.equal(normalizeSubtitleBgStyle('invalid'), 'solid');
});

test('loadPlaybackPreferences and savePlaybackPreferences persist sticky settings cleanly', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadPlaybackPreferences(storage), DEFAULT_PLAYBACK_PREFERENCES);

  const saved = savePlaybackPreferences(
    {
      preferredQualityHeight: 1080,
      preferredDubLang: 'ja',
      preferredSubtitleLang: 'off',
      subtitleOffsetSec: 1.5,
      subtitleFontSize: 'lg',
      subtitleBgStyle: 'shadow',
      userWantsSound: false
    },
    storage
  );
  assert.equal(saved.preferredQualityHeight, 1080);
  assert.equal(saved.preferredSubtitleLang, 'off');
  assert.equal(saved.userWantsSound, false);

  const reloaded = loadPlaybackPreferences(storage);
  assert.deepEqual(reloaded, saved);

  // Partial update preserves previous fields
  const updated = savePlaybackPreferences({ subtitleOffsetSec: -2 }, storage);
  assert.equal(updated.preferredQualityHeight, 1080);
  assert.equal(updated.preferredDubLang, 'ja');
  assert.equal(updated.subtitleOffsetSec, -2);
  assert.equal(updated.subtitleFontSize, 'lg');

  // Corrupt JSON falls back gracefully
  storage.setItem(PLAYBACK_PREFS_STORAGE_KEY, '{not-json');
  assert.deepEqual(loadPlaybackPreferences(storage), DEFAULT_PLAYBACK_PREFERENCES);
});
