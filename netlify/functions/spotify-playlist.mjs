/**
 * Netlify Function: spotify-playlist
 *
 * Fetches a public Spotify playlist's metadata & COMPLETE tracklist (bypassing the
 * 100-track embed cap by paginating Spotify's Pathfinder `fetchPlaylist` API using
 * the public embed `accessToken`, with `__NEXT_DATA__` embed fallback).
 */

const ALLOWED_ORIGINS = [
  "https://musicckk.netlify.app",
  "http://localhost:5173",
  "http://localhost:8888",
  "http://localhost:4173",
];

const PATHFINDER_URL = "https://api-partner.spotify.com/pathfinder/v1/query";
const FETCH_PLAYLIST_HASH =
  "b39f62e9b566aa849b1780927de1450f47e02c54abf1e66e513f96e849591e41";
const PAGE_LIMIT = 250;
const MAX_PLAYLIST_TRACKS = 2500;

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

function getCorsHeaders(origin) {
  const allowedOrigin =
    origin &&
    (ALLOWED_ORIGINS.includes(origin) ||
      /^https:\/\/[a-z0-9-]+--musicckk\.netlify\.app$/i.test(origin) ||
      /^http:\/\/localhost:\d+$/i.test(origin))
      ? origin
      : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
}

export function extractSpotifyPlaylistId(input) {
  if (!input || typeof input !== "string") return null;
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/playlist[/:]([a-zA-Z0-9]{15,32})/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9]{15,32}$/.test(trimmed)) return trimmed;
  return null;
}

function cleanText(val) {
  return String(val || "").replace(/\u00a0/g, " ").trim();
}

function extractEmbedToken(html) {
  const match = html.match(/"accessToken":"([^"]+)"/);
  return match?.[1] || null;
}

export function parseSpotifyEmbedHtml(html, fallbackId) {
  const marker = '<script id="__NEXT_DATA__" type="application/json">';
  const startIdx = html.indexOf(marker);
  if (startIdx === -1) return null;
  const endIdx = html.indexOf("</script>", startIdx + marker.length);
  if (endIdx === -1) return null;

  const nextData = JSON.parse(html.slice(startIdx + marker.length, endIdx));
  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity || !Array.isArray(entity.trackList)) return null;

  const coverSources = entity.coverArt?.sources || [];
  const visualImages = entity.visualIdentity?.image || [];
  const coverUrl =
    coverSources[0]?.url || visualImages[visualImages.length - 1]?.url || "";

  const tracks = entity.trackList
    .filter((t) => t && t.title)
    .map((t, index) => ({
      index,
      spotifyUri: t.uri || "",
      title: cleanText(t.title),
      artist: cleanText(t.subtitle),
      durationMs: Number(t.duration) || 0,
      previewUrl: t.audioPreview?.url || "",
      coverUrl: "",
    }));

  return {
    id: entity.id || fallbackId,
    title: cleanText(entity.title || entity.name || "Spotify Playlist"),
    coverUrl,
    tracks,
  };
}

