import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSendDailyPushNotification,
  DAILY_NOTIFICATION_COOLDOWN_MS,
  getLocalCalendarDayKey,
  recordDailyPushNotification
} from './pushNotifications';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    }
  };
}

test('Netflix-style daily notification cap sends at most once per 24h / calendar day', () => {
  const store = createMemoryStorage();
  const day1Morning = new Date(2026, 5, 10, 9, 0, 0).getTime();
  const day1Evening = new Date(2026, 5, 10, 21, 0, 0).getTime();
  const day2Early = new Date(2026, 5, 11, 7, 0, 0).getTime(); // Next day, but < 24h elapsed
  const day2Later = day1Morning + DAILY_NOTIFICATION_COOLDOWN_MS + 60_000;

  assert.equal(canSendDailyPushNotification(day1Morning, store), true);
  recordDailyPushNotification(day1Morning, store);

  assert.equal(canSendDailyPushNotification(day1Evening, store), false);
  assert.equal(canSendDailyPushNotification(day2Early, store), false);
  assert.equal(canSendDailyPushNotification(day2Later, store), true);
  assert.equal(getLocalCalendarDayKey(day1Morning), '2026-06-10');
});
