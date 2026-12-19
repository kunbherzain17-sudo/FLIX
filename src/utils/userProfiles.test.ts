import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUserProfile,
  deleteUserProfile,
  getActiveProfile,
  loadProfiles,
  switchUserProfile
} from './userProfiles';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

test('userProfiles creates, switches, and protects last remaining profile', () => {
  const store = new MemoryStorage();
  const initial = loadProfiles(store, 1000);
  assert.equal(initial.length, 1);

  const createdRes = createUserProfile({ name: 'Kids Room', avatarId: 'cyber', isKids: true }, store, 2000);
  assert.ok(createdRes.created);
  assert.equal(loadProfiles(store).length, 2);
  assert.equal(getActiveProfile(store).name, 'Kids Room');
  assert.equal(store.getItem('flix_profile_name'), 'Kids Room');

  switchUserProfile(initial[0].id, store);
  assert.equal(getActiveProfile(store).id, initial[0].id);

  deleteUserProfile(createdRes.created.id, store);
  assert.equal(loadProfiles(store).length, 1);

  const blocked = deleteUserProfile(initial[0].id, store);
  assert.ok(blocked.error);
});
