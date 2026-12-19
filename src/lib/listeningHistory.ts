/**
 * listeningHistory.ts
 * -------------------
 * 100% localStorage listening history persistence.
 */

import type { Song } from "../store/usePlayerStore";

export interface HistoryEntry {
  id: string;
  song_id: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration: number;
  play_count: number;
  listened_at: string;
}

function durationToSeconds(dur: string | undefined): number {
  if (!dur) return 0;
  const parts = dur.split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

const HISTORY_KEY = "musick-guest-history";
const MAX_HISTORY = 100;

export function guestLoad(): HistoryEntry[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function guestSave(entries: HistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_HISTORY)));
  } catch {}
}

export function guestUpsert(song: Song, _listenedSeconds: number): HistoryEntry[] {
  const entries = guestLoad();
  const now = new Date().toISOString();
  const dur = durationToSeconds(song.duration);
  const songId = song.videoId || (song as any).id;
  if (!songId) return entries;

  const idx = entries.findIndex((e) => e.song_id === songId);

  if (idx !== -1) {
    entries[idx].play_count += 1;
    entries[idx].listened_at = now;
    entries[idx].duration = dur;
    entries[idx].thumbnail = song.thumbnail || entries[idx].thumbnail;
    const updated = [entries[idx], ...entries.filter((_, i) => i !== idx)];
    guestSave(updated);
    return updated;
  }

  const newEntry: HistoryEntry = {
    id: `hist-${songId}`,
    song_id: songId,
    title: song.title || "Unknown Title",
    artist: song.artist || "Unknown Artist",
    thumbnail: song.thumbnail || "",
    duration: dur,
    play_count: 1,
    listened_at: now,
  };
  const updated = [newEntry, ...entries];
  guestSave(updated);
  return updated;
}

export function guestFetchAll(): HistoryEntry[] {
  return guestLoad();
}

export function guestDelete(songId: string): HistoryEntry[] {
  const updated = guestLoad().filter((e) => e.song_id !== songId);
  guestSave(updated);
  return updated;
}

export function guestClear(): void {
  localStorage.removeItem(HISTORY_KEY);
}

export async function upsertListeningHistory(
  _userId: string,
  song: Song,
  listenedSeconds: number,
  _totalDurationSeconds: number
): Promise<{ error: string | null }> {
  guestUpsert(song, listenedSeconds);
  return { error: null };
}

export async function fetchRecentHistory(
  _userId?: string,
  limit = 50
): Promise<{ data: HistoryEntry[]; error: string | null }> {
  return { data: guestFetchAll().slice(0, limit), error: null };
}

export async function fetchMostPlayed(
  _userId?: string,
  limit = 20
): Promise<{ data: HistoryEntry[]; error: string | null }> {
  const sorted = [...guestFetchAll()]
    .sort((a, b) => b.play_count - a.play_count)
    .slice(0, limit);
  return { data: sorted, error: null };
}

export async function deleteHistoryEntry(
  _userId: string,
  songId: string
): Promise<{ error: string | null }> {
  guestDelete(songId);
  return { error: null };
}

export async function clearAllHistory(_userId?: string): Promise<{ error: string | null }> {
  guestClear();
  return { error: null };
}
