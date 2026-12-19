import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";
const DEEZER_BASE = "https://api.deezer.com";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

// ---------------------------------------------------------------------------
// 1. Strict Title Normalization & Anti-Duplicate Utilities (Mandatory Rules)
// ---------------------------------------------------------------------------

const TRAILING_VERSION_REGEX =
  /\b(remix|reverb|slowed|sped up|lofi|lo fi|acoustic|unplugged|instrumental|karaoke|cover|live|version|radio edit|extended|8d|official audio|official video|lyric video|lyrical)\b/gi;

export function normalizeTitle(title: string): string {
  if (!title) return "";
  return title
    .toLowerCase()
    .trim()
    // Strip everything inside (...) or [...]
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    // Strip suffixes after -, |, or /
    .replace(/\s*[-|/].*$/, "")
    // Remove all punctuation
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    // Strip trailing version keywords
    .replace(TRAILING_VERSION_REGEX, " ")
    // Collapse multiple spaces into one
    .replace(/\s+/g, " ")
    .trim();
}

function makeTrackKey(artist: string, title: string): string {
  return `${artist.toLowerCase().trim()}::${normalizeTitle(title)}`;
}

// ---------------------------------------------------------------------------
// 2. Supabase Cache Layer (24h TTL in api_cache)
// ---------------------------------------------------------------------------

function getSupabaseAdmin() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}

async function withApiCache<T>(
  cacheKey: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const admin = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  if (admin) {
    try {
      const { data } = await admin
        .from("api_cache")
        .select("payload, expires_at")
        .eq("cache_key", cacheKey)
        .maybeSingle();

      if (data && data.expires_at > nowIso && data.payload) {
        return data.payload as T;
      }
    } catch {
      // Cache read non-fatal
    }
  }

  const fresh = await fetcher();

  if (admin && fresh !== null && fresh !== undefined) {
    try {
      const expiresAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();
      await admin.from("api_cache").upsert(
        {
          cache_key: cacheKey,
          payload: fresh,
          expires_at: expiresAt,
        },
        { onConflict: "cache_key" }
      );
    } catch {
      // Cache write non-fatal
    }
  }

  return fresh;
}

// ---------------------------------------------------------------------------
// 3. Last.fm & Deezer API Helpers
// ---------------------------------------------------------------------------

async function fetchLastFm(params: Record<string, string>) {
  const apiKey = Deno.env.get("LASTFM_API_KEY");
  if (!apiKey) {
    throw new Error("LASTFM_API_KEY secret is not configured");
  }
  const search = new URLSearchParams({
    ...params,
    api_key: apiKey,
    format: "json",
  });
  const cacheKey = `lastfm:${params.method}:${search.toString().replace(apiKey, "KEY")}`;
  return withApiCache(cacheKey, async () => {
    const res = await fetch(`${LASTFM_BASE}?${search.toString()}`);
    if (!res.ok) {
      throw new Error(`Last.fm error: ${res.status}`);
    }
    return res.json();
  });
}

interface DeezerArtistResult {
  id: number;
  name: string;
  picture_medium?: string;
  picture_big?: string;
}

async function fetchDeezerArtist(artistName: string): Promise<DeezerArtistResult | null> {
  const key = `deezer:artist:${artistName.toLowerCase().trim()}`;
  return withApiCache(key, async () => {
    const url = `${DEEZER_BASE}/search/artist?q=${encodeURIComponent(artistName)}&limit=1`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const first = json?.data?.[0];
    if (!first) return null;
    return {
      id: first.id,
      name: first.name,
      picture_medium: first.picture_medium,
      picture_big: first.picture_big,
    };
  });
}

interface EnrichedTrack {
  deezer_id: string;
  track_name: string;
  artist_name: string;
  album_art: string;
  preview_url: string;
  duration: number;
  match_score: number;
  reason?: string;
}

