import type { NodeHealthSnapshot, RemoteConfig } from './types';

export const API_PATHS = {
  health: '/health',
  remoteConfig: '/remote-config.json',
  apiRemoteConfig: '/api/remote-config',
  hlsMinJs: '/api/hls.min.js',
  trailer: '/api/trailer',
  titleLogo: '/api/title-logo',
  catalogUpdates: '/api/catalog/updates',
  imageProxy: '/api/img',
  hlsMaster: '/api/hls-master',
  hlsProxy: '/api/hls-proxy',
  mp4Proxy: '/api/mp4-proxy',
  subtitlesVtt: '/api/subtitles.vtt',
  subtitles: '/api/subtitles',
  subtitleProxy: '/api/subtitle-proxy',
  dubLanguages: '/api/dub-languages',
  resolveDub: '/api/resolve-dub',
  resolveYoutube: '/api/resolve-youtube',
  resolveStream: '/api/resolve-stream',
  prewarmStream: '/api/prewarm-stream',
  embed: '/api/embed',
  search: '/api/search',
  skipSegments: '/api/skip-segments',
  report: '/api/report',
  reports: '/api/reports',
  watchParty: '/api/watch-party',
  referral: '/api/referral',
  referralRedeem: '/api/referral/redeem',
} as const;

export const EXTERNAL_METADATA_ENDPOINTS = {
  tmdbApiBases: ['https://api.themoviedb.org/3'] as readonly string[],
  cinemetaBases: ['https://v3-cinemeta.strem.io'] as readonly string[],
  tmdbImageBases: ['https://image.tmdb.org/t/p'] as readonly string[],
  youtubeEmbedOrigin: 'https://www.youtube-nocookie.com',
  fallbackMp4Mirrors: [
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  ] as readonly string[],
} as const;

const HEAVY_MEDIA_PREFIXES: readonly string[] = [
  API_PATHS.imageProxy,
  API_PATHS.hlsProxy,
  API_PATHS.hlsMaster,
  API_PATHS.mp4Proxy,
  API_PATHS.subtitleProxy,
  API_PATHS.subtitlesVtt,
  API_PATHS.hlsMinJs,
];

const APP_API_PREFIXES: readonly string[] = [
  '/api/',
  API_PATHS.remoteConfig,
  API_PATHS.health,
];

const DEFAULT_COOLDOWN_MS = 45_000;
const ACTIVE_NODE_STORAGE_KEY = 'flix_ha_active_node';

export function getBrowserOrigin(): string {
  if (typeof window !== 'undefined' && typeof window.location?.origin === 'string') {
    return normalizeOrigin(window.location.origin);
  }
  return '';
}

