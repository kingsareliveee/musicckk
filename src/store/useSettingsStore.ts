import { create } from "zustand";

export type SleepTimerOption =
  | "Off"
  | "5 min"
  | "10 min"
  | "15 min"
  | "30 min"
  | "60 min"
  | "End of current song";

export type AudioQualityOption = "Data Saver" | "Normal" | "High";
export type LyricsModeOption = "Original" | "English" | "Both";
export type DownloadQualityOption = "Normal" | "High" | "Very High";

export interface AppSettingsState {
  // Playback
  autoplay: boolean;
  audioQuality: AudioQualityOption;
  crossfade: number;
  volumeNorm: boolean;
  gapless: boolean;
  sleepTimer: SleepTimerOption;
  sleepTimerEndsAt: number | null;

  // Recommendations
  personalised: boolean;
  discoverMode: boolean;
  useHistory: boolean;
  preferSimilar: boolean;
  avoidRecent: boolean;

  // Lyrics
  autoLyrics: boolean;
  engTranslation: boolean;
  autoScroll: boolean;
  lyricsMode: LyricsModeOption;

  // Downloads & Storage
  offlineMusic: boolean;
  downloadQuality: DownloadQualityOption;
  wifiOnly: boolean;
  wifiOnlyHighQuality: boolean;

  // Privacy & Data
  listeningHistory: boolean;
  recentlyPlayed: boolean;
  searchHistory: boolean;

  // Appearance
  animations: boolean;
  compactPlayer: boolean;
}

interface SettingsActions {
  setSetting: <K extends keyof AppSettingsState>(
    key: K,
    value: AppSettingsState[K]
  ) => void;
  setSleepTimerOption: (option: SleepTimerOption) => void;
  clearSleepTimer: () => void;
  resetAllSettings: () => void;
}

const SETTINGS_STORAGE_KEY = "musick-settings-v1";
export const OFFLINE_CACHE_NAME = "musick-offline-audio-v1";
const OFFLINE_TRACKS_META_KEY = "musick-offline-tracks-v1";

export interface OfflineTrackMeta {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration: string;
  quality?: string;
  savedAt: string;
}

