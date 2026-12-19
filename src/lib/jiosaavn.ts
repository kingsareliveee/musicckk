import type { Song } from "../store/usePlayerStore";
import {
  isOnCellularNetwork,
  useSettingsStore,
  type AudioQualityOption,
  type DownloadQualityOption,
} from "../store/useSettingsStore";

const JIOSAAVN_BASE_URL = "https://jiosaavnapi-six.vercel.app";

type JioImage = { url?: string; quality?: string };
type JioDownload = { url?: string; quality?: string };

type JioSongItem = {
  id?: string;
  name?: string;
  duration?: string | number;
  image?: JioImage[];
  downloadUrl?: JioDownload[];
  artists?: { primary?: Array<{ name?: string }> };
  album?: { name?: string };
};

type JioPlaylistItem = {
  id?: string;
  name?: string;
  title?: string;
  image?: JioImage[];
  songs?: JioSongItem[];
  songCount?: string | number;
  user?: { name?: string };
  subtitle?: string;
};

type JioArtistItem = {
  id?: string;
  name?: string;
  image?: JioImage[];
};

function toSeconds(value: string | number | undefined): number {
  if (typeof value === "number") return value;
  if (!value) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function secondsToDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return "0:00";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function isValidMediaImageUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (
    lower.includes("artist-default") ||
    lower.includes("_i/3.0/") ||
    lower.includes("default_artist") ||
    lower.includes("no-image")
  ) {
    return false;
  }
  return true;
}

function pickImage(images?: JioImage[]): string {
  if (!Array.isArray(images) || images.length === 0) return "";
  const validImages = images.filter((img) => isValidMediaImageUrl(img?.url));
  if (validImages.length === 0) return "";
  const preferred = ["500x500", "150x150", "50x50"];
  for (const q of preferred) {
    const found = validImages.find((img) => img.quality === q && img.url);
    if (found?.url) return found.url;
  }
  return validImages[validImages.length - 1]?.url || validImages[0]?.url || "";
}

function getQualityPreferenceOrder(
  quality: AudioQualityOption | DownloadQualityOption
): string[] {
  switch (quality) {
    case "Data Saver":
      return ["48kbps", "96kbps", "12kbps", "160kbps", "320kbps"];
    case "Normal":
      return ["160kbps", "96kbps", "320kbps", "48kbps", "12kbps"];
    case "Very High":
    case "High":
    default:
      return ["320kbps", "160kbps", "96kbps", "48kbps", "12kbps"];
  }
}

function resolveEffectiveStreamingQuality(): AudioQualityOption {
  const { audioQuality, wifiOnlyHighQuality } = useSettingsStore.getState();
  if (audioQuality === "High" && wifiOnlyHighQuality && isOnCellularNetwork()) {
    return "Normal";
  }
  return audioQuality;
}

function pickDownloadUrl(
  urls?: JioDownload[],
  qualityOverride?: AudioQualityOption | DownloadQualityOption
): string {
  if (!Array.isArray(urls) || urls.length === 0) return "";
  const effective = qualityOverride || resolveEffectiveStreamingQuality();
  const preferred = getQualityPreferenceOrder(effective);
  for (const q of preferred) {
    const found = urls.find((u) => u.quality === q && u.url);
    if (found?.url) return found.url;
  }
  return urls[urls.length - 1]?.url || urls[0]?.url || "";
}

function extractResults(payload: unknown): unknown[] {
  const data = payload as {
    data?: { results?: unknown[] } | unknown[];
    results?: unknown[];
  };

  if (Array.isArray((data.data as { results?: unknown[] })?.results)) {
    return (data.data as { results?: unknown[] }).results || [];
  }
  if (Array.isArray(data.results)) return data.results;
  if (Array.isArray(data.data)) return data.data;
  return [];
}

