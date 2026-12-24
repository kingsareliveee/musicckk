import { useEffect, useRef } from "react";
import { audioEngine } from "../lib/audioEngine";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { getSongById } from "../lib/jiosaavn";
import { upsertListeningHistory, guestUpsert } from "../lib/listeningHistory";
import { useLibraryStore } from "../store/useLibraryStore";
import {
  cacheTrackOffline,
  getOfflineTrackBlob,
  getOfflineTrackUrl,
  useSettingsStore,
} from "../store/useSettingsStore";
import { logUserEvent } from "../services/musicEngine";
import toast from "react-hot-toast";

/**
 * AudioProvider — Bridges singleton AudioEngine with the Zustand player store.
 * Provides production-grade playback resilience, exponential backoff stream recovery,
 * synchronous mobile screen-off handover caches, background preloading, and Media Session coordination.
 */

let globalLoadedVideoId: string | null = null;
let globalLoadToken = 0;
let recoveryAttemptCount = 0;
let isRecovering = false;

const MAX_OFFLINE_BLOB_CACHE = 5;
const MAX_RESOLVED_STREAM_CACHE = 50;
const offlineBlobCache = new Map<string, Blob>();
const resolvedStreamCache = new Map<string, string>();
const inFlightPreResolves = new Set<string>();

function isCatalogPreviewSong(videoId: string): boolean {
  return (
    videoId.startsWith("itunes-") ||
    videoId.startsWith("deezer-") ||
    videoId.startsWith("sp-")
  );
}

function getStreamCacheKey(videoId: string, audioQuality: string): string {
  return `${videoId}::${audioQuality}`;
}

function cacheOfflineBlob(videoId: string, blob: Blob) {
  if (offlineBlobCache.has(videoId)) {
    offlineBlobCache.delete(videoId);
  } else if (offlineBlobCache.size >= MAX_OFFLINE_BLOB_CACHE) {
    const oldestKey = offlineBlobCache.keys().next().value;
    if (oldestKey) offlineBlobCache.delete(oldestKey);
  }
  offlineBlobCache.set(videoId, blob);
}

function cacheResolvedStream(videoId: string, audioQuality: string, url: string) {
  const key = getStreamCacheKey(videoId, audioQuality);
  if (resolvedStreamCache.has(key)) {
    resolvedStreamCache.delete(key);
  } else if (resolvedStreamCache.size >= MAX_RESOLVED_STREAM_CACHE) {
    const oldestKey = resolvedStreamCache.keys().next().value;
    if (oldestKey) resolvedStreamCache.delete(oldestKey);
  }
  resolvedStreamCache.set(key, url);
}

function getCachedStreamUrlSync(song: Song, audioQuality: string): string | null {
  const offlineBlob = offlineBlobCache.get(song.videoId);
  if (offlineBlob) {
    return URL.createObjectURL(offlineBlob);
  }
  const cached = resolvedStreamCache.get(getStreamCacheKey(song.videoId, audioQuality));
  if (cached) {
    return cached;
  }
  if (song.streamUrl && (isCatalogPreviewSong(song.videoId) || audioQuality === "High")) {
    return song.streamUrl;
  }
  return null;
}

function updateMediaSessionPosition(duration: number, position: number) {
  if (
    typeof navigator === "undefined" ||
    !("mediaSession" in navigator) ||
    typeof navigator.mediaSession.setPositionState !== "function"
  ) {
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0) return;
  const safePos = Math.max(0, Math.min(Number.isFinite(position) ? position : 0, duration));
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: 1,
      position: safePos,
    });
  } catch {
    /* ignore invalid MediaPositionState on unsupported browsers */
  }
}

const LISTEN_THRESHOLD_SECONDS = 30;

interface ListenSession {
  videoId: string;
  song: Song;
  startedAt: number;
  accumulatedSeconds: number;
  lastAudioTime: number | null;
  lastTickMs: number | null;
  committed: boolean;
  completedEventLogged?: boolean;
}
let currentListenSession: ListenSession | null = null;

