export const PUSH_ALERTS_STORAGE_KEY = 'stardusty_push_alerts_v1';
export const NOTIFIED_RELEASES_KEY = 'stardusty_notified_releases_v1';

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
      await dispatchPlatformNotification(
        'Stardusty Release Alerts Enabled',
        'You will be notified about new movies, series, episodes, anime & K-Dramas.',
        '/?tab=popular',
        'stardusty-alerts-welcome'
      );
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
    'New on Stardusty: Latest Releases',
    'Movies, Series, New Episodes, Anime & K-Drama drops are ready to stream or download.',
    '/?tab=popular',
    `stardusty-test-${Date.now()}`
  );
}

export async function notifyNewReleases(
  items: Array<{ id: number | string; title: string; media_type: 'movie' | 'tv'; category?: string }>,
  storage?: Storage
): Promise<void> {
  if (!isPushNotificationSupported() || window.Notification.permission !== 'granted') return;
  if (!items.length) return;

  const store = getSafeStorage(storage);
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
  if (!fresh) return;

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
            ? 'New Episode / Series'
            : 'New Movie';

  await dispatchPlatformNotification(
    `New ${categoryTag} on Stardusty`,
    `${fresh.title} is now ready to watch in HD & offline download. Tap to open Stardusty.`,
    `/?watch=${encodeURIComponent(`${fresh.media_type}:${fresh.id}`)}`,
    `stardusty-drop-${fresh.media_type}-${fresh.id}`
  );
}

