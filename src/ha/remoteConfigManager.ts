import { getEndpointConfig, setEndpointConfig } from './endpointRegistry';
import type { RemoteConfig } from './types';

const CONFIG_KEY = 'flix_ha_remote_config';
const nativeFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;
const ACTIVE_NODE_KEY = 'flix_ha_active_node';
const DB_NAME = 'flix-ha';
const DB_STORE = 'remote-config';

function validateConfig(value: unknown): value is RemoteConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<RemoteConfig>;
  return typeof config.version === 'string'
    && typeof config.primary_web === 'string'
    && Array.isArray(config.backup_webs)
    && typeof config.primary_api === 'string'
    && Array.isArray(config.backup_apis)
    && Array.isArray(config.config_mirrors)
    && typeof config.force_redirect_web === 'boolean';
}

function persistLocal(config: RemoteConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ config, savedAt: Date.now() }));
  } catch {}
}

async function persistIndexedDb(config: RemoteConfig): Promise<void> {
  if (!('indexedDB' in window)) return;
  await new Promise<void>((resolve) => {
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
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); resolve(); };
    };
  });
}

async function readIndexedDb(): Promise<RemoteConfig | null> {
  if (!('indexedDB' in window)) return null;
  return await new Promise<RemoteConfig | null>((resolve) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onerror = () => resolve(null);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      const getRequest = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(CONFIG_KEY);
      getRequest.onsuccess = () => { db.close(); resolve(validateConfig(getRequest.result) ? getRequest.result : null); };
      getRequest.onerror = () => { db.close(); resolve(null); };
    };
  });
}

export function readCachedConfig(): RemoteConfig | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null') as { config?: unknown; savedAt?: number } | null;
    if (validateConfig(raw?.config)) {
      const ttl = raw?.config.cache_ttl_seconds || 300;
      if (!raw.savedAt || Date.now() - raw.savedAt <= ttl * 1000) return raw.config;
    }
  } catch {}
  return null;
}

export function invalidateDeadNode(node: string): void {
  const config = getEndpointConfig();
  const next = {
    ...config,
    primary_api: config.primary_api === node ? (config.backup_apis[0] || node) : config.primary_api,
    backup_apis: config.backup_apis.filter((value) => value !== node),
  };
  setEndpointConfig(next);
  persistLocal(next);
  void persistIndexedDb(next);
  try { localStorage.removeItem(ACTIVE_NODE_KEY); } catch {}
}

export async function loadRemoteConfig(): Promise<RemoteConfig> {
  const cached = readCachedConfig();
  if (cached) setEndpointConfig(cached);
  else {
    const indexed = await readIndexedDb();
    if (indexed) setEndpointConfig(indexed);
  }

  const base = getEndpointConfig();
  const mirrors = base.config_mirrors.length > 0
    ? base.config_mirrors
    : ['/remote-config.json', '/api/remote-config'];

  for (const mirror of mirrors) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
    const response = await nativeFetch(mirror, { cache: 'no-cache', signal: controller.signal });
      if (!response.ok) continue;
      const value: unknown = await response.json();
      if (!validateConfig(value)) continue;
      const normalized: RemoteConfig = {
        ...value,
        primary_web: value.primary_web || window.location.origin,
        primary_api: value.primary_api || window.location.origin,
        timeout_ms: 3000,
        cache_ttl_seconds: value.cache_ttl_seconds || 300,
      };
      setEndpointConfig(normalized);
      persistLocal(normalized);
      await persistIndexedDb(normalized);
      try { localStorage.setItem(ACTIVE_NODE_KEY, normalized.primary_api); } catch {}
      return normalized;
    } catch {
      // Try the next independent mirror.
    } finally {
      clearTimeout(timer);
    }
  }
  return getEndpointConfig();
}
