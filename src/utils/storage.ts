/**
 * storage.ts
 * ----------
 * Strongly-typed localStorage manager with versioned keys, automatic JSON fallback,
 * 24-hour API cache pruning, and pre-seeded curated Spotify playlists.
 */

import type { Song } from "../store/usePlayerStore";
import { makeTrackKey, normalizeTitle } from "./normalizeTitle";

export interface StoredSeedArtist {
  name: string;
  image: string;
  selectedAt: number;
}

export type StoredEventType =
  | "seed_selected"
  | "track_liked"
  | "added_to_playlist"
  | "play_completed"
  | "skip_early"
  | "track_hidden";

export interface StoredUserEvent {
  trackKey: string;
  trackName: string;
  artistName: string;
  eventType: StoredEventType;
  weight: number;
  timestamp: number;
}

export interface StoredCustomPlaylist {
  id: string;
  title: string;
  tracks: Song[];
  createdAt: number;
}

export interface StoredSpotifyPlaylist {
  id: string;
  title: string;
  addedAt: number;
}

export interface StoredCacheEntry {
  data: unknown;
  expiresAt: number;
}

export const STORAGE_KEYS = {
  SEED_ARTISTS: "music_app_seed_artists_v1",
  EVENTS: "music_app_events_v1",
  HIDDEN_TRACKS: "music_app_hidden_tracks_v1",
  CUSTOM_PLAYLISTS: "music_app_custom_playlists_v1",
  SPOTIFY_PLAYLISTS: "music_app_spotify_playlists_v1",
  API_CACHE: "music_app_api_cache_v1",
} as const;

const SPOTIFY_SEED_FLAG = "music_app_spotify_seeded_v1";

export const DEFAULT_SPOTIFY_PLAYLISTS: StoredSpotifyPlaylist[] = [
  {
    id: "37i9dQZF1DXcBWIGoYBM5M",
    title: "Today's Top Hits",
    addedAt: 1700000000000,
  },
  {
    id: "37i9dQZF1DX0XUfTFmNBRM",
    title: "Hot Hits Hindi",
    addedAt: 1700000000001,
  },
  {
    id: "37i9dQZF1DX4JAvHpjipBk",
    title: "New Music Friday",
    addedAt: 1700000000002,
  },
];

function safeRead<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore quota errors */
  }
}

