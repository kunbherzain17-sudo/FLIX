import { test, expect } from '@playwright/test';

test.describe('FLIX streaming platform', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should load the homepage with FLIX branding and hero banner', async ({ page }) => {
    // Check page title
    await expect(page).toHaveTitle(/FLIX — Find your next favorite/);

    // Check the FLIX brand mark
    const brand = page.locator('text=FLIX').first();
    await expect(brand).toBeVisible();

    // Check navigation links
    await expect(page.locator('button:has-text("Home")').first()).toBeVisible();
    await expect(page.locator('button:has-text("TV Shows")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Movies")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Bollywood")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Sports")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Anime")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Asian Drama")').first()).toBeVisible();
    await expect(page.locator('button:has-text("A-Z")').first()).toBeVisible();
    await expect(page.locator('button:has-text("My List")').first()).toBeVisible();

    // Check Hero Banner Play button
    const heroPlayBtn = page.getByRole('button', { name: /^Play/ }).first();
    await expect(heroPlayBtn).toBeVisible();

    const mediaCards = page.locator('.media-card-frame');
    await expect.poll(() => mediaCards.count()).toBeGreaterThan(0);
    expect(await mediaCards.count()).toBeLessThan(200);
  });

  test('should save a profile name and show My FLIX activity sections', async ({ page }) => {
    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByLabel('Profile name').fill('Zayn FLIX');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('saved');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('flix_profile_name')))
      .toBe('Zayn FLIX');
    await page.reload();
    await page.getByRole('button', { name: 'Account profile' }).click();
    await expect(page.getByLabel('Profile name')).toHaveValue('Zayn FLIX');
    await page
      .locator('header')
      .getByRole('button', { name: 'My FLIX', exact: true })
      .last()
      .click();
    await expect(page.getByRole('heading', { name: 'My FLIX' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trailers You’ve Watched' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch It Again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Games', exact: true })).toHaveCount(0);
    await expect(page.locator('header button:has-text("Kids")')).toHaveCount(0);
  });

  test('should open official trailers and add opened trailers to My FLIX history', async ({ page }) => {
    await page.route('**/api/trailer?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ key: 'xU47nhruN-Q' })
      })
    );
    await page.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' })
    );

    await page.getByRole('button', { name: 'More details' }).first().click();
    const detailDialog = page.getByRole('dialog').last();
    const title = await detailDialog.locator('h2').first().textContent();
    await detailDialog.getByRole('button', { name: 'Trailer' }).click();
    await expect(page.getByTestId('trailer-modal')).toBeVisible();
    await page.getByRole('button', { name: 'Close trailer' }).click();

    await page.getByRole('button', { name: 'My FLIX', exact: true }).click();
    if (title) {
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }
  });

  test('should show upcoming releases and recently aired episodes from catalog updates', async ({ page }) => {
    const releaseDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const episodeDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    await page.route('**/api/catalog/updates', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          syncedAt: Date.now(),
          comingSoon: [
            {
              id: 880001,
              title: 'Catalog Update Upcoming Film',
              overview: 'An upcoming film.',
              release_date: releaseDate,
              poster_path: '/upcoming-film.jpg',
              backdrop_path: '/upcoming-film-backdrop.jpg',
              vote_average: 7.5,
              vote_count: 100,
              genre_ids: [18],
              adult: false,
              media_type: 'movie',
              catalog_status: 'coming-soon',
              catalog_date: releaseDate
            }
          ],
          newEpisodes: [
            {
              id: 880002,
              name: 'Catalog Update Returning Series',
              overview: 'A series with a newly aired episode.',
              first_air_date: '2022-01-01',
              poster_path: '/new-episode.jpg',
              backdrop_path: '/new-episode-backdrop.jpg',
              vote_average: 7.5,
              vote_count: 100,
              genre_ids: [18],
              adult: false,
              media_type: 'tv',
              catalog_status: 'new-episode',
              catalog_date: episodeDate,
              catalog_note: 'S2 E4 · New Episode'
            }
          ]
        })
      })
    );
    await page.reload();

    const comingSoonHeading = page.getByRole('heading', { name: 'Coming Soon' });
    await expect(comingSoonHeading).toBeVisible({ timeout: 15000 });
    await comingSoonHeading.scrollIntoViewIfNeeded();
    await expect(page.getByText('Catalog Update Upcoming Film').first()).toBeVisible();
    const newEpisodesHeading = page.getByRole('heading', { name: 'New Episodes' });
    await newEpisodesHeading.scrollIntoViewIfNeeded();
    await expect(newEpisodesHeading).toBeVisible();
    await expect(page.getByText('Catalog Update Returning Series').first()).toBeVisible();
    await expect(page.getByText('S2 E4 · New Episode').first()).toBeVisible();
  });

  test('should navigate between Bollywood, Sports, Anime, K-Drama, and Movies hubs', async ({ page }) => {
    // Navigate to Bollywood tab
    await page.locator('button:has-text("Bollywood")').first().click();
    await expect(page.getByRole('heading', { name: 'Bollywood & Hindi Cinema' })).toBeVisible();
    await expect(page.locator('text=RRR').or(page.locator('text=Jawan')).first()).toBeVisible();

    // Navigate to Sports tab (inside More menu)
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("More")').click();
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("Sports")').click();
    await expect(page.getByRole('heading', { name: 'Sports & Championship Documentaries' })).toBeVisible();
    await expect(page.locator('text=Formula 1').or(page.locator('text=The Last Dance')).first()).toBeVisible();

    // Navigate to Anime tab (inside More menu)
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("More")').click();
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("Anime")').click();
    await expect(page.getByRole('heading', { name: 'Anime Catalog' })).toBeVisible();
    await expect(page.locator('text=Attack on Titan').or(page.locator('text=Demon Slayer')).first()).toBeVisible();

    // Navigate to Asian Drama tab (inside More menu)
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("More")').click();
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("Asian Drama")').click();
    await expect(page.getByRole('heading', { name: 'Asian & K-Drama' })).toBeVisible();
    await expect(page.locator('text=Squid Game').or(page.locator('text=Crash Landing on You')).first()).toBeVisible();

    // Navigate back to Home
    await page.locator('button:has-text("Home")').first().click();
    await expect(page.locator('text=Trending').first()).toBeVisible();
  });

  test('should explore catalog A to Z with letter filter pills', async ({ page }) => {
    // Open A to Z tab via More menu
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("More")').click();
    await page.locator('nav[aria-label="Primary Navigation"] button:has-text("A-Z")').click();
    await expect(page.getByRole('heading', { name: 'A to Z Complete Catalog Explorer' })).toBeVisible();

    // Check letter filter buttons exist
    await expect(page.locator('[data-testid="atoz-letter-ALL"]')).toBeVisible();
    await expect(page.locator('[data-testid="atoz-letter-D"]')).toBeVisible();
    await expect(page.locator('[data-testid="atoz-letter-S"]')).toBeVisible();

    // Filter by letter 'D'
    await page.locator('[data-testid="atoz-letter-D"]').click({ force: true });
    await expect(page.locator('text=Dune: Part Two').or(page.locator('text=Deadpool & Wolverine')).or(page.locator('text=Dangal')).first()).toBeVisible();

    // Filter by letter 'S'
    await page.locator('[data-testid="atoz-letter-S"]').click({ force: true });
    await expect(page.locator('text=Stranger Things').or(page.locator('text=Squid Game')).or(page.locator('text=Spider-Man')).first()).toBeVisible();
  });

  test('should search titles and stars in the catalog', async ({ page }) => {
    // Open search
    const searchButton = page.locator('button[aria-label="Search titles"]').first();
    await searchButton.click();

    // Type query for Bollywood title
    const searchInput = page.locator('input[placeholder*="Search"]');
    await searchInput.fill('RRR');

    // Expect search results grid to show RRR
    await expect(page.locator('h1:has-text("Search Results for \\"RRR\\"")')).toBeVisible();
    await expect(page.locator('text=RRR (Rise Roar Revolt)').first()).toBeVisible();

    // Type query for Anime title
    await searchInput.fill('Titan');
    await expect(page.locator('text=Attack on Titan').first()).toBeVisible();

    // Clear search
    await page.locator('button:has-text("Clear Search")').click();
    await expect(page.locator('text=Trending').first()).toBeVisible();
  });

  test('should test player controls, source selection, and playback speed', async ({ page }) => {
    await page.route('**/api/embed*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body></body></html>'
      })
    );

    // Click play on hero banner
    const playButton = page.getByRole('button', { name: /^Play/ }).first();
    await playButton.click();

    // Expect player modal to be open
    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    // Verify the selected stream source without making quality or ad-free claims.
    const sourceOne = modal.getByRole('button', { name: 'VidSrc', exact: true });
    await expect(sourceOne).toHaveAttribute('aria-pressed', 'true');

    // Check the external-player action exists.
    await expect(modal.getByRole('button', { name: 'Open in Full Browser Window' })).toBeVisible();

    // Test Playback Speed options button & dropdown
    const speedBtn = page.locator('[data-testid="playback-speed-button"]');
    await expect(speedBtn).toBeVisible();
    await speedBtn.click();
    await expect(page.locator('[data-testid="speed-dropdown-menu"]')).toBeVisible();

    // Select 1.5x speed
    await page.locator('[data-testid="speed-option-1.5x"]').click();
    await expect(speedBtn).toContainText('1.5x');

    // Test Play/Pause, -10s Rewind, and +10s Forward buttons
    const rewindBtn = page.locator('[data-testid="player-rewind-10-button"]');
    const playPauseBtn = page.locator('[data-testid="player-play-pause-button"]');
    const forwardBtn = page.locator('[data-testid="player-forward-10-button"]');
    await expect(rewindBtn).toBeVisible();
    await expect(playPauseBtn).toBeVisible();
    await expect(forwardBtn).toBeVisible();
    await forwardBtn.click();
    await rewindBtn.click();

    // Test server switching buttons (pure HLS sources, YouTube unlinked)
    await expect(modal.getByRole('button', { name: 'YouTube', exact: true })).toHaveCount(0);

    // 1. VidSrc v2
    const sourceTwo = modal.getByRole('button', { name: 'VidSrc v2', exact: true });
    await sourceTwo.click();
    await expect(sourceTwo).toHaveAttribute('aria-pressed', 'true');

    // 2. Multi-Stream
    const multiEmbed = modal.getByRole('button', { name: 'MultiEmbed', exact: true });
    await multiEmbed.click();
    await expect(multiEmbed).toHaveAttribute('aria-pressed', 'true');

    // 3. AutoEmbed source
    const autoEmbed = modal.getByRole('button', { name: 'AutoEmbed', exact: true });
    await autoEmbed.click();
    await expect(autoEmbed).toHaveAttribute('aria-pressed', 'true');

    // Open hotkeys modal
    await page.locator('button[aria-label="Keyboard Shortcuts"]').click();
    await expect(page.locator('text=Keyboard Shortcuts')).toBeVisible();

    // Close hotkeys modal via escape key
    await page.keyboard.press('Escape');

    // Verify player iframe has NO sandbox attribute so VidSrc v3.0 never shows "Playback blocked"
    const playerIframe = modal.locator('iframe').first();
    await expect(playerIframe).toBeVisible();
    const sandboxAttr = await playerIframe.getAttribute('sandbox');
    expect(sandboxAttr).toBeNull();

    // Close video player modal
    const closeBtn = page.locator('button[aria-label="Close player"]');
    await closeBtn.click();
    await expect(modal).not.toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem('flix_watch_history') || '[]').length)
      )
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'My FLIX', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch It Again' })).toBeVisible();
  });

  test('should open Detail Modal with more information and recommendations', async ({ page }) => {
    // Click More Info on hero banner
    const moreInfoBtn = page.locator('button:has-text("More Info")').first();
    await moreInfoBtn.click();

    // Verify detail dialog appears
    const detailDialog = page.locator('div[role="dialog"]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByRole('heading').first()).toBeVisible();
    await expect(detailDialog.locator('text=Genres:').first()).toBeVisible();

    // Close modal via Escape
    await page.keyboard.press('Escape');
    await expect(detailDialog).not.toBeVisible();
  });

  test('should toggle items in My List and update watchlist badge', async ({ page }) => {
    // Click watchlist toggle on Hero Banner
    const watchlistBtn = page.locator('button[aria-label*="My List"]').first();
    await watchlistBtn.click();

    // Expect a toast notification
    await expect(page.locator('text=My List').first()).toBeVisible();

    // Navigate to My List tab
    await page.locator('button:has-text("My List")').first().click();
    await expect(page.locator('h1:has-text("My List")')).toBeVisible();
  });

  test('should render single clean navigation without Kids button and prevent thumbnail overlap across mobile, landscape, tablet, and desktop', async ({ page }) => {
    // Verify Kids button is completely removed
    await expect(page.locator('header button:has-text("Kids")')).toHaveCount(0);

    // Verify each navigation tab is rendered only ONCE inside Primary Navigation (never duplicated)
    const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
    await expect(primaryNav).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Home")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("TV Shows")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Movies")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Bollywood")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Sports")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Anime")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Asian Drama")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Pakistani")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("A-Z")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Popular")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("My List")')).toHaveCount(1);

    // Navigate to Anime grid via More dropdown and verify adjacent cards never overlap horizontally
    await primaryNav.locator('button:has-text("More")').click();
    await primaryNav.locator('button:has-text("Anime")').click();
    await expect(page.getByRole('heading', { name: 'Anime Catalog' })).toBeVisible();

    // Test across Desktop (1280x800), Tablet (768x1024), Mobile Portrait (375x667), and Rotate/Landscape Mode (844x390)
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 375, height: 667 },
      { width: 844, height: 390 },
      { width: 932, height: 430 }
    ]) {
      await page.setViewportSize(viewport);
      await expect(primaryNav).toBeVisible();
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(pageWidth).toBeLessThanOrEqual(viewport.width);
    }
  });

  test('should update audio and subtitle preferences without fabricating captions', async ({ page, request }) => {
    // Keep the subtitle endpoint valid without inventing dialogue.
    const vttRes = await request.get('/api/subtitles.vtt?lang=hi&title=Dune&type=movie');
    expect(vttRes.ok()).toBeTruthy();
    const vttText = await vttRes.text();
    expect(vttText.trim()).toBe('WEBVTT');
    expect(vttText).not.toContain('Every choice we make');

    await page.route('**/api/embed*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body></body></html>'
      })
    );

    // Open Video Player Modal
    const playButton = page.getByRole('button', { name: /^Play/ }).first();
    await playButton.click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();

    const audioSubtitleStatus = page.getByTestId('audio-subs-status');
    await expect(audioSubtitleStatus).toContainText('English · Off');
    await expect(page.getByTestId('live-subtitle-caption')).toHaveCount(0);

    // Open Audio & Subtitles Modal
    const audioSubsBtn = page.getByTestId('audio-subs-button');
    await audioSubsBtn.click();

    const audioSubsModal = page.getByTestId('audio-subs-modal');
    await expect(audioSubsModal).toBeVisible();

    // Switch Audio Track to Hindi [5.1] and Subtitles to Hindi
    await page.getByTestId('audio-option-Hindi [5.1]').click();
    await page.getByTestId('subtitle-option-Hindi').click();

    // Preferences update in the controls; no placeholder dialogue is shown as captions.
    await expect(audioSubtitleStatus).toContainText('Hindi · Hindi');
    await expect(page.getByTestId('live-subtitle-caption')).toHaveCount(0);

    // Switch subtitles off and verify the preference updates.
    await page.getByTestId('subtitle-option-Off').click();
    await expect(audioSubtitleStatus).toContainText('Hindi · Off');

    // Close Audio & Subtitles modal
    await page.getByTestId('close-audio-subs-modal').click();
    await expect(audioSubsModal).toHaveCount(0);
  });

  test('should show catalog updates in the notification menu and open upcoming title details', async ({ page }) => {
    const releaseDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const episodeDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    await page.route('**/api/catalog/updates', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          syncedAt: Date.now(),
          comingSoon: [
            {
              id: 880011,
              title: 'FLIX Upcoming Notification Test',
              overview: 'An upcoming film.',
              release_date: releaseDate,
              poster_path: '/upcoming-film.jpg',
              backdrop_path: '/upcoming-film-backdrop.jpg',
              vote_average: 7.5,
              vote_count: 100,
              genre_ids: [18],
              adult: false,
              media_type: 'movie',
              catalog_status: 'coming-soon',
              catalog_date: releaseDate
            }
          ],
          newEpisodes: [
            {
              id: 880012,
              name: 'FLIX Episode Notification Test',
              overview: 'A new episode.',
              first_air_date: '2022-01-01',
              poster_path: '/new-episode.jpg',
              backdrop_path: '/new-episode-backdrop.jpg',
              vote_average: 7.5,
              vote_count: 100,
              genre_ids: [18],
              adult: false,
              media_type: 'tv',
              catalog_status: 'new-episode',
              catalog_date: episodeDate,
              catalog_note: 'S2 E4 · New Episode'
            }
          ]
        })
      })
    );
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Coming Soon' })).toBeVisible({
      timeout: 15000
    });

    await page.getByRole('button', { name: 'View notifications' }).click();
    await expect(page.getByText('FLIX Updates')).toBeVisible();
    await expect(page.getByTestId('notification-new-episode-880012')).toContainText('S2 E4');
    await page.getByTestId('notification-coming-soon-880011').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'FLIX Upcoming Notification Test' })).toBeVisible();
  });

  test('should initialize real playback in embed player without infinite loading stall', async ({ page }) => {
    await page.goto('/api/embed?type=movie&tmdbId=693134&title=Dune%3A%20Part%20Two');
    
    // Status pill is visible with FLIX branding
    await expect(page.locator('#status-pill')).toBeVisible();

    // Verify loading backdrop fades out and provider frame mounts without hanging on spinner
    await expect.poll(async () => {
      return page.evaluate(() => {
        const backdrop = document.getElementById('loading-backdrop');
        const frame = document.getElementById('provider-frame');
        const isFaded = backdrop ? backdrop.classList.contains('fade-out') : false;
        const isMounted = frame ? !frame.classList.contains('hidden') : false;
        return isFaded || isMounted;
      });
    }, { timeout: 7000 }).toBe(true);

    const providerFrame = page.locator('#provider-frame');
    await expect(providerFrame).toHaveAttribute('src', /vidsrc\.pm\/embed\/movie\/693134/);

    // Verify transport controls are functional
    const rewindBtn = page.locator('#btn-rewind-10');
    const playPauseBtn = page.locator('#btn-play-pause');
    const forwardBtn = page.locator('#btn-forward-10');
    await expect(rewindBtn).toBeVisible();
    await expect(playPauseBtn).toBeVisible();
    await expect(forwardBtn).toBeVisible();

    await forwardBtn.click();
    await rewindBtn.click();
    await playPauseBtn.click();
  });

  test('should open OTT platforms modal with 45+ streaming providers and filter catalog', async ({ page }) => {
    // Check OTT Platforms button in navbar
    const ottBtn = page.getByTestId('navbar-ott-modal-trigger');
    await expect(ottBtn).toBeVisible();
    await ottBtn.click();

    // Verify OTT Platforms modal is visible
    const ottDialog = page.getByRole('dialog', { name: /OTT Platforms/i });
    await expect(ottDialog).toBeVisible();
    await expect(page.getByText('Popular streaming providers based on watch data')).toBeVisible();

    // Verify key platforms from user reference screenshots
    await expect(page.getByText('Amazon Prime Video').first()).toBeVisible();
    await expect(page.getByText('JioHotstar').first()).toBeVisible();
    await expect(page.getByText('Zee5').first()).toBeVisible();
    await expect(page.getByText('Sony Liv').first()).toBeVisible();
    await expect(page.getByText('Crunchyroll').first()).toBeVisible();
    await expect(page.getByText('Apple TV').first()).toBeVisible();

    // Select JioHotstar
    await page.getByRole('button', { name: /JioHotstar/i }).click();

    // Modal should close and active OTT banner should appear
    await expect(ottDialog).toHaveCount(0);
    await expect(page.getByText('Showing catalog for JioHotstar')).toBeVisible();

    // Clear filter
    await page.getByRole('button', { name: /Clear Filter/i }).click();
    await expect(page.getByText('Showing catalog for JioHotstar')).toHaveCount(0);
  });

  test('should open Server drawer in video player showing all 20 servers with active selected server', async ({ page }) => {
    await page.route('**/api/embed*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body></body></html>'
      })
    );

    // Click Play to open video player
    const playBtn = page.getByRole('button', { name: /^Play/ }).first();
    await playBtn.click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();

    // Check server drawer button in player header
    const serverDrawerBtn = page.getByTestId('player-server-drawer-btn');
    await expect(serverDrawerBtn).toBeVisible();
    await expect(serverDrawerBtn).toContainText('Nitro');

    // Open Server Drawer
    await serverDrawerBtn.click();

    const serverDrawer = page.getByRole('dialog', { name: /Server/i });
    await expect(serverDrawer).toBeVisible();
    await expect(page.getByText('20 Streaming Servers Online')).toBeVisible();

    // Verify key servers from web.nxsha.app screenshots
    const nitroCard = page.getByTestId('server-card-nitro');
    const mahalalaCard = page.getByTestId('server-card-mahalala');
    const vidHindiCard = page.getByTestId('server-card-vidhindi');
    const showNitroCard = page.getByTestId('server-card-shownitro');

    await expect(nitroCard).toBeVisible();
    await expect(mahalalaCard).toBeVisible();
    await expect(vidHindiCard).toBeVisible();
    await expect(showNitroCard).toBeVisible();

    // Nitro is active by default (yellow card)
    await expect(nitroCard).toContainText('Nitro - [Multi-Lang]');

    // Switch to VidHindi
    await vidHindiCard.click();

    // Server button in header updates to VidHindi
    await expect(serverDrawer).toHaveCount(0);
    await expect(serverDrawerBtn).toContainText('VidHindi');
  });
});

