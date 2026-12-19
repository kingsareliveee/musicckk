import { useEffect } from "react";
import {
  getLocalProfile,
  saveLocalProfile,
  updateProfileAvatar,
  clearLocalProfile,
  PROFILE_CHANGED_EVENT,
} from "../lib/localProfile";
import { toLocalUser, useLibraryStore } from "../store/useLibraryStore";

// Hydrate local user synchronously on module load
const initialProfile = getLocalProfile();
if (initialProfile && !useLibraryStore.getState().user) {
  useLibraryStore.getState().setUser(toLocalUser(initialProfile));
}

export const useAuth = () => {
  const user = useLibraryStore((state) => state.user);
  const setUser = useLibraryStore((state) => state.setUser);
  const clearStore = useLibraryStore((state) => state.clearStore);

  useEffect(() => {
    const syncProfile = () => {
      const profile = getLocalProfile();
      setUser(toLocalUser(profile));
    };

    syncProfile();
    window.addEventListener("storage", syncProfile);
    window.addEventListener(PROFILE_CHANGED_EVENT, syncProfile);
    return () => {
      window.removeEventListener("storage", syncProfile);
      window.removeEventListener(PROFILE_CHANGED_EVENT, syncProfile);
    };
  }, [setUser]);

  const updateName = (firstName: string, lastName: string) => {
    const saved = saveLocalProfile(firstName, lastName);
    setUser(toLocalUser(saved));
    return saved;
  };

  const updateAvatar = (avatarId: string, customAvatarUrl?: string) => {
    const saved = updateProfileAvatar(avatarId, customAvatarUrl);
    if (saved) setUser(toLocalUser(saved));
    return saved;
  };

  const resetProfile = () => {
    clearLocalProfile();
    clearStore();
  };

  return {
    user,
    loading: false,
    updateName,
    updateAvatar,
    resetProfile,
  };
};
