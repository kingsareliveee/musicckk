import {
  searchArtists as jioSearchArtists,
  searchSongs as jioSearchSongs,
  searchAlbums as jioSearchAlbums,
  type AlbumItem,
} from "../lib/jiosaavn";
import { getDislikedSongs } from "../lib/dislikedSongs";
import type { Song } from "../store/usePlayerStore";
import {
  buildBlockedTitleSet,
  filterUniqueTitleTracks,
  makeTrackKey,
} from "../utils/trackNormalization";
import { ARTIST_PROFILES, getProfileForArtist } from "../utils/smartRecommendations";
import { searchDeezerArtist } from "../utils/deezerJsonp";
import {
  appendStoredEvent,
  getStoredHiddenTracks,
  getStoredSeedArtists,
  setStoredSeedArtists,
} from "../utils/storage";
import { useSettingsStore } from "../store/useSettingsStore";

export type UserEventType =
  | "seed_selected"
  | "track_liked"
  | "added_to_playlist"
  | "play_completed"
  | "skip_early"
  | "track_hidden";

const EVENT_WEIGHTS: Record<UserEventType, number> = {
  seed_selected: 5,
  track_liked: 4,
  added_to_playlist: 4,
  play_completed: 3,
  skip_early: -3,
  track_hidden: -100,
};

export interface SeedArtist {
  artist_name: string;
  artist_image: string;
}

export interface HomeRecommendationsResponse {
  madeForYou: Song[];
  becauseYouLiked: Array<{ artist: string; tracks: Song[] }>;
  albums: AlbumItem[];
}

const LOCAL_SEEDS_KEY = "musick-user-seed-artists";
const LOCAL_EVENTS_KEY = "musick-user-events";

export function logUserEvent(
  eventType: UserEventType,
  trackName: string,
  artistName: string
): void {
  const trackKey = makeTrackKey(artistName, trackName);
  const weight = EVENT_WEIGHTS[eventType];

  try {
    appendStoredEvent({
      trackKey,
      trackName,
      artistName,
      eventType,
      weight,
    });
    const raw = localStorage.getItem(LOCAL_EVENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    list.unshift({
      track_key: trackKey,
      track_name: trackName,
      artist_name: artistName,
      event_type: eventType,
      weight,
      created_at: new Date().toISOString(),
    });
    localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(list.slice(0, 500)));
  } catch {
    /* ignore */
  }
}

