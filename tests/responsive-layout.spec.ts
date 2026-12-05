import { expect, test } from '@playwright/test';

test('keeps the app within phone, tablet, laptop, and desktop viewports', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Stardusty home' })).toBeVisible();

  for (const width of [320, 375, 430, 768, 1024, 1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth
    }));
    expect(dimensions.content, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
  }
});
