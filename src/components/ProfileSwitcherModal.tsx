import React, { useEffect, useState } from 'react';
import { X, UserPlus, Check, Trash2, Shield, Sparkles } from 'lucide-react';
import {
  createUserProfile,
  deleteUserProfile,
  loadUserProfilesState,
  PROFILE_AVATAR_PRESETS,
  ProfileStoreState,
  switchUserProfile,
  updateUserProfile,
  USER_PROFILES_EVENT,
  UserProfile
} from '../utils/userProfiles';
import { resolveAnimeAvatar } from '../utils/animeAvatars';

interface ProfileSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (msg: { title: string; description?: string; type?: 'info' | 'success' | 'warning' }) => void;
}

export const ProfileSwitcherModal: React.FC<ProfileSwitcherModalProps> = ({
  isOpen,
  onClose,
  onNotify
}) => {
  const [storeState, setStoreState] = useState<ProfileStoreState>(() => loadUserProfilesState());
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIsKids, setNewIsKids] = useState(false);
  const [newAvatarId, setNewAvatarId] = useState<typeof PROFILE_AVATAR_PRESETS[number]>(PROFILE_AVATAR_PRESETS[0]);

  useEffect(() => {
    if (!isOpen) return;
    setStoreState(loadUserProfilesState());
    setIsCreating(false);
    const syncProfiles = () => setStoreState(loadUserProfilesState());
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener(USER_PROFILES_EVENT, syncProfiles);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener(USER_PROFILES_EVENT, syncProfiles);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) return;
    const res = createUserProfile({
      name: cleaned,
      avatarId: newAvatarId,
      isKids: newIsKids
    });
    setStoreState({ profiles: res.profiles, activeProfile: res.created || storeState.activeProfile });
    setNewName('');
    setNewIsKids(false);
    setIsCreating(false);
    onNotify?.({
      title: `Switched to ${cleaned}`,
      description: newIsKids ? 'Kids safe mode active for this profile.' : 'Profile ready.',
      type: 'success'
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-switcher-heading"
      data-testid="profile-switcher-modal"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/82 backdrop-blur-md p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl border border-white/15 bg-[#111218] p-6 text-white shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profiles dialog"
          className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 pr-10">
          <h2 id="profile-switcher-heading" className="text-xl font-extrabold text-white">
            Who&apos;s Watching?
          </h2>
          <p className="text-xs text-white/60 mt-1">
            Each profile keeps its own watchlist, likes, reminders &amp; Kids filter.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="profiles-list">
          {storeState.profiles.map((profile: UserProfile) => {
            const isActive = profile.id === storeState.activeProfile.id;
            const avatarOption = resolveAnimeAvatar(profile.avatarId);
            return (
              <div
                key={profile.id}
                data-testid={`profile-card-${profile.id}`}
                className={`rounded-2xl border p-3.5 transition-all flex items-center justify-between gap-3 ${
                  isActive
                    ? 'border-white bg-white/10 shadow-[0_0_24px_rgba(255,255,255,0.08)]'
                    : 'border-white/12 bg-white/[0.03] hover:border-white/30'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    const target = switchUserProfile(profile.id);
                    if (target) {
                      setStoreState({ profiles: storeState.profiles, activeProfile: target });
                      onNotify?.({
                        title: `Active profile: ${profile.name}`,
                        type: 'info'
                      });
                    }
                  }}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <img
                    src={avatarOption.src}
                    alt={profile.name}
                    className="h-11 w-11 rounded-full border border-white/20 bg-[#1a1c24] shrink-0 object-cover"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-white truncate">{profile.name}</span>
                      {isActive && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                    </div>
                    <span className="text-[11px] text-white/55 inline-flex items-center gap-1">
                      {profile.isKids ? (
                        <>
                          <Shield className="h-3 w-3 text-sky-400" />
                          <span>Kids Safe</span>
                        </>
                      ) : (
                        <span>Standard</span>
                      )}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {storeState.profiles.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Delete ${profile.name}`}
                      onClick={() => {
                        const res = deleteUserProfile(profile.id);
                        const currentActive = res.profiles.find((p) => p.id === storeState.activeProfile.id) || res.profiles[0];
                        setStoreState({ profiles: res.profiles, activeProfile: currentActive });
                      }}
                      className="grid h-7 w-7 place-items-center rounded-full text-white/50 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {isCreating ? (
          <form onSubmit={handleCreateProfile} className="mt-5 rounded-2xl border border-white/12 bg-[#161820] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-white/80">
                New Profile
              </span>
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="text-xs text-white/55 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {PROFILE_AVATAR_PRESETS.map((preset) => {
                const opt = resolveAnimeAvatar(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNewAvatarId(preset)}
                    className={`h-10 w-10 rounded-full overflow-hidden border-2 shrink-0 cursor-pointer ${
                      newAvatarId === preset ? 'border-white scale-105' : 'border-transparent opacity-65 hover:opacity-100'
                    }`}
                  >
                    <img src={opt.src} alt={opt.label} className="h-full w-full object-cover" />
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="new-profile-name" className="sr-only">
                Profile name
              </label>
              <input
                id="new-profile-name"
                data-testid="new-profile-name-input"
                type="text"
                maxLength={24}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter name (e.g. Alex, Kids)"
                className="w-full rounded-xl border border-white/15 bg-[#101218] px-3.5 py-2 text-sm text-white placeholder-white/35 focus:outline-none focus:border-white/45"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
              <input
                type="checkbox"
                checked={newIsKids}
                onChange={(e) => setNewIsKids(e.target.checked)}
                className="rounded border-white/30"
              />
              <span>Kids Profile (Hides 18+ &amp; mature titles)</span>
            </label>

            <button
              type="submit"
              data-testid="create-profile-submit"
              disabled={!newName.trim()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-bold text-[#0b0b0d] hover:bg-[#e8e8ea] disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Create &amp; Switch Profile</span>
            </button>
          </form>
        ) : (
          storeState.profiles.length < 6 && (
            <button
              type="button"
              data-testid="add-profile-button"
              onClick={() => setIsCreating(true)}
              className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/12 py-2.5 text-xs font-bold text-white cursor-pointer transition-colors"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Profile ({storeState.profiles.length}/6)</span>
            </button>
          )
        )}
      </div>
    </div>
  );
};

export default ProfileSwitcherModal;