function normalizeSong(item: JioSongItem): Song {
  const artist =
    item.artists?.primary
      ?.map((a) => a.name)
      .filter(Boolean)
      .join(", ") || "Unknown Artist";

  const songId = item.id || "";

  return {
    videoId: songId,
    title: item.name || "Unknown Title",
    artist,
    duration: secondsToDuration(toSeconds(item.duration)),
    thumbnail: pickImage(item.image),
    streamUrl: pickDownloadUrl(item.downloadUrl),
    provider: "jiosaavn",
    providerSongId: songId,
    album: item.album?.name || "",
  };
}

async function fetchJson(path: string): Promise<unknown> {
  const now = Date.now();
  const cached = apiResponseCache.get(path);
  if (cached && now - cached.timestamp < API_CACHE_TTL_MS) {
    return cached.data;
  }

  const existingInFlight = apiInFlightRequests.get(path);
  if (existingInFlight) {
    return existingInFlight;
  }

  const req = (async () => {
    const res = await fetch(`${JIOSAAVN_BASE_URL}${path}`);
    if (!res.ok) {
      throw new Error(`JioSaavn API request failed: ${res.status}`);
    }
    const data = await res.json();
    apiResponseCache.set(path, { timestamp: Date.now(), data });
    if (apiResponseCache.size > 150) {
      const oldestKey = apiResponseCache.keys().next().value;
      if (oldestKey) apiResponseCache.delete(oldestKey);
    }
    return data;
  })();

  apiInFlightRequests.set(path, req);
  try {
    return await req;
  } finally {
    apiInFlightRequests.delete(path);
  }
}

const API_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const apiResponseCache = new Map<string, { timestamp: number; data: unknown }>();
const apiInFlightRequests = new Map<string, Promise<unknown>>();

