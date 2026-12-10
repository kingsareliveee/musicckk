import { supabase } from "../lib/supabase";
import { fetchRecentHistory, guestFetchAll } from "../lib/listeningHistory";
import { getDislikedSongs, isSongDisliked } from "../lib/dislikedSongs";
import { useLibraryStore } from "../store/useLibraryStore";
import type { Song } from "../store/usePlayerStore";
import { getProfileForArtist, normalizeArtist } from "../utils/smartRecommendations";

const CACHE_PREFIX = "musick-ai-recs-v2:";
const CACHE_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours (within 6-12 hours)

export interface AiRecommendationResult {
  songs: Song[];
  source: "ai" | "fallback";
  generatedAt: string;
  rateLimited?: boolean;
}

interface CachedAiPayload {
  songs: Song[];
  source: "ai" | "fallback";
  generatedAt: string;
  cachedAt: number;
  historyCount: number;
  likedCount: number;
  dislikedCount: number;
  recentHeadId: string;
}

export interface ListeningContext {
  userId: string | null;
  likedSongs: Array<{ title: string; artist: string }>;
  recentSongs: Array<{ title: string; artist: string; playCount?: number }>;
  topArtists: Array<{ name: string; score: number }>;
  topGenres: string[];
  preferredLanguages: string[];
  onboardingPicks: string[];
  currentMood?: string | null;
  selectedGenre?: string | null;
  excludeList: Array<{ title: string; artist: string }>;
  historySignature: {
    historyCount: number;
    likedCount: number;
    dislikedCount: number;
    recentHeadId: string;
  };
}

function getCacheKey(userId?: string | null, mood?: string | null, genre?: string | null): string {
  return `${CACHE_PREFIX}${userId || "guest"}:${(mood || "all").toLowerCase()}:${(genre || "all").toLowerCase()}`;
}

export function getCachedAiRecommendations(
  userId?: string | null,
  mood?: string | null,
  genre?: string | null
): AiRecommendationResult | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(getCacheKey(userId, mood, genre));
    if (!raw) return null;
    const parsed: CachedAiPayload = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.songs) || parsed.songs.length === 0) {
      return null;
    }

    const disliked = getDislikedSongs(userId);
    const filteredSongs = parsed.songs.filter((s) => !isSongDisliked(s, disliked));
    if (filteredSongs.length === 0) return null;

    return {
      songs: filteredSongs,
      source: parsed.source || "ai",
      generatedAt: parsed.generatedAt || new Date(parsed.cachedAt).toISOString(),
    };
  } catch {
    return null;
  }
}

export function shouldRefreshAiCache(
  userId?: string | null,
  mood?: string | null,
  genre?: string | null
): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    const raw = localStorage.getItem(getCacheKey(userId, mood, genre));
    if (!raw) return true;
    const parsed: CachedAiPayload = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.songs) || parsed.songs.length === 0) {
      return true;
    }

    const age = Date.now() - (parsed.cachedAt || 0);
    if (age > CACHE_TTL_MS) return true;

    const state = useLibraryStore.getState();
    const currentLikedCount = Object.keys(state.likedSongs || {}).length;
    const currentHistoryCount = (state.recentlyPlayed || []).length;
    const currentHeadId = state.recentlyPlayed?.[0]?.videoId || "";
    const currentDislikedCount = getDislikedSongs(userId).length;

    // Refresh if listening history changed significantly (>=3 new plays/likes/dislikes)
    if (Math.abs(currentLikedCount - (parsed.likedCount || 0)) >= 2) return true;
    if (Math.abs(currentHistoryCount - (parsed.historyCount || 0)) >= 3) return true;
    if (currentDislikedCount - (parsed.dislikedCount || 0) >= 3) return true;
    if (currentHeadId && parsed.recentHeadId && currentHeadId !== parsed.recentHeadId && age > 30 * 60 * 1000) {
      return true;
    }

    return false;
  } catch {
    return true;
  }
}

