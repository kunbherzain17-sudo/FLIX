import { test, expect } from '@playwright/test';

async function openExplore(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Account profile' }).click();
  await page.getByRole('button', { name: 'Explore options' }).click();
}

async function firstPopularMediaCard(page: import('@playwright/test').Page) {
  const row = page
    .locator('.flix-media-row')
    .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) });
  const card = row.locator('article').first();
  await card.waitFor({ state: 'visible' });
  await expect.poll(async () => {
    await card.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    const box = await card.boundingBox();
    return box ? Math.round(box.y) : 0;
  }).toBeGreaterThanOrEqual(110);
  await card.getByTestId('media-card-poster').focus();
  await card.hover();
  return card;
}

test.describe('Stardusty streaming platform', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
  });

  test('should open OTT platforms from Explore options', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('navbar-ott-modal-trigger').click();

    const ottDialog = page.getByRole('dialog', { name: /OTT Platforms/i });
    await expect(ottDialog).toBeVisible();
    await expect(page.getByText('Amazon Prime Video').first()).toBeVisible();
    await expect(page.getByText('Crunchyroll').first()).toBeVisible();
  });

  test('should load the Nova-style homepage shelves with Stardusty branding', async ({ page }) => {
    // Check page title
    await expect(page).toHaveTitle(/Stardusty — Discover your next favorite/);

    // Check the Stardusty brand mark
    const brand = page.locator('text=Stardusty').first();
    await expect(brand).toBeVisible();

    // Check navigation links
    await expect(page.locator('button:has-text("Home")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Series")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Movies")').first()).toBeVisible();
    const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
    await expect(primaryNav.getByRole('button', { name: 'Next Page' })).toBeVisible();
    await expect(primaryNav.getByRole('button', { name: 'Bollywood' })).toBeVisible();
    await expect(primaryNav.getByRole('button', { name: 'Anime' })).toBeVisible();
    await expect(primaryNav.getByRole('button')).toHaveCount(6);
    await expect.poll(() => primaryNav.evaluate((nav) => Math.round(nav.getBoundingClientRect().height)))
      .toBe(44);
    await expect(page.locator('header').getByRole('button', { name: 'Explore options' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Account profile' }).click();
    await expect(page.getByRole('button', { name: /My List \(/ })).toBeVisible();
    await page.keyboard.press('Escape');

    await primaryNav.getByRole('button', { name: 'Next Page' }).click();
    await expect(page.getByRole('heading', { name: 'Next Page' })).toBeVisible();
    await primaryNav.getByRole('button', { name: 'Home' }).click();

    await page.getByRole('button', { name: 'Search titles' }).click();
    const searchInput = page.getByRole('textbox', { name: 'Search movies and series' });
    await expect(searchInput).toBeVisible();
    await expect(primaryNav.getByRole('button', { name: 'Anime' })).toBeVisible();
    const searchTop = await searchInput.evaluate((input) => input.getBoundingClientRect().top);
    const headerBottom = await page.locator('header').evaluate((header) => header.getBoundingClientRect().bottom);
    expect(searchTop).toBeGreaterThanOrEqual(headerBottom);
    await page.keyboard.press('Escape');
    await expect(searchInput).toBeHidden();

    await openExplore(page);
    await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Bollywood', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sports', exact: true })).toBeVisible();
    await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Anime', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Asian Drama', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'A-Z', exact: true })).toBeVisible();
    await expect(page.getByTestId('navbar-ott-modal-trigger')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 1750, height: 768 });
    await expect(page.locator('.flix-hero')).toBeVisible();
    const homeShelfHeadings = page.locator('.flix-home-feed .flix-media-row h2');
    await expect(homeShelfHeadings.nth(0)).toHaveText('Top 10 today');
    await expect(page.locator('.flix-personalized-row h2')).toBeVisible();
    await expect(homeShelfHeadings.nth(1)).toHaveText('Popular movies');
    await expect(homeShelfHeadings.nth(2)).toHaveText('Top rated series');
    await expect(homeShelfHeadings.nth(3)).toHaveText('New releases');
    await expect(homeShelfHeadings).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Next Page', exact: true }).last()).toBeVisible();
    await expect(searchInput).toBeHidden();
    await expect(page.locator('.flix-top10-card')).toHaveCount(10);
    const popularRow = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) });
    await expect(popularRow.locator('article')).toHaveCount(8);

    await page.setViewportSize({ width: 920, height: 538 });
    const heroGeometry = await page.evaluate(() => {
      const bounds = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing homepage element: ${selector}`);
        const rect = element.getBoundingClientRect();
        return {
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        };
      };
      const popularRowEl = Array.from(document.querySelectorAll('.flix-home-feed .flix-media-row')).find(
        (row) => row.querySelector('h2')?.textContent?.trim() === 'Popular movies'
      );
      return {
        feed: bounds('.flix-home-feed'),
        firstRow: bounds('.flix-home-feed > .flix-media-row'),
        featured: bounds('.flix-featured-card'),
        popularMovie: (() => {
          const el = popularRowEl?.querySelector('.media-card-frame');
          if (!el) throw new Error('Missing Popular movies frame');
          const r = el.getBoundingClientRect();
          return { y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
        })()
      };
    });
    expect(heroGeometry.firstRow.y).toBeGreaterThanOrEqual(420);
    expect(heroGeometry.featured.width).toBe(344);
    expect(heroGeometry.popularMovie.width).toBe(284);

    const mediaCards = page.locator('.media-card-frame');
    await expect.poll(() => mediaCards.count()).toBeGreaterThan(0);
    expect(await mediaCards.count()).toBeLessThan(200);
    const firstHomeRow = page.locator('.flix-home-feed .flix-media-row').first();
    await expect(firstHomeRow.locator('img[loading="eager"]')).toHaveCount(4);
    await expect(page.locator('.flix-home-feed img[loading="eager"]')).toHaveCount(4);
  });

  test('should prioritize first-home-row posters and recover failed artwork', async ({ page }) => {
    const homeRow = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) });
    const homeImages = homeRow.locator('img');
    await expect.poll(() => homeImages.count()).toBeGreaterThan(0);
    const failedThumbnailSource = await homeImages.first().evaluate((image) => {
      if (!(image instanceof HTMLImageElement)) throw new Error('Home-row artwork is not an image.');
      return new URL(image.currentSrc || image.src).searchParams.get('url');
    });
    expect(failedThumbnailSource).toMatch(/\/w(?:780|1280)\//);

    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGNoIBEwjGoY1TB8NQAAJYSAEGy7FvQAAAAASUVORK5CYII=',
      'base64'
    );
    await page.route('**/api/img?*', async (route) => {
      const sourceUrl = new URL(route.request().url()).searchParams.get('url') || '';
      if (sourceUrl === failedThumbnailSource) {
        await route.fulfill({ status: 503, contentType: 'image/png', body: '' });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'image/png', body: pixel });
    });
    await page.reload();

    await expect.poll(() => homeImages.count()).toBeGreaterThan(0);
    const eagerTopImages = page
      .locator('.flix-home-feed .flix-media-row')
      .first()
      .locator('img[loading="eager"]');
    await expect(eagerTopImages).toHaveCount(4);
    await expect.poll(() =>
      eagerTopImages.evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement &&
            image.loading === 'eager' &&
            image.complete &&
            image.naturalWidth > 0
        )
      )
    ).toBe(true);
    await expect(homeImages.first()).toHaveAttribute('loading', 'lazy');
    expect(
      await homeImages.evaluateAll(
        (images, failedSource) =>
          images.some(
            (image) =>
              image instanceof HTMLImageElement &&
              new URL(image.currentSrc || image.src).searchParams.get('url') === failedSource
          ),
        failedThumbnailSource
      )
    ).toBe(false);

    await openExplore(page);
    await page.locator('#flix-explore-menu').getByRole('button', { name: 'Bollywood', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Bollywood & Hindi Cinema' })).toBeVisible();
  });

  test('keeps hero actions aligned on narrow screens', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const buttons = page.locator('.flix-hero-button-row > button');
    await expect(buttons).toHaveCount(3);

    const buttonBounds = await buttons.evaluateAll((elements) =>
      elements.map((element) => {
        const { top, right } = element.getBoundingClientRect();
        return { top: Math.round(top), right: Math.round(right) };
      })
    );
    expect(new Set(buttonBounds.map(({ top }) => top)).size).toBe(1);
    expect(Math.max(...buttonBounds.map(({ right }) => right))).toBeLessThanOrEqual(390);
  });

  test('selects higher-resolution artwork on high-density screens', async ({ browser }) => {
    const highDensityPage = await browser.newPage({
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 2.5
    });

    try {
      await highDensityPage.goto('/');
      const popularMovies = highDensityPage
        .locator('.flix-media-row')
        .filter({ has: highDensityPage.getByRole('heading', { name: 'Popular movies', exact: true }) });
      const artwork = popularMovies.locator('.media-card-frame img').first();
      await expect(artwork).toBeVisible();
      await expect.poll(
        () =>
          artwork.evaluate((image) => {
            const src = (image as HTMLImageElement).currentSrc;
            return src ? new URL(src).searchParams.get('url') || '' : '';
          }),
        { timeout: 10000 }
      ).toMatch(/\/(?:w780|w1280|original)\//);
    } finally {
      await highDensityPage.close();
    }
  });

  test('should browse Movies and Series with sort, genre, and year filters', async ({ page }) => {
    const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
    await primaryNav.getByRole('button', { name: 'Movies', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Movies', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Popular' })).toHaveAttribute('aria-selected', 'true');

    await page.getByRole('tab', { name: 'Newest' }).click();
    await expect(page.getByRole('tab', { name: 'Newest' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Action', exact: true }).click();
    await page.getByLabel('Year').selectOption('2024');

    const movieCards = page.locator('article');
    await expect(movieCards.first()).toContainText('2024');
    expect(await movieCards.count()).toBeGreaterThan(0);

    await primaryNav.getByRole('button', { name: 'Series', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Series', exact: true })).toBeVisible();
    await expect(page.getByLabel('Year')).toHaveValue('all');
    await expect(page.getByRole('tab', { name: 'Popular' })).toHaveAttribute('aria-selected', 'true');
  });

  test('should match the measured Nova catalog geometry at a 912px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 912, height: 538 });
    await page.goto('/');
    await page.locator('nav[aria-label="Primary Navigation"]')
      .getByRole('button', { name: 'Movies', exact: true })
      .click();

    const heading = page.getByRole('heading', { name: 'Movies', exact: true });
    await expect(heading).toBeVisible();
    await expect.poll(() => page.locator('.flix-grid .media-card-frame').count()).toBeGreaterThan(0);

    const measurements = await page.evaluate(() => {
      const heading = document.querySelector('h1');
      const frame = document.querySelector('.flix-grid .media-card-frame');
      const grid = document.querySelector('.flix-grid');
      if (!heading || !frame || !grid) throw new Error('Catalog layout is not rendered.');
      const headingStyle = getComputedStyle(heading);
      const gridStyle = getComputedStyle(grid);
      return {
        fontFamily: headingStyle.fontFamily,
        fontSize: headingStyle.fontSize,
        columns: gridStyle.gridTemplateColumns.split(' ').length,
        posterWidth: Math.round(frame.getBoundingClientRect().width),
        posterHeight: Math.round(frame.getBoundingClientRect().height)
      };
    });

    expect(measurements.fontFamily).toContain('Marcellus');
    expect(measurements.fontSize).toBe('32px');
    expect(measurements.columns).toBe(3);
    expect(measurements.posterWidth).toBe(265);
    expect(measurements.posterHeight).toBe(149);

    await page.locator('nav[aria-label="Primary Navigation"]')
      .getByRole('button', { name: 'Home', exact: true })
      .click();
    const landscapeCard = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) })
      .locator('.media-card-frame')
      .first();
    await expect(landscapeCard).toBeVisible();
    const landscapeSize = await landscapeCard.evaluate((frame) => ({
      width: Math.round(frame.getBoundingClientRect().width),
      height: Math.round(frame.getBoundingClientRect().height)
    }));
    expect(landscapeSize).toEqual({ width: 284, height: 160 });
  });

  test('should save a profile name and show My Stardusty activity sections', async ({ page }) => {
    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByLabel('Profile name').fill('Zayn Stardusty');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('saved');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('flix_profile_name')))
      .toBe('Zayn Stardusty');
    await page.reload();
    await page.getByRole('button', { name: 'Account profile' }).click();
    await expect(page.getByLabel('Profile name')).toHaveValue('Zayn Stardusty');
    await page
      .locator('header')
      .getByRole('button', { name: 'My Stardusty', exact: true })
      .last()
      .click();
    await expect(page.getByRole('heading', { name: 'My Stardusty' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trailers You’ve Watched' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch It Again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Games', exact: true })).toHaveCount(0);
    await expect(page.locator('header button:has-text("Kids")')).toHaveCount(0);
  });

  test('should open official trailers and add opened trailers to My Stardusty history', async ({ page }) => {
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

    const popularCard = await firstPopularMediaCard(page);
    await popularCard
      .getByRole('button', { name: 'More details' })
      .evaluate((button) => {
        if (!(button instanceof HTMLButtonElement)) throw new Error('Media detail control is not a button.');
        button.click();
      });
    const detailDialog = page.getByRole('dialog').last();
    const title = await detailDialog.locator('h2').first().textContent();
    await detailDialog.getByRole('button', { name: 'Trailer' }).click();
    await expect(page.getByTestId('trailer-modal')).toBeVisible();
    await page.getByRole('button', { name: 'Close trailer' }).click();

    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByRole('button', { name: 'My Stardusty', exact: true }).click();
    if (title) {
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }
  });

  test('should show catalog updates in the compact homepage shelves', async ({ page }) => {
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

    const newReleases = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'New releases', exact: true }) });
    await expect(newReleases).toBeVisible({ timeout: 15000 });
    await newReleases.scrollIntoViewIfNeeded();
    await expect(newReleases.getByRole('button', { name: 'Catalog Update Upcoming Film', exact: true })).toBeVisible();
    await expect(page.locator('.flix-home-feed .flix-media-row h2')).toHaveCount(4);
  });

  test('should navigate between Bollywood, Sports, Anime, K-Drama, and Movies hubs', async ({ page }) => {
    // Navigate to Bollywood tab
    await page.locator('nav[aria-label="Primary Navigation"]').getByRole('button', { name: 'Bollywood', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Bollywood & Hindi Cinema' })).toBeVisible();
    await expect(page.locator('text=RRR').or(page.locator('text=Jawan')).first()).toBeVisible();

    await openExplore(page);
    await page.locator('header').getByRole('button', { name: 'Sports', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sports & Championship Documentaries' })).toBeVisible();
    await expect(page.locator('text=Formula 1').or(page.locator('text=The Last Dance')).first()).toBeVisible();

    await page.locator('nav[aria-label="Primary Navigation"]').getByRole('button', { name: 'Anime', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Anime Catalog' })).toBeVisible();
    await expect(page.locator('text=Attack on Titan').or(page.locator('text=Demon Slayer')).first()).toBeVisible();

    await openExplore(page);
    await page.locator('header').getByRole('button', { name: 'Asian Drama', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Asian & K-Drama' })).toBeVisible();
    await expect(page.locator('text=Squid Game').or(page.locator('text=Crash Landing on You')).first()).toBeVisible();

    // Navigate back to Home
    await page.locator('button:has-text("Home")').first().click();
    await expect(page.getByRole('heading', { name: 'Top 10 today' })).toBeVisible();
  });

  test('should explore catalog A to Z with letter filter pills', async ({ page }) => {
    await openExplore(page);
    await page.locator('header').getByRole('button', { name: 'A-Z', exact: true }).click();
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
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    // Open search
    const searchButton = page.locator('button[aria-label="Search titles"]').first();
    await searchButton.click();

    // Type query for Bollywood title
    const searchInput = page.locator('input[placeholder*="Search"]');
    await searchInput.fill('RRR');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    // Expect search results grid to show RRR
    await expect(page.locator('h1:has-text("Search Results for \\"RRR\\"")')).toBeVisible();
    await expect(page.locator('text=RRR (Rise Roar Revolt)').first()).toBeVisible();
    await expect(page.locator('[data-testid="search-best-match"] img')).toHaveAttribute(
      'alt',
      'RRR (Rise Roar Revolt)'
    );

    await searchInput.press('Enter');
    await expect(searchInput).toBeHidden();
    await expect(page.locator('h1:has-text("Search Results for \\"RRR\\"")')).toBeVisible();
    await searchButton.click();
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveValue('RRR');

    // Type query for Anime title
    await searchInput.fill('Titan');
    await expect(page.locator('text=Attack on Titan').first()).toBeVisible();

    // Clear search
    await page.locator('button:has-text("Clear Search")').click();
    await expect(page.getByRole('heading', { name: 'Top 10 today' })).toBeVisible();
  });

  test('selecting a navigation tab exits search without using Clear Search', async ({ page }) => {
    await page.getByRole('button', { name: 'Search titles' }).click();
    await page.getByRole('textbox', { name: 'Search movies and series' }).fill('RRR');
    await expect(page.getByTestId('search-best-match')).toBeVisible();

    await page.locator('nav[aria-label="Primary Navigation"]')
      .getByRole('button', { name: 'Movies', exact: true })
      .click();

    await expect(page.getByRole('heading', { name: 'Movies', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Search Results for/ })).toHaveCount(0);
  });

  test('should test player controls, source selection, and playback speed', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/master.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmaster.m3u8'],
          subtitles: [],
          youtubeId: '',
          title: 'Stub Stream',
          timestamp: Date.now()
        })
      })
    );
    await page.route('**/api/hls-proxy*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      })
    );

    const popularCard = await firstPopularMediaCard(page);
    const posterFrame = popularCard.locator('.media-card-frame');
    const posterBounds = await posterFrame.boundingBox();
    if (!posterBounds) throw new Error('Popular movie thumbnail is not visible.');
    await page.mouse.click(posterBounds.x + 8, posterBounds.y + 8);

    // Expect native HTML5 player modal to be open with zero iframes
    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('toolbar', { name: 'Playback controls' })).toBeVisible();
    await expect
      .poll(() =>
        modal.locator('.flix-player-transport').evaluate((element) =>
          Math.round(element.getBoundingClientRect().bottom)
        )
      )
      .toBeLessThanOrEqual(768);
    await expect(modal.locator('iframe')).toHaveCount(0);
    await expect(modal.getByTestId('native-video-player')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileToolbar = modal.getByRole('toolbar', { name: 'Playback controls' });
    expect(
      await mobileToolbar.evaluate((element) => element.scrollWidth <= element.clientWidth)
    ).toBe(true);

    const settingsButton = modal.getByTestId('player-settings-button');
    await expect(settingsButton).toContainText('Settings');
    await expect(settingsButton.getByTestId('quality-status')).toHaveCount(0);
    await expect(modal.getByTestId('quality-status')).toBeVisible();
    const settingsControlWidth = await modal
      .locator('.flix-player-settings-control')
      .evaluate((element) => element.getBoundingClientRect().width);
    const toolbarWidth = await mobileToolbar.evaluate((element) => element.clientWidth);
    expect(settingsControlWidth).toBeLessThan(toolbarWidth);
    await settingsButton.click();
    const settingsMenu = page.getByTestId('player-settings-menu');
    await expect(settingsMenu).toBeVisible();
    await expect(settingsMenu.getByTestId('audio-subs-button')).toBeVisible();
    await expect(settingsMenu.getByTestId('captions-status')).toContainText('Off');
    await expect(settingsMenu.getByTestId('auto-switch-toggle')).toBeVisible();
    await expect(settingsMenu.getByTestId('player-server-drawer-btn')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Auto', exact: true })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Fixed', exact: true })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Data saver', exact: true })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Open in Full Browser Window' })).toHaveCount(0);
    const settingsBounds = await settingsMenu.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom, viewportHeight: window.innerHeight };
    });
    expect(settingsBounds.top).toBeGreaterThanOrEqual(0);
    expect(settingsBounds.bottom).toBeLessThanOrEqual(settingsBounds.viewportHeight);
    await settingsMenu.getByTestId('player-quality-button').click();
    await expect(settingsMenu.getByTestId('quality-unavailable')).toBeVisible();
    await settingsMenu.getByTestId('settings-speed-toggle').click();
    await page.getByTestId('speed-option-1.5x').click();
    await expect(page.getByTestId('player-settings-menu')).toHaveCount(0);
    await expect.poll(() =>
      modal.getByTestId('native-video-player').evaluate((v: HTMLVideoElement) => v.playbackRate)
    ).toBe(1.5);

    // Test Play/Pause, -10s Rewind, and +10s Forward buttons
    const rewindBtn = page.locator('[data-testid="player-rewind-10-button"]');
    const playPauseBtn = page.locator('[data-testid="player-play-pause-button"]');
    const forwardBtn = page.locator('[data-testid="player-forward-10-button"]');
    await expect(rewindBtn).toBeVisible();
    await expect(playPauseBtn).toBeVisible();
    await expect(forwardBtn).toBeVisible();
    await forwardBtn.click();
    await rewindBtn.click();

    // The full server list stays available from one drawer.
    await settingsButton.click();
    await page.getByTestId('player-server-drawer-btn').click();
    await expect(page.getByTestId('server-card-vidhindi')).toBeVisible();
    await page.getByTestId('server-card-vidhindi').click();
    await settingsButton.click();
    await expect(page.getByTestId('player-server-drawer-btn')).toContainText('VidHindi');
    await page.keyboard.press('Escape');

    // Close video player modal
    const closeBtn = page.locator('button[aria-label="Close player"]');
    await closeBtn.click();
    await expect(modal).not.toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem('flix_watch_history') || '[]').length)
      )
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByRole('button', { name: 'My Stardusty', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch It Again' })).toBeVisible();
  });

  test('should reveal and hide the episode picker from the player controls', async ({ page }) => {
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: [],
          proxiedStreams: [],
          subtitles: [],
          youtubeId: '',
          title: 'Stub Stream',
          timestamp: Date.now()
        })
      })
    );

    const seriesRow = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'Top rated series', exact: true }) });
    const seriesCard = seriesRow.locator('article').first();
    await seriesCard.hover();
    await seriesCard
      .getByRole('button', { name: /^Play/ })
      .evaluate((button) => (button as HTMLButtonElement).click());

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();
    const episodesButton = modal.getByRole('button', { name: 'Episodes' });
    const episodePicker = modal.getByRole('region', { name: 'Episode picker' });
    await expect(episodesButton).toHaveAttribute('aria-expanded', 'false');
    await expect(episodePicker).toBeHidden();

    await episodesButton.click();
    await expect(episodesButton).toHaveAttribute('aria-expanded', 'true');
    await expect(episodePicker).toBeVisible();

    await episodesButton.click();
    await expect(episodesButton).toHaveAttribute('aria-expanded', 'false');
    await expect(episodePicker).toBeHidden();

    await episodesButton.click();
    const episodeOptions = episodePicker.locator('.flix-player-episode-option');
    expect(await episodeOptions.count()).toBeGreaterThan(1);
    await episodeOptions.nth(1).click();

    await expect(episodePicker).toBeHidden();
    await expect(modal.getByTestId('player-settings-button')).toBeVisible();
    await expect(modal.getByTestId('audio-subs-toolbar-button')).toHaveCount(0);
    await expect(modal.getByTestId('player-info-button')).toHaveCount(0);
    await expect
      .poll(() => modal.evaluate((element) => element.scrollTop))
      .toBeLessThan(5);

    const modalBounds = await modal.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        top: Math.round(bounds.top),
        bottom: Math.round(bounds.bottom),
        viewportHeight: window.innerHeight,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight
      };
    });
    expect(modalBounds.top).toBe(0);
    expect(modalBounds.bottom).toBe(modalBounds.viewportHeight);
    expect(modalBounds.scrollHeight).toBeGreaterThan(modalBounds.clientHeight);
  });

  test('should open Detail Modal with more information and recommendations', async ({ page }) => {
    await page.setViewportSize({ width: 920, height: 538 });
    const moreInfoBtn = page.locator('.flix-home-feed .flix-top10-card button[aria-label="More details"]').first();
    await moreInfoBtn.evaluate((button) => (button as HTMLButtonElement).click());

    // Verify detail dialog appears
    const detailDialog = page.locator('div[role="dialog"]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByRole('heading').first()).toBeVisible();
    await expect(detailDialog.locator('dt', { hasText: 'Genres' })).toBeVisible();
    await expect(detailDialog.locator('.flix-detail-byline')).toBeVisible();
    const heroContent = await detailDialog.evaluate((dialog) => {
      const title = dialog.querySelector('.flix-detail-title');
      const byline = dialog.querySelector('.flix-detail-byline');
      const actions = dialog.querySelector('.flix-detail-actions');
      if (!title || !byline || !actions) throw new Error('Detail hero content is not rendered.');
      return {
        titleY: Math.round(title.getBoundingClientRect().y),
        bylineY: Math.round(byline.getBoundingClientRect().y),
        actionsY: Math.round(actions.getBoundingClientRect().y)
      };
    });
    expect(heroContent.titleY).toBeGreaterThanOrEqual(96);
    expect(heroContent.titleY).toBeLessThanOrEqual(140);
    expect(heroContent.actionsY).toBeGreaterThan(heroContent.titleY);
    expect(heroContent.bylineY).toBeGreaterThan(heroContent.actionsY);
    const detailLayout = await detailDialog.evaluate((dialog) => {
      const panel = dialog.querySelector('.flix-detail-panel');
      const close = dialog.querySelector('button[aria-label="Close dialog"]');
      if (!panel || !close) throw new Error('Detail layout is not rendered.');
      return {
        panelWidth: Math.round(panel.getBoundingClientRect().width),
        closeX: Math.round(close.getBoundingClientRect().x),
        closeY: Math.round(close.getBoundingClientRect().y)
      };
    });
    expect(detailLayout.panelWidth).toBeGreaterThanOrEqual(900);
    expect(detailLayout.panelWidth).toBeLessThanOrEqual(920);
    expect(detailLayout.closeX).toBeGreaterThanOrEqual(16);
    expect(detailLayout.closeX).toBeLessThanOrEqual(48);
    expect(detailLayout.closeY).toBeGreaterThanOrEqual(16);
    expect(detailLayout.closeY).toBeLessThanOrEqual(32);

    // Close modal via Escape
    await page.keyboard.press('Escape');
    await expect(detailDialog).not.toBeVisible();
  });

  test('should toggle items in My List and update watchlist badge', async ({ page }) => {
    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /Add to My List|Remove from My List/ }).click();

    // Expect a toast notification
    await expect(page.locator('text=My List').first()).toBeVisible();

    // Open My List from the profile menu.
    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByRole('button', { name: /My List \(/ }).click();
    await expect(page.locator('h1:has-text("My List")')).toBeVisible();
  });

  test('should render single clean navigation without Kids button and prevent thumbnail overlap across mobile, landscape, tablet, and desktop', async ({ page }) => {
    // Verify Kids button is completely removed
    await expect(page.locator('header button:has-text("Kids")')).toHaveCount(0);

    // Verify each navigation tab is rendered only ONCE inside Primary Navigation (never duplicated)
    const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
    await expect(primaryNav).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Home")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Series")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Movies")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Next Page")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Bollywood")')).toHaveCount(1);
    await expect(primaryNav.locator('button:has-text("Anime")')).toHaveCount(1);
    await expect(primaryNav.locator('button')).toHaveCount(6);

    await openExplore(page);
    await page.locator('#flix-explore-menu').getByRole('button', { name: 'Anime', exact: true }).click();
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
      if (viewport.width < 768) {
        await expect(primaryNav).toBeHidden();
        await expect(page.locator('nav[aria-label="Mobile Navigation"]')).toBeVisible();
      } else {
        await expect(primaryNav).toBeVisible();
      }
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(pageWidth).toBeLessThanOrEqual(viewport.width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await openExplore(page);
    await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Bollywood', exact: true })).toBeVisible();
    await expect(page.getByTestId('navbar-ott-modal-trigger')).toBeVisible();
    await expect(page.locator('nav[aria-label="Mobile Navigation"] button')).toHaveCount(6);
  });

  test('keeps the mobile catalog heading and selected controls readable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('navigation', { name: 'Mobile Navigation' }).getByRole('button', { name: 'Movies' }).click();

    await expect(page.getByRole('heading', { name: 'Movies', exact: true })).toBeVisible();
    const layout = await page.evaluate(() => {
      const heading = document.querySelector('.flix-catalog-heading h1');
      const sort = document.querySelector('.flix-sort-controls');
      const activeSort = document.querySelector('.flix-sort-controls button[aria-selected="true"]');
      const root = document.querySelector('.nova-theme');
      if (!heading || !sort || !activeSort || !root) throw new Error('Mobile catalog controls were not rendered.');
      return {
        heading: heading.getBoundingClientRect().toJSON(),
        sort: sort.getBoundingClientRect().toJSON(),
        selectedColor: getComputedStyle(activeSort).backgroundColor,
        pageWidth: document.documentElement.scrollWidth,
        background: getComputedStyle(root).backgroundColor
      };
    });

    expect(layout.heading.width).toBeGreaterThan(200);
    expect(layout.sort.y).toBeGreaterThan(layout.heading.bottom);
    expect(layout.selectedColor).toBe('rgb(104, 23, 46)');
    expect(layout.background).toBe('rgb(0, 0, 0)');
    expect(layout.pageWidth).toBeLessThanOrEqual(390);
  });

  test('should update audio and subtitle preferences without fabricating captions', async ({ page, request }) => {
    // Keep the subtitle endpoint valid without inventing dialogue.
    const vttRes = await request.get('/api/subtitles.vtt?lang=hi&title=Dune&type=movie');
    expect(vttRes.ok()).toBeTruthy();
    const vttText = await vttRes.text();
    expect(vttText.trim()).toBe('WEBVTT');
    expect(vttText).not.toContain('Every choice we make');

    let returnSubtitles = false;
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: [],
          proxiedStreams: [],
          subtitles: returnSubtitles
            ? [{ label: 'Hindi', lang: 'hi', url: '/api/subtitles.vtt?lang=hi' }]
            : [],
          youtubeId: '',
          title: 'Stub Stream',
          timestamp: Date.now()
        })
      })
    );

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();
    await expect(modal.locator('iframe')).toHaveCount(0);

    await page.getByTestId('player-settings-button').click();
    const audioSubtitleStatus = page.getByTestId('audio-subs-status');
    await expect(audioSubtitleStatus).toContainText('Source default');
    await expect(page.getByTestId('live-subtitle-caption')).toHaveCount(0);

    // Open Audio & Subtitles Modal without reported tracks
    const audioSubsBtn = page.getByTestId('audio-subs-button');
    await audioSubsBtn.click();

    const audioSubsModal = page.getByTestId('audio-subs-modal');
    await expect(audioSubsModal).toBeVisible();

    await expect(page.getByTestId('audio-unavailable')).toBeVisible();
    await expect(audioSubsModal.getByTestId('subtitle-option-off')).toBeVisible();
    await expect(page.getByTestId('captions-unavailable')).toBeVisible();
    await expect(audioSubsModal.getByTestId('subtitle-option-0')).toHaveCount(0);

    // Now switch server when real subtitle track metadata is reported by the source
    returnSubtitles = true;
    await page.getByTestId('close-audio-subs-modal').click();
    await page.getByTestId('player-settings-button').click();
    await page.getByTestId('player-server-drawer-btn').click();
    await page.getByTestId('server-card-mahalala').click();

    await page.getByTestId('player-settings-button').click();
    await audioSubsBtn.click();
    await expect(audioSubsModal.getByTestId('subtitle-option-0')).toBeVisible({ timeout: 10000 });
    await audioSubsModal.getByTestId('subtitle-option-0').click();
    await page.getByTestId('close-audio-subs-modal').click();
    await expect(audioSubsModal).toHaveCount(0);
    await page.getByTestId('player-settings-button').click();
    await expect(page.getByTestId('captions-status')).toContainText('Hindi');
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
    const newReleases = page
      .locator('.flix-media-row')
      .filter({ has: page.getByRole('heading', { name: 'New releases', exact: true }) });
    await expect(newReleases.getByRole('button', { name: 'FLIX Upcoming Notification Test', exact: true })).toBeVisible({
      timeout: 15000
    });

    await page.getByRole('button', { name: 'Account profile' }).click();
    await page.getByRole('button', { name: 'View notifications' }).click();
    await expect(page.getByText('Stardusty Updates')).toBeVisible();
    await expect(page.getByTestId('notification-new-episode-880012')).toContainText('S2 E4');
    await page.getByTestId('notification-coming-soon-880011').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'FLIX Upcoming Notification Test' })).toBeVisible();
  });

  test('should initialize real playback in native HLS player without third-party iframes', async ({ page }) => {
    await page.goto('/api/embed?type=movie&tmdbId=693134&title=Dune%3A%20Part%20Two');

    // Status pill is visible with Stardusty branding and ZERO third-party iframes
    await expect(page.locator('#status-pill')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);

    // Verify loading backdrop fades out and native HLS video buffers/plays
    await expect.poll(async () => {
      return page.evaluate(() => {
        const backdrop = document.getElementById('loading-backdrop');
        const video = document.getElementById('hls-video') as HTMLVideoElement | null;
        const isFaded = backdrop ? backdrop.classList.contains('fade-out') : false;
        const hasHlsReady = video ? (!video.classList.contains('hidden') && video.readyState >= 1) : false;
        return isFaded && hasHlsReady;
      });
    }, { timeout: 12000 }).toBe(true);

    const readyState = await page.evaluate(() => {
      const video = document.getElementById('hls-video') as HTMLVideoElement | null;
      return video?.readyState ?? 0;
    });
    expect(readyState).toBeGreaterThanOrEqual(1);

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

    // Verify zero "Disable sandbox" errors across secondary servers even inside a sandboxed outer preview frame
    const sandboxEmbedUrl = new URL('/api/embed?type=movie&tmdbId=693134&server=mahalala&title=Dune%3A%20Part%20Two', page.url()).href;
    await page.setContent(`
      <iframe
        id="outer-preview"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation"
        src="${sandboxEmbedUrl}"
        style="width:100%;height:100vh;border:0"
      ></iframe>
    `);
    const outerFrame = page.frameLocator('#outer-preview');
    await expect.poll(async () => {
      return outerFrame.locator('#hls-video').evaluate((video: HTMLVideoElement) => !video.classList.contains('hidden') && video.readyState >= 1).catch(() => false);
    }, { timeout: 12000 }).toBe(true);
    const bodyText = await outerFrame.locator('body').innerText();
    expect(bodyText.toLowerCase()).not.toContain('disable sandbox');
    expect(bodyText.toLowerCase()).not.toContain('sandbox not allowed');
    expect(bodyText.toLowerCase()).not.toContain('remove sandbox');
  });

  test('should open OTT platforms modal with 45+ streaming providers and filter catalog', async ({ page }) => {
    await openExplore(page);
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

    // Select JioHotstar inside OTT Platforms dialog
    await ottDialog.getByRole('button', { name: /JioHotstar/i }).click();

    // Modal should close and active OTT banner should appear
    await expect(ottDialog).toHaveCount(0);
    await expect(page.getByText('Showing catalog for JioHotstar')).toBeVisible();

    // Clear filter
    await page.getByRole('button', { name: /Clear Filter/i }).click();
    await expect(page.getByText('Showing catalog for JioHotstar')).toHaveCount(0);
  });

  test('should open Server drawer in video player showing all 20 servers with active selected server', async ({ page }) => {
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/master.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmaster.m3u8'],
          subtitles: [],
          youtubeId: '',
          title: 'Stub Stream',
          timestamp: Date.now()
        })
      })
    );
    await page.route('**/api/hls-proxy*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      })
    );

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();

    // Server selection is grouped under the player settings menu.
    const settingsButton = page.getByTestId('player-settings-button');
    await settingsButton.click();
    const serverDrawerBtn = page.getByTestId('player-server-drawer-btn');
    await expect(serverDrawerBtn).toBeVisible();

    // Open Server Drawer
    await serverDrawerBtn.click();

    const serverDrawer = page.getByRole('dialog', { name: /Server/i });
    await expect(serverDrawer).toBeVisible();
    await expect(page.getByText('20 sources listed')).toBeVisible();

    // Verify key servers from web.nxsha.app screenshots
    const nitroCard = page.getByTestId('server-card-nitro');
    const mahalalaCard = page.getByTestId('server-card-mahalala');
    const vidHindiCard = page.getByTestId('server-card-vidhindi');
    const showNitroCard = page.getByTestId('server-card-shownitro');

    await expect(nitroCard).toBeVisible();
    await expect(mahalalaCard).toBeVisible();
    await expect(vidHindiCard).toBeVisible();
    await expect(showNitroCard).toBeVisible();

    // Auto-switch may already have selected another healthy source.
    await expect(page.locator('[data-testid^="server-card-"][aria-pressed="true"]')).toHaveCount(1);

    // Switch to VidHindi
    await vidHindiCard.click();

    // Server selection is reflected the next time settings are opened.
    await expect(serverDrawer).toHaveCount(0);
    await settingsButton.click();
    await expect(serverDrawerBtn).toContainText('VidHindi');
    await page.keyboard.press('Escape');
  });

  test('removes Live TV discovery while preserving Pakistani and Bollywood catalogs', async ({ page, request }) => {
    await page.evaluate(() => {
      sessionStorage.setItem(
        'flix_enterprise_catalog_v12_clean',
        JSON.stringify({
          savedAt: Date.now(),
          items: [{
            id: 'stale-live-channel',
            tmdbId: 995000,
            title: 'Previously Saved Live TV Channel',
            media_type: 'tv',
            category: 'livetv',
            isLive: true,
            genres: ['Live TV']
          }]
        })
      );
    });
    await page.reload();
    await expect(page.getByText('Previously Saved Live TV Channel')).toHaveCount(0);

    const [directoryResponse, artworkResponse] = await Promise.all([
      request.get('/api/live-channels'),
      request.get('/api/channel-art?title=PTV%20Sports')
    ]);
    expect(directoryResponse.status()).toBe(404);
    expect(artworkResponse.status()).toBe(404);

    await openExplore(page);
    await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Live TV', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await openExplore(page);
    await page.locator('#flix-explore-menu').getByRole('button', { name: 'Pakistani', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pakistani Drama Serials & Cinema' })).toBeVisible();
    await expect(page.getByText('Tere Bin').first()).toBeVisible();
    await expect(page.getByText('Kabhi Main Kabhi Tum').first()).toBeVisible();

    // 5. Open Bollywood hub & switch to Indian Dramas & Serials
    await page.locator('nav[aria-label="Primary Navigation"]').getByRole('button', { name: 'Bollywood', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Bollywood & Hindi Cinema' })).toBeVisible();
    await page.getByRole('tab', { name: 'Indian Dramas & Serials' }).click();
    await expect(page.getByText('Scam 1992: The Harshad Mehta Story').first()).toBeVisible();
    await expect(page.getByText('Taarak Mehta Ka Ooltah Chashmah').first()).toBeVisible();
  });

  test('should expose all discovered dubbed languages (Hindi, French, Spanish, etc.) and switch audio streams cleanly', async ({ page, request }) => {
    // 1. Verify /api/dub-languages rejects live streams quickly & validates parameters
    const liveRes = await request.get('/api/dub-languages?title=PTV%20Sports%20Live&isLive=1');
    expect(liveRes.ok()).toBeTruthy();
    const liveJson = await liveRes.json();
    expect(Array.isArray(liveJson.dubTracks)).toBe(true);
    expect(liveJson.dubTracks.length).toBe(0);

    // 2. Mock resolve-stream + dub-languages with multi-language HLS dubbed streams
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/orig-ja.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Forig-ja.m3u8'],
          subtitles: [],
          dubTracks: [
            {
              id: 'orig:ja:0',
              lang: 'ja',
              languageName: 'Japanese',
              nativeName: '日本語',
              label: 'Japanese (Original Audio)',
              sourceType: 'provider-stream',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Forig-ja.m3u8',
              isOriginal: true,
              provider: 'Primary Stream'
            }
          ],
          originalLanguage: { code: 'ja', name: 'Japanese', nativeName: '日本語' },
          youtubeId: '',
          title: 'Naruto',
          timestamp: Date.now()
        })
      })
    );

    await page.route('**/api/dub-languages*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          originalLanguage: { code: 'ja', name: 'Japanese', nativeName: '日本語' },
          dubTracks: [
            {
              id: 'orig:ja:0',
              lang: 'ja',
              languageName: 'Japanese',
              nativeName: '日本語',
              label: 'Japanese (Original Audio)',
              sourceType: 'provider-stream',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Forig-ja.m3u8',
              isOriginal: true,
              provider: 'Primary Stream'
            },
            {
              id: 'dm:hi:demo1',
              lang: 'hi',
              languageName: 'Hindi',
              nativeName: 'हिन्दी',
              label: 'Hindi (हिन्दी) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-hi.m3u8',
              isOriginal: false,
              provider: 'HLS Dub'
            },
            {
              id: 'dm:fr:demo2',
              lang: 'fr',
              languageName: 'French',
              nativeName: 'Français',
              label: 'French (Français) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-fr.m3u8',
              isOriginal: false,
              provider: 'HLS Dub'
            },
            {
              id: 'dm:es:demo3',
              lang: 'es',
              languageName: 'Spanish',
              nativeName: 'Español',
              label: 'Spanish (Español) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-es.m3u8',
              isOriginal: false,
              provider: 'HLS Dub'
            },
            {
              id: 'dm:de:demo4',
              lang: 'de',
              languageName: 'German',
              nativeName: 'Deutsch',
              label: 'German (Deutsch) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-de.m3u8',
              isOriginal: false,
              provider: 'HLS Dub'
            },
            {
              id: 'dm:en:demo5',
              lang: 'en',
              languageName: 'English',
              nativeName: 'English',
              label: 'English (English) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fdub-en.m3u8',
              isOriginal: false,
              provider: 'HLS Dub'
            }
          ]
        })
      })
    );

    await page.route('**/api/hls-proxy*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      })
    );

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();
    await expect(modal.locator('iframe')).toHaveCount(0);

    // Quick dub bar appears showing all 6 discovered languages
    const dubBar = page.getByTestId('dub-languages-bar');
    await expect(dubBar).toBeVisible({ timeout: 10000 });
    await expect(dubBar).toContainText('Dub Languages (6)');
    await expect(page.getByTestId('dub-chip-hi-dm:hi:demo1')).toBeVisible();
    await expect(page.getByTestId('dub-chip-fr-dm:fr:demo2')).toBeVisible();
    await expect(page.getByTestId('dub-chip-es-dm:es:demo3')).toBeVisible();

    await page.setViewportSize({ width: 320, height: 844 });
    const dubOptions = page.getByTestId('dub-language-options');
    const chipLayout = await dubOptions.evaluate((element) => {
      const chips = Array.from(element.querySelectorAll('button'));
      return {
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        topPositions: chips.map((chip) => Math.round(chip.getBoundingClientRect().top))
      };
    });
    expect(chipLayout.scrollWidth).toBeGreaterThan(chipLayout.clientWidth);
    expect(new Set(chipLayout.topPositions).size).toBe(1);

    // Switch to Hindi dubbed stream via quick chip
    const hindiChip = page.getByTestId('dub-chip-hi-dm:hi:demo1');
    await hindiChip.click();
    await expect(hindiChip).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('player-settings-button').click();
    await expect(page.getByTestId('audio-subs-status')).toContainText('Hindi');

    // Open full Dub Languages & Subtitles modal, verify search filter & switch to French
    await page.getByTestId('audio-subs-button').click();
    const audioSubsModal = page.getByTestId('audio-subs-modal');
    await expect(audioSubsModal).toBeVisible();
    await expect(audioSubsModal).toContainText('Dub Languages (6)');

    const filterInput = audioSubsModal.getByPlaceholder(/Filter language/i);
    await expect(filterInput).toBeVisible();
    await filterInput.fill('French');
    await expect(audioSubsModal.getByRole('button', { name: /French/ })).toBeVisible();
    await expect(audioSubsModal.getByRole('button', { name: /Spanish/ })).toHaveCount(0);

    await audioSubsModal.getByRole('button', { name: /French/ }).click();
    await page.getByTestId('close-audio-subs-modal').click();
    await page.getByTestId('player-settings-button').click();
    await expect(page.getByTestId('audio-subs-status')).toContainText('French');
  });

  test('should expose only advertised HLS qualities and never fabricate missing renditions', async ({ page, request }) => {
    // 1. Verify /api/hls-master builds a valid multi-bitrate ABR playlist
    const variantsPayload = Buffer.from(
      JSON.stringify([
        { height: 720, width: 1280, bandwidth: 2800000, url: 'https://stub.local/720.m3u8' },
        { height: 480, width: 854, bandwidth: 1200000, url: 'https://stub.local/480.m3u8' }
      ]),
      'utf8'
    ).toString('base64url');
    const masterRes = await request.get(`/api/hls-master?v=${variantsPayload}`);
    expect(masterRes.ok()).toBeTruthy();
    const masterText = await masterRes.text();
    expect(masterText).toContain('#EXTM3U');
    expect(masterText).toContain('RESOLUTION=1280x720');
    expect(masterText).toContain('RESOLUTION=854x480');

    // 2. Stub a multi-variant master stream for player playback
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/master.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmaster.m3u8'],
          subtitles: [],
          youtubeId: '',
          title: 'Multi Quality Stub',
          timestamp: Date.now()
        })
      })
    );
    await page.route('**/api/hls-proxy*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.includes('master')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/vnd.apple.mpegurl',
          body: [
            '#EXTM3U',
            '#EXT-X-VERSION:3',
            '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,NAME="1080p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv1080.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,NAME="720p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv720.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480,NAME="480p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv480.m3u8'
          ].join('\n')
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      });
    });

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();
    await modal.locator('video').first().evaluate((video) => {
      Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 });
      Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 });
      video.dispatchEvent(new Event('resize'));
    });

    // The menu must reflect the manifest variants, not a fixed list of quality labels.
    await page.getByTestId('player-settings-button').click();
    const settingsMenu = page.getByTestId('player-settings-menu');
    const qualityBtn = settingsMenu.getByTestId('player-quality-button');
    await expect(qualityBtn).toBeVisible({ timeout: 10000 });
    await qualityBtn.click();

    const qualityMenu = settingsMenu.getByTestId('player-quality-menu');
    await expect(qualityMenu).toBeVisible();
    await expect(page.getByTestId('decoded-resolution')).toContainText('1920×1080');
    await expect(qualityMenu.getByTestId('quality-option-auto')).toBeVisible();
    await expect(qualityMenu.getByTestId('quality-option-1080p')).toBeVisible();
    await expect(qualityMenu.getByTestId('quality-option-720p')).toBeVisible();
    await expect(qualityMenu.getByTestId('quality-option-480p')).toBeVisible();
    await expect(qualityMenu.getByTestId('quality-option-4K')).toBeDisabled();
    await expect(qualityMenu.getByTestId('quality-option-360p')).toHaveCount(0);

    // Selectable qualities correspond to real variants in the stubbed manifest.
    await qualityMenu.getByTestId('quality-option-1080p').click();
    await expect(page.getByTestId('quality-status')).toHaveText('Target 1080p');

    await page.getByTestId('player-settings-button').click();
    await qualityBtn.click();
    await settingsMenu.getByTestId('player-quality-menu').getByTestId('quality-option-480p').click();
    await expect(page.getByTestId('quality-status')).toHaveText('Target 480p');

    await page.getByTestId('player-settings-button').click();
    await settingsMenu.getByTestId('player-quality-button').click();
    const qualityOptions = settingsMenu.getByTestId('player-quality-menu');
    await expect(qualityOptions.getByTestId('quality-option-4K')).toBeDisabled();
    await expect(qualityOptions.getByTestId('quality-option-1080p')).toBeVisible();
    await expect(qualityOptions.getByTestId('quality-option-720p')).toBeVisible();
    await expect(qualityOptions.getByTestId('quality-option-480p')).toBeVisible();
    await expect(qualityOptions.getByTestId('quality-option-360p')).toHaveCount(0);
    await qualityOptions.getByTestId('quality-option-720p').click();
    await expect(page.getByTestId('quality-status')).toHaveText('Target 720p');
  });

  test('should keep mobile portrait settings menu unclipped and landscape player uncramped', async ({ page }) => {
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/mobile.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmobile.m3u8'],
          subtitles: [],
          dubTracks: [
            {
              id: 'orig:ja:0',
              lang: 'ja',
              languageName: 'Japanese',
              nativeName: '日本語',
              label: 'Japanese (Original Audio)',
              sourceType: 'provider-stream',
              streamUrl: '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fmobile.m3u8',
              isOriginal: true,
              provider: 'Primary Stream'
            }
          ],
          youtubeId: '',
          title: 'Your Name',
          timestamp: Date.now()
        })
      })
    );
    await page.route('**/api/dub-languages*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ dubTracks: [] }) })
    );
    await page.route('**/api/hls-proxy*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      })
    );

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();

    // 1. Portrait mobile (390x844 & 320x568): Settings menu must stay cleanly inside horizontal viewport bounds
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(vp);
      const settingsBtn = page.getByTestId('player-settings-button');
      await expect(settingsBtn).toBeVisible();
      if (!(await page.getByTestId('player-settings-menu').isVisible())) {
        await settingsBtn.click();
      }
      const settingsMenu = page.getByTestId('player-settings-menu');
      await expect(settingsMenu).toBeVisible();

      const box = await settingsMenu.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      }
      await settingsBtn.click();
      await expect(settingsMenu).toHaveCount(0);
    }

    // 2. Landscape mobile (844x390): Video frame must not be squeezed into a tiny strip and must have zero horizontal overflow
    await page.setViewportSize({ width: 844, height: 390 });
    const landscapeMetrics = await modal.evaluate((el) => {
      const container = el.querySelector('.flix-player-container') as HTMLElement | null;
      const frame = el.querySelector('.flix-player-frame') as HTMLElement | null;
      const header = el.querySelector('.flix-player-header') as HTMLElement | null;
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        containerWidth: container ? Math.round(container.getBoundingClientRect().width) : 0,
        frameWidth: frame ? Math.round(frame.getBoundingClientRect().width) : 0,
        frameHeight: frame ? Math.round(frame.getBoundingClientRect().height) : 0,
        headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0
      };
    });
    expect(landscapeMetrics.scrollWidth).toBeLessThanOrEqual(landscapeMetrics.clientWidth);
    expect(landscapeMetrics.containerWidth).toBeGreaterThan(600);
    expect(landscapeMetrics.frameWidth).toBeGreaterThan(450);
    expect(landscapeMetrics.frameHeight).toBeGreaterThan(220);
    expect(landscapeMetrics.headerHeight).toBeLessThanOrEqual(72);
  });

  test('should preserve playback timestamp and Hindi dub across language and server switching', async ({ page }) => {
    await page.route('**/api/resolve-stream*', (route) => {
      const reqUrl = route.request().url();
      const server = new URL(reqUrl).searchParams.get('server') || 'nitro';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: [`https://stub.local/${server}-orig.m3u8`],
          proxiedStreams: [`/api/hls-proxy?url=${encodeURIComponent(`https://stub.local/${server}-orig.m3u8`)}`],
          subtitles: [],
          dubTracks: [
            {
              id: `${server}:orig:en`,
              lang: 'en',
              languageName: 'English',
              nativeName: 'English',
              label: 'English (Original Audio)',
              sourceType: 'provider-stream',
              streamUrl: `/api/hls-proxy?url=${encodeURIComponent(`https://stub.local/${server}-orig.m3u8`)}`,
              isOriginal: true,
              provider: 'Primary Stream'
            },
            {
              id: `${server}:hi:dub`,
              lang: 'hi',
              languageName: 'Hindi',
              nativeName: 'हिन्दी',
              label: 'Hindi (हिन्दी) · Dubbed',
              sourceType: 'hls-dub',
              streamUrl: `/api/hls-proxy?url=${encodeURIComponent(`https://stub.local/${server}-hindi.m3u8`)}`,
              isOriginal: false,
              provider: 'Multi-Audio HLS'
            }
          ],
          originalLanguage: { code: 'en', name: 'English', nativeName: 'English' },
          youtubeId: '',
          title: 'Resume Verification Stub',
          timestamp: Date.now()
        })
      });
    });

    await page.route('**/api/dub-languages*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ dubTracks: [] })
      })
    );

    const pendingRouteResolvers: Array<() => void> = [];
    page.once('close', () => {
      for (const resolve of pendingRouteResolvers) resolve();
    });

    await page.route('**/api/hls-proxy*', async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.includes('seg.ts')) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 6000);
          pendingRouteResolvers.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
        await route.abort().catch(() => {});
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: [
          '#EXTM3U',
          '#EXT-X-VERSION:3',
          '#EXT-X-TARGETDURATION:10',
          '#EXTINF:10.0,',
          '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fseg.ts',
          '#EXT-X-ENDLIST'
        ].join('\n')
      });
    });

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();

    const modal = page.getByTestId('video-player-modal');
    await expect(modal).toBeVisible();

    // Simulate active playback at 01:15 (75s) out of 10:00 (600s) with writable currentTime & duration
    await modal.locator('video').first().evaluate((video) => {
      let trackedTime = 75;
      Object.defineProperty(video, 'duration', { configurable: true, get: () => 600 });
      Object.defineProperty(video, 'currentTime', {
        configurable: true,
        get: () => trackedTime,
        set: (val) => {
          trackedTime = Number(val) || 0;
        }
      });
      video.dispatchEvent(new Event('loadedmetadata'));
      video.dispatchEvent(new Event('timeupdate'));
    });

    await expect(page.getByTestId('playback-time')).toContainText('1:15 / 10:00');

    // 1. Switch Dub Language to Hindi and fire loadeddata on newly mounted stream
    const hindiChip = page.getByTestId('dub-chip-hi-nitro:hi:dub');
    await expect(hindiChip).toBeVisible();
    await hindiChip.click();

    await modal.locator('video').first().evaluate((video) => {
      video.dispatchEvent(new Event('loadedmetadata'));
      video.dispatchEvent(new Event('loadeddata'));
    });

    // Display timestamp must stay at 1:15 instead of resetting to 0:00
    await expect(page.getByTestId('playback-time')).toContainText('1:15 / 10:00');
    const restoredAfterDub = await modal.locator('video').first().evaluate((v) => (v as HTMLVideoElement).currentTime);
    expect(restoredAfterDub).toBeGreaterThanOrEqual(74);

    // 2. Switch Server to Mahalala and verify BOTH timestamp (1:15) AND Hindi dub stay active
    await page.getByTestId('player-settings-button').click();
    await page.getByTestId('player-server-drawer-btn').click();
    await page.getByTestId('server-card-mahalala').click();

    await expect(page.getByTestId('dub-chip-hi-mahalala:hi:dub')).toHaveAttribute('aria-pressed', 'true');

    await modal.locator('video').first().evaluate((video) => {
      video.dispatchEvent(new Event('loadedmetadata'));
      video.dispatchEvent(new Event('loadeddata'));
    });

    await expect(page.getByTestId('playback-time')).toContainText('1:15 / 10:00');
    const restoredAfterServer = await modal.locator('video').first().evaluate((v) => (v as HTMLVideoElement).currentTime);
    expect(restoredAfterServer).toBeGreaterThanOrEqual(74);
  });

  test('should support full 4K, 1080p, 720p, 480p, 360p quality ladder and prioritize highest bitrate first in backend M3U8', async ({ page, request }) => {
    // 1. Verify /api/hls-master prioritizes 4K -> 1080p -> 720p -> 480p -> 360p even when unsorted
    const variantsPayload = Buffer.from(
      JSON.stringify([
        { height: 360, width: 640, bandwidth: 700000, url: 'https://stub.local/360.m3u8' },
        { height: 2160, width: 3840, bandwidth: 9000000, url: 'https://stub.local/2160.m3u8' },
        { height: 720, width: 1280, bandwidth: 2800000, url: 'https://stub.local/720.m3u8' },
        { height: 1080, width: 1920, bandwidth: 5000000, url: 'https://stub.local/1080.m3u8' },
        { height: 480, width: 854, bandwidth: 1200000, url: 'https://stub.local/480.m3u8' }
      ]),
      'utf8'
    ).toString('base64url');
    const masterRes = await request.get(`/api/hls-master?v=${variantsPayload}`);
    expect(masterRes.ok()).toBeTruthy();
    const masterText = await masterRes.text();
    const idx2160 = masterText.indexOf('RESOLUTION=3840x2160');
    const idx1080 = masterText.indexOf('RESOLUTION=1920x1080');
    const idx720 = masterText.indexOf('RESOLUTION=1280x720');
    const idx480 = masterText.indexOf('RESOLUTION=854x480');
    const idx360 = masterText.indexOf('RESOLUTION=640x360');
    expect(idx2160).toBeGreaterThan(0);
    expect(idx2160).toBeLessThan(idx1080);
    expect(idx1080).toBeLessThan(idx720);
    expect(idx720).toBeLessThan(idx480);
    expect(idx480).toBeLessThan(idx360);

    // 2. Verify all 5 tiers (4K Ultra HD through 360p) appear enabled & selectable in player settings
    await page.route('**/api/resolve-stream*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          streams: ['https://stub.local/all-tiers-master.m3u8'],
          proxiedStreams: ['/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fall-tiers-master.m3u8'],
          subtitles: [],
          youtubeId: '',
          title: 'All Tiers Stub',
          timestamp: Date.now()
        })
      })
    );
    await page.route('**/api/hls-proxy*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.includes('master')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/vnd.apple.mpegurl',
          body: [
            '#EXTM3U',
            '#EXT-X-VERSION:3',
            '#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160,NAME="4K"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv2160.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,NAME="1080p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv1080.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,NAME="720p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv720.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480,NAME="480p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv480.m3u8',
            '#EXT-X-STREAM-INF:BANDWIDTH=700000,RESOLUTION=640x360,NAME="360p"',
            '/api/hls-proxy?url=https%3A%2F%2Fstub.local%2Fv360.m3u8'
          ].join('\n')
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/vnd.apple.mpegurl',
        body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-ENDLIST\n'
      });
    });

    const popularCard = await firstPopularMediaCard(page);
    await popularCard.getByRole('button', { name: /^Play/ }).click();
    await expect(page.getByTestId('video-player-modal')).toBeVisible();

    await page.getByTestId('player-settings-button').click();
    const settingsMenu = page.getByTestId('player-settings-menu');
    await settingsMenu.getByTestId('player-quality-button').click();
    const qualityMenu = settingsMenu.getByTestId('player-quality-menu');

    for (const label of ['4K', '1080p', '720p', '480p', '360p']) {
      const opt = qualityMenu.getByTestId(`quality-option-${label}`);
      await expect(opt).toBeVisible();
      await expect(opt).toBeEnabled();
    }

    await qualityMenu.getByTestId('quality-option-4K').click();
    await expect(page.getByTestId('quality-status')).toHaveText('Target 4K');

    await page.getByTestId('player-settings-button').click();
    await settingsMenu.getByTestId('player-quality-button').click();
    await settingsMenu.getByTestId('player-quality-menu').getByTestId('quality-option-360p').click();
    await expect(page.getByTestId('quality-status')).toHaveText('Target 360p');
  });

  test('should enforce /api/img SSRF protection and render visible card thumbnails without broken icons', async ({ page, request }) => {
    const ssrfLoopback = await request.get('/api/img?url=http%3A%2F%2F127.0.0.1%3A3000%2Fsecret');
    expect(ssrfLoopback.status()).toBe(400);

    const ssrfLocalhost = await request.get('/api/img?url=http%3A%2F%2Flocalhost%2Fsecret');
    expect(ssrfLocalhost.status()).toBe(400);

    await expect(page.locator('[data-testid="media-card-poster"] img').first()).toBeVisible();
    await page.waitForTimeout(1000);
    const thumbHealth = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('[data-testid="media-card-poster"] img')).slice(0, 12) as HTMLImageElement[];
      const loaded = imgs.filter((img) => img.complete && img.naturalWidth > 0).length;
      return { checked: imgs.length, loaded };
    });
    expect(thumbHealth.checked).toBeGreaterThan(0);
    expect(thumbHealth.loaded).toBeGreaterThan(0);
  });
});
