import { useEffect, useRef } from "react";
import { audioEngine } from "../lib/audioEngine";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { getSongById } from "../lib/jiosaavn";
import { upsertListeningHistory, guestUpsert } from "../lib/listeningHistory";
import { useLibraryStore } from "../store/useLibraryStore";
import {
  cacheTrackOffline,
  getOfflineTrackUrl,
  useSettingsStore,
} from "../store/useSettingsStore";
import { logUserEvent } from "../services/musicEngine";
import toast from "react-hot-toast";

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
  const { listeningHistory } = useSettingsStore.getState();
  if (!listeningHistory) return;

  if (!session.completedEventLogged && totalDurationSeconds > 0 && session.accumulatedSeconds >= totalDurationSeconds * 0.8) {
    session.completedEventLogged = true;
    logUserEvent("play_completed", session.song.title, session.song.artist);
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
        const totalDur = storeRef.current.duration || 0;
        const { crossfade, listeningHistory } = useSettingsStore.getState();

        // Crossfade ramp-out in final `crossfade` seconds
        if (crossfade > 0 && totalDur > crossfade + 2) {
          const remaining = totalDur - time;
          if (remaining <= crossfade && remaining > 0) {
            audioEngine.setFadeMultiplier(Math.max(0.05, remaining / crossfade));
          } else if (time > Math.min(crossfade, 3) + 0.3 && remaining > crossfade) {
            audioEngine.setFadeMultiplier(1);
          }
        }

        if (currentListenSession) {
          currentListenSession.accumulatedSeconds = Math.max(
            currentListenSession.accumulatedSeconds,
            time
          );
          if (
            listeningHistory &&
            !currentListenSession.completedEventLogged &&
            totalDur > 0 &&
            currentListenSession.accumulatedSeconds >= totalDur * 0.8
          ) {
            currentListenSession.completedEventLogged = true;
            logUserEvent(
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
        audioEngine.setFadeMultiplier(1);
        recoveryAttemptCount = 0;
        if (currentListenSession && !currentListenSession.committed) {
          const totalDur = storeRef.current.duration || 0;
          currentListenSession.accumulatedSeconds = totalDur;
          maybeCommitHistory(currentListenSession, totalDur, userRef.current).catch(console.error);
        }

        const settings = useSettingsStore.getState();
        if (settings.sleepTimer === "End of current song") {
          storeRef.current.setIsPlaying(false);
          settings.clearSleepTimer();
          toast.success("Sleep timer: paused at end of song");
          return;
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

    audioEngine.setVolumeNormalization(useSettingsStore.getState().volumeNorm);
    audioEngine.setVolume(usePlayerStore.getState().volume);

    const unsubSettings = useSettingsStore.subscribe((s) => {
      audioEngine.setVolumeNormalization(s.volumeNorm);
    });

    return () => {
      unsubSettings();
      audioEngine.setCallbacks({});
    };
  }, []);

  // ── SLEEP TIMER COUNTDOWN WATCHER ─────────────────────────────────────
  useEffect(() => {
    const interval = window.setInterval(() => {
      const { sleepTimerEndsAt, clearSleepTimer } = useSettingsStore.getState();
      if (!sleepTimerEndsAt) return;
      if (Date.now() >= sleepTimerEndsAt) {
        audioEngine.pause();
        storeRef.current.setIsPlaying(false);
        clearSleepTimer();
        toast.success("Sleep timer ended — playback paused");
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // ── MEDIA SESSION API INTEGRATION (Updates on EVERY track change) ────
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;

    const updateMetadata = (song: Song | null) => {
      if (!song) return;
      const fallbackArt =
        typeof window !== "undefined"
          ? `${window.location.origin}/favicon.png`
          : "/favicon.png";
      const safeArt = (song.thumbnail || fallbackArt).replace(/^http:\/\//i, "https://");

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: song.title || "Musick",
          artist: song.artist || "Artist",
          album: song.album || "Musick",
          artwork: [
            { src: safeArt, sizes: "96x96", type: "image/jpeg" },
            { src: safeArt, sizes: "256x256", type: "image/jpeg" },
            { src: safeArt, sizes: "512x512", type: "image/jpeg" },
          ],
        });
      } catch {
        /* ignore MediaMetadata error on unsupported browsers */
      }
    };

    const initial = usePlayerStore.getState();
    updateMetadata(initial.currentSong);
    navigator.mediaSession.playbackState = initial.isPlaying ? "playing" : "paused";

    let prevSongId = initial.currentSong?.videoId;
    let prevIsPlaying = initial.isPlaying;

    const unsub = usePlayerStore.subscribe((state) => {
      if (state.currentSong?.videoId !== prevSongId) {
        prevSongId = state.currentSong?.videoId;
        updateMetadata(state.currentSong);
      }
      if (state.isPlaying !== prevIsPlaying) {
        prevIsPlaying = state.isPlaying;
        navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
      }
    });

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

    return () => {
      unsub();
    };
  }, []);

  // ── PRELOAD NEXT SONG STREAM IN BACKGROUND (GAPLESS + QUALITY) ──────
  useEffect(() => {
    const unsub = usePlayerStore.subscribe((state) => {
      const isPlaying = state.isPlaying;
      const nextSong = state.queue[0];
      const { gapless } = useSettingsStore.getState();
      if (isPlaying && nextSong) {
        if (!nextSong.streamUrl) {
          getSongById(nextSong.videoId)
            .then((fresh) => {
              if (fresh?.streamUrl) {
                const currentQueue = usePlayerStore.getState().queue;
                if (currentQueue[0]?.videoId === nextSong.videoId) {
                  const updatedQueue = [...currentQueue];
                  updatedQueue[0] = { ...updatedQueue[0], streamUrl: fresh.streamUrl };
                  usePlayerStore.setState({ queue: updatedQueue });
                }
                if (gapless) {
                  audioEngine.preloadNext(nextSong.videoId, fresh.streamUrl);
                }
              }
            })
            .catch(() => {});
        } else if (gapless) {
          audioEngine.preloadNext(nextSong.videoId, nextSong.streamUrl);
        }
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
            const { audioQuality, offlineMusic, crossfade } = useSettingsStore.getState();
            let streamUrl = await getOfflineTrackUrl(song.videoId);

            if (!streamUrl) {
              // Fetch with user's configured Audio Quality setting
              const isCatalogPreview =
                song.videoId.startsWith("itunes-") ||
                song.videoId.startsWith("deezer-");
              if (!isCatalogPreview && (!song.streamUrl || audioQuality !== "High")) {
                const fresh = await getSongById(song.videoId);
                streamUrl = fresh?.streamUrl || song.streamUrl || null;
              } else {
                streamUrl = song.streamUrl || null;
              }
            }

            if (loadToken !== globalLoadToken) return;

            if (!streamUrl) {
              console.warn(`[AudioProvider] Missing stream URL for song ${song.videoId}. Attempting recovery...`);
              attemptStreamRecovery(song, "No stream URL found");
              return;
            }

            globalLoadedVideoId = song.videoId;
            audioEngine.load(song.videoId, streamUrl);
            if (crossfade > 0) {
              audioEngine.fadeIn(Math.min(crossfade, 3) * 1000);
            } else {
              audioEngine.setFadeMultiplier(1);
            }

            if (offlineMusic && !streamUrl.startsWith("blob:")) {
              const dlQuality = useSettingsStore.getState().downloadQuality;
              getSongById(song.videoId, dlQuality)
                .then((dlSong) => {
                  const targetUrl = dlSong?.streamUrl || streamUrl!;
                  return cacheTrackOffline(song.videoId, targetUrl, true, {
                    title: song.title,
                    artist: song.artist,
                    thumbnail: song.thumbnail,
                    duration: song.duration,
                    quality: dlQuality,
                  });
                })
                .catch(() => {});
            }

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
