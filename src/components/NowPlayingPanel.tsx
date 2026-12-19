import React, { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Shuffle,
  Repeat,
  Repeat1,
  Mic2,
  ListMusic,
  Trash2,
  Ban,
} from "lucide-react";
import toast from "react-hot-toast";
import { usePlayerStore } from "../store/usePlayerStore";
import { useLikedSongs } from "../hooks/useLikedSongs";
import { InteractiveSeekBar } from "./InteractiveSeekBar";
import { SongContextMenu } from "./SongContextMenu";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

interface NowPlayingPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NowPlayingPanel: React.FC<NowPlayingPanelProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { isLiked, toggleLike } = useLikedSongs();
  const [showQueue, setShowQueue] = useState(false);

  const {
    currentSong,
    isPlaying,
    isShuffle,
    repeatMode,
    queue,
    setCurrentSong,
    setQueue,
    removeFromQueue,
    togglePlay,
    playNext,
    playPrevious,
    hideAndSkipCurrent,
    toggleShuffle,
    toggleRepeat,
  } = usePlayerStore();

  if (!currentSong || typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-[220]"
            style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(14px)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          {/* Panel */}
          <motion.div
            key="panel"
            className="fixed inset-x-3 bottom-3 md:inset-auto md:right-6 md:bottom-28 md:w-[390px] z-[225] rounded-3xl max-h-[88dvh] overflow-y-auto overscroll-contain"
            style={{
              background: "rgba(12,12,14,0.96)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow:
                "inset 0 1px 0 rgba(255,255,255,0.09), 0 24px 80px rgba(0,0,0,0.85), 0 0 120px rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.16)",
            }}
            initial={{ opacity: 0, y: 40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 400, damping: 35 }}
          >
            {/* Ambient gradient */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.18) 0%, transparent 62%)",
              }}
            />

            {/* Content */}
            <div className="relative z-10 p-6 flex flex-col gap-5">
              {/* Header */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.15em] text-white/60">
                  {showQueue ? `Up Next (${queue.length})` : "Now Playing"}
                </span>
                <button
                  type="button"
                  aria-label="Close Now Playing panel"
                  onClick={onClose}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-colors"
                  style={{ background: "rgba(255,255,255,0.08)" }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {showQueue ? (
                <div className="flex flex-col gap-2 max-h-[340px] overflow-y-auto pr-1 hide-scrollbar">
                  {queue.length === 0 ? (
                    <div className="py-12 text-center text-sm text-white/55">
                      Queue is empty. Play a song or playlist to fill Up Next.
                    </div>
                  ) : (
                    queue.map((item, idx) => (
                      <div
                        key={`${item.videoId}-${idx}`}
                        onClick={() => {
                          setCurrentSong(item);
                          setQueue(queue.slice(idx + 1));
                        }}
                        className="flex items-center gap-3 p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.05] cursor-pointer transition-colors group"
                      >
                        <img
                          src={getOptimizedImageUrl(item.thumbnail, "sm")}
                          alt={item.title}
                          className="w-10 h-10 rounded-lg object-cover flex-shrink-0"
                          loading="lazy"
                          decoding="async"
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="text-xs font-semibold text-white truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] text-white/60 truncate">
                            {item.artist}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item.title} from queue`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromQueue(item.videoId);
                          }}
                          className="p-1.5 rounded-lg text-white/40 hover:text-red-400 hover:bg-white/5 opacity-0 group-hover:opacity-100 transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <>
                  {/* Artwork with glowing aura */}
                  <div className="flex justify-center py-1">
                    <motion.div
                      className="relative w-52 h-52 rounded-2xl overflow-hidden border border-white/10"
                      style={{
                        boxShadow:
                          "0 18px 48px rgba(var(--ambient-r),var(--ambient-g),var(--ambient-b),0.36), 0 8px 24px rgba(0,0,0,0.65)",
                      }}
                      animate={{ scale: isPlaying ? 1 : 0.94 }}
                      transition={{ type: "spring", stiffness: 200, damping: 25 }}
                    >
                      <img
                        src={getOptimizedImageUrl(currentSong.thumbnail, "lg")}
                        alt={currentSong.title}
                        className="w-full h-full object-cover"
                        decoding="async"
                      />
                    </motion.div>
                  </div>

                  {/* Song info */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col min-w-0">
                      <span className="text-lg font-bold text-white truncate leading-tight">
                        {currentSong.title}
                      </span>
                      <span className="text-sm text-white/65 mt-0.5 truncate">
                        {currentSong.artist}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <motion.button
                        type="button"
                        aria-label="Not interested — hide and skip track"
                        title="Not interested"
                        whileHover={{ scale: 1.15 }}
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          const t = currentSong.title;
                          hideAndSkipCurrent();
                          toast.success(`Hidden "${t}" from recommendations`);
                        }}
                        className="p-1.5 text-white/45 hover:text-red-400 transition-colors"
                      >
                        <Ban className="w-5 h-5" />
                      </motion.button>
                      <motion.button
                        type="button"
                        aria-label={isLiked(currentSong.videoId) ? "Unlike song" : "Like song"}
                        whileHover={{ scale: 1.2 }}
                        whileTap={{ scale: 0.9 }}
                        onClick={() => toggleLike(currentSong)}
                        className="flex-shrink-0 pt-0.5"
                        style={{
                          color: isLiked(currentSong.videoId)
                            ? "var(--accent)"
                            : "rgba(255,255,255,0.45)",
                        }}
                      >
                        <Heart
                          className="w-6 h-6"
                          fill={isLiked(currentSong.videoId) ? "currentColor" : "none"}
                        />
                      </motion.button>
                      <SongContextMenu song={currentSong} />
                    </div>
                  </div>

                  {/* Seekbar */}
                  <InteractiveSeekBar showLabels={true} className="w-full" />

                  {/* Playback controls */}
                  <div className="flex items-center justify-between px-2">
                    <motion.button
                      type="button"
                      aria-label="Toggle shuffle"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={toggleShuffle}
                      style={{
                        color: isShuffle ? "var(--accent)" : "rgba(255,255,255,0.55)",
                      }}
                    >
                      <Shuffle className="w-5 h-5" />
                    </motion.button>

                    <motion.button
                      type="button"
                      aria-label="Previous song"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={playPrevious}
                      style={{ color: "rgba(255,255,255,0.80)" }}
                    >
                      <SkipBack className="w-6 h-6 fill-current" />
                    </motion.button>

                    <motion.button
                      type="button"
                      aria-label={isPlaying ? "Pause" : "Play"}
                      whileHover={{ scale: 1.06 }}
                      whileTap={{ scale: 0.94 }}
                      onClick={() => togglePlay()}
                      className="w-14 h-14 rounded-full flex items-center justify-center text-black"
                      style={{
                        background: "var(--accent)",
                        boxShadow:
                          "0 0 24px var(--accent-glow-strong), 0 4px 16px rgba(0,0,0,0.4)",
                      }}
                    >
                      {isPlaying ? (
                        <Pause className="w-6 h-6 fill-current" />
                      ) : (
                        <Play className="w-6 h-6 fill-current ml-0.5" />
                      )}
                    </motion.button>

                    <motion.button
                      type="button"
                      aria-label="Next song"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => playNext(true)}
                      style={{ color: "rgba(255,255,255,0.80)" }}
                    >
                      <SkipForward className="w-6 h-6 fill-current" />
                    </motion.button>

                    <motion.button
                      type="button"
                      aria-label="Cycle repeat mode"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={toggleRepeat}
                      style={{
                        color:
                          repeatMode !== "none"
                            ? "var(--accent)"
                            : "rgba(255,255,255,0.55)",
                      }}
                    >
                      {repeatMode === "one" ? (
                        <Repeat1 className="w-5 h-5" />
                      ) : (
                        <Repeat className="w-5 h-5" />
                      )}
                    </motion.button>
                  </div>
                </>
              )}

              {/* Action buttons */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigate(`/song/${currentSong.videoId}`);
                    onClose();
                  }}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] transition-colors cursor-pointer"
                >
                  <Mic2 className="w-4 h-4" />
                  Lyrics
                </button>
                <button
                  type="button"
                  onClick={() => setShowQueue((q) => !q)}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  style={
                    showQueue
                      ? { background: "var(--accent)", color: "#000" }
                      : {
                          background: "rgba(255,255,255,0.06)",
                          color: "rgba(255,255,255,0.75)",
                        }
                  }
                >
                  <ListMusic className="w-4 h-4" />
                  {showQueue ? "Back to Player" : `Queue (${queue.length})`}
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
};