export async function searchSongs(query: string, limit = 15): Promise<Song[]> {
  const data = await fetchJson(
    `/api/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
  );
  const results = extractResults(data) as JioSongItem[];
  return results.map(normalizeSong).filter((s) => s.videoId);
}

export async function searchArtists(
  query: string,
  limit = 8,
): Promise<
  Array<{ id: string; name: string; thumbnail: string; verified: boolean }>
> {
  const data = await fetchJson(
    `/api/search/artists?query=${encodeURIComponent(query)}&limit=${limit}`,
  );
  const results = extractResults(data) as JioArtistItem[];
  const qLower = query.trim().toLowerCase();
  return results
    .map((artist) => ({
      id: artist.id || artist.name || "",
      name: artist.name || "Unknown Artist",
      thumbnail: pickImage(artist.image),
      verified: true,
    }))
    .filter((a) => a.id)
    .sort((a, b) => {
      const aExact = a.name.toLowerCase() === qLower ? 2 : a.name.toLowerCase().startsWith(qLower) ? 1 : 0;
      const bExact = b.name.toLowerCase() === qLower ? 2 : b.name.toLowerCase().startsWith(qLower) ? 1 : 0;
      const aImg = a.thumbnail ? 1 : 0;
      const bImg = b.thumbnail ? 1 : 0;
      return bExact - aExact || bImg - aImg;
    });
}

export async function searchPlaylists(
  query: string,
  limit = 10,
): Promise<
  Array<{
    id: string;
    title: string;
    author: string;
    thumbnail: string;
    videoCount: string;
  }>
> {
  const data = await fetchJson(
    `/api/search/playlists?query=${encodeURIComponent(query)}&limit=${limit}`,
  );
  const results = extractResults(data) as JioPlaylistItem[];
  return results
    .map((playlist) => ({
      id: playlist.id || "",
      title: playlist.name || playlist.title || "Playlist",
      author: playlist.user?.name || playlist.subtitle || "JioSaavn",
      thumbnail: pickImage(playlist.image),
      videoCount: `${playlist.songCount || 0} songs`,
    }))
    .filter((p) => p.id);
}

export async function searchAll(query: string): Promise<{
  songs: Song[];
  playlists: Array<{
    id: string;
    title: string;
    author: string;
    thumbnail: string;
    videoCount: string;
  }>;
  artists: Array<{
    id: string;
    name: string;
    thumbnail: string;
    verified: boolean;
  }>;
}> {
  const [songs, playlists, artists] = await Promise.all([
    searchSongs(query, 20),
    searchPlaylists(query, 10),
    searchArtists(query, 8),
  ]);

  return { songs, playlists, artists };
}

export async function getSongById(
  id: string,
  qualityOverride?: AudioQualityOption | DownloadQualityOption
): Promise<Song | null> {
  if (!id) return null;

  const normalizeWithQuality = (item: JioSongItem): Song => {
    const base = normalizeSong(item);
    return {
      ...base,
      streamUrl: pickDownloadUrl(item.downloadUrl, qualityOverride) || base.streamUrl,
    };
  };

  // 1. Try primary endpoint: /api/songs?id=...
  try {
    const data = await fetchJson(`/api/songs?id=${encodeURIComponent(id)}`);
    const results = extractResults(data) as JioSongItem[];
    if (results.length > 0) return normalizeWithQuality(results[0]);

    const payload = data as { data?: unknown };
    const single =
      payload.data && !Array.isArray(payload.data) ? payload.data : null;
    if (single && typeof single === "object") {
      return normalizeWithQuality(single as JioSongItem);
    }
  } catch {
    // 2. Fallback: try /api/songs?ids=... if primary endpoint returned error
    try {
      const data = await fetchJson(`/api/songs?ids=${encodeURIComponent(id)}`);
      const results = extractResults(data) as JioSongItem[];
      if (results.length > 0) return normalizeWithQuality(results[0]);
    } catch {}
  }

  return null;
}

export function clearJioSaavnMemoryCache(): void {
  apiResponseCache.clear();
  apiInFlightRequests.clear();
  memoryPopularCache = null;
  try {
    localStorage.removeItem(POPULAR_CACHE_KEY);
  } catch {}
}

export async function getPlaylistById(id: string): Promise<{
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  songs: Song[];
}> {
  const data = await fetchJson(`/api/playlists?id=${encodeURIComponent(id)}`);

  const payload = data as { data?: unknown };
  const candidate = Array.isArray(payload.data)
    ? payload.data[0]
    : payload.data || data;
  const playlistData = (candidate || {}) as JioPlaylistItem & {
    list?: JioSongItem[];
    user?: { name?: string };
    subtitle?: string;
    image?: JioImage[];
  };

  const songsRaw = Array.isArray(playlistData.songs)
    ? playlistData.songs
    : Array.isArray(playlistData.list)
      ? playlistData.list
      : [];

  return {
    id: playlistData.id || id,
    title: playlistData.name || playlistData.title || "Playlist",
    author: playlistData.user?.name || playlistData.subtitle || "JioSaavn",
    thumbnail: pickImage(playlistData.image),
    songs: songsRaw.map(normalizeSong).filter((s: Song) => s.videoId),
  };
}

/**
 * Fetch songs belonging to an album.
 */
export interface AlbumItem {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  year?: string;
}

export async function searchAlbums(
  query: string,
  limit = 6
): Promise<AlbumItem[]> {
  try {
    const data = await fetchJson(
      `/api/search/albums?query=${encodeURIComponent(query)}&limit=${limit}`
    );
    const results = extractResults(data) as Array<{
      id?: string;
      name?: string;
      title?: string;
      year?: string;
      image?: JioImage[];
      artists?: { primary?: Array<{ name?: string }> };
    }>;
    return results
      .map((a) => ({
        id: a.id || "",
        title: a.name || a.title || "Album",
        artist:
          a.artists?.primary
            ?.map((x) => x.name)
            .filter(Boolean)
            .join(", ") || query,
        thumbnail: pickImage(a.image),
        year: a.year || "",
      }))
      .filter((a) => a.id);
  } catch {
    return [];
  }
}

export async function getAlbumById(albumId: string): Promise<{
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  songs: Song[];
} | null> {
  if (!albumId) return null;
  try {
    const albumData = await fetchJson(`/api/albums?id=${encodeURIComponent(albumId)}`);
    const payload = albumData as { data?: any };
    const candidate = payload.data || albumData;
    const songsRaw = Array.isArray(candidate?.songs)
      ? candidate.songs
      : Array.isArray(candidate?.list)
      ? candidate.list
      : [];
    return {
      id: candidate?.id || albumId,
      title: candidate?.name || candidate?.title || "Album",
      artist:
        candidate?.artists?.primary?.map((a: any) => a.name).filter(Boolean).join(", ") ||
        "Artist",
      thumbnail: pickImage(candidate?.image),
      songs: songsRaw.map(normalizeSong).filter((s: Song) => s.videoId),
    };
  } catch {
    return null;
  }
}

export async function getAlbumSongs(albumName: string, artistName?: string): Promise<Song[]> {
  if (!albumName || !albumName.trim()) return [];

  const cleanAlbum = albumName.replace(/\s*\(official.*?\)\s*/gi, "").trim();
  const cleanArtist = artistName ? artistName.split(/,|feat\.|ft\.|&/i)[0].trim() : "";

  try {
    const query = cleanArtist ? `${cleanAlbum} ${cleanArtist}` : cleanAlbum;
    const albumSearch = await fetchJson(`/api/search/albums?query=${encodeURIComponent(query)}&limit=3`);
    const results = extractResults(albumSearch) as any[];

    if (results && results.length > 0 && results[0]?.id) {
      const albumData = await fetchJson(`/api/albums?id=${encodeURIComponent(results[0].id)}`);
      const payload = albumData as { data?: any };
      const candidate = payload.data || albumData;
      const songsRaw = Array.isArray(candidate?.songs)
        ? candidate.songs
        : Array.isArray(candidate?.list)
        ? candidate.list
        : [];

      const parsed = songsRaw.map(normalizeSong).filter((s: Song) => s.videoId);
      if (parsed.length > 0) return parsed;
    }
  } catch {}

  // Fallback: search songs by album
  try {
    const songs = await searchSongs(`${cleanAlbum} songs`, 10);
    return songs.filter(
      (s) => s.album && s.album.toLowerCase().includes(cleanAlbum.toLowerCase())
    );
  } catch {
    return [];
  }
}

// ── POPULAR SONGS CACHING (TTL: 20 minutes) ───────────────────────────
const POPULAR_CACHE_KEY = "musick_popular_songs_cache_v2";
const POPULAR_CACHE_TTL = 20 * 60 * 1000; // 20 minutes

let memoryPopularCache: { timestamp: number; songs: Song[] } | null = null;
let inFlightPopularRequest: Promise<Song[]> | null = null;

export async function getPopularSongs(forceRefresh = false): Promise<Song[]> {
  const now = Date.now();

  // 1. Check in-memory cache
  if (
    !forceRefresh &&
    memoryPopularCache &&
    now - memoryPopularCache.timestamp < POPULAR_CACHE_TTL &&
    memoryPopularCache.songs.length > 0
  ) {
    return memoryPopularCache.songs;
  }

  // 2. Check localStorage cache
  if (!forceRefresh) {
    try {
      const stored = localStorage.getItem(POPULAR_CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (
          parsed &&
          typeof parsed.timestamp === "number" &&
          Array.isArray(parsed.songs) &&
          parsed.songs.length > 0
        ) {
          if (now - parsed.timestamp < POPULAR_CACHE_TTL) {
            memoryPopularCache = parsed;
            return parsed.songs;
          }
        }
      }
    } catch {}
  }

  // 3. Deduplicate concurrent in-flight requests
  if (inFlightPopularRequest) {
    return inFlightPopularRequest;
  }

  inFlightPopularRequest = (async (): Promise<Song[]> => {
    try {
      let songsList: Song[] = [];

      // Fetch official Top 50 / Trending Charts from JioSaavn
      const [topTrendingPlaylists, topIndiaPlaylists, topPunjabiPlaylists, topEnglishPlaylists] =
        await Promise.allSettled([
          searchPlaylists("Trending Today", 2),
          searchPlaylists("India Superhits Top 50", 2),
          searchPlaylists("Top 50 Punjabi", 2),
          searchPlaylists("Top 50 English", 2),
        ]);

      const candidatePlaylistIds: string[] = [];
      const collectPlaylists = (res: PromiseSettledResult<any[]>) => {
        if (res.status === "fulfilled" && Array.isArray(res.value)) {
          for (const pl of res.value) {
            if (pl?.id && !candidatePlaylistIds.includes(pl.id)) {
              candidatePlaylistIds.push(pl.id);
            }
          }
        }
      };

      collectPlaylists(topTrendingPlaylists);
      collectPlaylists(topIndiaPlaylists);
      collectPlaylists(topPunjabiPlaylists);
      collectPlaylists(topEnglishPlaylists);

      // Fetch actual playlist items
      for (const plId of candidatePlaylistIds.slice(0, 4)) {
        try {
          const detail = await getPlaylistById(plId);
          if (detail?.songs?.length) {
            songsList.push(...detail.songs);
          }
        } catch {}
        if (songsList.length >= 35) break;
      }

      // Fallback search if playlists returned few songs
      if (songsList.length < 15) {
        try {
          const trending = await searchSongs("Latest Hits", 15);
          songsList.push(...trending);
        } catch {}
      }

      // Deduplicate and clean titles
      const seen = new Set<string>();
      const unique: Song[] = [];

      for (const song of songsList) {
        if (!song.videoId || seen.has(song.videoId)) continue;
        seen.add(song.videoId);

        const cleanedTitle = song.title
          .replace(/\s*\(official.*?\)\s*/gi, "")
          .replace(/\s*\[official.*?\]\s*/gi, "")
          .replace(/^trending\s*[:-]?\s*/gi, "")
          .trim();

        unique.push({ ...song, title: cleanedTitle || song.title });
        if (unique.length >= 25) break;
      }

      if (unique.length > 0) {
        const cacheObj = { timestamp: Date.now(), songs: unique };
        memoryPopularCache = cacheObj;
        try {
          localStorage.setItem(POPULAR_CACHE_KEY, JSON.stringify(cacheObj));
        } catch {}
        return unique;
      }

      throw new Error("No popular songs found");
    } catch (err) {
      console.warn("[jiosaavn] Popular songs fetch failed, using fallback cache:", err);
      try {
        const stored = localStorage.getItem(POPULAR_CACHE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && Array.isArray(parsed.songs) && parsed.songs.length > 0) {
            memoryPopularCache = parsed;
            return parsed.songs;
          }
        }
      } catch {}
      return [];
    } finally {
      inFlightPopularRequest = null;
    }
  })();

  return inFlightPopularRequest;
}

export async function getRecommendations(params: {
  artistsCsv?: string;
  genresCsv?: string;
  languagesCsv?: string;
}): Promise<{
  songs: Song[];
  artists: Array<{
    id: string;
    name: string;
    thumbnail: string;
    verified: boolean;
  }>;
  playlists: Array<{
    id: string;
    title: string;
    author: string;
    thumbnail: string;
    videoCount: string;
  }>;
  albums: Array<{
    id: string;
    title: string;
    author: string;
    thumbnail: string;
    videoCount: string;
  }>;
  metadata: { forYouArtist: string; trendingGenre: string };
}> {
  const selectedArtists =
    params.artistsCsv
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) || [];
  const selectedGenres =
    params.genresCsv
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) || [];
  const selectedLanguages =
    params.languagesCsv
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) || [];

  const artist = selectedArtists[0] || "Arijit Singh";
  const genre = selectedGenres[0] || "Bollywood";
  const language = selectedLanguages[0] || "Hindi";

  const [songs, artists, playlists, albums] = await Promise.all([
    searchSongs(`${artist} songs`, 12),
    searchArtists(artist, 8),
    searchPlaylists(`${language} ${genre}`, 8),
    searchPlaylists(`${artist} album`, 8),
  ]);

  return {
    songs,
    artists,
    playlists,
    albums,
    metadata: {
      forYouArtist: artist,
      trendingGenre: genre,
    },
  };
}
