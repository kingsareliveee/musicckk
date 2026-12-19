import { useEffect, useRef } from "react";
import { audioEngine } from "../lib/audioEngine";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { getSongById } from "../lib/jiosaavn";
import { upsertListeningHistory, guestUpsert } from "../lib/listeningHistory";
import { useLibraryStore } from "../store/useLibraryStore";
import { logUserEvent } from "../services/musicEngine";

/**
 * AudioProvider — Bridges singleton AudioEngine with the Zustand player store.
 * Provides production-grade playback resilience, exponential backoff stream recovery,
 * background preloading, and Media Session API coordination.
 */

let globalLoadedVideoId: string | null = null;
let globalLoadToken = 0;
let recoveryAttemptCount = 0;
let isRecovering = false;

interface ListenSession {
  videoId: string;
  song: Song;
  startedAt: number;
  accumulatedSeconds: number;
  committed: boolean;
  completedEventLogged?: boolean;
}
let currentListenSession: ListenSession | null = null;

async function maybeCommitHistory(
  session: ListenSession,
  totalDurationSeconds: number,
  userId: string | null,
): Promise<void> {
  if (!session.completedEventLogged && totalDurationSeconds > 0 && session.accumulatedSeconds >= totalDurationSeconds * 0.8) {
    session.completedEventLogged = true;
    logUserEvent(userId, "play_completed", session.song.title, session.song.artist);
  }
  if (session.committed) return;
  const { accumulatedSeconds } = session;
  const threshold50pct = totalDurationSeconds > 0 ? totalDurationSeconds * 0.5 : Infinity;
  const metThreshold = accumulatedSeconds >= 30 || accumulatedSeconds >= threshold50pct;
  if (!metThreshold) return;

  session.committed = true;

  if (userId) {
    await upsertListeningHistory(userId, session.song, Math.round(accumulatedSeconds), totalDurationSeconds);
  } else {
    guestUpsert(session.song, Math.round(accumulatedSeconds));
  }
}

