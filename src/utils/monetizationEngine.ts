import { NativeSponsorOffer } from '../config/monetization';

export const PRIORITY_PASS_STORAGE_KEY = 'stardusty_priority_pass_v1';
export const PRIORITY_PASS_EVENT = 'stardusty:priority-pass-changed';
export const DIRECT_LINK_CAP_STORAGE_KEY = 'stardusty_direct_link_cap_v1';
export const SERIES_AD_COUNTER_STORAGE_KEY = 'stardusty_series_ad_ep_counter_v1';
export const SERIES_AD_EPISODE_INTERVAL = 2;
export const PRIORITY_PASS_DURATION_MS = 24 * 60 * 60 * 1000;
export const DIRECT_LINK_CAP_MS = 24 * 60 * 60 * 1000;

export interface VastMediaResult {
  mediaUrl: string;
  clickThroughUrl?: string;
  durationSec: number;
  skipAfterSec: number;
  impressionUrls: string[];
  startTrackingUrls: string[];
  completeTrackingUrls: string[];
  adTitle?: string;
}

export interface PriorityPassState {
  activeUntil: number | null;
  lastUnlockedAt: number | null;
  unlockCount: number;
  source: 'rewarded' | 'telegram' | 'share' | null;
}

export interface FeedMediaEntry<T> {
  kind: 'media';
  item: T;
  index: number;
}

export interface FeedSponsorEntry {
  kind: 'sponsor';
  sponsor: NativeSponsorOffer;
  slotIndex: number;
}

export type MixedFeedEntry<T> = FeedMediaEntry<T> | FeedSponsorEntry;

function getSafeStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function parseVastDurationToSeconds(raw?: string | null, fallback = 15): number {
  if (!raw) return fallback;
  const cleaned = raw.trim();
  const hms = cleaned.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:\.\d+)?$/);
  if (hms) {
    const secs = Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
    return secs > 0 ? Math.min(90, secs) : fallback;
  }
  const ms = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (ms) {
    const secs = Number(ms[1]) * 60 + Number(ms[2]);
    return secs > 0 ? Math.min(90, secs) : fallback;
  }
  const pct = cleaned.match(/^(\d{1,3})%$/);
  if (pct) {
    return Math.max(3, Math.round((Number(pct[1]) / 100) * fallback));
  }
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(90, Math.round(numeric));
  }
  return fallback;
}

