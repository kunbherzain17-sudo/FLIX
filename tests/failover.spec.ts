import { test, expect } from '@playwright/test';

test('health probe is lightweight and anonymous', async ({ request }) => {
  const health = await request.get('/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({
    status: 'ok',
    node: expect.any(String),
    ts: expect.any(Number),
  });
  expect(health.headers()['cache-control']).toBe('no-store');
  expect(health.headers()['access-control-allow-origin']).toBe('*');
  expect(health.headers()['x-powered-by']).toBeUndefined();
  expect(health.headers()['referrer-policy']).toBe('no-referrer');
  expect(health.headers()['x-robots-tag']).toContain('noindex');
});

test('remote config fallback route supports ETag and 304', async ({ request }) => {
  const first = await request.get('/api/remote-config');
  expect(first.status()).toBe(200);
  const body = await first.json();
  expect(body.version).toBeDefined();
  expect(body.timeout_ms).toBe(3000);
  expect(body.backup_apis).toBeInstanceOf(Array);
  expect(body.backup_webs).toBeInstanceOf(Array);
  expect(body.config_mirrors).toBeInstanceOf(Array);

  const etag = first.headers()['etag'];
  expect(etag).toBeTruthy();
  const second = await request.get('/api/remote-config', {
    headers: { 'If-None-Match': etag },
  });
  expect(second.status()).toBe(304);
});

test('browser session handoff keys survive a page reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('netflix_clone_watchlist', JSON.stringify([693134, 579974]));
    sessionStorage.setItem('flix_active_tab', 'movies');
    sessionStorage.setItem('flix_search_query', 'matrix');
    localStorage.setItem('flix_watch_history', JSON.stringify([{ id: 693134, title: 'Dune: Part Two' }]));
  });
  await page.reload();
  const state = await page.evaluate(() => ({
    watchlist: localStorage.getItem('netflix_clone_watchlist'),
    activeTab: sessionStorage.getItem('flix_active_tab'),
    searchQuery: sessionStorage.getItem('flix_search_query'),
  }));
  expect(state.watchlist).toContain('693134');
  expect(state.activeTab).toBe('movies');
  expect(state.searchQuery).toBe('matrix');
});

test('app boots cleanly without TypeError when window.fetch is getter-only', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    const orig = window.fetch.bind(window);
    Object.defineProperty(window, 'fetch', {
      get: () => orig,
      configurable: true,
      enumerable: true,
    });
  });

  await page.goto('/');
  await expect(page.locator('.flix-hero')).toBeVisible();
  const appErrors = pageErrors.filter((msg) => !msg.includes('WebSocket closed without opened'));
  expect(appErrors).toEqual([]);
});
