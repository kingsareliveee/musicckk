/**
 * localProfile.ts
 * ---------------
 * 100% client-side user profile stored in localStorage.
 * Stores First Name, Last Name, animated avatar selection, and timestamps.
 */

import { DEFAULT_AVATAR_ID } from "./animatedAvatars";

export interface LocalProfile {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  avatarId: string;
  customAvatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

const PROFILE_KEY = "musick-local-profile";
export const PROFILE_CHANGED_EVENT = "musick-local-profile-changed";

export function getLocalProfile(): LocalProfile | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.firstName !== "string" || !parsed.firstName.trim()) {
      return null;
    }
    const firstName = parsed.firstName.trim();
    const lastName = (parsed.lastName || "").trim();
    return {
      id: parsed.id || "local-user",
      firstName,
      lastName,
      fullName: [firstName, lastName].filter(Boolean).join(" "),
      avatarId: parsed.avatarId || DEFAULT_AVATAR_ID,
      customAvatarUrl: typeof parsed.customAvatarUrl === "string" ? parsed.customAvatarUrl : undefined,
      createdAt: parsed.createdAt || new Date().toISOString(),
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveLocalProfile(
  firstName: string,
  lastName: string,
  avatar?: { avatarId?: string; customAvatarUrl?: string }
): LocalProfile {
  const cleanFirst = firstName.trim();
  const cleanLast = lastName.trim();
  const existing = getLocalProfile();
  const profile: LocalProfile = {
    id: existing?.id || "local-user",
    firstName: cleanFirst,
    lastName: cleanLast,
    fullName: [cleanFirst, cleanLast].filter(Boolean).join(" "),
    avatarId: avatar?.avatarId ?? existing?.avatarId ?? DEFAULT_AVATAR_ID,
    customAvatarUrl:
      avatar && "customAvatarUrl" in avatar
        ? avatar.customAvatarUrl
        : existing?.customAvatarUrl,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
  } catch {}

  return profile;
}

export function updateProfileAvatar(
  avatarId: string,
  customAvatarUrl?: string
): LocalProfile | null {
  const existing = getLocalProfile();
  if (!existing) return null;
  return saveLocalProfile(existing.firstName, existing.lastName, {
    avatarId,
    customAvatarUrl,
  });
}

export function clearLocalProfile(): void {
  try {
    localStorage.removeItem(PROFILE_KEY);
    window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
  } catch {}
}
