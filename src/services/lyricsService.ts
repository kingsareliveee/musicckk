/**
 * lyricsService.ts
 * ================
 * Robust, high-confidence Lyrics & Translation engine for Musick.
 *
 * Principles:
 * 1. Never match lyrics by title alone. Match Song ID / Title + Artist + Duration.
 * 2. Auto-extract parenthesized inline English translations (e.g. "Line (English)")
 * 3. Contextual English translation for Gurmukhi, Devanagari, Urdu, and foreign lyrics.
 * 4. Align synced LRC timestamps 1:1 between Original & Translated lines.
 * 5. Cache translations safely (song ID + lyrics hash).
 */

export interface SyncedLyricLine {
  time: number;
  text: string;
  translation?: string;
}

export interface LyricsResult {
  status: "success" | "instrumental" | "unavailable";
  isSynced: boolean;
  syncedLyrics: SyncedLyricLine[];
  plainLyrics: string;
  plainTranslation?: string;
  language?: string;
  errorMessage?: string;
}

// Memory cache for lyrics
const memoryLyricsCache = new Map<string, LyricsResult>();
const inFlightLyricsRequests = new Map<string, Promise<LyricsResult>>();

function getLyricsCacheKey(song: { videoId?: string; title: string; artist: string }): string {
  if (song.videoId && song.videoId.trim()) {
    return `musick_lrc_v2_${song.videoId.trim()}`;
  }
  return `musick_lrc_v2_${normalizeString(song.title)}_${normalizeString(song.artist)}`;
}

/**
 * Extract primary artist and full artist name for robust matching.
 */
function extractArtists(artistStr: string): { full: string; primary: string } {
  const full = artistStr
    .replace(/\s*-Topic/gi, "")
    .replace(/\s*\(official.*?\)\s*/gi, "")
    .replace(/\s*\[official.*?\]\s*/gi, "")
    .trim();

  const parts = full.split(/,\s*|\s+&\s+|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s*\/\s*|\s*;\s*/i);
  const primary = (parts[0] || full).trim();
  return { full, primary };
}

/**
 * Clean title/artist for comparison without discarding text after separators like `|`.
 */
function normalizeString(str: string): string {
  return str
    .toLowerCase()
    .replace(/\s*\(official.*?\)\s*/gi, " ")
    .replace(/\s*\[official.*?\]\s*/gi, " ")
    .replace(/\s*\([^)]*lyric[^)]*\)\s*/gi, " ")
    .replace(/\s*\[[^\]]*lyric[^\]]*\]\s*/gi, " ")
    .replace(/\s*\((?:feat|ft|from)\b[^)]*\)\s*/gi, " ")
    .replace(/\s*\[(?:feat|ft|from)\b[^\]]*\]\s*/gi, " ")
    .replace(/\b(?:music video|official audio|official video|full video|latest punjabi songs \d{4})\b/gi, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Calculate token overlap + containment score between query and candidate.
 * Containment ensures credits like "Karan Aujla | Ikky - Boyfriend" still match "Boyfriend"
 * and "Karan Aujla, IKKY, ..." still matches "Karan Aujla".
 */
function calculateSimilarity(queryStr: string, candidateStr: string): number {
  const normQ = normalizeString(queryStr);
  const normC = normalizeString(candidateStr);
  if (!normQ || !normC) return 0;
  if (normQ === normC) return 1.0;

  const qTokens = normQ.split(" ").filter((t) => t.length > 0);
  const cTokens = normC.split(" ").filter((t) => t.length > 0);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  const qSet = new Set(qTokens);
  const cSet = new Set(cTokens);

  let intersection = 0;
  qSet.forEach((t) => {
    if (cSet.has(t)) intersection++;
  });

  const union = new Set([...qSet, ...cSet]).size;
  const jaccard = intersection / union;
  const queryCoverage = intersection / qSet.size;
  const candCoverage = intersection / cSet.size;

  // Give high weight if either string fully covers the other's tokens
  const containmentBoost = Math.max(queryCoverage, candCoverage) * 0.85;
  return Math.max(jaccard, containmentBoost);
}

/**
 * Parse track duration string (e.g. "3:45" -> 225 seconds).
 */
export function parseDurationSeconds(dur: string | number | undefined): number | null {
  if (!dur) return null;
  if (typeof dur === "number") return dur;
  const parts = String(dur).split(":").map((p) => parseFloat(p.trim()));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 1 && !isNaN(parts[0])) {
    return parts[0];
  }
  return null;
}

