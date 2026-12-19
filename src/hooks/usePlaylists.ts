import { useEffect } from "react";
import { useLibraryStore, type Playlist } from "../store/useLibraryStore";
import type { Song } from "../store/usePlayerStore";
import { logUserEvent } from "../services/musicEngine";
import { setStoredCustomPlaylists } from "../utils/storage";
import {
  generatePlaylistShareCode,
  resolvePlaylistFromShareCode,
} from "../utils/playlistShare";
import toast from "react-hot-toast";

const PLAYLISTS_STORAGE_KEY = "musick-local-playlists-v1";

function loadPlaylistsFromStorage(): Playlist[] {
  try {
    const raw = localStorage.getItem(PLAYLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p: Playlist) => ({
      ...p,
      shareCode: p.shareCode || generatePlaylistShareCode(p.name, p.songs || []),
    }));
  } catch {
    return [];
  }
}

function savePlaylistsToStorage(playlists: Playlist[]): void {
  try {
    localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists));
    setStoredCustomPlaylists(
      playlists.map((p) => ({
        id: p.id,
        title: p.name,
        tracks: p.songs || [],
        createdAt: p.created_at ? new Date(p.created_at).getTime() : Date.now(),
      }))
    );
  } catch {
    /* ignore */
  }
}

export const usePlaylists = () => {
  const {
    playlists,
    setPlaylists,
    addPlaylist,
    removePlaylist,
    renamePlaylist,
  } = useLibraryStore();

  useEffect(() => {
    const current = useLibraryStore.getState().playlists;
    if (current.length === 0) {
      const stored = loadPlaylistsFromStorage();
      if (stored.length > 0) setPlaylists(stored);
    }
  }, [setPlaylists]);

  const persist = (next: Playlist[]) => {
    setPlaylists(next);
    savePlaylistsToStorage(next);
  };

  const createNewPlaylist = async (name: string, initialSongs: Song[] = []) => {
    const cleanName = name.trim();
    if (!cleanName) return null;

    const id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const newPlaylist: Playlist = {
      id,
      user_id: "local-user",
      name: cleanName,
      shareCode: generatePlaylistShareCode(cleanName, initialSongs),
      created_at: new Date().toISOString(),
      songs: initialSongs,
    };

    addPlaylist(newPlaylist);
    savePlaylistsToStorage(useLibraryStore.getState().playlists);
    toast.success(`Created playlist "${cleanName}"`);
    return newPlaylist;
  };

  const deletePlaylist = async (id: string) => {
    removePlaylist(id);
    savePlaylistsToStorage(useLibraryStore.getState().playlists);
    toast.success("Playlist deleted");
  };

  const rename = async (id: string, newName: string) => {
    renamePlaylist(id, newName);
    const updated = useLibraryStore.getState().playlists.map((p) =>
      p.id === id
        ? {
            ...p,
            name: newName,
            shareCode: generatePlaylistShareCode(newName, p.songs || []),
          }
        : p
    );
    persist(updated);
  };

  const addSongToPlaylist = async (playlistId: string, song: Song) => {
    const current = useLibraryStore.getState().playlists;
    const target = current.find((p) => p.id === playlistId);
    if (!target) return;

    if ((target.songs || []).some((s) => s.videoId === song.videoId)) {
      toast.error("Song already in playlist");
      return;
    }

    const updated = current.map((p) => {
      if (p.id !== playlistId) return p;
      const nextSongs = [...(p.songs || []), song];
      return {
        ...p,
        songs: nextSongs,
        shareCode: generatePlaylistShareCode(p.name, nextSongs),
      };
    });

    persist(updated);
    logUserEvent("added_to_playlist", song.title, song.artist);
    toast.success(`Added to "${target.name}"`);
  };

  const removeSongFromPlaylist = async (playlistId: string, songId: string) => {
    const current = useLibraryStore.getState().playlists;
    const updated = current.map((p) => {
      if (p.id !== playlistId) return p;
      const nextSongs = (p.songs || []).filter((s) => s.videoId !== songId);
      return {
        ...p,
        songs: nextSongs,
        shareCode: generatePlaylistShareCode(p.name, nextSongs),
      };
    });
    persist(updated);
    toast.success("Removed from playlist");
  };

  const getShareCode = (playlistId: string): string => {
    const pl = useLibraryStore
      .getState()
      .playlists.find((p) => p.id === playlistId);
    if (!pl) return "";
    const code = generatePlaylistShareCode(pl.name, pl.songs || []);
    if (pl.shareCode !== code) {
      const updated = useLibraryStore.getState().playlists.map((p) =>
        p.id === playlistId ? { ...p, shareCode: code } : p
      );
      persist(updated);
    }
    return code;
  };

  const importPlaylistByCode = async (rawCode: string): Promise<Playlist> => {
    const { name, songs } = await resolvePlaylistFromShareCode(rawCode);
    const created = await createNewPlaylist(name, songs);
    if (!created) throw new Error("Failed to save imported playlist");
    return created;
  };

  return {
    playlists,
    createNewPlaylist,
    deletePlaylist,
    rename,
    addSongToPlaylist,
    removeSongFromPlaylist,
    getShareCode,
    importPlaylistByCode,
  };
};
