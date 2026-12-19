import { create } from "zustand";
import {
  buildBlockedTitleSet,
  filterUniqueTitleTracks,
  isTitleBlocked,
  normalizeTitle,
} from "../utils/trackNormalization";
import { getDislikedSongs, markSongNotInterested } from "../lib/dislikedSongs";
import { logUserEvent } from "../services/musicEngine";
import { detectVibeCluster, getSessionLockedAutoplay } from "../services/musicApi";
import type { VibeCluster } from "../types/music";
import { useLibraryStore } from "./useLibraryStore";
import { useSettingsStore } from "./useSettingsStore";

export interface Song {
  title: string;
  artist: string;
  videoId: string;
  duration: string;
  thumbnail: string;
  streamUrl?: string;
  previewUrl?: string;
  provider?: string;
  providerSongId?: string;
  album?: string;
  reason?: string;
}

interface PlayerState {
  currentSong: Song | null;
  isPlaying: boolean;
  isBuffering: boolean;
  queue: Song[];
  history: Song[];
  volume: number; // 0 to 1
  currentTime: number;
  duration: number;
  isShuffle: boolean;
  repeatMode: "none" | "all" | "one";
  activeVibeCluster: VibeCluster | null;

  setCurrentSong: (song: Song | null) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  setIsBuffering: (isBuffering: boolean) => void;
  setQueue: (queue: Song[]) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (videoId: string) => void;
  setVolume: (volume: number) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  playNext: (isManualSkip?: boolean) => void;
  playPrevious: () => void;
  hideAndSkipCurrent: () => Promise<void>;
  replenishQueueIfNeeded: () => Promise<void>;
}

