/**
 * recommendationEngine.ts
 * -----------------------
 * Client-side recommendation engine powered by Last.fm (when VITE_LASTFM_API_KEY is set),
 * Deezer JSONP (for zero-CORS artist photos, covers, and 30s previews), JioSaavn full streams,
 * 24-hour localStorage caching, max-4 concurrency throttling, and strict anti-same-title rules.
 */

import type { Song } from "../store/usePlayerStore";
import { usePlayerStore } from "../store/usePlayerStore";
import {
  buildBlockedTitleSet,
  filterUniqueTitleTracks,
  makeTrackKey,
  normalizeTitle,
} from "../utils/normalizeTitle";
import {
  getApiCache,
  getStoredEvents,
  getStoredHiddenTracks,
  getStoredSeedArtists,
  setApiCache,
} from "../utils/storage";
import {
  searchDeezerArtist,
  searchDeezerTracks,
  type DeezerTrackResult,
} from "../utils/deezerJsonp";
import {
  getInstantArtistsByGenre,
  fetchHomeMusicEngine,
  fetchSimilarArtists as fetchLocalSimilarArtists,
  type SeedArtist,
} from "./musicEngine";
import { getDislikedSongs } from "../lib/dislikedSongs";
import { searchSongs as jioSearchSongs } from "../lib/jiosaavn";

const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";
const LASTFM_KEY = (import.meta.env.VITE_LASTFM_API_KEY || "").trim();
const MAX_CONCURRENCY = 4;

/**
 * Throttled promise runner enforcing at most `limit` (4) concurrent requests.
 */
async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit = MAX_CONCURRENCY
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;

  async function worker() {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await tasks[idx]();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () =>
    worker()
  );
  await Promise.all(workers);
  return results;
}

async function fetchLastFm<T = unknown>(
  method: string,
  params: Record<string, string | number>
): Promise<T | null> {
  if (!LASTFM_KEY) return null;

  const qs = new URLSearchParams({
    method,
    api_key: LASTFM_KEY,
    format: "json",
    ...Object.fromEntries(
      Object.entries(params).map(([k, v]) => [k, String(v)])
    ),
  }).toString();

  const cacheKey = `lfm:${method}:${qs}`;
  const cached = getApiCache<T>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`${LASTFM_BASE}?${qs}`);
    if (!res.ok) return null;
    const json = (await res.json()) as T;
    setApiCache(cacheKey, json);
    return json;
  } catch {
    return null;
  }
}

async function enrichArtistPhotoDeezer(artistName: string): Promise<string> {
  const cacheKey = `dz_art:${artistName.toLowerCase().trim()}`;
  const cached = getApiCache<string>(cacheKey);
  if (cached) return cached;

  const found = await searchDeezerArtist(artistName, 3);
  const qLower = artistName.toLowerCase().trim();
  const exact = found.find((a) => a.name.toLowerCase().trim() === qLower) || found[0];
  const img = exact?.picture_medium || exact?.picture_big || exact?.picture || "";
  if (img) {
    setApiCache(cacheKey, img);
  }
  return img;
}

async function enrichTrackViaDeezer(
  trackName: string,
  artistName: string,
  blocked: Set<string>,
  seenIds: Set<string>
): Promise<Song | null> {
  const cacheKey = `dz_trk:${artistName.toLowerCase()}::${normalizeTitle(trackName)}`;
  let dz = getApiCache<DeezerTrackResult>(cacheKey);

  if (!dz) {
    const query = `artist:"${artistName}" track:"${trackName}"`;
    const list = await searchDeezerTracks(query, 2);
    const fallbackList =
      list.length > 0 ? list : await searchDeezerTracks(`${artistName} ${trackName}`, 2);
    dz = fallbackList.find((t) => !!t.preview) || fallbackList[0] || null;
    if (dz) setApiCache(cacheKey, dz);
  }

  if (!dz || !dz.preview) return null;

  const dzId = `deezer-${dz.id}`;
  const norm = normalizeTitle(dz.title);
  if (!norm || blocked.has(norm) || seenIds.has(dzId)) return null;

  return {
    videoId: dzId,
    deezer_id: String(dz.id),
    title: dz.title,
    artist: dz.artist?.name || artistName,
    duration: dz.duration
      ? `${Math.floor(dz.duration / 60)}:${String(dz.duration % 60).padStart(2, "0")}`
      : "0:30",
    thumbnail: dz.album?.cover_medium || dz.album?.cover_big || "",
    previewUrl: dz.preview,
    streamUrl: dz.preview,
    provider: "deezer",
    album: dz.album?.title || "",
  } as Song & { deezer_id?: string };
}