export function getOfflineTracks(): OfflineTrackMeta[] {
  try {
    const raw = localStorage.getItem(OFFLINE_TRACKS_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function removeOfflineTrack(videoId: string): Promise<void> {
  try {
    const next = getOfflineTracks().filter((t) => t.videoId !== videoId);
    localStorage.setItem(OFFLINE_TRACKS_META_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  if ("caches" in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      await cache.delete(new Request(`https://offline.musick.local/audio/${encodeURIComponent(videoId)}`));
    } catch {
      /* ignore */
    }
  }
}

const DEFAULT_SETTINGS: AppSettingsState = {
  autoplay: true,
  audioQuality: "High",
  crossfade: 3,
  volumeNorm: true,
  gapless: false,
  sleepTimer: "Off",
  sleepTimerEndsAt: null,

  personalised: true,
  discoverMode: false,
  useHistory: true,
  preferSimilar: true,
  avoidRecent: false,

  autoLyrics: true,
  engTranslation: false,
  autoScroll: true,
  lyricsMode: "Original",

  offlineMusic: false,
  downloadQuality: "High",
  wifiOnly: true,
  wifiOnlyHighQuality: true,

  listeningHistory: true,
  recentlyPlayed: true,
  searchHistory: true,

  animations: true,
  compactPlayer: false,
};

function loadPersistedSettings(): AppSettingsState {
  if (typeof localStorage === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const merged: AppSettingsState = { ...DEFAULT_SETTINGS, ...parsed };
    // Never restore an expired sleep timer across sessions
    if (merged.sleepTimerEndsAt && merged.sleepTimerEndsAt <= Date.now()) {
      merged.sleepTimer = "Off";
      merged.sleepTimerEndsAt = null;
    }
    // Sync legacy lyrics view mode key if present
    const legacyLyrics = localStorage.getItem("musick_lyrics_view_mode");
    if (!parsed?.lyricsMode && legacyLyrics) {
      if (legacyLyrics === "original") merged.lyricsMode = "Original";
      else if (legacyLyrics === "english") merged.lyricsMode = "English";
      else if (legacyLyrics === "both") merged.lyricsMode = "Both";
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function persistSettings(state: AppSettingsState): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(state));
    const lyricVal =
      state.lyricsMode === "English"
        ? "english"
        : state.lyricsMode === "Both"
          ? "both"
          : "original";
    localStorage.setItem("musick_lyrics_view_mode", lyricVal);
  } catch {
    /* ignore storage write error */
  }
}

function parseSleepMinutes(option: SleepTimerOption): number | null {
  switch (option) {
    case "5 min":
      return 5;
    case "10 min":
      return 10;
    case "15 min":
      return 15;
    case "30 min":
      return 30;
    case "60 min":
      return 60;
    default:
      return null;
  }
}

const initialSettings = loadPersistedSettings();

export const useSettingsStore = create<AppSettingsState & SettingsActions>(
  (set, get) => ({
    ...initialSettings,

    setSetting: (key, value) => {
      set({ [key]: value } as Partial<AppSettingsState>);
      const next = extractSettings(get());
      persistSettings(next);
    },

    setSleepTimerOption: (option) => {
      const mins = parseSleepMinutes(option);
      const sleepTimerEndsAt = mins ? Date.now() + mins * 60_000 : null;
      set({ sleepTimer: option, sleepTimerEndsAt });
      persistSettings(extractSettings(get()));
    },

    clearSleepTimer: () => {
      set({ sleepTimer: "Off", sleepTimerEndsAt: null });
      persistSettings(extractSettings(get()));
    },

    resetAllSettings: () => {
      set({ ...DEFAULT_SETTINGS });
      persistSettings(DEFAULT_SETTINGS);
    },
  })
);

function extractSettings(s: AppSettingsState & SettingsActions): AppSettingsState {
  return {
    autoplay: s.autoplay,
    audioQuality: s.audioQuality,
    crossfade: s.crossfade,
    volumeNorm: s.volumeNorm,
    gapless: s.gapless,
    sleepTimer: s.sleepTimer,
    sleepTimerEndsAt: s.sleepTimerEndsAt,
    personalised: s.personalised,
    discoverMode: s.discoverMode,
    useHistory: s.useHistory,
    preferSimilar: s.preferSimilar,
    avoidRecent: s.avoidRecent,
    autoLyrics: s.autoLyrics,
    engTranslation: s.engTranslation,
    autoScroll: s.autoScroll,
    lyricsMode: s.lyricsMode,
    offlineMusic: s.offlineMusic,
    downloadQuality: s.downloadQuality,
    wifiOnly: s.wifiOnly,
    wifiOnlyHighQuality: s.wifiOnlyHighQuality,
    listeningHistory: s.listeningHistory,
    recentlyPlayed: s.recentlyPlayed,
    searchHistory: s.searchHistory,
    animations: s.animations,
    compactPlayer: s.compactPlayer,
  };
}

/**
 * Checks whether the current network connection is metered / cellular.
 */
export function isOnCellularNetwork(): boolean {
  try {
    const nav = navigator as Navigator & {
      connection?: { type?: string; saveData?: boolean };
    };
    if (!nav.connection) return false;
    if (nav.connection.saveData) return true;
    return nav.connection.type === "cellular";
  } catch {
    return false;
  }
}

/**
 * Computes real storage usage across localStorage and Cache API.
 */
export async function measureStorageUsage(): Promise<{
  totalBytes: number;
  cacheBytes: number;
  libraryBytes: number;
  offlineCount: number;
  formattedTotal: string;
}> {
  let libraryBytes = 0;
  let lsCacheBytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || "";
      const bytes = (k.length + v.length) * 2;
      if (
        k.includes("cache") ||
        k.includes("musick_lrc_") ||
        k.includes("musick_trans_") ||
        k.includes("musick_popular_")
      ) {
        lsCacheBytes += bytes;
      } else {
        libraryBytes += bytes;
      }
    }
  } catch {
    /* ignore storage write error */
  }

  let cacheApiBytes = 0;
  let offlineCount = 0;
  try {
    if ("caches" in window) {
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        if (name === OFFLINE_CACHE_NAME) offlineCount = reqs.length;
        for (const req of reqs) {
          const res = await cache.match(req);
          if (!res) continue;
          const lenHeader = res.headers.get("content-length");
          if (lenHeader && !isNaN(Number(lenHeader))) {
            cacheApiBytes += Number(lenHeader);
          } else {
            const blob = await res.clone().blob();
            cacheApiBytes += blob.size;
          }
        }
      }
    }
  } catch {
    /* ignore storage write error */
  }

  let browserEstimate = 0;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (est.usage && est.usage > cacheApiBytes + lsCacheBytes + libraryBytes) {
        browserEstimate = est.usage;
      }
    }
  } catch {
    /* ignore storage write error */
  }

  const cacheBytes = lsCacheBytes + cacheApiBytes;
  const totalBytes = Math.max(cacheBytes + libraryBytes, browserEstimate);

  return {
    totalBytes,
    cacheBytes,
    libraryBytes,
    offlineCount,
    formattedTotal: formatBytes(totalBytes),
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return "0.1 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

/**
 * Save a song's audio stream into Cache Storage for offline playback.
 */
export async function cacheTrackOffline(
  videoId: string,
  streamUrl: string,
  respectWifiOnly = true,
  meta?: { title: string; artist: string; thumbnail: string; duration: string; quality?: string }
): Promise<{ saved: boolean; reason?: string }> {
  if (!streamUrl || !("caches" in window)) {
    return { saved: false, reason: "Offline cache unsupported" };
  }
  const { wifiOnly, downloadQuality } = useSettingsStore.getState();
  if (respectWifiOnly && wifiOnly && isOnCellularNetwork()) {
    return { saved: false, reason: "Wi-Fi Only Downloads is enabled" };
  }
  const saveMeta = () => {
    if (!meta) return;
    try {
      const existing = getOfflineTracks().filter((t) => t.videoId !== videoId);
      const next: OfflineTrackMeta[] = [
        {
          videoId,
          title: meta.title,
          artist: meta.artist,
          thumbnail: meta.thumbnail,
          duration: meta.duration,
          quality: meta.quality || downloadQuality,
          savedAt: new Date().toISOString(),
        },
        ...existing,
      ];
      localStorage.setItem(OFFLINE_TRACKS_META_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheKey = new Request(`https://offline.musick.local/audio/${encodeURIComponent(videoId)}`);
    const existing = await cache.match(cacheKey);
    if (existing) {
      saveMeta();
      return { saved: true };
    }

    const res = await fetch(streamUrl);
    if (!res.ok) return { saved: false, reason: "Download failed" };
    await cache.put(cacheKey, res);
    saveMeta();
    return { saved: true };
  } catch {
    return { saved: false, reason: "Network or CORS blocked offline save" };
  }
}

export async function getOfflineTrackBlob(videoId: string): Promise<Blob | null> {
  if (!("caches" in window)) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheKey = new Request(`https://offline.musick.local/audio/${encodeURIComponent(videoId)}`);
    const match = await cache.match(cacheKey);
    if (!match) return null;
    return await match.blob();
  } catch {
    return null;
  }
}

export async function getOfflineTrackUrl(videoId: string): Promise<string | null> {
  const blob = await getOfflineTrackBlob(videoId);
  return blob ? URL.createObjectURL(blob) : null;
}

export async function isTrackCachedOffline(videoId: string): Promise<boolean> {
  if (!("caches" in window)) return false;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheKey = new Request(`https://offline.musick.local/audio/${encodeURIComponent(videoId)}`);
    return !!(await cache.match(cacheKey));
  } catch {
    return false;
  }
}