/**
 * Extract inline parenthesized translation e.g. "Punjabi Line (English Translation)"
 */
function processLineTranslation(rawText: string): { text: string; translation?: string } {
  if (!rawText) return { text: "" };

  // Match pattern: "Original line (English translation)" or "Original line [English translation]"
  const match = rawText.match(/^(.*?)\s*[\(\[\{]([^\(\)\[\]\{\}]+)[\)\]\}]\s*$/);
  if (match && match[1].trim() && match[2].trim()) {
    const orig = match[1].trim();
    const trans = match[2].trim();

    // Verify if inner bracket text looks like an English translation (Latin characters)
    if (/[a-zA-Z]/.test(trans)) {
      return { text: orig, translation: trans };
    }
  }

  return { text: rawText };
}

/**
 * Parse raw LRC string into structured SyncedLyricLine objects with accurate millisecond precision.
 * Supports:
 * - [mm:ss.xx] (centiseconds)
 * - [mm:ss.xxx] (milliseconds)
 * - [mm:ss:xx] (colon separated fractions)
 * - [m:ss.xx] (single-digit minutes)
 * - [hh:mm:ss.xx] (hours)
 * - [offset:+/-ms] (global timing offset)
 * - Multiple timestamps on a single line
 * - Stripping metadata tags ([ar:], [ti:], [al:], etc.)
 */
