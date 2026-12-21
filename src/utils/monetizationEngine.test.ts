import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFeedWithSponsoredSlots,
  canTriggerCappedDirectLink,
  consumeCappedDirectLinkIfEligible,
  DIRECT_LINK_CAP_MS,
  formatPriorityPassRemaining,
  getOfferForRefreshCycle,
  getPriorityPassRemainingMs,
  getPriorityPassState,
  grantPriorityPass,
  isPriorityPassActive,
  isValidExternalAdUrl,
  markDirectLinkTriggered,
  normalizeRefreshIntervalMs,
  parseVastDurationToSeconds,
  parseVastXml,
  PRIORITY_PASS_DURATION_MS,
  shouldTriggerInPlayerAd
} from './monetizationEngine';
import { MONETIZATION_CONFIG } from '../config/monetization';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

test('parseVastXml extracts MP4 media URL, skipoffset, clickthrough, impressions, and scopes to first Ad pod', () => {
  const sampleVast = `<?xml version="1.0" encoding="UTF-8"?>
  <VAST version="3.0">
    <Ad id="ad-101">
      <InLine>
        <AdTitle>Stardusty Sponsor Clip</AdTitle>
        <Impression><![CDATA[https://track.example.com/imp?id=1]]></Impression>
        <Creatives>
          <Creative>
            <Linear skipoffset="00:00:05">
              <TrackingEvents>
                <Tracking event="start"><![CDATA[https://track.example.com/start?id=1]]></Tracking>
                <Tracking event="complete"><![CDATA[https://track.example.com/complete?id=1]]></Tracking>
              </TrackingEvents>
              <Duration>00:00:15</Duration>
              <VideoClicks>
                <ClickThrough><![CDATA[https://sponsor.example.com/offer]]></ClickThrough>
              </VideoClicks>
              <MediaFiles>
                <MediaFile delivery="progressive" type="video/mp4" bitrate="1200">
                  https://cdn.example.com/ad-720.mp4
                </MediaFile>
                <MediaFile delivery="progressive" type="video/mp4" bitrate="2400">
                  https://cdn.example.com/ad-1080.mp4
                </MediaFile>
              </MediaFiles>
            </Linear>
          </Creative>
        </Creatives>
      </InLine>
    </Ad>
    <Ad id="ad-102">
      <InLine>
        <Impression><![CDATA[https://track.example.com/imp?id=2]]></Impression>
        <Creatives>
          <Creative>
            <Linear skipoffset="00:00:15">
              <Duration>00:00:30</Duration>
              <MediaFiles>
                <MediaFile delivery="progressive" type="video/mp4" bitrate="5000">
                  https://cdn.example.com/second-ad.mp4
                </MediaFile>
              </MediaFiles>
            </Linear>
          </Creative>
        </Creatives>
      </InLine>
    </Ad>
  </VAST>`;

  const parsed = parseVastXml(sampleVast);
  assert.ok(parsed);
  assert.equal(parsed.mediaUrl, 'https://cdn.example.com/ad-1080.mp4');
  assert.equal(parsed.durationSec, 15);
  assert.equal(parsed.skipAfterSec, 5);
  assert.equal(parsed.clickThroughUrl, 'https://sponsor.example.com/offer');
  assert.equal(parsed.adTitle, 'Stardusty Sponsor Clip');
  assert.deepEqual(parsed.impressionUrls, ['https://track.example.com/imp?id=1']);
  assert.deepEqual(parsed.startTrackingUrls, ['https://track.example.com/start?id=1']);
  assert.deepEqual(parsed.completeTrackingUrls, ['https://track.example.com/complete?id=1']);
});

test('parseVastDurationToSeconds handles HH:MM:SS, MM:SS, and percentage strings', () => {
  assert.equal(parseVastDurationToSeconds('00:00:12'), 12);
  assert.equal(parseVastDurationToSeconds('00:18'), 18);
  assert.equal(parseVastDurationToSeconds('25%', 20), 5);
});

