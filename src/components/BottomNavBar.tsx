import React, { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Home,
  Search,
  Library,
  Settings,
  Sparkles,
  SlidersHorizontal,
  Download,
  Disc,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "../utils/cn";
import { useAuth } from "../hooks/useAuth";
import { useTheme, THEMES, type ThemeKey } from "../contexts/ThemeContext";
import { UserAvatar } from "./UserAvatar";
import { SettingsBottomSheet } from "./settings/SettingsBottomSheet";
import { InstallAppButton } from "./InstallAppButton";

const NAV_ITEMS = [
  { icon: Home, label: "Home", path: "/" },
  { icon: Search, label: "Search", path: "/search" },
  { icon: Library, label: "Library", path: "/library" },
  { icon: Settings, label: "Settings", path: "/settings" },
];

interface BottomNavBarProps {
  onOpenDownloads?: () => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  onOpenDownloads,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);

  const fullName = user?.user_metadata?.full_name || "Listener";
  const avatarId = user?.user_metadata?.avatar_id;
  const avatarUrl = user?.user_metadata?.avatar_url;

  return (
    <>
      {/* Instagram-style floating capsule pill navigation */}
      <nav
        aria-label="Primary Mobile Navigation"
        className="md:hidden fixed left-3.5 right-3.5 mx-auto max-w-[420px] h-[60px] z-[80] rounded-full flex items-center justify-around px-2"
        style={{
          bottom: "max(12px, env(safe-area-inset-bottom, 12px))",
          background: "rgba(18, 18, 22, 0.88)",
          backdropFilter: "blur(28px) saturate(180%)",
          WebkitBackdropFilter: "blur(28px) saturate(180%)",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow:
            "0 12px 38px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.10)",
        }}
      >
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.path === "/"
              ? location.pathname === "/"
              : location.pathname.startsWith(item.path);

          return (
            <NavLink
              key={item.path}
              to={item.path}
              aria-label={item.label}
              title={item.label}
              className="relative flex items-center justify-center w-12 h-11 rounded-full transition-transform active:scale-90"
            >
              {isActive && (
                <motion.span
                  layoutId="insta-pill-active"
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: "rgba(255, 255, 255, 0.12)",
                    border: "1px solid rgba(255, 255, 255, 0.10)",
                  }}
                  transition={{ type: "spring", stiffness: 480, damping: 34 }}
                />
              )}
              <item.icon
                className={cn(
                  "relative z-10 w-[22px] h-[22px] transition-colors duration-200",
                  isActive ? "text-white" : "text-white/50"
                )}
                strokeWidth={isActive ? 2.4 : 1.9}
              />
            </NavLink>
          );
        })}

        {/* 5th slot: My Icon (Animated Profile Picture) */}
        <button
          type="button"
          onClick={() => setProfileSheetOpen(true)}
          aria-label="My Profile"
          title="My Profile"
          className="relative flex items-center justify-center w-12 h-11 rounded-full transition-transform active:scale-90 cursor-pointer"
        >
          <span
            className={cn(
              "rounded-full p-[1.5px] transition-all",
              profileSheetOpen && "ring-2 ring-[var(--accent)]"
            )}
          >
            <UserAvatar
              name={fullName}
              avatarId={avatarId}
              customAvatarUrl={avatarUrl}
              size={27}
            />
          </span>
        </button>
      </nav>

      {/* Profile Quick Sheet opened from My Icon */}
      <SettingsBottomSheet
        isOpen={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        title="Your Profile"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.07]">
            <UserAvatar
              name={fullName}
              avatarId={avatarId}
              customAvatarUrl={avatarUrl}
              size={52}
            />
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-white truncate">
                {fullName}
              </p>
              <p className="text-xs text-white/50">
                Profile &amp; taste saved locally
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => {
                setProfileSheetOpen(false);
                navigate("/settings?sheet=avatar");
              }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer transition-colors"
            >
              <Sparkles className="w-4 h-4" style={{ color: "var(--accent)" }} />
              Change Animated Profile Picture
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileSheetOpen(false);
                navigate("/spotify-playlists");
              }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer transition-colors"
            >
              <Disc className="w-4 h-4 text-[#1DB954]" />
              Spotify Playlists
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileSheetOpen(false);
                navigate("/onboarding");
              }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4 text-white/75" />
              Edit Name &amp; Artists
            </button>

            {onOpenDownloads && (
              <button
                type="button"
                onClick={() => {
                  setProfileSheetOpen(false);
                  onOpenDownloads();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4 text-white/75" />
                Downloads &amp; Import Code
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setProfileSheetOpen(false);
                navigate("/settings");
              }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer transition-colors"
            >
              <Settings className="w-4 h-4 text-white/75" />
              All Settings
            </button>
          </div>

          <div className="pt-2 border-t border-white/[0.07]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45 mb-2.5">
              Accent Theme
            </p>
            <div className="flex items-center gap-3">
              {THEMES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTheme(t.key as ThemeKey)}
                  title={t.label}
                  aria-label={`Switch theme to ${t.label}`}
                  className="relative w-7 h-7 rounded-full cursor-pointer transition-transform active:scale-90"
                  style={{
                    background: t.color,
                    boxShadow:
                      theme.key === t.key
                        ? `0 0 0 2.5px #fff, 0 0 12px ${t.glow}`
                        : "none",
                  }}
                />
              ))}
            </div>
          </div>

          <InstallAppButton />
        </div>
      </SettingsBottomSheet>
    </>
  );
};