function capMaxPerArtist(songs: Song[], maxPerArtist = 2): Song[] {
  const counts = new Map<string, number>();
  const out: Song[] = [];
  for (const s of songs) {
    const artistKey = (s.artist || "").split(",")[0].trim().toLowerCase();
    const cur = counts.get(artistKey) || 0;
    if (cur >= maxPerArtist) continue;
    counts.set(artistKey, cur + 1);
    out.push(s);
  }
  return out;
}

function collectBlockedTitles(extraTitles: string[] = []): Set<string> {
  const player = usePlayerStore.getState();
  const hidden = getStoredHiddenTracks();
  const disliked = getDislikedSongs();
  return buildBlockedTitleSet([
    player.currentSong?.title,
    ...player.queue.map((s) => s.title),
    ...player.history.map((s) => s.title),
    ...disliked.map((d) => d.title),
    ...hidden,
    ...extraTitles,
  ]);
}

// 1. searchArtists & getTopArtistsByGenre
export async function searchArtists(query: string): Promise<SeedArtist[]> {
  if (!query.trim()) return [];
  const lfm = await fetchLastFm<{
    results?: { artistmatches?: { artist?: Array<{ name: string }> } };
  }>("artist.search", { artist: query, limit: 12 });

  const lfmNames =
    lfm?.results?.artistmatches?.artist?.map((a) => a.name).filter(Boolean) || [];

  if (lfmNames.length > 0) {
    const tasks = lfmNames.map((name) => async () => {
      const image = await enrichArtistPhotoDeezer(name);
      return {
        artist_name: name,
        artist_image:
          image ||
          `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&size=256&background=181818&color=1DB954&bold=true`,
      };
    });
    return runWithConcurrency(tasks, MAX_CONCURRENCY);
  }

  // Deezer JSONP direct artist search fallback
  const dzArtists = await searchDeezerArtist(query, 12);
  return dzArtists.map((a) => ({
    artist_name: a.name,
    artist_image:
      a.picture_medium ||
      a.picture_big ||
      `https://ui-avatars.com/api/?name=${encodeURIComponent(a.name)}&size=256&background=181818&color=1DB954&bold=true`,
  }));
}

export async function getTopArtistsByGenre(tag: string): Promise<SeedArtist[]> {
  if (LASTFM_KEY) {
    const isAll = !tag || tag.toLowerCase() === "all";
    const data = isAll
      ? await fetchLastFm<{ artists?: { artist?: Array<{ name: string }> } }>(
          "chart.getTopArtists",
          { limit: 18 }
        )
      : await fetchLastFm<{ topartists?: { artist?: Array<{ name: string }> } }>(
          "tag.getTopArtists",
          { tag: tag.toLowerCase(), limit: 18 }
        );

    const raw =
      (data as { artists?: { artist?: Array<{ name: string }> }; topartists?: { artist?: Array<{ name: string }> } })
        ?.artists?.artist ||
      (data as { topartists?: { artist?: Array<{ name: string }> } })?.topartists?.artist ||
      [];

    if (raw.length > 0) {
      const tasks = raw.slice(0, 18).map((item) => async () => {
        const photo = await enrichArtistPhotoDeezer(item.name);
        return {
          artist_name: item.name,
          artist_image:
            photo ||
            `https://ui-avatars.com/api/?name=${encodeURIComponent(item.name)}&size=256&background=181818&color=1DB954&bold=true`,
        };
      });
      return runWithConcurrency(tasks, MAX_CONCURRENCY);
    }
  }

  return getInstantArtistsByGenre(tag);
}

