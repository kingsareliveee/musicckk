import { searchSongs } from "../lib/jiosaavn";
import type { Song } from "../store/usePlayerStore";
import { searchDeezerTracks } from "../utils/deezerJsonp";
import { normalizeTitle } from "../utils/trackNormalization";

export interface SpotifyExtractedTrack {
  index: number;
  spotifyUri?: string;
  title: string;
  artist: string;
  durationMs: number;
  previewUrl?: string;
  coverUrl?: string;
}

export interface SpotifyPlaylistPayload {
  id: string;
  title: string;
  coverUrl: string;
  totalCount?: number;
  tracks: SpotifyExtractedTrack[];
}

export interface SpotifyImportProgress {
  phase: "fetching" | "matching";
  playlistTitle: string;
  processed: number;
  matched: number;
  total: number;
}

export interface ImportedSpotifyPlaylistResult {
  spotifyId: string;
  playlistTitle: string;
  coverUrl: string;
  totalSourceTracks: number;
  songs: Song[];
}

export function extractSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/playlist[/:]([a-zA-Z0-9]{15,32})/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9]{15,32}$/.test(trimmed)) return trimmed;
  return null;
}

export function isSpotifyPlaylistInput(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/open\.spotify\.com\/playlist\/|spotify:playlist:/i.test(trimmed)) {
    return true;
  }
  // Standard 22-char base62 Spotify playlist ID (excluding Musick's MK1/MK2 share codes)
  return /^[a-zA-Z0-9]{20,26}$/.test(trimmed) && !/^MK[12]/i.test(trimmed);
}

function formatDurationSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0:30";
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function parseEmbedHtmlFallback(html: string, playlistId: string): SpotifyPlaylistPayload | null {
  const marker = '<script id="__NEXT_DATA__" type="application/json">';
  const startIdx = html.indexOf(marker);
  if (startIdx === -1) return null;
  const endIdx = html.indexOf("</script>", startIdx + marker.length);
  if (endIdx === -1) return null;

  try {
    const nextData = JSON.parse(html.slice(startIdx + marker.length, endIdx));
    const entity = nextData?.props?.pageProps?.state?.data?.entity;
    if (!entity || !Array.isArray(entity.trackList)) return null;

    const coverSources = entity.coverArt?.sources || [];
    const visualImages = entity.visualIdentity?.image || [];
    const coverUrl =
      coverSources[0]?.url || visualImages[visualImages.length - 1]?.url || "";

    const tracks: SpotifyExtractedTrack[] = entity.trackList
      .filter((t: { title?: string }) => t && t.title)
      .map(
        (
          t: {
            uri?: string;
            title?: string;
            subtitle?: string;
            duration?: number;
            audioPreview?: { url?: string };
          },
          index: number
        ) => ({
          index,
          spotifyUri: t.uri || "",
          title: String(t.title || "").replace(/\u00a0/g, " ").trim(),
          artist: String(t.subtitle || "").replace(/\u00a0/g, " ").trim(),
          durationMs: Number(t.duration) || 0,
          previewUrl: t.audioPreview?.url || "",
        })
      );

    return {
      id: entity.id || playlistId,
      title: String(entity.title || entity.name || "Spotify Playlist")
        .replace(/\u00a0/g, " ")
        .trim(),
      coverUrl,
      tracks,
    };
  } catch {
    return null;
  }
}

