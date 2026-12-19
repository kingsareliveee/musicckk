/**
 * smartRecommendations.ts
 * =======================
 * Context-aware recommendation engine for Musick.
 *
 * Recommendation Hierarchy:
 *   Priority 1: SAME ALBUM tracks (prefer unplayed)
 *   Priority 2: SAME ARTIST top tracks (prefer not in last 20 history)
 *   Priority 3: RELATED / SIMILAR ARTISTS (matching sound profile, language, sub-genre, mood)
 *   Priority 4: BROADER GENRE / SOUND-PROFILE from DIFFERENT artists
 *
 * Strict Diversity Rules:
 *   - Never place the same artist more than 2 consecutive times in queue.
 *   - Maximum 2-3 songs per artist in a 20-song batch.
 *   - Exclude recently played songs (last 20 history) and existing queued songs.
 *   - Shuffle ONLY AFTER relevance scoring, never before.
 */

import { searchSongs, getPopularSongs, getAlbumSongs } from "../lib/jiosaavn";
import type { Song } from "../store/usePlayerStore";
import { getDislikedSongs, isSongDisliked } from "../lib/dislikedSongs";
import { useLibraryStore } from "../store/useLibraryStore";
import { buildBlockedTitleSet, normalizeTitle } from "./trackNormalization";

export interface SoundProfile {
  language: string;
  genres: string[];
  mood: string[];
  similarArtists: string[];
}

