import React from 'react';

export const CHUNK_RELOAD_STORAGE_KEY = 'stardusty_last_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isDynamicImportError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown })?.message ?? error ?? '');
  return (
    /failed to fetch dynamically imported module/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /importing a module script failed/i.test(message) ||
    /loading chunk \S+ failed/i.test(message) ||
    /ChunkLoadError/i.test(message)
  );
}

export function shouldReloadForChunkError(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  now: number = Date.now(),
  cooldownMs: number = CHUNK_RELOAD_COOLDOWN_MS
): boolean {
  const store =
    storage !== undefined
      ? storage
      : (() => {
          try {
            return typeof window !== 'undefined' ? window.sessionStorage : null;
          } catch {
            return null;
          }
        })();

  if (!store) return false;
  try {
    const raw = store.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReloadAt = raw ? Number(raw) : 0;
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && now - lastReloadAt < cooldownMs) {
      return false;
    }
    store.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function triggerGuardedChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  if (!shouldReloadForChunkError()) return false;
  try {
    if ('caches' in window) {
      void window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith('stardusty-shell-'))
              .map((k) => window.caches.delete(k))
          )
        )
        .finally(() => {
          window.location.reload();
        });
      return true;
    }
  } catch {
    // fall through to direct reload
  }
  window.location.reload();
  return true;
}

export async function importWithRetry<T>(
  loader: () => Promise<T>,
  options?: { retryDelayMs?: number; onStaleChunk?: () => boolean }
): Promise<T> {
  try {
    return await loader();
  } catch (firstError) {
    if (!isDynamicImportError(firstError)) {
      throw firstError;
    }
    const delay = options?.retryDelayMs ?? 180;
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    try {
      return await loader();
    } catch (secondError) {
      if (isDynamicImportError(secondError)) {
        const reloadHandler = options?.onStaleChunk ?? triggerGuardedChunkReload;
        reloadHandler();
      }
      throw secondError;
    }
  }
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() => importWithRetry(loader));
}
