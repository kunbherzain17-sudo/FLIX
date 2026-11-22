export interface HealthResponse {
  status: 'ok';
  node: string;
  ts: number;
}

let timer: number | null = null;
const nativeFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

export function startHealthMonitor(intervalMs = 30000): void {
  if (timer !== null) return;
  const check = async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const response = await nativeFetch('/health', { cache: 'no-store', signal: controller.signal });
      clearTimeout(timeout);
      if (response.ok) await response.json() as HealthResponse;
    } catch {
      // Silent: failover layer owns recovery and no user state is touched.
    }
  };
  void check();
  timer = window.setInterval(check, intervalMs);
}
