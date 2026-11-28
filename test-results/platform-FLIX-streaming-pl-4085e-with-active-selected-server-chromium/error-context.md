# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> FLIX streaming platform >> should open Server drawer in video player showing all 20 servers with active selected server
- Location: tests/platform.spec.ts:1037:3

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:4173/
Call log:
  - navigating to "http://localhost:4173/", waiting until "load"

```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | 
  3   | async function openExplore(page: import('@playwright/test').Page) {
  4   |   await page.getByRole('button', { name: 'Account profile' }).click();
  5   |   await page.getByRole('button', { name: 'Explore options' }).click();
  6   | }
  7   | 
  8   | async function firstPopularMediaCard(page: import('@playwright/test').Page) {
  9   |   const row = page
  10  |     .locator('.flix-media-row')
  11  |     .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) });
  12  |   const card = row.locator('article').first();
  13  |   await card.waitFor({ state: 'visible' });
  14  |   await expect.poll(async () => {
  15  |     await card.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  16  |     const box = await card.boundingBox();
  17  |     return box ? Math.round(box.y) : 0;
  18  |   }).toBeGreaterThanOrEqual(110);
  19  |   await card.getByTestId('media-card-poster').focus();
  20  |   await card.hover();
  21  |   return card;
  22  | }
  23  | 
  24  | test.describe('FLIX streaming platform', () => {
  25  |   test.beforeEach(async ({ page }) => {
> 26  |     await page.goto('/');
      |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:4173/
  27  |   });
  28  | 
  29  |   test('should open OTT platforms from Explore options', async ({ page }) => {
  30  |     await openExplore(page);
  31  |     await page.getByTestId('navbar-ott-modal-trigger').click();
  32  | 
  33  |     const ottDialog = page.getByRole('dialog', { name: /OTT Platforms/i });
  34  |     await expect(ottDialog).toBeVisible();
  35  |     await expect(page.getByText('Amazon Prime Video').first()).toBeVisible();
  36  |     await expect(page.getByText('Crunchyroll').first()).toBeVisible();
  37  |   });
  38  | 
  39  |   test('should load the Nova-style homepage shelves with FLIX branding', async ({ page }) => {
  40  |     // Check page title
  41  |     await expect(page).toHaveTitle(/FLIX — Discover your next favorite/);
  42  | 
  43  |     // Check the FLIX brand mark
  44  |     const brand = page.locator('text=FLIX').first();
  45  |     await expect(brand).toBeVisible();
  46  | 
  47  |     // Check navigation links
  48  |     await expect(page.locator('button:has-text("Home")').first()).toBeVisible();
  49  |     await expect(page.locator('button:has-text("Series")').first()).toBeVisible();
  50  |     await expect(page.locator('button:has-text("Movies")').first()).toBeVisible();
  51  |     const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
  52  |     await expect(primaryNav.getByRole('button', { name: 'Next Page' })).toBeVisible();
  53  |     await expect(primaryNav.getByRole('button', { name: 'Bollywood' })).toBeVisible();
  54  |     await expect(primaryNav.getByRole('button', { name: 'Anime' })).toBeVisible();
  55  |     await expect(primaryNav.getByRole('button')).toHaveCount(6);
  56  |     await expect.poll(() => primaryNav.evaluate((nav) => Math.round(nav.getBoundingClientRect().height)))
  57  |       .toBe(40);
  58  |     await expect(page.locator('header').getByRole('button', { name: 'Explore options' })).toHaveCount(0);
  59  |     await page.getByRole('button', { name: 'Account profile' }).click();
  60  |     await expect(page.getByRole('button', { name: /My List \(/ })).toBeVisible();
  61  |     await page.keyboard.press('Escape');
  62  | 
  63  |     await primaryNav.getByRole('button', { name: 'Next Page' }).click();
  64  |     await expect(page.getByRole('heading', { name: 'Next Page' })).toBeVisible();
  65  |     await primaryNav.getByRole('button', { name: 'Home' }).click();
  66  | 
  67  |     await page.getByRole('button', { name: 'Search titles' }).click();
  68  |     const searchInput = page.getByRole('textbox', { name: 'Search movies and series' });
  69  |     await expect(searchInput).toBeVisible();
  70  |     await expect(primaryNav.getByRole('button', { name: 'Anime' })).toBeVisible();
  71  |     const searchTop = await searchInput.evaluate((input) => input.getBoundingClientRect().top);
  72  |     const headerBottom = await page.locator('header').evaluate((header) => header.getBoundingClientRect().bottom);
  73  |     expect(searchTop).toBeGreaterThanOrEqual(headerBottom);
  74  |     await page.keyboard.press('Escape');
  75  |     await expect(searchInput).toBeHidden();
  76  | 
  77  |     await openExplore(page);
  78  |     await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Bollywood', exact: true })).toBeVisible();
  79  |     await expect(page.getByRole('button', { name: 'Sports', exact: true })).toBeVisible();
  80  |     await expect(page.locator('#flix-explore-menu').getByRole('button', { name: 'Anime', exact: true })).toBeVisible();
  81  |     await expect(page.getByRole('button', { name: 'Asian Drama', exact: true })).toBeVisible();
  82  |     await expect(page.getByRole('button', { name: 'A-Z', exact: true })).toBeVisible();
  83  |     await expect(page.getByTestId('navbar-ott-modal-trigger')).toBeVisible();
  84  |     await page.keyboard.press('Escape');
  85  | 
  86  |     await page.setViewportSize({ width: 1750, height: 768 });
  87  |     await expect(page.locator('.flix-hero')).toBeVisible();
  88  |     const homeShelfHeadings = page.locator('.flix-home-feed .flix-media-row h2');
  89  |     await expect(homeShelfHeadings.nth(0)).toHaveText('Top 10 today');
  90  |     await expect(page.locator('.flix-personalized-row h2')).toBeVisible();
  91  |     await expect(homeShelfHeadings.nth(1)).toHaveText('Popular movies');
  92  |     await expect(homeShelfHeadings.nth(2)).toHaveText('Top rated series');
  93  |     await expect(homeShelfHeadings.nth(3)).toHaveText('New releases');
  94  |     await expect(homeShelfHeadings).toHaveCount(4);
  95  |     await expect(page.getByRole('button', { name: 'Next Page', exact: true }).last()).toBeVisible();
  96  |     await expect(searchInput).toBeHidden();
  97  |     await expect(page.locator('.flix-top10-card')).toHaveCount(10);
  98  |     const popularRow = page
  99  |       .locator('.flix-media-row')
  100 |       .filter({ has: page.getByRole('heading', { name: 'Popular movies', exact: true }) });
  101 |     await expect(popularRow.locator('article')).toHaveCount(8);
  102 | 
  103 |     await page.setViewportSize({ width: 920, height: 538 });
  104 |     const heroGeometry = await page.evaluate(() => {
  105 |       const bounds = (selector: string) => {
  106 |         const element = document.querySelector(selector);
  107 |         if (!element) throw new Error(`Missing homepage element: ${selector}`);
  108 |         const rect = element.getBoundingClientRect();
  109 |         return {
  110 |           y: Math.round(rect.y),
  111 |           width: Math.round(rect.width),
  112 |           height: Math.round(rect.height)
  113 |         };
  114 |       };
  115 |       return {
  116 |         feed: bounds('.flix-home-feed'),
  117 |         firstRow: bounds('.flix-home-feed > .flix-media-row'),
  118 |         featured: bounds('.flix-featured-card'),
  119 |         popularMovie: bounds('.flix-home-feed .flix-media-row:nth-of-type(3) .media-card-frame')
  120 |       };
  121 |     });
  122 |     expect(heroGeometry.firstRow.y).toBeGreaterThanOrEqual(420);
  123 |     expect(heroGeometry.featured.width).toBe(316);
  124 |     expect(heroGeometry.popularMovie.width).toBe(180);
  125 | 
  126 |     const mediaCards = page.locator('.media-card-frame');
```