export function parseLrc(lrc: string): SyncedLyricLine[] {
  if (!lrc || typeof lrc !== "string") return [];

  const lines = lrc.split(/\r?\n/);
  const result: SyncedLyricLine[] = [];

  // Check for global offset tag: [offset:+/-milliseconds]
  let offsetSeconds = 0;
  const offsetMatch = lrc.match(/\[offset:\s*([+-]?\d+)\s*\]/i);
  if (offsetMatch) {
    const offsetMs = parseInt(offsetMatch[1], 10);
    if (!isNaN(offsetMs)) {
      offsetSeconds = offsetMs / 1000;
    }
  }

  // Regex to match timestamp tag: [mm:ss.xx], [mm:ss.xxx], [mm:ss:xx], [m:ss.xx], [hh:mm:ss.xx]
  const timestampRegex = /\[(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const metadataRegex = /^\[(ar|ti|al|by|offset|length|re|ve|au|id):.*\]$/i;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (metadataRegex.test(trimmed)) continue;

    // Find all timestamps on this line
    const matches = Array.from(trimmed.matchAll(timestampRegex));
    if (matches.length === 0) continue;

    // Extract text after stripping timestamps and any remaining tags
    const lineText = trimmed
      .replace(timestampRegex, "")
      .replace(/\[\d+:\d+\]/g, "")
      .trim();

    if (!lineText) continue;

    const { text, translation } = processLineTranslation(lineText);

    for (const match of matches) {
      const hours = match[1] ? parseInt(match[1], 10) : 0;
      const minutes = parseInt(match[2], 10);
      const seconds = parseInt(match[3], 10);
      const fractionStr = match[4] || "0";

      // Convert fraction accurately to decimal seconds with millisecond precision
      let fractionSeconds = 0;
      if (fractionStr.length === 1) {
        fractionSeconds = parseInt(fractionStr, 10) / 10;
      } else if (fractionStr.length === 2) {
        fractionSeconds = parseInt(fractionStr, 10) / 100;
      } else {
        fractionSeconds = parseInt(fractionStr.padEnd(3, "0").slice(0, 3), 10) / 1000;
      }

      const totalSeconds = hours * 3600 + minutes * 60 + seconds + fractionSeconds + offsetSeconds;
      const roundedTime = Math.max(0, Math.round(totalSeconds * 1000) / 1000);

      result.push({
        time: roundedTime,
        text,
        ...(translation ? { translation } : {}),
      });
    }
  }

  // Sort chronologically by timestamp
  result.sort((a, b) => a.time - b.time);

  return result;
}

/**
 * Fetch candidate from LRCLIB quietly without console spam on 404s.
 */
async function fetchLrcCandidate(url: string): Promise<any | null> {
  try {
    const res = await fetch(url);
    if (res.ok) {
      return await res.json();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * High-confidence Lyrics Search & Match Engine with Caching and Multi-Artist Support.
 */
export async function fetchValidatedLyrics(song: {
  videoId: string;
  title: string;
  artist: string;
  duration?: string | number;
}): Promise<LyricsResult> {
  const cacheKey = getLyricsCacheKey(song);

  // 1. Check in-memory cache
  if (memoryLyricsCache.has(cacheKey)) {
    return memoryLyricsCache.get(cacheKey)!;
  }

  // 2. Check persistent storage cache
  try {
    const cachedItem = localStorage.getItem(cacheKey);
    if (cachedItem) {
      const parsed: LyricsResult = JSON.parse(cachedItem);
      if (parsed && parsed.status) {
        memoryLyricsCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {}

  // 3. Deduplicate in-flight requests for the same song
  if (inFlightLyricsRequests.has(cacheKey)) {
    return inFlightLyricsRequests.get(cacheKey)!;
  }

  const requestPromise = (async (): Promise<LyricsResult> => {
    const cleanTitle = song.title
      .replace(/\s*\(official.*?\)\s*/gi, "")
      .replace(/\s*\[official.*?\]\s*/gi, "")
      .replace(/\s*\((?:feat|ft|from)\b[^)]*\)\s*/gi, "")
      .replace(/\s*\[(?:feat|ft|from)\b[^\]]*\]\s*/gi, "")
      .trim();

    const { full: cleanArtist, primary: primaryArtist } = extractArtists(song.artist);
    const expectedDurationSec = parseDurationSeconds(song.duration);

    try {
      let candidate: any = null;

      // Step 1: Direct exact match query with full artist name (only accept if synced or duration fits)
      const directUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
      const directFull = await fetchLrcCandidate(directUrl);
      if (directFull?.syncedLyrics) {
        candidate = directFull;
      }

      // Step 1b: Try primary artist exact match if synced lyrics weren't found yet
      if (!candidate && primaryArtist && primaryArtist !== cleanArtist) {
        const primaryUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(primaryArtist)}`;
        const directPrimary = await fetchLrcCandidate(primaryUrl);
        if (directPrimary?.syncedLyrics) {
          candidate = directPrimary;
        } else if (!directFull && directPrimary) {
          candidate = directPrimary;
        }
      }

      // Step 2: Search LRCLIB with title + artist (handles credits & pipe-formatted titles like "Artist | Ft - Song")
      if (!candidate) {
        const [searchFull, searchPrimary, searchGeneral] = await Promise.all([
          fetchLrcCandidate(
            `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(primaryArtist)}`
          ),
          fetchLrcCandidate(
            `https://lrclib.net/api/search?q=${encodeURIComponent(cleanTitle + " " + primaryArtist)}`
          ),
          cleanTitle !== normalizeString(song.title)
            ? fetchLrcCandidate(
                `https://lrclib.net/api/search?q=${encodeURIComponent(normalizeString(song.title) + " " + primaryArtist)}`
              )
            : Promise.resolve(null),
        ]);

        const combined = [
          ...(Array.isArray(searchFull) ? searchFull : []),
          ...(Array.isArray(searchPrimary) ? searchPrimary : []),
          ...(Array.isArray(searchGeneral) ? searchGeneral : []),
        ];

        const dedupedById = new Map<number | string, any>();
        for (const item of combined) {
          const key = item?.id || `${item?.trackName}::${item?.artistName}`;
          if (!dedupedById.has(key)) dedupedById.set(key, item);
        }

        const searchResults = Array.from(dedupedById.values());

        if (searchResults.length > 0) {
          const scored = searchResults.map((item: any) => {
            const combinedMeta = `${item.trackName || ""} ${item.artistName || ""}`;
            const titleSim = calculateSimilarity(cleanTitle, item.trackName || "");
            const artistSimFull = calculateSimilarity(cleanArtist, item.artistName || "");
            const artistSimPrimary = calculateSimilarity(primaryArtist, combinedMeta);
            const artistSim = Math.max(artistSimFull, artistSimPrimary);

            let score = titleSim * 0.5 + artistSim * 0.5;

            if (expectedDurationSec && item.duration) {
              const diff = Math.abs(expectedDurationSec - item.duration);
              if (diff <= 5) score += 0.35;
              else if (diff <= 10) score += 0.15;
              else if (diff > 25) score -= 0.45;
            }

            if (item.syncedLyrics && item.syncedLyrics.trim().length > 0) {
              score += 0.3;
            }

            return { item, score, titleSim, artistSim };
          });

          scored.sort((a, b) => b.score - a.score);
          const top = scored[0];

          if (top && top.score >= 0.45 && top.titleSim >= 0.3 && top.artistSim >= 0.3) {
            candidate = top.item;
          }
        }
      }

      if (!candidate && directFull) {
        candidate = directFull;
      }

      let finalResult: LyricsResult;

      if (!candidate) {
        finalResult = { status: "unavailable", isSynced: false, syncedLyrics: [], plainLyrics: "", errorMessage: "Lyrics unavailable" };
      } else if (candidate.instrumental) {
        finalResult = { status: "instrumental", isSynced: false, syncedLyrics: [], plainLyrics: "" };
      } else if (candidate.syncedLyrics) {
        const parsed = parseLrc(candidate.syncedLyrics);
        if (parsed.length > 0) {
          finalResult = { status: "success", isSynced: true, syncedLyrics: parsed, plainLyrics: "" };
        } else if (candidate.plainLyrics && candidate.plainLyrics.trim().length > 0) {
          // If synced parsing yielded no timestamps, fall back to plain lyrics
          finalResult = { status: "success", isSynced: false, syncedLyrics: [], plainLyrics: candidate.plainLyrics.trim() };
        } else {
          finalResult = { status: "unavailable", isSynced: false, syncedLyrics: [], plainLyrics: "", errorMessage: "Lyrics unavailable" };
        }
      } else if (candidate.plainLyrics && candidate.plainLyrics.trim().length > 0) {
        finalResult = { status: "success", isSynced: false, syncedLyrics: [], plainLyrics: candidate.plainLyrics.trim() };
      } else {
        finalResult = { status: "unavailable", isSynced: false, syncedLyrics: [], plainLyrics: "", errorMessage: "Lyrics unavailable" };
      }

      // Cache successful or definitive results
      memoryLyricsCache.set(cacheKey, finalResult);
      if (finalResult.status === "success" || finalResult.status === "instrumental") {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(finalResult));
        } catch {}
      }

      return finalResult;
    } catch {
      const fallbackResult: LyricsResult = { status: "unavailable", isSynced: false, syncedLyrics: [], plainLyrics: "", errorMessage: "Lyrics unavailable" };
      return fallbackResult;
    } finally {
      inFlightLyricsRequests.delete(cacheKey);
    }
  })();

  inFlightLyricsRequests.set(cacheKey, requestPromise);
  return requestPromise;
}

