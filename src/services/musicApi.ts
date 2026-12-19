/**
 * musicApi.ts
 * -----------
 * Complete zero-backend recommendation & metadata engine:
 *  - Last.fm REST API (VITE_LASTFM_API_KEY)
 *  - Promise-based Deezer JSONP client (5s timeout, HTTPS cover_big, bpm, 30s previews)
 *  - JioSaavn full-stream enrichment so tracks play seamlessly in full length
 *  - Guardrail A: Strict Cross-Artist Title Normalization & Anti-Duplicate Filter
 *  - Guardrail B: Session-Aware Genre & Mood Continuity (Hard Vibe Lock for Ghazal & Qawwali)
 */

import type { Song } from "../store/usePlayerStore";
import type { VibeCluster } from "../types/music";
import {
  FALLBACK_ARTISTS,
  FALLBACK_TRACKS,
  VIBE_CLUSTER_TAGS,
  getFallbackTracksByCluster,
} from "../data/fallbackCatalog";
import {
  buildBlockedTitleSet,
  filterUniqueTitleTracks,
  makeTrackKey,
  normalizeTitle,
} from "../utils/normalizeTitle";
import {
  getApiCache,
  getStoredHiddenTracks,
  setApiCache,
} from "../utils/storage";
import {
  getDeezerTrackById,
  searchDeezerArtist,
  searchDeezerTracks,
  type DeezerTrackResult,
} from "../utils/deezerJsonp";
import { searchSongs as jioSearchSongs } from "../lib/jiosaavn";
import { getProfileForArtist } from "../utils/smartRecommendations";

const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";
const LASTFM_KEY = (import.meta.env.VITE_LASTFM_API_KEY || "").trim();
const MAX_CONCURRENCY = 4;

function ensureHttps(url?: string): string {
  if (!url) return "";
  return url.replace(/^http:\/\//i, "https://");
}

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

export async function callLastFm<T = unknown>(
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

  const cacheKey = `musicapi_lfm:${method}:${qs}`;
  const cached = getApiCache<T>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`${LASTFM_BASE}?${qs}`);
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    setApiCache(cacheKey, data);
    return data;
  } catch {
    return null;
  }
}

export function classifyTagsToCluster(tags: string[]): VibeCluster | null {
  if (!tags || tags.length === 0) return null;
  const lowerTags = tags.map((t) => t.toLowerCase().trim());

  const hasTag = (list: string[]) =>
    lowerTags.some((tag) => list.some((needle) => tag.includes(needle)));

  if (hasTag(VIBE_CLUSTER_TAGS.ghazal_qawwali)) return "ghazal_qawwali";
  if (hasTag(VIBE_CLUSTER_TAGS.punjabi_urban)) return "punjabi_urban";
  if (hasTag(VIBE_CLUSTER_TAGS.pop_indie)) return "pop_indie";
  return null;
}

const GHAZAL_ARTIST_KEYWORDS = [
  "nusrat",
  "rahat",
  "jagjit",
  "ghulam ali",
  "pankaj udhas",
  "mehdi hassan",
  "abida parveen",
  "farida khanum",
  "hariharan",
  "bhupinder",
  "chitra singh",
  "talat aziz",
  "anup jalota",
  "begum akhtar",
  "sabri",
  "wadali",
  "kavita seth",
  "rekha bhardwaj",
  "ustad",
  "qawwali",
];

const GHAZAL_TITLE_KEYWORDS = [
  "ghazal",
  "qawwali",
  "maikhana",
  "kise chahe",
  "dillagi",
  "hoshwalon",
  "chupke",
  "ranjish",
  "afreen",
  "rashke qamar",
  "sufi",
  "ishq",
  "shayar",
  "shayari",
  "mehfil",
  "yaad",
];

/**
 * Guardrail B: Detects the active Vibe Cluster for a playing track using:
 *  1) Last.fm track.getTopTags / artist.getTopTags (cached 24h)
 *  2) Built-in Fallback Catalog metadata
 *  3) Local sound profile & Ghazal/Qawwali heuristics
 */
