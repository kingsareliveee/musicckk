/**
 * Netlify Function: ai-recommendations
 *
 * - Keeps the AI API key strictly server-side (GEMINI_API_KEY / OPENAI_API_KEY / GROQ_API_KEY).
 * - Enforces per-user / per-IP rate limiting to prevent abuse.
 * - Uses the required music recommendation system prompt at temperature 0.7.
 * - Verifies every AI suggestion in parallel against real music catalog APIs
 *   (iTunes Search API primary, Deezer API fallback), dropping unverified songs
 *   and returning real catalog album art, preview URL, and metadata.
 */

const SYSTEM_PROMPT = `You are a music recommendation expert. Based on the user's listening profile, recommend 10 songs they have NOT heard yet. Rules: match the mood and genre patterns of their history, include 7 close matches and 3 discovery picks from adjacent genres, never repeat any song in the exclude list, only recommend real songs that exist, and avoid defaulting to the most obvious hits.
Return ONLY valid JSON: [{"title": "", "artist": "", "reason": "short one-line why"}]`;

const ALLOWED_ORIGINS = [
  "https://musicckk.netlify.app",
  "http://localhost:5173",
  "http://localhost:8888",
  "http://localhost:4173",
];

// Sliding-window rate limit store (persists across warm function invocations)
const rateLimitMap = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_WINDOW = 6;
const MIN_INTERVAL_MS = 8 * 1000; // 8 seconds cooldown between calls

function getCorsHeaders(origin) {
  const allowedOrigin =
    origin &&
    (ALLOWED_ORIGINS.includes(origin) ||
      /^https:\/\/[a-z0-9-]+--musicckk\.netlify\.app$/i.test(origin))
      ? origin
      : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
}

function checkRateLimit(key) {
  const now = Date.now();
  // Opportunistic cleanup
  if (rateLimitMap.size > 500) {
    for (const [k, timestamps] of rateLimitMap.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) rateLimitMap.delete(k);
      else rateLimitMap.set(k, fresh);
    }
  }

  const timestamps = (rateLimitMap.get(key) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );

  if (timestamps.length > 0) {
    const last = timestamps[timestamps.length - 1];
    if (now - last < MIN_INTERVAL_MS) {
      return {
        allowed: false,
        retryAfter: Math.ceil((MIN_INTERVAL_MS - (now - last)) / 1000),
      };
    }
  }

  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = timestamps[0];
    return {
      allowed: false,
      retryAfter: Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000),
    };
  }

  timestamps.push(now);
  rateLimitMap.set(key, timestamps);
  return { allowed: true, retryAfter: 0 };
}

function getRateLimitKey(event, body) {
  const authHeader =
    event.headers?.authorization || event.headers?.Authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    try {
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8")
      );
      if (payload?.sub) return `user:${payload.sub}`;
    } catch {
      // Fall through to body/IP key
    }
  }
  if (body?.userId && typeof body.userId === "string") {
    return `user:${body.userId}`;
  }
  const ip =
    event.headers?.["x-nf-client-connection-ip"] ||
    event.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
    "anonymous";
  return `ip:${ip}`;
}

function normalizeText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokensMatch(expected, actual) {
  const expTokens = normalizeText(expected)
    .split(" ")
    .filter((t) => t.length > 1);
  const actNorm = normalizeText(actual);
  if (expTokens.length === 0 || !actNorm) return false;
  if (actNorm.includes(normalizeText(expected)) || normalizeText(expected).includes(actNorm)) {
    return true;
  }
  const matched = expTokens.filter((t) => actNorm.includes(t));
  return matched.length >= Math.max(1, Math.ceil(expTokens.length * 0.5));
}

