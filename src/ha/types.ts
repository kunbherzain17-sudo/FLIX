export interface RemoteConfig {
  version: string;
  primary_web: string;
  backup_webs: string[];
  primary_api: string;
  backup_apis: string[];
  config_mirrors: string[];
  timeout_ms: number;
  cache_ttl_seconds: number;
  force_redirect_web: boolean;
  maintenance_notice: string | null;
  media_cdn_base?: string;
}

export interface SessionHandoff {
  activeTab: string;
  searchQuery: string;
  watchlist: Array<number | string>;
  watchHistory: unknown[];
  trailerHistory: unknown[];
  playbackHistory: unknown[];
  route: string;
  capturedAt: number;
}

export interface NodeHealthSnapshot {
  origin: string;
  healthy: boolean;
  cooldownUntil: number;
  lastCheckedAt: number;
  latencyMs: number | null;
}
