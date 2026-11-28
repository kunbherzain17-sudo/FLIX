# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> FLIX streaming platform >> should reveal and hide the episode picker from the player controls
- Location: tests/platform.spec.ts:638:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.hover: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('.flix-media-row').filter({ has: getByRole('heading', { name: 'Top rated series', exact: true }) }).locator('article').first()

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
        - img "Family Guy" [ref=e33]
        - generic [ref=e35]:
          - heading [level=1] [ref=e36]:
            - img "Family Guy" [ref=e37]
          - generic [ref=e38]:
            - generic [ref=e39]: "1999"
            - generic [aria-hidden] [ref=e40]: ·
            - generic [ref=e41]: Series
            - generic [aria-hidden] [ref=e42]: ·
            - generic [ref=e43]: ★ 7.8
          - paragraph [ref=e44]: Sick, twisted, politically incorrect and Freakin' Sweet animated series featuring the adventures of the dysfunctional Griffin family. Bumbling Peter and long-suffering Lois have three kids. Stewie (a brilliant but sadistic baby bent on killing his mother and taking over the world), Meg (the oldest, and is the most unpopular girl in town) and Chris (the middle kid, he's not very bright but has a passion for movies). The final member of the family is Brian - a talking dog and much more than a pet, he keeps Stewie in check whilst sipping Martinis and sorting through his own life issues.
          - generic [ref=e45]:
            - generic [ref=e46]:
              - button "Play Family Guy" [ref=e47]:
                - generic [ref=e50]: Play
              - button "Add to My List" [ref=e51]:
                - generic [ref=e53]: My List
              - button "More information about Family Guy" [ref=e54]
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
          - heading "Recommended for you Harry Potter and the Philosopher's Stone" [level=2] [ref=e120]:
            - generic [ref=e121]: Recommended for you
            - generic [ref=e122]: Harry Potter and the Philosopher's Stone
          - generic [ref=e123]:
            - article [ref=e124]:
              - generic [ref=e125]:
                - button "Start playback for Harry Potter and the Philosopher's Stone" [ref=e126] [cursor=pointer]:
                  - img "Harry Potter and the Philosopher's Stone" [ref=e127]
                - generic:
                  - button "Play Harry Potter and the Philosopher's Stone"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e128]:
                - generic [ref=e129]:
                  - button "Harry Potter and the Philosopher's Stone" [ref=e130]
                  - generic [ref=e131]:
                    - generic [ref=e132]: "2001"
                    - generic [aria-hidden] [ref=e133]: ·
                    - generic [aria-hidden] [ref=e134]: ★
                    - text: "7.9"
                - paragraph [ref=e135]: Harry Potter has lived under the stairs at his aunt and uncle's house his whole life. But on his 11th birthday, he learns he's a powerful wizard—with a place waiting for him at the Hogwarts School of Witchcraft and Wizardry.
            - article [ref=e136]:
              - generic [ref=e137]:
                - 'button "Start playback for The Lord of the Rings: The Return of the King" [ref=e138] [cursor=pointer]':
                  - 'img "The Lord of the Rings: The Return of the King" [ref=e139]'
                - generic:
                  - 'button "Play The Lord of the Rings: The Return of the King"'
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e140]:
                - generic [ref=e141]:
                  - 'button "The Lord of the Rings: The Return of the King" [ref=e142]'
                  - generic [ref=e143]:
                    - generic [aria-hidden] [ref=e144]: ★
                    - text: "8.5"
                - paragraph [ref=e145]: 2003 · Action
            - article [ref=e146]:
              - generic [ref=e147]:
                - button "Start playback for Lost" [ref=e148] [cursor=pointer]:
                  - img "Lost" [ref=e149]
                - generic:
                  - button "Play Lost"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e150]:
                - generic [ref=e151]:
                  - button "Lost" [ref=e152]
                  - generic [ref=e153]:
                    - generic [aria-hidden] [ref=e154]: ★
                    - text: "8.0"
                - paragraph [ref=e155]: 2004 · Action
            - article [ref=e156]:
              - generic [ref=e157]:
                - button "Start playback for Attack on Titan" [ref=e158] [cursor=pointer]:
                  - img "Attack on Titan" [ref=e159]
                - generic:
                  - button "Play Attack on Titan"
                  - button "Remove from My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e160]:
                - generic [ref=e161]:
                  - button "Attack on Titan" [ref=e162]
                  - generic [ref=e163]:
                    - generic [aria-hidden] [ref=e164]: ★
                    - text: "8.7"
                - paragraph [ref=e165]: 2013 · Anime
            - article [ref=e166]:
              - generic [ref=e167]:
                - button "Start playback for The Mandalorian" [ref=e168] [cursor=pointer]:
                  - img "The Mandalorian" [ref=e169]
                - generic:
                  - button "Play The Mandalorian"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e170]:
                - generic [ref=e171]:
                  - button "The Mandalorian" [ref=e172]
                  - generic [ref=e173]:
                    - generic [aria-hidden] [ref=e174]: ★
                    - text: "8.2"
                - paragraph [ref=e175]: 2019 · Adventure
            - article [ref=e176]:
              - generic [ref=e177]:
                - button "Start playback for Hunter x Hunter" [ref=e178] [cursor=pointer]:
                  - img "Hunter x Hunter" [ref=e179]
                - generic:
                  - button "Play Hunter x Hunter"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e180]:
                - generic [ref=e181]:
                  - button "Hunter x Hunter" [ref=e182]
                  - generic [ref=e183]:
                    - generic [aria-hidden] [ref=e184]: ★
                    - text: "8.5"
                - paragraph [ref=e185]: 2011 · Anime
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
                - button "Start playback for Red Shoes and the Seven Dwarfs" [ref=e198] [cursor=pointer]:
                  - img "Red Shoes and the Seven Dwarfs" [ref=e199]
                - generic:
                  - button "Play Red Shoes and the Seven Dwarfs"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e200]:
                - generic [ref=e201]:
                  - button "Red Shoes and the Seven Dwarfs" [ref=e202]
                  - generic [ref=e203]:
                    - generic [aria-hidden] [ref=e204]: ★
                    - text: "7.5"
                - paragraph [ref=e205]: 2019 · K-Drama
            - article [ref=e206]:
              - generic [ref=e207]:
                - button "Start playback for Solo Leveling" [ref=e208] [cursor=pointer]:
                  - img "Solo Leveling" [ref=e209]
                - generic:
                  - button "Play Solo Leveling"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e210]:
                - generic [ref=e211]:
                  - button "Solo Leveling" [ref=e212]
                  - generic [ref=e213]:
                    - generic [aria-hidden] [ref=e214]: ★
                    - text: "8.6"
                - paragraph [ref=e215]: 2024 · Anime
            - article [ref=e216]:
              - generic [ref=e217]:
                - button "Start playback for The Odyssey" [ref=e218] [cursor=pointer]:
                  - img "The Odyssey" [ref=e219]
                - generic:
                  - button "Play The Odyssey"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e220]:
                - generic [ref=e221]:
                  - button "The Odyssey" [ref=e222]
                  - generic [ref=e223]:
                    - generic [aria-hidden] [ref=e224]: ★
                    - text: "8.0"
                - paragraph [ref=e225]: 2026 · Adventure
            - article [ref=e226]:
              - generic [ref=e227]:
                - 'button "Start playback for Ramayana: Rise of a Legend" [ref=e228] [cursor=pointer]':
                  - 'img "Ramayana: Rise of a Legend" [ref=e229]'
                - generic:
                  - 'button "Play Ramayana: Rise of a Legend"'
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e230]:
                - generic [ref=e231]:
                  - 'button "Ramayana: Rise of a Legend" [ref=e232]'
                  - generic [ref=e233]:
                    - generic [aria-hidden] [ref=e234]: ★
                    - text: "7.2"
                - paragraph [ref=e235]: 2026 · Bollywood
            - article [ref=e236]:
              - generic [ref=e237]:
                - button "Start playback for 3 Body Problem" [ref=e238] [cursor=pointer]:
                  - img "3 Body Problem" [ref=e239]
                - generic:
                  - button "Play 3 Body Problem"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e240]:
                - generic [ref=e241]:
                  - button "3 Body Problem" [ref=e242]
                  - generic [ref=e243]:
                    - generic [aria-hidden] [ref=e244]: ★
                    - text: "7.4"
                - paragraph [ref=e245]: 2024 · Adventure
            - article [ref=e246]:
              - generic [ref=e247]:
                - button "Start playback for Howl's Moving Castle" [ref=e248] [cursor=pointer]:
                  - img "Howl's Moving Castle" [ref=e249]
                - generic:
                  - button "Play Howl's Moving Castle"
                  - button "Add to My List"
                  - button "Like"
                  - button "More details"
              - generic [ref=e250]:
                - generic [ref=e251]:
                  - button "Howl's Moving Castle" [ref=e252]
                  - generic [ref=e253]:
                    - generic [aria-hidden] [ref=e254]: ★
                    - text: "8.3"
                - paragraph [ref=e255]: 2004 · Anime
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
  558 |       )
  559 |       .toBeLessThanOrEqual(768);
  560 |     await expect(modal.locator('iframe')).toHaveCount(0);
  561 |     await expect(modal.getByTestId('native-video-player')).toBeVisible();
  562 | 
  563 |     await page.setViewportSize({ width: 390, height: 844 });
  564 |     const mobileToolbar = modal.getByRole('toolbar', { name: 'Playback controls' });
  565 |     expect(
  566 |       await mobileToolbar.evaluate((element) => element.scrollWidth <= element.clientWidth)
  567 |     ).toBe(true);
  568 | 
  569 |     const settingsButton = modal.getByTestId('player-settings-button');
  570 |     await expect(settingsButton).toContainText('Settings');
  571 |     await expect(settingsButton.getByTestId('quality-status')).toHaveCount(0);
  572 |     await expect(modal.getByTestId('quality-status')).toBeVisible();
  573 |     const settingsControlWidth = await modal
  574 |       .locator('.flix-player-settings-control')
  575 |       .evaluate((element) => element.getBoundingClientRect().width);
  576 |     const toolbarWidth = await mobileToolbar.evaluate((element) => element.clientWidth);
  577 |     expect(settingsControlWidth).toBeLessThan(toolbarWidth);
  578 |     await settingsButton.click();
  579 |     const settingsMenu = page.getByTestId('player-settings-menu');
  580 |     await expect(settingsMenu).toBeVisible();
  581 |     await expect(settingsMenu.getByTestId('audio-subs-button')).toBeVisible();
  582 |     await expect(settingsMenu.getByTestId('captions-status')).toContainText('Off');
  583 |     await expect(settingsMenu.getByTestId('auto-switch-toggle')).toBeVisible();
  584 |     await expect(settingsMenu.getByTestId('player-server-drawer-btn')).toBeVisible();
  585 |     await expect(modal.getByRole('button', { name: 'Auto', exact: true })).toHaveCount(0);
  586 |     await expect(modal.getByRole('button', { name: 'Fixed', exact: true })).toHaveCount(0);
  587 |     await expect(modal.getByRole('button', { name: 'Data saver', exact: true })).toHaveCount(0);
  588 |     await expect(modal.getByRole('button', { name: 'Open in Full Browser Window' })).toHaveCount(0);
  589 |     const settingsBounds = await settingsMenu.evaluate((element) => {
  590 |       const { top, bottom } = element.getBoundingClientRect();
  591 |       return { top, bottom, viewportHeight: window.innerHeight };
  592 |     });
  593 |     expect(settingsBounds.top).toBeGreaterThanOrEqual(0);
  594 |     expect(settingsBounds.bottom).toBeLessThanOrEqual(settingsBounds.viewportHeight);
  595 |     await settingsMenu.getByTestId('player-quality-button').click();
  596 |     await expect(settingsMenu.getByTestId('quality-unavailable')).toBeVisible();
  597 |     await settingsMenu.getByTestId('settings-speed-toggle').click();
  598 |     await page.getByTestId('speed-option-1.5x').click();
  599 |     await expect(page.getByTestId('player-settings-menu')).toHaveCount(0);
  600 |     await expect.poll(() =>
  601 |       modal.getByTestId('native-video-player').evaluate((v: HTMLVideoElement) => v.playbackRate)
  602 |     ).toBe(1.5);
  603 | 
  604 |     // Test Play/Pause, -10s Rewind, and +10s Forward buttons
  605 |     const rewindBtn = page.locator('[data-testid="player-rewind-10-button"]');
  606 |     const playPauseBtn = page.locator('[data-testid="player-play-pause-button"]');
  607 |     const forwardBtn = page.locator('[data-testid="player-forward-10-button"]');
  608 |     await expect(rewindBtn).toBeVisible();
  609 |     await expect(playPauseBtn).toBeVisible();
  610 |     await expect(forwardBtn).toBeVisible();
  611 |     await forwardBtn.click();
  612 |     await rewindBtn.click();
  613 | 
  614 |     // The full server list stays available from one drawer.
  615 |     await settingsButton.click();
  616 |     await page.getByTestId('player-server-drawer-btn').click();
  617 |     await expect(page.getByTestId('server-card-vidhindi')).toBeVisible();
  618 |     await page.getByTestId('server-card-vidhindi').click();
  619 |     await settingsButton.click();
  620 |     await expect(page.getByTestId('player-server-drawer-btn')).toContainText('VidHindi');
  621 |     await page.keyboard.press('Escape');
  622 | 
  623 |     // Close video player modal
  624 |     const closeBtn = page.locator('button[aria-label="Close player"]');
  625 |     await closeBtn.click();
  626 |     await expect(modal).not.toBeVisible();
  627 |     await expect
  628 |       .poll(() =>
  629 |         page.evaluate(() => JSON.parse(localStorage.getItem('flix_watch_history') || '[]').length)
  630 |       )
  631 |       .toBeGreaterThan(0);
  632 |     await page.getByRole('button', { name: 'Account profile' }).click();
  633 |     await page.getByRole('button', { name: 'My FLIX', exact: true }).click();
  634 |     await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
  635 |     await expect(page.getByRole('heading', { name: 'Watch It Again' })).toBeVisible();
  636 |   });
  637 | 
  638 |   test('should reveal and hide the episode picker from the player controls', async ({ page }) => {
  639 |     await page.route('**/api/resolve-stream*', (route) =>
  640 |       route.fulfill({
  641 |         status: 200,
  642 |         contentType: 'application/json',
  643 |         body: JSON.stringify({
  644 |           streams: [],
  645 |           proxiedStreams: [],
  646 |           subtitles: [],
  647 |           youtubeId: '',
  648 |           title: 'Stub Stream',
  649 |           timestamp: Date.now()
  650 |         })
  651 |       })
  652 |     );
  653 | 
  654 |     const seriesRow = page
  655 |       .locator('.flix-media-row')
  656 |       .filter({ has: page.getByRole('heading', { name: 'Top rated series', exact: true }) });
  657 |     const seriesCard = seriesRow.locator('article').first();
> 658 |     await seriesCard.hover();
      |                      ^ Error: locator.hover: Test timeout of 30000ms exceeded.
  659 |     await seriesCard
  660 |       .getByRole('button', { name: /^Play/ })
  661 |       .evaluate((button) => (button as HTMLButtonElement).click());
  662 | 
  663 |     const modal = page.getByTestId('video-player-modal');
  664 |     await expect(modal).toBeVisible();
  665 |     const episodesButton = modal.getByRole('button', { name: 'Episodes' });
  666 |     const episodePicker = modal.getByRole('region', { name: 'Episode picker' });
  667 |     await expect(episodesButton).toHaveAttribute('aria-expanded', 'false');
  668 |     await expect(episodePicker).toBeHidden();
  669 | 
  670 |     await episodesButton.click();
  671 |     await expect(episodesButton).toHaveAttribute('aria-expanded', 'true');
  672 |     await expect(episodePicker).toBeVisible();
  673 | 
  674 |     await episodesButton.click();
  675 |     await expect(episodesButton).toHaveAttribute('aria-expanded', 'false');
  676 |     await expect(episodePicker).toBeHidden();
  677 |   });
  678 | 
  679 |   test('should open Detail Modal with more information and recommendations', async ({ page }) => {
  680 |     await page.setViewportSize({ width: 920, height: 538 });
  681 |     const moreInfoBtn = page.locator('.flix-home-feed .flix-top10-card button[aria-label="More details"]').first();
  682 |     await moreInfoBtn.evaluate((button) => (button as HTMLButtonElement).click());
  683 | 
  684 |     // Verify detail dialog appears
  685 |     const detailDialog = page.locator('div[role="dialog"]');
  686 |     await expect(detailDialog).toBeVisible();
  687 |     await expect(detailDialog.getByRole('heading').first()).toBeVisible();
  688 |     await expect(detailDialog.locator('dt', { hasText: 'Genres' })).toBeVisible();
  689 |     await expect(detailDialog.locator('.flix-detail-byline')).toBeVisible();
  690 |     const heroContent = await detailDialog.evaluate((dialog) => {
  691 |       const title = dialog.querySelector('.flix-detail-title');
  692 |       const byline = dialog.querySelector('.flix-detail-byline');
  693 |       const actions = dialog.querySelector('.flix-detail-actions');
  694 |       if (!title || !byline || !actions) throw new Error('Detail hero content is not rendered.');
  695 |       return {
  696 |         titleY: Math.round(title.getBoundingClientRect().y),
  697 |         bylineY: Math.round(byline.getBoundingClientRect().y),
  698 |         actionsY: Math.round(actions.getBoundingClientRect().y)
  699 |       };
  700 |     });
  701 |     expect(heroContent.titleY).toBeGreaterThanOrEqual(119);
  702 |     expect(heroContent.titleY).toBeLessThanOrEqual(123);
  703 |     expect(heroContent.bylineY).toBeGreaterThan(heroContent.titleY);
  704 |     expect(heroContent.actionsY).toBeGreaterThan(heroContent.bylineY);
  705 |     const detailLayout = await detailDialog.evaluate((dialog) => {
  706 |       const panel = dialog.querySelector('.flix-detail-panel');
  707 |       const close = dialog.querySelector('button[aria-label="Close dialog"]');
  708 |       if (!panel || !close) throw new Error('Detail layout is not rendered.');
  709 |       return {
  710 |         panelWidth: Math.round(panel.getBoundingClientRect().width),
  711 |         closeX: Math.round(close.getBoundingClientRect().x),
  712 |         closeY: Math.round(close.getBoundingClientRect().y)
  713 |       };
  714 |     });
  715 |     expect(detailLayout.panelWidth).toBeGreaterThanOrEqual(900);
  716 |     expect(detailLayout.panelWidth).toBeLessThanOrEqual(920);
  717 |     expect(detailLayout.panelWidth - detailLayout.closeX).toBeGreaterThanOrEqual(92);
  718 |     expect(detailLayout.panelWidth - detailLayout.closeX).toBeLessThanOrEqual(100);
  719 |     expect(detailLayout.closeY).toBeGreaterThanOrEqual(22);
  720 |     expect(detailLayout.closeY).toBeLessThanOrEqual(26);
  721 | 
  722 |     // Close modal via Escape
  723 |     await page.keyboard.press('Escape');
  724 |     await expect(detailDialog).not.toBeVisible();
  725 |   });
  726 | 
  727 |   test('should toggle items in My List and update watchlist badge', async ({ page }) => {
  728 |     const popularCard = await firstPopularMediaCard(page);
  729 |     await popularCard.getByRole('button', { name: /Add to My List|Remove from My List/ }).click();
  730 | 
  731 |     // Expect a toast notification
  732 |     await expect(page.locator('text=My List').first()).toBeVisible();
  733 | 
  734 |     // Open My List from the profile menu.
  735 |     await page.getByRole('button', { name: 'Account profile' }).click();
  736 |     await page.getByRole('button', { name: /My List \(/ }).click();
  737 |     await expect(page.locator('h1:has-text("My List")')).toBeVisible();
  738 |   });
  739 | 
  740 |   test('should render single clean navigation without Kids button and prevent thumbnail overlap across mobile, landscape, tablet, and desktop', async ({ page }) => {
  741 |     // Verify Kids button is completely removed
  742 |     await expect(page.locator('header button:has-text("Kids")')).toHaveCount(0);
  743 | 
  744 |     // Verify each navigation tab is rendered only ONCE inside Primary Navigation (never duplicated)
  745 |     const primaryNav = page.locator('nav[aria-label="Primary Navigation"]');
  746 |     await expect(primaryNav).toHaveCount(1);
  747 |     await expect(primaryNav.locator('button:has-text("Home")')).toHaveCount(1);
  748 |     await expect(primaryNav.locator('button:has-text("Series")')).toHaveCount(1);
  749 |     await expect(primaryNav.locator('button:has-text("Movies")')).toHaveCount(1);
  750 |     await expect(primaryNav.locator('button:has-text("Next Page")')).toHaveCount(1);
  751 |     await expect(primaryNav.locator('button:has-text("Bollywood")')).toHaveCount(1);
  752 |     await expect(primaryNav.locator('button:has-text("Anime")')).toHaveCount(1);
  753 |     await expect(primaryNav.locator('button')).toHaveCount(6);
  754 | 
  755 |     await openExplore(page);
  756 |     await page.locator('#flix-explore-menu').getByRole('button', { name: 'Anime', exact: true }).click();
  757 |     await expect(page.getByRole('heading', { name: 'Anime Catalog' })).toBeVisible();
  758 | 
```