function buildUserPrompt(profile) {
  const liked = (profile.likedSongs || []).slice(0, 20);
  const recent = (profile.recentSongs || []).slice(0, 20);
  const topArtists = (profile.topArtists || []).slice(0, 12);
  const topGenres = (profile.topGenres || []).slice(0, 10);
  const onboardingPicks = (profile.onboardingPicks || []).slice(0, 10);
  const languages = (profile.preferredLanguages || []).slice(0, 5);
  const exclude = (profile.excludeList || []).slice(0, 80);

  const sections = [];

  if (profile.currentMood) {
    sections.push(`Current Mood: ${profile.currentMood}`);
  }
  if (profile.selectedGenre) {
    sections.push(`Selected Genre: ${profile.selectedGenre}`);
  }
  if (languages.length > 0) {
    sections.push(`Preferred Languages: ${languages.join(", ")}`);
  }
  if (topArtists.length > 0) {
    sections.push(
      `Top Artists (weighted): ${topArtists
        .map((a) => (typeof a === "string" ? a : `${a.name}${a.score ? ` (weight:${a.score})` : ""}`))
        .join(", ")}`
    );
  }
  if (topGenres.length > 0) {
    sections.push(`Top Genres: ${topGenres.join(", ")}`);
  }
  if (onboardingPicks.length > 0) {
    sections.push(`User Onboarding Picks (favorite artists/genres): ${onboardingPicks.join(", ")}`);
  }
  if (liked.length > 0) {
    sections.push(
      `Liked Songs:\n${liked.map((s) => `- "${s.title}" by ${s.artist}`).join("\n")}`
    );
  }
  if (recent.length > 0) {
    sections.push(
      `Last 20 Played Songs (ordered most recent first, higher weight for recent & frequent):\n${recent
        .map(
          (s, idx) =>
            `${idx + 1}. "${s.title}" by ${s.artist}${s.playCount ? ` (plays: ${s.playCount})` : ""}`
        )
        .join("\n")}`
    );
  }
  if (liked.length === 0 && recent.length === 0) {
    sections.push(
      `Note: This is a new user with no listening history yet. Rely strongly on their onboarding picks (${onboardingPicks.join(", ") || "diverse popular indie/pop/bollywood/hip-hop"}) and preferred languages.`
    );
  }
  if (exclude.length > 0) {
    sections.push(
      `EXCLUDE LIST (NEVER recommend any of these, including disliked/heard songs):\n${exclude
        .map((s) => `- "${s.title}" by ${s.artist}`)
        .join("\n")}`
    );
  }

  return sections.join("\n\n");
}

function extractJsonArray(rawText) {
  if (!rawText) return [];
  let cleaned = rawText.trim();
  // Strip markdown code fences if present
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }

  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item) => item && typeof item.title === "string" && typeof item.artist === "string")
    .map((item) => ({
      title: item.title.trim(),
      artist: item.artist.trim(),
      reason:
        typeof item.reason === "string" && item.reason.trim()
          ? item.reason.trim()
          : "Matches your listening taste",
    }))
    .filter((item) => item.title && item.artist);
}

async function callAIProvider(userPrompt) {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText}`);
    }
    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("") || "";
    return extractJsonArray(text);
  }

  if (openaiKey || groqKey) {
    const isGroq = !openaiKey && !!groqKey;
    const apiKey = openaiKey || groqKey;
    const endpoint = isGroq
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
    const model = isGroq
      ? process.env.GROQ_MODEL || "llama-3.3-70b-versatile"
      : process.env.OPENAI_MODEL || "gpt-4o-mini";

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`LLM API error (${res.status}): ${errText}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || "";
    return extractJsonArray(text);
  }

  const err = new Error("No AI API key configured on server");
  err.code = "AI_NOT_CONFIGURED";
  throw err;
}

