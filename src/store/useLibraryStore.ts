import { create } from "zustand";
import type { Song } from "./usePlayerStore";
import type { LocalProfile } from "../lib/localProfile";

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
      const seen = new Set<string>();
      const filtered: typeof recentlyPlayed = [];
      for (const s of recentlyPlayed) {
        const k = key(s as any);
        if (seen.has(k)) continue;
        seen.add(k);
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

      const first = state.recentlyPlayed[0];
      if (first && key(first) === songKey) {
        return state;
      }
      const filtered = state.recentlyPlayed.filter((s) => key(s) !== songKey);
      const newList = [song, ...filtered].slice(0, 50);
      return { recentlyPlayed: newList };
    }),

  clearStore: () =>
    set({
      user: null,
      likedSongs: {},
      playlists: [],
      recentlyPlayed: [],
    }),
}));
