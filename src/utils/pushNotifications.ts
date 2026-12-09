export const PUSH_ALERTS_STORAGE_KEY = 'stardusty_push_alerts_v1';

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
      const title = 'New 4K Releases Alerts Enabled';
      const body = 'You will receive alerts when new 4K movies and series episodes arrive on Stardusty.';
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, {
              body,
              icon: '/pwa-192x192.png',
              badge: '/pwa-192x192.png',
              tag: 'stardusty-4k-alerts'
            });
            return { status: 'granted' };
          }
        }
        new window.Notification(title, { body, icon: '/pwa-192x192.png' });
      } catch {
        // Notification display blocked in restricted context, permission itself granted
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