async function fetchDeezerTrack(
  artist: string,
  track: string
): Promise<Omit<EnrichedTrack, "match_score" | "reason"> | null> {
  const cleanArtist = artist.trim();
  const cleanTrack = track.trim();
  const key = `deezer:track:${cleanArtist.toLowerCase()}::${normalizeTitle(cleanTrack)}`;

  return withApiCache(key, async () => {
    const strictQuery = `artist:"${cleanArtist}" track:"${cleanTrack}"`;
    let res = await fetch(
      `${DEEZER_BASE}/search?q=${encodeURIComponent(strictQuery)}&limit=1`
    );
    let json = res.ok ? await res.json() : null;
    let first = json?.data?.[0];

    // Fallback loose search if strict quoted search yields nothing
    if (!first) {
      const looseQuery = `${cleanArtist} ${cleanTrack}`;
      res = await fetch(
        `${DEEZER_BASE}/search?q=${encodeURIComponent(looseQuery)}&limit=1`
      );
      json = res.ok ? await res.json() : null;
      first = json?.data?.[0];
    }

    if (!first || !first.preview) return null;

    return {
      deezer_id: String(first.id),
      track_name: first.title || cleanTrack,
      artist_name: first.artist?.name || cleanArtist,
      album_art: first.album?.cover_medium || first.album?.cover_big || "",
      preview_url: first.preview,
      duration: Number(first.duration) || 30,
    };
  });
}

async function enrichArtistsWithDeezer(names: string[]) {
  const uniqueNames = Array.from(new Set(names.filter(Boolean)));
  const settled = await Promise.allSettled(
    uniqueNames.map(async (name) => {
      const dz = await fetchDeezerArtist(name);
      return {
        artist_name: dz?.name || name,
        artist_image: dz?.picture_big || dz?.picture_medium || "",
      };
    })
  );
  return settled
    .filter((r): r is PromiseFulfilledResult<{ artist_name: string; artist_image: string }> => r.status === "fulfilled")
    .map((r) => r.value);
}

// ---------------------------------------------------------------------------
// 4. Candidate Enrichment & Anti-Duplicate Filtering Pipeline
// ---------------------------------------------------------------------------

interface CandidateInput {
  track: string;
  artist: string;
  matchScore: number;
  reason?: string;
}

async function enrichAndFilterCandidates(
  candidates: CandidateInput[],
  blockedNormalizedTitles: Set<string>,
  hiddenTrackKeys: Set<string>,
  seenDeezerIds: Set<string>,
  maxTracks: number,
  maxPerArtist = 2
): Promise<EnrichedTrack[]> {
  // Pre-filter before making Deezer calls
  const preFiltered: CandidateInput[] = [];
  const preSeenTitles = new Set<string>();

  for (const c of candidates) {
    const norm = normalizeTitle(c.track);
    const key = makeTrackKey(c.artist, c.track);
    if (!norm) continue;
    if (blockedNormalizedTitles.has(norm)) continue;
    if (hiddenTrackKeys.has(key)) continue;
    if (preSeenTitles.has(norm)) continue;
    preSeenTitles.add(norm);
    preFiltered.push(c);
  }

  // Enrich in parallel via Deezer
  const settled = await Promise.allSettled(
    preFiltered.slice(0, maxTracks * 3).map(async (c) => {
      const dz = await fetchDeezerTrack(c.artist, c.track);
      if (!dz || !dz.preview_url) return null;
      return {
        ...dz,
        match_score: c.matchScore,
        reason: c.reason,
      } as EnrichedTrack;
    })
  );

  const artistCounts = new Map<string, number>();
  const accepted: EnrichedTrack[] = [];

  for (const res of settled) {
    if (res.status !== "fulfilled" || !res.value) continue;
    const item = res.value;

    // Post-Deezer verification checks (Rule 3)
    const norm = normalizeTitle(item.track_name);
    const key = makeTrackKey(item.artist_name, item.track_name);

    if (!norm || blockedNormalizedTitles.has(norm)) continue;
    if (hiddenTrackKeys.has(key)) continue;
    if (seenDeezerIds.has(item.deezer_id)) continue;

    const artistLower = item.artist_name.toLowerCase().trim();
    const count = artistCounts.get(artistLower) || 0;
    if (count >= maxPerArtist) continue;

    // Commit to exclusion sets so later tracks/shelves can't duplicate this title
    blockedNormalizedTitles.add(norm);
    seenDeezerIds.add(item.deezer_id);
    artistCounts.set(artistLower, count + 1);
    accepted.push(item);

    if (accepted.length >= maxTracks) break;
  }

  return accepted;
}

// ---------------------------------------------------------------------------
// 5. Edge Function Action Handlers
// ---------------------------------------------------------------------------

