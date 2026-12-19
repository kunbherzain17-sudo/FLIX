import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Check, Users, ShieldCheck } from 'lucide-react';
import {
  createUserProfile,
  deleteUserProfile,
  getActiveProfile,
  loadProfiles,
  MAX_PROFILES,
  switchUserProfile,
  updateUserProfile,
  UserProfile
} from '../utils/userProfiles';
import { ANIME_AVATARS, AnimeAvatarId, resolveAnimeAvatar } from '../utils/animeAvatars';

interface ProfilesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProfileSwitched?: (profile: UserProfile) => void;
}

export const ProfilesModal: React.FC<ProfilesModalProps> = ({
  isOpen,
  onClose,
  onProfileSwitched
}) => {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeId, setActiveId] = useState<string>('default');
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAvatar, setNewAvatar] = useState<AnimeAvatarId>('cyber');
  const [newIsKids, setNewIsKids] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setProfiles(loadProfiles());
    setActiveId(getActiveProfile().id);
    setIsAdding(false);
    setEditingId(null);
    setErrorText(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelect = (profile: UserProfile) => {
    const switched = switchUserProfile(profile.id);
    if (switched) {
      setActiveId(switched.id);
      onProfileSwitched?.(switched);
      onClose();
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    const res = createUserProfile({ name: newName, avatarId: newAvatar, isKids: newIsKids });
    if (res.error || !res.created) {
      setErrorText(res.error || 'Could not add profile.');
      return;
    }
    setProfiles(res.profiles);
    setActiveId(res.created.id);
    setNewName('');
    setNewIsKids(false);
    setIsAdding(false);
    onProfileSwitched?.(res.created);
  };

  const handleDelete = (id: string) => {
    setErrorText(null);
    const res = deleteUserProfile(id);
    if (res.error) {
      setErrorText(res.error);
      return;
    }
    setProfiles(res.profiles);
    setActiveId(getActiveProfile().id);
  };

  const handleToggleKids = (profile: UserProfile) => {
    const next = updateUserProfile(profile.id, { isKids: !profile.isKids });
    setProfiles(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage user profiles"
      data-testid="profiles-modal"
      className="fixed inset-0 z-[155] flex items-center justify-center bg-black/82 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#111218] p-5 sm:p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.9)] max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/10">
              <Users className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">Who&apos;s watching?</h2>
              <p className="text-xs text-white/55">
                Add up to {MAX_PROFILES} profiles on this device.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profiles"
            className="grid h-8 w-8 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorText && (
          <p className="mt-3 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {errorText}
          </p>
        )}

        {!isAdding ? (
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
            {profiles.map((profile) => {
              const avatar = resolveAnimeAvatar(profile.avatarId);
              const isCurrent = profile.id === activeId;
              return (
                <div
                  key={profile.id}
                  data-testid={`profile-card-${profile.id}`}
                  className={`relative flex flex-col items-center rounded-2xl border p-3.5 transition-all ${
                    isCurrent
                      ? 'border-white bg-white/[0.08]'
                      : 'border-white/12 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelect(profile)}
                    className="flex flex-col items-center gap-2.5 w-full cursor-pointer"
                  >
                    <div className="relative">
                      <img
                        src={avatar.src}
                        alt={profile.name}
                        className="h-16 w-16 rounded-full object-cover object-[center_25%] ring-2 ring-white/15"
                      />
                      {isCurrent && (
                        <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-white text-[#0b0b0d]">
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <div className="text-center min-w-0 w-full">
                      <p className="text-sm font-bold text-white truncate">{profile.name}</p>
                      {profile.isKids && (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                          <ShieldCheck className="h-3 w-3" />
                          Kids
                        </span>
                      )}
                    </div>
                  </button>

                  {editingId === profile.id ? (
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleKids(profile)}
                        className="rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/20 cursor-pointer"
                      >
                        {profile.isKids ? 'Adult' : 'Kids'}
                      </button>
                      {profiles.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDelete(profile.id)}
                          aria-label={`Delete ${profile.name}`}
                          className="rounded-lg border border-red-400/25 bg-red-500/15 p-1 text-red-200 hover:bg-red-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg px-1.5 py-1 text-[10px] text-white/60 hover:text-white cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingId(profile.id)}
                      className="mt-2 text-[10.5px] font-medium text-white/45 hover:text-white/85 cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>
              );
            })}

            {profiles.length < MAX_PROFILES && (
              <button
                type="button"
                data-testid="add-profile-button"
                onClick={() => setIsAdding(true)}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/22 bg-white/[0.02] p-4 text-white/75 hover:border-white/45 hover:bg-white/[0.06] hover:text-white transition-all cursor-pointer min-h-[146px]"
              >
                <span className="grid h-12 w-12 place-items-center rounded-full bg-white/10">
                  <Plus className="h-6 w-6" />
                </span>
                <span className="text-xs font-bold">Add Profile</span>
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleCreate} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">
                Profile Name
              </label>
              <input
                type="text"
                data-testid="new-profile-name-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={24}
                placeholder="e.g. Sarah, Kids, Guest"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white/45 focus:outline-none"
                autoFocus
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-white/70 mb-2">Choose Avatar</p>
              <div className="flex flex-wrap gap-2">
                {ANIME_AVATARS.map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => setNewAvatar(av.id)}
                    className={`rounded-full p-0.5 transition-all cursor-pointer ${
                      newAvatar === av.id ? 'ring-2 ring-white scale-105' : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={av.src}
                      alt={av.label}
                      className="h-10 w-10 rounded-full object-cover object-[center_25%]"
                    />
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newIsKids}
                onChange={(e) => setNewIsKids(e.target.checked)}
                className="h-4 w-4 rounded accent-white"
              />
              <span className="text-xs text-white/80 font-medium">
                Kids Profile (prioritize Family, Animation &amp; Kids safe titles)
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setErrorText(null);
                }}
                className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/80 hover:bg-white/12 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="save-new-profile-button"
                className="rounded-full bg-white hover:bg-[#eaeaea] px-5 py-2 text-xs font-bold text-[#0b0b0d] cursor-pointer"
              >
                Create Profile
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
