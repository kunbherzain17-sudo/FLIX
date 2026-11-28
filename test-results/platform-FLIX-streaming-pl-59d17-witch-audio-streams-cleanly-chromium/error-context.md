# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> FLIX streaming platform >> should expose all discovered dubbed languages (Hindi, French, Spanish, etc.) and switch audio streams cleanly
- Location: tests/platform.spec.ts:1149:3

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator:  getByTestId('dub-chip-hi-dm:hi:demo1')
Expected: "true"
Received: "false"
Timeout:  5000ms

Call log:
  - Expect "toHaveAttribute" getByTestId('dub-chip-hi-dm:hi:demo1') with timeout 5000ms
  - waiting for getByTestId('dub-chip-hi-dm:hi:demo1')
    14 × locator resolved to <button type="button" aria-pressed="false" class="flix-dub-chip" title="Hindi (हिन्दी) · Dubbed" data-testid="dub-chip-hi-dm:hi:demo1">…</button>
       - unexpected value "false"

```

```yaml
- button "Hindi (हिन्दी)"
```

# Test source

```ts
  1204 |             },
  1205 |             {
  1206 |               id: 'dm:hi:demo1',
  1207 |               lang: 'hi',
  1208 |               languageName: 'Hindi',
  1209 |               nativeName: 'हिन्दी',
  1210 |               label: 'Hindi (हिन्दी) · Dubbed',
  1211 |               sourceType: 'hls-dub',
  1212 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-hi.m3u8',
  1213 |               isOriginal: false,
  1214 |               provider: 'HLS Dub'
  1215 |             },
  1216 |             {
  1217 |               id: 'dm:fr:demo2',
  1218 |               lang: 'fr',
  1219 |               languageName: 'French',
  1220 |               nativeName: 'Français',
  1221 |               label: 'French (Français) · Dubbed',
  1222 |               sourceType: 'hls-dub',
  1223 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-fr.m3u8',
  1224 |               isOriginal: false,
  1225 |               provider: 'HLS Dub'
  1226 |             },
  1227 |             {
  1228 |               id: 'dm:es:demo3',
  1229 |               lang: 'es',
  1230 |               languageName: 'Spanish',
  1231 |               nativeName: 'Español',
  1232 |               label: 'Spanish (Español) · Dubbed',
  1233 |               sourceType: 'hls-dub',
  1234 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-es.m3u8',
  1235 |               isOriginal: false,
  1236 |               provider: 'HLS Dub'
  1237 |             },
  1238 |             {
  1239 |               id: 'dm:de:demo4',
  1240 |               lang: 'de',
  1241 |               languageName: 'German',
  1242 |               nativeName: 'Deutsch',
  1243 |               label: 'German (Deutsch) · Dubbed',
  1244 |               sourceType: 'hls-dub',
  1245 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-de.m3u8',
  1246 |               isOriginal: false,
  1247 |               provider: 'HLS Dub'
  1248 |             },
  1249 |             {
  1250 |               id: 'dm:en:demo5',
  1251 |               lang: 'en',
  1252 |               languageName: 'English',
  1253 |               nativeName: 'English',
  1254 |               label: 'English (English) · Dubbed',
  1255 |               sourceType: 'hls-dub',
  1256 |               streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-en.m3u8',
  1257 |               isOriginal: false,
  1258 |               provider: 'HLS Dub'
  1259 |             }
  1260 |           ]
  1261 |         })
  1262 |       })
  1263 |     );
  1264 | 
  1265 |     await page.route('**/api/hls-proxy*', (route) =>
  1266 |       route.fulfill({
  1267 |         status: 200,
  1268 |         contentType: 'application/vnd.apple.mpegurl',
  1269 |         body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
  1270 |       })
  1271 |     );
  1272 | 
  1273 |     const popularCard = await firstPopularMediaCard(page);
  1274 |     await popularCard.getByRole('button', { name: /^Play/ }).click();
  1275 | 
  1276 |     const modal = page.getByTestId('video-player-modal');
  1277 |     await expect(modal).toBeVisible();
  1278 |     await expect(modal.locator('iframe')).toHaveCount(0);
  1279 | 
  1280 |     // Quick dub bar appears showing all 6 discovered languages
  1281 |     const dubBar = page.getByTestId('dub-languages-bar');
  1282 |     await expect(dubBar).toBeVisible({ timeout: 10000 });
  1283 |     await expect(dubBar).toContainText('Dub Languages (6)');
  1284 |     await expect(page.getByTestId('dub-chip-hi-dm:hi:demo1')).toBeVisible();
  1285 |     await expect(page.getByTestId('dub-chip-fr-dm:fr:demo2')).toBeVisible();
  1286 |     await expect(page.getByTestId('dub-chip-es-dm:es:demo3')).toBeVisible();
  1287 | 
  1288 |     await page.setViewportSize({ width: 320, height: 844 });
  1289 |     const dubOptions = page.getByTestId('dub-language-options');
  1290 |     const chipLayout = await dubOptions.evaluate((element) => {
  1291 |       const chips = Array.from(element.querySelectorAll('button'));
  1292 |       return {
  1293 |         clientWidth: element.clientWidth,
  1294 |         scrollWidth: element.scrollWidth,
  1295 |         topPositions: chips.map((chip) => Math.round(chip.getBoundingClientRect().top))
  1296 |       };
  1297 |     });
  1298 |     expect(chipLayout.scrollWidth).toBeGreaterThan(chipLayout.clientWidth);
  1299 |     expect(new Set(chipLayout.topPositions).size).toBe(1);
  1300 | 
  1301 |     // Switch to Hindi dubbed stream via quick chip
  1302 |     const hindiChip = page.getByTestId('dub-chip-hi-dm:hi:demo1');
  1303 |     await hindiChip.click();
> 1304 |     await expect(hindiChip).toHaveAttribute('aria-pressed', 'true');
       |                             ^ Error: expect(locator).toHaveAttribute(expected) failed
  1305 |     await page.getByTestId('player-settings-button').click();
  1306 |     await expect(page.getByTestId('audio-subs-status')).toContainText('Hindi');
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
```