// 2. getSimilarArtists
export async function getSimilarArtists(artistName: string): Promise<SeedArtist[]> {
  if (LASTFM_KEY) {
    const data = await fetchLastFm<{
      similarartists?: { artist?: Array<{ name: string }> };
    }>("artist.getSimilar", { artist: artistName, limit: 6 });

    const names = data?.similarartists?.artist?.map((a) => a.name).filter(Boolean) || [];
    if (names.length > 0) {
      const tasks = names.map((name) => async () => {
        const photo = await enrichArtistPhotoDeezer(name);
        return {
          artist_name: name,
          artist_image:
            photo ||
            `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&size=256&background=181818&color=1DB954&bold=true`,
        };
      });
      return runWithConcurrency(tasks, MAX_CONCURRENCY);
    }
  }

  return fetchLocalSimilarArtists(artistName);
}

// 3. getHomeRecommendations
export async function getHomeRecommendations(): Promise<{
  madeForYou: Song[];
  becauseYouSelected: Array<{ artist: string; tracks: Song[] }>;
  genreMixes: Song[];
}> {
  const seeds = getStoredSeedArtists().map((a) => a.name);
  const events = getStoredEvents();
  const hiddenSet = new Set(getStoredHiddenTracks().map((h) => h.toLowerCase()));
  const blocked = collectBlockedTitles();

  if (LASTFM_KEY && seeds.length > 0) {
    const recentLiked = events
      .filter((e) => e.eventType === "track_liked" || e.eventType === "play_completed")
      .slice(0, 3);

    const candidateTasks: Array<Promise<Array<{ track: string; artist: string; reason: string }>>> = [];

    seeds.slice(0, 3).forEach((artist) => {
      candidateTasks.push(
        fetchLastFm<{ toptracks?: { track?: Array<{ name: string; artist?: { name: string } }> } }>(
          "artist.getTopTracks",
          { artist, limit: 6 }
        ).then((res) =>
          (res?.toptracks?.track || []).map((t) => ({
            track: t.name,
            artist: t.artist?.name || artist,
            reason: `Because you selected ${artist}`,
          }))
        )
      );

      candidateTasks.push(
        fetchLastFm<{ similarartists?: { artist?: Array<{ name: string }> } }>(
          "artist.getSimilar",
          { artist, limit: 3 }
        ).then(async (simRes) => {
          const simNames = simRes?.similarartists?.artist?.map((a) => a.name) || [];
          const batches = await runWithConcurrency(
            simNames.map((sim) => async () => {
              const tt = await fetchLastFm<{
                toptracks?: { track?: Array<{ name: string }> };
              }>("artist.getTopTracks", { artist: sim, limit: 3 });
              return (tt?.toptracks?.track || []).map((t) => ({
                track: t.name,
                artist: sim,
                reason: `Similar to ${artist}`,
              }));
            }),
            MAX_CONCURRENCY
          );
          return batches.flat();
        })
      );
    });

    recentLiked.forEach((ev) => {
      candidateTasks.push(
        fetchLastFm<{ similartracks?: { track?: Array<{ name: string; artist?: { name: string } }> } }>(
          "track.getSimilar",
          { artist: ev.artistName, track: ev.trackName, limit: 4 }
        ).then((res) =>
          (res?.similartracks?.track || []).map((t) => ({
            track: t.name,
            artist: t.artist?.name || ev.artistName,
            reason: `Inspired by ${ev.trackName}`,
          }))
        )
      );
    });

    const rawCandidates = (await Promise.all(candidateTasks))
      .flat()
      .filter((c) => !hiddenSet.has(makeTrackKey(c.artist, c.track)));

    const seenIds = new Set<string>();
    const enriched = await runWithConcurrency(
      rawCandidates.slice(0, 30).map((c) => async () => {
        const song = await enrichTrackViaDeezer(c.track, c.artist, blocked, seenIds);
        if (song) {
          song.reason = c.reason;
          seenIds.add(song.videoId);
        }
        return song;
      }),
      MAX_CONCURRENCY
    );

    const validSongs = capMaxPerArtist(
      filterUniqueTitleTracks(
        enriched.filter((s): s is Song => !!s),
        blocked
      ),
      2
    );

    if (validSongs.length > 0) {
      const becauseYouSelected = seeds
        .slice(0, 2)
        .map((artist) => ({
          artist,
          tracks: validSongs
            .filter(
              (s) =>
                s.artist.toLowerCase().includes(artist.toLowerCase()) ||
                s.reason?.toLowerCase().includes(artist.toLowerCase())
            )
            .slice(0, 8),
        }))
        .filter((s) => s.tracks.length > 0);

      return {
        madeForYou: validSongs.slice(0, 10),
        becauseYouSelected,
        genreMixes: validSongs.slice(10, 18),
      };
    }
  }

  // Fallback to fast client JioSaavn/Deezer engine when Last.fm key is not configured
  const fallback = await fetchHomeMusicEngine({
    seedArtists: seeds,
    likedTracks: [],
    hiddenTrackKeys: Array.from(hiddenSet),
    recentTrackTitles: Array.from(blocked),
  });

  return {
    madeForYou: capMaxPerArtist(fallback.madeForYou, 2),
    becauseYouSelected: fallback.becauseYouLiked.slice(0, 2).map((g) => ({
      artist: g.artist,
      tracks: capMaxPerArtist(g.tracks, 2),
    })),
    genreMixes: fallback.madeForYou.slice(0, 6),
  };
}