export async function detectVibeCluster(track: {
  title: string;
  artist: string;
  album?: string;
}): Promise<VibeCluster> {
  const titleLower = (track.title || "").toLowerCase();
  const artistLower = (track.artist || "").toLowerCase();

  // 1. Check built-in fallback catalog first (0ms)
  const normTrack = normalizeTitle(track.title);
  const catalogMatch = FALLBACK_TRACKS.find(
    (t) =>
      normalizeTitle(t.title) === normTrack ||
      artistLower.includes(t.artist.toLowerCase())
  );
  if (catalogMatch?.cluster) return catalogMatch.cluster;

  const fallbackArtist = FALLBACK_ARTISTS.find((a) =>
    artistLower.includes(a.name.toLowerCase())
  );
  if (fallbackArtist?.cluster) return fallbackArtist.cluster;

  // 2. Ghazal / Qawwali heuristics
  if (
    GHAZAL_ARTIST_KEYWORDS.some((kw) => artistLower.includes(kw)) ||
    GHAZAL_TITLE_KEYWORDS.some((kw) => titleLower.includes(kw))
  ) {
    return "ghazal_qawwali";
  }

  // 3. Last.fm tags if API key is configured
  if (LASTFM_KEY) {
    const primaryArtist = track.artist.split(",")[0].trim();
    const trackTagsRes = await callLastFm<{
      toptags?: { tag?: Array<{ name: string }> };
    }>("track.getTopTags", { artist: primaryArtist, track: track.title });
    const trackTags =
      trackTagsRes?.toptags?.tag?.map((t) => t.name).filter(Boolean) || [];
    const fromTrack = classifyTagsToCluster(trackTags);
    if (fromTrack) return fromTrack;

    const artistTagsRes = await callLastFm<{
      toptags?: { tag?: Array<{ name: string }> };
    }>("artist.getTopTags", { artist: primaryArtist });
    const artistTags =
      artistTagsRes?.toptags?.tag?.map((t) => t.name).filter(Boolean) || [];
    const fromArtist = classifyTagsToCluster(artistTags);
    if (fromArtist) return fromArtist;
  }

  // 4. Local sound profile lookup
  const prof = getProfileForArtist(track.artist);
  if (prof) {
    const fromProf = classifyTagsToCluster([
      prof.language,
      ...prof.genres,
      ...prof.mood,
    ]);
    if (fromProf) return fromProf;
  }

  return "pop_indie";
}

function songMatchesPunjabiUrban(song: { title: string; artist: string }): boolean {
  const artistLower = (song.artist || "").toLowerCase();
  const prof = getProfileForArtist(song.artist);
  if (prof) {
    const cluster = classifyTagsToCluster([prof.language, ...prof.genres]);
    if (cluster === "punjabi_urban") return true;
  }
  return FALLBACK_ARTISTS.some(
    (a) => a.cluster === "punjabi_urban" && artistLower.includes(a.name.toLowerCase())
  );
}

/**
 * Fetches Deezer JSONP enrichment + checks BPM when filtering Ghazal & Qawwali tracks.
 */
