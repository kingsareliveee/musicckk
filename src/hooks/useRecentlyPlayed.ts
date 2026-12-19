import { useEffect } from "react";
import { useLibraryStore } from "../store/useLibraryStore";
import { useSettingsStore } from "../store/useSettingsStore";
import type { Song } from "../store/usePlayerStore";

const RECENTLY_PLAYED_KEY = "musick-recently-played-v1";
const MAX_RECENT = 50;

function loadRecentlyPlayed(): Song[] {
  try {
    const raw = localStorage.getItem(RECENTLY_PLAYED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentlyPlayed(songs: Song[]): void {
  try {
    localStorage.setItem(
      RECENTLY_PLAYED_KEY,
      JSON.stringify(songs.slice(0, MAX_RECENT))
    );
  } catch {
    /* ignore */
  }
}

export const useRecentlyPlayed = () => {
  const {
    recentlyPlayed,
    setRecentlyPlayed,
    addRecentlyPlayed,
    removeRecentlyPlayed,
    clearRecentlyPlayed,
  } = useLibraryStore();

  useEffect(() => {
    const existing = useLibraryStore.getState().recentlyPlayed;
    if (existing.length === 0) {
      const stored = loadRecentlyPlayed();
      if (stored.length > 0) {
        setRecentlyPlayed(stored);
      }
    }
  }, [setRecentlyPlayed]);

  const logPlay = async (song: Song) => {
    if (!song) return;
    if (!useSettingsStore.getState().recentlyPlayed) return;
    const vid = song.videoId || (song as unknown as { id?: string }).id;
    if (!vid) return;

    const currentHead = useLibraryStore.getState().recentlyPlayed[0];
    if (currentHead && currentHead.videoId === vid) return;

    const songWithId: Song = {
      ...song,
      videoId: vid,
      provider: song.provider || "jiosaavn",
      providerSongId: vid,
    };

    addRecentlyPlayed(songWithId);
    saveRecentlyPlayed(useLibraryStore.getState().recentlyPlayed);

    // Track top tracks locally
    try {
      const topTracks = JSON.parse(
        localStorage.getItem("musick-top-tracks") || "[]"
      );
      const idx = topTracks.findIndex(
        (t: { video_id?: string; id?: string }) => t.video_id === vid || t.id === vid
      );
      if (idx !== -1) {
        topTracks[idx].play_count += 1;
      } else {
        topTracks.push({
          id: vid,
          video_id: vid,
          title: song.title,
          artist: song.artist,
          thumbnail: song.thumbnail,
          play_count: 1,
          created_at: new Date().toISOString(),
        });
      }
      localStorage.setItem("musick-top-tracks", JSON.stringify(topTracks));
    } catch {
      /* ignore */
    }
  };

  const removeFromRecentlyPlayed = (videoId: string) => {
    removeRecentlyPlayed(videoId);
    saveRecentlyPlayed(useLibraryStore.getState().recentlyPlayed);
  };

  const clearAllRecentlyPlayed = () => {
    clearRecentlyPlayed();
    saveRecentlyPlayed([]);
  };

  return {
    recentlyPlayed,
    logPlay,
    removeFromRecentlyPlayed,
    clearAllRecentlyPlayed,
  };
};
