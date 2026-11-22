import type { RemoteConfig } from './types';

const LOCAL_API = typeof window !== 'undefined'
  ? window.location.origin
  : '';

const defaults: RemoteConfig = {
  version: '1',
  primary_web: LOCAL_API,
  backup_webs: [],
  primary_api: LOCAL_API,
  backup_apis: [],
  config_mirrors: ['/remote-config.json', '/api/remote-config'],
  timeout_ms: 3000,
  cache_ttl_seconds: 300,
  force_redirect_web: false,
  maintenance_notice: null,
};

let activeConfig: RemoteConfig = defaults;

export function setEndpointConfig(config: RemoteConfig): RemoteConfig {
  activeConfig = {
    ...config,
    timeout_ms: Math.min(3000, Math.max(250, Number(config.timeout_ms) || 3000)),
  };
  return activeConfig;
}

export function getEndpointConfig(): RemoteConfig {
  return activeConfig;
}

export function getApiCandidates(path = ''): string[] {
  const candidates = [activeConfig.primary_api, ...activeConfig.backup_apis]
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index);
  return candidates.map((base) => joinEndpoint(base, path));
}

export function getWebCandidates(path = ''): string[] {
  return [activeConfig.primary_web, ...activeConfig.backup_webs]
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index)
    .map((base) => joinEndpoint(base, path));
}

export function joinEndpoint(base: string, path: string): string {
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function invalidateApiNode(url: string): void {
  const origin = new URL(url, LOCAL_API || 'https://localhost').origin;
  activeConfig = {
    ...activeConfig,
    primary_api: activeConfig.primary_api === origin ? (activeConfig.backup_apis[0] || origin) : activeConfig.primary_api,
    backup_apis: activeConfig.backup_apis.filter((node) => new URL(node, origin).origin !== origin),
  };
}
