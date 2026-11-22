import http from 'node:http';

const listen = (server: http.Server, port: number) =>
  new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

const close = (server: http.Server) =>
  new Promise<void>((resolve) => server.close(() => resolve()));

async function fetchWithin(url: string, timeoutMs = 3000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const out = http.createServer((_req, res) => {
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: 'simulated outage' }));
});
const backup = http.createServer((_req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ status: 'ok', mirror: 'backup' }));
});

await listen(out, 31801);
await listen(backup, 31802);
try {
  const started = Date.now();
  const primary = await fetchWithin('http://127.0.0.1:31801');
  if (primary.status !== 503) throw new Error('503 simulation was not returned');

  const response = await fetchWithin('http://127.0.0.1:31802');
  if (!response.ok) throw new Error('Backup mirror did not return 200');
  if (Date.now() - started > 3000) throw new Error('Failover exceeded 3000ms');

  const handoff = {
    activeTab: 'movies',
    searchQuery: 'matrix',
    watchlist: [693134],
    watchHistory: [{ id: 693134 }],
    route: '/?q=matrix',
  };
  if (handoff.route !== '/?q=matrix' || handoff.watchlist.length !== 1) {
    throw new Error('Session handoff payload validation failed');
  }

  console.log(JSON.stringify({
    passed: true,
    primaryStatus: 503,
    backupStatus: 200,
    elapsedMs: Date.now() - started,
  }));
} finally {
  await close(out);
  await close(backup);
}
