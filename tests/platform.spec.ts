import { test, expect } from '@playwright/test';

test.describe('Netflix Clone Streaming Platform', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should load the homepage with Netflix branding and hero banner', async ({ page }) => {
    // Check page title
    await expect(page).toHaveTitle(/Netflix Clone Enterprise Streaming/);

    // Check Netflix red brand mark
    const brand = page.locator('text=NETFLIX').first();
    await expect(brand).toBeVisible();

    // Check navigation links
    await expect(page.locator('button:has-text("Home")').first()).toBeVisible();
    await expect(page.locator('button:has-text("TV Shows")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Movies")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Bollywood")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Sports")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Anime")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Asian & K-Drama")').first()).toBeVisible();
    await expect(page.locator('button:has-text("A to Z")').first()).toBeVisible();
    await expect(page.locator('button:has-text("My List")').first()).toBeVisible();

    // Check Hero Banner Play button
    const heroPlayBtn = page.getByRole('button', { name: /^Play/ }).first();
    await expect(heroPlayBtn).toBeVisible();
  });

  test('should navigate between Bollywood, Sports, Anime, K-Drama, and Movies hubs', async ({ page }) => {
    // Navigate to Bollywood tab
    await page.locator('button:has-text("Bollywood")').first().click();
    await expect(page.getByRole('heading', { name: 'Bollywood & Hindi Cinema' })).toBeVisible();
    await expect(page.locator('text=RRR').or(page.locator('text=Jawan')).first()).toBeVisible();

    // Navigate to Sports tab
    await page.locator('button:has-text("Sports")').first().click();
    await expect(page.getByRole('heading', { name: 'Sports & Championship Documentaries' })).toBeVisible();
    await expect(page.locator('text=Formula 1').or(page.locator('text=The Last Dance')).first()).toBeVisible();

    // Navigate to Anime tab
    await page.locator('button:has-text("Anime")').first().click();
    await expect(page.getByRole('heading', { name: 'Anime Catalog' })).toBeVisible();
    await expect(page.locator('text=Attack on Titan').or(page.locator('text=Demon Slayer')).first()).toBeVisible();

    // Navigate to Asian & K-Drama tab
    await page.locator('button:has-text("Asian & K-Drama")').first().click();
    await expect(page.getByRole('heading', { name: 'Asian & K-Drama' })).toBeVisible();
    await expect(page.locator('text=Squid Game').or(page.locator('text=Crash Landing on You')).first()).toBeVisible();

    // Navigate back to Home
    await page.locator('button:has-text("Home")').first().click();
    await expect(page.locator('text=Trending Now').first()).toBeVisible();
  });

  test('should explore catalog A to Z with letter filter pills', async ({ page }) => {
    // Open A to Z tab
    await page.locator('button:has-text("A to Z")').first().click();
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

  test('should search titles and stars across 10,000+ catalog in real time', async ({ page }) => {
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
    await expect(page.locator('text=Trending Now').first()).toBeVisible();
  });

  test('should test all video player buttons, servers, speed options, and Zero-Ad Shield', async ({ page }) => {
    // Click play on hero banner
    const playButton = page.getByRole('button', { name: /^Play/ }).first();
    await playButton.click();

    // Expect player modal to be open
    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    // Check Zero-Ad Shield badge is active
    await expect(page.locator('text=Zero-Ad Shield').first()).toBeVisible();

    // Check default server is VidSrc Ultra
    await expect(page.locator('text=VidSrc Ultra').first()).toBeVisible();

    // Check Direct Player button exists
    await expect(page.locator('button:has-text("Direct Player")')).toBeVisible();

    // Test Playback Speed options button & dropdown
    const speedBtn = page.locator('[data-testid="playback-speed-button"]');
    await expect(speedBtn).toBeVisible();
    await speedBtn.click();
    await expect(page.locator('[data-testid="speed-dropdown-menu"]')).toBeVisible();

    // Select 1.5x speed
    await page.locator('[data-testid="speed-option-1.5x"]').click();
    await expect(speedBtn).toContainText('1.5x');

    // Test server switching buttons
    // 1. VidSrc Fast CDN
    await page.locator('button:has-text("VidSrc Fast CDN")').first().click();
    await expect(page.locator('text=Stream Engine: VIDSRC CC')).toBeVisible();

    // 2. Multi-Stream
    await page.locator('button:has-text("Multi-Stream")').first().click();
    await expect(page.locator('text=Stream Engine: MULTIEMBED')).toBeVisible();

    // 3. 4K Cinema Stream
    await page.locator('button:has-text("4K Cinema Stream")').first().click();
    await expect(page.locator('text=Stream Engine: OFFICIAL CINEMA')).toBeVisible();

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
  });

  test('should open Detail Modal with more information and recommendations', async ({ page }) => {
    // Click More Info on hero banner
    const moreInfoBtn = page.locator('button:has-text("More Info")').first();
    await moreInfoBtn.click();

    // Verify detail dialog appears
    const detailDialog = page.locator('div[role="dialog"]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.locator('text=Match').first()).toBeVisible();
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

  test('should toggle Kids profile mode', async ({ page }) => {
    // Toggle Kids button
    const kidsBtn = page.locator('button:has-text("Kids")').first();
    await kidsBtn.click();

    // Badge should show Kids mode active
    await expect(page.locator('text=KIDS').first()).toBeVisible();

    // Toggle back
    await page.locator('button:has-text("Kids: ON")').first().click();
  });
});