test('Priority Pass unlocks for 24 hours and skips pre-roll/mid-roll ads while active', () => {
  const storage = new MemoryStorage();
  const start = 1_750_000_000_000;

  assert.equal(isPriorityPassActive(undefined, start, storage), false);

  const granted = grantPriorityPass(PRIORITY_PASS_DURATION_MS, 'rewarded', storage, start);
  assert.equal(granted.unlockCount, 1);
  assert.equal(isPriorityPassActive(granted, start + 1000, storage), true);
  assert.equal(
    formatPriorityPassRemaining(getPriorityPassRemainingMs(granted, start + 3_600_000)),
    '23h 00m'
  );

  // While active, pre-roll & mid-roll must stay off
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: isPriorityPassActive(getPriorityPassState(storage), start + 1000),
      lastAdPlayedAt: 0,
      cooldownSec: 90,
      now: start + 1000
    }),
    false
  );

  // After 24h expiry, pass is inactive again
  assert.equal(
    isPriorityPassActive(getPriorityPassState(storage), start + PRIORITY_PASS_DURATION_MS + 1000),
    false
  );
});

test('shouldTriggerInPlayerAd enforces offline bypass, cooldown, and binge episode transitions', () => {
  const now = 2_000_000_000;
  // Offline playback never triggers ads
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: true,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: 0,
      cooldownSec: 90,
      now
    }),
    false
  );

  // Within cooldown on regular playback, ad stays skipped
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: now - 20_000,
      cooldownSec: 90,
      now
    }),
    false
  );

  // Episode transition (mid-roll) triggers even right after watching
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: now - 20_000,
      cooldownSec: 90,
      isEpisodeTransition: true,
      now
    }),
    true
  );
});

test('buildFeedWithSponsoredSlots injects 1 sponsored card every 13 items seamlessly', () => {
  const items = Array.from({ length: 28 }, (_, i) => ({ id: i + 1 }));
  const mixed = buildFeedWithSponsoredSlots(items, MONETIZATION_CONFIG.nativeFeed.offers, 13, true);

  assert.equal(mixed.length, 30);
  assert.equal(mixed[13].kind, 'sponsor');
  assert.equal(mixed[27].kind, 'sponsor');
  const sponsorCount = mixed.filter((x) => x.kind === 'sponsor').length;
  assert.equal(sponsorCount, 2);
});

test('Direct link trigger cap strictly limits to 1 trigger per 24 hours', () => {
  const storage = new MemoryStorage();
  const t0 = 3_000_000_000;
  assert.equal(canTriggerCappedDirectLink(storage, t0), true);
  markDirectLinkTriggered(storage, t0);
  assert.equal(canTriggerCappedDirectLink(storage, t0 + 60_000), false);
  assert.equal(canTriggerCappedDirectLink(storage, t0 + DIRECT_LINK_CAP_MS - 1), false);
  assert.equal(canTriggerCappedDirectLink(storage, t0 + DIRECT_LINK_CAP_MS), true);
});

test('Auto-refresh cycle rotates offers deterministically and clamps refresh interval', () => {
  const offers = ['a', 'b', 'c'];
  assert.equal(getOfferForRefreshCycle(offers, 0, 0), 'a');
  assert.equal(getOfferForRefreshCycle(offers, 0, 1), 'b');
  assert.equal(getOfferForRefreshCycle(offers, 1, 2), 'a');
  assert.equal(normalizeRefreshIntervalMs(5000), 20_000);
  assert.equal(normalizeRefreshIntervalMs(28_000), 28_000);
  assert.equal(normalizeRefreshIntervalMs(undefined), 28_000);
});

test('consumeCappedDirectLinkIfEligible enforces Priority Pass bypass, valid HTTPS URL, and 24h cap', () => {
  const storage = new MemoryStorage();
  const t0 = 4_000_000_000;
  assert.equal(isValidExternalAdUrl('https://partner.test/link'), true);
  assert.equal(isValidExternalAdUrl('javascript:alert(1)'), false);

  // Blocked while Priority Pass is active
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/link',
      passActive: true,
      storage,
      now: t0
    }),
    { triggered: false, url: null }
  );

  // Succeeds once when pass inactive
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/link',
      passActive: false,
      storage,
      now: t0
    }),
    { triggered: true, url: 'https://partner.test/link' }
  );

  // Blocked for next 24h
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/link',
      passActive: false,
      storage,
      now: t0 + 3_600_000
    }),
    { triggered: false, url: null }
  );
});

test('shouldPreferVastProxy routes staging/localhost via proxy and production domain direct first', async () => {
  const mod = await import('./monetizationEngine');
  assert.equal(mod.shouldPreferVastProxy('stardusty.net'), false);
  assert.equal(mod.shouldPreferVastProxy('www.stardusty.net'), false);
  assert.equal(mod.shouldPreferVastProxy('localhost'), true);
  assert.equal(mod.shouldPreferVastProxy('preview-app.run.app'), true);
  assert.equal(mod.shouldPreferVastProxy(''), true);
});