export function getLocalSeedArtists(): SeedArtist[] {
  try {
    const modern = getStoredSeedArtists();
    if (modern.length > 0) {
      return modern.map((a) => ({
        artist_name: a.name,
        artist_image: a.image,
      }));
    }
    const raw = localStorage.getItem(LOCAL_SEEDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    const legacy = localStorage.getItem("musick-pref-artists");
    if (legacy) {
      return legacy
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((artist_name) => ({ artist_name, artist_image: "" }));
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function fetchUserSeedArtists(): Promise<SeedArtist[]> {
  return getLocalSeedArtists();
}

export async function saveUserSeedArtists(artists: SeedArtist[]): Promise<void> {
  try {
    const now = Date.now();
    setStoredSeedArtists(
      artists.map((a) => ({
        name: a.artist_name,
        image: a.artist_image,
        selectedAt: now,
      }))
    );
    localStorage.setItem(LOCAL_SEEDS_KEY, JSON.stringify(artists));
    localStorage.setItem(
      "musick-pref-artists",
      artists.map((a) => a.artist_name).join(",")
    );
    localStorage.setItem("musick-onboarding-completed", "true");
    artists.forEach((a) => {
      logUserEvent("seed_selected", "Artist Seed", a.artist_name);
    });
  } catch {
    /* ignore */
  }
}

export function getHiddenTrackKeys(): string[] {
  const keys = new Set<string>([
    ...getStoredHiddenTracks(),
    ...getDislikedSongs().map((d) => makeTrackKey(d.artist, d.title)),
  ]);
  try {
    const raw = localStorage.getItem(LOCAL_EVENTS_KEY);
    if (raw) {
      const events = JSON.parse(raw);
      if (Array.isArray(events)) {
        for (const ev of events) {
          if (ev?.event_type === "track_hidden" && ev?.track_key) {
            keys.add(ev.track_key);
          }
        }
      }
    }
  } catch {
    /* ignore */
  }
  return Array.from(keys);
}

const CURATED_GENRE_ARTISTS: Record<string, SeedArtist[]> = {
  All: [
    { artist_name: "Arijit Singh", artist_image: "https://yt3.googleusercontent.com/DcEzZrPCQRSSs47rMbdJ3UJkQUCN3X8SKf8aCnvOgd2BmPihAz-0jBGJgEVh9_P8EiSBVNyixDs=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "The Weeknd", artist_image: "https://yt3.googleusercontent.com/WHvw1ak1FcJaHeEiTmG2iN0dqEjjPxAtT_tA8ruJ3MlNr9I-RHsAur1iAenYeQN_d6LNPH2Z8Ic=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Karan Aujla", artist_image: "https://yt3.googleusercontent.com/Da4zbrS4XLxzb3xVNT14aKr22aBg1blJCuCBppbYglO_uDmElYopgoDk7XV6UWNxthI96XOYrw=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Drake", artist_image: "https://yt3.ggpht.com/ytc/AIdro_lCPp6jFXJWIVHM0fIK5HofL3nyLOsmhu1Ek2OwyppYlOM=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "AP Dhillon", artist_image: "https://yt3.googleusercontent.com/Xu6Ve0v8QGPKbg5M0r6OplEBIYsrJFP26yhs-fYxlYgrrQMG9SYAPeMVqnBs_6ZBzaKGLJZh0A=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Diljit Dosanjh", artist_image: "https://yt3.googleusercontent.com/7EYXXMXY594V8y4sZT2aawmdKgDAGTu5jNm9C-HpR3jY9cZJ0NMxS__nZKBdWZ1PUpJPjc2BAA=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Shubh", artist_image: "https://yt3.googleusercontent.com/97CgNnarowX8Nr0wpZCNg4x--k63vT2NZSNLpjTtBvNlYgFJJIAbiLUrABnok6sM8zk2bUIJ=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "A.R. Rahman", artist_image: "https://yt3.ggpht.com/ytc/AIdro_lfa_HP-vAmKA1j5Q2CBioDqVyClEr6sXREMMM-E7zYFU8=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Taylor Swift", artist_image: "" },
    { artist_name: "Billie Eilish", artist_image: "" },
    { artist_name: "Sidhu Moosewala", artist_image: "https://yt3.ggpht.com/ytc/AIdro_kiQJ0Hhp0O-tdaY1dy81-gSNujjccUlWstnpFr686ZlMk=s240-c-k-c0x00ffffff-no-rj-mo" },
    { artist_name: "Travis Scott", artist_image: "" },
    { artist_name: "Anuv Jain", artist_image: "" },
    { artist_name: "Nusrat Fateh Ali Khan", artist_image: "" },
    { artist_name: "Jagjit Singh", artist_image: "" },
    { artist_name: "Talha Anjum", artist_image: "" },
    { artist_name: "Post Malone", artist_image: "" },
  ],
  "Ghazal & Qawwali": [
    { artist_name: "Nusrat Fateh Ali Khan", artist_image: "" },
    { artist_name: "Rahat Fateh Ali Khan", artist_image: "" },
    { artist_name: "Jagjit Singh", artist_image: "" },
    { artist_name: "Ghulam Ali", artist_image: "" },
    { artist_name: "Pankaj Udhas", artist_image: "" },
    { artist_name: "Mehdi Hassan", artist_image: "" },
    { artist_name: "Abida Parveen", artist_image: "" },
  ],
  Pop: [
    { artist_name: "The Weeknd", artist_image: "" },
    { artist_name: "Taylor Swift", artist_image: "" },
    { artist_name: "Billie Eilish", artist_image: "" },
    { artist_name: "Dua Lipa", artist_image: "" },
    { artist_name: "Olivia Rodrigo", artist_image: "" },
    { artist_name: "Sabrina Carpenter", artist_image: "" },
  ],
  "Hip-Hop": [
    { artist_name: "Drake", artist_image: "" },
    { artist_name: "Travis Scott", artist_image: "" },
    { artist_name: "Kendrick Lamar", artist_image: "" },
    { artist_name: "KRSNA", artist_image: "" },
    { artist_name: "Seedhe Maut", artist_image: "" },
    { artist_name: "Divine", artist_image: "" },
  ],
  Bollywood: [
    { artist_name: "Arijit Singh", artist_image: "" },
    { artist_name: "Atif Aslam", artist_image: "" },
    { artist_name: "Pritam", artist_image: "" },
    { artist_name: "Jubin Nautiyal", artist_image: "" },
    { artist_name: "Darshan Raval", artist_image: "" },
    { artist_name: "Shreya Ghoshal", artist_image: "" },
  ],
  Indie: [
    { artist_name: "Anuv Jain", artist_image: "" },
    { artist_name: "Prateek Kuhad", artist_image: "" },
    { artist_name: "Abdul Hannan", artist_image: "" },
    { artist_name: "Hasan Raheem", artist_image: "" },
    { artist_name: "Kaifi Khalil", artist_image: "" },
    { artist_name: "Lana Del Rey", artist_image: "" },
  ],
  Rock: [
    { artist_name: "Arctic Monkeys", artist_image: "" },
    { artist_name: "Linkin Park", artist_image: "" },
    { artist_name: "Coldplay", artist_image: "" },
    { artist_name: "Tame Impala", artist_image: "" },
    { artist_name: "Radiohead", artist_image: "" },
    { artist_name: "Imagine Dragons", artist_image: "" },
  ],
  Electronic: [
    { artist_name: "Fred again..", artist_image: "" },
    { artist_name: "Daft Punk", artist_image: "" },
    { artist_name: "Calvin Harris", artist_image: "" },
    { artist_name: "Kygo", artist_image: "" },
    { artist_name: "Skrillex", artist_image: "" },
    { artist_name: "ODESZA", artist_image: "" },
  ],
  "R&B": [
    { artist_name: "Frank Ocean", artist_image: "" },
    { artist_name: "SZA", artist_image: "" },
    { artist_name: "The Weeknd", artist_image: "" },
    { artist_name: "Daniel Caesar", artist_image: "" },
    { artist_name: "Brent Faiyaz", artist_image: "" },
    { artist_name: "Khalid", artist_image: "" },
  ],
  "Lo-Fi": [
    { artist_name: "Nujabes", artist_image: "" },
    { artist_name: "J Dilla", artist_image: "" },
    { artist_name: "Joji", artist_image: "" },
    { artist_name: "keshi", artist_image: "" },
    { artist_name: "Cigarettes After Sex", artist_image: "" },
    { artist_name: "Men I Trust", artist_image: "" },
  ],
  Punjabi: [
    { artist_name: "Karan Aujla", artist_image: "" },
    { artist_name: "AP Dhillon", artist_image: "" },
    { artist_name: "Shubh", artist_image: "" },
    { artist_name: "Diljit Dosanjh", artist_image: "" },
    { artist_name: "Sidhu Moosewala", artist_image: "" },
    { artist_name: "Arjan Dhillon", artist_image: "" },
  ],
};

const ARTIST_IMG_CACHE_KEY = "musick-artist-img-cache-v2";

function isUsableArtistImage(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (
    lower.includes("artist-default") ||
    lower.includes("_i/3.0/") ||
    lower.includes("ui-avatars.com")
  ) {
    return false;
  }
  return true;
}

function loadArtistImageCache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ARTIST_IMG_CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveArtistImageCache(name: string, url: string): void {
  if (!isUsableArtistImage(url)) return;
  try {
    const cache = loadArtistImageCache();
    cache[name.toLowerCase()] = url;
    localStorage.setItem(ARTIST_IMG_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}

async function fetchWikipediaArtistImage(artistName: string): Promise<string> {
  try {
    const clean = artistName.replace(/\s+/g, "_");
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(clean)}`
    );
    if (!res.ok) return "";
    const data = await res.json();
    const src = data?.thumbnail?.source || "";
    return isUsableArtistImage(src) ? src : "";
  } catch {
    return "";
  }
}

async function resolveSingleArtistImage(artistName: string): Promise<string> {
  const cached = loadArtistImageCache()[artistName.toLowerCase()];
  if (isUsableArtistImage(cached)) return cached;

  // 1. Try Deezer JSONP first (cleanest high-res circular artist photos)
  try {
    const dz = await searchDeezerArtist(artistName, 3);
    const qLower = artistName.trim().toLowerCase();
    const exactDz = dz.find((a) => a.name.trim().toLowerCase() === qLower) || dz[0];
    const dzImg = exactDz?.picture_medium || exactDz?.picture_big || exactDz?.picture || "";
    if (isUsableArtistImage(dzImg)) {
      saveArtistImageCache(artistName, dzImg);
      return dzImg;
    }
  } catch {
    /* fallback to JioSaavn */
  }

  try {
    const found = await jioSearchArtists(artistName, 5);
    const qLower = artistName.trim().toLowerCase();
    const exactMatch = found.find(
      (a) => a.name.trim().toLowerCase() === qLower && isUsableArtistImage(a.thumbnail)
    );
    const anyValid = exactMatch || found.find((a) => isUsableArtistImage(a.thumbnail));
    if (anyValid?.thumbnail) {
      saveArtistImageCache(artistName, anyValid.thumbnail);
      return anyValid.thumbnail;
    }
  } catch {
    /* fallback to Wikipedia */
  }

  const wikiImg = await fetchWikipediaArtistImage(artistName);
  if (wikiImg) {
    saveArtistImageCache(artistName, wikiImg);
    return wikiImg;
  }

  return "";
}

export function getArtistAvatarFallback(name: string): string {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(
    name
  )}&size=256&background=181818&color=1DB954&bold=true`;
}

export function getInstantArtistsByGenre(genre: string): SeedArtist[] {
  const base = CURATED_GENRE_ARTISTS[genre] || CURATED_GENRE_ARTISTS.All;
  const cache = loadArtistImageCache();
  return base.map((item) => {
    const cached = cache[item.artist_name.toLowerCase()];
    const resolved =
      (isUsableArtistImage(item.artist_image) && item.artist_image) ||
      (isUsableArtistImage(cached) && cached) ||
      getArtistAvatarFallback(item.artist_name);
    return {
      artist_name: item.artist_name,
      artist_image: resolved,
    };
  });
}

export async function hydrateMissingArtistImages(
  artists: SeedArtist[],
  onUpdate: (artistName: string, imageUrl: string) => void
): Promise<void> {
  const missing = artists.filter((a) => !isUsableArtistImage(a.artist_image));
  await Promise.allSettled(
    missing.map(async (item) => {
      const url = await resolveSingleArtistImage(item.artist_name);
      if (url) onUpdate(item.artist_name, url);
    })
  );
}

export async function searchOnboardingArtists(query: string): Promise<SeedArtist[]> {
  try {
    const jio = await jioSearchArtists(query, 12);
    if (jio.length > 0) {
      return jio.map((a) => {
        const usable = isUsableArtistImage(a.thumbnail) ? a.thumbnail : "";
        if (usable) saveArtistImageCache(a.name, usable);
        return {
          artist_name: a.name,
          artist_image: usable || getArtistAvatarFallback(a.name),
        };
      });
    }
  } catch {}

  const qLower = query.toLowerCase();
  const cache = loadArtistImageCache();
  return Object.values(CURATED_GENRE_ARTISTS)
    .flat()
    .filter((a, i, arr) => arr.findIndex((x) => x.artist_name === a.artist_name) === i)
    .filter((a) => a.artist_name.toLowerCase().includes(qLower))
    .map((a) => ({
      artist_name: a.artist_name,
      artist_image:
        (isUsableArtistImage(a.artist_image) && a.artist_image) ||
        cache[a.artist_name.toLowerCase()] ||
        getArtistAvatarFallback(a.artist_name),
    }));
}

export async function fetchArtistsByGenre(genre: string): Promise<SeedArtist[]> {
  return getInstantArtistsByGenre(genre);
}

export async function fetchSimilarArtists(artistName: string): Promise<SeedArtist[]> {
  const profile = getProfileForArtist(artistName);
  const relatedNames =
    profile?.similarArtists?.slice(0, 4) ||
    Object.keys(ARTIST_PROFILES)
      .filter((k) => k.toLowerCase() !== artistName.toLowerCase())
      .slice(0, 4);

  return Promise.all(
    relatedNames.map(async (name) => {
      const url = await resolveSingleArtistImage(name);
      return {
        artist_name: name,
        artist_image: url || getArtistAvatarFallback(name),
      };
    })
  );
}

/**
 * Build personalized Home shelves strictly from the user's selected artists,
 * albums by those artists, liked songs, and recent plays (NO generic "Trending" / "Popular" shelves).
 */
export async function fetchHomeMusicEngine(params: {
  seedArtists: string[];
  likedTracks: Array<{ track: string; artist: string }>;
  hiddenTrackKeys: string[];
  recentTrackTitles: string[];
}): Promise<HomeRecommendationsResponse> {
  const {
    personalised,
    discoverMode,
    useHistory,
    preferSimilar,
    avoidRecent,
  } = useSettingsStore.getState();

  const defaultSeeds = ["Arijit Singh", "The Weeknd", "Karan Aujla"];
  const seeds =
    personalised && params.seedArtists.length > 0
      ? params.seedArtists
      : defaultSeeds;

  const blocked = buildBlockedTitleSet(
    avoidRecent || useHistory ? params.recentTrackTitles : []
  );
  const hiddenSet = new Set(params.hiddenTrackKeys.map((k) => k.toLowerCase()));

  // Expand to similar artists for discovery
  const similarArtistNames = new Set<string>();
  if (preferSimilar) {
    seeds.slice(0, 4).forEach((s) => {
      const prof = getProfileForArtist(s);
      prof?.similarArtists
        ?.slice(0, discoverMode ? 4 : 2)
        .forEach((rel) => similarArtistNames.add(rel));
    });
  } else {
    // Broaden outside primary artist profiles when preferSimilar is off
    Object.keys(ARTIST_PROFILES)
      .filter((name) => !seeds.some((s) => s.toLowerCase() === name.toLowerCase()))
      .slice(0, 4)
      .forEach((name) => similarArtistNames.add(name));
  }

  // Incorporate liked track artists into discovery when personalised + useHistory are enabled
  if (personalised && useHistory) {
    params.likedTracks.slice(0, 3).forEach((lt) => {
      const prof = getProfileForArtist(lt.artist);
      prof?.similarArtists?.slice(0, 1).forEach((rel) => similarArtistNames.add(rel));
    });
  }

  const [seedSongBatches, similarSongBatches, albumBatches] = await Promise.all([
    Promise.all(
      seeds.slice(0, 4).map((artist) =>
        jioSearchSongs(`${artist} songs`, 10).catch(() => [])
      )
    ),
    Promise.all(
      Array.from(similarArtistNames)
        .slice(0, discoverMode ? 6 : 4)
        .map((artist) => jioSearchSongs(`${artist} songs`, 6).catch(() => []))
    ),
    Promise.all(
      seeds.slice(0, 4).map((artist) => jioSearchAlbums(artist, 4).catch(() => []))
    ),
  ]);

  const cleanAndDedup = (raw: Song[], reason?: string): Song[] => {
    const valid = raw
      .filter((s) => !hiddenSet.has(makeTrackKey(s.artist, s.title)))
      .map((s) => (reason && !s.reason ? { ...s, reason } : s));
    const unique = filterUniqueTitleTracks(valid, blocked);
    unique.forEach((s) => blocked.add(s.title.toLowerCase().trim()));
    return unique;
  };

  // Interleave seed artist tracks + similar discovery tracks for Made For You
  const interleavedPool: Song[] = [];
  const allSeedSongs = seedSongBatches.flat();
  const allSimSongs = similarSongBatches.flat();
  const maxLen = Math.max(allSeedSongs.length, allSimSongs.length);
  for (let i = 0; i < maxLen; i++) {
    if (discoverMode) {
      if (allSimSongs[i]) {
        interleavedPool.push({
          ...allSimSongs[i],
          reason: "Discover Mode pick from adjacent artists",
        });
      }
      if (allSeedSongs[i] && i % 2 === 0) {
        interleavedPool.push({
          ...allSeedSongs[i],
          reason: `Based on your pick: ${allSeedSongs[i].artist}`,
        });
      }
    } else {
      if (allSeedSongs[i]) {
        interleavedPool.push({
          ...allSeedSongs[i],
          reason: personalised
            ? `Based on your pick: ${allSeedSongs[i].artist}`
            : `Curated track by ${allSeedSongs[i].artist}`,
        });
      }
      if (allSimSongs[i]) {
        interleavedPool.push({
          ...allSimSongs[i],
          reason: "Discovery pick from similar artists",
        });
      }
    }
  }

  const madeForYou = cleanAndDedup(interleavedPool).slice(0, 10);

  const becauseYouLiked = (personalised ? seeds : defaultSeeds)
    .slice(0, 3)
    .map((artist, idx) => ({
      artist,
      tracks: cleanAndDedup(
        seedSongBatches[idx] || [],
        personalised ? `Because you selected ${artist}` : `${artist} Essentials`
      ).slice(0, 8),
    }))
    .filter((g) => g.tracks.length > 0);

  // Deduplicate albums across selected artists
  const seenAlbumIds = new Set<string>();
  const albums: AlbumItem[] = [];
  for (const album of albumBatches.flat()) {
    if (!album.id || seenAlbumIds.has(album.id)) continue;
    seenAlbumIds.add(album.id);
    albums.push(album);
    if (albums.length >= 10) break;
  }

  return {
    madeForYou,
    becauseYouLiked,
    albums,
  };
}

export async function fetchAutoplayNextTracks(params: {
  currentTrack: { track: string; artist: string };
  excludeNormalizedTitles: string[];
  hiddenTrackKeys: string[];
}): Promise<Song[]> {
  const { discoverMode, preferSimilar } = useSettingsStore.getState();
  const blocked = buildBlockedTitleSet([
    params.currentTrack.track,
    ...params.excludeNormalizedTitles,
  ]);
  const hiddenSet = new Set(params.hiddenTrackKeys.map((k) => k.toLowerCase()));

  const profile = getProfileForArtist(params.currentTrack.artist);
  const simArtist = preferSimilar
    ? profile?.similarArtists?.[discoverMode ? 1 : 0] || params.currentTrack.artist
    : Object.keys(ARTIST_PROFILES).find(
        (k) => k.toLowerCase() !== params.currentTrack.artist.toLowerCase()
      ) || params.currentTrack.artist;

  const [sameArtist, similarArtist] = await Promise.all([
    jioSearchSongs(`${params.currentTrack.artist} songs`, 8).catch(() => []),
    jioSearchSongs(`${simArtist} songs`, 8).catch(() => []),
  ]);

  const candidates = (discoverMode ? [...similarArtist, ...sameArtist] : [...sameArtist, ...similarArtist]).filter(
    (s) => !hiddenSet.has(makeTrackKey(s.artist, s.title))
  );
  return filterUniqueTitleTracks(candidates, blocked).slice(0, 6);
}

export async function fetchPlaylistSuggestions(params: {
  tracks: Array<{ track: string; artist: string }>;
  excludeNormalizedTitles: string[];
}): Promise<Song[]> {
  const blocked = buildBlockedTitleSet([
    ...params.tracks.map((t) => t.track),
    ...params.excludeNormalizedTitles,
  ]);

  const seeds = params.tracks.slice(0, 2);
  const query = seeds.length > 0 ? `${seeds[0].artist} songs` : getLocalSeedArtists()[0]?.artist_name || "Arijit Singh";
  const found = await jioSearchSongs(query, 12).catch(() => []);
  return filterUniqueTitleTracks(found, blocked).slice(0, 5);
}