async function handleSearchArtists(payload: { query?: string; limit?: number }) {
  const query = (payload.query || "").trim();
  const limit = Math.min(24, Number(payload.limit) || 18);

  if (!query) {
    return handleTopArtistsByGenre({ genre: "All", limit });
  }

  const data = await fetchLastFm({
    method: "artist.search",
    artist: query,
    limit: String(limit),
  });
  const list = data?.results?.artistmatches?.artist || [];
  const names = (Array.isArray(list) ? list : [list]).map((a: any) => a?.name).filter(Boolean);
  return { artists: await enrichArtistsWithDeezer(names) };
}

async function handleTopArtistsByGenre(payload: { genre?: string; limit?: number }) {
  const genre = (payload.genre || "All").trim();
  const limit = Math.min(30, Number(payload.limit) || 18);

  let names: string[] = [];
  if (!genre || genre.toLowerCase() === "all") {
    const data = await fetchLastFm({
      method: "chart.getTopArtists",
      limit: String(limit),
    });
    const list = data?.artists?.artist || [];
    names = (Array.isArray(list) ? list : [list]).map((a: any) => a?.name).filter(Boolean);
  } else {
    const data = await fetchLastFm({
      method: "tag.getTopArtists",
      tag: genre.toLowerCase(),
      limit: String(limit),
    });
    const list = data?.topartists?.artist || [];
    names = (Array.isArray(list) ? list : [list]).map((a: any) => a?.name).filter(Boolean);
  }

  return { artists: await enrichArtistsWithDeezer(names) };
}

async function handleGetSimilarArtists(payload: { artist?: string; limit?: number }) {
  const artist = (payload.artist || "").trim();
  if (!artist) return { artists: [] };

  const limit = Math.min(10, Number(payload.limit) || 6);
  const data = await fetchLastFm({
    method: "artist.getSimilar",
    artist,
    limit: String(limit),
  });
  const list = data?.similarartists?.artist || [];
  const names = (Array.isArray(list) ? list : [list]).map((a: any) => a?.name).filter(Boolean);
  return { artists: await enrichArtistsWithDeezer(names) };
}

async function getArtistTopTrackCandidates(artist: string, baseScore: number, reason: string): Promise<CandidateInput[]> {
  try {
    const data = await fetchLastFm({
      method: "artist.getTopTracks",
      artist,
      limit: "8",
    });
    const list = data?.toptracks?.track || [];
    return (Array.isArray(list) ? list : [list])
      .filter((t: any) => t?.name)
      .map((t: any, idx: number) => ({
        track: String(t.name),
        artist: String(t.artist?.name || artist),
        matchScore: baseScore - idx * 0.05,
        reason,
      }));
  } catch {
    return [];
  }
}

