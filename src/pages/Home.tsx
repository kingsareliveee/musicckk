import React, { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GlassCard } from "../components/GlassCard";
import { SkeletonLoader } from "../components/SkeletonLoader";
import { CompactTrackRow } from "../components/CompactTrackRow";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { useLikedSongs } from "../hooks/useLikedSongs";
import { usePlaylists } from "../hooks/usePlaylists";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { useAuth } from "../hooks/useAuth";
import { useSettingsStore } from "../store/useSettingsStore";
import {
  Play,
  Pause,
  Sparkles,
  ThumbsDown,
  Shuffle,
  Disc3,
  Clock,
  Disc,
  Mic2,
  Plus,
  Download,
  Share2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { searchSongs } from "../lib/jiosaavn";
import {
  DISLIKED_CHANGED_EVENT,
  getDislikedSongs,
  isSongDisliked,
  markSongNotInterested,
} from "../lib/dislikedSongs";
import {
  fetchHomeMusicEngine,
  fetchUserSeedArtists,
  logUserEvent,
  type HomeRecommendationsResponse,
  type SeedArtist,
} from "../services/musicEngine";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";
import { getStoredSpotifyPlaylists } from "../utils/storage";
import { VIBE_CLUSTER_LABELS } from "../data/fallbackCatalog";

const CreatePlaylistModal = lazy(() =>
  import("../components/CreatePlaylistModal").then((m) => ({
    default: m.CreatePlaylistModal,
  }))
);
const ImportPlaylistModal = lazy(() =>
  import("../components/ImportPlaylistModal").then((m) => ({
    default: m.ImportPlaylistModal,
  }))
);
const PlaylistShareModal = lazy(() =>
  import("../components/PlaylistShareModal").then((m) => ({
    default: m.PlaylistShareModal,
  }))
);

const MOOD_QUERIES: Record<string, string> = {
  Focus: "lofi hip hop focus study",
  Energize: "synthwave cyberpunk high energy",
  Chill: "ambient chill background music",
  Sleep: "soft piano sleep music",
  Happy: "upbeat happy indie pop",
  Workout: "gym motivation electronic dance",
  "Late Night": "deep house vocal late night lounge",
};

const MOODS = [
  "Focus",
  "Energize",
  "Chill",
  "Sleep",
  "Happy",
  "Workout",
  "Late Night",
];

const HeroWaveform = React.memo(() => (
  <div className="flex items-end gap-[2.5px]" style={{ height: 22 }}>
    {Array.from({ length: 18 }).map((_, i) => (
      <div
        key={i}
        className="waveform-bar rounded-sm"
        style={{
          width: 2.5,
          height: `${30 + Math.abs(Math.sin(i * 0.7)) * 70}%`,
          opacity: 0.65 + Math.abs(Math.sin(i * 0.5)) * 0.35,
          animationDelay: `${(i % 12) * 0.08}s`,
        }}
      />
    ))}
  </div>
));
HeroWaveform.displayName = "HeroWaveform";

const SectionHeader: React.FC<{
  icon: React.ReactNode;
  title: string;
  rightSlot?: React.ReactNode;
}> = ({ icon, title, rightSlot }) => (
  <div className="flex items-center justify-between gap-2 mb-5">
    <div className="flex items-center gap-2">
      <span style={{ color: "var(--accent)" }}>{icon}</span>
      <h2 className="text-lg md:text-xl font-bold text-white tracking-tight">
        {title}
      </h2>
    </div>
    {rightSlot}
  </div>
);

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: i * 0.05,
      duration: 0.35,
      ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
    },
  }),
};

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const showRecentlyPlayed = useSettingsStore((s) => s.recentlyPlayed);
  const personalised = useSettingsStore((s) => s.personalised);
  const discoverMode = useSettingsStore((s) => s.discoverMode);
  const useHistoryPref = useSettingsStore((s) => s.useHistory);
  const preferSimilar = useSettingsStore((s) => s.preferSimilar);
  const avoidRecent = useSettingsStore((s) => s.avoidRecent);
  const { recentlyPlayed, removeFromRecentlyPlayed, clearAllRecentlyPlayed } =
    useRecentlyPlayed();
  const { likedSongs } = useLikedSongs();
  const { playlists, getShareCode } = usePlaylists();
  const { setCurrentSong, setQueue, togglePlay, currentSong, isPlaying, activeVibeCluster } =
    usePlayerStore();
  const likedList = Object.values(likedSongs);

  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [dislikedRevision, setDislikedRevision] = useState(0);
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false);
  const [showImportPlaylist, setShowImportPlaylist] = useState(false);
  const [sharePlaylistTarget, setSharePlaylistTarget] = useState<{
    name: string;
    code: string;
    count: number;
  } | null>(null);

  useEffect(() => {
    const onDislikedChanged = () => setDislikedRevision((r) => r + 1);
    window.addEventListener(DISLIKED_CHANGED_EVENT, onDislikedChanged);
    return () =>
      window.removeEventListener(DISLIKED_CHANGED_EVENT, onDislikedChanged);
  }, []);

  // User Selected Artists (with photos)
  const { data: seedArtists = [] } = useQuery<SeedArtist[]>({
    queryKey: ["user-seed-artists"],
    queryFn: () => fetchUserSeedArtists(),
    staleTime: 10 * 60 * 1000,
  });

  // Personalized Artists, Albums, and Mixes (NO trending/popular clutter)
  const engineQueryKey = useMemo(
    () => [
      "home-music-engine",
      seedArtists.map((a) => a.artist_name).join(","),
      personalised,
      discoverMode,
      useHistoryPref,
      preferSimilar,
      avoidRecent,
    ],
    [seedArtists, personalised, discoverMode, useHistoryPref, preferSimilar, avoidRecent]
  );

  const { data: homeEngineData, isLoading: engineLoading } =
    useQuery<HomeRecommendationsResponse>({
      queryKey: engineQueryKey,
      queryFn: async () => {
        const hiddenKeys = getDislikedSongs().map(
          (d) => `${d.artist.toLowerCase()}::${d.title.toLowerCase()}`
        );
        return fetchHomeMusicEngine({
          seedArtists: seedArtists.map((a) => a.artist_name),
          likedTracks: likedList
            .slice(0, 8)
            .map((s) => ({ track: s.title, artist: s.artist })),
          hiddenTrackKeys: hiddenKeys,
          recentTrackTitles:
            useHistoryPref || avoidRecent
              ? recentlyPlayed.slice(0, 20).map((s) => s.title)
              : [],
        });
      },
      staleTime: 15 * 60 * 1000,
    });

  // Filter out disliked tracks dynamically
  const disliked = useMemo(
    () => getDislikedSongs(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dislikedRevision]
  );

  const visibleRecentlyPlayed = useMemo(
    () => recentlyPlayed.filter((s) => !isSongDisliked(s, disliked)),
    [recentlyPlayed, disliked]
  );

  const madeForYouSongs = useMemo(
    () =>
      (homeEngineData?.madeForYou || []).filter(
        (s) => !isSongDisliked(s, disliked)
      ),
    [homeEngineData?.madeForYou, disliked]
  );

  const artistShelves = useMemo(
    () =>
      (homeEngineData?.becauseYouLiked || [])
        .map((shelf) => ({
          ...shelf,
          tracks: shelf.tracks.filter((s) => !isSongDisliked(s, disliked)),
        }))
        .filter((shelf) => shelf.tracks.length > 0),
    [homeEngineData?.becauseYouLiked, disliked]
  );

  const artistAlbums = homeEngineData?.albums || [];
  const spotifyPlaylistsPreview = useMemo(
    () => getStoredSpotifyPlaylists().slice(0, 2),
    []
  );

  // Mood Soundtracks
  const { data: moodSongs = [], isLoading: moodLoading } = useQuery<Song[]>({
    queryKey: ["mood-songs", activeMood],
    queryFn: async () => {
      if (!activeMood) return [];
      const songs = await searchSongs(MOOD_QUERIES[activeMood], 12);
      return songs.slice(0, 10);
    },
    enabled: !!activeMood,
    staleTime: 10 * 60 * 1000,
  });

  const handleNotInterested = async (e: React.MouseEvent, song: Song) => {
    e.stopPropagation();
    await markSongNotInterested(song);
    logUserEvent("track_hidden", song.title, song.artist);
    queryClient.setQueryData<HomeRecommendationsResponse>(
      engineQueryKey,
      (old) => {
        if (!old) return old;
        return {
          ...old,
          madeForYou: old.madeForYou.filter((s) => s.videoId !== song.videoId),
          becauseYouLiked: old.becauseYouLiked.map((g) => ({
            ...g,
            tracks: g.tracks.filter((s) => s.videoId !== song.videoId),
          })),
        };
      }
    );
    setDislikedRevision((r) => r + 1);
    toast.success(`Hidden "${song.title}" from future suggestions`);
  };

  const handlePlaySong = (song: Song, queue?: Song[]) => {
    if (currentSong?.videoId === song.videoId) {
      togglePlay();
    } else {
      setCurrentSong(song);
      if (queue) setQueue(queue);
    }
  };

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = user?.firstName || user?.user_metadata?.first_name || "";

  const spotlightSong =
    currentSong ||
    visibleRecentlyPlayed[0] ||
    madeForYouSongs[0] ||
    likedList[0] ||
    null;
  const spotlightArt = spotlightSong
    ? getOptimizedImageUrl(spotlightSong.thumbnail, "md")
    : "";
  const isSpotlightPlaying = !!(
    spotlightSong &&
    currentSong?.videoId === spotlightSong.videoId &&
    isPlaying
  );

  const handleSurpriseMe = () => {
    const pool = [...madeForYouSongs, ...artistShelves.flatMap((s) => s.tracks)];
    if (pool.length === 0) return;
    const idx = Math.floor(Math.random() * pool.length);
    const chosen = pool[idx];
    const rest = pool.filter((_, i) => i !== idx);
    handlePlaySong(chosen, rest);
    toast.success(`Playing "${chosen.title}"`);
  };

  return (
    <div className="flex flex-col gap-10 md:gap-12 pb-8">
      {/* ── Spatial Sonic Spotlight Hero ──────────────── */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="relative rounded-[32px] overflow-hidden p-5 sm:p-8 md:p-10"
        style={{
          background:
            "linear-gradient(155deg, rgba(255,255,255,0.055) 0%, rgba(255,255,255,0.018) 100%)",
          border: "1px solid rgba(255,255,255,0.07)",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.08), 0 20px 56px rgba(0,0,0,0.48)",
        }}
      >
        {spotlightArt && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none overflow-hidden"
          >
            <img
              src={spotlightArt}
              alt=""
              className="w-full h-full object-cover opacity-22 blur-3xl scale-125 transition-all duration-1000"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  "radial-gradient(ellipse 85% 90% at 80% 45%, rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.14) 0%, rgba(18,18,18,0.72) 60%, rgba(18,18,18,0.88) 100%)",
              }}
            />
          </div>
        )}

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="flex flex-col gap-4 text-left max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold tracking-wide w-fit backdrop-blur-md"
                style={{
                  background: "rgba(var(--accent-rgb),0.14)",
                  color: "var(--accent)",
                  border: "1px solid rgba(var(--accent-rgb),0.28)",
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full animate-pulse"
                  style={{ background: "var(--accent)" }}
                />
                {currentSong ? "Live Session Active" : "Tailored To Your Artists"}
              </div>
              {activeVibeCluster && currentSong && (
                <span
                  className="px-3 py-1.5 rounded-full text-xs font-semibold backdrop-blur-md"
                  style={{
                    background: "rgba(29, 185, 84, 0.14)",
                    color: "#1DB954",
                    border: "1px solid rgba(29, 185, 84, 0.28)",
                  }}
                >
                  Vibe Lock: {VIBE_CLUSTER_LABELS[activeVibeCluster]}
                </span>
              )}
              {activeMood && (
                <span className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-white/85 border border-white/10">
                  Mood: {activeMood}
                </span>
              )}
            </div>

            <div>
              <h1
                className="font-bold text-white leading-[1.08] tracking-tight font-display"
                style={{ fontSize: "clamp(28px, 4.2vw, 46px)" }}
              >
                {greeting}
                {firstName ? `, ${firstName}` : ""},
              </h1>
              <h2
                className="font-bold leading-[1.1] tracking-tight font-display text-gradient"
                style={{ fontSize: "clamp(28px, 4.2vw, 46px)" }}
              >
                What will you play?
              </h2>
            </div>

            <p className="text-sm md:text-base text-white/65 max-w-md leading-relaxed">
              Your personal mix of artists, albums, and listening history—no clutter.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  const first =
                    madeForYouSongs[0] ||
                    recentlyPlayed[0] ||
                    likedList[0];
                  if (first) {
                    const queueList =
                      madeForYouSongs.length > 1
                        ? madeForYouSongs.slice(1)
                        : recentlyPlayed.slice(1);
                    handlePlaySong(first, queueList);
                  }
                }}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full text-sm font-bold text-black transition-all font-inter cursor-pointer"
                style={{
                  background: "var(--accent)",
                  boxShadow:
                    "0 0 28px var(--accent-glow-strong), 0 8px 20px rgba(0,0,0,0.4)",
                }}
              >
                <Play className="w-4 h-4 fill-current" />
                Play Your Mix
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleSurpriseMe}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-semibold text-white bg-white/[0.07] hover:bg-white/[0.13] border border-white/15 backdrop-blur-md transition-all cursor-pointer"
              >
                <Shuffle className="w-4 h-4" style={{ color: "var(--accent)" }} />
                Surprise Me
              </motion.button>
            </div>
          </div>

          {/* Interactive Spotlight Listen Deck */}
          <div
            onClick={() => {
              if (spotlightSong) {
                handlePlaySong(spotlightSong, madeForYouSongs.slice(1));
              }
            }}
            className="flex-shrink-0 p-3.5 sm:p-4 rounded-[26px] flex items-center gap-3.5 cursor-pointer group transition-all hover:bg-white/[0.09] lg:w-[320px]"
            style={{
              background: "rgba(255,255,255,0.06)",
              backdropFilter: "blur(24px)",
              WebkitBackdropFilter: "blur(24px)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow:
                "inset 0 1px 0 rgba(255,255,255,0.08), 0 12px 36px rgba(0,0,0,0.35)",
            }}
          >
            <div className="relative w-18 h-18 sm:w-20 sm:h-20 rounded-2xl overflow-hidden flex-shrink-0 bg-white/5 shadow-lg">
              {spotlightArt ? (
                <img
                  src={spotlightArt}
                  alt={spotlightSong?.title || "Featured Track"}
                  className={`w-full h-full object-cover transition-transform duration-700 ${
                    isSpotlightPlaying ? "scale-105" : "group-hover:scale-105"
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Disc3 className="w-8 h-8 text-white/40 animate-spin" />
                </div>
              )}
              <div className="absolute inset-0 bg-black/35 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center text-black shadow-lg"
                  style={{ background: "var(--accent)" }}
                >
                  {isSpotlightPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col min-w-0 flex-1 gap-1.5">
              <span
                className="text-[10px] font-bold uppercase tracking-[0.14em]"
                style={{ color: "var(--accent)" }}
              >
                {currentSong ? "Now Playing" : "Ready To Play"}
              </span>
              <span className="text-sm font-bold text-white truncate">
                {spotlightSong?.title || "Loading your music..."}
              </span>
              <span className="text-xs text-white/65 truncate">
                {spotlightSong?.artist || seedArtists[0]?.artist_name || "Musick"}
              </span>
              <div className="pt-1 opacity-85">
                <HeroWaveform />
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* ── Continue Listening ────────────────────────── */}
      {showRecentlyPlayed && visibleRecentlyPlayed.length > 0 && (
        <section>
          <SectionHeader
            icon={<Clock className="w-4 h-4" />}
            title="Continue Listening"
            rightSlot={
              <button
                type="button"
                onClick={() => {
                  clearAllRecentlyPlayed();
                  toast.success("Cleared Continue Listening");
                }}
                className="text-xs font-semibold text-white/50 hover:text-white transition-colors cursor-pointer"
              >
                Clear all
              </button>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {visibleRecentlyPlayed.slice(0, 6).map((song, i) => (
              <motion.div
                key={song.videoId}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardVariants}
                className="relative group/recent rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] flex items-center overflow-hidden transition-colors"
              >
                <div className="flex-1 min-w-0 [&>div]:!border-transparent [&>div]:hover:!bg-transparent [&>div]:hover:!border-transparent">
                  <CompactTrackRow
                    song={song}
                    index={i}
                    onClick={() =>
                      handlePlaySong(song, visibleRecentlyPlayed.slice(i + 1))
                    }
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${song.title} from Continue Listening`}
                  title="Remove from Continue Listening"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromRecentlyPlayed(song.videoId);
                    toast.success("Removed from Continue Listening");
                  }}
                  className="mr-2 p-1.5 rounded-full text-white/35 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {/* ── Your Artists (Quick-Pick 2x3 + Photos) ────── */}
      {seedArtists.length > 0 && (
        <section>
          <SectionHeader
            icon={<Mic2 className="w-4 h-4" />}
            title="Your Artists"
            rightSlot={
              <button
                type="button"
                onClick={() => navigate("/onboarding")}
                className="text-xs font-semibold text-white/65 hover:text-white transition-colors cursor-pointer"
              >
                Edit Artists →
              </button>
            }
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {seedArtists.slice(0, 6).map((artist) => (
              <button
                key={artist.artist_name}
                type="button"
                onClick={() =>
                  navigate(`/search?q=${encodeURIComponent(artist.artist_name)}`)
                }
                className="group flex items-center gap-3 rounded-xl bg-[#181818]/90 hover:bg-white/10 border border-white/[0.07] overflow-hidden pr-3 text-left transition-all cursor-pointer"
              >
                <img
                  src={
                    getOptimizedImageUrl(artist.artist_image, "sm") ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      artist.artist_name
                    )}&size=128&background=181818&color=1DB954&bold=true`
                  }
                  alt={artist.artist_name}
                  className="w-14 h-14 object-cover flex-shrink-0 bg-[#121212]"
                  loading="lazy"
                  decoding="async"
                />
                <span className="text-sm font-bold text-white truncate flex-1">
                  {artist.artist_name}
                </span>
                <span className="w-8 h-8 rounded-full bg-[#1DB954] text-black flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all shadow-lg shrink-0">
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ── Albums From Your Artists ──────────────────── */}
      {(engineLoading || artistAlbums.length > 0) && (
        <section>
          <SectionHeader
            icon={<Disc className="w-4 h-4" />}
            title="Albums For You"
          />
          {engineLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              <SkeletonLoader variant="card" count={5} />
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              {artistAlbums.slice(0, 10).map((album, i) => (
                <motion.div
                  key={album.id}
                  custom={i}
                  initial="hidden"
                  animate="visible"
                  variants={cardVariants}
                >
                  <GlassCard
                    title={album.title}
                    subtitle={
                      album.year ? `${album.artist} • ${album.year}` : album.artist
                    }
                    imageUrl={album.thumbnail}
                    onClick={() => navigate(`/playlist/album-${album.id}`)}
                  />
                </motion.div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── Made For You (Personalized From Your Artists) ── */}
      {(engineLoading || madeForYouSongs.length > 0) && (
        <section>
          <SectionHeader
            icon={<Sparkles className="w-4 h-4" />}
            title="Made For You"
          />
          {engineLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              <SkeletonLoader variant="card" count={5} />
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              {madeForYouSongs.slice(0, 10).map((song, i) => (
                <motion.div
                  key={song.videoId}
                  custom={i}
                  initial="hidden"
                  animate="visible"
                  variants={cardVariants}
                >
                  <GlassCard
                    title={song.title}
                    subtitle={song.artist}
                    subtitleSecondary={song.reason}
                    imageUrl={song.thumbnail}
                    song={song}
                    actionSlot={
                      <button
                        type="button"
                        onClick={(e) => handleNotInterested(e, song)}
                        title="Not interested"
                        aria-label={`Not interested in ${song.title}`}
                        className="p-2 rounded-full bg-black/60 backdrop-blur-sm text-white/70 hover:text-red-400 hover:bg-black/80 transition-colors shadow-lg"
                      >
                        <ThumbsDown className="w-4 h-4" />
                      </button>
                    }
                    onClick={() =>
                      handlePlaySong(song, madeForYouSongs.slice(i + 1))
                    }
                  />
                </motion.div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── Because You Selected [Artist Name] ────────── */}
      {artistShelves.map((shelf) => (
        <section key={shelf.artist}>
          <SectionHeader
            icon={<Sparkles className="w-4 h-4" />}
            title={`Because You Selected ${shelf.artist}`}
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            {shelf.tracks.slice(0, 10).map((song, i) => (
              <motion.div
                key={song.videoId}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardVariants}
              >
                <GlassCard
                  title={song.title}
                  subtitle={song.artist}
                  subtitleSecondary={song.reason}
                  imageUrl={song.thumbnail}
                  song={song}
                  actionSlot={
                    <button
                      type="button"
                      onClick={(e) => handleNotInterested(e, song)}
                      title="Not interested"
                      aria-label={`Not interested in ${song.title}`}
                      className="p-2 rounded-full bg-black/60 backdrop-blur-sm text-white/70 hover:text-red-400 hover:bg-black/80 transition-colors shadow-lg"
                    >
                      <ThumbsDown className="w-4 h-4" />
                    </button>
                  }
                  onClick={() => handlePlaySong(song, shelf.tracks.slice(i + 1))}
                />
              </motion.div>
            ))}
          </div>
        </section>
      ))}

      {/* ── Your Playlists (Create, Share, Import) ────── */}
      <section>
        <SectionHeader
          icon={<Disc className="w-4 h-4" />}
          title="Your Playlists"
          rightSlot={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowImportPlaylist(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#181818] hover:bg-white/10 text-white/85 border border-white/10 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#1DB954]" />
                Import Code
              </button>
              <button
                type="button"
                onClick={() => setShowCreatePlaylist(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#1DB954] text-black hover:scale-[1.02] transition-transform cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Playlist
              </button>
            </div>
          }
        />
        {playlists.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            {playlists.map((playlist, i) => (
              <motion.div
                key={playlist.id}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardVariants}
              >
                <GlassCard
                  title={playlist.name}
                  subtitle={`${playlist.songs?.length || 0} songs`}
                  onClick={() => navigate(`/playlist/${playlist.id}`)}
                  actionSlot={
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const code = getShareCode(playlist.id);
                        setSharePlaylistTarget({
                          name: playlist.name,
                          code,
                          count: playlist.songs?.length || 0,
                        });
                      }}
                      title="Share playlist code"
                      aria-label={`Share ${playlist.name}`}
                      className="p-2 rounded-full bg-black/65 backdrop-blur-md text-white/80 hover:text-[#1DB954] border border-white/10 transition-colors shadow-lg"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  }
                  imageUrl={
                    playlist.songs && playlist.songs.length > 0
                      ? playlist.songs[0].thumbnail
                      : "/favicon.png"
                  }
                />
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#181818]/60 border border-white/[0.06] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-sm text-white/65">
              Create your own playlist or import one from a friend using their alphanumeric code.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowImportPlaylist(true)}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/15 text-white cursor-pointer"
              >
                Import Code
              </button>
              <button
                type="button"
                onClick={() => setShowCreatePlaylist(true)}
                className="px-4 py-2 rounded-full text-xs font-bold bg-[#1DB954] text-black cursor-pointer"
              >
                Create Playlist
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ── Spotify Playlists Preview Section ─────────── */}
      {spotifyPlaylistsPreview.length > 0 && (
        <section>
          <SectionHeader
            icon={<Disc className="w-4 h-4" />}
            title="Spotify Playlists"
            rightSlot={
              <button
                type="button"
                onClick={() => navigate("/spotify-playlists")}
                className="text-xs font-semibold text-white/65 hover:text-white transition-colors cursor-pointer"
              >
                Import &amp; Manage →
              </button>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {spotifyPlaylistsPreview.map((pl) => (
              <div
                key={pl.id}
                className="rounded-[24px] p-3.5 bg-white/[0.04] border border-white/[0.07]"
              >
                <div className="flex items-center justify-between gap-2 mb-2.5 px-1">
                  <span className="text-sm font-semibold text-white truncate">
                    {pl.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate("/spotify-playlists")}
                    className="text-[11px] font-semibold text-[#1DB954] hover:underline shrink-0 cursor-pointer"
                  >
                    Open All
                  </button>
                </div>
                <iframe
                  title={pl.title}
                  src={`https://open.spotify.com/embed/playlist/${encodeURIComponent(pl.id)}?utm_source=generator&theme=0`}
                  width="100%"
                  height="152"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  loading="lazy"
                  className="rounded-2xl border-0 bg-[#181818]"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Mood Pills ────────────────────────────────── */}
      <section>
        <SectionHeader
          icon={<Sparkles className="w-4 h-4" />}
          title="Pick a Mood"
        />
        <div className="flex flex-wrap gap-2.5">
          {MOODS.map((mood) => {
            const isActive = activeMood === mood;
            return (
              <motion.button
                key={mood}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => setActiveMood(isActive ? null : mood)}
                className="px-5 py-2 rounded-full text-sm font-medium transition-all cursor-pointer"
                style={
                  isActive
                    ? {
                        background: "var(--accent)",
                        color: "#000",
                        boxShadow: "0 0 18px var(--accent-glow-strong)",
                      }
                    : {
                        background: "rgba(255,255,255,0.05)",
                        color: "rgba(255,255,255,0.78)",
                        border: "1px solid rgba(255,255,255,0.10)",
                      }
                }
              >
                {mood}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* ── Mood Soundtracks ──────────────────────────── */}
      {activeMood && (
        <section>
          <SectionHeader
            icon={<Sparkles className="w-4 h-4" />}
            title={`${activeMood} Soundtracks`}
          />
          {moodLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              <SkeletonLoader variant="card" count={5} />
            </div>
          ) : moodSongs.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              {moodSongs.map((song, i) => (
                <motion.div
                  key={song.videoId}
                  custom={i}
                  initial="hidden"
                  animate="visible"
                  variants={cardVariants}
                >
                  <GlassCard
                    title={song.title}
                    subtitle={song.artist}
                    imageUrl={song.thumbnail}
                    song={song}
                    onClick={() => handlePlaySong(song, moodSongs.slice(i + 1))}
                  />
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="text-sm text-white/40 py-4">
              No tracks found for this mood.
            </div>
          )}
        </section>
      )}

      {/* ── Liked Songs ───────────────────────────────── */}
      {likedList.length > 0 && (
        <section>
          <SectionHeader
            icon={
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </svg>
            }
            title="Liked Songs"
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            {likedList.slice(0, 10).map((song, i) => (
              <motion.div
                key={song.videoId}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardVariants}
              >
                <GlassCard
                  title={song.title}
                  subtitle={song.artist}
                  imageUrl={song.thumbnail}
                  song={song}
                  onClick={() => handlePlaySong(song, likedList.slice(i + 1))}
                />
              </motion.div>
            ))}
          </div>
        </section>
      )}

      {showCreatePlaylist && (
        <Suspense fallback={null}>
          <CreatePlaylistModal
            isOpen={showCreatePlaylist}
            onClose={() => setShowCreatePlaylist(false)}
          />
        </Suspense>
      )}
      {showImportPlaylist && (
        <Suspense fallback={null}>
          <ImportPlaylistModal
            isOpen={showImportPlaylist}
            onClose={() => setShowImportPlaylist(false)}
          />
        </Suspense>
      )}
      {sharePlaylistTarget && (
        <Suspense fallback={null}>
          <PlaylistShareModal
            isOpen={!!sharePlaylistTarget}
            onClose={() => setSharePlaylistTarget(null)}
            playlistName={sharePlaylistTarget.name}
            shareCode={sharePlaylistTarget.code}
            songCount={sharePlaylistTarget.count}
          />
        </Suspense>
      )}
    </div>
  );
};