function parseDurationToSeconds(
  durationStr: string | undefined | null,
): number {
  if (!durationStr) return 0;
  if (/^\d+$/.test(durationStr)) {
    return parseInt(durationStr, 10);
  }
  const parts = durationStr.split(":").map((p) => parseInt(p, 10));
  if (parts.some(isNaN)) return 0;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

let isGeneratingQueueLock = false;

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentSong: null,
  isPlaying: false,
  isBuffering: false,
  queue: [],
  history: [],
  volume: 0.8, // Default volume
  currentTime: 0,
  duration: 0,
  isShuffle: false,
  repeatMode: "none",
  activeVibeCluster: null,

  setCurrentSong: (song) => {
    const { currentSong, history } = get();
    if (song === null) {
      set({
        currentSong: null,
        isPlaying: false,
        isBuffering: false,
        currentTime: 0,
        duration: 0,
        activeVibeCluster: null,
      });
      return;
    }
    // Guard: if the same song is already loaded, skip entirely.
    if (currentSong && currentSong.videoId === song.videoId) {
      return;
    }
    // Only push to history if a different song is playing
    const updatedHistory =
      currentSong && currentSong.videoId !== song.videoId
        ? [...history, currentSong]
        : history;

    set({
      currentSong: song,
      isPlaying: true,
      isBuffering: true,
      currentTime: 0,
      duration: parseDurationToSeconds(song.duration),
      history: updatedHistory,
    });

    // Detect active Vibe Cluster asynchronously for Guardrail B Session Lock
    detectVibeCluster({ title: song.title, artist: song.artist, album: song.album })
      .then((cluster) => {
        if (get().currentSong?.videoId === song.videoId) {
          set({ activeVibeCluster: cluster });
        }
      })
      .catch(() => {});

    // Check if queue needs replenishment
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),

  setIsBuffering: (isBuffering) => set({ isBuffering }),

  setQueue: (queue) => {
    const { currentSong } = get();
    const blocked = buildBlockedTitleSet([currentSong?.title]);
    const existingIds = new Set<string>(
      currentSong?.videoId ? [currentSong.videoId] : []
    );
    const cleaned = filterUniqueTitleTracks(queue, blocked, existingIds);
    set({ queue: cleaned });
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  addToQueue: (song) =>
    set((state) => {
      const blocked = buildBlockedTitleSet([
        state.currentSong?.title,
        ...state.queue.map((s) => s.title),
      ]);
      const alreadyInQueue =
        state.queue.some((s) => s.videoId === song.videoId) ||
        state.currentSong?.videoId === song.videoId ||
        isTitleBlocked(song.title, blocked);
      if (alreadyInQueue) return state;
      return { queue: [...state.queue, song] };
    }),

  removeFromQueue: (videoId) => {
    set((state) => ({
      queue: state.queue.filter((song) => song.videoId !== videoId),
    }));
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  setVolume: (volume) => set({ volume }),

  setCurrentTime: (currentTime) => set({ currentTime }),

  setDuration: (duration) => set({ duration }),

  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),

  toggleShuffle: () => set((state) => ({ isShuffle: !state.isShuffle })),

  toggleRepeat: () =>
    set((state) => {
      const modes: ("none" | "all" | "one")[] = ["none", "all", "one"];
      const currentIndex = modes.indexOf(state.repeatMode);
      const nextIndex = (currentIndex + 1) % modes.length;
      return { repeatMode: modes[nextIndex] };
    }),

  replenishQueueIfNeeded: async () => {
    const { queue, currentSong, history } = get();
    const { autoplay, useHistory, avoidRecent } = useSettingsStore.getState();
    if (!currentSong || !autoplay || isGeneratingQueueLock) return;

    // Trigger proactive recommendation generation when queue drops <= 3
    if (queue.length <= 3) {
      isGeneratingQueueLock = true;
      try {
        const userId = useLibraryStore.getState().user?.id;
        const disliked = getDislikedSongs(userId);
        const recentTitles = avoidRecent || useHistory ? history.map((h) => h.title) : [];
        const blockedTitles = buildBlockedTitleSet([
          currentSong.title,
          ...recentTitles,
          ...queue.map((q) => q.title),
          ...disliked.map((d) => d.title),
        ]);

        const existingIds = new Set<string>(queue.map((s) => s.videoId));
        if (currentSong.videoId) existingIds.add(currentSong.videoId);
        disliked.forEach((d) => d.videoId && existingIds.add(d.videoId));

        // 1. Guardrail B: Session-Locked Vibe Continuity + BPM + Anti-Duplicate Engine
        const locked = await getSessionLockedAutoplay({
          currentTrack: {
            title: currentSong.title,
            artist: currentSong.artist,
            album: currentSong.album,
          },
          excludeNormalizedTitles: Array.from(blockedTitles),
          existingIds: Array.from(existingIds),
        });
        if (get().currentSong?.videoId === currentSong.videoId) {
          set({ activeVibeCluster: locked.cluster });
        }
        let recs = locked.tracks;

        // 2. Secondary fallback to local smartRecommendations if needed (strictly excluding punjabi_urban during ghazal_qawwali lock)
        if (recs.length === 0) {
          const { getSmartRecommendations } = await import("../utils/smartRecommendations");
          recs = await getSmartRecommendations(currentSong, history, existingIds);
        }

        if (recs.length > 0) {
          const freshState = get();
          const freshBlocked = buildBlockedTitleSet([
            freshState.currentSong?.title,
            ...freshState.history.map((h) => h.title),
            ...freshState.queue.map((q) => q.title),
            ...disliked.map((d) => d.title),
          ]);
          const currentQueueIds = new Set<string>(freshState.queue.map((s) => s.videoId));
          if (freshState.currentSong?.videoId) currentQueueIds.add(freshState.currentSong.videoId);

          const newItems = filterUniqueTitleTracks(recs, freshBlocked, currentQueueIds);
          if (newItems.length > 0) {
            set({ queue: [...freshState.queue, ...newItems] });
          }
        }
      } catch (err) {
        console.warn("[usePlayerStore] Background queue replenishment failed:", err);
      } finally {
        isGeneratingQueueLock = false;
      }
    }
  },

  hideAndSkipCurrent: async () => {
    const { currentSong, queue } = get();
    if (!currentSong) return;
    const userId = useLibraryStore.getState().user?.id;
    const hiddenNorm = normalizeTitle(currentSong.title);

    await markSongNotInterested(currentSong, userId);
    logUserEvent("track_hidden", currentSong.title, currentSong.artist);

    // Strip any same-title or same-ID items from queue before skipping
    const cleanedQueue = queue.filter(
      (s) => s.videoId !== currentSong.videoId && normalizeTitle(s.title) !== hiddenNorm
    );
    set({ queue: cleanedQueue });
    await get().playNext(false);
  },

  playNext: async (isManualSkip = false) => {
    const { queue, currentSong, history, isShuffle, repeatMode, currentTime } = get();

    // Signal tracking: skip_early (-3) if user manually skips within first 8 seconds
    if (isManualSkip && currentSong && currentTime < 8) {
      logUserEvent("skip_early", currentSong.title, currentSong.artist);
    }

    if (repeatMode === "one" && currentSong) {
      set({ currentTime: 0, isPlaying: true });
      return;
    }

    if (queue.length === 0) {
      if (repeatMode === "all" && history.length > 0) {
        const fullList = [...history];
        if (currentSong) fullList.push(currentSong);
        const nextSong = fullList[0];
        const newQueue = fullList.slice(1);
        set({
          currentSong: nextSong,
          queue: newQueue,
          history: [],
          currentTime: 0,
          duration: parseDurationToSeconds(nextSong.duration),
          isPlaying: true,
          isBuffering: true,
        });
      } else {
        const { autoplay, useHistory, avoidRecent } = useSettingsStore.getState();
        if (!autoplay) {
          set({ isPlaying: false, isBuffering: false });
          return;
        }
        // Queue is completely empty: fetch autoplay tracks with strict anti-same-title blocking
        try {
          const userId = useLibraryStore.getState().user?.id;
          const disliked = getDislikedSongs(userId);
          const blockedTitles = buildBlockedTitleSet([
            currentSong?.title,
            ...(avoidRecent || useHistory ? history.map((h) => h.title) : []),
            ...disliked.map((d) => d.title),
          ]);
          const avoidIds = new Set<string>(disliked.map((d) => d.videoId));
          if (currentSong?.videoId) avoidIds.add(currentSong.videoId);

          let smartSongs: Song[] = [];
          if (currentSong) {
            const locked = await getSessionLockedAutoplay({
              currentTrack: {
                title: currentSong.title,
                artist: currentSong.artist,
                album: currentSong.album,
              },
              excludeNormalizedTitles: Array.from(blockedTitles),
              existingIds: Array.from(avoidIds),
            });
            set({ activeVibeCluster: locked.cluster });
            smartSongs = locked.tracks;
          }

          if (smartSongs.length === 0) {
            const { getSmartRecommendations } = await import("../utils/smartRecommendations");
            smartSongs = await getSmartRecommendations(currentSong, history, avoidIds);
          }

          const uniqueNext = filterUniqueTitleTracks(smartSongs, blockedTitles, avoidIds);
          if (uniqueNext.length > 0) {
            const nextSong = uniqueNext[0];
            const newQueue = uniqueNext.slice(1);
            const updatedHistory = currentSong ? [...history, currentSong] : history;

            set({
              currentSong: nextSong,
              queue: newQueue,
              history: updatedHistory,
              currentTime: 0,
              duration: parseDurationToSeconds(nextSong.duration),
              isPlaying: true,
              isBuffering: true,
            });
            return;
          }
        } catch (err) {
          console.error("Smart queue generation failed:", err);
        }
        set({ isPlaying: false, isBuffering: false });
      }
      return;
    }

    let nextSong: Song;
    let newQueue: Song[];

    if (isShuffle) {
      const randomIndex = Math.floor(Math.random() * queue.length);
      nextSong = queue[randomIndex];
      newQueue = queue.filter((_, idx) => idx !== randomIndex);
    } else {
      nextSong = queue[0];
      newQueue = queue.slice(1);
    }

    const updatedHistory = currentSong ? [...history, currentSong] : history;

    set({
      currentSong: nextSong,
      queue: newQueue,
      history: updatedHistory,
      currentTime: 0,
      duration: parseDurationToSeconds(nextSong.duration),
      isPlaying: true,
      isBuffering: true,
    });

    // Proactively check if queue needs replenishment
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  playPrevious: () => {
    const { history, currentSong, queue } = get();
    if (history.length === 0) return;

    const previousSong = history[history.length - 1];
    const updatedHistory = history.slice(0, -1);
    const updatedQueue = currentSong ? [currentSong, ...queue] : queue;

    set({
      currentSong: previousSong,
      history: updatedHistory,
      queue: updatedQueue,
      currentTime: 0,
      duration: parseDurationToSeconds(previousSong.duration),
      isPlaying: true,
      isBuffering: true,
    });

    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },
}));