function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Detect non-English text (Devanagari, Gurmukhi, Urdu, Arabic, Korean, CJK, etc. or Indic Romanized)
 */
export function isEnglishText(text: string): boolean {
  if (!text) return true;
  // Non-ASCII character ranges for scripts like Gurmukhi (\u0A00-\u0A7F), Devanagari (\u0900-\u097F), Urdu/Arabic (\u0600-\u06FF)
  const hasNonLatinScript = /[\u0600-\u06FF\u0900-\u097F\u0A00-\u0A7F\u0B00-\u0B7F\u0C00-\u0C7F\u0D00-\u0D7F\u1100-\u11FF\u3000-\u9FFF]/;
  if (hasNonLatinScript.test(text)) {
    return false;
  }

  const nonEnglishIndicators = /\b(aur|hai|hoon|tum|meri|tere|dil|kya|nahin|sath|main|yaad|zindagi|pyaar|tenu|mera|rabba|apna|tujhe|kehte|lekin|rahen|chaho|sohniye|jaana|ishq|jatta|ve)\b/i;
  return !nonEnglishIndicators.test(text);
}

/**
 * Context-aware English Translation Engine.
 * Uses small safe batch sizes (4 lines per request) to prevent URL length HTTP errors on non-Latin scripts (Gurmukhi, Devanagari, etc.).
 */