async function lookupItunes(title, artist) {
  const query = `${title} ${artist}`;
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=5`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const match = results.find(
      (r) =>
        r.trackName &&
        r.artistName &&
        tokensMatch(title, r.trackName) &&
        tokensMatch(artist, r.artistName)
    );
    if (!match) return null;

    const artwork = match.artworkUrl100
      ? match.artworkUrl100.replace(/\/\d+x\d+bb\./i, "/300x300bb.")
      : "";

    return {
      videoId: `itunes-${match.trackId}`,
      title: match.trackName,
      artist: match.artistName,
      album: match.collectionName || "",
      thumbnail: artwork,
      previewUrl: match.previewUrl || "",
      streamUrl: match.previewUrl || "",
      durationSeconds: Math.round((match.trackTimeMillis || 30000) / 1000),
      catalogSource: "itunes",
      catalogId: String(match.trackId),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function lookupDeezer(title, artist) {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(`${title} ${artist}`)}&limit=5`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const results = Array.isArray(data?.data) ? data.data : [];
    const match = results.find(
      (r) =>
        r.title &&
        r.artist?.name &&
        tokensMatch(title, r.title) &&
        tokensMatch(artist, r.artist.name)
    );
    if (!match) return null;

    return {
      videoId: `deezer-${match.id}`,
      title: match.title,
      artist: match.artist.name,
      album: match.album?.title || "",
      thumbnail: match.album?.cover_medium || match.album?.cover_big || "",
      previewUrl: match.preview || "",
      streamUrl: match.preview || "",
      durationSeconds: Number(match.duration) || 30,
      catalogSource: "deezer",
      catalogId: String(match.id),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function verifyCatalogSong(suggestion) {
  const itunesMatch = await lookupItunes(suggestion.title, suggestion.artist);
  if (itunesMatch) {
    return { ...itunesMatch, reason: suggestion.reason };
  }
  const deezerMatch = await lookupDeezer(suggestion.title, suggestion.artist);
  if (deezerMatch) {
    return { ...deezerMatch, reason: suggestion.reason };
  }
  return null;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin;
  const headers = getCorsHeaders(origin);

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  let body = {};
  try {
    body = event.body ? JSON.parse(event.body) : {};
  } catch {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: "Invalid JSON payload" }),
    };
  }

  // Enforce per-user / per-IP rate limiting
  const rateKey = getRateLimitKey(event, body);
  const limitStatus = checkRateLimit(rateKey);
  if (!limitStatus.allowed) {
    return {
      statusCode: 429,
      headers: {
        ...headers,
        "Retry-After": String(limitStatus.retryAfter),
      },
      body: JSON.stringify({
        error: "Too many recommendation requests. Please wait a moment.",
        retryAfterSeconds: limitStatus.retryAfter,
      }),
    };
  }

  try {
    const userPrompt = buildUserPrompt(body);
    const aiSuggestions = await callAIProvider(userPrompt);

    // Build normalized exclude set for strict post-AI filtering
    const excludeSet = new Set(
      (body.excludeList || []).map(
        (item) => `${normalizeText(item.title)}::${normalizeText(item.artist)}`
      )
    );

    const filteredSuggestions = aiSuggestions.filter((item) => {
      const key = `${normalizeText(item.title)}::${normalizeText(item.artist)}`;
      return !excludeSet.has(key);
    });

    // Run all music catalog verifications in parallel
    const settled = await Promise.allSettled(
      filteredSuggestions.slice(0, 12).map((s) => verifyCatalogSong(s))
    );

    const seenVerified = new Set();
    const verifiedSongs = [];

    for (const entry of settled) {
      if (entry.status !== "fulfilled" || !entry.value) continue;
      const track = entry.value;
      const dedupeKey = `${normalizeText(track.title)}::${normalizeText(track.artist)}`;
      if (excludeSet.has(dedupeKey) || seenVerified.has(dedupeKey)) continue;
      seenVerified.add(dedupeKey);

      verifiedSongs.push({
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        album: track.album,
        thumbnail: track.thumbnail,
        previewUrl: track.previewUrl,
        streamUrl: track.streamUrl,
        duration: formatDuration(track.durationSeconds),
        provider: track.catalogSource,
        providerSongId: track.catalogId,
        reason: track.reason,
      });
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        recommendations: verifiedSongs,
        meta: {
          requested: aiSuggestions.length,
          verified: verifiedSongs.length,
          generatedAt: new Date().toISOString(),
        },
      }),
    };
  } catch (err) {
    const isMissingKey = err?.code === "AI_NOT_CONFIGURED";
    console.error("[ai-recommendations] Error:", err);
    return {
      statusCode: isMissingKey ? 503 : 500,
      headers,
      body: JSON.stringify({
        error: isMissingKey
          ? "AI recommendation service is not configured yet"
          : "Failed to generate AI recommendations",
        code: isMissingKey ? "AI_NOT_CONFIGURED" : "AI_ERROR",
        recommendations: [],
      }),
    };
  }
};
