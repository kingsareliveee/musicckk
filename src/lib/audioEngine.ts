/**
 * AudioEngine — Singleton audio playback module.
 *
 * Creates exactly ONE HTMLAudioElement for the entire application lifecycle.
 * This element lives outside React's component tree, so it is never
 * unmounted/remounted during route navigation or state changes.
 *
 * All playback control and resilience flows through this module.
 */

export interface AudioEngineCallbacks {
  onTimeUpdate?: (currentTime: number) => void;
  onDurationChange?: (duration: number) => void;
  onCanPlay?: () => void;
  onCanPlayThrough?: () => void;
  onLoadStart?: () => void;
  onLoadedMetadata?: (duration: number) => void;
  onEnded?: () => void;
  onError?: (error: string) => void;
  onPlay?: () => void;
  onPlaying?: () => void;
  onPause?: () => void;
  onWaiting?: () => void;
  onStalled?: () => void;
  onStallTimeout?: () => void;
}

class AudioEngineClass {
  private audio: HTMLAudioElement;
  private preloadAudio: HTMLAudioElement;
  private callbacks: AudioEngineCallbacks = {};
  private currentVideoId: string | null = null;
  private preloadedVideoId: string | null = null;
  private stallTimeoutId: number | null = null;
  private isBufferingState = false;
  private userVolume = 0.8;
  private normalizationEnabled = true;
  private fadeMultiplier = 1;
  private fadeFrameId: number | null = null;
  private activeObjectUrl: string | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.audio.setAttribute("playsinline", "true");
    this.preloadAudio = new Audio();
    this.preloadAudio.preload = "auto";
    this.preloadAudio.muted = true;
    this.preloadAudio.setAttribute("playsinline", "true");

