import React, { useState, useRef, useEffect } from "react";
import { User as UserIcon, Settings as SettingsIcon, SlidersHorizontal } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useTheme, THEMES, type ThemeKey } from "../contexts/ThemeContext";
import { InstallAppButton } from "./InstallAppButton";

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

  return (
    <div className="relative" ref={dropdownRef}>
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Open profile menu"
        className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center focus:outline-none"
        style={{ border: "2px solid var(--accent)" }}
      >
        <div
          className="w-full h-full flex items-center justify-center text-black text-xs font-bold"
          style={{ background: "var(--accent)" }}
        >
          {fullName[0]?.toUpperCase() || <UserIcon className="w-4 h-4" />}
        </div>
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="dropdown"
            className="absolute right-0 mt-2 w-56 rounded-xl py-2 z-50 flex flex-col gap-1"
            style={{
              background: "rgba(18,18,18,0.97)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow: "0 16px 48px rgba(0,0,0,0.7)",
              backdropFilter: "blur(20px)",
            }}
            initial={{ opacity: 0, scale: 0.92, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -8 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          >
            <div className="px-4 py-3 border-b" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
              <p className="text-[10px] uppercase tracking-wider text-white/45 mb-0.5">
                Profile
              </p>
              <p className="text-sm font-semibold text-white truncate">{fullName}</p>
              <p className="text-[11px] text-white/50 truncate mt-0.5">Saved locally</p>
            </div>

            <button
              onClick={() => {
                setIsOpen(false);
                navigate("/onboarding");
              }}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2.5 text-white/80 hover:bg-white/5 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Edit Name & Artists
            </button>

            <button
              onClick={() => {
                setIsOpen(false);
                navigate("/settings");
              }}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2.5 text-white/80 hover:bg-white/5 transition-colors"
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
                    className="relative w-5 h-5 rounded-full flex-shrink-0"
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
