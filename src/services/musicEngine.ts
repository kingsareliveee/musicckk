import { supabase } from "../lib/supabase";
import { searchArtists as jioSearchArtists, searchSongs as jioSearchSongs, getPopularSongs } from "../lib/jiosaavn";
import { getDislikedSongs } from "../lib/dislikedSongs";
import type { Song } from "../store/usePlayerStore";
import {
  buildBlockedTitleSet,
  filterUniqueTitleTracks,
  makeTrackKey,
  normalizeTitle,
} from "../utils/trackNormalization";
import { ARTIST_PROFILES, getProfileForArtist } from "../utils/smartRecommendations";

export type UserEventType =
  | "seed_selected"
  | "track_liked"
  | "added_to_playlist"
  | "play_completed"
  | "skip_early"
  | "track_hidden";

const EVENT_WEIGHTS: Record<UserEventType, number> = {
  seed_selected: 5,
  track_liked: 4,
  added_to_playlist: 4,
  play_completed: 3,
  skip_early: -3,
  track_hidden: -100,
};

export interface SeedArtist {
  artist_name: string;
  artist_image: string;
}

export interface EngineTrack {
  deezer_id: string;
  track_name: string;
  artist_name: string;
  album_art: string;
  preview_url: string;
  duration?: number;
  match_score?: number;
  reason?: string;
}

export interface HomeRecommendationsResponse {
  madeForYou: Song[];
  becauseYouLiked: Array<{ artist: string; tracks: Song[] }>;
  genreMixes: Array<{ genre: string; tracks: Song[] }>;
}

const LOCAL_SEEDS_KEY = "musick-user-seed-artists";
const LOCAL_EVENTS_KEY = "musick-user-events";

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 30));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function engineTrackToSong(t: EngineTrack): Song {
  return {
    videoId: `deezer-${t.deezer_id}`,
    title: t.track_name,
    artist: t.artist_name,
    thumbnail: t.album_art,
    previewUrl: t.preview_url,
    streamUrl: t.preview_url,
    duration: formatDuration(t.duration),
    provider: "deezer",
    providerSongId: t.deezer_id,
    reason: t.reason,
  };
}

/**
 * Log behavioral events to Supabase `user_events` (plus local fallback).
 */
