# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> FLIX streaming platform >> should expose only advertised HLS qualities and never fabricate missing renditions
- Location: tests/platform.spec.ts:1326:3

# Error details

```
Error: expect(locator).toBeDisabled() failed

Locator:  getByTestId('player-settings-menu').getByTestId('player-quality-menu').getByTestId('quality-option-4K')
Expected: disabled
Received: enabled
Timeout:  5000ms

Call log:
  - Expect "toBeDisabled" getByTestId('player-settings-menu').getByTestId('player-quality-menu').getByTestId('quality-option-4K') with timeout 5000ms
  - waiting for getByTestId('player-settings-menu').getByTestId('player-quality-menu').getByTestId('quality-option-4K')
    14 × locator resolved to <button type="button" data-testid="quality-option-4K" class="flix-player-settings-option">…</button>
       - unexpected value "enabled"

```

```yaml
- button "4K Ultra HD"
```

# Test source

```ts
  1307 | 
  1308 |     // Open full Dub Languages & Subtitles modal, verify search filter & switch to French
  1309 |     await page.getByTestId('audio-subs-button').click();
  1310 |     const audioSubsModal = page.getByTestId('audio-subs-modal');
  1311 |     await expect(audioSubsModal).toBeVisible();
  1312 |     await expect(audioSubsModal).toContainText('Dub Languages (6)');
  1313 | 
  1314 |     const filterInput = audioSubsModal.getByPlaceholder(/Filter language/i);
  1315 |     await expect(filterInput).toBeVisible();
  1316 |     await filterInput.fill('French');
  1317 |     await expect(audioSubsModal.getByRole('button', { name: /French/ })).toBeVisible();
  1318 |     await expect(audioSubsModal.getByRole('button', { name: /Spanish/ })).toHaveCount(0);
  1319 | 
  1320 |     await audioSubsModal.getByRole('button', { name: /French/ }).click();
  1321 |     await page.getByTestId('close-audio-subs-modal').click();
  1322 |     await page.getByTestId('player-settings-button').click();
  1323 |     await expect(page.getByTestId('audio-subs-status')).toContainText('French');
  1324 |   });
  1325 | 
  1326 |   test('should expose only advertised HLS qualities and never fabricate missing renditions', async ({ page, request }) => {
  1327 |     // 1. Verify /api/hls-master builds a valid multi-bitrate ABR playlist
  1328 |     const variantsPayload = Buffer.from(
  1329 |       JSON.stringify([
  1330 |         { height: 720, width: 1280, bandwidth: 2800000, url: 'https://stub.local/720.m3u8' },
  1331 |         { height: 480, width: 854, bandwidth: 1200000, url: 'https://stub.local/480.m3u8' }
  1332 |       ]),
  1333 |       'utf8'
  1334 |     ).toString('base64url');
  1335 |     const masterRes = await request.get(`/api/hls-master?v=${variantsPayload}`);
  1336 |     expect(masterRes.ok()).toBeTruthy();
  1337 |     const masterText = await masterRes.text();
  1338 |     expect(masterText).toContain('#EXTM3U');
  1339 |     expect(masterText).toContain('RESOLUTION=1280x720');
  1340 |     expect(masterText).toContain('RESOLUTION=854x480');
  1341 | 
  1342 |     // 2. Stub a multi-variant master stream for player playback
  1343 |     await page.route('**/api/resolve-stream*', (route) =>
  1344 |       route.fulfill({
  1345 |         status: 200,
  1346 |         contentType: 'application/json',
  1347 |         body: JSON.stringify({
  1348 |           streams: ['https://stub.local/master.m3u8'],
  1349 |           proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmaster.m3u8'],
  1350 |           subtitles: [],
  1351 |           youtubeId: '',
  1352 |           title: 'Multi Quality Stub',
  1353 |           timestamp: Date.now()
  1354 |         })
  1355 |       })
  1356 |     );
  1357 |     await page.route('**/api/hls-proxy*', (route) => {
  1358 |       const reqUrl = route.request().url();
  1359 |       if (reqUrl.includes('master')) {
  1360 |         return route.fulfill({
  1361 |           status: 200,
  1362 |           contentType: 'application/vnd.apple.mpegurl',
  1363 |           body: [
  1364 |             '#EXTM3U',
  1365 |             '#EXT-X-VERSION:3',
  1366 |             '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,NAME="1080p"',
  1367 |             '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv1080.m3u8',
  1368 |             '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,NAME="720p"',
  1369 |             '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv720.m3u8',
  1370 |             '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480,NAME="480p"',
  1371 |             '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv480.m3u8'
  1372 |           ].join('\n')
  1373 |         });
  1374 |       }
  1375 |       return route.fulfill({
  1376 |         status: 200,
  1377 |         contentType: 'application/vnd.apple.mpegurl',
  1378 |         body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
  1379 |       });
  1380 |     });
  1381 | 
  1382 |     const popularCard = await firstPopularMediaCard(page);
  1383 |     await popularCard.getByRole('button', { name: /^Play/ }).click();
  1384 | 
  1385 |     const modal = page.getByTestId('video-player-modal');
  1386 |     await expect(modal).toBeVisible();
  1387 |     await modal.locator('video').first().evaluate((video) => {
  1388 |       Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 });
  1389 |       Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 });
  1390 |       video.dispatchEvent(new Event('resize'));
  1391 |     });
  1392 | 
  1393 |     // The menu must reflect the manifest variants, not a fixed list of quality labels.
  1394 |     await page.getByTestId('player-settings-button').click();
  1395 |     const settingsMenu = page.getByTestId('player-settings-menu');
  1396 |     const qualityBtn = settingsMenu.getByTestId('player-quality-button');
  1397 |     await expect(qualityBtn).toBeVisible({ timeout: 10000 });
  1398 |     await qualityBtn.click();
  1399 | 
  1400 |     const qualityMenu = settingsMenu.getByTestId('player-quality-menu');
  1401 |     await expect(qualityMenu).toBeVisible();
  1402 |     await expect(page.getByTestId('decoded-resolution')).toContainText('1920×1080');
  1403 |     await expect(qualityMenu.getByTestId('quality-option-auto')).toBeVisible();
  1404 |     await expect(qualityMenu.getByTestId('quality-option-1080p')).toBeVisible();
  1405 |     await expect(qualityMenu.getByTestId('quality-option-720p')).toBeVisible();
  1406 |     await expect(qualityMenu.getByTestId('quality-option-480p')).toBeVisible();
> 1407 |     await expect(qualityMenu.getByTestId('quality-option-4K')).toBeDisabled();
       |                                                                ^ Error: expect(locator).toBeDisabled() failed
  1408 |     await expect(qualityMenu.getByTestId('quality-option-360p')).toHaveCount(0);
  1409 | 
  1410 |     // Selectable qualities correspond to real variants in the stubbed manifest.
  1411 |     await qualityMenu.getByTestId('quality-option-1080p').click();
  1412 |     await expect(page.getByTestId('quality-status')).toHaveText('Target 1080p');
  1413 | 
  1414 |     await page.getByTestId('player-settings-button').click();
  1415 |     await qualityBtn.click();
  1416 |     await settingsMenu.getByTestId('player-quality-menu').getByTestId('quality-option-480p').click();
  1417 |     await expect(page.getByTestId('quality-status')).toHaveText('Target 480p');
  1418 | 
  1419 |     await page.getByTestId('player-settings-button').click();
  1420 |     await settingsMenu.getByTestId('player-quality-button').click();
  1421 |     const qualityOptions = settingsMenu.getByTestId('player-quality-menu');
  1422 |     await expect(qualityOptions.getByTestId('quality-option-4K')).toBeDisabled();
  1423 |     await expect(qualityOptions.getByTestId('quality-option-1080p')).toBeVisible();
  1424 |     await expect(qualityOptions.getByTestId('quality-option-720p')).toBeVisible();
  1425 |     await expect(qualityOptions.getByTestId('quality-option-480p')).toBeVisible();
  1426 |     await expect(qualityOptions.getByTestId('quality-option-360p')).toHaveCount(0);
  1427 |     await qualityOptions.getByTestId('quality-option-720p').click();
  1428 |     await expect(page.getByTestId('quality-status')).toHaveText('Target 720p');
  1429 |   });
  1430 | 
  1431 |   test('should keep mobile portrait settings menu unclipped and landscape player uncramped', async ({ page }) => {
  1432 |     await page.route('**/api/resolve-stream*', (route) =>
  1433 |       route.fulfill({
  1434 |         status: 200,
  1435 |         contentType: 'application/json',
  1436 |         body: JSON.stringify({
  1437 |           streams: ['https://stub.local/mobile.m3u8'],
  1438 |           proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmobile.m3u8'],
  1439 |           subtitles: [],
  1440 |           dubTracks: [
  1441 |             {
  1442 |               id: 'orig:ja:0',
  1443 |               lang: 'ja',
  1444 |               languageName: 'Japanese',
  1445 |               nativeName: '日本語',
  1446 |               label: 'Japanese (Original Audio)',
  1447 |               sourceType: 'provider-stream',
  1448 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmobile.m3u8',
  1449 |               isOriginal: true,
  1450 |               provider: 'Primary Stream'
  1451 |             }
  1452 |           ],
  1453 |           youtubeId: '',
  1454 |           title: 'Your Name',
  1455 |           timestamp: Date.now()
  1456 |         })
  1457 |       })
  1458 |     );
  1459 |     await page.route('**/api/dub-languages*', (route) =>
  1460 |       route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ dubTracks: [] }) })
  1461 |     );
  1462 |     await page.route('**/api/hls-proxy*', (route) =>
  1463 |       route.fulfill({
  1464 |         status: 200,
  1465 |         contentType: 'application/vnd.apple.mpegurl',
  1466 |         body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
  1467 |       })
  1468 |     );
  1469 | 
  1470 |     const popularCard = await firstPopularMediaCard(page);
  1471 |     await popularCard.getByRole('button', { name: /^Play/ }).click();
  1472 | 
  1473 |     const modal = page.getByTestId('video-player-modal');
  1474 |     await expect(modal).toBeVisible();
  1475 | 
  1476 |     // 1. Portrait mobile (390x844 & 320x568): Settings menu must stay cleanly inside horizontal viewport bounds
  1477 |     for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  1478 |       await page.setViewportSize(vp);
  1479 |       const settingsBtn = page.getByTestId('player-settings-button');
  1480 |       await expect(settingsBtn).toBeVisible();
  1481 |       if (!(await page.getByTestId('player-settings-menu').isVisible())) {
  1482 |         await settingsBtn.click();
  1483 |       }
  1484 |       const settingsMenu = page.getByTestId('player-settings-menu');
  1485 |       await expect(settingsMenu).toBeVisible();
  1486 | 
  1487 |       const box = await settingsMenu.boundingBox();
  1488 |       expect(box).not.toBeNull();
  1489 |       if (box) {
  1490 |         expect(box.x).toBeGreaterThanOrEqual(0);
  1491 |         expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  1492 |       }
  1493 |       await settingsBtn.click();
  1494 |       await expect(settingsMenu).toHaveCount(0);
  1495 |     }
  1496 | 
  1497 |     // 2. Landscape mobile (844x390): Video frame must not be squeezed into a tiny strip and must have zero horizontal overflow
  1498 |     await page.setViewportSize({ width: 844, height: 390 });
  1499 |     const landscapeMetrics = await modal.evaluate((el) => {
  1500 |       const container = el.querySelector('.flix-player-container') as HTMLElement | null;
  1501 |       const frame = el.querySelector('.flix-player-frame') as HTMLElement | null;
  1502 |       const header = el.querySelector('.flix-player-header') as HTMLElement | null;
  1503 |       return {
  1504 |         scrollWidth: el.scrollWidth,
  1505 |         clientWidth: el.clientWidth,
  1506 |         containerWidth: container ? Math.round(container.getBoundingClientRect().width) : 0,
  1507 |         frameWidth: frame ? Math.round(frame.getBoundingClientRect().width) : 0,
```