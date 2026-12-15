export const PUSH_ALERTS_STORAGE_KEY = 'stardusty_push_alerts_v1';
export const NOTIFIED_RELEASES_KEY = 'stardusty_notified_releases_v1';
export const LAST_PUSH_NOTIFICATION_AT_KEY = 'stardusty_last_push_notif_at_v1';
export const LAST_PUSH_NOTIFICATION_DAY_KEY = 'stardusty_last_push_notif_day_v1';
export const DAILY_NOTIFICATION_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export type PushAlertPreference = 'default' | 'enabled' | 'dismissed' | 'denied';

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

export function getLocalCalendarDayKey(now: number = Date.now()): string {
  const d = new Date(now);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function canSendDailyPushNotification(
  now: number = Date.now(),
  storage?: Storage
): boolean {
  const store = getSafeStorage(storage);
  if (!store) return false;
  try {
    const lastDay = store.getItem(LAST_PUSH_NOTIFICATION_DAY_KEY);
    if (lastDay && lastDay === getLocalCalendarDayKey(now)) {
      return false;
    }
    const rawTs = store.getItem(LAST_PUSH_NOTIFICATION_AT_KEY);
    if (rawTs) {
      const lastTs = Number(rawTs);
      if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < DAILY_NOTIFICATION_COOLDOWN_MS) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function recordDailyPushNotification(
  now: number = Date.now(),
  storage?: Storage
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(LAST_PUSH_NOTIFICATION_AT_KEY, String(now));
    store.setItem(LAST_PUSH_NOTIFICATION_DAY_KEY, getLocalCalendarDayKey(now));
  } catch {
    // ignore storage quota errors
  }
}

export function isPushNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (!isPushNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export function getPushAlertPreference(storage?: Storage): PushAlertPreference {
  const permission = getNotificationPermissionState();
  if (permission === 'denied') return 'denied';

  const store = getSafeStorage(storage);
  if (store) {
    try {
      const saved = store.getItem(PUSH_ALERTS_STORAGE_KEY);
      if (saved === 'enabled' && permission === 'granted') return 'enabled';
      if (saved === 'dismissed') return 'dismissed';
      if (saved === 'enabled' && permission === 'default') return 'default';
    } catch {
      // ignore storage error
    }
  }

  return permission === 'granted' ? 'enabled' : 'default';
}

export function setPushAlertPreference(pref: PushAlertPreference, storage?: Storage): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(PUSH_ALERTS_STORAGE_KEY, pref);
  } catch {
    // ignore storage error
  }
}

async function dispatchPlatformNotification(
  title: string,
  body: string,
  url: string = '/',
  tag: string = 'stardusty-release-alert'
): Promise<boolean> {
  if (!isPushNotificationSupported() || window.Notification.permission !== 'granted') {
    return false;
  }
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          data: { url }
        });
        return true;
      }
    }
    const notif = new window.Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (url && url !== '/') {
          window.location.href = url;
        }
      } catch {
        // ignore focus restriction
      }
    };
    return true;
  } catch {
    return false;
  }
}

export async function requestReleaseAlertsPermission(
  storage?: Storage
): Promise<{ status: 'granted' | 'denied' | 'default' | 'unsupported' }> {
  if (!isPushNotificationSupported()) {
    return { status: 'unsupported' };
  }

  try {
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      setPushAlertPreference('enabled', storage);
      const sent = await dispatchPlatformNotification(
        'Stardusty Daily Highlights Enabled',
        'You will get at most one curated pick per day for new movies, series & episodes.',
        '/?tab=popular',
        'stardusty-alerts-welcome'
      );
      if (sent) {
        recordDailyPushNotification(Date.now(), storage);
      }
      return { status: 'granted' };
    }

    if (result === 'denied') {
      setPushAlertPreference('denied', storage);
      return { status: 'denied' };
    }

    return { status: 'default' };
  } catch {
    return { status: 'denied' };
  }
}

export async function triggerTestReleaseNotification(): Promise<boolean> {
  return dispatchPlatformNotification(
    'Today on Stardusty: Top Release',
    'Your daily curated Movie, Series or Episode drop is ready to stream or download.',
    '/?tab=popular',
    `stardusty-test-${Date.now()}`
  );
}

export async function notifyNewReleases(
  items: Array<{ id: number | string; title: string; media_type: 'movie' | 'tv'; category?: string }>,
  storage?: Storage,
  now: number = Date.now()
): Promise<boolean> {
  if (!isPushNotificationSupported() || window.Notification.permission !== 'granted') return false;
  if (!items.length) return false;

  const store = getSafeStorage(storage);
  if (!canSendDailyPushNotification(now, store || undefined)) {
    return false;
  }

  let notifiedIds: string[] = [];
  if (store) {
    try {
      const raw = JSON.parse(store.getItem(NOTIFIED_RELEASES_KEY) || '[]');
      if (Array.isArray(raw)) {
        notifiedIds = raw.filter((v): v is string => typeof v === 'string');
      }
    } catch {
      notifiedIds = [];
    }
  }

  const seenSet = new Set(notifiedIds);
  const fresh = items.find((item) => !seenSet.has(`${item.media_type}:${item.id}`));
  if (!fresh) return false;

  // Record daily cap immediately before async dispatch to prevent concurrent double-fires
  recordDailyPushNotification(now, store || undefined);

  const nextKeys = [`${fresh.media_type}:${fresh.id}`, ...notifiedIds].slice(0, 60);
  if (store) {
    try {
      store.setItem(NOTIFIED_RELEASES_KEY, JSON.stringify(nextKeys));
    } catch {
      // ignore storage quota
    }
  }

  const categoryTag =
    fresh.category === 'kdrama'
      ? 'K-Drama'
      : fresh.category === 'anime'
        ? 'Anime'
        : fresh.category === 'bollywood'
          ? 'Bollywood'
          : fresh.media_type === 'tv'
            ? 'New Episode'
            : 'New Arrival';

  return dispatchPlatformNotification(
    `Today's Top Pick · ${categoryTag}`,
    `${fresh.title} is now streaming on Stardusty. Tap to watch or save offline.`,
    `/?watch=${encodeURIComponent(`${fresh.media_type}:${fresh.id}`)}`,
    `stardusty-daily-${getLocalCalendarDayKey(now)}`
  );
}