async function fetchPathfinderPage(playlistId, accessToken, offset, limit) {
  const variables = encodeURIComponent(
    JSON.stringify({
      uri: `spotify:playlist:${playlistId}`,
      offset,
      limit,
      enableWatchFeedEntrypoint: false,
    })
  );
  const extensions = encodeURIComponent(
    JSON.stringify({
      persistedQuery: {
        version: 1,
        sha256Hash: FETCH_PLAYLIST_HASH,
      },
    })
  );

  const res = await fetch(
    `${PATHFINDER_URL}?operationName=fetchPlaylist&variables=${variables}&extensions=${extensions}`,
    {
      headers: {
        ...BROWSER_HEADERS,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!res.ok) {
    throw new Error(`Pathfinder HTTP ${res.status}`);
  }
  const json = await res.json();
  const pl = json?.data?.playlistV2;
  if (!pl?.content || !Array.isArray(pl.content.items)) {
    throw new Error("Unexpected Pathfinder playlist payload");
  }
  return pl;
}

function mapPathfinderItems(items, startIndex = 0) {
  const mapped = [];
  for (let i = 0; i < items.length; i++) {
    const data = items[i]?.itemV2?.data;
    if (!data || !data.name) continue;
    const trackArtists = Array.isArray(data.artists?.items)
      ? data.artists.items
      : Array.isArray(data.albumOfTrack?.artists?.items)
        ? data.albumOfTrack.artists.items
        : [];
    const artistNames = trackArtists
      .map((a) => cleanText(a?.profile?.name))
      .filter(Boolean)
      .join(", ");

    const albumCovers = data.albumOfTrack?.coverArt?.sources || [];
    const trackCover =
      albumCovers[0]?.url || albumCovers[albumCovers.length - 1]?.url || "";

    mapped.push({
      index: startIndex + mapped.length,
      spotifyUri: data.uri || "",
      title: cleanText(data.name),
      artist: artistNames,
      durationMs: Number(data.trackDuration?.totalMilliseconds) || 0,
      previewUrl: "",
      coverUrl: trackCover,
    });
  }
  return mapped;
}

async function fetchFullTracksViaPathfinder(playlistId, accessToken, embedFallback) {
  const firstPage = await fetchPathfinderPage(
    playlistId,
    accessToken,
    0,
    PAGE_LIMIT
  );

  const totalCount = Math.min(
    Number(firstPage.content.totalCount) || firstPage.content.items.length,
    MAX_PLAYLIST_TRACKS
  );
  const plTitle = cleanText(firstPage.name || embedFallback?.title || "Spotify Playlist");
  const plCover =
    firstPage.images?.items?.[0]?.sources?.[0]?.url ||
    embedFallback?.coverUrl ||
    "";

  const previewByUri = new Map();
  if (embedFallback?.tracks) {
    for (const t of embedFallback.tracks) {
      if (t.spotifyUri && t.previewUrl) {
        previewByUri.set(t.spotifyUri, t.previewUrl);
      }
    }
  }

  let allTracks = mapPathfinderItems(firstPage.content.items, 0);

  if (totalCount > PAGE_LIMIT) {
    const remainingOffsets = [];
    for (let offset = PAGE_LIMIT; offset < totalCount; offset += PAGE_LIMIT) {
      remainingOffsets.push(offset);
    }

    // Fetch remaining pages in parallel batches of 4 to stay fast inside function limits
    const BATCH = 4;
    for (let i = 0; i < remainingOffsets.length; i += BATCH) {
      const slice = remainingOffsets.slice(i, i + BATCH);
      const pages = await Promise.allSettled(
        slice.map((offset) =>
          fetchPathfinderPage(playlistId, accessToken, offset, PAGE_LIMIT)
        )
      );
      for (const pageResult of pages) {
        if (pageResult.status === "fulfilled") {
          const mapped = mapPathfinderItems(
            pageResult.value.content.items,
            allTracks.length
          );
          allTracks = allTracks.concat(mapped);
        }
      }
    }
  }

  if (previewByUri.size > 0) {
    allTracks = allTracks.map((t) => ({
      ...t,
      previewUrl: t.previewUrl || previewByUri.get(t.spotifyUri) || "",
    }));
  }

  return {
    id: playlistId,
    title: plTitle,
    coverUrl: plCover,
    totalCount: Number(firstPage.content.totalCount) || allTracks.length,
    tracks: allTracks,
  };
}

export async function fetchSpotifyPlaylistMetadata(rawInput) {
  const playlistId = extractSpotifyPlaylistId(rawInput);
  if (!playlistId) {
    const err = new Error("Invalid Spotify playlist URL or ID");
    err.statusCode = 400;
    throw err;
  }

  const embedUrl = `https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`;
  const res = await fetch(embedUrl, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const err = new Error(
      res.status === 404
        ? "Spotify playlist not found or is private"
        : `Spotify responded with HTTP ${res.status}`
    );
    err.statusCode = res.status === 404 ? 404 : 502;
    throw err;
  }

  const html = await res.text();
  const embedFallback = parseSpotifyEmbedHtml(html, playlistId);
  const accessToken = extractEmbedToken(html);

  // Use Pathfinder GraphQL pagination first so playlists with >100 songs import completely
  if (accessToken) {
    try {
      const fullPayload = await fetchFullTracksViaPathfinder(
        playlistId,
        accessToken,
        embedFallback
      );
      if (fullPayload.tracks.length > 0) {
        return fullPayload;
      }
    } catch {
      /* fall back seamlessly to embed trackList (up to 100 tracks) */
    }
  }

  if (!embedFallback || embedFallback.tracks.length === 0) {
    const err = new Error(
      "Could not extract tracks. Make sure the Spotify playlist is public and contains songs."
    );
    err.statusCode = 404;
    throw err;
  }

  return {
    ...embedFallback,
    totalCount: embedFallback.tracks.length,
  };
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  const corsHeaders = getCorsHeaders(origin);

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders, body: "" };
  }

  let input =
    event.queryStringParameters?.id || event.queryStringParameters?.url || "";
  if (!input && event.httpMethod === "POST" && event.body) {
    try {
      const body = JSON.parse(event.body);
      input = body.url || body.id || body.urlOrId || "";
    } catch {
      return {
        statusCode: 400,
        headers: corsHeaders,
        body: JSON.stringify({ error: "Invalid JSON body" }),
      };
    }
  }

  try {
    const payload = await fetchSpotifyPlaylistMetadata(input);
    return {
      statusCode: 200,
      headers: {
        ...corsHeaders,
        "Cache-Control": "public, max-age=300",
      },
      body: JSON.stringify(payload),
    };
  } catch (err) {
    return {
      statusCode: err?.statusCode || 500,
      headers: corsHeaders,
      body: JSON.stringify({
        error: err?.message || "Failed to fetch Spotify playlist tracks",
      }),
    };
  }
};