export const ARTIST_PROFILES: Record<string, SoundProfile> = {
  // ── Punjabi Hip-Hop / Trap / Pop ──
  "Karan Aujla": {
    language: "punjabi",
    genres: ["punjabi-hiphop", "desi-trap", "punjabi-rap"],
    mood: ["hype", "swag", "chill"],
    similarArtists: ["AP Dhillon", "Shubh", "Prem Dhillon", "Sidhu Moosewala", "Gurinder Gill", "Amrit Maan", "Diljit Dosanjh", "Jerry", "Jordan Sandhu"],
  },
  "AP Dhillon": {
    language: "punjabi",
    genres: ["punjabi-pop", "desi-rnb", "punjabi-hiphop"],
    mood: ["romantic", "chill", "vibes"],
    similarArtists: ["Karan Aujla", "Shubh", "Gurinder Gill", "Diljit Dosanjh", "Prem Dhillon", "Arjan Dhillon"],
  },
  "Shubh": {
    language: "punjabi",
    genres: ["punjabi-hiphop", "desi-trap", "punjabi-rap"],
    mood: ["swag", "hype", "chill"],
    similarArtists: ["Karan Aujla", "AP Dhillon", "Prem Dhillon", "Sidhu Moosewala", "Arjan Dhillon"],
  },
  "Prem Dhillon": {
    language: "punjabi",
    genres: ["punjabi-hiphop", "desi-trap"],
    mood: ["swag", "hype"],
    similarArtists: ["Karan Aujla", "Shubh", "AP Dhillon", "Sidhu Moosewala", "Snappy"],
  },
  "Diljit Dosanjh": {
    language: "punjabi",
    genres: ["punjabi-pop", "bhangra-pop", "punjabi-hiphop"],
    mood: ["energetic", "fun", "romantic"],
    similarArtists: ["AP Dhillon", "Karan Aujla", "Amrit Maan", "Gurnazar", "Harrdy Sandhu", "Jordan Sandhu"],
  },
  "Sidhu Moosewala": {
    language: "punjabi",
    genres: ["punjabi-rap", "desi-trap", "punjabi-hiphop"],
    mood: ["raw", "hype", "swag"],
    similarArtists: ["Karan Aujla", "Shubh", "Prem Dhillon", "Amrit Maan", "Mankirt Aulakh", "Bohemia"],
  },
  "Arjan Dhillon": {
    language: "punjabi",
    genres: ["punjabi-folk-pop", "punjabi-pop"],
    mood: ["poetic", "chill", "vibes"],
    similarArtists: ["Karan Aujla", "AP Dhillon", "Nimrat Khaira", "Amrinder Gill"],
  },
  "Amrit Maan": {
    language: "punjabi",
    genres: ["punjabi-hiphop", "punjabi-pop"],
    mood: ["energetic", "hype"],
    similarArtists: ["Sidhu Moosewala", "Karan Aujla", "Diljit Dosanjh", "Mankirt Aulakh"],
  },
  "Gurinder Gill": {
    language: "punjabi",
    genres: ["punjabi-pop", "desi-rnb"],
    mood: ["romantic", "chill"],
    similarArtists: ["AP Dhillon", "Karan Aujla", "Shubh"],
  },
  "Harrdy Sandhu": {
    language: "punjabi",
    genres: ["punjabi-pop", "bollywood-pop"],
    mood: ["romantic", "fun"],
    similarArtists: ["Diljit Dosanjh", "Gurnazar", "Armaan Malik", "Jassie Gill"],
  },

  // ── Desi Hip-Hop / Urdu Rap / Pop ──
  "Talha Anjum": {
    language: "urdu",
    genres: ["desi-hiphop", "urdu-rap"],
    mood: ["introspective", "swag", "hype"],
    similarArtists: ["Talhah Yunus", "Young Stunners", "Hasan Raheem", "Faris Shafi", "Umair", "KRSNA", "Seedhe Maut"],
  },
  "Talhah Yunus": {
    language: "urdu",
    genres: ["desi-hiphop", "urdu-rap"],
    mood: ["hype", "swag"],
    similarArtists: ["Talha Anjum", "Young Stunners", "Umair", "KRSNA"],
  },
  "Hasan Raheem": {
    language: "urdu",
    genres: ["desi-rnb", "urdu-pop", "indie-pop"],
    mood: ["chill", "romantic", "vibes"],
    similarArtists: ["Talha Anjum", "Ali Sethi", "Abdul Hannan", "Faris Shafi", "Shae Gill"],
  },
  "Abdul Hannan": {
    language: "urdu",
    genres: ["indie-pop", "acoustic", "urdu-pop"],
    mood: ["romantic", "chill", "soulful"],
    similarArtists: ["Hasan Raheem", "Ali Sethi", "Kaifi Khalil", "Anuv Jain"],
  },
  "Kaifi Khalil": {
    language: "urdu",
    genres: ["indie-pop", "balochi-fusion", "folk-pop"],
    mood: ["soulful", "sad", "romantic"],
    similarArtists: ["Abdul Hannan", "Ali Sethi", "Hasan Raheem", "Arijit Singh"],
  },
  "Faris Shafi": {
    language: "urdu",
    genres: ["desi-hiphop", "urdu-rap"],
    mood: ["hype", "swag", "raw"],
    similarArtists: ["Talha Anjum", "Hasan Raheem", "Young Stunners", "Seedhe Maut"],
  },
  "KRSNA": {
    language: "hindi",
    genres: ["desi-hiphop", "hindi-rap", "lyrical-hiphop"],
    mood: ["hype", "bars", "raw"],
    similarArtists: ["Seedhe Maut", "Raftaar", "Talha Anjum", "Divine", "BADSHAH"],
  },
  "Seedhe Maut": {
    language: "hindi",
    genres: ["desi-hiphop", "hindi-rap", "drill"],
    mood: ["hype", "raw", "energetic"],
    similarArtists: ["KRSNA", "Raftaar", "Divine", "Prabh Deep", "Talha Anjum"],
  },
  "Divine": {
    language: "hindi",
    genres: ["desi-hiphop", "gully-rap"],
    mood: ["hype", "swag", "raw"],
    similarArtists: ["Seedhe Maut", "KRSNA", "Raftaar", "Emiway Bantai", "MC Stan"],
  },

  // ── Hindi Bollywood / Acoustic / Romantic ──
  "Arijit Singh": {
    language: "hindi",
    genres: ["bollywood", "romantic-pop", "soulful"],
    mood: ["sad", "romantic", "soulful"],
    similarArtists: ["Jubin Nautiyal", "Atif Aslam", "Darshan Raval", "KK", "Pritam", "Mohit Chauhan", "Vishal Mishra"],
  },
  "Jubin Nautiyal": {
    language: "hindi",
    genres: ["bollywood", "romantic-pop"],
    mood: ["romantic", "sad"],
    similarArtists: ["Arijit Singh", "Darshan Raval", "Armaan Malik", "Atif Aslam", "Vishal Mishra"],
  },
  "Darshan Raval": {
    language: "hindi",
    genres: ["indie-pop", "romantic-pop"],
    mood: ["romantic", "chill"],
    similarArtists: ["Jubin Nautiyal", "Arijit Singh", "Armaan Malik", "Anuv Jain"],
  },
  "Atif Aslam": {
    language: "hindi",
    genres: ["bollywood", "romantic-pop", "qawwali-pop"],
    mood: ["romantic", "soulful", "sad"],
    similarArtists: ["Arijit Singh", "Rahat Fateh Ali Khan", "Jubin Nautiyal", "Mustafa Zahid"],
  },
  "Anuv Jain": {
    language: "hindi",
    genres: ["indie-acoustic", "folk-pop"],
    mood: ["chill", "romantic", "soulful"],
    similarArtists: ["Prateek Kuhad", "Darshan Raval", "Jasleen Royal", "Zaeden"],
  },
  "Prateek Kuhad": {
    language: "hindi",
    genres: ["indie-acoustic", "folk-pop"],
    mood: ["chill", "romantic", "melancholy"],
    similarArtists: ["Anuv Jain", "Jasleen Royal", "Zaeden", "When Chai Met Toast"],
  },

  // ── English Pop / R&B / Hip-Hop ──
  "The Weeknd": {
    language: "english",
    genres: ["rnb", "synth-pop", "dark-pop", "pop"],
    mood: ["dark", "cinematic", "late-night"],
    similarArtists: ["Drake", "Post Malone", "Travis Scott", "Future", "Frank Ocean", "Dua Lipa"],
  },
  "Drake": {
    language: "english",
    genres: ["hiphop", "rnb", "trap"],
    mood: ["swag", "vibes", "late-night"],
    similarArtists: ["The Weeknd", "Travis Scott", "Future", "21 Savage", "Kendrick Lamar", "J. Cole"],
  },
  "Post Malone": {
    language: "english",
    genres: ["pop", "trap", "rnb"],
    mood: ["chill", "sad", "upbeat"],
    similarArtists: ["The Weeknd", "Drake", "Juice WRLD", "Swae Lee", "Justin Bieber"],
  },
  "Travis Scott": {
    language: "english",
    genres: ["trap", "hiphop", "psychedelic-rap"],
    mood: ["hype", "dark", "cinematic"],
    similarArtists: ["Drake", "The Weeknd", "Future", "Playboi Carti", "Don Toliver", "Kid Cudi"],
  },
  "Taylor Swift": {
    language: "english",
    genres: ["pop", "synth-pop", "indie-folk"],
    mood: ["romantic", "melancholy", "upbeat"],
    similarArtists: ["Olivia Rodrigo", "Sabrina Carpenter", "Billie Eilish", "Gracie Abrams", "Lana Del Rey"],
  },
  "Billie Eilish": {
    language: "english",
    genres: ["alt-pop", "indie-pop", "dark-pop"],
    mood: ["moody", "chill", "cinematic"],
    similarArtists: ["Lana Del Rey", "Olivia Rodrigo", "Taylor Swift", "Finneas", "Lorde"],
  },
};

