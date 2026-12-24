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

const NON_LATIN_SCRIPT_REGEX =
  /[\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u0900-\u097F\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B00-\u0B7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0D80-\u0DFF\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u10A0-\u10FF\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const NON_ENGLISH_INDICATORS_REGEX =
  /\b(aur|hai|hoon|tum|meri|tere|dil|kya|nahin|sath|main|yaad|zindagi|pyaar|tenu|mera|rabba|apna|tujhe|kehte|lekin|rahen|chaho|sohniye|jaana|ishq|jatta|ve)\b/i;

const ADLIB_OR_SECTION_MARKER_REGEX =
  /^(?:\d+x|x\d+|repeat|chorus|intro|outro|bridge|hook|verse|pre-?chorus|instrumental|music|yeah+|ooh+|ahh+|uh+|hey+|ayy+|ha+|woah+|oh+)[!.,?\s]*$/i;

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

    // Ignore adlibs / section markers like "(Yeah!)", "(x2)", "(Chorus)"
    if (ADLIB_OR_SECTION_MARKER_REGEX.test(trans)) {
      return { text: rawText };
    }

    // Verify if inner bracket text looks like an English translation (Latin characters, no non-Latin script)
    if (/[a-zA-Z]/.test(trans) && !NON_LATIN_SCRIPT_REGEX.test(trans)) {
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

export interface TranslationResult {
  syncedTranslated: SyncedLyricLine[];
  plainTranslated: string;
  failed?: boolean;
}

const memoryTranslationCache = new Map<string, TranslationResult>();
const inFlightTranslationRequests = new Map<string, Promise<TranslationResult>>();

function hasNonLatinScript(text: string): boolean {
  return Boolean(text && NON_LATIN_SCRIPT_REGEX.test(text));
}

/**
 * Detect dominant non-Latin script language code for accurate translation (especially on mixed-script lines).
 */
function detectScriptLanguage(text: string): string {
  if (!text) return "auto";
  if (/[\u0A00-\u0A7F]/.test(text)) return "pa"; // Gurmukhi (Punjabi)
  if (/[\u0900-\u097F]/.test(text)) return "hi"; // Devanagari (Hindi/Marathi/etc.)
  if (/[\u0980-\u09FF]/.test(text)) return "bn"; // Bengali/Assamese
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu"; // Gujarati
  if (/[\u0B00-\u0B7F]/.test(text)) return "or"; // Odia
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta"; // Tamil
  if (/[\u0C00-\u0C7F]/.test(text)) return "te"; // Telugu
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn"; // Kannada
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml"; // Malayalam
  if (/[\u0D80-\u0DFF]/.test(text)) return "si"; // Sinhala
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) {
    // Let Google auto-detect Arabic / Persian / Urdu / Shahmukhi (pa-Arab) accurately
    return "auto";
  }
  if (/[\u0E00-\u0E7F]/.test(text)) return "th"; // Thai
  if (/[\u0E80-\u0EFF]/.test(text)) return "lo"; // Lao
  if (/[\u1000-\u109F]/.test(text)) return "my"; // Myanmar
  if (/[\u10A0-\u10FF]/.test(text)) return "ka"; // Georgian
  if (/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/.test(text)) return "ko"; // Korean
  if (/[\u3040-\u30FF]/.test(text)) return "ja"; // Japanese (Hiragana/Katakana)
  if (/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(text)) return "zh-CN"; // Chinese/CJK
  if (/[\u0370-\u03FF]/.test(text)) return "el"; // Greek
  if (/[\u0590-\u05FF]/.test(text)) return "he"; // Hebrew
  return "auto"; // Cyrillic / Latin-script non-English / mixed
}

/**
 * Detect non-English text (Devanagari, Gurmukhi, Urdu, Arabic, Korean, CJK, etc. or Indic Romanized)
 */
export function isEnglishText(text: string): boolean {
  if (!text) return true;
  if (hasNonLatinScript(text)) {
    return false;
  }
  return !NON_ENGLISH_INDICATORS_REGEX.test(text);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeForComparison(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Group unique lines into chunks bounded by both character count and line count.
 */
function buildTranslationChunks(lines: string[], maxChars = 1200, maxLines = 30): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const line of lines) {
    const addedLen = line.length + (current.length > 0 ? 1 : 0);
    if (current.length > 0 && (current.length >= maxLines || currentLen + addedLen > maxChars)) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(line);
    currentLen += addedLen;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Primary translator: Google Translate GTX endpoint via POST (avoids URL length limits and sends fewer requests).
 */
async function callGoogleGtxPost(text: string, sourceLang: string): Promise<string | null> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=en&dt=t`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({ q: text }).toString(),
  });
  if (res.status === 429) {
    throw new Error("RATE_LIMITED");
  }
  if (!res.ok) return null;

  const data = await res.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    const joined = data[0]
      .map((segment: any) => (Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : ""))
      .join("");
    return joined.trim().length > 0 ? joined : null;
  }
  return null;
}

/**
 * Fallback 1: Google dict-chrome-ex endpoint via POST.
 */
async function callGoogleDictChromeExPost(text: string, sourceLang: string): Promise<string | null> {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sourceLang)}&tl=en`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({ q: text }).toString(),
  });
  if (!res.ok) return null;

  const data = await res.json();
  if (Array.isArray(data) && data.length > 0) {
    const first = data[0];
    if (typeof first === "string" && first.trim()) return first;
    if (Array.isArray(first) && typeof first[0] === "string" && first[0].trim()) return first[0];
  }
  return null;
}