// 4. getAutoplayNext
export async function getAutoplayNext(
  currentTrack: { title: string; artist: string },
  excludeNormalizedTitles: string[] = []
): Promise<Song[]> {
  const blocked = collectBlockedTitles([
    currentTrack.title,
    ...excludeNormalizedTitles,
  ]);
  const hiddenSet = new Set(getStoredHiddenTracks().map((h) => h.toLowerCase()));
  const seenIds = new Set<string>();

  if (LASTFM_KEY) {
    const sim = await fetchLastFm<{
      similartracks?: { track?: Array<{ name: string; artist?: { name: string } }> };
    }>("track.getSimilar", {
      artist: currentTrack.artist,
      track: currentTrack.title,
      limit: 10,
    });

    const candidates = (sim?.similartracks?.track || []).filter(
      (t) =>
        !hiddenSet.has(makeTrackKey(t.artist?.name || "", t.name)) &&
        !blocked.has(normalizeTitle(t.name))
    );

    const enriched = await runWithConcurrency(
      candidates.slice(0, 10).map((t) => async () => {
        const song = await enrichTrackViaDeezer(
          t.name,
          t.artist?.name || currentTrack.artist,
          blocked,
          seenIds
        );
        if (song) seenIds.add(song.videoId);
        return song;
      }),
      MAX_CONCURRENCY
    );

    const cleaned = capMaxPerArtist(
      filterUniqueTitleTracks(
        enriched.filter((s): s is Song => !!s),
        blocked
      ),
      2
    );
    if (cleaned.length > 0) return cleaned.slice(0, 5);
  }

  const jioSongs = await jioSearchSongs(`${currentTrack.artist} songs`, 12).catch(() => []);
  return capMaxPerArtist(filterUniqueTitleTracks(jioSongs, blocked), 2).slice(0, 5);
}

// 5. getPlaylistRecommendations
export async function getPlaylistRecommendations(
  playlistTracks: Array<{ title: string; artist: string }>
): Promise<Song[]> {
  const blocked = collectBlockedTitles(playlistTracks.map((t) => t.title));
  const seed = playlistTracks[0];
  if (!seed) return [];

  if (LASTFM_KEY) {
    const sim = await fetchLastFm<{
      similartracks?: { track?: Array<{ name: string; artist?: { name: string } }> };
    }>("track.getSimilar", { artist: seed.artist, track: seed.title, limit: 10 });

    const seenIds = new Set<string>();
    const enriched = await runWithConcurrency(
      (sim?.similartracks?.track || []).slice(0, 8).map((t) => async () =>
        enrichTrackViaDeezer(t.name, t.artist?.name || seed.artist, blocked, seenIds)
      ),
      MAX_CONCURRENCY
    );

    const cleaned = capMaxPerArtist(
      filterUniqueTitleTracks(
        enriched.filter((s): s is Song => !!s),
        blocked
      ),
      2
    );
    if (cleaned.length > 0) return cleaned.slice(0, 5);
  }

  const jioSongs = await jioSearchSongs(`${seed.artist} songs`, 12).catch(() => []);
  return capMaxPerArtist(filterUniqueTitleTracks(jioSongs, blocked), 2).slice(0, 5);
}
