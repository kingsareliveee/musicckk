import React from "react";
import { motion } from "framer-motion";
import { Play, Pause, Sparkles } from "lucide-react";
import { cn } from "../utils/cn";
import { SongContextMenu } from "./SongContextMenu";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

interface GlassCardProps {
  title: string;
  subtitle: string;
  imageUrl: string;
  className?: string;
  onClick?: () => void;
  song?: Song;
  subtitleSecondary?: string;
  actionSlot?: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  title,
  subtitle,
  imageUrl,
  className,
  onClick,
  song,
  subtitleSecondary,
  actionSlot,
}) => {
  const currentSong = usePlayerStore((s) => s.currentSong);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isActive = !!(song && currentSong?.videoId === song.videoId);

  const optimizedSrc = getOptimizedImageUrl(
    imageUrl ||
      "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=250&q=75&auto=format&fit=crop",
    "md"
  );

  return (
    <motion.div
      whileHover={{ y: -5, scale: 1.015 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 380, damping: 28 }}
      className={cn(
        "group relative p-3 rounded-2xl cursor-pointer overflow-hidden glass-card-surface h-full flex flex-col",
        isActive && "ring-1 ring-[var(--accent)]/60 shadow-[0_0_28px_var(--accent-glow)]",
        className
      )}
      onClick={onClick}
    >
      {/* Artwork */}
      <div className="relative aspect-square rounded-xl overflow-hidden mb-3 bg-white/[0.04]">
        <img
          src={optimizedSrc}
          alt={title}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
          decoding="async"
          onError={(e) => {
            const target = e.currentTarget;
            target.onerror = null;
            target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(title)}&size=128&background=1a1a2e&color=fff&bold=true`;
          }}
        />

        {/* Subtle bottom gradient for badge & button legibility */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent opacity-60 group-hover:opacity-90 transition-opacity duration-300" />

        {/* Active Playing Equalizer Badge */}
        {isActive && (
          <div
            className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full flex items-center gap-1.5 backdrop-blur-md text-[10px] font-bold uppercase tracking-wider text-black shadow-lg"
            style={{ background: "var(--accent)" }}
          >
            <span className="flex items-end gap-[2px] h-2.5">
              <span className={cn("w-[2px] bg-black rounded-full", isPlaying ? "eq-bar-1 h-full" : "h-1.5")} />
              <span className={cn("w-[2px] bg-black rounded-full", isPlaying ? "eq-bar-2 h-2" : "h-1")} />
              <span className={cn("w-[2px] bg-black rounded-full", isPlaying ? "eq-bar-3 h-2.5" : "h-2")} />
            </span>
            {isPlaying ? "Playing" : "Paused"}
          </div>
        )}

        {/* Action buttons (Not interested + Context menu) */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity z-10">
          {actionSlot}
          {song && (
            <SongContextMenu
              song={song}
              className="[&>button]:bg-black/65 [&>button]:backdrop-blur-md [&>button]:border [&>button]:border-white/10 [&>button]:rounded-full [&>button]:shadow-lg"
            />
          )}
        </div>

        {/* Play / Pause FAB */}
        <div
          className={cn(
            "absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center text-black shadow-xl transition-all duration-300",
            isActive
              ? "opacity-100 translate-y-0 scale-100"
              : "opacity-0 translate-y-2 scale-90 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100"
          )}
          style={{
            background: "var(--accent)",
            boxShadow: "0 6px 20px rgba(0,0,0,0.45), 0 0 18px var(--accent-glow)",
          }}
        >
          {isActive && isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </div>
      </div>

      {/* Text */}
      <div className="flex flex-col px-0.5 pb-0.5 flex-1">
        <h3
          className={cn(
            "text-sm font-semibold truncate leading-tight mb-0.5 transition-colors",
            isActive ? "text-[var(--accent)]" : "text-white group-hover:text-white"
          )}
        >
          {title}
        </h3>
        <p className="text-xs text-white/65 truncate">{subtitle}</p>
        {subtitleSecondary && (
          <div className="mt-auto pt-2">
            <p className="inline-flex items-start gap-1.5 text-[11px] text-white/75 leading-snug bg-white/[0.04] border border-white/[0.07] rounded-lg px-2 py-1.5 w-full">
              <Sparkles className="w-3 h-3 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} />
              <span className="line-clamp-2">{subtitleSecondary}</span>
            </p>
          </div>
        )}
      </div>
    </motion.div>
  );
};