/**
 * Fallback 2: MyMemory API per line (requires explicit source language, high quality for Punjabi/Hindi).
 */
async function callMyMemoryLine(line: string, sourceLang: string): Promise<string | null> {
  if (!sourceLang || sourceLang === "auto") return null;
  if (line.length > 450) return null;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(line)}&langpair=${encodeURIComponent(sourceLang)}|en`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const translated = data?.responseData?.translatedText;
  if (typeof translated === "string" && translated.trim().length > 0) {
    if (data?.responseStatus === 200 || data?.responseStatus === "200") {
      return translated.trim();
    }
  }
  return null;
}

/**
 * Translate a single chunk with endpoint fallbacks and exact line-count verification.
 */
async function translateChunkToEnglish(
  chunk: string[],
  sourceLang: string
): Promise<{ lines: string[]; ok: boolean }> {
  const joined = chunk.join("\n");

  const tryParseAligned = (translatedText: string | null): string[] | null => {
    if (!translatedText) return null;
    const split = translatedText.replace(/\r\n/g, "\n").split("\n");
    if (split.length === chunk.length) {
      return split.map((line, i) => line.trim() || chunk[i]);
    }
    return null;
  };

  // Attempt 1: Google GTX POST (with single retry on 429)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await callGoogleGtxPost(joined, sourceLang);
      const aligned = tryParseAligned(result);
      if (aligned) return { lines: aligned, ok: true };
      break; // got response but line count mismatch -> try fallback or split
    } catch (err: any) {
      if (err?.message === "RATE_LIMITED" && attempt === 0) {
        await delay(300);
        continue;
      }
      break;
    }
  }

  // Attempt 2: Google dict-chrome-ex POST
  try {
    const result = await callGoogleDictChromeExPost(joined, sourceLang);
    const aligned = tryParseAligned(result);
    if (aligned) return { lines: aligned, ok: true };
  } catch {}

  // If multiple lines failed alignment, split in half recursively to guarantee 1:1 alignment
  if (chunk.length > 1) {
    const mid = Math.ceil(chunk.length / 2);
    const left = await translateChunkToEnglish(chunk.slice(0, mid), sourceLang);
    await delay(100);
    const right = await translateChunkToEnglish(chunk.slice(mid), sourceLang);
    return {
      lines: [...left.lines, ...right.lines],
      ok: left.ok && right.ok,
    };
  }

  // Attempt 3: MyMemory fallback for single line when sourceLang is known
  if (sourceLang !== "auto") {
    try {
      const single = await callMyMemoryLine(chunk[0], sourceLang);
      if (single) return { lines: [single], ok: true };
    } catch {}
  }

  return { lines: [...chunk], ok: false };
}

/**
 * Context-aware English Translation Engine.
 * - Deduplicates repeated lines (chorus lines translated once).
 * - Groups lines by detected script language so mixed-script songs (e.g. Punjabi + Hindi + English) translate accurately.
 * - Uses POST requests to prevent URL overflow on non-Latin scripts and minimize rate-limiting (HTTP 429).
 * - Falls back across multiple CORS-friendly endpoints and never caches failed results.
 */
export async function translateLyricsToEnglish(
  songId: string,
  lines: SyncedLyricLine[],
  plainText?: string
): Promise<TranslationResult> {
  const safeSongId = (songId || "unknown").trim();
  const contentToHash = plainText || lines.map((l) => `${l.text}|${l.translation || ""}`).join("\n");
  const cacheKey = `musick_trans_v3_${safeSongId}_${simpleHash(contentToHash)}`;

  // 1. Check in-memory cache
  if (memoryTranslationCache.has(cacheKey)) {
    return memoryTranslationCache.get(cacheKey)!;
  }

  // 2. Check LocalStorage Cache
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed: TranslationResult = JSON.parse(cached);
      if (parsed && !parsed.failed && (parsed.syncedTranslated || parsed.plainTranslated)) {
        memoryTranslationCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {}

  // 3. Deduplicate in-flight requests for the same song + content
  if (inFlightTranslationRequests.has(cacheKey)) {
    return inFlightTranslationRequests.get(cacheKey)!;
  }

  const requestPromise = (async (): Promise<TranslationResult> => {
    const isSynced = lines.length > 0;
    const textArray = isSynced ? lines.map((l) => l.text) : (plainText || "").split("\n");
    const nonEmptyCount = textArray.filter((t) => t.trim().length > 0).length;

    // Only treat inline parenthesized translations as authoritative if MOST lines already have them.
    // This prevents a single adlib line like "(Yeah!)" from blocking translation of the entire song.
    const existingTransCount = isSynced
      ? lines.filter((l) => l.translation && l.translation.trim().length > 0 && !ADLIB_OR_SECTION_MARKER_REGEX.test(l.translation.trim())).length
      : 0;
    const trustInlineTranslations = nonEmptyCount > 0 && existingTransCount / nonEmptyCount >= 0.6;

    // If the song contains non-English Romanized lyrics, translate ALL Latin lines in one batch
    // so Google gets full-song context (e.g., Softly: "Paise jyada dedugi" won't be skipped).
    const romanizedIndicatorLines = textArray.filter((t) => {
      const tr = (t || "").trim();
      return tr && !hasNonLatinScript(tr) && !isEnglishText(tr);
    }).length;
    const songLooksRomanizedNonEnglish =
      romanizedIndicatorLines >= 2 ||
      (nonEmptyCount > 0 && romanizedIndicatorLines / nonEmptyCount >= 0.1);

    // Collect unique non-empty lines that need translation, grouped by script language
    const groupsByLang = new Map<string, string[]>();
    const seenByLang = new Map<string, Set<string>>();
    let anyNonLatinInput = false;

    for (let i = 0; i < textArray.length; i++) {
      const trimmed = (textArray[i] || "").trim();
      if (!trimmed) continue;

      if (trustInlineTranslations && isSynced && lines[i]?.translation?.trim()) {
        continue;
      }

      const lineHasNonLatin = hasNonLatinScript(trimmed);
      if (lineHasNonLatin) anyNonLatinInput = true;

      if (
        !lineHasNonLatin &&
        !songLooksRomanizedNonEnglish &&
        isEnglishText(trimmed)
      ) {
        continue;
      }

      const lang = detectScriptLanguage(trimmed);
      if (!seenByLang.has(lang)) {
        seenByLang.set(lang, new Set());
        groupsByLang.set(lang, []);
      }
      const seen = seenByLang.get(lang)!;
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        groupsByLang.get(lang)!.push(trimmed);
      }
    }

    // Nothing needs translation (either fully English or already has inline translations)
    if (groupsByLang.size === 0) {
      const result: TranslationResult = {
        syncedTranslated: lines.map((l) => ({ ...l, translation: l.translation || l.text })),
        plainTranslated: plainText || "",
      };
      memoryTranslationCache.set(cacheKey, result);
      try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch {}
      return result;
    }

    const translatedMap = new Map<string, string>();
    let allChunksOk = true;
    let anyChunkOk = false;
    let groupIndex = 0;

    try {
      for (const [lang, uniqueLines] of groupsByLang.entries()) {
        const chunks = buildTranslationChunks(uniqueLines);
        for (const chunk of chunks) {
          if (groupIndex > 0) {
            await delay(120);
          }
          groupIndex++;

          const { lines: translatedChunk, ok } = await translateChunkToEnglish(chunk, lang);
          if (ok) anyChunkOk = true;
          else allChunksOk = false;

          chunk.forEach((orig, idx) => {
            const trans = translatedChunk[idx]?.trim();
            if (trans) {
              translatedMap.set(orig, trans);
            }
          });
        }
      }

      const syncedTranslated: SyncedLyricLine[] = lines.map((line) => {
        const trimmed = line.text.trim();
        const apiTrans = translatedMap.get(trimmed);
        if (trustInlineTranslations && line.translation?.trim()) {
          return { ...line, translation: line.translation.trim() };
        }
        return {
          ...line,
          translation: apiTrans || (trustInlineTranslations ? line.translation : undefined) || line.text,
        };
      });

      const plainTranslatedLines = textArray.map((orig) => {
        const trimmed = orig.trim();
        if (!trimmed) return "";
        return translatedMap.get(trimmed) || orig;
      });
      const plainTranslated = plainTranslatedLines.join("\n");

      // Verify at least one non-Latin line actually changed before caching permanently
      let nonLatinChanged = false;
      if (anyNonLatinInput) {
        for (const [orig, trans] of translatedMap.entries()) {
          if (hasNonLatinScript(orig) && normalizeForComparison(orig) !== normalizeForComparison(trans)) {
            nonLatinChanged = true;
            break;
          }
        }
      }

      const shouldCache = allChunksOk && (!anyNonLatinInput || nonLatinChanged);
      const finalResult: TranslationResult = {
        syncedTranslated,
        plainTranslated,
        ...(!anyChunkOk ? { failed: true } : {}),
      };

      if (shouldCache) {
        memoryTranslationCache.set(cacheKey, finalResult);
        try { localStorage.setItem(cacheKey, JSON.stringify(finalResult)); } catch {}
      }

      return finalResult;
    } catch (err) {
      console.error("[lyricsService] Translation error:", err);
      return {
        syncedTranslated: lines.map((l) => ({ ...l, translation: l.translation || l.text })),
        plainTranslated: plainText || "",
        failed: true,
      };
    }
  })();

  inFlightTranslationRequests.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightTranslationRequests.delete(cacheKey);
  }
}
