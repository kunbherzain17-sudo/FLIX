import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReminderKey,
  findReleasedReminders,
  loadReminders,
  markRemindersNotified,
  toggleReminder
} from './reminders';
import { MediaItem } from '../types/media';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

const sampleUpcoming: MediaItem = {
  id: 901,
  tmdbId: 901,
  imdbId: 'tt0000901',
  title: 'Future Epic',
  overview: 'Coming soon movie.',
  backdrop_path: '/b.jpg',
  poster_path: '/p.jpg',
  media_type: 'movie',
  vote_average: 0,
  vote_count: 0,
  genres: ['Sci-Fi'],
  age_rating: 'PG-13',
  match_score: 0,
  catalogStatus: 'coming-soon',
  catalogStatusDate: '2026-12-20'
};

test('toggleReminder adds and removes reminders cleanly', () => {
  const store = new MemoryStorage();
  const added = toggleReminder(sampleUpcoming, store, 1000);
  assert.equal(added.added, true);
  assert.equal(loadReminders(store).length, 1);

  const removed = toggleReminder(sampleUpcoming, store, 2000);
  assert.equal(removed.added, false);
  assert.equal(loadReminders(store).length, 0);
});

test('findReleasedReminders triggers once target date is reached and ignores notified entries', () => {
  const store = new MemoryStorage();
  toggleReminder(sampleUpcoming, store, 1000);
  const reminders = loadReminders(store);

  assert.equal(findReleasedReminders(reminders, [sampleUpcoming], '2026-12-19').length, 0);
  assert.equal(findReleasedReminders(reminders, [sampleUpcoming], '2026-12-20').length, 1);

  markRemindersNotified([buildReminderKey('movie', 901)], store, 5000);
  assert.equal(findReleasedReminders(loadReminders(store), [sampleUpcoming], '2026-12-25').length, 0);
});
