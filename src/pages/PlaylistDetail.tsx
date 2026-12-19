import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Play,
  Heart,
  Shuffle,
  ArrowLeft,
  Music,
  Trash2,
  ListMusic,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Share2,
} from "lucide-react";
import { usePlaylists } from "../hooks/usePlaylists";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { CompactTrackRow } from "../components/CompactTrackRow";
import { SkeletonLoader } from "../components/SkeletonLoader";
import { PlaylistShareModal } from "../components/PlaylistShareModal";
import toast from "react-hot-toast";
import { getAlbumById, getPlaylistById } from "../lib/jiosaavn";
import { fetchPlaylistSuggestions } from "../services/musicEngine";
import { normalizeTitle } from "../utils/trackNormalization";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

const cardVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: i * 0.04,
      duration: 0.35,
      ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
    },
  }),
};

export const PlaylistDetail: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const {
    playlists,
    createNewPlaylist,
    deletePlaylist,
    removeSongFromPlaylist,
    addSongToPlaylist,
    getShareCode,
  } = usePlaylists();

  const {
    currentSong,
    setCurrentSong,
    setQueue,
    togglePlay,
    toggleShuffle,
    isShuffle,
  } = usePlayerStore();

  const isAlbumRoute = id?.startsWith("album-") ?? false;
  const dbPlaylist = playlists.find((p) => p.id === id);
  const isExternalPlaylist = !!id && !dbPlaylist;

  const [ytPlaylist, setYtPlaylist] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [recommendedTracks, setRecommendedTracks] = useState<Song[]>([]);
  const [recLoading, setRecLoading] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);

  useEffect(() => {
    if (!id || !isExternalPlaylist) return;
    const fetchExternal = async () => {
      setLoading(true);
      setError("");
      try {
        if (isAlbumRoute) {
          const albumId = id.replace(/^album-/, "");
          const album = await getAlbumById(albumId);
          if (!album) throw new Error("Album not found");
          setYtPlaylist({
            id,
            title: album.title,
            author: album.artist,
            thumbnail: album.thumbnail,
            songs: album.songs,
            isAlbum: true,
          });
        } else {
          const data = await getPlaylistById(id);
          setYtPlaylist(data);
        }
      } catch (err: any) {
        setError(err.message || "Failed to load details.");
      } finally {
        setLoading(false);
      }
    };
    fetchExternal();
  }, [id, isExternalPlaylist, isAlbumRoute]);

  useEffect(() => {
    if (!id || !isExternalPlaylist) return;
    try {
      const liked = JSON.parse(
        localStorage.getItem("musick-liked-yt-playlists") || "[]"
      );
      setIsLiked(liked.some((p: any) => p.id === id));
    } catch {}
  }, [id, isExternalPlaylist]);

  const songList: Song[] = isExternalPlaylist
    ? ytPlaylist?.songs || []
    : dbPlaylist?.songs || [];
  const count = songList.length;
  const name = isExternalPlaylist
    ? ytPlaylist?.title || (isAlbumRoute ? "Album" : "Playlist")
    : dbPlaylist?.name || "";
  const author = isExternalPlaylist ? ytPlaylist?.author || "Artist" : "You";
  const thumbnail = isExternalPlaylist
    ? ytPlaylist?.thumbnail || ""
    : songList[0]?.thumbnail || "";

  const loadPlaylistRecommendations = async () => {
    if (songList.length === 0) {
      setRecommendedTracks([]);
      return;
    }
    setRecLoading(true);
    try {
      const tracksInput = songList.map((s: Song) => ({
        track: s.title,
        artist: s.artist,
      }));
      const excludeNormalizedTitles = songList.map((s: Song) =>
        normalizeTitle(s.title)
      );
      const recs = await fetchPlaylistSuggestions({
        tracks: tracksInput,
        excludeNormalizedTitles,
      });
      setRecommendedTracks(recs);
    } catch {
      // Non-fatal
    } finally {
      setRecLoading(false);
    }
  };

  useEffect(() => {
    if (!isExternalPlaylist && songList.length > 0 && recommendedTracks.length === 0) {
      loadPlaylistRecommendations();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, songList.length, isExternalPlaylist]);

  const handlePlaySong = (song: Song, index: number) => {
    if (currentSong?.videoId === song.videoId) {
      togglePlay();
    } else {
      setCurrentSong(song);
      setQueue(songList.slice(index + 1));
    }
  };

  const handlePlayAll = () => {
    if (songList.length === 0) return;
    setCurrentSong(songList[0]);
    setQueue(songList.slice(1));
  };

  const handleShufflePlay = () => {
    if (songList.length === 0) return;
    const shuffled = [...songList].sort(() => Math.random() - 0.5);
    setCurrentSong(shuffled[0]);
    setQueue(shuffled.slice(1));
    if (!isShuffle) toggleShuffle();
  };

  const handleDelete = async () => {
    if (!id) return;
    if (window.confirm("Are you sure you want to delete this playlist?")) {
      await deletePlaylist(id);
      navigate("/library");
    }
  };

  const toggleLikePlaylist = () => {
    if (!ytPlaylist) return;
    const liked = JSON.parse(
      localStorage.getItem("musick-liked-yt-playlists") || "[]"
    );
    const exists = liked.some((p: any) => p.id === ytPlaylist.id);
    let next;
    if (exists) {
      next = liked.filter((p: any) => p.id !== ytPlaylist.id);
      setIsLiked(false);
      toast.success("Removed from Saved");
    } else {
      next = [
        ...liked,
        {
          id: ytPlaylist.id,
          title: ytPlaylist.title,
          author: ytPlaylist.author,
          thumbnail: ytPlaylist.thumbnail,
          videoCount: `${ytPlaylist.songs?.length || 0} songs`,
        },
      ];
      setIsLiked(true);
      toast.success("Saved to Library");
    }
    localStorage.setItem("musick-liked-yt-playlists", JSON.stringify(next));
  };

  const importExternalToLibrary = async () => {
    if (!ytPlaylist) return;
    setImporting(true);
    try {
      const created = await createNewPlaylist(
        ytPlaylist.title,
        ytPlaylist.songs || []
      );
      if (created) {
        navigate(`/playlist/${created.id}`);
      }
    } finally {
      setImporting(false);
    }
  };

  if (isExternalPlaylist && loading) {
    return (
      <div className="flex flex-col gap-6 p-8 max-w-4xl mx-auto">
        <div className="flex gap-6 items-start">
          <div className="w-48 h-48 skeleton rounded-2xl flex-shrink-0" />
          <div className="flex-1 flex flex-col gap-4">
            <div className="skeleton h-8 rounded-full w-3/4" />
            <div className="skeleton h-5 rounded-full w-1/2" />
            <div className="skeleton h-4 rounded-full w-1/4" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <SkeletonLoader variant="list" count={8} />
        </div>
      </div>
    );
  }

  if (isExternalPlaylist && error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center">
        <p className="text-sm text-red-400">{error}</p>
        <button
          onClick={() => navigate(-1)}
          className="text-sm text-accent underline"
        >
          Go Back
        </button>
      </div>
    );
  }

  if (!isExternalPlaylist && !dbPlaylist) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center">
        <p className="text-sm text-white/50">Playlist not found</p>
        <button
          onClick={() => navigate("/library")}
          className="text-sm text-accent underline"
        >
          Go back to Library
        </button>
      </div>
    );
  }

  const shareCode = !isExternalPlaylist && id ? getShareCode(id) : "";

  return (
    <div className="flex flex-col gap-8 pb-8">
      <PlaylistShareModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        playlistName={name}
        shareCode={shareCode}
        songCount={count}
      />

      {/* Back button */}
      <motion.button
        initial={{ opacity: 0, x: -8 }}
        animate={{ opacity: 1, x: 0 }}
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors w-fit cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </motion.button>

      {/* Hero header */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="relative rounded-3xl p-8 md:p-10 overflow-hidden bg-[#181818] border border-white/10"
      >
        <div className="relative z-10 flex flex-col md:flex-row md:items-end gap-6">
          <div className="w-36 h-36 md:w-44 md:h-44 rounded-2xl flex items-center justify-center flex-shrink-0 overflow-hidden bg-[#121212] border border-white/10 shadow-2xl">
            {thumbnail ? (
              <img
                src={getOptimizedImageUrl(thumbnail, "lg")}
                alt={name}
                className="w-full h-full object-cover"
              />
            ) : (
              <ListMusic className="w-16 h-16 text-[#1DB954]" />
            )}
          </div>

          <div className="flex flex-col gap-2 text-left">
            <span className="text-xs font-semibold uppercase tracking-[0.15em] text-[#1DB954]">
              {isAlbumRoute ? "Album" : "Playlist"}
            </span>
            <h1
              className="text-3xl md:text-5xl font-bold text-white tracking-tight"
              style={{ fontFamily: "'Outfit', sans-serif" }}
            >
              {name}
            </h1>
            <p className="text-sm text-white/65">
              By {author} • {count} {count === 1 ? "song" : "songs"}
            </p>
          </div>
        </div>
      </motion.div>

      {/* Action bar */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12 }}
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          {count > 0 && (
            <>
              <motion.button
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                onClick={handlePlayAll}
                aria-label="Play all"
                className="w-14 h-14 rounded-full flex items-center justify-center text-black cursor-pointer"
                style={{
                  background: "var(--accent)",
                  boxShadow:
                    "0 0 24px var(--accent-glow), 0 4px 16px rgba(0,0,0,0.4)",
                }}
              >
                <Play className="w-6 h-6 fill-current ml-0.5" />
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={handleShufflePlay}
                aria-label="Shuffle play"
                className="w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  color: isShuffle ? "var(--accent)" : "rgba(255,255,255,0.65)",
                  background: "rgba(255,255,255,0.06)",
                }}
              >
                <Shuffle className="w-5 h-5" />
              </motion.button>
            </>
          )}

          {!isExternalPlaylist && (
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => setShowShareModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold bg-[#1DB954] text-black cursor-pointer shadow-lg"
            >
              <Share2 className="w-4 h-4" />
              Share Code
            </motion.button>
          )}

          {isExternalPlaylist && (
            <>
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={toggleLikePlaylist}
                className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-all border cursor-pointer"
                style={{
                  background: isLiked
                    ? "rgba(var(--accent-rgb),0.12)"
                    : "rgba(255,255,255,0.05)",
                  borderColor: isLiked
                    ? "var(--accent)"
                    : "rgba(255,255,255,0.12)",
                  color: isLiked ? "var(--accent)" : "white",
                }}
              >
                <Heart
                  className="w-4 h-4"
                  fill={isLiked ? "currentColor" : "none"}
                />
                {isLiked ? "Saved" : "Save"}
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={importExternalToLibrary}
                disabled={importing}
                className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold bg-[#1DB954] text-black hover:opacity-90 disabled:opacity-50 transition-all cursor-pointer"
              >
                {importing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {importing ? "Saving..." : "Save as Playlist"}
              </motion.button>
            </>
          )}
        </div>

        {!isExternalPlaylist && (
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={handleDelete}
            className="flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            Delete Playlist
          </motion.button>
        )}
      </motion.div>

      {/* Song list */}
      {count === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-5 py-16 text-center"
        >
          <div className="w-20 h-20 rounded-2xl flex items-center justify-center bg-white/[0.04]">
            <Music className="w-9 h-9 text-white/25" />
          </div>
          <div>
            <p className="font-semibold text-white/60 mb-1">
              Playlist is empty
            </p>
            <p className="text-sm text-white/45">
              Search for tracks and add them using the context menu
            </p>
          </div>
        </motion.div>
      ) : (
        <div className="flex flex-col gap-0.5">
          {songList.map((song: Song, i: number) => (
            <motion.div
              key={`${song.videoId}-${i}`}
              custom={i}
              initial="hidden"
              animate="visible"
              variants={cardVariants}
              className="flex items-center justify-between group"
            >
              <div className="flex-1 min-w-0">
                <CompactTrackRow
                  song={song}
                  index={i}
                  onClick={() => handlePlaySong(song, i)}
                />
              </div>
              {!isExternalPlaylist && (
                <motion.button
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (id) await removeSongFromPlaylist(id, song.videoId);
                  }}
                  className="opacity-0 group-hover:opacity-100 transition-opacity p-2 text-white/50 hover:text-red-400 rounded-lg hover:bg-red-500/10 mr-2 shrink-0"
                  title="Remove from playlist"
                >
                  <Trash2 className="w-4 h-4" />
                </motion.button>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {/* Recommended Based on This Playlist */}
      {!isExternalPlaylist && songList.length > 0 && (
        <section className="pt-6 border-t border-white/10">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#1DB954]" />
                <h2 className="text-lg font-bold text-white">
                  Recommended Based on This Playlist
                </h2>
              </div>
              <p className="text-xs text-white/60 mt-0.5">
                Fresh tracks matched to this playlist without duplicate titles
              </p>
            </div>
            <button
              type="button"
              onClick={loadPlaylistRecommendations}
              disabled={recLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#181818] hover:bg-white/10 text-white/80 border border-white/10 transition-colors cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${recLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {recLoading ? (
            <div className="flex flex-col gap-2">
              <SkeletonLoader variant="list" count={5} />
            </div>
          ) : recommendedTracks.length === 0 ? (
            <p className="text-sm text-white/50 py-4">
              No recommendations available right now. Try refreshing!
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {recommendedTracks.map((rec) => (
                <div
                  key={rec.videoId}
                  onClick={() => handlePlaySong(rec, 0)}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#181818]/70 hover:bg-white/[0.07] border border-white/[0.05] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <img
                      src={getOptimizedImageUrl(rec.thumbnail, "sm")}
                      alt={rec.title}
                      className="w-11 h-11 rounded-lg object-cover flex-shrink-0"
                      loading="lazy"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-semibold text-white truncate">
                        {rec.title}
                      </span>
                      <span className="text-xs text-white/60 truncate">
                        {rec.artist}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!id) return;
                      await addSongToPlaylist(id, rec);
                      setRecommendedTracks((prev) =>
                        prev.filter((t) => t.videoId !== rec.videoId)
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-[#1DB954] hover:text-black text-white border border-white/15 transition-all shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