export function removeSongFromAiCache(
  videoId: string,
  userId?: string | null,
  mood?: string | null,
  genre?: string | null
): void {
  if (typeof localStorage === "undefined") return;
  try {
    const key = getCacheKey(userId, mood, genre);
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed: CachedAiPayload = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.songs)) return;
    parsed.songs = parsed.songs.filter((s) => s.videoId !== videoId);
    parsed.dislikedCount = getDislikedSongs(userId).length;
    localStorage.setItem(key, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors
  }
}

export async function collectListeningContext(
  userId?: string | null,
  mood?: string | null,
  genre?: string | null
): Promise<ListeningContext> {
  const storeState = useLibraryStore.getState();

  // 1. Liked songs (from store + Supabase fallback if store empty)
  let likedList = Object.values(storeState.likedSongs || {});
  if (userId && likedList.length === 0) {
    try {
      const { data } = await supabase
        .from("liked_songs")
        .select("song_id, title, artist")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(25);
      if (data) {
        likedList = data.map((r) => ({
          videoId: r.song_id,
          title: r.title,
          artist: r.artist,
          duration: "0:00",
          thumbnail: "",
        }));
      }
    } catch {
      // Non-fatal
    }
  }

  // 2. Last 20 played songs (from listening_history + recentlyPlayed store)
  let historyEntries = userId
    ? (await fetchRecentHistory(userId, 20)).data
    : guestFetchAll().slice(0, 20);

  if (historyEntries.length === 0 && storeState.recentlyPlayed.length > 0) {
    historyEntries = storeState.recentlyPlayed.slice(0, 20).map((s) => ({
      id: s.videoId,
      song_id: s.videoId,
      title: s.title,
      artist: s.artist,
      thumbnail: s.thumbnail,
      duration: 0,
      play_count: 1,
      listened_at: new Date().toISOString(),
    }));
  }

  // Merge any very recent in-memory plays that may not yet be committed to listening_history
  const seenRecent = new Set(historyEntries.map((h) => `${h.title.toLowerCase()}::${h.artist.toLowerCase()}`));
  const recentSongs: Array<{ title: string; artist: string; playCount?: number }> = [];

  for (const s of storeState.recentlyPlayed.slice(0, 10)) {
    const key = `${(s.title || "").toLowerCase()}::${(s.artist || "").toLowerCase()}`;
    if (!seenRecent.has(key) && s.title && s.artist) {
      seenRecent.add(key);
      recentSongs.push({ title: s.title, artist: s.artist, playCount: 1 });
    }
  }
  for (const h of historyEntries) {
    recentSongs.push({ title: h.title, artist: h.artist, playCount: h.play_count });
  }
  const last20Recent = recentSongs.slice(0, 20);

  // 3. Top artists & genres (weighted by recency, play count, likes, and onboarding)
  const artistScores = new Map<string, number>();
  const genreScores = new Map<string, number>();

  const bumpArtist = (name: string, points: number) => {
    const clean = normalizeArtist(name);
    if (!clean) return;
    artistScores.set(clean, (artistScores.get(clean) || 0) + points);
    const prof = getProfileForArtist(clean);
    if (prof) {
      prof.genres.forEach((g) => genreScores.set(g, (genreScores.get(g) || 0) + points));
    }
  };

  last20Recent.forEach((s, idx) => {
    const recencyWeight = Math.max(2, 22 - idx);
    const playBoost = Math.min(15, (s.playCount || 1) * 2);
    bumpArtist(s.artist, recencyWeight + playBoost);
  });

  likedList.slice(0, 20).forEach((s) => bumpArtist(s.artist, 12));

  // Fetch onboarding / stored artist_preferences from Supabase
  if (userId) {
    try {
      const { data: prefs } = await supabase
        .from("artist_preferences")
        .select("artist_name, score, genre")
        .eq("user_id", userId)
        .order("score", { ascending: false })
        .limit(15);

      if (prefs) {
        prefs.forEach((p) => {
          if (p.artist_name) bumpArtist(p.artist_name, Math.max(8, (p.score || 1) * 5));
          if (p.genre) genreScores.set(p.genre, (genreScores.get(p.genre) || 0) + 10);
        });
      }
    } catch {
      // Non-fatal
    }
  }

  // Onboarding localStorage picks
  const prefArtistsRaw = localStorage.getItem("musick-pref-artists") || "";
  const prefGenresRaw =
    localStorage.getItem("musick-pref-genres") || localStorage.getItem("musick-pref-genre") || "";
  const prefLangRaw = localStorage.getItem("musick-pref-lang") || "";

  const prefArtists = prefArtistsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const prefGenres = prefGenresRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const preferredLanguages = prefLangRaw.split(",").map((s) => s.trim()).filter(Boolean);

  prefArtists.forEach((a) => bumpArtist(a, 10));
  prefGenres.forEach((g) => genreScores.set(g, (genreScores.get(g) || 0) + 12));

  const topArtists = Array.from(artistScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, score]) => ({ name, score }));

  const topGenres = Array.from(genreScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([g]) => g);

  // 4. Exclude list: disliked songs + liked songs + recently played songs
  const disliked = getDislikedSongs(userId);
  const excludeMap = new Map<string, { title: string; artist: string }>();

  const addExclude = (title: string, artist: string) => {
    if (!title || !artist) return;
    const k = `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
    if (!excludeMap.has(k)) {
      excludeMap.set(k, { title, artist });
    }
  };

  disliked.forEach((d) => addExclude(d.title, d.artist));
  last20Recent.forEach((r) => addExclude(r.title, r.artist));
  likedList.slice(0, 30).forEach((l) => addExclude(l.title, l.artist));

  return {
    userId: userId || null,
    likedSongs: likedList.slice(0, 20).map((s) => ({ title: s.title, artist: s.artist })),
    recentSongs: last20Recent,
    topArtists,
    topGenres,
    preferredLanguages,
    onboardingPicks: [...new Set([...prefArtists, ...prefGenres])],
    currentMood: mood || null,
    selectedGenre: genre || null,
    excludeList: Array.from(excludeMap.values()),
    historySignature: {
      historyCount: storeState.recentlyPlayed.length,
      likedCount: likedList.length,
      dislikedCount: disliked.length,
      recentHeadId: storeState.recentlyPlayed[0]?.videoId || "",
    },
  };
}

/**
 * Fallback catalog-verified recommendations when AI endpoint is unavailable or rate-limited.
 */
async function buildCatalogFallback(ctx: ListeningContext): Promise<Song[]> {
  const { getSmartRecommendations } = await import("../utils/smartRecommendations");
  const { getPopularSongs, searchSongs } = await import("../lib/jiosaavn");

  const disliked = getDislikedSongs(ctx.userId);
  const excludeIds = new Set<string>(disliked.map((d) => d.videoId));

  let songs: Song[] = [];

  if (ctx.currentMood || ctx.selectedGenre) {
    const query = [ctx.currentMood, ctx.selectedGenre, ctx.topArtists[0]?.name]
      .filter(Boolean)
      .join(" ");
    if (query) {
      songs = await searchSongs(query, 12);
    }
  }

  if (songs.length < 6) {
    const seedArtist = ctx.topArtists[0]?.name || ctx.onboardingPicks[0];
    const seedSong: Song | null = seedArtist
      ? {
          videoId: "seed",
          title: ctx.recentSongs[0]?.title || "",
          artist: seedArtist,
          duration: "0:00",
          thumbnail: "",
        }
      : null;
    const smart = await getSmartRecommendations(seedSong, [], excludeIds);
    songs = [...songs, ...smart];
  }

  if (songs.length === 0) {
    songs = await getPopularSongs();
  }

  const seen = new Set<string>();
  const excludePairs = new Set(
    ctx.excludeList.map((e) => `${e.title.toLowerCase()}::${e.artist.toLowerCase()}`)
  );

  return songs
    .filter((s) => {
      if (!s.videoId || seen.has(s.videoId)) return false;
      if (isSongDisliked(s, disliked)) return false;
      const pair = `${(s.title || "").toLowerCase()}::${(s.artist || "").toLowerCase()}`;
      if (excludePairs.has(pair)) return false;
      seen.add(s.videoId);
      return true;
    })
    .slice(0, 10)
    .map((s) => ({
      ...s,
      reason:
        ctx.currentMood
          ? `Curated for your ${ctx.currentMood} mood`
          : ctx.topArtists[0]?.name
          ? `Inspired by ${ctx.topArtists[0].name}`
          : "Popular discovery pick",
    }));
}

export async function fetchAiRecommendations(params: {
  userId?: string | null;
  mood?: string | null;
  genre?: string | null;
  forceRefresh?: boolean;
}): Promise<AiRecommendationResult> {
  const { userId, mood, genre, forceRefresh = false } = params;

  const cached = getCachedAiRecommendations(userId, mood, genre);
  if (!forceRefresh && cached && !shouldRefreshAiCache(userId, mood, genre)) {
    return cached;
  }

  const ctx = await collectListeningContext(userId, mood, genre);

  let accessToken: string | null = null;
  if (userId) {
    try {
      const { data } = await supabase.auth.getSession();
      accessToken = data?.session?.access_token || null;
    } catch {
      accessToken = null;
    }
  }

  try {
    const response = await fetch("/.netlify/functions/ai-recommendations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({
        userId: ctx.userId,
        likedSongs: ctx.likedSongs,
        recentSongs: ctx.recentSongs,
        topArtists: ctx.topArtists,
        topGenres: ctx.topGenres,
        preferredLanguages: ctx.preferredLanguages,
        onboardingPicks: ctx.onboardingPicks,
        currentMood: ctx.currentMood,
        selectedGenre: ctx.selectedGenre,
        excludeList: ctx.excludeList,
      }),
    });

    if (response.status === 429) {
      if (cached) {
        return { ...cached, rateLimited: true };
      }
      const fallbackSongs = await buildCatalogFallback(ctx);
      return {
        songs: fallbackSongs,
        source: "fallback",
        generatedAt: new Date().toISOString(),
        rateLimited: true,
      };
    }

    if (!response.ok) {
      throw new Error(`AI endpoint returned ${response.status}`);
    }

    const payload = await response.json();
    const disliked = getDislikedSongs(userId);
    const verifiedSongs: Song[] = Array.isArray(payload?.recommendations)
      ? payload.recommendations.filter((s: Song) => !isSongDisliked(s, disliked))
      : [];

    if (verifiedSongs.length === 0) {
      throw new Error("No verified songs returned from AI");
    }

    const result: AiRecommendationResult = {
      songs: verifiedSongs,
      source: "ai",
      generatedAt: payload?.meta?.generatedAt || new Date().toISOString(),
    };

    try {
      const cachePayload: CachedAiPayload = {
        ...result,
        cachedAt: Date.now(),
        ...ctx.historySignature,
      };
      localStorage.setItem(getCacheKey(userId, mood, genre), JSON.stringify(cachePayload));
    } catch {
      // Ignore storage errors
    }

    return result;
  } catch (err) {
    console.warn("[aiRecommendations] Falling back to catalog recommendations:", err);
    if (cached && !forceRefresh) {
      return cached;
    }
    const fallbackSongs = await buildCatalogFallback(ctx);
    const result: AiRecommendationResult = {
      songs: fallbackSongs,
      source: "fallback",
      generatedAt: new Date().toISOString(),
    };

    if (fallbackSongs.length > 0) {
      try {
        const cachePayload: CachedAiPayload = {
          ...result,
          cachedAt: Date.now(),
          ...ctx.historySignature,
        };
        localStorage.setItem(getCacheKey(userId, mood, genre), JSON.stringify(cachePayload));
      } catch {
        // Ignore storage errors
      }
    }

    return result;
  }
}
