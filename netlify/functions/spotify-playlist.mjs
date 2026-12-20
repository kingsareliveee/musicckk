/**
 * Netlify Function: spotify-playlist
 *
 * Fetches a public Spotify playlist's embed metadata (`__NEXT_DATA__`) server-side
 * without requiring Spotify OAuth credentials, returning the playlist title, cover image,
 * and full embed tracklist (title, artist, durationMs, previewUrl) for client matching.
 */

const ALLOWED_ORIGINS = [
  "https://musicckk.netlify.app",
  "http://localhost:5173",
  "http://localhost:8888",
  "http://localhost:4173",
];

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

export function parseSpotifyEmbedHtml(html, fallbackId) {
  const marker = '<script id="__NEXT_DATA__" type="application/json">';
  const startIdx = html.indexOf(marker);
  if (startIdx === -1) {
    return null;
  }
  const endIdx = html.indexOf("</script>", startIdx + marker.length);
  if (endIdx === -1) {
    return null;
  }

  const nextData = JSON.parse(html.slice(startIdx + marker.length, endIdx));
  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity || !Array.isArray(entity.trackList)) {
    return null;
  }

  const coverSources = entity.coverArt?.sources || [];
  const visualImages = entity.visualIdentity?.image || [];
  const coverUrl =
    coverSources[0]?.url ||
    visualImages[visualImages.length - 1]?.url ||
    "";

  const tracks = entity.trackList
    .filter((t) => t && t.title)
    .map((t, index) => ({
      index,
      spotifyUri: t.uri || "",
      title: String(t.title).replace(/\u00a0/g, " ").trim(),
      artist: String(t.subtitle || "").replace(/\u00a0/g, " ").trim(),
      durationMs: Number(t.duration) || 0,
      previewUrl: t.audioPreview?.url || "",
    }));

  return {
    id: entity.id || fallbackId,
    title: String(entity.title || entity.name || `Spotify Playlist`).replace(/\u00a0/g, " ").trim(),
    coverUrl,
    tracks,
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
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(12000),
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
  const parsed = parseSpotifyEmbedHtml(html, playlistId);
  if (!parsed || parsed.tracks.length === 0) {
    const err = new Error(
      "Could not extract tracks. Make sure the Spotify playlist is public and contains songs."
    );
    err.statusCode = 404;
    throw err;
  }

  return parsed;
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  const corsHeaders = getCorsHeaders(origin);

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders, body: "" };
  }

  let input = event.queryStringParameters?.id || event.queryStringParameters?.url || "";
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
