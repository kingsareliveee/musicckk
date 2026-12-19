/**
 * music.ts
 * --------
 * Shared domain interfaces for tracks, artists, events, playlists, and Vibe Clusters.
 */

export type VibeCluster = "ghazal_qawwali" | "punjabi_urban" | "pop_indie";

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artwork: string;
  previewUrl: string;
  streamUrl?: string;
  durationSec?: number;
  bpm?: number;
  cluster?: VibeCluster;
  tags?: string[];
  reason?: string;
}

export interface Artist {
  name: string;
  image: string;
  genre?: string;
  cluster?: VibeCluster;
  selectedAt?: number;
}

export type UserEventType =
  | "seed_selected"
  | "track_liked"
  | "added_to_playlist"
  | "play_completed"
  | "skip_early"
  | "track_hidden";

export interface UserEvent {
  trackKey: string;
  trackName: string;
  artistName: string;
  eventType: UserEventType;
  weight: number;
  timestamp: number;
}

export interface CustomPlaylist {
  id: string;
  title: string;
  tracks: Track[];
  createdAt: number;
}

export interface SpotifyPlaylist {
  id: string;
  title: string;
  addedAt: number;
}