export async function logUserEvent(
  userId: string | null | undefined,
  eventType: UserEventType,
  trackName: string,
  artistName: string
): Promise<void> {
  const trackKey = makeTrackKey(artistName, trackName);
  const weight = EVENT_WEIGHTS[eventType];

  try {
    const raw = localStorage.getItem(LOCAL_EVENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    list.unshift({
      track_key: trackKey,
      track_name: trackName,
      artist_name: artistName,
      event_type: eventType,
      weight,
      created_at: new Date().toISOString(),
    });
    localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // Ignore storage errors
  }

  if (!userId) return;
  try {
    await (supabase as any).from("user_events").insert({
      user_id: userId,
      track_key: trackKey,
      track_name: trackName,
      artist_name: artistName,
      event_type: eventType,
      weight,
    });
  } catch {
    // Non-fatal if migration hasn't been applied yet
  }
}

export function getLocalSeedArtists(): SeedArtist[] {
  try {
    const raw = localStorage.getItem(LOCAL_SEEDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    const legacy = localStorage.getItem("musick-pref-artists");
    if (legacy) {
      return legacy
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((artist_name) => ({ artist_name, artist_image: "" }));
    }
  } catch {
    // Ignore
  }
  return [];
}

export async function fetchUserSeedArtists(userId?: string | null): Promise<SeedArtist[]> {
  if (userId) {
    try {
      const { data, error } = await (supabase as any)
        .from("user_seed_artists")
        .select("artist_name, artist_image")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        try {
          localStorage.setItem(LOCAL_SEEDS_KEY, JSON.stringify(data));
          localStorage.setItem(
            "musick-pref-artists",
            data.map((d: SeedArtist) => d.artist_name).join(",")
          );
        } catch {}
        return data;
      }
    } catch {
      // Fallback below
    }
  }
  return getLocalSeedArtists();
}

export async function saveUserSeedArtists(
  userId: string | null | undefined,
  artists: SeedArtist[]
): Promise<void> {
  try {
    localStorage.setItem(LOCAL_SEEDS_KEY, JSON.stringify(artists));
    localStorage.setItem(
      "musick-pref-artists",
      artists.map((a) => a.artist_name).join(",")
    );
    if (userId) {
      localStorage.setItem(`musick-onboarding-completed-${userId}`, "true");
    }
  } catch {}

  if (!userId) return;

  try {
    await (supabase as any).from("user_seed_artists").delete().eq("user_id", userId);
    if (artists.length > 0) {
      await (supabase as any).from("user_seed_artists").upsert(
        artists.map((a) => ({
          user_id: userId,
          artist_name: a.artist_name,
          artist_image: a.artist_image || null,
        })),
        { onConflict: "user_id,artist_name" }
      );
    }

    await (supabase as any).from("user_events").insert(
      artists.map((a) => ({
        user_id: userId,
        track_key: `${a.artist_name.toLowerCase().trim()}::seed`,
        track_name: "Artist Seed",
        artist_name: a.artist_name,
        event_type: "seed_selected",
        weight: EVENT_WEIGHTS.seed_selected,
      }))
    );

    // Also update legacy profiles & artist_preferences if present
    await supabase.from("profiles").upsert(
      { id: userId, onboarding_completed: true },
      { onConflict: "id" }
    );
  } catch {
    // Non-fatal
  }
}

export async function fetchHiddenTrackKeys(userId?: string | null): Promise<string[]> {
  const keys = new Set<string>(
    getDislikedSongs(userId).map((d) => makeTrackKey(d.artist, d.title))
  );

  try {
    const raw = localStorage.getItem(LOCAL_EVENTS_KEY);
    if (raw) {
      const events = JSON.parse(raw);
      if (Array.isArray(events)) {
        for (const ev of events) {
          if (ev?.event_type === "track_hidden" && ev?.track_key) {
            keys.add(ev.track_key);
          }
        }
      }
    }
  } catch {}

  if (userId) {
    try {
      const { data } = await (supabase as any)
        .from("user_events")
        .select("track_key")
        .eq("user_id", userId)
        .eq("event_type", "track_hidden")
        .limit(200);
      if (Array.isArray(data)) {
        for (const row of data) {
          if (row?.track_key) keys.add(row.track_key);
        }
      }
    } catch {}
  }

  return Array.from(keys);
}

// ---------------------------------------------------------------------------
// Edge Function Invoker with Graceful Public Fallback
// ---------------------------------------------------------------------------

async function invokeMusicEngine<T>(
  action: string,
  payload: Record<string, unknown>
): Promise<T | null> {
  try {
    const { data, error } = await supabase.functions.invoke("music-engine", {
      body: { action, payload },
    });
    if (error || !data || (data as { error?: string }).error) {
      return null;
    }
    return data as T;
  } catch {
    return null;
  }
}

const CURATED_GENRE_ARTISTS: Record<string, SeedArtist[]> = {
  All: [
    { artist_name: "Arijit Singh", artist_image: "https://yt3.googleusercontent.com/DcEzZrPCQRSSs47rMbdJ3UJkQUCN3X8SKf8aCnvOgd2BmPihAz-0jBGJgEVh9_P8EiSBVNyixDs=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "The Weeknd", artist_image: "https://yt3.googleusercontent.com/WHvw1ak1FcJaHeEiTmG2iN0dqEjjPxAtT_tA8ruJ3MlNr9I-RHsAur1iAenYeQN_d6LNPH2Z8Ic=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Karan Aujla", artist_image: "https://yt3.googleusercontent.com/Da4zbrS4XLxzb3xVNT14aKr22aBg1blJCuCBppbYglO_uDmElYopgoDk7XV6UWNxthI96XOYrw=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Drake", artist_image: "https://yt3.ggpht.com/ytc/AIdro_lCPp6jFXJWIVHM0fIK5HofL3nyLOsmhu1Ek2OwyppYlOM=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "AP Dhillon", artist_image: "https://yt3.googleusercontent.com/Xu6Ve0v8QGPKbg5M0r6OplEBIYsrJFP26yhs-fYxlYgrrQMG9SYAPeMVqnBs_6ZBzaKGLJZh0A=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Diljit Dosanjh", artist_image: "https://yt3.googleusercontent.com/7EYXXMXY594V8y4sZT2aawmdKgDAGTu5jNm9C-HpR3jY9cZJ0NMxS__nZKBdWZ1PUpJPjc2BAA=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Shubh", artist_image: "https://yt3.googleusercontent.com/97CgNnarowX8Nr0wpZCNg4x--k63vT2NZSNLpjTtBvNlYgFJJIAbiLUrABnok6sM8zk2bUIJ=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "A.R. Rahman", artist_image: "https://yt3.ggpht.com/ytc/AIdro_lfa_HP-vAmKA1j5Q2CBioDqVyClEr6sXREMMM-E7zYFU8=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Taylor Swift", artist_image: "" },
    { artist_name: "Billie Eilish", artist_image: "" },
    { artist_name: "Sidhu Moosewala", artist_image: "https://yt3.ggpht.com/ytc/AIdro_kiQJ0Hhp0O-tdaY1dy81-gSNujjccUlWstnpFr686ZlMk=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Travis Scott", artist_image: "" },
    { artist_name: "Anuv Jain", artist_image: "" },
    { artist_name: "Talha Anjum", artist_image: "" },
    { artist_name: "Post Malone", artist_image: "" },
  ],
  Pop: [
    { artist_name: "The Weeknd", artist_image: "" },
    { artist_name: "Taylor Swift", artist_image: "" },
    { artist_name: "Billie Eilish", artist_image: "" },
    { artist_name: "Dua Lipa", artist_image: "" },
    { artist_name: "Olivia Rodrigo", artist_image: "" },
    { artist_name: "Sabrina Carpenter", artist_image: "" },
  ],
  "Hip-Hop": [
    { artist_name: "Drake", artist_image: "" },
    { artist_name: "Travis Scott", artist_image: "" },
    { artist_name: "Kendrick Lamar", artist_image: "" },
    { artist_name: "KRSNA", artist_image: "" },
    { artist_name: "Seedhe Maut", artist_image: "" },
    { artist_name: "Divine", artist_image: "" },
  ],
  Bollywood: [
    { artist_name: "Arijit Singh", artist_image: "" },
    { artist_name: "Atif Aslam", artist_image: "" },
    { artist_name: "Pritam", artist_image: "" },
    { artist_name: "Jubin Nautiyal", artist_image: "" },
    { artist_name: "Darshan Raval", artist_image: "" },
    { artist_name: "Shreya Ghoshal", artist_image: "" },
  ],
  Indie: [
    { artist_name: "Anuv Jain", artist_image: "" },
    { artist_name: "Prateek Kuhad", artist_image: "" },
    { artist_name: "Abdul Hannan", artist_image: "" },
    { artist_name: "Hasan Raheem", artist_image: "" },
    { artist_name: "Kaifi Khalil", artist_image: "" },
    { artist_name: "Lana Del Rey", artist_image: "" },
  ],
  Rock: [
    { artist_name: "Arctic Monkeys", artist_image: "" },
    { artist_name: "Linkin Park", artist_image: "" },
    { artist_name: "Coldplay", artist_image: "" },
    { artist_name: "Tame Impala", artist_image: "" },
    { artist_name: "Radiohead", artist_image: "" },
    { artist_name: "Imagine Dragons", artist_image: "" },
  ],
  Electronic: [
    { artist_name: "Fred again..", artist_image: "" },
    { artist_name: "Daft Punk", artist_image: "" },
    { artist_name: "Calvin Harris", artist_image: "" },
    { artist_name: "Kygo", artist_image: "" },
    { artist_name: "Skrillex", artist_image: "" },
    { artist_name: "ODESZA", artist_image: "" },
  ],
  "R&B": [
    { artist_name: "Frank Ocean", artist_image: "" },
    { artist_name: "SZA", artist_image: "" },
    { artist_name: "The Weeknd", artist_image: "" },
    { artist_name: "Daniel Caesar", artist_image: "" },
    { artist_name: "Brent Faiyaz", artist_image: "" },
    { artist_name: "Khalid", artist_image: "" },
  ],
  "Lo-Fi": [
    { artist_name: "Nujabes", artist_image: "" },
    { artist_name: "J Dilla", artist_image: "" },
    { artist_name: "Joji", artist_image: "" },
    { artist_name: "keshi", artist_image: "" },
    { artist_name: "Cigarettes After Sex", artist_image: "" },
    { artist_name: "Men I Trust", artist_image: "" },
  ],
  Punjabi: [
    { artist_name: "Karan Aujla", artist_image: "" },
    { artist_name: "AP Dhillon", artist_image: "" },
    { artist_name: "Shubh", artist_image: "" },
    { artist_name: "Diljit Dosanjh", artist_image: "" },
    { artist_name: "Sidhu Moosewala", artist_image: "" },
    { artist_name: "Arjan Dhillon", artist_image: "" },
  ],
};

function getArtistAvatarFallback(name: string): string {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&size=256&background=181818&color=1DB954&bold=true`;
}

export async function searchOnboardingArtists(query: string): Promise<SeedArtist[]> {
  const edge = await invokeMusicEngine<{ artists: SeedArtist[] }>("search_artists", {
    query,
    limit: 18,
  });
  if (edge?.artists?.length) {
    return edge.artists.map((a) => ({
      artist_name: a.artist_name,
      artist_image: a.artist_image || getArtistAvatarFallback(a.artist_name),
    }));
  }

  try {
    const jio = await jioSearchArtists(query, 12);
    if (jio.length > 0) {
      return jio.map((a) => ({
        artist_name: a.name,
        artist_image: a.thumbnail || getArtistAvatarFallback(a.name),
      }));
    }
  } catch {}

  const qLower = query.toLowerCase();
  return Object.values(CURATED_GENRE_ARTISTS)
    .flat()
    .filter((a, i, arr) => arr.findIndex((x) => x.artist_name === a.artist_name) === i)
    .filter((a) => a.artist_name.toLowerCase().includes(qLower))
    .map((a) => ({
      artist_name: a.artist_name,
      artist_image: a.artist_image || getArtistAvatarFallback(a.artist_name),
    }));
}

export async function fetchArtistsByGenre(genre: string): Promise<SeedArtist[]> {
  const edge = await invokeMusicEngine<{ artists: SeedArtist[] }>("top_artists_by_genre", {
    genre,
    limit: 18,
  });
  if (edge?.artists?.length) {
    return edge.artists.map((a) => ({
      artist_name: a.artist_name,
      artist_image: a.artist_image || getArtistAvatarFallback(a.artist_name),
    }));
  }

  const base = CURATED_GENRE_ARTISTS[genre] || CURATED_GENRE_ARTISTS.All;
  // Enrich missing artist thumbnails via JioSaavn in parallel
  const enriched = await Promise.all(
    base.map(async (item) => {
      if (item.artist_image) return item;
      try {
        const found = await jioSearchArtists(item.artist_name, 1);
        return {
          artist_name: item.artist_name,
          artist_image: found[0]?.thumbnail || getArtistAvatarFallback(item.artist_name),
        };
      } catch {
        return {
          artist_name: item.artist_name,
          artist_image: getArtistAvatarFallback(item.artist_name),
        };
      }
    })
  );
  return enriched;
}

export async function fetchSimilarArtists(artistName: string): Promise<SeedArtist[]> {
  const edge = await invokeMusicEngine<{ artists: SeedArtist[] }>("get_similar_artists", {
    artist: artistName,
    limit: 6,
  });
  if (edge?.artists?.length) {
    return edge.artists.map((a) => ({
      artist_name: a.artist_name,
      artist_image: a.artist_image || getArtistAvatarFallback(a.artist_name),
    }));
  }

  const profile = getProfileForArtist(artistName);
  const relatedNames =
    profile?.similarArtists?.slice(0, 4) ||
    Object.keys(ARTIST_PROFILES)
      .filter((k) => k.toLowerCase() !== artistName.toLowerCase())
      .slice(0, 4);

  return Promise.all(
    relatedNames.map(async (name) => {
      try {
        const found = await jioSearchArtists(name, 1);
        return {
          artist_name: name,
          artist_image: found[0]?.thumbnail || getArtistAvatarFallback(name),
        };
      } catch {
        return { artist_name: name, artist_image: getArtistAvatarFallback(name) };
      }
    })
  );
}

export async function fetchHomeMusicEngine(params: {
  seedArtists: string[];
  likedTracks: Array<{ track: string; artist: string }>;
  hiddenTrackKeys: string[];
  recentTrackTitles: string[];
}): Promise<HomeRecommendationsResponse> {
  const edge = await invokeMusicEngine<{
    madeForYou: EngineTrack[];
    becauseYouLiked: Array<{ artist: string; tracks: EngineTrack[] }>;
    genreMixes: Array<{ genre: string; tracks: EngineTrack[] }>;
  }>("get_home_recommendations", params);

  const blocked = buildBlockedTitleSet(params.recentTrackTitles);
  const hiddenSet = new Set(params.hiddenTrackKeys.map((k) => k.toLowerCase()));

  if (edge && (edge.madeForYou?.length || edge.becauseYouLiked?.length)) {
    const filterShelf = (tracks: EngineTrack[]): Song[] => {
      const songs = tracks
        .filter((t) => !hiddenSet.has(makeTrackKey(t.artist_name, t.track_name)))
        .map(engineTrackToSong);
      const unique = filterUniqueTitleTracks(songs, blocked);
      unique.forEach((s) => blocked.add(normalizeTitle(s.title)));
      return unique;
    };

    return {
      madeForYou: filterShelf(edge.madeForYou || []),
      becauseYouLiked: (edge.becauseYouLiked || [])
        .map((group) => ({ artist: group.artist, tracks: filterShelf(group.tracks || []) }))
        .filter((g) => g.tracks.length > 0),
      genreMixes: (edge.genreMixes || [])
        .map((mix) => ({ genre: mix.genre, tracks: filterShelf(mix.tracks || []) }))
        .filter((m) => m.tracks.length > 0),
    };
  }

  // Fallback when Supabase Edge Function isn't deployed yet
  const seeds = params.seedArtists.length > 0 ? params.seedArtists : ["Arijit Singh", "The Weeknd", "Karan Aujla"];
  const [popular, ...seedSearches] = await Promise.all([
    getPopularSongs().catch(() => []),
    ...seeds.slice(0, 3).map((artist) => jioSearchSongs(`${artist} hits`, 10).catch(() => [])),
  ]);

  const cleanAndDedup = (raw: Song[], reason?: string): Song[] => {
    const valid = raw
      .filter((s) => !hiddenSet.has(makeTrackKey(s.artist, s.title)))
      .map((s) => (reason && !s.reason ? { ...s, reason } : s));
    const unique = filterUniqueTitleTracks(valid, blocked);
    unique.forEach((s) => blocked.add(normalizeTitle(s.title)));
    return unique;
  };

  const madeForYou = cleanAndDedup(
    [...seedSearches.flat(), ...popular],
    "Tailored from your listening taste"
  ).slice(0, 10);

  const becauseYouLiked = seeds
    .slice(0, 2)
    .map((artist, idx) => ({
      artist,
      tracks: cleanAndDedup(seedSearches[idx] || [], `Because you selected ${artist}`).slice(0, 8),
    }))
    .filter((g) => g.tracks.length > 0);

  return {
    madeForYou,
    becauseYouLiked,
    genreMixes: [],
  };
}

export async function fetchAutoplayNextTracks(params: {
  currentTrack: { track: string; artist: string };
  excludeNormalizedTitles: string[];
  hiddenTrackKeys: string[];
}): Promise<Song[]> {
  const blocked = buildBlockedTitleSet([
    params.currentTrack.track,
    ...params.excludeNormalizedTitles,
  ]);
  const hiddenSet = new Set(params.hiddenTrackKeys.map((k) => k.toLowerCase()));

  const edge = await invokeMusicEngine<{ tracks: EngineTrack[] }>("get_autoplay_next", params);
  if (edge?.tracks?.length) {
    const songs = edge.tracks
      .filter((t) => !hiddenSet.has(makeTrackKey(t.artist_name, t.track_name)))
      .map(engineTrackToSong);
    return filterUniqueTitleTracks(songs, blocked);
  }

  return [];
}

export async function fetchPlaylistSuggestions(params: {
  tracks: Array<{ track: string; artist: string }>;
  excludeNormalizedTitles: string[];
}): Promise<Song[]> {
  const blocked = buildBlockedTitleSet([
    ...params.tracks.map((t) => t.track),
    ...params.excludeNormalizedTitles,
  ]);

  const edge = await invokeMusicEngine<{ tracks: EngineTrack[] }>(
    "get_playlist_recommendations",
    params
  );

  if (edge?.tracks?.length) {
    return filterUniqueTitleTracks(edge.tracks.map(engineTrackToSong), blocked).slice(0, 5);
  }

  // Fallback using JioSaavn search seeded by playlist tracks
  const seeds = params.tracks.slice(0, 2);
  const query = seeds.length > 0 ? `${seeds[0].artist} songs` : "Trending hits";
  const found = await jioSearchSongs(query, 12).catch(() => []);
  return filterUniqueTitleTracks(found, blocked).slice(0, 5);
}
