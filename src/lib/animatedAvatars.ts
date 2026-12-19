export interface AnimatedAvatarPreset {
  id: string;
  label: string;
  vibe: string;
  gradient: string;
}

export const ANIMATED_AVATAR_PRESETS: AnimatedAvatarPreset[] = [
  {
    id: "vinyl-aura",
    label: "Vinyl Aura",
    vibe: "Classic Musick spin",
    gradient: "linear-gradient(135deg, #1DB954 0%, #0f172a 65%, #1DB954 100%)",
  },
  {
    id: "cosmic-aurora",
    label: "Cosmic Drift",
    vibe: "Shifting nebula glow",
    gradient: "linear-gradient(135deg, #6366f1 0%, #ec4899 50%, #22d3ee 100%)",
  },
  {
    id: "neon-eq",
    label: "Beat Pulse",
    vibe: "Live equalizer bars",
    gradient: "linear-gradient(135deg, #06b6d4 0%, #3b82f6 50%, #8b5cf6 100%)",
  },
  {
    id: "sunset-synth",
    label: "Synth Orbit",
    vibe: "Warm retro orbit",
    gradient: "linear-gradient(135deg, #f97316 0%, #ef4444 50%, #a855f7 100%)",
  },
  {
    id: "emerald-wave",
    label: "Sonic Ring",
    vibe: "Rippling soundwave",
    gradient: "linear-gradient(135deg, #10b981 0%, #14b8a6 50%, #0ea5e9 100%)",
  },
  {
    id: "gold-disc",
    label: "Gold Record",
    vibe: "Shimmering vinyl disc",
    gradient: "linear-gradient(135deg, #f59e0b 0%, #fde047 50%, #ca8a04 100%)",
  },
  {
    id: "rose-nebula",
    label: "Rose Bloom",
    vibe: "Floating stardust",
    gradient: "linear-gradient(135deg, #f43f5e 0%, #fb7185 50%, #c084fc 100%)",
  },
  {
    id: "midnight-cyber",
    label: "Cyber Cat",
    vibe: "Headphone vibes",
    gradient: "linear-gradient(135deg, #1e1b4b 0%, #4338ca 50%, #06b6d4 100%)",
  },
];

export const DEFAULT_AVATAR_ID = "vinyl-aura";