async function enrichTrackStrict(
  trackName: string,
  artistName: string,
  blocked: Set<string>,
  seenIds: Set<string>,
  activeCluster: VibeCluster,
  reason: string
): Promise<Song | null> {
  if (normalizeTitle(trackName) === "" || blocked.has(normalizeTitle(trackName))) {
    return null;
  }

  // Exclude punjabi_urban artists strictly when locked to ghazal_qawwali
  if (
    activeCluster === "ghazal_qawwali" &&
    songMatchesPunjabiUrban({ title: trackName, artist: artistName })
  ) {
    return null;
  }

  const cacheKey = `musicapi_dz_track:${artistName.toLowerCase()}::${normalizeTitle(trackName)}`;
  let dz = getApiCache<DeezerTrackResult & { bpm?: number }>(cacheKey);

  if (!dz) {
    const exact = await searchDeezerTracks(
      `artist:"${artistName}" track:"${trackName}"`,
      2
    );
    const list =
      exact.length > 0
        ? exact
        : await searchDeezerTracks(`${artistName} ${trackName}`, 2);
    const picked = list.find((t) => !!t.preview) || list[0] || null;
    if (picked) {
      let bpm = (picked as DeezerTrackResult & { bpm?: number }).bpm;
      if (activeCluster === "ghazal_qawwali" && (!bpm || bpm <= 0)) {
        const detail = await getDeezerTrackById(picked.id);
        if (detail?.bpm) bpm = detail.bpm;
      }
      dz = { ...picked, bpm };
      setApiCache(cacheKey, dz);
    }
  }

  // Resolve full JioSaavn stream when available for full-length listening, falling back to Deezer preview
  let jioMatch: Song | null = null;
  try {
    const jio = await jioSearchSongs(`${trackName} ${artistName}`, 3);
    jioMatch =
      jio.find((s) => !blocked.has(normalizeTitle(s.title))) || null;
  } catch {
    /* ignore */
  }

  if (dz) {
    if (blocked.has(normalizeTitle(dz.title))) return null;
    // Reject tracks with Deezer bpm > 115 during ghazal_qawwali Vibe Lock
    if (activeCluster === "ghazal_qawwali" && dz.bpm && dz.bpm > 115) {
      return null;
    }
  }

  const candidate = jioMatch
    ? {
        ...jioMatch,
        thumbnail: ensureHttps(
          dz?.album?.cover_big || dz?.album?.cover_medium || jioMatch.thumbnail
        ),
        previewUrl: dz?.preview ? ensureHttps(dz.preview) : jioMatch.previewUrl,
        reason,
      }
    : dz && dz.preview
      ? ({
          videoId: `deezer-${dz.id}`,
          title: dz.title,
          artist: dz.artist?.name || artistName,
          duration: dz.duration
            ? `${Math.floor(dz.duration / 60)}:${String(dz.duration % 60).padStart(2, "0")}`
            : "0:30",
          thumbnail: ensureHttps(dz.album?.cover_big || dz.album?.cover_medium),
          previewUrl: ensureHttps(dz.preview),
          streamUrl: ensureHttps(dz.preview),
          provider: "deezer",
          album: dz.album?.title || "",
          reason,
        } as Song)
      : null;

  if (!candidate) return null;
  if (
    blocked.has(normalizeTitle(candidate.title)) ||
    seenIds.has(candidate.videoId)
  ) {
    return null;
  }
  if (
    activeCluster === "ghazal_qawwali" &&
    songMatchesPunjabiUrban({ title: candidate.title, artist: candidate.artist })
  ) {
    return null;
  }

  seenIds.add(candidate.videoId);
  return candidate;
}

/**
 * Guardrail B: Session-Aware Autoplay Engine with 3-tier Ghazal/Qawwali fallback
 * and hard cross-artist normalized-title & cluster isolation.
 */