// ── 1. Seed Artists ───────────────────────────────────────────────
export function getStoredSeedArtists(): StoredSeedArtist[] {
  const modern = safeRead<StoredSeedArtist[]>(STORAGE_KEYS.SEED_ARTISTS, []);
  if (Array.isArray(modern) && modern.length > 0) return modern;

  // Migrate/sync from legacy musick-user-seed-artists if present
  try {
    const legacyRaw = localStorage.getItem("musick-user-seed-artists");
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (Array.isArray(legacy) && legacy.length > 0) {
        const mapped: StoredSeedArtist[] = legacy
          .map((a: { artist_name?: string; name?: string; artist_image?: string; image?: string }) => ({
            name: (a.artist_name || a.name || "").trim(),
            image: a.artist_image || a.image || "",
            selectedAt: Date.now(),
          }))
          .filter((a) => a.name);
        if (mapped.length > 0) {
          safeWrite(STORAGE_KEYS.SEED_ARTISTS, mapped);
          return mapped;
        }
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function setStoredSeedArtists(artists: StoredSeedArtist[]): void {
  safeWrite(STORAGE_KEYS.SEED_ARTISTS, artists);
}

// ── 2. Behavioral Events (max 500) ────────────────────────────────
export function getStoredEvents(): StoredUserEvent[] {
  const list = safeRead<StoredUserEvent[]>(STORAGE_KEYS.EVENTS, []);
  return Array.isArray(list) ? list : [];
}

export function appendStoredEvent(event: Omit<StoredUserEvent, "timestamp"> & { timestamp?: number }): StoredUserEvent[] {
  const current = getStoredEvents();
  const next: StoredUserEvent[] = [
    {
      ...event,
      timestamp: event.timestamp ?? Date.now(),
    },
    ...current,
  ].slice(0, 500);
  safeWrite(STORAGE_KEYS.EVENTS, next);
  return next;
}

// ── 3. Hidden Tracks (normalized keys + titles) ───────────────────
export function getStoredHiddenTracks(): string[] {
  const list = safeRead<string[]>(STORAGE_KEYS.HIDDEN_TRACKS, []);
  return Array.isArray(list) ? list : [];
}

export function addStoredHiddenTrack(artist: string, title: string): string[] {
  const set = new Set<string>(getStoredHiddenTracks());
  const tk = makeTrackKey(artist, title);
  const nt = normalizeTitle(title);
  if (tk) set.add(tk);
  if (nt) set.add(nt);
  const next = Array.from(set);
  safeWrite(STORAGE_KEYS.HIDDEN_TRACKS, next);
  return next;
}

export function removeStoredHiddenTrack(artist: string, title: string): string[] {
  const tk = makeTrackKey(artist, title);
  const nt = normalizeTitle(title);
  const next = getStoredHiddenTracks().filter((item) => item !== tk && item !== nt);
  safeWrite(STORAGE_KEYS.HIDDEN_TRACKS, next);
  return next;
}

// ── 4. Custom Playlists ───────────────────────────────────────────
export function getStoredCustomPlaylists(): StoredCustomPlaylist[] {
  const modern = safeRead<StoredCustomPlaylist[]>(STORAGE_KEYS.CUSTOM_PLAYLISTS, []);
  if (Array.isArray(modern) && modern.length > 0) return modern;
  try {
    const legacy = JSON.parse(localStorage.getItem("musick-local-playlists-v1") || "[]");
    if (Array.isArray(legacy) && legacy.length > 0) {
      return legacy.map((p: { id: string; name?: string; title?: string; songs?: Song[]; tracks?: Song[]; created_at?: string }) => ({
        id: p.id,
        title: p.name || p.title || "Playlist",
        tracks: p.songs || p.tracks || [],
        createdAt: p.created_at ? new Date(p.created_at).getTime() : Date.now(),
      }));
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function setStoredCustomPlaylists(playlists: StoredCustomPlaylist[]): void {
  safeWrite(STORAGE_KEYS.CUSTOM_PLAYLISTS, playlists);
}

// ── 5. Spotify Playlists (pre-seeded on first visit) ──────────────
export function getStoredSpotifyPlaylists(): StoredSpotifyPlaylist[] {
  if (typeof localStorage === "undefined") return DEFAULT_SPOTIFY_PLAYLISTS;
  const seeded = localStorage.getItem(SPOTIFY_SEED_FLAG);
  const existing = safeRead<StoredSpotifyPlaylist[]>(STORAGE_KEYS.SPOTIFY_PLAYLISTS, []);
  if (!seeded && existing.length === 0) {
    safeWrite(STORAGE_KEYS.SPOTIFY_PLAYLISTS, DEFAULT_SPOTIFY_PLAYLISTS);
    try {
      localStorage.setItem(SPOTIFY_SEED_FLAG, "1");
    } catch {
      /* ignore */
    }
    return DEFAULT_SPOTIFY_PLAYLISTS;
  }
  return Array.isArray(existing) ? existing : [];
}

export function setStoredSpotifyPlaylists(playlists: StoredSpotifyPlaylist[]): void {
  try {
    localStorage.setItem(SPOTIFY_SEED_FLAG, "1");
  } catch {
    /* ignore */
  }
  safeWrite(STORAGE_KEYS.SPOTIFY_PLAYLISTS, playlists);
}

// ── 6. 24-Hour API Cache ──────────────────────────────────────────
const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function getApiCache<T>(key: string): T | null {
  const store = safeRead<Record<string, StoredCacheEntry>>(STORAGE_KEYS.API_CACHE, {});
  const entry = store[key];
  if (!entry) return null;
  if (typeof entry.expiresAt !== "number" || entry.expiresAt <= Date.now()) {
    delete store[key];
    safeWrite(STORAGE_KEYS.API_CACHE, store);
    return null;
  }
  return entry.data as T;
}

export function setApiCache<T>(key: string, data: T, ttlMs = DEFAULT_CACHE_TTL_MS): void {
  const store = safeRead<Record<string, StoredCacheEntry>>(STORAGE_KEYS.API_CACHE, {});
  const now = Date.now();
  store[key] = { data, expiresAt: now + ttlMs };

  // Keep cache compact (max 200 entries)
  const entries = Object.entries(store);
  if (entries.length > 200) {
    entries.sort((a, b) => a[1].expiresAt - b[1].expiresAt);
    const trimmed = Object.fromEntries(entries.slice(entries.length - 160));
    safeWrite(STORAGE_KEYS.API_CACHE, trimmed);
  } else {
    safeWrite(STORAGE_KEYS.API_CACHE, store);
  }
}

export function pruneExpiredApiCache(): void {
  const store = safeRead<Record<string, StoredCacheEntry>>(STORAGE_KEYS.API_CACHE, {});
  const now = Date.now();
  let changed = false;
  for (const [k, v] of Object.entries(store)) {
    if (!v || typeof v.expiresAt !== "number" || v.expiresAt <= now) {
      delete store[k];
      changed = true;
    }
  }
  if (changed) {
    safeWrite(STORAGE_KEYS.API_CACHE, store);
  }
}
