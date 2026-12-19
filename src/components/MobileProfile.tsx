import React, { useState, useRef, useEffect } from "react";
import { Settings as SettingsIcon, SlidersHorizontal, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useTheme, THEMES, type ThemeKey } from "../contexts/ThemeContext";
import { InstallAppButton } from "./InstallAppButton";
import { UserAvatar } from "./UserAvatar";

export const MobileProfile: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fullName = user?.user_metadata?.full_name || "Listener";
  const avatarId = user?.user_metadata?.avatar_id;
  const avatarUrl = user?.user_metadata?.avatar_url;

  return (
    <div className="relative" ref={dropdownRef}>
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Open profile menu"
        className="rounded-full flex items-center justify-center focus:outline-none cursor-pointer"
      >
        <UserAvatar
          name={fullName}
          avatarId={avatarId}
          customAvatarUrl={avatarUrl}
          size={32}
        />
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="dropdown"
            className="absolute right-0 mt-2 w-60 rounded-2xl py-2 z-[120] flex flex-col gap-1"
            style={{
              background: "rgba(18,18,18,0.98)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow: "0 16px 48px rgba(0,0,0,0.75)",
              backdropFilter: "blur(20px)",
            }}
            initial={{ opacity: 0, scale: 0.92, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -8 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          >
            <div
              className="px-4 py-3 border-b flex items-center gap-3"
              style={{ borderColor: "rgba(255,255,255,0.06)" }}
            >
              <UserAvatar
                name={fullName}
                avatarId={avatarId}
                customAvatarUrl={avatarUrl}
                size={38}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider text-white/45 mb-0.5">
                  Profile
                </p>
                <p className="text-sm font-semibold text-white truncate">{fullName}</p>
                <p className="text-[11px] text-white/50 truncate">Saved locally</p>
              </div>
            </div>

            <button
              onClick={() => {
                setIsOpen(false);
                navigate("/settings?sheet=avatar");
              }}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2.5 text-white/85 hover:bg-white/5 transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" style={{ color: "var(--accent)" }} />
              Animated Avatar
            </button>

            <button
              onClick={() => {
                setIsOpen(false);
                navigate("/onboarding");
              }}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2.5 text-white/80 hover:bg-white/5 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Edit Name & Artists
            </button>

            <button
              onClick={() => {
                setIsOpen(false);
                navigate("/settings");
              }}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2.5 text-white/80 hover:bg-white/5 transition-colors cursor-pointer"
            >
              <SettingsIcon className="w-4 h-4" />
              Settings
            </button>

            <div className="px-4 py-3 border-t border-b" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-white/45 mb-3">
                Theme
              </span>
              <div className="flex items-center gap-2.5">
                {THEMES.map((t) => (
                  <motion.button
                    key={t.key}
                    whileHover={{ scale: 1.2 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => setTheme(t.key as ThemeKey)}
                    title={t.label}
                    aria-label={`Switch theme to ${t.label}`}
                    className="relative w-5 h-5 rounded-full flex-shrink-0 cursor-pointer"
                    style={{ background: t.color }}
                  >
                    {theme.key === t.key && (
                      <motion.div
                        layoutId="theme-ring-mobile"
                        className="absolute inset-[-3px] rounded-full border-2 border-white/60"
                      />
                    )}
                  </motion.button>
                ))}
              </div>
            </div>

            <div className="px-4 py-2">
              <InstallAppButton />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
