import React, { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import {
  Play, Pause, SkipBack, SkipForward, Heart,
  Shuffle, Repeat, Repeat1, Volume2, VolumeX,
  ChevronUp, Ban,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { useLikedSongs } from "../hooks/useLikedSongs";
import { extractDominantColor, applyAmbientColor } from "../utils/colorExtractor";
import { InteractiveSeekBar } from "./InteractiveSeekBar";
import { SongContextMenu } from "./SongContextMenu";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";
import { useSettingsStore } from "../store/useSettingsStore";
import { VIBE_CLUSTER_LABELS } from "../data/fallbackCatalog";
import toast from "react-hot-toast";

const NowPlayingPanel = lazy(() =>
  import("./NowPlayingPanel").then((m) => ({ default: m.NowPlayingPanel }))
);


/**
 * BottomPlayer — visual-only playback controls.
 * All audio logic lives in AudioProvider + AudioEngine + usePlayerStore.
 */
export const BottomPlayer: React.FC = () => {
  const navigate = useNavigate();
  const [showNowPlaying, setShowNowPlaying] = useState(false);

  const { isLiked, toggleLike } = useLikedSongs();
  const compactPlayer = useSettingsStore((s) => s.compactPlayer);
  const sleepTimer = useSettingsStore((s) => s.sleepTimer);

  const {
    currentSong,
    isPlaying,
    volume,
    isShuffle,
    repeatMode,
    activeVibeCluster,
    togglePlay,
    playNext,
    playPrevious,
    hideAndSkipCurrent,
    setVolume,
    toggleShuffle,
    toggleRepeat,
  } = usePlayerStore();

  // ── Ambient color extraction ──
  useEffect(() => {
    if (!currentSong?.thumbnail) return;
    extractDominantColor(currentSong.thumbnail).then(applyAmbientColor);
  }, [currentSong?.thumbnail]);




  // ── Volume ──
  const [isMuted, setIsMuted] = useState(false);
  const prevVolume = useRef(volume);
  const handleMuteToggle = () => {
    if (isMuted) {
      setVolume(prevVolume.current);
      setIsMuted(false);
    } else {
      prevVolume.current = volume;
      setVolume(0);
      setIsMuted(true);
    }
  };



  if (!currentSong) return null;

  return (
    <>
      {showNowPlaying && (
        <Suspense fallback={null}>
          <NowPlayingPanel
            isOpen={showNowPlaying}
            onClose={() => setShowNowPlaying(false)}
          />
        </Suspense>
      )}

      <motion.div
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="relative overflow-hidden rounded-[26px] glass-player"
        style={{
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.09), 0 10px 36px rgba(0,0,0,0.55), 0 0 60px rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.10)",
        }}
      >
        {/* Ambient glow under player */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse 60% 80% at 50% 130%, rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.06) 0%, transparent 70%)",
          }}
        />

        {/* ── Progress bar (top edge of player) ── */}
        <div className="absolute top-0 left-0 right-0 h-[3px] z-10 cursor-pointer group">
          <InteractiveSeekBar className="!block w-full [&>div]:!h-[3px] [&>div]:!rounded-none" />
        </div>

        {/* ── Player body ── */}
        <div
          className={
            compactPlayer
              ? "relative z-[1] px-3 py-2 md:px-4 md:py-2.5"
              : "relative z-[1] px-3.5 py-2.5 sm:px-4 sm:py-3 md:px-5 md:py-3.5"
          }
        >
          {/* Three-column layout */}
          <div className="flex items-center gap-2.5 sm:gap-3 md:gap-4">

            {/* ── LEFT: Song info ── */}
            <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
              {/* Thumbnail (click to open Now Playing) */}
              <motion.div
                className={`relative rounded-xl overflow-hidden flex-shrink-0 cursor-pointer ${
                  compactPlayer
                    ? "w-9 h-9 md:w-10 md:h-10"
                    : "w-11 h-11 md:w-13 md:h-13"
                }`}
                whileHover={{ scale: 1.05 }}
                onClick={() => setShowNowPlaying(true)}
                style={{
                  boxShadow: "0 4px 16px rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.30)",
                }}
              >
                <AnimatePresence mode="wait">
                  <motion.img
                    key={currentSong.videoId}
                    src={getOptimizedImageUrl(currentSong.thumbnail, "sm")}
                    alt={currentSong.title}
                    className="w-full h-full object-cover"
                    decoding="async"
                    initial={{ opacity: 0, scale: 1.1 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                  />
                </AnimatePresence>
                {/* Expand icon overlay */}
                <div className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                  <ChevronUp className="w-4 h-4 text-white" />
                </div>
              </motion.div>

              {/* Title + Artist */}
              <div className="flex flex-col min-w-0">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={currentSong.videoId + "-title"}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                    className="text-sm font-semibold text-white truncate cursor-pointer hover:underline"
                    onClick={() => navigate(`/song/${currentSong.videoId}`)}
                  >
                    {currentSong.title}
                  </motion.span>
                </AnimatePresence>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="text-xs truncate cursor-pointer hover:text-white transition-colors"
                    style={{ color: "rgba(255,255,255,0.45)" }}
                    onClick={() => navigate(`/song/${currentSong.videoId}`)}
                  >
                    {currentSong.artist}
                  </span>
                  {activeVibeCluster && (
                    <span
                      className="hidden sm:inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                      style={{
                        background: "rgba(29, 185, 84, 0.14)",
                        color: "#1DB954",
                      }}
                    >
                      {VIBE_CLUSTER_LABELS[activeVibeCluster]}
                    </span>
                  )}
                  {sleepTimer !== "Off" && (
                    <span
                      className="hidden sm:inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                      style={{
                        background: "rgba(var(--accent-rgb), 0.16)",
                        color: "var(--accent)",
                      }}
                    >
                      ⏱ {sleepTimer}
                    </span>
                  )}
                </div>
              </div>

              {/* Like — mobile visible */}
              <motion.button
                type="button"
                aria-label={isLiked(currentSong.videoId) ? "Remove from liked songs" : "Add to liked songs"}
                whileHover={{ scale: 1.15 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => toggleLike(currentSong)}
                className="flex-shrink-0 p-1.5"
                style={{ color: isLiked(currentSong.videoId) ? "var(--accent)" : "rgba(255,255,255,0.45)" }}
              >
                <Heart
                  className="w-4 h-4"
                  fill={isLiked(currentSong.videoId) ? "currentColor" : "none"}
                />
              </motion.button>

              {/* Not Interested / Hide — hidden on tiny <380px screens (still in SongContextMenu) */}
              <motion.button
                type="button"
                aria-label="Not interested — hide and skip track"
                title="Not interested"
                whileHover={{ scale: 1.15 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  const title = currentSong.title;
                  hideAndSkipCurrent();
                  toast.success(`Hidden "${title}" from recommendations`);
                }}
                className="hidden min-[380px]:flex flex-shrink-0 p-1.5 text-white/45 hover:text-red-400 transition-colors"
              >
                <Ban className="w-4 h-4" />
              </motion.button>

              {/* Add to playlist / More options */}
              <div className="flex-shrink-0">
                <SongContextMenu song={currentSong} />
              </div>
            </div>

            {/* ── CENTER: Controls (desktop) / Play only (mobile) ── */}
            <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
              {/* Top row: shuffle + skip + play + skip + repeat */}
              <div className="flex items-center gap-2 md:gap-4">
                {/* Shuffle (desktop only) */}
                <motion.button
                  type="button"
                  aria-label="Toggle shuffle"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={toggleShuffle}
                  className="hidden md:flex p-1.5 transition-colors"
                  style={{ color: isShuffle ? "var(--accent)" : "rgba(255,255,255,0.50)" }}
                >
                  <Shuffle className="w-4 h-4" />
                </motion.button>

                {/* Previous (desktop only) */}
                <motion.button
                  type="button"
                  aria-label="Previous song"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={playPrevious}
                  className="hidden md:flex p-1.5"
                  style={{ color: "rgba(255,255,255,0.75)" }}
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </motion.button>

                {/* Play / Pause */}
                <motion.button
                  type="button"
                  aria-label={isPlaying ? "Pause" : "Play"}
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    togglePlay();
                  }}
                  className="w-10 h-10 md:w-11 md:h-11 rounded-full flex items-center justify-center text-black font-bold transition-all"
                  style={{
                    background: "var(--accent)",
                    boxShadow: isPlaying
                      ? "0 0 22px var(--accent-glow-strong), 0 4px 12px rgba(0,0,0,0.4)"
                      : "0 4px 12px rgba(0,0,0,0.4)",
                  }}
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </motion.button>

                {/* Next (mobile & desktop) */}
                <motion.button
                  type="button"
                  aria-label="Next song"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => playNext(true)}
                  className="flex p-1.5"
                  style={{ color: "rgba(255,255,255,0.80)" }}
                  title="Next song"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </motion.button>

                {/* Repeat (desktop only) */}
                <motion.button
                  type="button"
                  aria-label="Toggle repeat mode"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={toggleRepeat}
                  className="hidden md:flex p-1.5 transition-colors"
                  style={{ color: repeatMode !== "none" ? "var(--accent)" : "rgba(255,255,255,0.50)" }}
                >
                  {repeatMode === "one" ? (
                    <Repeat1 className="w-4 h-4" />
                  ) : (
                    <Repeat className="w-4 h-4" />
                  )}
                </motion.button>
              </div>

              {/* Time labels + seekbar (desktop) */}
              <InteractiveSeekBar layout="horizontal" className="hidden md:flex w-full min-w-[220px] max-w-[320px]" />
            </div>

            {/* ── RIGHT: Volume (desktop) ── */}
            <div className="hidden md:flex items-center gap-2.5 flex-1 justify-end min-w-0">
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                onClick={handleMuteToggle}
                style={{ color: "rgba(255,255,255,0.40)" }}
                className="hover:text-white transition-colors flex-shrink-0"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </motion.button>

              <div className="w-24 relative">
                {/* Volume track fill */}
                <div
                  className="absolute top-1/2 left-0 h-[3px] rounded-full pointer-events-none"
                  style={{
                    width: `${(isMuted ? 0 : volume) * 100}%`,
                    background: "var(--accent)",
                    transform: "translateY(-50%)",
                  }}
                />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setVolume(v);
                    if (isMuted && v > 0) setIsMuted(false);
                  }}
                  className="w-full relative z-10"
                />
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </>
  );
};