export function normalizeArtist(artist: string): string {
  return artist.split(/,\s*|\s+&\s+|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s*\/\s*|\s*;\s*/i)[0].trim();
}

export function getProfileForArtist(name: string): SoundProfile | null {
  const norm = normalizeArtist(name);
  if (ARTIST_PROFILES[norm]) return ARTIST_PROFILES[norm];
  const key = Object.keys(ARTIST_PROFILES).find(
    (k) =>
      k.toLowerCase() === norm.toLowerCase() ||
      k.toLowerCase().includes(norm.toLowerCase()) ||
      norm.toLowerCase().includes(k.toLowerCase())
  );
  return key ? ARTIST_PROFILES[key] : null;
}

function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getUserTopArtists(): string[] {
  if (typeof localStorage === "undefined") return [];
  const prefStr = localStorage.getItem("musick-pref-artists") || "";
  const prefArtists = prefStr.split(",").map((s) => s.trim()).filter(Boolean);
  const libraryState = useLibraryStore.getState();
  const likedArtists = Object.values(libraryState.likedSongs || {})
    .slice(0, 10)
    .map((s) => normalizeArtist(s.artist || ""))
    .filter(Boolean);
  const recentArtists = (libraryState.recentlyPlayed || [])
    .slice(0, 10)
    .map((s) => normalizeArtist(s.artist || ""))
    .filter(Boolean);

  try {
    const topTracks = JSON.parse(localStorage.getItem("musick-top-tracks") || "[]");
    const trackArtists: string[] = topTracks
      .sort((a: { play_count: number }, b: { play_count: number }) => b.play_count - a.play_count)
      .slice(0, 8)
      .map((t: { artist: string }) => normalizeArtist(t.artist || ""))
      .filter(Boolean);
    return [...new Set([...recentArtists.slice(0, 4), ...likedArtists.slice(0, 4), ...prefArtists, ...trackArtists])];
  } catch {
    return [...new Set([...recentArtists, ...likedArtists, ...prefArtists])];
  }
}

