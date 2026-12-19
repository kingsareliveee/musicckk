import React, { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  User,
  Trash2,
  Play,
  Music,
  Zap,
  Volume2,
  Timer,
  Sparkles,
  Compass,
  History,
  Layers,
  RotateCcw,
  FileText,
  Languages,
  AlignLeft,
  Type,
  Download,
  Wifi,
  HardDrive,
  Trash,
  Eye,
  Clock,
  Search,
  Upload,
  Palette,
  MonitorSmartphone,
  Shield,
  BookOpen,
  Bug,
  Check,
  Edit3,
  Repeat,
  Gauge,
  AlertTriangle,
  Send,
  Image as ImageIcon,
  HardDriveDownload,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useTheme, THEMES, type ThemeKey } from "../contexts/ThemeContext";
import { clearAllHistory, fetchRecentHistory } from "../lib/listeningHistory";
import { clearJioSaavnMemoryCache } from "../lib/jiosaavn";
import { getLocalSeedArtists } from "../services/musicEngine";
import { getDislikedSongs } from "../lib/dislikedSongs";
import { ANIMATED_AVATAR_PRESETS, DEFAULT_AVATAR_ID } from "../lib/animatedAvatars";
import { UserAvatar } from "../components/UserAvatar";
import { BrandLogo } from "../components/BrandLogo";
import {
  useSettingsStore,
  measureStorageUsage,
  type SleepTimerOption,
  type AudioQualityOption,
  type LyricsModeOption,
  type DownloadQualityOption,
} from "../store/useSettingsStore";
import { SettingsSection } from "../components/settings/SettingsSection";
import { SettingsToggle } from "../components/settings/SettingsToggle";
import { SettingsSelect } from "../components/settings/SettingsSelect";
import { SettingsSlider } from "../components/settings/SettingsSlider";
import { SettingsNavigationRow } from "../components/settings/SettingsNavigationRow";
import { SettingsDangerRow } from "../components/settings/SettingsDangerRow";
import { SettingsBottomSheet } from "../components/settings/SettingsBottomSheet";
import { SettingsRow } from "../components/settings/SettingsRow";
import toast from "react-hot-toast";

type SheetType =
  | "avatar"
  | "sleepTimer"
  | "audioQuality"
  | "lyricsMode"
  | "downloadQuality"
  | "editName"
  | "deleteAccount"
  | "clearCache"
  | "clearPersonalisation"
  | "resetTaste"
  | "privacyPolicy"
  | "terms"
  | "reportProblem"
  | "openSourceLicences"
  | "exportData"
  | null;

