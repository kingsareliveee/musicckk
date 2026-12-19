import { create } from "zustand";
import type { Song } from "./usePlayerStore";
import type { LocalProfile } from "../lib/localProfile";
import { makeTrackKey } from "../utils/trackNormalization";

export interface LocalUser {
  id: string;
  firstName: string;
  lastName: string;
  user_metadata: {
    full_name: string;
    first_name: string;
    last_name: string;
    avatar_id?: string;
    avatar_url?: string;
  };
}

export function toLocalUser(profile: LocalProfile | null): LocalUser | null {
  if (!profile) return null;
  return {
    id: profile.id,
    firstName: profile.firstName,
    lastName: profile.lastName,
    user_metadata: {
      full_name: profile.fullName,
      first_name: profile.firstName,
      last_name: profile.lastName,
      avatar_id: profile.avatarId,
      avatar_url: profile.customAvatarUrl,
    },
  };
}

export interface Playlist {
  id: string;
  user_id: string;
  name: string;
  shareCode?: string;
  created_at: string;
  songs?: Song[];
}

export interface LibraryState {
  user: LocalUser | null;
  likedSongs: Record<string, Song>;
  playlists: Playlist[];
  recentlyPlayed: Song[];

  setUser: (user: LocalUser | null) => void;
  setLikedSongs: (songs: Record<string, Song>) => void;
  addLikedSong: (song: Song) => void;
  removeLikedSong: (videoId: string) => void;

  setPlaylists: (playlists: Playlist[]) => void;
  addPlaylist: (playlist: Playlist) => void;
  removePlaylist: (id: string) => void;
  renamePlaylist: (id: string, newName: string) => void;

  setRecentlyPlayed: (songs: Song[]) => void;
  addRecentlyPlayed: (song: Song) => void;
  removeRecentlyPlayed: (videoId: string) => void;
  clearRecentlyPlayed: () => void;

  clearStore: () => void;
}

export const useLibraryStore = create<LibraryState>((set) => ({
  user: null,
  likedSongs: {},
  playlists: [],
  recentlyPlayed: [],

  setUser: (user) => set({ user }),

  setLikedSongs: (likedSongs) => set({ likedSongs }),

  addLikedSong: (song) =>
    set((state) => ({
      likedSongs: { ...state.likedSongs, [song.videoId]: song },
    })),

  removeLikedSong: (videoId) =>
    set((state) => {
      const newLiked = { ...state.likedSongs };
      delete newLiked[videoId];
      return { likedSongs: newLiked };
    }),

  setPlaylists: (playlists) => set({ playlists }),

  addPlaylist: (playlist) =>
    set((state) => ({
      playlists: [playlist, ...state.playlists],
    })),

  removePlaylist: (id) =>
    set((state) => ({
      playlists: state.playlists.filter((p) => p.id !== id),
    })),

  renamePlaylist: (id, newName) =>
    set((state) => ({
      playlists: state.playlists.map((p) =>
        p.id === id ? { ...p, name: newName } : p
      ),
    })),

  setRecentlyPlayed: (recentlyPlayed) =>
    set(() => {
      const key = (s: any) => s.videoId || s.id;
      const seenIds = new Set<string>();
      const seenTracks = new Set<string>();
      const filtered: typeof recentlyPlayed = [];
      for (const s of recentlyPlayed) {
        const k = key(s as any);
        if (!k || seenIds.has(k)) continue;
        const tk = s?.title ? makeTrackKey(s.artist || "", s.title) : "";
        if (tk && seenTracks.has(tk)) continue;
        seenIds.add(k);
        if (tk) seenTracks.add(tk);
        filtered.push(s);
        if (filtered.length >= 50) break;
      }
      return { recentlyPlayed: filtered };
    }),

  addRecentlyPlayed: (song) =>
    set((state) => {
      if (!song) return state;
      const key = (s: any) => (s && typeof s === "object" ? s.videoId || s.id : null);
      const songKey = key(song);
      if (!songKey) return state;
      const trackKey = song.title ? makeTrackKey(song.artist || "", song.title) : "";

      const first = state.recentlyPlayed[0];
      if (first && key(first) === songKey) {
        return state;
      }
      const filtered = state.recentlyPlayed.filter(
        (s) => key(s) !== songKey && (!trackKey || makeTrackKey(s.artist || "", s.title || "") !== trackKey)
      );
      const newList = [song, ...filtered].slice(0, 50);
      return { recentlyPlayed: newList };
    }),

  removeRecentlyPlayed: (videoId) =>
    set((state) => ({
      recentlyPlayed: state.recentlyPlayed.filter(
        (s) => (s.videoId || (s as any).id) !== videoId
      ),
    })),

  clearRecentlyPlayed: () => set({ recentlyPlayed: [] }),

  clearStore: () =>
    set({
      user: null,
      likedSongs: {},
      playlists: [],
      recentlyPlayed: [],
    }),
}));
