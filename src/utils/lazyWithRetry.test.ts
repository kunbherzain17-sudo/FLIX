import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  importWithRetry,
  isDynamicImportError,
  shouldReloadForChunkError
} from './lazyWithRetry';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    }
  };
}

test('isDynamicImportError identifies stale Vite/ES module chunk failures only', () => {
  assert.equal(
    isDynamicImportError(
      new TypeError('Failed to fetch dynamically imported module: https://app/assets/SettingsModal-D7pmIies.js')
    ),
    true
  );
  assert.equal(isDynamicImportError('Importing a module script failed.'), true);
  assert.equal(isDynamicImportError('ChunkLoadError: Loading chunk 42 failed.'), true);
  assert.equal(isDynamicImportError(new Error('Network timeout')), false);
});

test('shouldReloadForChunkError allows one reload and prevents loops inside cooldown', () => {
  const store = createMemoryStorage();
  assert.equal(shouldReloadForChunkError(store, 1000, 15000), true);
  assert.equal(store.getItem(CHUNK_RELOAD_STORAGE_KEY), '1000');
  assert.equal(shouldReloadForChunkError(store, 5000, 15000), false);
  assert.equal(shouldReloadForChunkError(store, 16500, 15000), true);
});

test('importWithRetry retries transient dynamic import errors and invokes stale chunk handler only after failure', async () => {
  let attempts = 0;
  let reloaded = false;
  const recovered = await importWithRetry(
    async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new TypeError('Failed to fetch dynamically imported module: /assets/SettingsModal-abc.js');
      }
      return { default: 'ok' };
    },
    {
      retryDelayMs: 1,
      onStaleChunk: () => {
        reloaded = true;
        return true;
      }
    }
  );
  assert.deepEqual(recovered, { default: 'ok' });
  assert.equal(attempts, 2);
  assert.equal(reloaded, false);

  attempts = 0;
  await assert.rejects(
    () =>
      importWithRetry(
        async () => {
          attempts += 1;
          throw new TypeError('Failed to fetch dynamically imported module: /assets/SettingsModal-old.js');
        },
        {
          retryDelayMs: 1,
          onStaleChunk: () => {
            reloaded = true;
            return true;
          }
        }
      )
  );
  assert.equal(attempts, 2);
  assert.equal(reloaded, true);
});
