import React from "react";
import { ANIMATED_AVATAR_PRESETS, DEFAULT_AVATAR_ID } from "../lib/animatedAvatars";
import { cn } from "../utils/cn";

interface UserAvatarProps {
  name?: string;
  avatarId?: string;
  customAvatarUrl?: string;
  size?: number;
  className?: string;
  roundedClass?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name = "Listener",
  avatarId,
  customAvatarUrl,
  size = 36,
  className,
  roundedClass = "rounded-full",
}) => {
  const initial = (name.trim()[0] || "M").toUpperCase();
  const preset =
    ANIMATED_AVATAR_PRESETS.find((p) => p.id === avatarId) ||
    ANIMATED_AVATAR_PRESETS.find((p) => p.id === DEFAULT_AVATAR_ID)!;

  if (customAvatarUrl) {
    return (
      <div
        className={cn(
          "relative overflow-hidden flex-shrink-0 bg-[#181818] select-none",
          roundedClass,
          className
        )}
        style={{
          width: size,
          height: size,
          boxShadow: "0 0 0 1.5px rgba(var(--accent-rgb), 0.65)",
        }}
      >
        <img
          src={customAvatarUrl}
          alt={name}
          className="w-full h-full object-cover"
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative overflow-hidden flex-shrink-0 flex items-center justify-center select-none",
        roundedClass,
        className
      )}
      style={{
        width: size,
        height: size,
        background: preset.gradient,
        backgroundSize: "200% 200%",
        animation: "avatar-gradient-shift 5s ease infinite",
        boxShadow: "0 0 0 1.5px rgba(255,255,255,0.22), 0 4px 14px rgba(0,0,0,0.4)",
      }}
    >
      {/* Preset-specific lightweight CSS/SVG animation */}
      {preset.id === "vinyl-aura" && (
        <div className="relative w-[78%] h-[78%] rounded-full overflow-hidden avatar-spin border border-white/30">
          <img
            src="/favicon.png"
            alt={name}
            className="w-full h-full object-cover"
            decoding="async"
          />
        </div>
      )}

      {preset.id === "neon-eq" && (
        <div className="flex items-end gap-[2px]" style={{ height: size * 0.44 }}>
          <span className="w-[3px] rounded-full bg-white eq-bar-1" style={{ height: "100%" }} />
          <span className="w-[3px] rounded-full bg-white eq-bar-2" style={{ height: "75%" }} />
          <span className="w-[3px] rounded-full bg-white eq-bar-3" style={{ height: "90%" }} />
          <span className="w-[3px] rounded-full bg-white eq-bar-1" style={{ height: "65%" }} />
        </div>
      )}

      {preset.id === "cosmic-aurora" && (
        <>
          <span
            className="absolute inset-[14%] rounded-full border border-white/50 animate-ping"
            style={{ animationDuration: "2.8s" }}
          />
          <span
            className="relative font-extrabold text-white drop-shadow"
            style={{ fontSize: Math.max(11, Math.round(size * 0.4)) }}
          >
            {initial}
          </span>
        </>
      )}

      {preset.id === "sunset-synth" && (
        <>
          <span className="absolute inset-[12%] rounded-full border border-dashed border-white/60 avatar-spin" />
          <span
            className="relative font-extrabold text-white drop-shadow"
            style={{ fontSize: Math.max(11, Math.round(size * 0.38)) }}
          >
            {initial}
          </span>
        </>
      )}

      {preset.id === "emerald-wave" && (
        <>
          <span
            className="absolute inset-[10%] rounded-full border-2 border-white/60"
            style={{ animation: "breathe 2.2s ease-in-out infinite" }}
          />
          <span
            className="relative font-extrabold text-white drop-shadow"
            style={{ fontSize: Math.max(11, Math.round(size * 0.4)) }}
          >
            {initial}
          </span>
        </>
      )}

      {preset.id === "gold-disc" && (
        <div
          className="w-[74%] h-[74%] rounded-full flex items-center justify-center avatar-spin border border-black/30"
          style={{
            background:
              "radial-gradient(circle, #181818 0%, #181818 28%, rgba(0,0,0,0.2) 30%, transparent 60%)",
          }}
        >
          <span className="w-[22%] h-[22%] rounded-full bg-white/90" />
        </div>
      )}

      {preset.id === "rose-nebula" && (
        <>
          <span
            className="absolute top-[18%] left-[22%] w-[14%] h-[14%] rounded-full bg-white/80"
            style={{ animation: "breathe 1.8s ease-in-out infinite" }}
          />
          <span
            className="absolute bottom-[20%] right-[22%] w-[10%] h-[10%] rounded-full bg-white/70"
            style={{ animation: "breathe 2.4s ease-in-out 0.4s infinite" }}
          />
          <span
            className="relative font-extrabold text-white drop-shadow"
            style={{ fontSize: Math.max(11, Math.round(size * 0.4)) }}
          >
            {initial}
          </span>
        </>
      )}

      {preset.id === "midnight-cyber" && (
        <svg
          viewBox="0 0 36 36"
          className="w-[72%] h-[72%] text-white"
          fill="none"
          style={{ animation: "breathe 2.2s ease-in-out infinite" }}
        >
          <path
            d="M7 20v-2a11 11 0 0 1 22 0v2"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <rect x="5" y="18" width="5" height="9" rx="2.5" fill="currentColor" />
          <rect x="26" y="18" width="5" height="9" rx="2.5" fill="currentColor" />
          <circle cx="14" cy="21" r="1.5" fill="#22d3ee" />
          <circle cx="22" cy="21" r="1.5" fill="#22d3ee" />
        </svg>
      )}
    </div>
  );
};