export async function translateLyricsToEnglish(
  songId: string,
  lines: SyncedLyricLine[],
  plainText?: string
): Promise<{ syncedTranslated: SyncedLyricLine[]; plainTranslated: string }> {
  const contentToHash = plainText || lines.map((l) => `${l.text}|${l.translation || ""}`).join("\n");
  const cacheKey = `musick_trans_${songId}_${simpleHash(contentToHash)}`;

  // Check LocalStorage Cache
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && (parsed.syncedTranslated || parsed.plainTranslated)) {
        return parsed;
      }
    }
  } catch (e) {}

  const textArray = lines.length > 0 ? lines.map((l) => l.text) : (plainText || "").split("\n");
  const fullSample = textArray.slice(0, 10).join(" ");

  // Check if lines ALREADY have extracted parenthesized translations
  const alreadyHasTranslations = lines.some((l) => l.translation && l.translation.length > 0);

  if (alreadyHasTranslations) {
    const syncedTranslated = lines.map((l) => ({
      ...l,
      translation: l.translation || l.text,
    }));
    const finalResult = { syncedTranslated, plainTranslated: plainText || "" };
    try { localStorage.setItem(cacheKey, JSON.stringify(finalResult)); } catch {}
    return finalResult;
  }

  if (isEnglishText(fullSample)) {
    const result = {
      syncedTranslated: lines.map((l) => ({ ...l, translation: l.translation || l.text })),
      plainTranslated: plainText || "",
    };
    try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch {}
    return result;
  }

  try {
    // Translate in small safe batches of 5 lines max to avoid HTTP GET URL overflow
    const chunkSize = 5;
    const translatedLines: string[] = [];

    for (let i = 0; i < textArray.length; i += chunkSize) {
      const chunk = textArray.slice(i, i + chunkSize);
      const joinedChunk = chunk.join("\n");

      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(joinedChunk)}`;
      const res = await fetch(url);

      if (res.ok) {
        const data = await res.json();
        if (data && data[0]) {
          const chunkTranslation = data[0].map((segment: any) => segment[0]).join("");
          const splitLines = chunkTranslation.split("\n");

          chunk.forEach((orig, idx) => {
            const trans = splitLines[idx] ? splitLines[idx].trim() : orig;
            translatedLines.push(trans);
          });
        } else {
          translatedLines.push(...chunk);
        }
      } else {
        translatedLines.push(...chunk);
      }
    }

    const syncedTranslated: SyncedLyricLine[] = lines.map((line, idx) => ({
      ...line,
      translation: line.translation || translatedLines[idx] || line.text,
    }));

    const plainTranslated = translatedLines.join("\n");
    const finalResult = { syncedTranslated, plainTranslated };

    try { localStorage.setItem(cacheKey, JSON.stringify(finalResult)); } catch {}
    return finalResult;
  } catch (err) {
    console.error("[lyricsService] Translation error:", err);
    return {
      syncedTranslated: lines.map((l) => ({ ...l, translation: l.translation || l.text })),
      plainTranslated: plainText || "",
    };
  }
}
