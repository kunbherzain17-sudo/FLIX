import {
  API_PATHS,
  endpointRegistry,
  getBrowserOrigin,
  joinEndpoint,
  normalizeOrigin,
} from './endpointRegistry';
import { performSafeWebRedirect } from './failoverNetwork';
import { invalidateDeadNode } from './remoteConfigManager';

export interface HealthResponse {
  status: 'ok';
  node: string;
  ts: number;
}

let timer: number | null = null;
const nativeFetch: typeof fetch =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : fetch;

async function probeHealth(origin: string, timeoutMs: number): Promise<number | null> {
  const target = origin ? joinEndpoint(origin, API_PATHS.health) : API_PATHS.health;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await nativeFetch(target, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Partial<HealthResponse>;
    if (payload.status !== 'ok') return null;
    return Date.now() - startedAt;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function startHealthMonitor(intervalMs = 30000): void {
  if (typeof window === 'undefined' || timer !== null) return;

  const runProbeCycle = async () => {
    const timeoutMs = endpointRegistry.getTimeoutMs();
    const config = endpointRegistry.getConfig();
    const activeApi = endpointRegistry.getActiveApiBase();
    const browserOrigin = getBrowserOrigin();

    // Check force web redirect directive if configured
    if (
      config.force_redirect_web &&
      config.primary_web &&
      normalizeOrigin(config.primary_web) !== browserOrigin
    ) {
      const targetWeb = normalizeOrigin(config.primary_web);
      if (targetWeb) {
        const latency = await probeHealth(targetWeb, timeoutMs);
        if (latency !== null) {
          performSafeWebRedirect(targetWeb);
          return;
        }
      }
    }

    // 1. Verify active API node
    const activeLatency = await probeHealth(activeApi, timeoutMs);
    if (activeLatency !== null) {
      endpointRegistry.markNodeHealthy(activeApi, activeLatency);
    } else if (activeApi) {
      invalidateDeadNode(activeApi);
    }

    // 2. Silently check if a higher-priority API node (e.g. primary_api) has recovered
    const primaryApi = normalizeOrigin(config.primary_api);
    if (primaryApi && primaryApi !== endpointRegistry.getActiveApiBase()) {
      const primaryLatency = await probeHealth(primaryApi, timeoutMs);
      if (primaryLatency !== null) {
        endpointRegistry.markNodeHealthy(primaryApi, primaryLatency);
        endpointRegistry.setActiveApiBase(primaryApi);
      }
    }
  };

  void runProbeCycle();
  timer = window.setInterval(() => {
    void runProbeCycle();
  }, intervalMs);
}
