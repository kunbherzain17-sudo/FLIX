import { AnimeAvatarId, isAnimeAvatarId } from './animeAvatars';

export interface UserProfile {
  id: string;
  name: string;
  avatarId: AnimeAvatarId;
  isKids?: boolean;
  createdAt: number;
}

export const PROFILES_STORAGE_KEY = 'stardusty_profiles_v1';
export const ACTIVE_PROFILE_STORAGE_KEY = 'stardusty_active_profile_id_v1';
export const PROFILES_EVENT = 'stardusty:profiles-changed';
export const USER_PROFILES_EVENT = PROFILES_EVENT;

export interface ProfileStoreState {
  profiles: UserProfile[];
  activeProfile: UserProfile;
}

export const PROFILE_AVATAR_PRESETS = [
  'cyber',
  'chill',
  'empress',
  'shinobi',
  'berserker',
  'rogue',
  'stargazer'
] as const;

export function loadUserProfilesState(storage?: Storage): ProfileStoreState {
  const store = getStorage(storage);
  const profiles = loadProfiles(store || undefined);
  const activeProfile = getActiveProfile(store || undefined);
  return { profiles, activeProfile };
}
export const MAX_PROFILES = 6;

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

function defaultProfileFromLegacy(store: Storage | null, now: number): UserProfile {
  let name = 'My Profile';
  let avatarId: AnimeAvatarId = 'cyber';
  if (store) {
    try {
      const legacyName = store.getItem('flix_profile_name');
      if (legacyName && legacyName.trim()) name = legacyName.trim().slice(0, 24);
      const legacyAvatar = store.getItem('flix_profile_avatar');
      if (isAnimeAvatarId(legacyAvatar)) avatarId = legacyAvatar;
    } catch {
      // ignore storage errors
    }
  }
  return { id: 'default', name, avatarId, isKids: false, createdAt: now };
}

export function loadProfiles(storage?: Storage, now: number = Date.now()): UserProfile[] {
  const store = getStorage(storage);
  if (!store) return [defaultProfileFromLegacy(null, now)];
  try {
    const raw = JSON.parse(store.getItem(PROFILES_STORAGE_KEY) || '[]');
    if (Array.isArray(raw) && raw.length > 0) {
      const valid = raw.filter(
        (p): p is UserProfile =>
          Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string')
      );
      if (valid.length > 0) return valid.slice(0, MAX_PROFILES);
    }
  } catch {
    // fallback to default
  }
  const initial = [defaultProfileFromLegacy(store, now)];
  saveProfilesInternal(initial, initial[0].id, store);
  return initial;
}

function saveProfilesInternal(
  profiles: UserProfile[],
  activeId: string,
  store: Storage | null
): void {
  if (!store) return;
  try {
    store.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    store.setItem(ACTIVE_PROFILE_STORAGE_KEY, activeId);
    const active = profiles.find((p) => p.id === activeId) || profiles[0];
    if (active) {
      store.setItem('flix_profile_name', active.name);
      store.setItem('flix_profile_avatar', active.avatarId);
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent(PROFILES_EVENT, { detail: { profiles, activeProfile: active } })
      );
      window.dispatchEvent(new Event('storage'));
    }
  } catch {
    // ignore storage errors
  }
}

export function getActiveProfile(storage?: Storage): UserProfile {
  const store = getStorage(storage);
  const profiles = loadProfiles(store || undefined);
  const activeId = store?.getItem(ACTIVE_PROFILE_STORAGE_KEY) || profiles[0].id;
  return profiles.find((p) => p.id === activeId) || profiles[0];
}

export function createUserProfile(
  params: { name: string; avatarId: AnimeAvatarId; isKids?: boolean },
  storage?: Storage,
  now: number = Date.now()
): { profiles: UserProfile[]; created: UserProfile | null; error?: string } {
  const store = getStorage(storage);
  const current = loadProfiles(store || undefined, now);
  if (current.length >= MAX_PROFILES) {
    return { profiles: current, created: null, error: `Maximum ${MAX_PROFILES} profiles allowed.` };
  }
  const trimmed = params.name.trim().slice(0, 24);
  if (!trimmed) {
    return { profiles: current, created: null, error: 'Please enter a profile name.' };
  }
  const created: UserProfile = {
    id: `prof-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    avatarId: isAnimeAvatarId(params.avatarId) ? params.avatarId : 'cyber',
    isKids: Boolean(params.isKids),
    createdAt: now
  };
  const next = [...current, created];
  saveProfilesInternal(next, created.id, store);
  return { profiles: next, created };
}

export function switchUserProfile(profileId: string, storage?: Storage): UserProfile | null {
  const store = getStorage(storage);
  const profiles = loadProfiles(store || undefined);
  const target = profiles.find((p) => p.id === profileId);
  if (!target) return null;
  saveProfilesInternal(profiles, target.id, store);
  return target;
}

export function updateUserProfile(
  profileId: string,
  patch: Partial<Pick<UserProfile, 'name' | 'avatarId' | 'isKids'>>,
  storage?: Storage
): UserProfile[] {
  const store = getStorage(storage);
  const profiles = loadProfiles(store || undefined);
  const next = profiles.map((p) => {
    if (p.id !== profileId) return p;
    return {
      ...p,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 24) || p.name : p.name,
      avatarId: patch.avatarId && isAnimeAvatarId(patch.avatarId) ? patch.avatarId : p.avatarId,
      isKids: patch.isKids !== undefined ? Boolean(patch.isKids) : p.isKids
    };
  });
  const activeId = store?.getItem(ACTIVE_PROFILE_STORAGE_KEY) || next[0].id;
  saveProfilesInternal(next, activeId, store);
  return next;
}

export function deleteUserProfile(profileId: string, storage?: Storage): { profiles: UserProfile[]; error?: string } {
  const store = getStorage(storage);
  const profiles = loadProfiles(store || undefined);
  if (profiles.length <= 1) {
    return { profiles, error: 'You must keep at least one profile.' };
  }
  const next = profiles.filter((p) => p.id !== profileId);
  const prevActive = store?.getItem(ACTIVE_PROFILE_STORAGE_KEY) || next[0].id;
  const nextActive = next.some((p) => p.id === prevActive) ? prevActive : next[0].id;
  saveProfilesInternal(next, nextActive, store);
  return { profiles: next };
}