export function parseVastXml(xmlText: string): VastMediaResult | null {
  if (!xmlText || typeof xmlText !== 'string' || !/<VAST\b/i.test(xmlText)) {
    return null;
  }

  // Scope parsing to the first <Ad> pod so multi-ad responses never mix media, clickthrough, or beacons
  const firstAdMatch = xmlText.match(/<Ad\b[^>]*>([\s\S]*?)<\/Ad>/i);
  const scopeXml = firstAdMatch ? firstAdMatch[1] : xmlText;

  const durationMatch = scopeXml.match(/<Duration>([\s\S]*?)<\/Duration>/i);
  const durationSec = parseVastDurationToSeconds(
    durationMatch ? decodeXmlEntities(durationMatch[1]) : null,
    15
  );

  const linearSkipMatch = scopeXml.match(/<Linear[^>]*skipoffset=["']([^"']+)["']/i);
  const skipAfterSec = linearSkipMatch
    ? Math.min(durationSec, Math.max(3, parseVastDurationToSeconds(linearSkipMatch[1], 5)))
    : 5;

  const mediaCandidates: Array<{ url: string; bitrate: number; type: string }> = [];
  const mediaRegex = /<MediaFile([^>]*)>([\s\S]*?)<\/MediaFile>/gi;
  let m: RegExpExecArray | null;
  while ((m = mediaRegex.exec(scopeXml)) !== null) {
    const attrs = m[1] || '';
    const rawUrl = decodeXmlEntities(m[2] || '');
    if (!/^https?:\/\//i.test(rawUrl)) continue;
    const typeMatch = attrs.match(/type=["']([^"']+)["']/i);
    const bitrateMatch = attrs.match(/bitrate=["'](\d+)["']/i);
    const mime = (typeMatch?.[1] || '').toLowerCase();
    const bitrate = Number(bitrateMatch?.[1] || 0);
    if (
      !mime ||
      mime.includes('mp4') ||
      mime.includes('webm') ||
      mime.includes('mpegurl') ||
      /\.mp4(?:$|[?#])|\.webm(?:$|[?#])|\.m3u8(?:$|[?#])/i.test(rawUrl)
    ) {
      mediaCandidates.push({ url: rawUrl, bitrate, type: mime });
    }
  }

  if (mediaCandidates.length === 0) {
    return null;
  }

  mediaCandidates.sort((a, b) => {
    const aMp4 = a.type.includes('mp4') ? 1 : 0;
    const bMp4 = b.type.includes('mp4') ? 1 : 0;
    if (aMp4 !== bMp4) return bMp4 - aMp4;
    return b.bitrate - a.bitrate;
  });

  const clickMatch = scopeXml.match(/<ClickThrough[^>]*>([\s\S]*?)<\/ClickThrough>/i);
  const clickRaw = clickMatch ? decodeXmlEntities(clickMatch[1]) : undefined;
  const clickThroughUrl = clickRaw && /^https?:\/\//i.test(clickRaw) ? clickRaw : undefined;

  const adTitleMatch = scopeXml.match(/<AdTitle>([\s\S]*?)<\/AdTitle>/i);
  const adTitle = adTitleMatch ? decodeXmlEntities(adTitleMatch[1]) : undefined;

  const impressionUrls: string[] = [];
  const impRegex = /<Impression[^>]*>([\s\S]*?)<\/Impression>/gi;
  let impMatch: RegExpExecArray | null;
  while ((impMatch = impRegex.exec(scopeXml)) !== null) {
    const impUrl = decodeXmlEntities(impMatch[1] || '');
    if (/^https?:\/\//i.test(impUrl)) {
      impressionUrls.push(impUrl);
    }
  }

  const startTrackingUrls: string[] = [];
  const completeTrackingUrls: string[] = [];
  const trackRegex = /<Tracking\b[^>]*event=["']([^"']+)["'][^>]*>([\s\S]*?)<\/Tracking>/gi;
  let trackMatch: RegExpExecArray | null;
  while ((trackMatch = trackRegex.exec(scopeXml)) !== null) {
    const eventName = (trackMatch[1] || '').toLowerCase();
    const trackUrl = decodeXmlEntities(trackMatch[2] || '');
    if (!/^https?:\/\//i.test(trackUrl)) continue;
    if (eventName === 'start') {
      startTrackingUrls.push(trackUrl);
    } else if (eventName === 'complete') {
      completeTrackingUrls.push(trackUrl);
    }
  }

  return {
    mediaUrl: mediaCandidates[0].url,
    clickThroughUrl,
    durationSec,
    skipAfterSec,
    impressionUrls,
    startTrackingUrls,
    completeTrackingUrls,
    adTitle
  };
}

export function getPriorityPassState(storage?: Storage): PriorityPassState {
  const store = getSafeStorage(storage);
  if (!store) {
    return { activeUntil: null, lastUnlockedAt: null, unlockCount: 0, source: null };
  }
  try {
    const raw = store.getItem(PRIORITY_PASS_STORAGE_KEY);
    if (!raw) {
      return { activeUntil: null, lastUnlockedAt: null, unlockCount: 0, source: null };
    }
    const parsed = JSON.parse(raw) as Partial<PriorityPassState>;
    return {
      activeUntil:
        typeof parsed.activeUntil === 'number' && Number.isFinite(parsed.activeUntil)
          ? parsed.activeUntil
          : null,
      lastUnlockedAt:
        typeof parsed.lastUnlockedAt === 'number' && Number.isFinite(parsed.lastUnlockedAt)
          ? parsed.lastUnlockedAt
          : null,
      unlockCount:
        typeof parsed.unlockCount === 'number' && Number.isFinite(parsed.unlockCount)
          ? Math.max(0, Math.floor(parsed.unlockCount))
          : 0,
      source:
        parsed.source === 'rewarded' || parsed.source === 'telegram' || parsed.source === 'share'
          ? parsed.source
          : null
    };
  } catch {
    return { activeUntil: null, lastUnlockedAt: null, unlockCount: 0, source: null };
  }
}

export function isPriorityPassActive(
  state?: PriorityPassState,
  now: number = Date.now(),
  storage?: Storage
): boolean {
  const resolved = state || getPriorityPassState(storage);
  return Boolean(resolved.activeUntil && resolved.activeUntil > now);
}

export function getPriorityPassRemainingMs(
  state?: PriorityPassState,
  now: number = Date.now(),
  storage?: Storage
): number {
  const resolved = state || getPriorityPassState(storage);
  if (!resolved.activeUntil) return 0;
  return Math.max(0, resolved.activeUntil - now);
}

export function formatPriorityPassRemaining(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Inactive';
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${minutes}m`;
}

export function grantPriorityPass(
  durationMs: number = PRIORITY_PASS_DURATION_MS,
  source: 'rewarded' | 'telegram' | 'share' = 'rewarded',
  storage?: Storage,
  now: number = Date.now()
): PriorityPassState {
  const current = getPriorityPassState(storage);
  const baseTime = current.activeUntil && current.activeUntil > now ? current.activeUntil : now;
  const nextState: PriorityPassState = {
    activeUntil: baseTime + Math.max(60_000, durationMs),
    lastUnlockedAt: now,
    unlockCount: current.unlockCount + 1,
    source
  };

  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(PRIORITY_PASS_STORAGE_KEY, JSON.stringify(nextState));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(PRIORITY_PASS_EVENT, { detail: nextState }));
      }
    } catch {
      // ignore storage error
    }
  }
  return nextState;
}

export function isMobileDeviceOrViewport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
      return true;
    }
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches) {
      return true;
    }
    return window.innerWidth < 768;
  } catch {
    return false;
  }
}

export function getNextSeriesEpisodeNumber(storage?: Storage): number {
  const store = getSafeStorage(storage);
  if (!store) return 1;
  try {
    const prev = Number(store.getItem(SERIES_AD_COUNTER_STORAGE_KEY) || '0');
    const next = Number.isFinite(prev) && prev >= 0 ? Math.floor(prev) + 1 : 1;
    store.setItem(SERIES_AD_COUNTER_STORAGE_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

export function shouldTriggerInPlayerAd(options: {
  enabled: boolean;
  adsDisabled?: boolean;
  isOffline: boolean;
  isLive: boolean;
  isTrailerOnly: boolean;
  passActive: boolean;
  lastAdPlayedAt: number;
  cooldownSec: number;
  isEpisodeTransition?: boolean;
  mediaType?: 'movie' | 'tv';
  seriesEpisodeCount?: number;
  seriesEpisodeInterval?: number;
  now?: number;
}): boolean {
  if (!options.enabled || options.adsDisabled) return false;
  if (options.isOffline || options.isLive || options.isTrailerOnly) return false;
  if (options.passActive) return false;

  // Movies / single videos / movie parts: ALWAYS show pre-roll (no cooldown blocking movies)
  if (options.mediaType === 'movie') {
    return true;
  }

  // TV series: strictly alternate — 1 episode with ad, next episode without ad (ep 1, 3, 5...)
  if (options.mediaType === 'tv') {
    const rawInterval = options.seriesEpisodeInterval ?? SERIES_AD_EPISODE_INTERVAL;
    const interval = Math.max(2, Math.min(3, Math.floor(rawInterval)));
    const epCount = Math.max(1, Math.floor(options.seriesEpisodeCount ?? 1));
    return (epCount - 1) % interval === 0;
  }

  if (options.isEpisodeTransition) return true;
  const now = options.now ?? Date.now();
  if (options.lastAdPlayedAt > 0 && now - options.lastAdPlayedAt < options.cooldownSec * 1000) {
    return false;
  }
  return true;
}

export function buildFeedWithSponsoredSlots<T>(
  items: readonly T[],
  sponsors: readonly NativeSponsorOffer[],
  injectEveryItems: number = 13,
  enabled: boolean = true
): MixedFeedEntry<T>[] {
  const result: MixedFeedEntry<T>[] = [];
  const step = Math.max(6, Math.floor(injectEveryItems));
  let sponsorCursor = 0;

  for (let i = 0; i < items.length; i++) {
    result.push({ kind: 'media', item: items[i], index: i });
    const countSoFar = i + 1;
    if (
      enabled &&
      sponsors.length > 0 &&
      countSoFar >= step &&
      countSoFar % step === 0 &&
      countSoFar < items.length
    ) {
      result.push({
        kind: 'sponsor',
        sponsor: sponsors[sponsorCursor % sponsors.length],
        slotIndex: sponsorCursor
      });
      sponsorCursor += 1;
    }
  }

  return result;
}

export function canTriggerCappedDirectLink(storage?: Storage, now: number = Date.now()): boolean {
  const store = getSafeStorage(storage);
  if (!store) return false;
  try {
    const raw = store.getItem(DIRECT_LINK_CAP_STORAGE_KEY);
    if (!raw) return true;
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs) || lastTs <= 0) return true;
    return now - lastTs >= DIRECT_LINK_CAP_MS;
  } catch {
    return false;
  }
}

export function markDirectLinkTriggered(storage?: Storage, now: number = Date.now()): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(DIRECT_LINK_CAP_STORAGE_KEY, String(now));
  } catch {
    // ignore storage quota errors
  }
}

export function isValidExternalAdUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) || /^\/\/[^/]/i.test(trimmed);
}

export function normalizeRefreshIntervalMs(ms?: number, fallbackMs: number = 28_000): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return fallbackMs;
  return Math.max(20_000, Math.min(120_000, Math.round(ms)));
}

export function getOfferForRefreshCycle<T>(
  offers: readonly T[],
  startIndex: number = 0,
  refreshCycle: number = 0
): T | null {
  if (!offers || offers.length === 0) return null;
  const safeStart = Math.max(0, Math.floor(startIndex));
  const safeCycle = Math.max(0, Math.floor(refreshCycle));
  return offers[(safeStart + safeCycle) % offers.length];
}

export function fireImpressionBeacons(urls: readonly string[]): number {
  if (typeof window === 'undefined' || !urls || urls.length === 0) return 0;
  let fired = 0;
  for (const raw of urls) {
    if (!isValidExternalAdUrl(raw)) continue;
    try {
      const img = new Image();
      img.referrerPolicy = 'strict-origin-when-cross-origin';
      img.src = raw;
      fired += 1;
    } catch {
      // ignore beacon failure
    }
  }
  return fired;
}

export function consumeCappedDirectLinkIfEligible(options: {
  enabled: boolean;
  adsDisabled?: boolean;
  url: string;
  passActive: boolean;
  storage?: Storage;
  isMobile?: boolean;
  now?: number;
}): { triggered: boolean; url: string | null } {
  const now = options.now ?? Date.now();
  const mobile = options.isMobile ?? isMobileDeviceOrViewport();
  // Strictly ZERO popup/direct-link ads on phones / mobile viewports or when user toggled Disable Ads
  if (mobile || options.adsDisabled) {
    return { triggered: false, url: null };
  }
  if (!options.enabled || options.passActive || !isValidExternalAdUrl(options.url)) {
    return { triggered: false, url: null };
  }
  if (!canTriggerCappedDirectLink(options.storage, now)) {
    return { triggered: false, url: null };
  }
  markDirectLinkTriggered(options.storage, now);
  return { triggered: true, url: options.url.trim() };
}

export function shouldPreferVastProxy(hostname?: string): boolean {
  if (!hostname) return true;
  const normalized = hostname.trim().toLowerCase();
  if (normalized === 'stardusty.net' || normalized === 'www.stardusty.net') {
    return false;
  }
  return true;
}

export async function fetchVastXmlText(
  vastTagUrl: string,
  signal?: AbortSignal
): Promise<string> {
  if (!isValidExternalAdUrl(vastTagUrl)) return '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const preferProxy = shouldPreferVastProxy(hostname);

  const tryDirect = async (): Promise<string> => {
    try {
      const direct = await fetch(vastTagUrl, { signal });
      if (direct.ok) {
        const text = await direct.text();
        if (/<VAST\b/i.test(text)) return text;
      }
    } catch {
      // Blocked by CORS or network filter
    }
    return '';
  };

  const tryProxy = async (): Promise<string> => {
    try {
      const proxied = await fetch(
        `/api/vast-proxy?url=${encodeURIComponent(vastTagUrl)}`,
        { signal }
      );
      if (proxied.ok) {
        const text = await proxied.text();
        if (/<VAST\b/i.test(text)) return text;
      }
    } catch {
      // Proxy unavailable or upstream empty
    }
    return '';
  };

  if (preferProxy) {
    const proxied = await tryProxy();
    if (proxied) return proxied;
    return tryDirect();
  }

  const direct = await tryDirect();
  if (direct) return direct;
  return tryProxy();
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildIsolatedWidgetSrcDoc(options: {
  scriptUrl: string;
  containerId: string;
  frameId: string;
}): string {
  if (!isValidExternalAdUrl(options.scriptUrl)) return '';
  const safeScriptUrl = escapeHtmlAttr(options.scriptUrl.trim());
  const safeContainerId = escapeHtmlAttr(
    (options.containerId || 'stardusty-widget-slot').replace(/[^a-zA-Z0-9_-]/g, '')
  );
  const safeFrameId = escapeHtmlAttr(options.frameId.replace(/[^a-zA-Z0-9_-]/g, ''));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<base target="_blank" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    color: #f4f4f6;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  #${safeContainerId} {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: stretch;
    justify-content: center;
    overflow: hidden;
  }
  #${safeContainerId} > * {
    width: 100% !important;
    height: 100% !important;
    max-width: 100% !important;
    max-height: 100% !important;
  }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  iframe { width: 100%; height: 100%; border: 0; display: block; }
  a { color: #ffffff; text-decoration: none; display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
  <div id="${safeContainerId}" data-zone="${safeContainerId}"></div>
  <script>
    (function () {
      var slot = document.getElementById("${safeContainerId}");
      var notified = false;
      var obs = null;
      function hasVisibleAdContent() {
        if (!slot) return false;
        var text = (slot.innerText || '').replace(/\\s+/g, ' ').trim();
        if (text.length >= 2) return true;
        var nodes = slot.querySelectorAll('iframe, img, ins, a, video, canvas, svg');
        for (var i = 0; i < nodes.length; i++) {
          var rect = nodes[i].getBoundingClientRect();
          if (rect && rect.width >= 20 && rect.height >= 20) {
            return true;
          }
        }
        return document.body.querySelectorAll('iframe, img, ins').length > 0;
      }
      function notifyReady() {
        if (notified || !hasVisibleAdContent()) return;
        notified = true;
        if (obs) {
          obs.disconnect();
          obs = null;
        }
        try {
          window.parent.postMessage({ type: 'stardusty-widget-ready', frameId: "${safeFrameId}" }, '*');
        } catch (e) {}
      }
      function notifyError() {
        if (notified) return;
        try {
          window.parent.postMessage({ type: 'stardusty-widget-error', frameId: "${safeFrameId}" }, '*');
        } catch (e) {}
      }
      if (typeof MutationObserver !== 'undefined') {
        obs = new MutationObserver(notifyReady);
        obs.observe(document.body, { childList: true, subtree: true });
      }
      window.setTimeout(function () {
        notifyReady();
        if (!notified) {
          notifyError();
        }
        if (obs) {
          obs.disconnect();
          obs = null;
        }
      }, 7500);
    })();
  </script>
  <script async data-cfasync="false" src="${safeScriptUrl}" onerror="try{window.parent.postMessage({type:'stardusty-widget-error',frameId:'${safeFrameId}'},'*')}catch(e){}"></script>
</body>
</html>`;
}