export function normalizeOrigin(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function joinEndpoint(base: string, path: string): string {
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  if (!base) return path.startsWith('/') ? path : `/${path}`;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function buildDefaultRemoteConfig(): RemoteConfig {
  const origin = getBrowserOrigin();
  const envMediaBase =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MEDIA_CDN_BASE
      ? normalizeOrigin(
          String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MEDIA_CDN_BASE)
        )
      : '';

  return {
    version: '1',
    primary_web: origin,
    backup_webs: [],
    primary_api: origin,
    backup_apis: [],
    config_mirrors: [API_PATHS.remoteConfig, API_PATHS.apiRemoteConfig],
    timeout_ms: 3000,
    cache_ttl_seconds: 300,
    force_redirect_web: false,
    maintenance_notice: null,
    ...(envMediaBase ? { media_cdn_base: envMediaBase } : {}),
  };
}

function readPersistedActiveNode(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return normalizeOrigin(localStorage.getItem(ACTIVE_NODE_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

function persistActiveNode(origin: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (origin) {
      localStorage.setItem(ACTIVE_NODE_STORAGE_KEY, origin);
    } else {
      localStorage.removeItem(ACTIVE_NODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/security errors
  }
}

function sanitizeConfig(input: RemoteConfig): RemoteConfig {
  const browserOrigin = getBrowserOrigin();
  const primaryWeb = normalizeOrigin(input.primary_web) || browserOrigin;
  const primaryApi = normalizeOrigin(input.primary_api) || browserOrigin;
  const backupWebs = Array.isArray(input.backup_webs)
    ? input.backup_webs.map(normalizeOrigin).filter((o): o is string => Boolean(o && o !== primaryWeb))
    : [];
  const backupApis = Array.isArray(input.backup_apis)
    ? input.backup_apis.map(normalizeOrigin).filter((o): o is string => Boolean(o && o !== primaryApi))
    : [];
  const configMirrors = Array.isArray(input.config_mirrors) && input.config_mirrors.length > 0
    ? input.config_mirrors.map((m) => String(m || '').trim()).filter(Boolean)
    : [API_PATHS.remoteConfig, API_PATHS.apiRemoteConfig];

  const mediaCdnBase = normalizeOrigin(input.media_cdn_base || '');

  return {
    version: String(input.version || '1'),
    primary_web: primaryWeb,
    backup_webs: Array.from(new Set(backupWebs)),
    primary_api: primaryApi,
    backup_apis: Array.from(new Set(backupApis)),
    config_mirrors: Array.from(new Set(configMirrors)),
    timeout_ms: Math.min(3000, Math.max(250, Number(input.timeout_ms) || 3000)),
    cache_ttl_seconds: Math.max(15, Number(input.cache_ttl_seconds) || 300),
    force_redirect_web: Boolean(input.force_redirect_web),
    maintenance_notice: typeof input.maintenance_notice === 'string' && input.maintenance_notice.trim()
      ? input.maintenance_notice.trim()
      : null,
    ...(mediaCdnBase ? { media_cdn_base: mediaCdnBase } : {}),
  };
}

class EndpointRegistry {
  private config: RemoteConfig = buildDefaultRemoteConfig();
  private activeApiBase: string = readPersistedActiveNode() || this.config.primary_api;
  private cooldownUntil = new Map<string, number>();
  private healthSnapshots = new Map<string, NodeHealthSnapshot>();
  private listeners = new Set<() => void>();

  getConfig(): RemoteConfig {
    return this.config;
  }

  applyConfig(next: RemoteConfig): RemoteConfig {
    const sanitized = sanitizeConfig(next);
    this.config = sanitized;

    const allKnownApis = this.getOrderedApiEndpointsRaw();
    if (!this.activeApiBase || !allKnownApis.includes(this.activeApiBase) || this.isNodeInCooldown(this.activeApiBase)) {
      const firstHealthy = allKnownApis.find((o) => !this.isNodeInCooldown(o));
      this.activeApiBase = firstHealthy || sanitized.primary_api || getBrowserOrigin();
      persistActiveNode(this.activeApiBase);
    }

    this.notify();
    return this.config;
  }

  private getOrderedApiEndpointsRaw(): string[] {
    const browserOrigin = getBrowserOrigin();
    const list = [
      this.config.primary_api,
      ...this.config.backup_apis,
      browserOrigin,
    ]
      .map(normalizeOrigin)
      .filter(Boolean);
    return Array.from(new Set(list));
  }

  getOrderedApiEndpoints(): string[] {
    const raw = this.getOrderedApiEndpointsRaw();
    const active = normalizeOrigin(this.activeApiBase);
    const ordered = active && raw.includes(active)
      ? [active, ...raw.filter((o) => o !== active)]
      : raw;

    const healthy = ordered.filter((o) => !this.isNodeInCooldown(o));
    const cooledDown = ordered.filter((o) => this.isNodeInCooldown(o));
    return [...healthy, ...cooledDown];
  }

  getOrderedWebOrigins(): string[] {
    const browserOrigin = getBrowserOrigin();
    const list = [
      this.config.primary_web,
      ...this.config.backup_webs,
      browserOrigin,
    ]
      .map(normalizeOrigin)
      .filter(Boolean);
    return Array.from(new Set(list));
  }

  getActiveApiBase(): string {
    const active = normalizeOrigin(this.activeApiBase);
    if (active && !this.isNodeInCooldown(active)) return active;
    const candidates = this.getOrderedApiEndpoints();
    return candidates[0] || this.config.primary_api || getBrowserOrigin();
  }

  setActiveApiBase(originOrUrl: string): void {
    const origin = normalizeOrigin(originOrUrl);
    if (!origin) return;
    if (this.activeApiBase !== origin) {
      this.activeApiBase = origin;
      persistActiveNode(origin);
      this.notify();
    }
  }

  getActiveWebOrigin(): string {
    return normalizeOrigin(this.config.primary_web) || getBrowserOrigin();
  }

  getMediaCdnBase(): string {
    const dedicated = normalizeOrigin(this.config.media_cdn_base || '');
    if (dedicated && !this.isNodeInCooldown(dedicated)) return dedicated;
    return this.getActiveApiBase() || getBrowserOrigin();
  }

  getTimeoutMs(): number {
    return Math.min(3000, Math.max(250, Number(this.config.timeout_ms) || 3000));
  }

  extractPath(urlOrPath: string): string {
    const raw = String(urlOrPath || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/')) return raw;
    try {
      const parsed = new URL(raw, getBrowserOrigin() || 'https://flix.invalid');
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return raw;
    }
  }

  isHeavyMediaPath(pathOrUrl: string): boolean {
    const extracted = this.extractPath(pathOrUrl);
    const pathname = extracted.split('?')[0].split('#')[0];
    return HEAVY_MEDIA_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  }

  isAppApiUrl(urlOrPath: string): boolean {
    const raw = String(urlOrPath || '').trim();
    if (!raw) return false;
    if (APP_API_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
      return true;
    }
    const origin = normalizeOrigin(raw);
    if (!origin) return false;
    const knownOrigins = new Set([
      ...this.getOrderedApiEndpointsRaw(),
      ...this.getOrderedWebOrigins(),
    ]);
    if (!knownOrigins.has(origin)) return false;
    const path = this.extractPath(raw);
    return APP_API_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  resolveApiUrl(pathOrUrl: string): string {
    const raw = String(pathOrUrl || '').trim();
    if (!raw) return raw;
    if (/^https?:\/\//i.test(raw)) {
      if (!this.isAppApiUrl(raw)) return raw;
      const origin = normalizeOrigin(raw);
      if (origin && !this.isNodeInCooldown(origin)) return raw;
      const path = this.extractPath(raw);
      const active = this.getActiveApiBase();
      return active ? joinEndpoint(active, path) : path;
    }

    const active = this.getActiveApiBase();
    const browserOrigin = getBrowserOrigin();
    if (!active || (browserOrigin && active === browserOrigin)) {
      return raw.startsWith('/') ? raw : `/${raw}`;
    }
    return joinEndpoint(active, raw);
  }

  resolveMediaAssetUrl(urlOrPath: string): string {
    const raw = String(urlOrPath || '').trim();
    if (!raw) return '';

    const mediaBase = this.getMediaCdnBase();
    const browserOrigin = getBrowserOrigin();

    if (raw.startsWith('/')) {
      if (!mediaBase || (browserOrigin && mediaBase === browserOrigin)) {
        return raw;
      }
      return joinEndpoint(mediaBase, raw);
    }

    if (/^https?:\/\//i.test(raw) && this.isHeavyMediaPath(raw)) {
      const origin = normalizeOrigin(raw);
      const knownOrigins = new Set([
        ...this.getOrderedApiEndpointsRaw(),
        ...this.getOrderedWebOrigins(),
      ]);
      if (origin && knownOrigins.has(origin) && (this.isNodeInCooldown(origin) || (mediaBase && origin !== mediaBase))) {
        const path = this.extractPath(raw);
        if (mediaBase && (!browserOrigin || mediaBase !== browserOrigin)) {
          return joinEndpoint(mediaBase, path);
        }
        return path;
      }
    }

    return raw;
  }

  markNodeHealthy(originOrUrl: string, latencyMs: number | null = null): void {
    const origin = normalizeOrigin(originOrUrl);
    if (!origin) return;
    this.cooldownUntil.delete(origin);
    this.healthSnapshots.set(origin, {
      origin,
      healthy: true,
      cooldownUntil: 0,
      lastCheckedAt: Date.now(),
      latencyMs,
    });
  }

  markNodeFailed(originOrUrl: string, cooldownMs = DEFAULT_COOLDOWN_MS): void {
    const origin = normalizeOrigin(originOrUrl);
    if (!origin) return;
    const until = Date.now() + Math.max(1000, cooldownMs);
    this.cooldownUntil.set(origin, until);
    this.healthSnapshots.set(origin, {
      origin,
      healthy: false,
      cooldownUntil: until,
      lastCheckedAt: Date.now(),
      latencyMs: null,
    });

    if (this.activeApiBase === origin) {
      const nextHealthy = this.getOrderedApiEndpointsRaw().find(
        (candidate) => candidate !== origin && !this.isNodeInCooldown(candidate)
      );
      if (nextHealthy) {
        this.activeApiBase = nextHealthy;
        persistActiveNode(nextHealthy);
        this.notify();
      }
    }
  }

  isNodeInCooldown(originOrUrl: string): boolean {
    const origin = normalizeOrigin(originOrUrl);
    if (!origin) return false;
    const until = this.cooldownUntil.get(origin);
    if (!until) return false;
    if (Date.now() >= until) {
      this.cooldownUntil.delete(origin);
      return false;
    }
    return true;
  }

  getFailoverCandidates(path = ''): string[] {
    const endpoints = this.getOrderedApiEndpoints();
    if (endpoints.length === 0) {
      return path ? [path] : [];
    }
    return endpoints.map((base) => joinEndpoint(base, path));
  }

  isAllowedWebRedirectOrigin(originOrUrl: string): boolean {
    const origin = normalizeOrigin(originOrUrl);
    if (!origin) return false;
    return this.getOrderedWebOrigins().includes(origin);
  }

  getAllHealthSnapshots(): NodeHealthSnapshot[] {
    return Array.from(this.healthSnapshots.values());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber error
      }
    }
  }
}

export const endpointRegistry = new EndpointRegistry();

export function setEndpointConfig(config: RemoteConfig): RemoteConfig {
  return endpointRegistry.applyConfig(config);
}

export function getEndpointConfig(): RemoteConfig {
  return endpointRegistry.getConfig();
}

export function getApiCandidates(path = ''): string[] {
  return endpointRegistry.getFailoverCandidates(path);
}

export function getWebCandidates(path = ''): string[] {
  return endpointRegistry.getOrderedWebOrigins().map((base) => joinEndpoint(base, path));
}

export function invalidateApiNode(url: string): void {
  const browserOrigin = getBrowserOrigin();
  const origin = normalizeOrigin(url) || (browserOrigin || 'http://localhost');
  endpointRegistry.markNodeFailed(origin);
}