function getUserSelectedGenres(): string[] {
  if (typeof localStorage === "undefined") return [];
  const genresStr = localStorage.getItem("musick-pref-genres") || localStorage.getItem("musick-pref-genre") || "";
  return genresStr.split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * Score a song item based on our weighted context rules:
 * 1. Same Album: +100 (Priority 1)
 * 2. Same Artist: +50 (Priority 2)
 * 3. Related Artist listed: +35 (Priority 3)
 * 4. Language & Genre match: +20 to +40 (Priority 3/4)
 * 5. General match: +10
 */
function scoreSong(
  candidate: Song,
  currentSong: Song | null,
  primaryProfile: SoundProfile | null,
  userTopArtists: string[],
  recentArtistsWeighted: Map<string, number>,
  likedArtistsSet: Set<string>
): number {
  const candArtistNorm = normalizeArtist(candidate.artist || "").toLowerCase();

  // Base score boosted by recent plays & liked songs (recency weighted higher)
  let score = 15 + (recentArtistsWeighted.get(candArtistNorm) || 0);
  if (likedArtistsSet.has(candArtistNorm)) score += 20;
  if (userTopArtists.some((a) => a.toLowerCase() === candArtistNorm)) {
    score += 15;
  }

  if (!currentSong) return score;

  const currentArtistNorm = normalizeArtist(currentSong.artist || "").toLowerCase();
  const isSameArtist = currentArtistNorm === candArtistNorm;

  // Priority 1: Same Album
  if (
    currentSong.album &&
    candidate.album &&
    currentSong.album.toLowerCase().trim() === candidate.album.toLowerCase().trim()
  ) {
    return 100 + score;
  }

  // Priority 2: Same Artist
  if (isSameArtist) {
    return 50 + score;
  }

  if (primaryProfile) {
    const isDirectlySimilar = primaryProfile.similarArtists.some(
      (a) => normalizeArtist(a).toLowerCase() === candArtistNorm
    );
    if (isDirectlySimilar) {
      score += 35; // Priority 3
    }

    const candProfile = getProfileForArtist(candidate.artist);
    if (candProfile) {
      if (candProfile.language === primaryProfile.language) score += 20;
      const sharedGenres = candProfile.genres.filter((g) => primaryProfile.genres.includes(g));
      score += sharedGenres.length * 15;
    }
  }

  return score;
}

/**
 * Interleave songs enforcing strict diversity rules:
 * 1. Never play same artist >2 consecutive times.
 * 2. Maximum `maxPerArtist` (default 2-3) songs per artist in total batch.
 * 3. Shuffles songs within same score tier AFTER scoring.
 */
function interleaveWithDiversity(scoredSongs: Array<{ song: Song; score: number }>, maxPerArtist = 3): Song[] {
  // Group by score tiers (Priority 1: >=90, Priority 2: 45-89, Priority 3: 30-44, Priority 4: <30)
  const tier1 = shuffleArray(scoredSongs.filter((s) => s.score >= 90).map((s) => s.song));
  const tier2 = shuffleArray(scoredSongs.filter((s) => s.score >= 45 && s.score < 90).map((s) => s.song));
  const tier3 = shuffleArray(scoredSongs.filter((s) => s.score >= 30 && s.score < 45).map((s) => s.song));
  const tier4 = shuffleArray(scoredSongs.filter((s) => s.score < 30).map((s) => s.song));

  // Ordered candidate list preserving weighted tier hierarchy
  const orderedCandidates = [...tier1, ...tier2, ...tier3, ...tier4];

  const result: Song[] = [];
  const artistCount: Record<string, number> = {};

  for (const song of orderedCandidates) {
    const artist = normalizeArtist(song.artist || "Unknown").toLowerCase();
    const currentCount = artistCount[artist] || 0;

    if (currentCount >= maxPerArtist) continue;

    // Prevent more than 2 consecutive songs by the same artist
    if (result.length >= 2) {
      const prev1 = normalizeArtist(result[result.length - 1].artist || "").toLowerCase();
      const prev2 = normalizeArtist(result[result.length - 2].artist || "").toLowerCase();
      if (prev1 === artist && prev2 === artist) {
        continue;
      }
    }

    result.push(song);
    artistCount[artist] = currentCount + 1;

    if (result.length >= 25) break;
  }

  return result;
}

function dedupAndClean(
  songs: Song[],
  avoidIds: Set<string>,
  blockedNormalizedTitles: Set<string> = new Set()
): Song[] {
  const seen = new Set<string>(avoidIds);
  const seenTitles = new Set<string>(blockedNormalizedTitles);
  return songs
    .filter((s) => {
      if (!s.videoId || seen.has(s.videoId)) return false;
      const normTitle = normalizeTitle(s.title);
      if (!normTitle || seenTitles.has(normTitle)) return false;
      seen.add(s.videoId);
      seenTitles.add(normTitle);
      return true;
    })
    .map((s) => ({
      ...s,
      title:
        s.title
          .replace(/\s*\(official.*?\)\s*/gi, "")
          .replace(/\s*\[official.*?\]\s*/gi, "")
          .trim() || s.title,
    }));
}

/**
 * Generate Context-Aware Smart Recommendations for Queue / Radio.
 */
export async function getSmartRecommendations(
  currentSong: Song | null,
  history: Song[] = [],
  excludeIds: Set<string> = new Set()
): Promise<Song[]> {
  try {
    const libraryState = useLibraryStore.getState();
    const userId = libraryState.user?.id;
    const disliked = getDislikedSongs(userId);

    const avoidIds = new Set<string>(excludeIds);
    if (currentSong?.videoId) avoidIds.add(currentSong.videoId);
    history.slice(0, 20).forEach((s) => s.videoId && avoidIds.add(s.videoId));
    (libraryState.recentlyPlayed || []).slice(0, 20).forEach((s) => s.videoId && avoidIds.add(s.videoId));
    disliked.forEach((d) => d.videoId && avoidIds.add(d.videoId));

    // Weight recent plays higher (index 0 = most recent)
    const recentArtistsWeighted = new Map<string, number>();
    const combinedRecent = [...(libraryState.recentlyPlayed || []), ...history].slice(0, 20);
    combinedRecent.forEach((s, idx) => {
      const norm = normalizeArtist(s.artist || "").toLowerCase();
      if (!norm) return;
      const weight = Math.max(2, 24 - idx);
      recentArtistsWeighted.set(norm, (recentArtistsWeighted.get(norm) || 0) + weight);
    });

    const likedSongs = Object.values(libraryState.likedSongs || {});
    const likedArtistsSet = new Set(
      likedSongs.map((s) => normalizeArtist(s.artist || "").toLowerCase()).filter(Boolean)
    );

    const primaryArtist = currentSong?.artist
      ? normalizeArtist(currentSong.artist)
      : combinedRecent[0]?.artist
      ? normalizeArtist(combinedRecent[0].artist)
      : "";
    const primaryProfile = primaryArtist ? getProfileForArtist(primaryArtist) : null;
    const userTopArtists = getUserTopArtists();
    const selectedGenres = getUserSelectedGenres();

    // ── STEP 1: PRIORITY 1 — Same Album Tracks ──
    const albumPromise = currentSong?.album
      ? getAlbumSongs(currentSong.album, currentSong.artist)
      : Promise.resolve([]);

    // ── STEP 2: PRIORITY 2 — Same Artist / Top Weighted Artist Tracks ──
    const seedArtist = primaryArtist || userTopArtists[0] || "";
    const sameArtistPromise = seedArtist
      ? searchSongs(`${seedArtist} songs`, 8)
      : Promise.resolve([]);

    // ── STEP 3: PRIORITY 3 & 4 — Related / Discovery Artists & Genres ──
    let relatedArtistNames = primaryProfile?.similarArtists || [];
    if (relatedArtistNames.length === 0) {
      relatedArtistNames = userTopArtists.length > 0
        ? userTopArtists
        : ["Arijit Singh", "Karan Aujla", "The Weeknd", "AP Dhillon", "Shubh", "Talha Anjum"];
    }

    const relatedPromises = relatedArtistNames.slice(0, 5).map((a) => searchSongs(`${a} hits`, 6));
    const genrePromise = selectedGenres.length > 0
      ? searchSongs(`${selectedGenres[0]} hits`, 8)
      : Promise.resolve([]);
    const popularPromise = getPopularSongs();

    // Fetch all in parallel
    const [albumSongs, sameArtistSongs, genreSongs, popularSongs, ...relatedBatches] = await Promise.all([
      albumPromise,
      sameArtistPromise,
      genrePromise,
      popularPromise,
      ...relatedPromises,
    ]);

    const relatedSongs = (relatedBatches as Song[][]).flat();

    // Pool all candidates together
    const allCandidates = [
      ...albumSongs,
      ...sameArtistSongs,
      ...relatedSongs,
      ...genreSongs,
      ...popularSongs,
    ].filter((s) => !isSongDisliked(s, disliked));

    const blockedTitles = buildBlockedTitleSet([
      currentSong?.title,
      ...history.slice(0, 20).map((s) => s.title),
      ...(libraryState.recentlyPlayed || []).slice(0, 20).map((s) => s.title),
      ...disliked.map((d) => d.title),
    ]);

    // Clean and remove duplicates against current song, history, and disliked (including cross-artist same title)
    const uniquePool = dedupAndClean(allCandidates, avoidIds, blockedTitles);

    // Score all candidates based on context + recency weighting
    const scoredList = uniquePool.map((song) => ({
      song,
      score: scoreSong(song, currentSong, primaryProfile, userTopArtists, recentArtistsWeighted, likedArtistsSet),
    }));

    // Interleave with strict artist diversity rules (max 2-3 per artist, no >2 consecutive)
    const result = interleaveWithDiversity(scoredList, 3);

    // Fallback to popular tracks for new users with no history
    if (result.length === 0 && popularSongs.length > 0) {
      return dedupAndClean(
        popularSongs.filter((s) => !isSongDisliked(s, disliked)),
        avoidIds,
        blockedTitles
      ).slice(0, 20);
    }

    return result.slice(0, 20);
  } catch (err) {
    console.error("[smartRecommendations] Error generating recommendations:", err);
    return [];
  }
}

/**
 * Get related songs for the Search page "Related Songs" section.
 * Strictly excludes current song's artist to show similar-sounding tracks by other artists.
 */
export async function getRelatedSongs(song: Song, limit = 12): Promise<Song[]> {
  try {
    const primaryArtist = normalizeArtist(song.artist || "");
    const primaryProfile = getProfileForArtist(primaryArtist);
    const userTopArtists = getUserTopArtists();

    const candidates = new Set<string>([
      ...Object.keys(ARTIST_PROFILES),
      ...(primaryProfile?.similarArtists || []),
    ]);

    const topSimilarArtists = [...candidates]
      .filter((a) => normalizeArtist(a).toLowerCase() !== primaryArtist.toLowerCase())
      .slice(0, 5);

    const avoidIds = new Set<string>([song.videoId]);
    const disliked = getDislikedSongs(useLibraryStore.getState().user?.id);
    const batches = await Promise.all(topSimilarArtists.map((a) => searchSongs(`${a} songs`, 6)));
    const scored = batches
      .flat()
      .filter((s) => !isSongDisliked(s, disliked))
      .map((s) => ({
        song: s,
        score: scoreSong(s, song, primaryProfile, userTopArtists, new Map(), new Set()),
      }));

    const blockedTitles = buildBlockedTitleSet([song.title, ...disliked.map((d) => d.title)]);
    const interleaved = interleaveWithDiversity(scored, 2);

    return dedupAndClean(interleaved, avoidIds, blockedTitles).slice(0, limit);
  } catch (err) {
    console.error("[getRelatedSongs] Error:", err);
    return [];
  }
}
