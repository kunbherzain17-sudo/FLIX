import {
  buildDefaultRemoteConfig,
  endpointRegistry,
  getBrowserOrigin,
  getEndpointConfig,
  normalizeOrigin,
  setEndpointConfig,
} from './endpointRegistry';
import type { RemoteConfig } from './types';

const CONFIG_KEY = 'flix_ha_remote_config';
const ACTIVE_NODE_KEY = 'flix_ha_active_node';
const DB_NAME = 'flix-ha';
const DB_STORE = 'remote-config';
const nativeFetch: typeof fetch =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : fetch;

function validateConfig(value: unknown): value is RemoteConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<RemoteConfig>;
  return (
    typeof config.version === 'string' &&
    typeof config.primary_web === 'string' &&
    Array.isArray(config.backup_webs) &&
    typeof config.primary_api === 'string' &&
    Array.isArray(config.backup_apis) &&
    Array.isArray(config.config_mirrors) &&
    typeof config.force_redirect_web === 'boolean'
  );
}

function persistLocal(config: RemoteConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ config, savedAt: Date.now() }));
  } catch {
    // Ignore storage errors
  }
}

async function persistIndexedDb(config: RemoteConfig): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      request.onerror = () => resolve();
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(DB_STORE, 'readwrite');
        transaction.objectStore(DB_STORE).put(config, CONFIG_KEY);
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => {
          db.close();
          resolve();
        };
      };
    } catch {
      resolve();
    }
  });
}

async function readIndexedDb(): Promise<RemoteConfig | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  return await new Promise<RemoteConfig | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onerror = () => resolve(null);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        const getRequest = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(CONFIG_KEY);
        getRequest.onsuccess = () => {
          db.close();
          resolve(validateConfig(getRequest.result) ? getRequest.result : null);
        };
        getRequest.onerror = () => {
          db.close();
          resolve(null);
        };
      };
    } catch {
      resolve(null);
    }
  });
}

export function readCachedConfig(): RemoteConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null') as {
      config?: unknown;
      savedAt?: number;
    } | null;
    if (validateConfig(raw?.config)) {
      const ttl = Number(raw?.config.cache_ttl_seconds) || 300;
      if (!raw?.savedAt || Date.now() - raw.savedAt <= ttl * 1000) {
        return raw.config;
      }
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

export function invalidateDeadNode(node: string): void {
  const origin = normalizeOrigin(node);
  if (!origin) return;
  endpointRegistry.markNodeFailed(origin);
  const current = getEndpointConfig();
  persistLocal(current);
  void persistIndexedDb(current);
  try {
    if (typeof localStorage !== 'undefined') {
      const active = endpointRegistry.getActiveApiBase();
      if (active) localStorage.setItem(ACTIVE_NODE_KEY, active);
      else localStorage.removeItem(ACTIVE_NODE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

async function fetchConfigMirror(mirrorUrl: string, timeoutMs: number): Promise<RemoteConfig> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await nativeFetch(mirrorUrl, {
      cache: 'no-cache',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Config mirror HTTP ${response.status}`);
    }
    const value: unknown = await response.json();
    if (!validateConfig(value)) {
      throw new Error('Invalid remote-config payload');
    }
    const browserOrigin = getBrowserOrigin();
    return {
      ...value,
      primary_web: normalizeOrigin(value.primary_web) || browserOrigin,
      primary_api: normalizeOrigin(value.primary_api) || browserOrigin,
      timeout_ms: Math.min(3000, Math.max(250, Number(value.timeout_ms) || 3000)),
      cache_ttl_seconds: Math.max(15, Number(value.cache_ttl_seconds) || 300),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function loadRemoteConfig(): Promise<RemoteConfig> {
  const cached = readCachedConfig();
  if (cached) {
    setEndpointConfig(cached);
  } else {
    const indexed = await readIndexedDb();
    if (indexed) {
      setEndpointConfig(indexed);
    }
  }

  const base = getEndpointConfig();
  const defaults = buildDefaultRemoteConfig();
  const mirrors = Array.from(
    new Set([
      ...(base.config_mirrors.length > 0 ? base.config_mirrors : defaults.config_mirrors),
      ...defaults.config_mirrors,
    ])
  );

  const timeoutMs = endpointRegistry.getTimeoutMs();

  try {
    // Race all independent config mirrors in parallel so a dead primary mirror resolves within 3s.
    const resolved = await Promise.any(
      mirrors.map((mirror) => fetchConfigMirror(mirror, timeoutMs))
    );
    const applied = setEndpointConfig(resolved);
    persistLocal(applied);
    void persistIndexedDb(applied);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACTIVE_NODE_KEY, endpointRegistry.getActiveApiBase());
      }
    } catch {
      // Ignore storage error
    }
    return applied;
  } catch {
    return getEndpointConfig();
  }
}