export async function fetchSpotifyPlaylistData(
  urlOrId: string
): Promise<SpotifyPlaylistPayload> {
  const playlistId = extractSpotifyPlaylistId(urlOrId);
  if (!playlistId) {
    throw new Error("Paste a valid Spotify playlist URL or playlist ID");
  }

  // 1. Primary: Server-side Netlify function / Vite dev middleware (supports full pagination >100 songs)
  try {
    const res = await fetch(
      `/.netlify/functions/spotify-playlist?id=${encodeURIComponent(playlistId)}`,
      { signal: AbortSignal.timeout(18000) }
    );
    const json = (await res.json().catch(() => null)) as
      | (SpotifyPlaylistPayload & { error?: string })
      | null;

    if (res.ok && json && Array.isArray(json.tracks) && json.tracks.length > 0) {
      return json;
    }
    if (res.status === 400 || res.status === 404) {
      throw new Error(json?.error || "Spotify playlist not found or is private");
    }
  } catch (err: unknown) {
    // Only surface explicit 4xx playlist errors immediately; network errors try proxy fallback
    if (
      err instanceof Error &&
      /not found|private|valid Spotify/i.test(err.message)
    ) {
      throw err;
    }
  }

  // 2. Fallback: CORS proxy for static environments without Netlify Functions
  const embedTarget = `https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`;
  const proxyRes = await fetch(
    `https://api.allorigins.win/raw?url=${encodeURIComponent(embedTarget)}`,
    { signal: AbortSignal.timeout(12000) }
  );
  if (!proxyRes.ok) {
    throw new Error("Unable to fetch Spotify playlist. Make sure it is public.");
  }
  const html = await proxyRes.text();
  const parsed = parseEmbedHtmlFallback(html, playlistId);
  if (!parsed || parsed.tracks.length === 0) {
    throw new Error("No songs found in that Spotify playlist (ensure it is public).");
  }
  return parsed;
}

function getPrimaryArtist(artistStr: string): string {
  return artistStr.split(/[,&•/]/)[0]?.replace(/\u00a0/g, " ").trim() || artistStr.trim();
}

function scoreTrackMatch(
  targetTitleNorm: string,
  targetArtistNorm: string,
  candTitle: string,
  candArtist: string,
  hasStream: boolean
): number {
  const cTitleNorm = normalizeTitle(candTitle);
  const cArtistNorm = candArtist.toLowerCase();
  if (!cTitleNorm) return 0;

  let score = 0;
  if (cTitleNorm === targetTitleNorm) {
    score += 65;
  } else if (
    cTitleNorm.includes(targetTitleNorm) ||
    targetTitleNorm.includes(cTitleNorm)
  ) {
    score += 38;
  } else {
    const tWords = targetTitleNorm.split(" ").filter((w) => w.length > 1);
    if (tWords.length > 0) {
      const hits = tWords.filter((w) => cTitleNorm.includes(w)).length;
      score += Math.round((hits / tWords.length) * 30);
    }
  }

  if (targetArtistNorm) {
    if (
      cArtistNorm.includes(targetArtistNorm) ||
      targetArtistNorm.includes(cArtistNorm)
    ) {
      score += 35;
    } else {
      const firstToken = targetArtistNorm.split(" ")[0];
      if (firstToken && firstToken.length >= 3 && cArtistNorm.includes(firstToken)) {
        score += 18;
      }
    }
  }

  if (hasStream) score += 8;
  return score;
}