async function handleHomeRecommendations(payload: {
  seedArtists?: string[];
  likedTracks?: Array<{ track: string; artist: string }>;
  hiddenTrackKeys?: string[];
  recentTrackTitles?: string[];
}) {
  const seedArtists = (payload.seedArtists || []).filter(Boolean);
  const likedTracks = payload.likedTracks || [];

  const blockedNormalizedTitles = new Set<string>(
    (payload.recentTrackTitles || []).map(normalizeTitle).filter(Boolean)
  );
  const hiddenTrackKeys = new Set<string>(
    (payload.hiddenTrackKeys || []).map((k) => k.toLowerCase().trim()).filter(Boolean)
  );
  const seenDeezerIds = new Set<string>();

  const effectiveSeeds =
    seedArtists.length > 0 ? seedArtists : ["Arijit Singh", "The Weeknd", "Karan Aujla"];

  // 1. Candidate generation in parallel
  const similarArtistPromises = effectiveSeeds.slice(0, 4).map((artist) =>
    fetchLastFm({ method: "artist.getSimilar", artist, limit: "5" })
      .then((res) => {
        const arr = res?.similarartists?.artist || [];
        return (Array.isArray(arr) ? arr : [arr]).map((a: any) => ({
          name: String(a?.name || ""),
          match: Number(a?.match) || 0.5,
          seed: artist,
        }));
      })
      .catch(() => [])
  );

  const similarTrackPromises = likedTracks.slice(0, 4).map((lt) =>
    fetchLastFm({
      method: "track.getSimilar",
      artist: lt.artist,
      track: lt.track,
      limit: "6",
    })
      .then((res) => {
        const arr = res?.similartracks?.track || [];
        return (Array.isArray(arr) ? arr : [arr])
          .filter((t: any) => t?.name && t?.artist?.name)
          .map((t: any) => ({
            track: String(t.name),
            artist: String(t.artist.name),
            matchScore: (Number(t.match) || 0.6) + 0.5,
            reason: `Similar to ${lt.track}`,
          }));
      })
      .catch(() => [])
  );

  const [similarArtistGroups, similarTrackGroups] = await Promise.all([
    Promise.all(similarArtistPromises),
    Promise.all(similarTrackPromises),
  ]);

  // Fetch top tracks for similar artists
  const similarTopTrackCandidates = await Promise.all(
    similarArtistGroups
      .flat()
      .filter((a) => a.name)
      .slice(0, 10)
      .map((a) =>
        getArtistTopTrackCandidates(a.name, a.match + 0.4, `Similar to ${a.seed}`)
      )
  );

  const madeForYouCandidates: CandidateInput[] = [
    ...similarTrackGroups.flat(),
    ...similarTopTrackCandidates.flat(),
  ].sort((a, b) => b.matchScore - a.matchScore);

  const madeForYou = await enrichAndFilterCandidates(
    madeForYouCandidates,
    blockedNormalizedTitles,
    hiddenTrackKeys,
    seenDeezerIds,
    10,
    2
  );

  // 2. "Because You Selected [Artist Name]" shelves (grouped by 2 seed artists)
  const becauseYouLiked: Array<{ artist: string; tracks: EnrichedTrack[] }> = [];
  for (const seedArtist of effectiveSeeds.slice(0, 2)) {
    const simGroup = similarArtistGroups.find((g) => g.some((x) => x.seed === seedArtist)) || [];
    const relatedNames = simGroup.map((x) => x.name).filter(Boolean).slice(0, 3);
    const shelfCandidates = (
      await Promise.all([
        getArtistTopTrackCandidates(seedArtist, 1.2, `Selected artist: ${seedArtist}`),
        ...relatedNames.map((r) =>
          getArtistTopTrackCandidates(r, 0.9, `Because you selected ${seedArtist}`)
        ),
      ])
    ).flat();

    const shelfTracks = await enrichAndFilterCandidates(
      shelfCandidates,
      blockedNormalizedTitles,
      hiddenTrackKeys,
      seenDeezerIds,
      10,
      2
    );

    if (shelfTracks.length > 0) {
      becauseYouLiked.push({ artist: seedArtist, tracks: shelfTracks });
    }
  }

  // 3. Genre Mixes
  const genreCandidates: Array<{ genre: string; tracks: EnrichedTrack[] }> = [];
  for (const tag of ["pop", "hip-hop"]) {
    try {
      const tagRes = await fetchLastFm({
        method: "tag.getTopTracks",
        tag,
        limit: "12",
      });
      const arr = tagRes?.tracks?.track || [];
      const candidates: CandidateInput[] = (Array.isArray(arr) ? arr : [arr])
        .filter((t: any) => t?.name && t?.artist?.name)
        .map((t: any, idx: number) => ({
          track: String(t.name),
          artist: String(t.artist.name),
          matchScore: 1 - idx * 0.05,
          reason: `${tag.toUpperCase()} Mix`,
        }));
      const tracks = await enrichAndFilterCandidates(
        candidates,
        blockedNormalizedTitles,
        hiddenTrackKeys,
        seenDeezerIds,
        8,
        2
      );
      if (tracks.length > 0) {
        genreCandidates.push({ genre: tag === "pop" ? "Pop Mix" : "Hip-Hop Mix", tracks });
      }
    } catch {
      // Non-fatal
    }
  }

  return {
    madeForYou,
    becauseYouLiked,
    genreMixes: genreCandidates,
  };
}

