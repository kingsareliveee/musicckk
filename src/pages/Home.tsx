import React, { useState, useEffect, useMemo } from "react";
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
import { Play, Pause, Sparkles, LogIn, TrendingUp, ThumbsDown, RefreshCw, Shuffle, Disc3 } from "lucide-react";
import toast from "react-hot-toast";
import {
  getPopularSongs,
  getRecommendations,
  searchSongs,
} from "../lib/jiosaavn";
import {
  fetchAiRecommendations,
  getCachedAiRecommendations,
  removeSongFromAiCache,
  shouldRefreshAiCache,
  type AiRecommendationResult,
} from "../services/aiRecommendations";
import {
  DISLIKED_CHANGED_EVENT,
  getDislikedSongs,
  isSongDisliked,
  markSongNotInterested,
  syncDislikedSongsFromSupabase,
} from "../lib/dislikedSongs";
import {
  fetchHomeMusicEngine,
  fetchUserSeedArtists,
  logUserEvent,
  type HomeRecommendationsResponse,
  type SeedArtist,
} from "../services/musicEngine";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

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

const GENRE_FILTERS = [
  "Bollywood",
  "Punjabi",
  "Pop",
  "Hip-Hop",
  "Indie",
  "R&B",
  "Lofi",
  "Electronic",
];

/* ── Animated waveform visualizer (hero) ─────────────────── */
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

/* ── Section heading ─────────────────────────────────────── */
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

