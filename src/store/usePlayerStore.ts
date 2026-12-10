import { create } from "zustand";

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
  playNext: () => void;
  playPrevious: () => void;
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

  setCurrentSong: (song) => {
    const { currentSong, history } = get();
    if (song === null) {
      set({ currentSong: null, isPlaying: false, isBuffering: false, currentTime: 0, duration: 0 });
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

    // Check if queue needs replenishment
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),

  setIsBuffering: (isBuffering) => set({ isBuffering }),

  setQueue: (queue) => {
    set({ queue });
    setTimeout(() => {
      get().replenishQueueIfNeeded();
    }, 100);
  },

  addToQueue: (song) =>
    set((state) => {
      const alreadyInQueue = state.queue.some(
        (s) => s.videoId === song.videoId,
      );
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
    if (!currentSong || isGeneratingQueueLock) return;

    // Trigger proactive recommendation generation when queue drops <= 3
    if (queue.length <= 3) {
      isGeneratingQueueLock = true;
      try {
        const { getSmartRecommendations } = await import("../utils/smartRecommendations");
        const existingIds = new Set<string>(queue.map((s) => s.videoId));
        if (currentSong.videoId) existingIds.add(currentSong.videoId);

        const recs = await getSmartRecommendations(currentSong, history, existingIds);
        if (recs.length > 0) {
          const freshState = get();
          // Filter out anything added in meantime
          const currentQueueIds = new Set<string>(freshState.queue.map((s) => s.videoId));
          const newItems = recs.filter((s) => !currentQueueIds.has(s.videoId) && s.videoId !== freshState.currentSong?.videoId);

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

  playNext: async () => {
    const { queue, currentSong, history, isShuffle, repeatMode } = get();

    if (repeatMode === "one" && currentSong) {
      set({ currentTime: 0, isPlaying: true });
      return;
    }

    if (queue.length === 0) {
      if (repeatMode === "all" && history.length > 0) {
        // Recycle history back into queue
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
        // Queue is completely empty: generate smart recommendations
        try {
          const { getSmartRecommendations } = await import("../utils/smartRecommendations");
          const smartSongs = await getSmartRecommendations(currentSong, history);
          if (smartSongs.length > 0) {
            const nextSong = smartSongs[0];
            const newQueue = smartSongs.slice(1);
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
