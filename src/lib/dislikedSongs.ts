import type { Song } from "../store/usePlayerStore";
import { addStoredHiddenTrack } from "../utils/storage";

export interface DislikedSongEntry {
  videoId: string;
  title: string;
  artist: string;
  dislikedAt: string;
}

const STORAGE_KEY = "musick-disliked-songs-local";
export const DISLIKED_CHANGED_EVENT = "musick-disliked-changed";

function normalizePair(title: string, artist: string): string {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  return `${norm(title)}::${norm(artist)}`;
}

export function getDislikedSongs(_userId?: string | null): DislikedSongEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isSongDisliked(
  song: Pick<Song, "videoId" | "title" | "artist">,
  disliked: DislikedSongEntry[]
): boolean {
  if (!song || disliked.length === 0) return false;
  const pair = normalizePair(song.title || "", song.artist || "");
  return disliked.some(
    (d) =>
      (song.videoId && d.videoId === song.videoId) ||
      normalizePair(d.title, d.artist) === pair
  );
}

export async function markSongNotInterested(
  song: Pick<Song, "videoId" | "title" | "artist">,
  _userId?: string | null
): Promise<DislikedSongEntry[]> {
  const existing = getDislikedSongs();
  if (isSongDisliked(song, existing)) {
    return existing;
  }

  const entry: DislikedSongEntry = {
    videoId: song.videoId || `custom-${Date.now()}`,
    title: song.title || "Unknown Title",
    artist: song.artist || "Unknown Artist",
    dislikedAt: new Date().toISOString(),
  };

  const updated = [entry, ...existing].slice(0, 200);
  try {
    addStoredHiddenTrack(entry.artist, entry.title);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event(DISLIKED_CHANGED_EVENT));
  } catch {
    /* ignore */
  }

  return updated;
}