async function maybeCommitHistory(
  session: ListenSession,
  totalDurationSeconds: number,
  userId: string | null,
  logPlay: (song: Song) => void | Promise<void>,
): Promise<void> {
  const { listeningHistory } = useSettingsStore.getState();

  if (
    listeningHistory &&
    !session.completedEventLogged &&
    totalDurationSeconds > 0 &&
    session.accumulatedSeconds >= totalDurationSeconds * 0.8
  ) {
    session.completedEventLogged = true;
    logUserEvent("play_completed", session.song.title, session.song.artist);
  }

  if (session.committed) return;
  if (session.accumulatedSeconds < LISTEN_THRESHOLD_SECONDS) return;

  session.committed = true;

  // Add to Recently Played & increment Top Tracks only after 30s of real listening
  await Promise.resolve(logPlay(session.song));

  if (!listeningHistory) return;

  if (userId) {
    await upsertListeningHistory(userId, session.song, Math.round(session.accumulatedSeconds), totalDurationSeconds);
  } else {
    guestUpsert(session.song, Math.round(session.accumulatedSeconds));
  }
}

async function attemptStreamRecovery(failedSong: Song, reason: string): Promise<void> {
  const store = usePlayerStore.getState();
  const activeSong = store.currentSong;
  if (!activeSong || activeSong.videoId !== failedSong.videoId) {
    return;
  }

  if (isRecovering) return;
  isRecovering = true;
  recoveryAttemptCount++;

  const maxRetries = 3;
  const currentToken = globalLoadToken;
  const lastPosition = audioEngine.getCurrentTime();
  const wasPlaying = store.isPlaying;

  console.warn(
    `[AudioProvider] Initiating stream recovery for "${failedSong.title}" (Attempt ${recoveryAttemptCount}/${maxRetries}) due to: ${reason}`
  );

  store.setIsBuffering(true);

  if (recoveryAttemptCount > maxRetries) {
    console.error(
      `[AudioProvider] Stream recovery failed after ${maxRetries} attempts for "${failedSong.title}". Skipping to next track.`
    );
    isRecovering = false;
    recoveryAttemptCount = 0;
    store.setIsBuffering(false);
    store.playNext();
    return;
  }

  const delay = recoveryAttemptCount === 1 ? 0 : (recoveryAttemptCount - 1) * 1000;
  if (delay > 0) {
    await new Promise((res) => setTimeout(res, delay));
  }

  if (currentToken !== globalLoadToken || usePlayerStore.getState().currentSong?.videoId !== failedSong.videoId) {
    isRecovering = false;
    return;
  }

  try {
    const fresh = isCatalogPreviewSong(failedSong.videoId) ? null : await getSongById(failedSong.videoId);
    if (currentToken !== globalLoadToken) {
      isRecovering = false;
      return;
    }

    const newStreamUrl = fresh?.streamUrl || failedSong.previewUrl || failedSong.streamUrl;
    if (newStreamUrl) {
      await audioEngine.reloadStream(failedSong.videoId, newStreamUrl, lastPosition, wasPlaying);
      console.info(`[AudioProvider] Successfully recovered stream for "${failedSong.title}"`);
      isRecovering = false;
      recoveryAttemptCount = 0;
      usePlayerStore.getState().setIsBuffering(false);
      return;
    }
  } catch (err) {
    console.warn(`[AudioProvider] Recovery attempt ${recoveryAttemptCount} error:`, err);
  }

  isRecovering = false;
  await attemptStreamRecovery(failedSong, "Retry attempt failed");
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
  useEffect(() => {
    logPlayRef.current = logPlay;
  }, [logPlay]);

  const storeRef = useRef(usePlayerStore.getState());
  useEffect(() => {
    return usePlayerStore.subscribe((state) => {
      storeRef.current = state;
    });
  }, []);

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
          const nowMs = Date.now();
          if (
            currentListenSession.lastAudioTime !== null &&
            currentListenSession.lastTickMs !== null
          ) {
            const audioDelta = time - currentListenSession.lastAudioTime;
            const wallDelta = (nowMs - currentListenSession.lastTickMs) / 1000;
            // Count only real forward playback matching elapsed wall time (ignores seeks & pauses)
            if (audioDelta > 0 && audioDelta <= Math.max(wallDelta + 1.5, 2.5)) {
              currentListenSession.accumulatedSeconds += audioDelta;
            }
          }
          currentListenSession.lastAudioTime = time;
          currentListenSession.lastTickMs = nowMs;

          if (
            !currentListenSession.committed &&
            currentListenSession.accumulatedSeconds >= LISTEN_THRESHOLD_SECONDS
          ) {
            maybeCommitHistory(
              currentListenSession,
              totalDur,
              userRef.current,
              logPlayRef.current
            ).catch(console.error);
          } else if (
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
        updateMediaSessionPosition(dur, audioEngine.getCurrentTime());
      },
      onLoadedMetadata: (dur) => {
        storeRef.current.setDuration(dur);
        updateMediaSessionPosition(dur, audioEngine.getCurrentTime());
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
        updateMediaSessionPosition(audioEngine.getDuration(), audioEngine.getCurrentTime());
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
          maybeCommitHistory(
            currentListenSession,
            totalDur,
            userRef.current,
            logPlayRef.current
          ).catch(console.error);
        }

        const settings = useSettingsStore.getState();
        if (settings.sleepTimer === "End of current song") {
          storeRef.current.setIsPlaying(false);
          settings.clearSleepTimer();
          toast.success("Sleep timer: paused at end of song");
          return;
        }

        // Repeat One: loop synchronously in the ended handler tick to preserve mobile audio focus
        if (storeRef.current.repeatMode === "one" && storeRef.current.currentSong) {
          currentListenSession = {
            videoId: storeRef.current.currentSong.videoId,
            song: storeRef.current.currentSong,
            startedAt: Date.now(),
            accumulatedSeconds: 0,
            lastAudioTime: null,
            lastTickMs: null,
            committed: false,
          };
          audioEngine.seek(0);
          storeRef.current.setCurrentTime(0);
          storeRef.current.setIsPlaying(true);
          updateMediaSessionPosition(audioEngine.getDuration(), 0);
          audioEngine.play();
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
        if (currentListenSession) {
          currentListenSession.lastAudioTime = null;
          currentListenSession.lastTickMs = null;
        }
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
        updateMediaSessionPosition(audioEngine.getDuration(), details.seekTime);
      }
    });

    return () => {
      unsub();
    };
  }, []);

  // ── PRE-RESOLVE & PRELOAD UPCOMING QUEUE TRACKS IN BACKGROUND ───────
  // Ensures `queue[0]` always has a cached stream URL or offline Blob BEFORE the current
  // track finishes so `onEnded` can switch `audio.src` & call `play()` synchronously while
  // the mobile screen is locked.
  useEffect(() => {
    const preResolveQueue = () => {
      const { currentSong, queue, isPlaying } = usePlayerStore.getState();
      if (!currentSong || queue.length === 0) return;

      const { audioQuality, gapless } = useSettingsStore.getState();
      const targets = queue.slice(0, 3);

      targets.forEach((cand, idx) => {
        if (!cand?.videoId) return;
        const flightKey = `${cand.videoId}::${audioQuality}`;
        const existingSync = getCachedStreamUrlSync(cand, audioQuality);

        if (idx === 0 && isPlaying && gapless && existingSync && !existingSync.startsWith("blob:")) {
          audioEngine.preloadNext(cand.videoId, existingSync);
        }

        if (inFlightPreResolves.has(flightKey)) return;
        const needsBlobCheck = !offlineBlobCache.has(cand.videoId);
        const needsApiResolve =
          !isCatalogPreviewSong(cand.videoId) &&
          !resolvedStreamCache.has(flightKey) &&
          (!cand.streamUrl || audioQuality !== "High");

        if (!needsBlobCheck && !needsApiResolve) return;

        inFlightPreResolves.add(flightKey);
        (async () => {
          try {
            if (needsBlobCheck) {
              const blob = await getOfflineTrackBlob(cand.videoId);
              if (blob) {
                cacheOfflineBlob(cand.videoId, blob);
                return;
              }
            }

            if (needsApiResolve) {
              const fresh = await getSongById(cand.videoId);
              const resolvedUrl = fresh?.streamUrl || cand.streamUrl;
              if (resolvedUrl) {
                cacheResolvedStream(cand.videoId, audioQuality, resolvedUrl);
                if (!cand.streamUrl) {
                  const latestQueue = usePlayerStore.getState().queue;
                  const matchIdx = latestQueue.findIndex((q) => q.videoId === cand.videoId);
                  if (matchIdx !== -1) {
                    const updatedQueue = [...latestQueue];
                    updatedQueue[matchIdx] = { ...updatedQueue[matchIdx], streamUrl: resolvedUrl };
                    usePlayerStore.setState({ queue: updatedQueue });
                  }
                }
                const latestState = usePlayerStore.getState();
                if (
                  latestState.isPlaying &&
                  latestState.queue[0]?.videoId === cand.videoId &&
                  useSettingsStore.getState().gapless
                ) {
                  audioEngine.preloadNext(cand.videoId, resolvedUrl);
                }
              }
            }
          } catch {
            /* best-effort background pre-resolve */
          } finally {
            inFlightPreResolves.delete(flightKey);
          }
        })();
      });
    };

    preResolveQueue();
    const unsubPlayer = usePlayerStore.subscribe((state, prev) => {
      if (
        state.currentSong?.videoId !== prev.currentSong?.videoId ||
        state.queue !== prev.queue ||
        state.isPlaying !== prev.isPlaying
      ) {
        preResolveQueue();
      }
    });
    const unsubSettings = useSettingsStore.subscribe((state, prev) => {
      if (state.audioQuality !== prev.audioQuality || state.gapless !== prev.gapless) {
        preResolveQueue();
      }
    });
    return () => {
      unsubPlayer();
      unsubSettings();
    };
  }, []);

  // ── REACT TO CURRENT SONG CHANGES ────────────────────────────────────
  useEffect(() => {
    let prevSong: Song | null | undefined = undefined;

    const startTrackPlayback = (song: Song, streamUrl: string) => {
      const { offlineMusic, crossfade } = useSettingsStore.getState();

      globalLoadedVideoId = song.videoId;
      audioEngine.load(song.videoId, streamUrl);
      if (crossfade > 0) {
        audioEngine.fadeIn(Math.min(crossfade, 3) * 1000);
      } else {
        audioEngine.setFadeMultiplier(1);
      }

      // Immediately start playback in the same call stack so mobile browsers keep audio focus
      // across screen-off transitions without waiting for async `canplay`.
      if (storeRef.current.isPlaying) {
        audioEngine.play();
      }

      if (offlineMusic && !streamUrl.startsWith("blob:")) {
        const dlQuality = useSettingsStore.getState().downloadQuality;
        getSongById(song.videoId, dlQuality)
          .then((dlSong) => {
            const targetUrl = dlSong?.streamUrl || streamUrl;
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
        lastAudioTime: null,
        lastTickMs: null,
        committed: false,
      };
    };

    const resolveAndStartAsync = (song: Song, loadToken: number, errorLabel: string) => {
      (async () => {
        try {
          const { audioQuality } = useSettingsStore.getState();
          let streamUrl = await getOfflineTrackUrl(song.videoId);

          if (!streamUrl) {
            if (!isCatalogPreviewSong(song.videoId) && (!song.streamUrl || audioQuality !== "High")) {
              const fresh = await getSongById(song.videoId);
              streamUrl = fresh?.streamUrl || song.streamUrl || null;
            } else {
              streamUrl = song.streamUrl || null;
            }
            if (streamUrl) {
              cacheResolvedStream(song.videoId, audioQuality, streamUrl);
            }
          }

          if (loadToken !== globalLoadToken) return;

          if (!streamUrl) {
            console.warn(`[AudioProvider] Missing stream URL for song ${song.videoId}. Attempting recovery...`);
            attemptStreamRecovery(song, errorLabel);
            return;
          }

          startTrackPlayback(song, streamUrl);
        } catch (err) {
          console.error("[AudioProvider] Failed to load song stream URL", err);
          attemptStreamRecovery(song, "Fetch stream error");
        }
      })();
    };

    const unsub = usePlayerStore.subscribe((state) => {
      const song = state.currentSong;

      if (song?.videoId === prevSong?.videoId) return;

      if (prevSong && currentListenSession && currentListenSession.videoId === prevSong.videoId) {
        const totalDur = storeRef.current.duration || 0;
        maybeCommitHistory(
          currentListenSession,
          totalDur,
          userRef.current,
          logPlayRef.current
        ).catch(console.error);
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

        const { audioQuality } = useSettingsStore.getState();
        const syncStreamUrl = getCachedStreamUrlSync(song, audioQuality);
        if (syncStreamUrl) {
          startTrackPlayback(song, syncStreamUrl);
          return;
        }

        resolveAndStartAsync(song, loadToken, "No stream URL found");
      }
    });

    // Handle initial state if a song is already present on mount
    const initialState = usePlayerStore.getState();
    const initialSong = initialState.currentSong;
    if (initialSong) {
      prevSong = initialSong;
      if (initialState.queue.length <= 4) {
        initialState.replenishQueueIfNeeded();
      }
      if (initialSong.videoId !== globalLoadedVideoId) {
        const loadToken = ++globalLoadToken;
        const { audioQuality } = useSettingsStore.getState();
        const syncInitialUrl = getCachedStreamUrlSync(initialSong, audioQuality);
        if (syncInitialUrl) {
          startTrackPlayback(initialSong, syncInitialUrl);
        } else {
          storeRef.current.setIsBuffering(true);
          resolveAndStartAsync(initialSong, loadToken, "Initial load missing stream");
        }
      }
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