/* ── Card entrance animation ─────────────────────────────── */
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
  const { recentlyPlayed } = useRecentlyPlayed();
  const { likedSongs } = useLikedSongs();
  const { playlists } = usePlaylists();
  const { setCurrentSong, setQueue, togglePlay, currentSong, isPlaying } =
    usePlayerStore();
  const likedList = Object.values(likedSongs);

  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [activeGenre, setActiveGenre] = useState<string | null>(null);
  const [dislikedRevision, setDislikedRevision] = useState(0);

  // Sync disliked songs from Supabase & listen for feedback updates
  useEffect(() => {
    if (user?.id) {
      syncDislikedSongsFromSupabase(user.id).then(() => {
        setDislikedRevision((r) => r + 1);
      });
    }
    const onDislikedChanged = () => setDislikedRevision((r) => r + 1);
    window.addEventListener(DISLIKED_CHANGED_EVENT, onDislikedChanged);
    return () => window.removeEventListener(DISLIKED_CHANGED_EVENT, onDislikedChanged);
  }, [user?.id]);

  // ── User Seed Artists & Music Engine Shelves (Last.fm + Deezer) ──
  const { data: seedArtists = [] } = useQuery<SeedArtist[]>({
    queryKey: ["user-seed-artists", user?.id || "guest"],
    queryFn: () => fetchUserSeedArtists(user?.id),
    staleTime: 10 * 60 * 1000,
  });

  const {
    data: homeEngineData,
    isLoading: engineLoading,
  } = useQuery<HomeRecommendationsResponse>({
    queryKey: [
      "home-music-engine",
      user?.id || "guest",
      seedArtists.map((a) => a.artist_name).join(","),
    ],
    queryFn: async () => {
      const hiddenKeys = getDislikedSongs(user?.id).map(
        (d) => `${d.artist.toLowerCase()}::${d.title.toLowerCase()}`
      );
      return fetchHomeMusicEngine({
        seedArtists: seedArtists.map((a) => a.artist_name),
        likedTracks: likedList.slice(0, 8).map((s) => ({ track: s.title, artist: s.artist })),
        hiddenTrackKeys: hiddenKeys,
        recentTrackTitles: recentlyPlayed.slice(0, 20).map((s) => s.title),
      });
    },
    staleTime: 15 * 60 * 1000,
  });

  // ── Cached Popular Songs (React Query) ──
  const { data: popularSongs = [], isLoading: popularLoading } = useQuery<Song[]>({
    queryKey: ["popular-songs"],
    queryFn: () => getPopularSongs(),
    staleTime: 20 * 60 * 1000,
  });

  // ── Cached Mood Soundtracks (React Query) ──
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

  // ── AI Personalized Suggestions (Instant Cache + Background Refresh) ──
  const aiQueryKey = useMemo(
    () => ["ai-recommendations", user?.id || "guest", activeMood || "all", activeGenre || "all"],
    [user?.id, activeMood, activeGenre]
  );

  const cachedAiData = useMemo(
    () => getCachedAiRecommendations(user?.id, activeMood, activeGenre) ?? undefined,
    [user?.id, activeMood, activeGenre]
  );

  const {
    data: aiResult,
    isLoading: aiLoading,
    isFetching: aiRefreshing,
    refetch: refetchAi,
  } = useQuery<AiRecommendationResult>({
    queryKey: aiQueryKey,
    queryFn: () =>
      fetchAiRecommendations({
        userId: user?.id,
        mood: activeMood,
        genre: activeGenre,
      }),
    initialData: cachedAiData,
    initialDataUpdatedAt: cachedAiData ? Date.now() - (shouldRefreshAiCache(user?.id, activeMood, activeGenre) ? 9 * 60 * 60 * 1000 : 0) : undefined,
    staleTime: 8 * 60 * 60 * 1000, // 8 hours
  });

  // Filter out any disliked songs immediately in UI
  const aiSongs = useMemo(() => {
    const raw = aiResult?.songs || [];
    const disliked = getDislikedSongs(user?.id);
    return raw.filter((s) => !isSongDisliked(s, disliked));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiResult, user?.id, dislikedRevision]);

  // ── Artists & Playlists discovery (React Query) ──
  const { data: discoveryData } = useQuery({
    queryKey: ["discovery-collections", user?.id],
    queryFn: async () => {
      const prefGenre =
        localStorage.getItem("musick-pref-genre") || "Bollywood";
      const prefLang = localStorage.getItem("musick-pref-lang") || "Hindi";
      const prefArtists = localStorage.getItem("musick-pref-artists") || "";
      return getRecommendations({
        artistsCsv: prefArtists,
        genresCsv: prefGenre,
        languagesCsv: prefLang,
      });
    },
    enabled: !!user,
    staleTime: 15 * 60 * 1000,
  });

  const handleManualAiRefresh = async () => {
    const fresh = await fetchAiRecommendations({
      userId: user?.id,
      mood: activeMood,
      genre: activeGenre,
      forceRefresh: true,
    });
    if (fresh.rateLimited) {
      toast("Please wait a moment before refreshing AI picks again");
    } else {
      queryClient.setQueryData(aiQueryKey, fresh);
      toast.success("Refreshed your recommendations");
    }
  };

  const handleNotInterested = async (
    e: React.MouseEvent,
    song: Song
  ) => {
    e.stopPropagation();
    await markSongNotInterested(song, user?.id);
    await logUserEvent(user?.id, "track_hidden", song.title, song.artist);
    removeSongFromAiCache(song.videoId, user?.id, activeMood, activeGenre);
    queryClient.setQueryData<AiRecommendationResult>(aiQueryKey, (old) => {
      if (!old) return old;
      return {
        ...old,
        songs: old.songs.filter((s) => s.videoId !== song.videoId),
      };
    });
    queryClient.setQueryData<HomeRecommendationsResponse>(
      ["home-music-engine", user?.id || "guest", seedArtists.map((a) => a.artist_name).join(",")],
      (old) => {
        if (!old) return old;
        return {
          madeForYou: old.madeForYou.filter((s) => s.videoId !== song.videoId),
          becauseYouLiked: old.becauseYouLiked.map((g) => ({
            ...g,
            tracks: g.tracks.filter((s) => s.videoId !== song.videoId),
          })),
          genreMixes: old.genreMixes.map((m) => ({
            ...m,
            tracks: m.tracks.filter((s) => s.videoId !== song.videoId),
          })),
        };
      }
    );
    setDislikedRevision((r) => r + 1);
    toast.success(`Excluded "${song.title}" from future recommendations`);
  };

  const handlePlaySong = (song: Song, queue?: Song[]) => {
    if (currentSong?.videoId === song.videoId) {
      togglePlay();
    } else {
      setCurrentSong(song);
      if (queue) setQueue(queue);
    }
  };

  // Time-based greeting
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const spotlightSong = currentSong || aiSongs[0] || popularSongs[0] || recentlyPlayed[0] || null;
  const spotlightArt = spotlightSong
    ? getOptimizedImageUrl(spotlightSong.thumbnail, "md")
    : "";
  const isSpotlightPlaying = !!(spotlightSong && currentSong?.videoId === spotlightSong.videoId && isPlaying);

  const handleSurpriseMe = () => {
    const pool = [...aiSongs, ...popularSongs];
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
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="relative rounded-3xl overflow-hidden p-6 sm:p-8 md:p-10 noise-overlay"
        style={{
          background:
            "linear-gradient(135deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.015) 60%, rgba(0,0,0,0.6) 100%)",
          border: "1px solid rgba(255,255,255,0.10)",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.10), 0 24px 64px rgba(0,0,0,0.65)",
        }}
      >
        {/* Dynamic Blurred Artwork Backdrop */}
        {spotlightArt && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none overflow-hidden"
          >
            <img
              src={spotlightArt}
              alt=""
              className="w-full h-full object-cover opacity-25 blur-3xl scale-125 transition-all duration-1000"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-black/95 via-black/80 to-black/55" />
          </div>
        )}

        {/* Ambient accent orb */}
        <div
          aria-hidden="true"
          className="absolute -top-16 -right-16 w-72 h-72 rounded-full pointer-events-none"
          style={{
            background:
              "radial-gradient(circle, rgba(var(--accent-rgb),0.22) 0%, transparent 70%)",
            filter: "blur(45px)",
          }}
        />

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
                {currentSong ? "Live Session Active" : "AI-Curated For Your Taste"}
              </div>
              {activeMood && (
                <span className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-white/85 border border-white/10">
                  Mood: {activeMood}
                </span>
              )}
              {activeGenre && (
                <span className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-white/85 border border-white/10">
                  Genre: {activeGenre}
                </span>
              )}
            </div>

            <div>
              <h1
                className="font-bold text-white leading-[1.08] tracking-tight font-display"
                style={{ fontSize: "clamp(28px, 4.2vw, 46px)" }}
              >
                {greeting},
              </h1>
              <h2
                className="font-bold leading-[1.1] tracking-tight font-display text-gradient"
                style={{ fontSize: "clamp(28px, 4.2vw, 46px)" }}
              >
                What will you play?
              </h2>
            </div>

            <p className="text-sm md:text-base text-white/65 max-w-md leading-relaxed">
              Verified tracks matched to your listening patterns, mood, and favorite artists—ready in one tap.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  const first =
                    aiSongs[0] ||
                    popularSongs[0] ||
                    recentlyPlayed[0] ||
                    likedList[0];
                  if (first) {
                    const queueList =
                      aiSongs.length > 1
                        ? aiSongs.slice(1)
                        : popularSongs.slice(1);
                    handlePlaySong(first, queueList);
                  }
                }}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full text-sm font-bold text-black transition-all font-inter cursor-pointer"
                style={{
                  background: "var(--accent)",
                  boxShadow: "0 0 28px var(--accent-glow-strong), 0 8px 20px rgba(0,0,0,0.4)",
                }}
              >
                <Play className="w-4 h-4 fill-current" />
                Play Recommendations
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

          {/* Interactive Spotlight Deck */}
          <div
            onClick={() => {
              if (spotlightSong) {
                handlePlaySong(spotlightSong, aiSongs.slice(1));
              }
            }}
            className="flex-shrink-0 p-4 sm:p-5 rounded-2xl flex items-center gap-4 cursor-pointer group transition-all hover:border-white/25 lg:w-[320px]"
            style={{
              background: "rgba(12,12,14,0.72)",
              backdropFilter: "blur(24px)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08), 0 16px 40px rgba(0,0,0,0.5)",
            }}
          >
            <div className="relative w-20 h-20 rounded-xl overflow-hidden flex-shrink-0 bg-white/5 shadow-lg">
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
                {currentSong ? "Now Playing" : "Featured Pick"}
              </span>
              <span className="text-sm font-bold text-white truncate">
                {spotlightSong?.title || "Curating your mix..."}
              </span>
              <span className="text-xs text-white/65 truncate">
                {spotlightSong?.artist || "Musick AI Radio"}
              </span>
              <div className="pt-1 opacity-85">
                <HeroWaveform />
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* ── Quick-Pick Grid (Top 6 Seed Artists) ──────── */}
      {seedArtists.length > 0 && (
        <section>
          <SectionHeader
            icon={<Sparkles className="w-4 h-4" />}
            title="Your Taste Seeds"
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
                onClick={() => navigate(`/search?q=${encodeURIComponent(artist.artist_name)}`)}
                className="group flex items-center gap-3 rounded-xl bg-[#181818]/90 hover:bg-white/10 border border-white/[0.07] overflow-hidden pr-3 text-left transition-all cursor-pointer"
              >
                <img
                  src={
                    getOptimizedImageUrl(artist.artist_image, "sm") ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(artist.artist_name)}&size=128&background=181818&color=1DB954&bold=true`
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

      {/* ── Shelf 1: Made For You (Music Engine) ──────── */}
      {(engineLoading || (homeEngineData?.madeForYou?.length || 0) > 0) && (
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
              {(homeEngineData?.madeForYou || []).slice(0, 10).map((song, i) => (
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
                      handlePlaySong(song, (homeEngineData?.madeForYou || []).slice(i + 1))
                    }
                  />
                </motion.div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── Shelf 2 & 3: Because You Selected [Artist] ── */}
      {(homeEngineData?.becauseYouLiked || []).map((shelf) => (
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

      {/* ── AI Personalized Suggestions ────────────────── */}
      <section>
        <SectionHeader
          icon={<Sparkles className="w-4 h-4" />}
          title={
            activeMood || activeGenre
              ? `Recommended For ${[activeMood, activeGenre].filter(Boolean).join(" • ")}`
              : "Picked For You"
          }
          rightSlot={
            <div className="flex items-center gap-3">
              {aiRefreshing && aiSongs.length > 0 && (
                <span className="text-xs text-white/65 flex items-center gap-1.5">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Refreshing...
                </span>
              )}
              <button
                type="button"
                onClick={handleManualAiRefresh}
                disabled={aiRefreshing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-white/80 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 transition-colors disabled:opacity-40 cursor-pointer"
                title="Refresh AI recommendations"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${aiRefreshing ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          }
        />

        {/* Genre filter pills feeding AI context */}
        <div className="flex flex-wrap gap-2 mb-5">
          {GENRE_FILTERS.map((genre) => {
            const isSelected = activeGenre === genre;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => setActiveGenre(isSelected ? null : genre)}
                className="px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer"
                style={
                  isSelected
                    ? {
                        background: "var(--accent)",
                        color: "#000",
                        boxShadow: "0 0 18px var(--accent-glow)",
                      }
                    : {
                        background: "rgba(255,255,255,0.05)",
                        color: "rgba(255,255,255,0.78)",
                        border: "1px solid rgba(255,255,255,0.10)",
                      }
                }
              >
                {genre}
              </button>
            );
          })}
        </div>

        {aiLoading && aiSongs.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            <SkeletonLoader variant="card" count={5} />
          </div>
        ) : aiSongs.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            {aiSongs.map((song, i) => (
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
                  onClick={() => handlePlaySong(song, aiSongs.slice(i + 1))}
                />
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="text-sm text-white/40 py-6 flex items-center gap-3">
            <span>No new suggestions left for this filter.</span>
            <button
              type="button"
              onClick={() => refetchAi()}
              className="text-xs font-semibold underline"
              style={{ color: "var(--accent)" }}
            >
              Try again
            </button>
          </div>
        )}
      </section>

      {/* ── Mood Pills ─────────────────────────────────── */}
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

      {/* ── Mood Recommendations ───────────────────────── */}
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
            <div className="text-sm text-white/30 py-4">
              No tracks found for this mood.
            </div>
          )}
        </section>
      )}

      {/* ── Popular Songs ──────────────────────────────── */}
      <section>
        <SectionHeader
          icon={<TrendingUp className="w-4 h-4" />}
          title="Popular Songs"
        />
        {popularLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            <SkeletonLoader variant="card" count={10} />
          </div>
        ) : popularSongs.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
            {popularSongs.slice(0, 10).map((song, i) => (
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
                  onClick={() =>
                    handlePlaySong(song, popularSongs.slice(i + 1))
                  }
                />
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="text-sm text-white/30 py-4">
            No popular songs found.
          </div>
        )}
      </section>

      {/* ── Not signed in ──────────────────────────────── */}
      {!user && (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="rounded-3xl p-8 md:p-10 flex flex-col items-center text-center gap-5"
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center"
            style={{ background: "rgba(var(--accent-rgb),0.10)" }}
          >
            <svg width="28" height="28" viewBox="0 0 48 48" fill="none">
              <circle
                cx="24"
                cy="24"
                r="22"
                stroke="var(--accent)"
                strokeWidth="1.5"
                strokeOpacity="0.4"
              />
              <circle cx="24" cy="24" r="4" fill="var(--accent)" />
            </svg>
          </div>
          <div>
            <h2 className="text-xl font-bold text-white mb-2">
              Unlock Your Music
            </h2>
            <p className="text-sm text-white/65 max-w-xs">
              Sign in to access your playlists, liked songs, and listening
              history.
            </p>
          </div>
          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => navigate("/login")}
            className="flex items-center gap-2.5 px-7 py-3 rounded-full text-sm font-bold text-black"
            style={{ background: "var(--accent)" }}
          >
            <LogIn className="w-4 h-4" />
            Sign in
          </motion.button>
        </motion.div>
      )}

      {/* ── Signed in content ──────────────────────────── */}
      {user && (
        <>
          {/* Continue Listening */}
          {recentlyPlayed.length > 0 && (
            <section>
              <SectionHeader
                icon={<TrendingUp className="w-4 h-4" />}
                title="Continue Listening"
              />
              <div className="flex flex-col gap-1">
                {recentlyPlayed.slice(0, 6).map((song, i) => (
                  <motion.div
                    key={song.videoId}
                    custom={i}
                    initial="hidden"
                    animate="visible"
                    variants={cardVariants}
                  >
                    <CompactTrackRow
                      song={song}
                      index={i}
                      onClick={() =>
                        handlePlaySong(song, recentlyPlayed.slice(i + 1))
                      }
                    />
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          {/* Personalized Recommended Artists */}
          {discoveryData?.artists && discoveryData.artists.length > 0 && (
            <section>
              <SectionHeader
                icon={<Sparkles className="w-4 h-4" />}
                title="Similar Artists"
              />
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-6 justify-items-center">
                {discoveryData.artists.map((artist, i) => (
                  <motion.div
                    key={artist.id}
                    custom={i}
                    initial="hidden"
                    animate="visible"
                    variants={cardVariants}
                    whileHover={{ scale: 1.05 }}
                    className="flex flex-col items-center text-center cursor-pointer group gap-3"
                    onClick={() =>
                      navigate(`/search?q=${encodeURIComponent(artist.name)}`)
                    }
                  >
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden relative shadow-md border border-white/5">
                      <img
                        src={
                          getOptimizedImageUrl(artist.thumbnail, "sm") ||
                          `https://ui-avatars.com/api/?name=${encodeURIComponent(artist.name)}&size=128&background=1a1a2e&color=fff&bold=true`
                        }
                        alt={artist.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          const t = e.currentTarget;
                          t.onerror = null;
                          t.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(artist.name)}&size=128&background=1a1a2e&color=fff&bold=true`;
                        }}
                      />
                    </div>
                    <div className="flex flex-col items-center min-w-0">
                      <span className="text-sm font-bold text-white truncate max-w-full group-hover:text-accent transition-colors">
                        {artist.name}
                      </span>
                      <span className="text-[10px] uppercase text-white/30 font-semibold tracking-wider mt-0.5">
                        Artist
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          {/* Personalized Recommended Playlists */}
          {discoveryData?.playlists &&
            discoveryData.playlists.length > 0 && (
              <section>
                <SectionHeader
                  icon={
                    <svg
                      viewBox="0 0 24 24"
                      className="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M9 18V5l12-2v13" />
                      <circle cx="6" cy="18" r="3" />
                      <circle cx="18" cy="16" r="3" />
                    </svg>
                  }
                  title={`Trending In ${discoveryData.metadata?.trendingGenre || "Your Genre"}`}
                />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
                  {discoveryData.playlists.map((playlist, i) => (
                    <motion.div
                      key={playlist.id}
                      custom={i}
                      initial="hidden"
                      animate="visible"
                      variants={cardVariants}
                      whileHover={{ y: -6 }}
                      className="rounded-[24px] p-4 cursor-pointer flex flex-col gap-3 group transition-all"
                      style={{
                        background: "rgba(255,255,255,0.02)",
                        border: "1px solid rgba(255,255,255,0.05)",
                      }}
                      onClick={() => navigate(`/playlist/${playlist.id}`)}
                    >
                      <div className="aspect-square rounded-2xl overflow-hidden relative shadow-lg">
                        <img
                          src={getOptimizedImageUrl(playlist.thumbnail, "md")}
                          alt={playlist.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.src =
                              "https://ui-avatars.com/api/?name=Playlist&size=128";
                          }}
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="w-10 h-10 rounded-full bg-accent flex items-center justify-center text-black shadow-lg">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col min-w-0 text-left">
                        <h4 className="text-sm font-bold text-white truncate leading-tight group-hover:text-accent transition-colors">
                          {playlist.title}
                        </h4>
                        <p className="text-xs text-white/40 truncate mt-1">
                          By {playlist.author} • {playlist.videoCount}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </section>
            )}

          {/* Liked Songs */}
          {likedList.length > 0 && (
            <section>
              <SectionHeader
                icon={
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4"
                    fill="currentColor"
                  >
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
                      onClick={() =>
                        handlePlaySong(song, likedList.slice(i + 1))
                      }
                    />
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          {/* Playlists */}
          {playlists.length > 0 && (
            <section>
              <SectionHeader
                icon={
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M9 18V5l12-2v13" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                  </svg>
                }
                title="Your Playlists"
              />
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
                      imageUrl={
                        playlist.songs && playlist.songs.length > 0
                          ? playlist.songs[0].thumbnail
                          : "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=250&q=75&auto=format&fit=crop"
                      }
                    />
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          {/* Empty state */}
          {recentlyPlayed.length === 0 &&
            likedList.length === 0 &&
            playlists.length === 0 && (
              <div
                className="rounded-3xl p-10 text-center"
                style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.05)",
                }}
              >
                <p className="text-white/30 text-sm">
                  Search for a song to start your journey →
                </p>
              </div>
            )}
        </>
      )}
    </div>
  );
};