export async function getSessionLockedAutoplay(params: {
  currentTrack: { title: string; artist: string; album?: string };
  excludeNormalizedTitles: string[];
  existingIds?: string[];
}): Promise<{ cluster: VibeCluster; tracks: Song[] }> {
  const cluster = await detectVibeCluster(params.currentTrack);
  const hiddenSet = new Set(getStoredHiddenTracks().map((h) => h.toLowerCase()));
  const blocked = buildBlockedTitleSet([
    params.currentTrack.title,
    ...params.excludeNormalizedTitles,
    ...Array.from(hiddenSet),
  ]);
  const seenIds = new Set<string>(params.existingIds || []);
  const primaryArtist = params.currentTrack.artist.split(",")[0].trim();

  const rawPool: Array<{ track: string; artist: string; reason: string }> = [];

  if (LASTFM_KEY) {
    // Tier 1: track.getSimilar
    const simTracksRes = await callLastFm<{
      similartracks?: { track?: Array<{ name: string; artist?: { name: string } }> };
    }>("track.getSimilar", {
      artist: primaryArtist,
      track: params.currentTrack.title,
      limit: 10,
    });
    (simTracksRes?.similartracks?.track || []).forEach((t) => {
      rawPool.push({
        track: t.name,
        artist: t.artist?.name || primaryArtist,
        reason: `Similar to ${params.currentTrack.title}`,
      });
    });

    // Tier 2: artist.getSimilar -> artist.getTopTracks (when < 5)
    if (rawPool.length < 5) {
      const simArtistsRes = await callLastFm<{
        similarartists?: { artist?: Array<{ name: string }> };
      }>("artist.getSimilar", { artist: primaryArtist, limit: 4 });
      const simArtists =
        simArtistsRes?.similarartists?.artist?.map((a) => a.name) || [];

      const topTrackBatches = await runWithConcurrency(
        [primaryArtist, ...simArtists].slice(0, 4).map((art) => async () => {
          const tt = await callLastFm<{
            toptracks?: { track?: Array<{ name: string }> };
          }>("artist.getTopTracks", { artist: art, limit: 4 });
          return (tt?.toptracks?.track || []).map((t) => ({
            track: t.name,
            artist: art,
            reason: `${art} • Vibe Lock`,
          }));
        }),
        MAX_CONCURRENCY
      );
      rawPool.push(...topTrackBatches.flat());
    }

    // Tier 3 (specifically enforced for ghazal_qawwali): tag.getTopTracks
    if (rawPool.length < 5 && cluster === "ghazal_qawwali") {
      const [ghazalTags, qawwaliTags] = await Promise.all([
        callLastFm<{
          tracks?: { track?: Array<{ name: string; artist?: { name: string } }> };
        }>("tag.getTopTracks", { tag: "ghazal", limit: 8 }),
        callLastFm<{
          tracks?: { track?: Array<{ name: string; artist?: { name: string } }> };
        }>("tag.getTopTracks", { tag: "qawwali", limit: 8 }),
      ]);
      [
        ...(ghazalTags?.tracks?.track || []),
        ...(qawwaliTags?.tracks?.track || []),
      ].forEach((t) => {
        rawPool.push({
          track: t.name,
          artist: t.artist?.name || "Classical Maestro",
          reason: "Ghazal & Qawwali session continuity",
        });
      });
    }
  }

  // Built-in Cluster Catalog Fallback (guarantees zero unrelated seed bleed even offline / no API key)
  const clusterFallback = getFallbackTracksByCluster(cluster);
  clusterFallback.forEach((ft) => {
    rawPool.push({
      track: ft.title,
      artist: ft.artist,
      reason: ft.reason || "Session Vibe Match",
    });
  });

  // Also search JioSaavn for same artist / cluster artists without ever pulling unrelated seeds
  const filteredPool = rawPool.filter(
    (item) =>
      !hiddenSet.has(makeTrackKey(item.artist, item.track)) &&
      !blocked.has(normalizeTitle(item.track)) &&
      !(cluster === "ghazal_qawwali" && songMatchesPunjabiUrban({ title: item.track, artist: item.artist }))
  );

  const enriched = await runWithConcurrency(
    filteredPool.slice(0, 16).map((item) => () =>
      enrichTrackStrict(
        item.track,
        item.artist,
        blocked,
        seenIds,
        cluster,
        item.reason
      )
    ),
    MAX_CONCURRENCY
  );

  const valid = filterUniqueTitleTracks(
    enriched.filter((s): s is Song => !!s),
    blocked
  );

  return {
    cluster,
    tracks: valid.slice(0, 6),
  };
}

export async function getDeezerArtistPhoto(artistName: string): Promise<string> {
  const found = await searchDeezerArtist(artistName, 3);
  const qLower = artistName.trim().toLowerCase();
  const exact = found.find((a) => a.name.trim().toLowerCase() === qLower) || found[0];
  return ensureHttps(exact?.picture_big || exact?.picture_medium || exact?.picture);
}