async function handleAutoplayNext(payload: {
  currentTrack?: { track: string; artist: string };
  excludeNormalizedTitles?: string[];
  hiddenTrackKeys?: string[];
}) {
  const current = payload.currentTrack;
  if (!current?.track || !current?.artist) return { tracks: [] };

  const blockedNormalizedTitles = new Set<string>(
    [current.track, ...(payload.excludeNormalizedTitles || [])]
      .map(normalizeTitle)
      .filter(Boolean)
  );
  const hiddenTrackKeys = new Set<string>(
    (payload.hiddenTrackKeys || []).map((k) => k.toLowerCase().trim()).filter(Boolean)
  );
  const seenDeezerIds = new Set<string>();

  const [simTracksRes, simArtistsRes] = await Promise.all([
    fetchLastFm({
      method: "track.getSimilar",
      artist: current.artist,
      track: current.track,
      limit: "12",
    }).catch(() => null),
    fetchLastFm({
      method: "artist.getSimilar",
      artist: current.artist,
      limit: "5",
    }).catch(() => null),
  ]);

  const trackList = simTracksRes?.similartracks?.track || [];
  const trackCandidates: CandidateInput[] = (Array.isArray(trackList) ? trackList : [trackList])
    .filter((t: any) => t?.name && t?.artist?.name)
    .map((t: any) => ({
      track: String(t.name),
      artist: String(t.artist.name),
      matchScore: Number(t.match) || 0.7,
      reason: `Up next after ${current.track}`,
    }));

  const artistList = simArtistsRes?.similarartists?.artist || [];
  const simArtistNames = (Array.isArray(artistList) ? artistList : [artistList])
    .map((a: any) => String(a?.name || ""))
    .filter(Boolean)
    .slice(0, 3);

  const artistTopCandidates = (
    await Promise.all(
      simArtistNames.map((a) =>
        getArtistTopTrackCandidates(a, 0.55, `Similar artist to ${current.artist}`)
      )
    )
  ).flat();

  const tracks = await enrichAndFilterCandidates(
    [...trackCandidates, ...artistTopCandidates],
    blockedNormalizedTitles,
    hiddenTrackKeys,
    seenDeezerIds,
    5,
    2
  );

  return { tracks };
}

async function handlePlaylistRecommendations(payload: {
  tracks?: Array<{ track: string; artist: string }>;
  excludeNormalizedTitles?: string[];
}) {
  const tracks = payload.tracks || [];
  if (tracks.length === 0) return { tracks: [] };

  const blockedNormalizedTitles = new Set<string>(
    [
      ...tracks.map((t) => t.track),
      ...(payload.excludeNormalizedTitles || []),
    ]
      .map(normalizeTitle)
      .filter(Boolean)
  );
  const hiddenTrackKeys = new Set<string>();
  const seenDeezerIds = new Set<string>();

  const simResults = await Promise.all(
    tracks.slice(0, 4).map((t) =>
      fetchLastFm({
        method: "track.getSimilar",
        artist: t.artist,
        track: t.track,
        limit: "6",
      })
        .then((res) => {
          const arr = res?.similartracks?.track || [];
          return (Array.isArray(arr) ? arr : [arr])
            .filter((x: any) => x?.name && x?.artist?.name)
            .map((x: any) => ({
              track: String(x.name),
              artist: String(x.artist.name),
              matchScore: Number(x.match) || 0.6,
              reason: `Fits with ${t.track}`,
            }));
        })
        .catch(() => [])
    )
  );

  const flatCandidates = simResults.flat().sort((a, b) => b.matchScore - a.matchScore);
  const recommendations = await enrichAndFilterCandidates(
    flatCandidates,
    blockedNormalizedTitles,
    hiddenTrackKeys,
    seenDeezerIds,
    5,
    2
  );

  return { tracks: recommendations };
}

// ---------------------------------------------------------------------------
// 6. Main Deno HTTP Handler
// ---------------------------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed" }),
      { status: 405, headers: corsHeaders }
    );
  }

  try {
    const body = await req.json();
    const action = body?.action;
    const payload = body?.payload || {};

    let result: unknown;
    switch (action) {
      case "search_artists":
        result = await handleSearchArtists(payload);
        break;
      case "top_artists_by_genre":
        result = await handleTopArtistsByGenre(payload);
        break;
      case "get_similar_artists":
        result = await handleGetSimilarArtists(payload);
        break;
      case "get_home_recommendations":
        result = await handleHomeRecommendations(payload);
        break;
      case "get_autoplay_next":
        result = await handleAutoplayNext(payload);
        break;
      case "get_playlist_recommendations":
        result = await handlePlaylistRecommendations(payload);
        break;
      default:
        return new Response(
          JSON.stringify({ error: `Unknown action: ${String(action)}` }),
          { status: 400, headers: corsHeaders }
        );
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: corsHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: corsHeaders }
    );
  }
});