export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user, updateName, updateAvatar, resetProfile } = useAuth();
  const { theme, setTheme } = useTheme();

  // Global persisted settings store
  const settings = useSettingsStore();
  const {
    autoplay,
    audioQuality,
    crossfade,
    volumeNorm,
    gapless,
    sleepTimer,
    sleepTimerEndsAt,
    personalised,
    discoverMode,
    useHistory,
    preferSimilar,
    avoidRecent,
    autoLyrics,
    engTranslation,
    autoScroll,
    lyricsMode,
    offlineMusic,
    downloadQuality,
    wifiOnly,
    wifiOnlyHighQuality,
    listeningHistory,
    recentlyPlayed,
    searchHistory,
    animations,
    compactPlayer,
    setSetting,
    setSleepTimerOption,
  } = settings;

  const [activeSheet, setActiveSheet] = useState<SheetType>(() =>
    searchParams.get("sheet") === "avatar" ? "avatar" : null
  );
  const [savingName, setSavingName] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [customImageUrlInput, setCustomImageUrlInput] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [reportText, setReportText] = useState("");

  // Live storage usage measurement
  const [storageInfo, setStorageInfo] = useState({
    formattedTotal: "Measuring...",
    cacheBytes: 0,
    offlineCount: 0,
  });

  // Live sleep timer tick
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const refreshStorage = useCallback(async () => {
    const res = await measureStorageUsage();
    setStorageInfo({
      formattedTotal: res.formattedTotal,
      cacheBytes: res.cacheBytes,
      offlineCount: res.offlineCount,
    });
  }, []);

  useEffect(() => {
    let active = true;
    measureStorageUsage().then((res) => {
      if (!active) return;
      setStorageInfo({
        formattedTotal: res.formattedTotal,
        cacheBytes: res.cacheBytes,
        offlineCount: res.offlineCount,
      });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (searchParams.get("sheet") === "avatar") {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt]);

  const sleepCountdown = (() => {
    if (!sleepTimerEndsAt) return "";
    const diff = Math.max(0, sleepTimerEndsAt - nowMs);
    if (diff <= 0) return "";
    const mins = Math.floor(diff / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    return `${mins}:${String(secs).padStart(2, "0")} left`;
  })();

  const fullName = user?.user_metadata?.full_name || "Listener";
  const avatarId = user?.user_metadata?.avatar_id || DEFAULT_AVATAR_ID;
  const avatarUrl = user?.user_metadata?.avatar_url;

  const openSheet = (s: SheetType) => setActiveSheet(s);
  const closeSheet = () => setActiveSheet(null);

  const handleOpenEditName = () => {
    setEditFirstName(user?.firstName || fullName.split(" ")[0] || "");
    setEditLastName(user?.lastName || "");
    openSheet("editName");
  };

  // 1. Edit Display Name (First + Last)
  const handleSaveDisplayName = async () => {
    const f = editFirstName.trim();
    const l = editLastName.trim();
    if (!f) {
      toast.error("First name cannot be empty");
      return;
    }
    setSavingName(true);
    try {
      updateName(f, l);
      toast.success("Name updated!");
      closeSheet();
    } catch {
      toast.error("Failed to update name");
    } finally {
      setSavingName(false);
    }
  };

  // 2. Animated Avatar Upload / URL
  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      toast.error("Please choose an image or GIF under 1.5 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateAvatar("custom", reader.result);
        toast.success("Animated profile picture updated!");
        closeSheet();
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyCustomUrl = () => {
    const trimmed = customImageUrlInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith("data:image/")) {
      toast.error("Enter a valid image or GIF URL (https://...)");
      return;
    }
    updateAvatar("custom", trimmed);
    setCustomImageUrlInput("");
    toast.success("Profile picture updated!");
    closeSheet();
  };

  // 3. Clear Cache (Real)
  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      clearJioSaavnMemoryCache();
      Object.keys(localStorage).forEach((key) => {
        if (
          key.includes("cache") ||
          key.includes("jiosaavn") ||
          key.startsWith("musick-offline-tracks") ||
          key.startsWith("musick_lrc_") ||
          key.startsWith("musick_trans_") ||
          key.startsWith("musick_popular_")
        ) {
          try {
            localStorage.removeItem(key);
          } catch {
            /* ignore */
          }
        }
      });
      if ("caches" in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      queryClient.clear();
      await refreshStorage();
      toast.success("Cache cleared");
      closeSheet();
    } catch {
      toast.error("Failed to clear cache");
    } finally {
      setClearingCache(false);
    }
  };

  // 4. Reset Music Taste
  const handleResetTaste = async () => {
    try {
      [
        "musick-user-seed-artists",
        "musick-pref-artists",
        "musick-user-events",
        "musick-onboarding-completed",
      ].forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {
          /* ignore */
        }
      });
      Object.keys(localStorage).forEach((key) => {
        if (
          key.includes("musick-onboarding") ||
          key.includes("musick-taste") ||
          key.includes("artist_preferences")
        ) {
          try {
            localStorage.removeItem(key);
          } catch {
            /* ignore */
          }
        }
      });
      queryClient.invalidateQueries({ queryKey: ["user-seed-artists"] });
      queryClient.invalidateQueries({ queryKey: ["home-music-engine"] });
      toast.success("Music taste reset — pick your artists!");
      closeSheet();
      navigate("/onboarding");
    } catch {
      toast.error("Failed to reset music taste");
    }
  };

  // 5. Clear Personalisation Data
  const handleClearPersonalisation = async () => {
    try {
      [
        "musick-recently-played-v1",
        "musick-top-tracks",
        "musick-recent-search-items",
        "musick-search-history",
        "musick-user-events",
      ].forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {
          /* ignore */
        }
      });
      Object.keys(localStorage).forEach((key) => {
        if (key.includes("disliked")) {
          try {
            localStorage.removeItem(key);
          } catch {
            /* ignore */
          }
        }
      });
      await clearAllHistory();
      queryClient.invalidateQueries({ queryKey: ["home-music-engine"] });
      toast.success("Personalisation data & history cleared");
      closeSheet();
      refreshStorage();
    } catch {
      toast.error("Failed to clear data");
    }
  };

  // 6. Export My Data
  const handleExportData = async () => {
    setExportingData(true);
    try {
      const historyRes = await fetchRecentHistory(undefined, 500);
      const data = {
        exported_at: new Date().toISOString(),
        profile: {
          first_name: user?.firstName ?? "",
          last_name: user?.lastName ?? "",
          display_name: fullName,
          avatar_id: avatarId,
        },
        selected_artists: getLocalSeedArtists(),
        liked_songs: JSON.parse(localStorage.getItem("musick-liked-songs-v1") || "{}"),
        disliked_songs: getDislikedSongs(),
        listening_history: historyRes.data,
        playlists: JSON.parse(localStorage.getItem("musick-local-playlists-v1") || "[]"),
        settings: JSON.parse(localStorage.getItem("musick-settings-v1") || "{}"),
      };

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `musick-data-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Data exported successfully!");
      closeSheet();
    } catch {
      toast.error("Failed to export data");
    } finally {
      setExportingData(false);
    }
  };

  // 7. Report a Problem
  const handleSendReport = async () => {
    const diagnostics = `${reportText}\n\n---\nUser: ${fullName}\nStorage: ${storageInfo.formattedTotal}\nQuality: ${audioQuality}\nApp Version: v1.1.0\nDate: ${new Date().toISOString()}`;
    try {
      await navigator.clipboard?.writeText(diagnostics);
    } catch {
      /* clipboard optional */
    }
    const subject = encodeURIComponent("Musick — Problem Report");
    const body = encodeURIComponent(diagnostics);
    window.open(`mailto:support@musick.app?subject=${subject}&body=${body}`, "_blank");
    toast.success("Report copied & email client opened!");
    setReportText("");
    closeSheet();
  };

  return (
    <>
      <div className="min-h-full max-w-3xl mx-auto pb-6">
        {/* Floating Header Pills (no black bar box) */}
        <div className="sticky top-0 z-30 flex items-center justify-between gap-3 py-2 mb-4 bg-transparent pointer-events-none">
          <div
            className="pointer-events-auto inline-flex items-center gap-2.5 pl-1.5 pr-4 py-1.5 rounded-full min-w-0"
            style={{
              background: "rgba(255,255,255,0.08)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              border: "1px solid rgba(255,255,255,0.14)",
              boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
            }}
          >
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => navigate(-1)}
              aria-label="Go back"
              className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 cursor-pointer bg-white/[0.08] hover:bg-white/[0.14]"
            >
              <ArrowLeft className="w-4 h-4 text-white/85" />
            </motion.button>
            <h1
              className="text-base sm:text-lg font-bold text-white truncate"
              style={{ fontFamily: "'Outfit', sans-serif", letterSpacing: "0.01em" }}
            >
              Settings
            </h1>
          </div>
          {sleepCountdown && (
            <span
              className="pointer-events-auto text-xs font-semibold px-3 py-1.5 rounded-full shrink-0 backdrop-blur-xl"
              style={{
                background: "rgba(var(--accent-rgb), 0.16)",
                color: "var(--accent)",
                border: "1px solid rgba(var(--accent-rgb), 0.30)",
              }}
            >
              ⏱ {sleepCountdown}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-6">
          {/* 1 · ACCOUNT */}
          <SettingsSection title="Account" index={0}>
            <div
              className="flex items-center gap-3.5 sm:gap-4 px-4 py-4 border-b"
              style={{ borderColor: "rgba(255,255,255,0.05)" }}
            >
              <button
                type="button"
                onClick={() => openSheet("avatar")}
                aria-label="Change animated profile picture"
                className="relative group flex-shrink-0 cursor-pointer"
              >
                <UserAvatar
                  name={fullName}
                  avatarId={avatarId}
                  customAvatarUrl={avatarUrl}
                  size={56}
                />
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#181818] border border-white/20 flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                  <Edit3 className="w-3 h-3" />
                </span>
              </button>

              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold text-white truncate">{fullName}</p>
                <p className="text-xs truncate mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }}>
                  Saved locally on this device
                </p>
              </div>
              <motion.button
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={handleOpenEditName}
                aria-label="Edit name"
                className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 cursor-pointer"
                style={{ background: "rgba(255,255,255,0.06)" }}
              >
                <Edit3 className="w-4 h-4 text-white/65" />
              </motion.button>
            </div>

            <SettingsNavigationRow
              icon={<ImageIcon />}
              title="Animated Profile Picture"
              description="Choose a cosmic animated avatar or upload your own GIF / photo"
              value={avatarUrl ? "Custom" : ANIMATED_AVATAR_PRESETS.find((p) => p.id === avatarId)?.label || "Vinyl Aura"}
              onClick={() => openSheet("avatar")}
            />
            <SettingsNavigationRow
              icon={<User />}
              title="Edit Name"
              description="Update your first and last name"
              onClick={handleOpenEditName}
            />
            <SettingsRow
              icon={<HardDriveDownload />}
              title="Storage Mode"
              description="All playlists, likes, and history stay in localStorage"
              trailing={
                <span className="text-xs text-[#1DB954] font-semibold">
                  Local Device
                </span>
              }
            />
            <SettingsDangerRow
              icon={<Trash2 />}
              title="Reset Local Profile & Data"
              description="Clear your name, artists, playlists, and start fresh"
              onClick={() => { setDeleteConfirmText(""); openSheet("deleteAccount"); }}
              isLast
            />
          </SettingsSection>

          {/* 2 · PLAYBACK */}
          <SettingsSection title="Playback" index={1}>
            <SettingsToggle
              icon={<Play />}
              title="Autoplay"
              description="Continue playing similar music automatically when queue ends"
              value={autoplay}
              onChange={(v) => setSetting("autoplay", v)}
            />
            <SettingsSelect
              icon={<Gauge />}
              title="Audio Quality"
              description="Choose streaming bitrate (320kbps / 160kbps / 96kbps)"
              value={audioQuality}
              onClick={() => openSheet("audioQuality")}
            />
            <SettingsSlider
              icon={<Zap />}
              title="Crossfade"
              description="Smooth volume transition between songs"
              value={crossfade}
              min={0}
              max={12}
              step={1}
              unit="s"
              onChange={(v) => setSetting("crossfade", v)}
            />
            <SettingsToggle
              icon={<Volume2 />}
              title="Volume Normalisation"
              description="Keep consistent loudness across tracks"
              value={volumeNorm}
              onChange={(v) => setSetting("volumeNorm", v)}
            />
            <SettingsToggle
              icon={<Repeat />}
              title="Gapless Playback"
              description="Pre-buffer the next song for instant transitions"
              value={gapless}
              onChange={(v) => setSetting("gapless", v)}
            />
            <SettingsSelect
              icon={<Timer />}
              title="Sleep Timer"
              description="Automatically pause music after a set time"
              value={sleepCountdown ? `${sleepTimer} (${sleepCountdown})` : sleepTimer}
              onClick={() => openSheet("sleepTimer")}
              isLast
            />
          </SettingsSection>

          {/* 3 · RECOMMENDATIONS */}
          <SettingsSection title="Recommendations" index={2}>
            <SettingsToggle
              icon={<Sparkles />}
              title="Personalised Recommendations"
              description="Tailor home mixes to your selected artists & likes"
              value={personalised}
              onChange={(v) => setSetting("personalised", v)}
            />
            <SettingsToggle
              icon={<Compass />}
              title="Discover Mode"
              description="Surface fresh adjacent artists before familiar favorites"
              value={discoverMode}
              onChange={(v) => setSetting("discoverMode", v)}
            />
            <SettingsToggle
              icon={<History />}
              title="Use Listening History"
              description="Improve suggestions based on what you play"
              value={useHistory}
              onChange={(v) => setSetting("useHistory", v)}
            />
            <SettingsToggle
              icon={<Layers />}
              title="Prefer Similar Genres"
              description="Stay close to your favourite artists' sound profile"
              value={preferSimilar}
              onChange={(v) => setSetting("preferSimilar", v)}
            />
            <SettingsToggle
              icon={<RotateCcw />}
              title="Avoid Recently Played"
              description="Hide songs you've heard recently from recommendations"
              value={avoidRecent}
              onChange={(v) => setSetting("avoidRecent", v)}
            />
            <SettingsDangerRow
              icon={<RotateCcw />}
              title="Reset Music Taste"
              description="Start fresh with artist selection onboarding"
              onClick={() => openSheet("resetTaste")}
              isLast
            />
          </SettingsSection>

          {/* 4 · LYRICS */}
          <SettingsSection title="Lyrics" index={3}>
            <SettingsToggle
              icon={<FileText />}
              title="Show Lyrics Automatically"
              description="Display lyrics automatically on song detail pages"
              value={autoLyrics}
              onChange={(v) => setSetting("autoLyrics", v)}
            />
            <SettingsToggle
              icon={<Languages />}
              title="English Translation"
              description="Translate non-English lyrics automatically"
              value={engTranslation}
              onChange={(v) => setSetting("engTranslation", v)}
            />
            <SettingsToggle
              icon={<AlignLeft />}
              title="Auto Scroll"
              description="Synced lyrics scroll automatically with playback"
              value={autoScroll}
              onChange={(v) => setSetting("autoScroll", v)}
            />
            <SettingsSelect
              icon={<Type />}
              title="Lyrics Display Mode"
              description="Choose which lyrics version to show"
              value={lyricsMode}
              onClick={() => openSheet("lyricsMode")}
              isLast
            />
          </SettingsSection>

          {/* 5 · DOWNLOADS & STORAGE */}
          <SettingsSection title="Downloads & Storage" index={4}>
            <SettingsToggle
              icon={<Download />}
              title="Offline Music"
              description="Automatically cache tracks you play for offline playback"
              value={offlineMusic}
              onChange={(v) => setSetting("offlineMusic", v)}
            />
            <SettingsSelect
              icon={<Music />}
              title="Download Quality"
              description="Quality used when saving songs offline"
              value={downloadQuality}
              onClick={() => openSheet("downloadQuality")}
            />
            <SettingsToggle
              icon={<Wifi />}
              title="Wi-Fi Only Downloads"
              description="Only download offline audio when not on cellular"
              value={wifiOnly}
              onChange={(v) => setSetting("wifiOnly", v)}
            />
            <SettingsRow
              icon={<HardDrive />}
              title="Storage Used"
              description={`Cached data & ${storageInfo.offlineCount} offline ${storageInfo.offlineCount === 1 ? "track" : "tracks"}`}
              trailing={
                <span className="text-xs font-medium tabular-nums" style={{ color: "rgba(255,255,255,0.55)" }}>
                  {storageInfo.formattedTotal}
                </span>
              }
            />
            <SettingsNavigationRow
              icon={<Trash />}
              title="Clear Cache"
              description="Free up space from cached lyrics, API responses & audio"
              onClick={() => {
                refreshStorage();
                openSheet("clearCache");
              }}
              isLast
            />
          </SettingsSection>

          {/* 6 · PRIVACY & DATA */}
          <SettingsSection title="Privacy & Data" index={5}>
            <SettingsToggle
              icon={<Eye />}
              title="Listening History"
              description="Record detailed play counts in your history"
              value={listeningHistory}
              onChange={(v) => setSetting("listeningHistory", v)}
            />
            <SettingsToggle
              icon={<Clock />}
              title="Recently Played"
              description="Save & show Continue Listening on Home"
              value={recentlyPlayed}
              onChange={(v) => setSetting("recentlyPlayed", v)}
            />
            <SettingsToggle
              icon={<Search />}
              title="Search History"
              description="Save your past searches locally"
              value={searchHistory}
              onChange={(v) => {
                setSetting("searchHistory", v);
                if (!v) {
                  try {
                    localStorage.removeItem("musick-search-history");
                    localStorage.removeItem("musick-recent-search-items");
                  } catch {
                    /* ignore */
                  }
                  toast.success("Search history disabled and cleared");
                }
              }}
            />
            <SettingsNavigationRow
              icon={<Upload />}
              title="Export My Data"
              description="Download a JSON backup of your Musick library & settings"
              onClick={() => openSheet("exportData")}
            />
            <SettingsDangerRow
              icon={<Trash2 />}
              title="Clear Personalisation Data"
              description="Clear history, recent searches, and disliked tracks"
              onClick={() => openSheet("clearPersonalisation")}
              isLast
            />
          </SettingsSection>

          {/* 7 · APPEARANCE */}
          <SettingsSection title="Appearance" index={6}>
            <div
              className="px-4 py-3.5 border-b"
              style={{ borderColor: "rgba(255,255,255,0.05)" }}
            >
              <div className="flex items-center gap-3.5 mb-3">
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ background: "rgba(255,255,255,0.06)" }}
                >
                  <Palette className="w-4 h-4 text-white/60" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white leading-snug">Accent Colour</p>
                  <p className="text-xs mt-0.5 leading-snug" style={{ color: "rgba(255,255,255,0.35)" }}>
                    Choose your theme colour
                  </p>
                </div>
                <span className="text-xs font-medium" style={{ color: "var(--accent)" }}>
                  {theme.label}
                </span>
              </div>
              <div className="pl-[44px] flex items-center flex-wrap gap-3">
                {THEMES.map((t) => (
                  <motion.button
                    key={t.key}
                    type="button"
                    whileHover={{ scale: 1.15 }}
                    whileTap={{ scale: 0.90 }}
                    onClick={() => { setTheme(t.key as ThemeKey); toast.success(`${t.label} theme applied`); }}
                    title={t.label}
                    aria-label={`Apply ${t.label} theme`}
                    className="relative w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center cursor-pointer"
                    style={{
                      background: t.color,
                      boxShadow: theme.key === t.key ? `0 0 0 3px rgba(255,255,255,0.15), 0 0 12px ${t.glow}` : "none",
                    }}
                  >
                    {theme.key === t.key && (
                      <motion.div
                        layoutId="settings-theme-ring"
                        className="absolute inset-0 rounded-full border-2 border-white/50"
                      />
                    )}
                    {theme.key === t.key && (
                      <Check className="w-4 h-4 text-black relative z-10" strokeWidth={3} />
                    )}
                  </motion.button>
                ))}
              </div>
            </div>

            <SettingsToggle
              icon={<Zap />}
              title="Animations"
              description="Enable motion effects and transitions"
              value={animations}
              onChange={(v) => setSetting("animations", v)}
            />
            <SettingsToggle
              icon={<MonitorSmartphone />}
              title="Compact Player"
              description="Use a slimmer floating mini player bar"
              value={compactPlayer}
              onChange={(v) => setSetting("compactPlayer", v)}
              isLast
            />
          </SettingsSection>

          {/* 8 · ABOUT */}
          <SettingsSection title="About" index={7}>
            <SettingsRow
              icon={<BrandLogo size={20} />}
              title="App Version"
              description="Musick for Web"
              trailing={
                <span
                  className="text-xs font-medium px-2 py-0.5 rounded-full"
                  style={{ background: "rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.55)" }}
                >
                  v1.1.0
                </span>
              }
            />
            <SettingsNavigationRow
              icon={<Shield />}
              title="Privacy Policy"
              onClick={() => openSheet("privacyPolicy")}
            />
            <SettingsNavigationRow
              icon={<FileText />}
              title="Terms of Service"
              onClick={() => openSheet("terms")}
            />
            <SettingsNavigationRow
              icon={<Bug />}
              title="Report a Problem"
              description="Help us improve Musick"
              onClick={() => openSheet("reportProblem")}
            />
            <SettingsNavigationRow
              icon={<BookOpen />}
              title="Open Source Licences"
              onClick={() => openSheet("openSourceLicences")}
              isLast
            />
          </SettingsSection>

          <div className="h-4" />
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════
          BOTTOM SHEETS (Portaled & Scrollable)
      ═══════════════════════════════════════════════════════ */}

      {/* Animated Profile Picture Picker */}
      <SettingsBottomSheet isOpen={activeSheet === "avatar"} onClose={closeSheet} title="Animated Profile Picture">
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.07]">
            <UserAvatar
              name={fullName}
              avatarId={avatarId}
              customAvatarUrl={avatarUrl}
              size={58}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">{fullName}</p>
              <p className="text-xs text-white/50 mt-0.5">
                Pick an animated vibe or upload your favorite GIF / photo
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-white/50 mb-3">
              Animated Presets
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {ANIMATED_AVATAR_PRESETS.map((preset) => {
                const isSelected = !avatarUrl && avatarId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      updateAvatar(preset.id, undefined);
                      toast.success(`${preset.label} avatar applied`);
                    }}
                    className={`flex flex-col items-center gap-2 p-3 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[rgba(var(--accent-rgb),0.12)] border-[var(--accent)]"
                        : "bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.06]"
                    }`}
                  >
                    <UserAvatar name={fullName} avatarId={preset.id} size={48} />
                    <div className="text-center min-w-0 w-full">
                      <p className="text-xs font-semibold text-white truncate">{preset.label}</p>
                      <p className="text-[10px] text-white/45 truncate">{preset.vibe}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2 border-t border-white/[0.08]">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/50">
              Custom GIF or Image
            </p>
            <label className="w-full py-3 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.10] border border-white/10 text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors">
              <Upload className="w-4 h-4 text-[var(--accent)]" />
              Upload GIF / Photo from Device
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarUpload}
                className="hidden"
              />
            </label>

            <div className="flex gap-2">
              <input
                type="url"
                value={customImageUrlInput}
                onChange={(e) => setCustomImageUrlInput(e.target.value)}
                placeholder="Or paste animated GIF / image URL..."
                className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-xs sm:text-sm text-white placeholder:text-white/40 outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={handleApplyCustomUrl}
                disabled={!customImageUrlInput.trim()}
                className="px-4 py-2.5 rounded-full text-xs font-bold text-black disabled:opacity-40 cursor-pointer shrink-0"
                style={{ background: "var(--accent)" }}
              >
                Use URL
              </button>
            </div>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Sleep Timer */}
      <SettingsBottomSheet isOpen={activeSheet === "sleepTimer"} onClose={closeSheet} title="Sleep Timer">
        <SleepTimerSheet
          value={sleepTimer}
          onChange={(v) => {
            setSleepTimerOption(v);
            toast.success(v === "Off" ? "Sleep timer turned off" : `Sleep timer set: ${v}`);
            closeSheet();
          }}
        />
      </SettingsBottomSheet>

      {/* Audio Quality */}
      <SettingsBottomSheet isOpen={activeSheet === "audioQuality"} onClose={closeSheet} title="Streaming Quality">
        <AudioQualitySheet
          value={audioQuality}
          wifiOnly={wifiOnlyHighQuality}
          onWifiOnlyChange={(v) => setSetting("wifiOnlyHighQuality", v)}
          onChange={(v) => {
            setSetting("audioQuality", v);
            toast.success(`Audio quality set to ${v}`);
            closeSheet();
          }}
        />
      </SettingsBottomSheet>

      {/* Lyrics Mode */}
      <SettingsBottomSheet isOpen={activeSheet === "lyricsMode"} onClose={closeSheet} title="Lyrics Display Mode">
        <LyricsModeSheet
          value={lyricsMode}
          onChange={(v) => {
            setSetting("lyricsMode", v);
            if (v !== "Original") setSetting("engTranslation", true);
            toast.success(`Lyrics mode: ${v}`);
            closeSheet();
          }}
        />
      </SettingsBottomSheet>

      {/* Download Quality */}
      <SettingsBottomSheet isOpen={activeSheet === "downloadQuality"} onClose={closeSheet} title="Download Quality">
        <DownloadQualitySheet
          value={downloadQuality}
          onChange={(v) => {
            setSetting("downloadQuality", v);
            toast.success(`Download quality set to ${v}`);
            closeSheet();
          }}
        />
      </SettingsBottomSheet>

      {/* Edit Display Name */}
      <SettingsBottomSheet isOpen={activeSheet === "editName"} onClose={closeSheet} title="Edit Name">
        <div className="flex flex-col gap-4">
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.50)" }}>
            Shown on your home greeting and profile.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={editFirstName}
              onChange={(e) => setEditFirstName(e.target.value)}
              placeholder="First name"
              maxLength={30}
              className="w-full px-4 py-3 rounded-full text-white text-sm outline-none bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] focus:border-[var(--accent)]"
              onKeyDown={(e) => { if (e.key === "Enter") handleSaveDisplayName(); }}
              autoFocus
            />
            <input
              type="text"
              value={editLastName}
              onChange={(e) => setEditLastName(e.target.value)}
              placeholder="Last name"
              maxLength={30}
              className="w-full px-4 py-3 rounded-full text-white text-sm outline-none bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] focus:border-[var(--accent)]"
              onKeyDown={(e) => { if (e.key === "Enter") handleSaveDisplayName(); }}
            />
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium bg-white/[0.06] text-white/70 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveDisplayName}
              disabled={savingName || !editFirstName.trim()}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50 cursor-pointer"
              style={{ background: "var(--accent)" }}
            >
              {savingName ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Reset Local Profile & Data */}
      <SettingsBottomSheet isOpen={activeSheet === "deleteAccount"} onClose={closeSheet} title="Reset Local Data">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-red-500/10 border border-red-500/20">
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-red-400" />
            <p className="text-sm text-red-200/90">
              This clears your local profile, selected artists, playlists, liked songs, and listening history from this browser.
            </p>
          </div>
          <div>
            <p className="text-xs mb-2 text-white/45">
              Type <span className="font-bold text-white">RESET</span> to confirm
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type RESET"
              className="w-full px-4 py-3 rounded-full text-white text-sm outline-none bg-red-500/10 backdrop-blur-xl border border-red-500/30"
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              if (deleteConfirmText !== "RESET") {
                toast.error('Type "RESET" to confirm');
                return;
              }
              localStorage.clear();
              if ("caches" in window) {
                const names = await caches.keys();
                await Promise.all(names.map((n) => caches.delete(n)));
              }
              resetProfile();
              closeSheet();
              toast.success("All local data reset!");
              navigate("/onboarding");
            }}
            className="w-full py-3 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              background: deleteConfirmText === "RESET" ? "rgba(200,40,40,0.85)" : "rgba(255,50,50,0.10)",
              color: deleteConfirmText === "RESET" ? "#fff" : "rgba(255,80,80,0.50)",
              border: "1px solid rgba(255,50,50,0.20)",
            }}
          >
            Reset All Local Data
          </button>
        </div>
      </SettingsBottomSheet>

      {/* Clear Cache */}
      <SettingsBottomSheet isOpen={activeSheet === "clearCache"} onClose={closeSheet} title="Clear Cache">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4 p-4 rounded-xl bg-white/[0.04]">
            <HardDrive className="w-8 h-8 shrink-0" style={{ color: "var(--accent)" }} />
            <div>
              <p className="text-base font-semibold text-white">{storageInfo.formattedTotal}</p>
              <p className="text-xs text-white/45">
                {storageInfo.offlineCount} offline audio {storageInfo.offlineCount === 1 ? "track" : "tracks"} &amp; cached lyrics/metadata
              </p>
            </div>
          </div>
          <p className="text-sm text-white/50">
            Clearing the cache keeps your liked songs, playlists, and profile safe.
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium bg-white/[0.06] text-white/70 cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={handleClearCache} disabled={clearingCache}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50 cursor-pointer"
              style={{ background: "var(--accent)" }}>
              {clearingCache ? "Clearing…" : "Clear Cache"}
            </button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Reset Music Taste */}
      <SettingsBottomSheet isOpen={activeSheet === "resetTaste"} onClose={closeSheet} title="Reset Music Taste">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-red-500/10 border border-red-500/20">
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-red-400" />
            <p className="text-sm text-red-200/90">
              Your selected artists and taste signals will be reset and you'll pick artists again.
            </p>
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium bg-white/[0.06] text-white/70 cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={handleResetTaste}
              className="flex-1 py-3 rounded-xl text-sm font-semibold bg-red-600/85 text-white cursor-pointer">
              Reset Taste
            </button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Clear Personalisation Data */}
      <SettingsBottomSheet isOpen={activeSheet === "clearPersonalisation"} onClose={closeSheet} title="Clear Personalisation Data">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-white/55">
            This clears your listening history, recently played, search history, and hidden tracks. Playlists and liked songs stay intact.
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium bg-white/[0.06] text-white/70 cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={handleClearPersonalisation}
              className="flex-1 py-3 rounded-xl text-sm font-semibold bg-red-600/85 text-white cursor-pointer">
              Clear Data
            </button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Export Data */}
      <SettingsBottomSheet isOpen={activeSheet === "exportData"} onClose={closeSheet} title="Export My Data">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            {[
              { label: "Profile & Selected Artists", desc: "Your name, avatar, and seed artists" },
              { label: "Liked Songs & Playlists", desc: "All saved songs, playlists, and share codes" },
              { label: "Listening History & Settings", desc: "Up to 500 recent plays and preferences" },
            ].map((item) => (
              <div key={item.label} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.04]">
                <Check className="w-4 h-4 flex-shrink-0" style={{ color: "var(--accent)" }} />
                <div>
                  <p className="text-sm font-medium text-white">{item.label}</p>
                  <p className="text-xs text-white/45">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExportData}
            disabled={exportingData}
            className="w-full py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            style={{ background: "var(--accent)" }}
          >
            <Download className="w-4 h-4" />
            {exportingData ? "Exporting…" : "Download My Data (.json)"}
          </button>
        </div>
      </SettingsBottomSheet>

      {/* Report a Problem */}
      <SettingsBottomSheet isOpen={activeSheet === "reportProblem"} onClose={closeSheet} title="Report a Problem">
        <div className="flex flex-col gap-4">
          <textarea
            value={reportText}
            onChange={(e) => setReportText(e.target.value)}
            placeholder="Describe the issue you're experiencing…"
            rows={4}
            className="w-full px-4 py-3 rounded-2xl text-white text-sm outline-none resize-none bg-white/[0.08] backdrop-blur-xl border border-white/[0.14]"
          />
          <button
            type="button"
            onClick={handleSendReport}
            disabled={!reportText.trim()}
            className="w-full py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            style={{ background: "var(--accent)" }}
          >
            <Send className="w-4 h-4" />
            Copy Diagnostics &amp; Send
          </button>
        </div>
      </SettingsBottomSheet>

      {/* Privacy Policy */}
      <SettingsBottomSheet isOpen={activeSheet === "privacyPolicy"} onClose={closeSheet} title="Privacy Policy">
        <div className="flex flex-col gap-3">
          {[
            { title: "Data We Store Locally", body: "Your name, animated avatar, listening history, liked songs, playlists, and settings are stored strictly in your browser's localStorage and Cache Storage." },
            { title: "No Remote Account Tracking", body: "Musick runs without sign-up walls or server-side personal profiles. We do not sell or share your listening profile." },
            { title: "Your Rights", body: "Export, clear, or reset all data anytime from Settings." },
          ].map((s) => (
            <div key={s.title} className="p-3 rounded-xl bg-white/[0.04]">
              <p className="text-sm font-semibold text-white mb-1">{s.title}</p>
              <p className="text-xs leading-relaxed text-white/55">{s.body}</p>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>

      {/* Terms of Service */}
      <SettingsBottomSheet isOpen={activeSheet === "terms"} onClose={closeSheet} title="Terms of Service">
        <div className="flex flex-col gap-3">
          {[
            { title: "Use of Service", body: "Musick is provided for personal, non-commercial listening and playlist sharing." },
            { title: "Content", body: "Audio metadata, streams, and lyrics are fetched from public APIs; rights belong to respective artists and labels." },
            { title: "Liability", body: "Musick is provided 'as is' without warranty." },
          ].map((s) => (
            <div key={s.title} className="p-3 rounded-xl bg-white/[0.04]">
              <p className="text-sm font-semibold text-white mb-1">{s.title}</p>
              <p className="text-xs leading-relaxed text-white/55">{s.body}</p>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>

      {/* Open Source Licences */}
      <SettingsBottomSheet isOpen={activeSheet === "openSourceLicences"} onClose={closeSheet} title="Open Source Licences">
        <div className="flex flex-col gap-2">
          {[
            { name: "React", version: "19.2.6", licence: "MIT" },
            { name: "Framer Motion", version: "12.x", licence: "MIT" },
            { name: "React Query", version: "5.x", licence: "MIT" },
            { name: "React Router DOM", version: "7.x", licence: "MIT" },
            { name: "Zustand", version: "5.x", licence: "MIT" },
            { name: "Lucide React", version: "1.x", licence: "ISC" },
            { name: "Tailwind CSS", version: "4.x", licence: "MIT" },
            { name: "Fuse.js", version: "7.x", licence: "Apache-2.0" },
            { name: "react-hot-toast", version: "2.x", licence: "MIT" },
          ].map((lib) => (
            <div key={lib.name} className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/[0.04]">
              <div>
                <p className="text-sm font-medium text-white">{lib.name}</p>
                <p className="text-xs text-white/40">v{lib.version}</p>
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/[0.08] text-white/55">
                {lib.licence}
              </span>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>
    </>
  );
};

const SLEEP_OPTIONS: SleepTimerOption[] = [
  "Off", "5 min", "10 min", "15 min", "30 min", "60 min", "End of current song",
];
const SleepTimerSheet: React.FC<{ value: SleepTimerOption; onChange: (v: SleepTimerOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1.5">
    {SLEEP_OPTIONS.map((opt) => <SheetOption key={opt} label={opt} selected={value === opt} onClick={() => onChange(opt)} />)}
  </div>
);

const AUDIO_OPTIONS: AudioQualityOption[] = ["Data Saver", "Normal", "High"];
const AUDIO_DESCRIPTIONS: Record<AudioQualityOption, string> = {
  "Data Saver": "Lower bitrate (48–96 kbps), uses less data",
  "Normal": "Balanced quality (160 kbps)",
  "High": "Best quality (320 kbps), uses more data",
};
const AudioQualitySheet: React.FC<{
  value: AudioQualityOption; wifiOnly: boolean;
  onWifiOnlyChange: (v: boolean) => void; onChange: (v: AudioQualityOption) => void;
}> = ({ value, wifiOnly, onWifiOnlyChange, onChange }) => (
  <div className="flex flex-col gap-1.5">
    {AUDIO_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={AUDIO_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
    <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/[0.07]">
      <div className="pr-3">
        <p className="text-sm font-medium text-white">Wi-Fi Only High Quality</p>
        <p className="text-xs mt-0.5 text-white/40">Automatically drop to Normal on cellular</p>
      </div>
      <SheetToggle value={wifiOnly} onChange={onWifiOnlyChange} />
    </div>
  </div>
);

const LYRICS_OPTIONS: LyricsModeOption[] = ["Original", "English", "Both"];
const LYRICS_DESCRIPTIONS: Record<LyricsModeOption, string> = {
  "Original": "Show lyrics in the original language",
  "English": "Show English translation only",
  "Both": "Show original and translation side by side",
};
const LyricsModeSheet: React.FC<{ value: LyricsModeOption; onChange: (v: LyricsModeOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1.5">
    {LYRICS_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={LYRICS_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
  </div>
);

const DOWNLOAD_OPTIONS: DownloadQualityOption[] = ["Normal", "High", "Very High"];
const DOWNLOAD_DESCRIPTIONS: Record<DownloadQualityOption, string> = {
  "Normal": "Smaller file sizes (96–160 kbps)",
  "High": "Good quality (160 kbps), moderate file sizes",
  "Very High": "Best quality (320 kbps), largest file sizes",
};
const DownloadQualitySheet: React.FC<{ value: DownloadQualityOption; onChange: (v: DownloadQualityOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1.5">
    {DOWNLOAD_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={DOWNLOAD_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
  </div>
);

const SheetOption: React.FC<{ label: string; description?: string; selected: boolean; onClick: () => void }> = ({ label, description, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-left transition-colors cursor-pointer active:scale-[0.99]"
    style={{
      background: selected ? "rgba(var(--accent-rgb),0.12)" : "rgba(255,255,255,0.03)",
      border: selected ? "1px solid rgba(var(--accent-rgb),0.30)" : "1px solid rgba(255,255,255,0.06)",
    }}
  >
    <div className="min-w-0 pr-2">
      <p className="text-sm font-medium" style={{ color: selected ? "var(--accent)" : "rgba(255,255,255,0.88)" }}>{label}</p>
      {description && <p className="text-xs mt-0.5 text-white/45">{description}</p>}
    </div>
    {selected ? (
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ml-2"
        style={{ background: "var(--accent)" }}
      >
        <Check className="w-3 h-3 text-black" strokeWidth={3} />
      </span>
    ) : (
      <span
        className="w-5 h-5 rounded-full flex-shrink-0 ml-2"
        style={{ border: "1.5px solid rgba(255,255,255,0.20)" }}
      />
    )}
  </button>
);

const SheetToggle: React.FC<{ value: boolean; onChange: (v: boolean) => void }> = ({ value, onChange }) => (
  <button
    type="button"
    onClick={() => onChange(!value)}
    className="relative flex-shrink-0 cursor-pointer"
    style={{
      width: 44,
      height: 26,
      borderRadius: 13,
      background: value ? "var(--accent)" : "rgba(255,255,255,0.12)",
      transition: "background 0.25s ease",
      boxShadow: value ? "0 0 12px var(--accent-glow)" : "none",
    }}
  >
    <motion.div
      className="absolute top-[3px] left-[3px] w-5 h-5 rounded-full bg-white shadow"
      animate={{ x: value ? 18 : 0 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }}
    />
  </button>
);