    // Wire up all native audio events → callbacks & resilience
    this.audio.addEventListener("timeupdate", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onTimeUpdate?.(this.audio.currentTime);
    });

    this.audio.addEventListener("durationchange", () => {
      if (this.audio.duration && isFinite(this.audio.duration)) {
        this.callbacks.onDurationChange?.(this.audio.duration);
      }
    });

    this.audio.addEventListener("loadedmetadata", () => {
      if (this.audio.duration && isFinite(this.audio.duration)) {
        this.callbacks.onLoadedMetadata?.(this.audio.duration);
      }
    });

    this.audio.addEventListener("canplay", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onCanPlay?.();
    });

    this.audio.addEventListener("canplaythrough", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onCanPlayThrough?.();
    });

    this.audio.addEventListener("loadstart", () => {
      this.callbacks.onLoadStart?.();
    });

    this.audio.addEventListener("ended", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onEnded?.();
    });

    this.audio.addEventListener("error", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      const mediaError = this.audio.error;
      const message = mediaError
        ? `MediaError code ${mediaError.code}: ${mediaError.message || "Network or decoding error"}`
        : "Unknown audio error";
      this.callbacks.onError?.(message);
    });

    this.audio.addEventListener("play", () => {
      this.callbacks.onPlay?.();
    });

    this.audio.addEventListener("playing", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onPlaying?.();
    });

    this.audio.addEventListener("pause", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
      this.callbacks.onPause?.();
    });

    this.audio.addEventListener("waiting", () => {
      this.isBufferingState = true;
      this.callbacks.onWaiting?.();
      this.startStallWatchdog();
    });

    this.audio.addEventListener("stalled", () => {
      this.isBufferingState = true;
      this.callbacks.onStalled?.();
      this.startStallWatchdog();
    });

    this.audio.addEventListener("emptied", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
    });

    this.audio.addEventListener("abort", () => {
      this.clearStallWatchdog();
      this.isBufferingState = false;
    });
  }

  /**
   * Watchdog timer: If audio is stalled/waiting for >7 seconds while meant to be playing,
   * trigger onStallTimeout so AudioProvider can initiate stream recovery.
   */
  private startStallWatchdog() {
    if (this.stallTimeoutId !== null) return;
    // Only monitor if audio is not paused/ended
    if (this.audio.paused || this.audio.ended) return;

    this.stallTimeoutId = window.setTimeout(() => {
      this.stallTimeoutId = null;
      if (!this.audio.paused && !this.audio.ended && this.audio.readyState < 3) {
        console.warn("[AudioEngine] Playback stalled timeout detected. Triggering recovery...");
        this.callbacks.onStallTimeout?.();
      }
    }, 7000);
  }

  private clearStallWatchdog() {
    if (this.stallTimeoutId !== null) {
      window.clearTimeout(this.stallTimeoutId);
      this.stallTimeoutId = null;
    }
  }

  /**
   * Register callbacks. Call once from AudioProvider on mount.
   */
  setCallbacks(cb: AudioEngineCallbacks) {
    this.callbacks = cb;
  }

  /**
   * Load a new stream URL for the given videoId.
   * Skips if the same videoId is already loaded and ready.
   */
  load(videoId: string, streamUrl: string, force = false) {
    if (!force && this.currentVideoId === videoId && this.audio.src === streamUrl) {
      return;
    }

    if (this.activeObjectUrl && this.activeObjectUrl !== streamUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (streamUrl.startsWith("blob:")) {
      this.activeObjectUrl = streamUrl;
    }

    this.clearStallWatchdog();
    this.currentVideoId = videoId;
    this.audio.src = streamUrl;
    this.audio.load();
  }

  /**
   * Gapless pre-buffering of the upcoming track into browser cache.
   */
  preloadNext(videoId: string, streamUrl: string) {
    if (!videoId || !streamUrl || this.preloadedVideoId === videoId) return;
    this.preloadedVideoId = videoId;
    this.preloadAudio.src = streamUrl;
    this.preloadAudio.load();
  }

  /**
   * Reload an active or broken stream and restore playback position.
   */
  async reloadStream(
    videoId: string,
    streamUrl: string,
    resumeTime = 0,
    autoPlay = true
  ): Promise<void> {
    this.clearStallWatchdog();
    this.currentVideoId = videoId;
    this.audio.pause();
    this.audio.src = streamUrl;
    this.audio.load();

    if (resumeTime > 0 && isFinite(resumeTime)) {
      const applyResumeTime = () => {
        try {
          if (resumeTime > 0 && isFinite(resumeTime) && this.audio.duration && resumeTime < this.audio.duration) {
            this.audio.currentTime = resumeTime;
          }
        } catch {
          /* ignore seek error before metadata ready */
        }
      };

      this.audio.addEventListener("loadedmetadata", applyResumeTime, { once: true });
      this.audio.addEventListener("canplay", applyResumeTime, { once: true });
    }

    if (autoPlay) {
      await this.play();
    }
  }

  /**
   * Start playback. Handles interrupted play() promises safely.
   */
  async play(): Promise<void> {
    try {
      await this.audio.play();
    } catch (err: unknown) {
      // AbortError is normal when play() is superseded by rapid skip/pause
      const errorObj = err as { name?: string; message?: string } | null;
      if (errorObj?.name !== "AbortError") {
        console.warn("[AudioEngine] Play request failed:", errorObj?.message || err);
        this.callbacks.onError?.(`Playback failed: ${errorObj?.message || "Error starting playback"}`);
      }
    }
  }

  /**
   * Pause playback.
   */
  pause() {
    this.clearStallWatchdog();
    this.audio.pause();
  }

  /**
   * Seek to a specific time in seconds.
   */
  seek(time: number) {
    if (isFinite(time) && time >= 0) {
      this.audio.currentTime = time;
    }
  }

  /**
   * Set volume (0 to 1) with optional normalization curve and fade multiplier.
   */
  setVolume(volume: number) {
    this.userVolume = Math.max(0, Math.min(1, volume));
    this.applyEffectiveVolume();
  }

  setVolumeNormalization(enabled: boolean) {
    this.normalizationEnabled = enabled;
    this.applyEffectiveVolume();
  }

  setFadeMultiplier(mult: number) {
    this.fadeMultiplier = Math.max(0, Math.min(1, mult));
    this.applyEffectiveVolume();
  }

  fadeIn(durationMs: number) {
    if (this.fadeFrameId !== null) {
      cancelAnimationFrame(this.fadeFrameId);
      this.fadeFrameId = null;
    }
    if (durationMs <= 0 || (typeof document !== "undefined" && document.hidden)) {
      this.setFadeMultiplier(1);
      return;
    }
    const start = performance.now();
    this.setFadeMultiplier(0.05);
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      this.setFadeMultiplier(0.05 + 0.95 * progress);
      if (progress < 1) {
        this.fadeFrameId = requestAnimationFrame(step);
      } else {
        this.fadeFrameId = null;
      }
    };
    this.fadeFrameId = requestAnimationFrame(step);
  }

  private applyEffectiveVolume() {
    // Gentle loudness ceiling normalization when enabled to keep hot masters balanced
    const normFactor = this.normalizationEnabled
      ? Math.min(1, Math.pow(this.userVolume, 0.9) * 0.92)
      : this.userVolume;
    this.audio.volume = Math.max(0, Math.min(1, normFactor * this.fadeMultiplier));
  }

  /**
   * Get the currently loaded videoId.
   */
  getCurrentVideoId(): string | null {
    return this.currentVideoId;
  }

  /**
   * Get the current time of the audio element.
   */
  getCurrentTime(): number {
    return this.audio.currentTime;
  }

  /**
   * Check if the audio is currently seeking.
   */
  isSeeking(): boolean {
    return this.audio.seeking;
  }

  /**
   * Get the duration of the audio element.
   */
  getDuration(): number {
    return this.audio.duration || 0;
  }

  /**
   * Get the ready state of the audio element.
   */
  getReadyState(): number {
    return this.audio.readyState;
  }

  /**
   * Check if the audio is actively playing.
   */
  isPlaying(): boolean {
    return !this.audio.paused && !this.audio.ended && this.audio.readyState > 1;
  }

  /**
   * Check if the audio is in a buffering state.
   */
  isBuffering(): boolean {
    return this.isBufferingState;
  }

  /**
   * Subscribe to native audio events. Returns an unsubscribe function.
   */
  on(event: string, handler: () => void): () => void {
    this.audio.addEventListener(event, handler);
    return () => {
      this.audio.removeEventListener(event, handler);
    };
  }

  /**
   * Get direct reference to the audio element.
   */
  getAudioElement(): HTMLAudioElement {
    return this.audio;
  }

  /**
   * Unload current source.
   */
  unload() {
    this.clearStallWatchdog();
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.currentVideoId = null;
    this.isBufferingState = false;
  }

  /**
   * Full cleanup — only call on app shutdown (practically never).
   */
  destroy() {
    this.unload();
    this.callbacks = {};
  }
}

// ── Module-level singleton ──
// Created once when this module is first imported.
// Survives all React re-renders and route navigations.
export const audioEngine = new AudioEngineClass();