test('buildIsolatedWidgetSrcDoc isolates container ID inside valid escaped document', async () => {
  const mod = await import('./monetizationEngine');
  const html = mod.buildIsolatedWidgetSrcDoc({
    scriptUrl: 'https://bancadeltempoidea.org/21/8d2700637e83c3b771645211fe23a8a8',
    containerId: 'container-8d2700637e83c3b771645211fe23a8a8',
    frameId: 'slot-123'
  });
  assert.ok(html.includes('id="container-8d2700637e83c3b771645211fe23a8a8"'));
  assert.ok(html.includes('https://bancadeltempoidea.org/21/8d2700637e83c3b771645211fe23a8a8'));
  assert.ok(html.includes('stardusty-widget-ready'));
  assert.equal(
    mod.buildIsolatedWidgetSrcDoc({
      scriptUrl: 'javascript:alert(1)',
      containerId: 'bad',
      frameId: 'f1'
    }),
    ''
  );
});

test('shouldTriggerInPlayerAd always fires for movies and paces TV series every 2 to 3 episodes', async () => {
  const { getNextSeriesEpisodeNumber, shouldTriggerInPlayerAd } = await import('./monetizationEngine');
  const now = 5_000_000_000;

  // Movies ALWAYS trigger pre-roll even right after the previous ad
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: now - 1_000,
      cooldownSec: 240,
      mediaType: 'movie',
      now
    }),
    true
  );

  // TV series with default interval 3: ep 1 true, ep 2 false, ep 3 false, ep 4 true
  const storage = new MemoryStorage();
  const ep1 = getNextSeriesEpisodeNumber(storage);
  const ep2 = getNextSeriesEpisodeNumber(storage);
  const ep3 = getNextSeriesEpisodeNumber(storage);
  const ep4 = getNextSeriesEpisodeNumber(storage);
  assert.deepEqual([ep1, ep2, ep3, ep4], [1, 2, 3, 4]);

  const tvResults = [ep1, ep2, ep3, ep4].map((ep) =>
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: 0,
      cooldownSec: 240,
      mediaType: 'tv',
      seriesEpisodeCount: ep,
      seriesEpisodeInterval: 3,
      now
    })
  );
  assert.deepEqual(tvResults, [true, false, false, true]);

  // TV series with interval 2: ep 1 true, ep 2 false, ep 3 true
  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: 0,
      cooldownSec: 240,
      mediaType: 'tv',
      seriesEpisodeCount: 3,
      seriesEpisodeInterval: 2,
      now
    }),
    true
  );
});

test('consumeCappedDirectLinkIfEligible enforces zero popup ads on mobile and single-shot on desktop', () => {
  const storage = new MemoryStorage();
  const t0 = 6_000_000_000;

  // Mobile: strictly ZERO popups even on first trigger
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/desktop-only',
      passActive: false,
      storage,
      isMobile: true,
      now: t0
    }),
    { triggered: false, url: null }
  );

  // Desktop: allowed exactly once in 24h
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/desktop-only',
      passActive: false,
      storage,
      isMobile: false,
      now: t0
    }),
    { triggered: true, url: 'https://partner.test/desktop-only' }
  );

  // Desktop second attempt within 24h: blocked
  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      url: 'https://partner.test/desktop-only',
      passActive: false,
      storage,
      isMobile: false,
      now: t0 + 10_000
    }),
    { triggered: false, url: null }
  );
});

test('adsDisabled option completely blocks in-player ads and direct-link popups', async () => {
  const { shouldTriggerInPlayerAd } = await import('./monetizationEngine');
  const storage = new MemoryStorage();

  assert.equal(
    shouldTriggerInPlayerAd({
      enabled: true,
      adsDisabled: true,
      isOffline: false,
      isLive: false,
      isTrailerOnly: false,
      passActive: false,
      lastAdPlayedAt: 0,
      cooldownSec: 240,
      mediaType: 'movie'
    }),
    false
  );

  assert.deepEqual(
    consumeCappedDirectLinkIfEligible({
      enabled: true,
      adsDisabled: true,
      url: 'https://partner.test/desktop-only',
      passActive: false,
      storage,
      isMobile: false,
      now: 7_000_000_000
    }),
    { triggered: false, url: null }
  );
});