async function resolveTrackToMusickSong(
  track: SpotifyExtractedTrack,
  fallbackCover: string
): Promise<Song | null> {
  const cleanTitle = normalizeTitle(track.title);
  const primaryArtist = getPrimaryArtist(track.artist);
  const targetArtistNorm = primaryArtist.toLowerCase();

  if (!cleanTitle && !track.title) return null;

  // 1. Primary: JioSaavn full-length song match
  const queries = [`${track.title} ${primaryArtist}`.trim()];
  if (cleanTitle && cleanTitle !== track.title.toLowerCase()) {
    queries.push(`${cleanTitle} ${primaryArtist}`.trim());
  }

  let bestJio: { song: Song; score: number } | null = null;
  for (const q of queries) {
    try {
      const candidates = await searchSongs(q, 5);
      for (const cand of candidates) {
        if (!cand.videoId) continue;
        const score = scoreTrackMatch(
          cleanTitle || track.title.toLowerCase(),
          targetArtistNorm,
          cand.title,
          cand.artist,
          Boolean(cand.streamUrl)
        );
        if (!bestJio || score > bestJio.score) {
          bestJio = { song: cand, score };
        }
      }
      if (bestJio && bestJio.score >= 70) break;
    } catch {
      /* try next query or fallback */
    }
  }

  const artFallback = track.coverUrl || fallbackCover;

  if (bestJio && bestJio.score >= 52) {
    return {
      ...bestJio.song,
      thumbnail: bestJio.song.thumbnail || artFallback,
    };
  }

  // 2. Fallback: Deezer JSONP (broad international catalog coverage)
  try {
    const dzQuery = `${cleanTitle || track.title} ${primaryArtist}`.trim();
    const dzResults = await searchDeezerTracks(dzQuery, 5);
    let bestDz: { song: Song; score: number } | null = null;

    for (const dz of dzResults) {
      if (!dz.preview) continue;
      const score = scoreTrackMatch(
        cleanTitle || track.title.toLowerCase(),
        targetArtistNorm,
        dz.title_short || dz.title,
        dz.artist?.name || "",
        true
      );
      if (!bestDz || score > bestDz.score) {
        bestDz = {
          score,
          song: {
            videoId: `deezer-${dz.id}`,
            title: dz.title_short || dz.title,
            artist: dz.artist?.name || primaryArtist || "Artist",
            album: dz.album?.title || "",
            duration: formatDurationSeconds(dz.duration),
            thumbnail:
              dz.album?.cover_big ||
              dz.album?.cover_medium ||
              dz.artist?.picture_medium ||
              artFallback,
            streamUrl: dz.preview,
            previewUrl: dz.preview,
            provider: "deezer",
          },
        };
      }
    }

    if (bestDz && bestDz.score >= 45) {
      return bestDz.song;
    }
  } catch {
    /* ignore Deezer failure */
  }

  // 3. Last resort: keep JioSaavn weaker match if present, or Spotify embed preview URL
  if (bestJio && bestJio.score >= 38 && bestJio.song.streamUrl) {
    return bestJio.song;
  }

  if (track.previewUrl) {
    const uriPart = track.spotifyUri?.split(":").pop() || String(track.index);
    return {
      videoId: `sp-${uriPart}`,
      title: track.title,
      artist: track.artist || "Unknown Artist",
      duration: formatDurationSeconds(Math.round(track.durationMs / 1000)),
      thumbnail: artFallback || "/favicon.png",
      streamUrl: track.previewUrl,
      previewUrl: track.previewUrl,
      provider: "spotify-preview",
    };
  }

  return null;
}

export async function importSpotifyPlaylistToSongs(
  urlOrId: string,
  customTitle?: string,
  onProgress?: (progress: SpotifyImportProgress) => void
): Promise<ImportedSpotifyPlaylistResult> {
  onProgress?.({
    phase: "fetching",
    playlistTitle: customTitle?.trim() || "Spotify Playlist",
    processed: 0,
    matched: 0,
    total: 0,
  });

  const payload = await fetchSpotifyPlaylistData(urlOrId);
  const playlistTitle = customTitle?.trim() || payload.title || `Spotify Mix (${payload.id.slice(0, 6)})`;
  const tracks = payload.tracks;
  const total = tracks.length;

  onProgress?.({
    phase: "matching",
    playlistTitle,
    processed: 0,
    matched: 0,
    total,
  });

  const CONCURRENCY = 8;
  const resolvedList: Array<Song | null> = new Array(total).fill(null);
  let processed = 0;
  let matched = 0;

  for (let start = 0; start < total; start += CONCURRENCY) {
    const batch = tracks.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (track, offset) => {
        const song = await resolveTrackToMusickSong(track, payload.coverUrl);
        resolvedList[start + offset] = song;
        processed += 1;
        if (song) matched += 1;
        onProgress?.({
          phase: "matching",
          playlistTitle,
          processed,
          matched,
          total,
        });
      })
    );
  }

  // Preserve original Spotify track order while deduplicating exact same videoId
  const seenIds = new Set<string>();
  const songs: Song[] = [];
  for (const s of resolvedList) {
    if (!s || seenIds.has(s.videoId)) continue;
    seenIds.add(s.videoId);
    songs.push(s);
  }

  if (songs.length === 0) {
    throw new Error("Could not find playable matches for songs in this playlist.");
  }

  return {
    spotifyId: payload.id,
    playlistTitle,
    coverUrl: payload.coverUrl,
    totalSourceTracks: total,
    songs,
  };
}
