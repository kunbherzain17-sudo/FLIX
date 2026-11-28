# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> FLIX streaming platform >> should expose only advertised HLS qualities and never fabricate missing renditions
- Location: tests/platform.spec.ts:1326:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.waitFor: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('.flix-media-row').filter({ has: getByRole('heading', { name: 'Popular movies', exact: true }) }).locator('article').first() to be visible

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - banner [ref=e4]:
    - generic [ref=e5]:
      - button "FLIX home" [ref=e7] [cursor=pointer]:
        - generic [ref=e8]: FLIX
      - generic [ref=e9]:
        - button "Search titles" [ref=e12] [cursor=pointer]
        - button "Account profile" [ref=e17] [cursor=pointer]
      - navigation "Primary Navigation" [ref=e22]:
        - button "Home" [ref=e23] [cursor=pointer]
        - button "Movies" [ref=e24] [cursor=pointer]
        - button "Series" [ref=e25] [cursor=pointer]
        - button "Next Page" [ref=e26] [cursor=pointer]
        - button "Bollywood" [ref=e27] [cursor=pointer]
        - button "Anime" [ref=e28] [cursor=pointer]
  - main [ref=e29]:
    - generic [ref=e30]:
      - generic [ref=e31]:
        - img "You Can See Everything" [ref=e33]
        - generic [ref=e35]:
          - heading [level=1] [ref=e36]:
            - img "You Can See Everything" [ref=e37]
          - generic [ref=e38]:
            - generic [ref=e39]: "2026"
            - generic [aria-hidden] [ref=e40]: ·
            - generic [ref=e41]: Movie
            - generic [aria-hidden] [ref=e42]: ·
            - generic [ref=e43]: ★ 7.7
          - paragraph [ref=e44]: Thirty-four days before she's sent to prison, notorious Silicon Valley founder Elizabeth Holmes invites a skeptical film crew to document her every move. What begins as an intimate portrait of an enigmatic felon becomes a mind-bending three-year journey into the abyss.
          - generic [ref=e45]:
            - generic [ref=e46]:
              - button "Play You Can See Everything" [ref=e47]:
                - generic [ref=e50]: Play
              - button "Add to My List" [ref=e51]:
                - generic [ref=e53]: My List
              - button "More information about You Can See Everything" [ref=e54]
            - generic [ref=e57]:
              - group "Featured titles" [ref=e58]:
                - button "Show featured title 1" [ref=e59]
                - button "Show featured title 2" [ref=e60]
                - button "Show featured title 3" [ref=e61]
                - button "Show featured title 4" [ref=e62]
                - button "Show featured title 5" [ref=e63]
              - button "Pause featured titles" [ref=e64]
      - generic [ref=e68]:
        - generic [ref=e69]:
          - generic [ref=e70]: Recommendations for
          - combobox "Recommendation region" [ref=e71]:
            - option "Global"
            - option "Pakistan"
            - option "Indonesia"
            - option "India"
            - option "Bangladesh"
            - option "United States" [selected]
            - option "United Kingdom"
            - option "Canada"
            - option "Australia"
            - option "United Arab Emirates"
            - option "Saudi Arabia"
            - option "Japan"
            - option "South Korea"
            - option "China"
            - option "Hong Kong"
            - option "Taiwan"
            - option "Philippines"
            - option "Thailand"
            - option "Vietnam"
            - option "Malaysia"
            - option "Singapore"
            - option "Nigeria"
            - option "South Africa"
            - option "Egypt"
            - option "Kenya"
            - option "Brazil"
            - option "Mexico"
            - option "Argentina"
            - option "Colombia"
            - option "Chile"
            - option "New Zealand"
            - option "Spain"
            - option "Italy"
            - option "Netherlands"
            - option "France"
            - option "Germany"
            - option "Sweden"
            - option "Norway"
            - option "Poland"
            - option "Russia"
            - option "Turkey"
        - generic [ref=e72]:
          - heading "Top 10 in United States today" [level=2] [ref=e75]
          - generic [ref=e77]:
            - article [ref=e78]:
              - generic [aria-hidden]: "1"
              - generic [ref=e79]:
                - button "Start playback for New Girl" [ref=e80] [cursor=pointer]:
                  - img "New Girl" [ref=e81]
                - generic:
                  - button "Play New Girl"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e82]:
              - generic [aria-hidden]: "2"
              - generic [ref=e83]:
                - button "Start playback for The Wire" [ref=e84] [cursor=pointer]:
                  - img "The Wire" [ref=e85]
                - generic:
                  - button "Play The Wire"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e86]:
              - generic [aria-hidden]: "3"
              - generic [ref=e87]:
                - button "Start playback for The Gilded Age" [ref=e88] [cursor=pointer]:
                  - img "The Gilded Age" [ref=e89]
                - generic:
                  - button "Play The Gilded Age"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e90]:
              - generic [aria-hidden]: "4"
              - generic [ref=e91]:
                - button "Start playback for Two and a Half Men" [ref=e92] [cursor=pointer]:
                  - img "Two and a Half Men" [ref=e93]
                - generic:
                  - button "Play Two and a Half Men"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e94]:
              - generic [aria-hidden]: "5"
              - generic [ref=e95]:
                - button "Start playback for The Rookie" [ref=e96] [cursor=pointer]:
                  - img "The Rookie" [ref=e97]
                - generic:
                  - button "Play The Rookie"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e98]:
              - generic [aria-hidden]: "6"
              - generic [ref=e99]:
                - 'button "Start playback for The Lord of the Rings: The Rings of Power" [ref=e100] [cursor=pointer]':
                  - 'img "The Lord of the Rings: The Rings of Power" [ref=e101]'
                - generic:
                  - 'button "Play The Lord of the Rings: The Rings of Power"'
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e102]:
              - generic [aria-hidden]: "7"
              - generic [ref=e103]:
                - button "Start playback for Eureka" [ref=e104] [cursor=pointer]:
                  - img "Eureka" [ref=e105]
                - generic:
                  - button "Play Eureka"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e106]:
              - generic [aria-hidden]: "8"
              - generic [ref=e107]:
                - button "Start playback for American Horror Story" [ref=e108] [cursor=pointer]:
                  - img "American Horror Story" [ref=e109]
                - generic:
                  - button "Play American Horror Story"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e110]:
              - generic [aria-hidden]: "9"
              - generic [ref=e111]:
                - button "Start playback for How I Met Your Mother" [ref=e112] [cursor=pointer]:
                  - img "How I Met Your Mother" [ref=e113]
                - generic:
                  - button "Play How I Met Your Mother"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
            - article [ref=e114]:
              - generic [aria-hidden]: "10"
              - generic [ref=e115]:
                - button "Start playback for The Mentalist" [ref=e116] [cursor=pointer]:
                  - img "The Mentalist" [ref=e117]
                - generic:
                  - button "Play The Mentalist"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
        - generic [ref=e118]:
          - 'heading "Recommended for you Demon Slayer: Kimetsu no Yaiba" [level=2] [ref=e120]':
            - generic [ref=e121]: Recommended for you
            - generic [ref=e122]: "Demon Slayer: Kimetsu no Yaiba"
          - generic [ref=e123]:
            - article [ref=e124]:
              - generic [ref=e125]:
                - 'button "Start playback for Demon Slayer: Kimetsu no Yaiba" [ref=e126] [cursor=pointer]':
                  - 'img "Demon Slayer: Kimetsu no Yaiba" [ref=e127]'
                - generic:
                  - 'button "Play Demon Slayer: Kimetsu no Yaiba"'
                  - button "Add to My List"
                  - button "Liked"
                  - button "More details"
              - generic [ref=e128]:
                - generic [ref=e129]:
                  - 'button "Demon Slayer: Kimetsu no Yaiba" [ref=e130]'
                  - generic [ref=e131]:
                    - generic [ref=e132]: "2019"
                    - generic [aria-hidden] [ref=e133]: ·
                    - generic [aria-hidden] [ref=e134]: ★
                    - text: "8.7"
                - paragraph [ref=e135]: It is the Taisho Period in Japan. Tanjiro, a kindhearted boy who sells charcoal for a living, finds his family slaughtered by a demon. To make matters worse, his younger sister Nezuko, the sole survivor, has been transformed into a demon herself. Though devastated by this grim reality, Tanjiro resolves to become a “demon slayer” so that he can turn his sister back into a human, and kill the demon that massacred his family.
            - article [ref=e136]:
              - generic [ref=e137]:
                - button "Start playback for Spirited Away" [ref=e138] [cursor=pointer]:
                  - img "Spirited Away" [ref=e139]
                - generic:
                  - button "Play Spirited Away"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e140]:
                - generic [ref=e141]:
                  - button "Spirited Away" [ref=e142]
                  - generic [ref=e143]:
                    - generic [aria-hidden] [ref=e144]: ★
                    - text: "8.5"
                - paragraph [ref=e145]: 2001 · Anime
            - article [ref=e146]:
              - generic [ref=e147]:
                - button "Start playback for Solo Leveling" [ref=e148] [cursor=pointer]:
                  - img "Solo Leveling" [ref=e149]
                - generic:
                  - button "Play Solo Leveling"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e150]:
                - generic [ref=e151]:
                  - button "Solo Leveling" [ref=e152]
                  - generic [ref=e153]:
                    - generic [aria-hidden] [ref=e154]: ★
                    - text: "8.6"
                - paragraph [ref=e155]: 2024 · Anime
            - article [ref=e156]:
              - generic [ref=e157]:
                - button "Start playback for Princess Mononoke" [ref=e158] [cursor=pointer]:
                  - img "Princess Mononoke" [ref=e159]
                - generic:
                  - button "Play Princess Mononoke"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e160]:
                - generic [ref=e161]:
                  - button "Princess Mononoke" [ref=e162]
                  - generic [ref=e163]:
                    - generic [aria-hidden] [ref=e164]: ★
                    - text: "8.3"
                - paragraph [ref=e165]: 1997 · Anime
            - article [ref=e166]:
              - generic [ref=e167]:
                - button "Start playback for Castle in the Sky" [ref=e168] [cursor=pointer]:
                  - img "Castle in the Sky" [ref=e169]
                - generic:
                  - button "Play Castle in the Sky"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e170]:
                - generic [ref=e171]:
                  - button "Castle in the Sky" [ref=e172]
                  - generic [ref=e173]:
                    - generic [aria-hidden] [ref=e174]: ★
                    - text: "7.9"
                - paragraph [ref=e175]: 1986 · Anime
            - article [ref=e176]:
              - generic [ref=e177]:
                - button "Start playback for Re:Zero kara Hajimeru Isekai Seikatsu 4th Season" [ref=e178] [cursor=pointer]:
                  - img "Re:Zero kara Hajimeru Isekai Seikatsu 4th Season" [ref=e179]
                - generic:
                  - button "Play Re:Zero kara Hajimeru Isekai Seikatsu 4th Season"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e180]:
                - generic [ref=e181]:
                  - button "Re:Zero kara Hajimeru Isekai Seikatsu 4th Season" [ref=e182]
                  - generic [ref=e183]:
                    - generic [aria-hidden] [ref=e184]: ★
                    - text: "8.3"
                - paragraph [ref=e185]: 2026 · Anime
            - article [ref=e186]:
              - generic [ref=e187]:
                - button "Start playback for The Cat Returns" [ref=e188] [cursor=pointer]:
                  - img "The Cat Returns" [ref=e189]
                - generic:
                  - button "Play The Cat Returns"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e190]:
                - generic [ref=e191]:
                  - button "The Cat Returns" [ref=e192]
                  - generic [ref=e193]:
                    - generic [aria-hidden] [ref=e194]: ★
                    - text: "7.2"
                - paragraph [ref=e195]: 2002 · Anime
            - article [ref=e196]:
              - generic [ref=e197]:
                - button "Start playback for Howl's Moving Castle" [ref=e198] [cursor=pointer]:
                  - img "Howl's Moving Castle" [ref=e199]
                - generic:
                  - button "Play Howl's Moving Castle"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e200]:
                - generic [ref=e201]:
                  - button "Howl's Moving Castle" [ref=e202]
                  - generic [ref=e203]:
                    - generic [aria-hidden] [ref=e204]: ★
                    - text: "8.3"
                - paragraph [ref=e205]: 2004 · Anime
            - article [ref=e206]:
              - generic [ref=e207]:
                - button "Start playback for One Piece" [ref=e208] [cursor=pointer]:
                  - img "One Piece" [ref=e209]
                - generic:
                  - button "Play One Piece"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e210]:
                - generic [ref=e211]:
                  - button "One Piece" [ref=e212]
                  - generic [ref=e213]:
                    - generic [aria-hidden] [ref=e214]: ★
                    - text: "8.7"
                - paragraph [ref=e215]: 1999 · Anime
            - article [ref=e216]:
              - generic [ref=e217]:
                - 'button "Start playback for The Lord of the Rings: The Fellowship of the Ring" [ref=e218] [cursor=pointer]':
                  - 'img "The Lord of the Rings: The Fellowship of the Ring" [ref=e219]'
                - generic:
                  - 'button "Play The Lord of the Rings: The Fellowship of the Ring"'
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e220]:
                - generic [ref=e221]:
                  - 'button "The Lord of the Rings: The Fellowship of the Ring" [ref=e222]'
                  - generic [ref=e223]:
                    - generic [aria-hidden] [ref=e224]: ★
                    - text: "8.4"
                - paragraph [ref=e225]: 2001 · Adventure
            - article [ref=e226]:
              - generic [ref=e227]:
                - button "Start playback for Your Name (Kimi no Na wa)" [ref=e228] [cursor=pointer]:
                  - img "Your Name (Kimi no Na wa)" [ref=e229]
                - generic:
                  - button "Play Your Name (Kimi no Na wa)"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e230]:
                - generic [ref=e231]:
                  - button "Your Name (Kimi no Na wa)" [ref=e232]
                  - generic [ref=e233]:
                    - generic [aria-hidden] [ref=e234]: ★
                    - text: "8.5"
                - paragraph [ref=e235]: 2016 · Anime
            - article [ref=e236]:
              - generic [ref=e237]:
                - button "Start playback for House of the Dragon" [ref=e238] [cursor=pointer]:
                  - img "House of the Dragon" [ref=e239]
                - generic:
                  - button "Play House of the Dragon"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e240]:
                - generic [ref=e241]:
                  - button "House of the Dragon" [ref=e242]
                  - generic [ref=e243]:
                    - generic [aria-hidden] [ref=e244]: ★
                    - text: "8.4"
                - paragraph [ref=e245]: 2022 · Action
            - article [ref=e246]:
              - generic [ref=e247]:
                - 'button "Start playback for Mushoku Tensei: Isekai Ittara Honki Dasu 3rd Season" [ref=e248] [cursor=pointer]':
                  - 'img "Mushoku Tensei: Isekai Ittara Honki Dasu 3rd Season" [ref=e249]'
                - generic:
                  - 'button "Play Mushoku Tensei: Isekai Ittara Honki Dasu 3rd Season"'
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e250]:
                - generic [ref=e251]:
                  - 'button "Mushoku Tensei: Isekai Ittara Honki Dasu 3rd Season" [ref=e252]'
                  - generic [ref=e253]:
                    - generic [aria-hidden] [ref=e254]: ★
                    - text: "8.3"
                - paragraph [ref=e255]: 2026 · Anime
        - generic [ref=e256]:
          - generic [ref=e258]:
            - heading "Popular in United States" [level=2] [ref=e259]
            - paragraph [ref=e260]: Stories from your region, ranked by popularity
          - button "Scroll right" [ref=e275] [cursor=pointer]
        - generic [ref=e278]:
          - generic [ref=e279]:
            - heading "Popular movies" [level=2] [ref=e281]
            - button "See all" [ref=e282]
          - button "Scroll right" [ref=e299] [cursor=pointer]
        - generic [ref=e302]:
          - generic [ref=e303]:
            - heading "Top rated series" [level=2] [ref=e305]
            - button "See all" [ref=e306]
          - button "Scroll right" [ref=e323] [cursor=pointer]
        - generic [ref=e326]:
          - generic [ref=e327]:
            - heading "New releases" [level=2] [ref=e329]
            - button "See all" [ref=e330]
          - button "Scroll right" [ref=e347] [cursor=pointer]
        - button "Next Page" [ref=e351]
  - contentinfo [ref=e355]:
    - generic [ref=e356]:
      - generic [ref=e357]:
        - generic [ref=e358]: FLIX
        - paragraph [ref=e359]: A place to find your next favorite story.
      - generic [ref=e360]:
        - heading "Browse" [level=2] [ref=e361]
        - button "Pakistani Dramas" [ref=e362] [cursor=pointer]
        - button "Indian Movies & TV" [ref=e363] [cursor=pointer]
        - button "Sports & Cricket" [ref=e364] [cursor=pointer]
        - button "Movies" [ref=e365] [cursor=pointer]
        - button "Series" [ref=e366] [cursor=pointer]
        - button "New & Popular" [ref=e367] [cursor=pointer]
      - generic [ref=e368]:
        - heading "Your library" [level=2] [ref=e369]
        - button "My List" [ref=e370]
        - button "Viewing activity" [ref=e371]
      - generic [ref=e372]:
        - heading "About FLIX" [level=2] [ref=e373]
        - paragraph [ref=e374]: Metadata and artwork are provided by their respective sources.
        - paragraph [ref=e375]: © 2026 FLIX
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
> 13  |   await card.waitFor({ state: 'visible' });
      |              ^ Error: locator.waitFor: Test timeout of 30000ms exceeded.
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
  26  |     await page.goto('/');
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
```