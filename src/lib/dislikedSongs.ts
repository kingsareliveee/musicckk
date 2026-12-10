import { supabase } from "./supabase";
import type { Song } from "../store/usePlayerStore";

export interface DislikedSongEntry {
  videoId: string;
  title: string;
  artist: string;
  dislikedAt: string;
}

const STORAGE_PREFIX = "musick-disliked-songs-";
export const DISLIKED_CHANGED_EVENT = "musick-disliked-changed";

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}${userId || "guest"}`;
}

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

export function getDislikedSongs(userId?: string | null): DislikedSongEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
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
  userId?: string | null
): Promise<DislikedSongEntry[]> {
  const existing = getDislikedSongs(userId);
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
    localStorage.setItem(getStorageKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new Event(DISLIKED_CHANGED_EVENT));
  } catch {
    // Ignore storage quota errors
  }

  // Best-effort sync to Supabase if table exists
  if (userId) {
    try {
      await (supabase as any).from("disliked_songs").upsert(
        {
          user_id: userId,
          song_id: entry.videoId,
          title: entry.title,
          artist: entry.artist,
        },
        { onConflict: "user_id,song_id" }
      );
    } catch {
      // Table may not exist yet in older schemas; localStorage keeps working
    }
  }

  return updated;
}

export async function syncDislikedSongsFromSupabase(
  userId: string
): Promise<DislikedSongEntry[]> {
  const local = getDislikedSongs(userId);
  try {
    const { data, error } = await (supabase as any)
      .from("disliked_songs")
      .select("song_id, title, artist, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data)) return local;

    const merged = [...local];
    for (const row of data) {
      const candidate: DislikedSongEntry = {
        videoId: row.song_id,
        title: row.title,
        artist: row.artist,
        dislikedAt: row.created_at || new Date().toISOString(),
      };
      if (!isSongDisliked(candidate, merged)) {
        merged.push(candidate);
      }
    }

    localStorage.setItem(getStorageKey(userId), JSON.stringify(merged.slice(0, 200)));
    return merged;
  } catch {
    return local;
  }
}