export const AudioProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { logPlay } = useRecentlyPlayed();
  const userRef = useRef<string | null>(null);

  useEffect(() => {
    userRef.current = useLibraryStore.getState().user?.id ?? null;
    return useLibraryStore.subscribe((state) => {
      userRef.current = state.user?.id ?? null;
    });
  }, []);

  const logPlayRef = useRef(logPlay);
  logPlayRef.current = logPlay;

  const storeRef = useRef(usePlayerStore.getState());
  useEffect(() => {
    return usePlayerStore.subscribe((state) => {
      storeRef.current = state;
    });
  }, []);

  // ── STREAM RECOVERY WITH EXPONENTIAL BACKOFF ─────────────────────────
  const attemptStreamRecovery = async (failedSong: Song, reason: string) => {
    const activeSong = storeRef.current.currentSong;
    if (!activeSong || activeSong.videoId !== failedSong.videoId) {
      // User already moved on to another song
      return;
    }

    if (isRecovering) return;
    isRecovering = true;
    recoveryAttemptCount++;

    const maxRetries = 3;
    const currentToken = globalLoadToken;
    const lastPosition = audioEngine.getCurrentTime();
    const wasPlaying = storeRef.current.isPlaying;

    console.warn(
      `[AudioProvider] Initiating stream recovery for "${failedSong.title}" (Attempt ${recoveryAttemptCount}/${maxRetries}) due to: ${reason}`
    );

    storeRef.current.setIsBuffering(true);

    if (recoveryAttemptCount > maxRetries) {
      console.error(
        `[AudioProvider] Stream recovery failed after ${maxRetries} attempts for "${failedSong.title}". Skipping to next track.`
      );
      isRecovering = false;
      recoveryAttemptCount = 0;
      storeRef.current.setIsBuffering(false);
      storeRef.current.playNext();
      return;
    }

    // Backoff delays: Attempt 1 -> 0ms, Attempt 2 -> 1000ms, Attempt 3 -> 2000ms
    const delay = recoveryAttemptCount === 1 ? 0 : (recoveryAttemptCount - 1) * 1000;
    if (delay > 0) {
      await new Promise((res) => setTimeout(res, delay));
    }

    // Check if song changed during delay
    if (currentToken !== globalLoadToken || storeRef.current.currentSong?.videoId !== failedSong.videoId) {
      isRecovering = false;
      return;
    }

    try {
      const isCatalogPreview =
        failedSong.videoId.startsWith("itunes-") ||
        failedSong.videoId.startsWith("deezer-");

      // Fetch fresh stream URL from JioSaavn unless track uses a catalog preview URL
      const fresh = isCatalogPreview ? null : await getSongById(failedSong.videoId);
      if (currentToken !== globalLoadToken) {
        isRecovering = false;
        return;
      }

      const newStreamUrl = fresh?.streamUrl || failedSong.previewUrl || failedSong.streamUrl;
      if (newStreamUrl) {
        await audioEngine.reloadStream(
          failedSong.videoId,
          newStreamUrl,
          lastPosition,
          wasPlaying
        );
        console.info(`[AudioProvider] Successfully recovered stream for "${failedSong.title}"`);
        isRecovering = false;
        recoveryAttemptCount = 0;
        storeRef.current.setIsBuffering(false);
        return;
      }
    } catch (err) {
      console.warn(`[AudioProvider] Recovery attempt ${recoveryAttemptCount} error:`, err);
    }

    isRecovering = false;
    // Try next retry attempt recursively
    attemptStreamRecovery(failedSong, "Retry attempt failed");
  };

  // ── WIRE AUDIO ENGINE CALLBACKS ─────────────────────────────────────
  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (time) => {
        storeRef.current.setCurrentTime(time);
        if (currentListenSession) {
          currentListenSession.accumulatedSeconds = Math.max(
            currentListenSession.accumulatedSeconds,
            time
          );
          const totalDur = storeRef.current.duration || 0;
          if (
            !currentListenSession.completedEventLogged &&
            totalDur > 0 &&
            currentListenSession.accumulatedSeconds >= totalDur * 0.8
          ) {
            currentListenSession.completedEventLogged = true;
            logUserEvent(
              userRef.current,
              "play_completed",
              currentListenSession.song.title,
              currentListenSession.song.artist
            );
          }
        }
      },
      onDurationChange: (dur) => {
        storeRef.current.setDuration(dur);
      },
      onLoadedMetadata: (dur) => {
        storeRef.current.setDuration(dur);
      },
      onCanPlay: () => {
        storeRef.current.setIsBuffering(false);
        if (storeRef.current.isPlaying && !audioEngine.isPlaying()) {
          audioEngine.play();
        }
      },
      onCanPlayThrough: () => {
        storeRef.current.setIsBuffering(false);
      },
      onPlaying: () => {
        storeRef.current.setIsBuffering(false);
        if (!storeRef.current.isPlaying) {
          storeRef.current.setIsPlaying(true);
        }
      },
      onWaiting: () => {
        if (storeRef.current.isPlaying) {
          storeRef.current.setIsBuffering(true);
        }
      },
      onStalled: () => {
        if (storeRef.current.isPlaying) {
          storeRef.current.setIsBuffering(true);
        }
      },
      onStallTimeout: () => {
        const cur = storeRef.current.currentSong;
        if (cur) {
          attemptStreamRecovery(cur, "Audio stalled watchdog timeout");
        }
      },
      onEnded: () => {
        storeRef.current.setIsBuffering(false);
        recoveryAttemptCount = 0;
        if (currentListenSession && !currentListenSession.committed) {
          const totalDur = storeRef.current.duration || 0;
          currentListenSession.accumulatedSeconds = totalDur;
          maybeCommitHistory(currentListenSession, totalDur, userRef.current).catch(console.error);
        }
        storeRef.current.playNext();
      },
      onError: (errorMsg) => {
        const cur = storeRef.current.currentSong;
        if (cur) {
          attemptStreamRecovery(cur, errorMsg);
        }
      },
      onPlay: () => {
        if (!storeRef.current.isPlaying) {
          storeRef.current.setIsPlaying(true);
        }
      },
      onPause: () => {
        if (storeRef.current.isPlaying && !audioEngine.isSeeking()) {
          storeRef.current.setIsPlaying(false);
        }
      },
    });

    audioEngine.setVolume(usePlayerStore.getState().volume);

    return () => {
      audioEngine.setCallbacks({});
    };
  }, []);

  // ── MEDIA SESSION API INTEGRATION ────────────────────────────────────
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;

    const current = storeRef.current.currentSong;
    if (current) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: current.album || "Musick",
        artwork: current.thumbnail
          ? [
              { src: current.thumbnail, sizes: "96x96", type: "image/jpeg" },
              { src: current.thumbnail, sizes: "256x256", type: "image/jpeg" },
              { src: current.thumbnail, sizes: "512x512", type: "image/jpeg" },
            ]
          : [],
      });
    }

    navigator.mediaSession.setActionHandler("play", () => {
      storeRef.current.setIsPlaying(true);
      audioEngine.play();
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      storeRef.current.setIsPlaying(false);
      audioEngine.pause();
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => {
      storeRef.current.playPrevious();
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => {
      storeRef.current.playNext(true);
    });
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (typeof details.seekTime === "number") {
        audioEngine.seek(details.seekTime);
        storeRef.current.setCurrentTime(details.seekTime);
      }
    });
  }, []);

  // ── PRELOAD NEXT SONG STREAM IN BACKGROUND ───────────────────────────
  useEffect(() => {
    const unsub = usePlayerStore.subscribe((state) => {
      const isPlaying = state.isPlaying;
      const nextSong = state.queue[0];
      if (isPlaying && nextSong && !nextSong.streamUrl) {
        // Resolve streamUrl for the next song in background without blocking
        getSongById(nextSong.videoId)
          .then((fresh) => {
            if (fresh?.streamUrl) {
              const currentQueue = usePlayerStore.getState().queue;
              if (currentQueue[0]?.videoId === nextSong.videoId) {
                const updatedQueue = [...currentQueue];
                updatedQueue[0] = { ...updatedQueue[0], streamUrl: fresh.streamUrl };
                usePlayerStore.setState({ queue: updatedQueue });
              }
            }
          })
          .catch(() => {});
      }
    });
    return unsub;
  }, []);

  // ── REACT TO CURRENT SONG CHANGES ────────────────────────────────────
  useEffect(() => {
    let prevSong: Song | null | undefined = undefined;

    const unsub = usePlayerStore.subscribe((state) => {
      const song = state.currentSong;

      if (song?.videoId === prevSong?.videoId) return;

      if (prevSong && currentListenSession && currentListenSession.videoId === prevSong.videoId) {
        const totalDur = storeRef.current.duration || 0;
        maybeCommitHistory(currentListenSession, totalDur, userRef.current).catch(console.error);
      }

      prevSong = song;
      recoveryAttemptCount = 0;
      isRecovering = false;

      if (!song) {
        if (globalLoadedVideoId !== null) {
          audioEngine.unload();
          globalLoadedVideoId = null;
        }
        currentListenSession = null;
        return;
      }

      if (song.videoId !== globalLoadedVideoId) {
        const loadToken = ++globalLoadToken;
        storeRef.current.setIsBuffering(true);

        (async () => {
          try {
            let streamUrl = song.streamUrl;

            if (!streamUrl) {
              const fresh = await getSongById(song.videoId);
              streamUrl = fresh?.streamUrl;
            }

            if (loadToken !== globalLoadToken) return;

            if (!streamUrl) {
              console.warn(`[AudioProvider] Missing stream URL for song ${song.videoId}. Attempting recovery...`);
              attemptStreamRecovery(song, "No stream URL found");
              return;
            }

            globalLoadedVideoId = song.videoId;
            audioEngine.load(song.videoId, streamUrl);

            currentListenSession = {
              videoId: song.videoId,
              song: { ...song, streamUrl },
              startedAt: Date.now(),
              accumulatedSeconds: 0,
              committed: false,
            };

            logPlayRef.current({ ...song, streamUrl });
          } catch (err) {
            console.error("[AudioProvider] Failed to load song stream URL", err);
            attemptStreamRecovery(song, "Fetch stream error");
          }
        })();
      }
    });

    // Handle initial state if a song is already present on mount
    const initialSong = usePlayerStore.getState().currentSong;
    if (initialSong && initialSong.videoId !== globalLoadedVideoId) {
      const loadToken = ++globalLoadToken;
      storeRef.current.setIsBuffering(true);

      (async () => {
        try {
          let streamUrl = initialSong.streamUrl;
          if (!streamUrl) {
            const fresh = await getSongById(initialSong.videoId);
            streamUrl = fresh?.streamUrl;
          }

          if (loadToken !== globalLoadToken) return;
          if (!streamUrl) {
            attemptStreamRecovery(initialSong, "Initial load missing stream");
            return;
          }

          globalLoadedVideoId = initialSong.videoId;
          audioEngine.load(initialSong.videoId, streamUrl);
          logPlayRef.current({ ...initialSong, streamUrl });
        } catch (err) {
          console.error("[AudioProvider] Failed initial load", err);
          attemptStreamRecovery(initialSong, "Initial fetch error");
        }
      })();
    }

    return () => {
      unsub();
    };
  }, []);

  // ── REACT TO ISPLAYING CHANGES ──────────────────────────────────────
  useEffect(() => {
    let prevIsPlaying: boolean | undefined = undefined;

    const unsub = usePlayerStore.subscribe((state) => {
      const isPlaying = state.isPlaying;

      if (!storeRef.current.currentSong) return;
      if (isPlaying === prevIsPlaying) return;

      prevIsPlaying = isPlaying;

      if (isPlaying) {
        if (audioEngine.getReadyState() >= 2) {
          audioEngine.play();
        }
      } else {
        audioEngine.pause();
      }
    });
    return unsub;
  }, []);

  // ── REACT TO VOLUME CHANGES ─────────────────────────────────────────
  useEffect(() => {
    let prevVolume: number | undefined = undefined;

    const unsub = usePlayerStore.subscribe((state) => {
      const volume = state.volume;
      if (volume === prevVolume) return;
      prevVolume = volume;
      audioEngine.setVolume(volume);
    });
    return unsub;
  }, []);

  return <>{children}</>;
};
