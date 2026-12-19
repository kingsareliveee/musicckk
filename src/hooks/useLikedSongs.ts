import { useEffect } from "react";
import { useLibraryStore } from "../store/useLibraryStore";
import type { Song } from "../store/usePlayerStore";
import { logUserEvent } from "../services/musicEngine";
import toast from "react-hot-toast";

const LIKED_SONGS_KEY = "musick-liked-songs-v1";

function loadLikedMap(): Record<string, Song> {
  try {
    const raw = localStorage.getItem(LIKED_SONGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveLikedMap(map: Record<string, Song>): void {
  try {
    localStorage.setItem(LIKED_SONGS_KEY, JSON.stringify(map));
  } catch {}
}

export const useLikedSongs = () => {
  const { likedSongs, setLikedSongs, addLikedSong, removeLikedSong } =
    useLibraryStore();

  useEffect(() => {
    const current = useLibraryStore.getState().likedSongs;
    if (Object.keys(current).length === 0) {
      setLikedSongs(loadLikedMap());
    }
  }, [setLikedSongs]);

  const isLiked = (videoId: string) => !!likedSongs[videoId];

  const toggleLike = async (song: Song) => {
    if (!song?.videoId) return;
    const currentlyLiked = isLiked(song.videoId);

    if (currentlyLiked) {
      removeLikedSong(song.videoId);
      const next = { ...useLibraryStore.getState().likedSongs };
      delete next[song.videoId];
      saveLikedMap(next);
      toast.success("Removed from Liked Songs");
    } else {
      addLikedSong(song);
      const next = {
        ...useLibraryStore.getState().likedSongs,
        [song.videoId]: song,
      };
      saveLikedMap(next);
      logUserEvent("track_liked", song.title, song.artist);
      toast.success("Added to Liked Songs");
    }
  };

  return { likedSongs, isLiked, toggleLike };
};
