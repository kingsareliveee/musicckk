import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  User,
  Mail,
  Lock,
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
  Info,
  Shield,
  BookOpen,
  Bug,
  Check,
  Edit3,
  Repeat,
  Gauge,
  AlertTriangle,
  LogOut,
  Send,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useTheme, THEMES, type ThemeKey } from "../contexts/ThemeContext";
import { supabase } from "../lib/supabase";
import { SettingsSection } from "../components/settings/SettingsSection";
import { SettingsToggle } from "../components/settings/SettingsToggle";
import { SettingsSelect } from "../components/settings/SettingsSelect";
import { SettingsSlider } from "../components/settings/SettingsSlider";
import { SettingsNavigationRow } from "../components/settings/SettingsNavigationRow";
import { SettingsDangerRow } from "../components/settings/SettingsDangerRow";
import { SettingsBottomSheet } from "../components/settings/SettingsBottomSheet";
import { SettingsRow } from "../components/settings/SettingsRow";
import toast from "react-hot-toast";

// ─── Types ───────────────────────────────────────────────────
type SheetType =
  | "sleepTimer"
  | "audioQuality"
  | "lyricsMode"
  | "downloadQuality"
  | "editName"
  | "changePassword"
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

type SleepTimerOption =
  | "Off"
  | "5 min"
  | "10 min"
  | "15 min"
  | "30 min"
  | "60 min"
  | "End of current song";
type AudioQualityOption = "Data Saver" | "Normal" | "High";
type LyricsModeOption = "Original" | "English" | "Both";
type DownloadQualityOption = "Normal" | "High" | "Very High";

// ─── localStorage keys used by Musick ────────────────────────
const MUSICK_LS_KEYS = [
  "musick-theme",
  "musick-search-history",
  "jiosaavn-cache",
];
const MUSICK_ONBOARDING_PREFIX = "musick-onboarding";
const MUSICK_TASTE_PREFIX = "musick-taste";

// ─── Settings Page ───────────────────────────────────────────
export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();

  // ── Active bottom sheet
  const [activeSheet, setActiveSheet] = useState<SheetType>(null);

  // ── Loading states for async ops
  const [savingName, setSavingName] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  // ── Edit display name
  const [newDisplayName, setNewDisplayName] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [reportText, setReportText] = useState("");

  // ── Section 2: Playback
  const [autoplay, setAutoplay] = useState(true);
  const [audioQuality, setAudioQuality] = useState<AudioQualityOption>("High");
  const [crossfade, setCrossfade] = useState(3);
  const [volumeNorm, setVolumeNorm] = useState(true);
  const [gapless, setGapless] = useState(false);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerOption>("Off");

  // ── Section 3: Recommendations
  const [personalised, setPersonalised] = useState(true);
  const [discoverMode, setDiscoverMode] = useState(false);
  const [useHistory, setUseHistory] = useState(true);
  const [preferSimilar, setPreferSimilar] = useState(true);
  const [avoidRecent, setAvoidRecent] = useState(false);

  // ── Section 4: Lyrics
  const [autoLyrics, setAutoLyrics] = useState(true);
  const [engTranslation, setEngTranslation] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [lyricsMode, setLyricsMode] = useState<LyricsModeOption>("Original");

  // ── Section 5: Downloads & Storage
  const [offlineMusic, setOfflineMusic] = useState(false);
  const [downloadQuality, setDownloadQuality] = useState<DownloadQualityOption>("High");
  const [wifiOnly, setWifiOnly] = useState(true);
  const [wifiOnlyHighQuality, setWifiOnlyHighQuality] = useState(true);

  // ── Section 6: Privacy
  const [listeningHistory, setListeningHistory] = useState(true);
  const [recentlyPlayed, setRecentlyPlayed] = useState(true);
  const [searchHistory, setSearchHistory] = useState(true);

  // ── Section 7: Appearance
  const [animations, setAnimations] = useState(true);
  const [compactPlayer, setCompactPlayer] = useState(false);

  const fullName = user?.user_metadata?.full_name || "User";
  const email = user?.email || "guest@musick.app";
  const avatarUrl = user?.user_metadata?.avatar_url;

  const openSheet = (s: SheetType) => setActiveSheet(s);
  const closeSheet = () => setActiveSheet(null);

  // ─── REAL ACTION HANDLERS ─────────────────────────────────

  // 1. Edit Display Name
  const handleSaveDisplayName = async () => {
    const name = newDisplayName.trim();
    if (!name) return;
    if (!user) { toast.error("Sign in to change your name"); return; }
    setSavingName(true);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { full_name: name },
      });
      if (error) throw error;
      // Also update profiles table
      await supabase.from("profiles").update({ full_name: name }).eq("id", user.id);
      toast.success("Display name updated!");
      closeSheet();
      setNewDisplayName("");
    } catch (err: any) {
      toast.error(err.message || "Failed to update name");
    } finally {
      setSavingName(false);
    }
  };

  // 2. Change Password — send reset email
  const handleSendPasswordReset = async () => {
    if (!user?.email) { toast.error("No email associated with account"); return; }
    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: `${window.location.origin}/forgot-password`,
      });
      if (error) throw error;
      toast.success(`Reset link sent to ${user.email}`);
      closeSheet();
    } catch (err: any) {
      toast.error(err.message || "Failed to send reset email");
    } finally {
      setSendingReset(false);
    }
  };

  // 3. Clear Cache
  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      // Clear relevant localStorage keys (non-auth)
      MUSICK_LS_KEYS.forEach((k) => { try { localStorage.removeItem(k); } catch {} });
      // Clear all keys matching musick-cache, jiosaavn-cache, etc.
      Object.keys(localStorage).forEach((key) => {
        if (key.includes("cache") || key.includes("jiosaavn")) {
          try { localStorage.removeItem(key); } catch {}
        }
      });
      // Clear Cache API if available
      if ("caches" in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      toast.success("Cache cleared — 0 MB used");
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
      // Clear onboarding and taste localStorage
      Object.keys(localStorage).forEach((key) => {
        if (
          key.includes(MUSICK_ONBOARDING_PREFIX) ||
          key.includes(MUSICK_TASTE_PREFIX) ||
          key.includes("artist_preferences") ||
          key.includes("onboarding")
        ) {
          try { localStorage.removeItem(key); } catch {}
        }
      });
      // Delete from Supabase if logged in
      if (user) {
        await supabase.from("artist_preferences").delete().eq("user_id", user.id);
        // Mark onboarding as incomplete so it re-runs
        await supabase.from("profiles").update({ onboarding_completed: false }).eq("id", user.id);
        if (user.id) {
          try { localStorage.removeItem(`musick-onboarding-completed-${user.id}`); } catch {}
        }
      }
      toast.success("Music taste reset — your recommendations start fresh!");
      closeSheet();
    } catch {
      toast.error("Failed to reset music taste");
    }
  };

  // 5. Clear Personalisation Data
  const handleClearPersonalisation = async () => {
    try {
      Object.keys(localStorage).forEach((key) => {
        if (
          key.includes("musick-") &&
          !key.includes("theme") &&
          !key.includes("splash") &&
          !key.includes("guest")
        ) {
          try { localStorage.removeItem(key); } catch {}
        }
      });
      if (user) {
        await supabase.from("listening_history").delete().eq("user_id", user.id);
        await supabase.from("recently_played").delete().eq("user_id", user.id);
      }
      toast.success("Personalisation data cleared");
      closeSheet();
    } catch {
      toast.error("Failed to clear data");
    }
  };

  // 6. Export My Data
  const handleExportData = async () => {
    setExportingData(true);
    try {
      const data: Record<string, any> = {
        exported_at: new Date().toISOString(),
        user: {
          id: user?.id ?? "guest",
          email: user?.email ?? null,
          display_name: fullName,
        },
      };

      if (user) {
        const [likedRes, historyRes, playlistsRes] = await Promise.all([
          supabase.from("liked_songs").select("*").eq("user_id", user.id),
          supabase.from("listening_history").select("*").eq("user_id", user.id).limit(500),
          supabase.from("playlists").select("*").eq("user_id", user.id),
        ]);
        data.liked_songs = likedRes.data ?? [];
        data.listening_history = historyRes.data ?? [];
        data.playlists = playlistsRes.data ?? [];
      }

      // Trigger download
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
  const handleSendReport = () => {
    const subject = encodeURIComponent("Musick — Problem Report");
    const body = encodeURIComponent(
      `${reportText}\n\n---\nUser: ${email}\nApp Version: v1.0.0\nDate: ${new Date().toISOString()}`
    );
    window.open(`mailto:support@musick.app?subject=${subject}&body=${body}`, "_blank");
    toast.success("Opening email client...");
    setReportText("");
    closeSheet();
  };

  return (
    <>
      {/* ─── Page ─── */}
      <div className="min-h-full pb-4">
        {/* Sticky Header */}
        <div
          className="sticky top-0 z-40 flex items-center gap-3 py-4 mb-4"
          style={{
            background: "rgba(0,0,0,0.88)",
            backdropFilter: "blur(24px)",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <motion.button
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{
              background: "rgba(255,255,255,0.07)",
              border: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <ArrowLeft className="w-4 h-4 text-white/70" />
          </motion.button>
          <h1
            className="text-lg font-bold text-white"
            style={{ fontFamily: "'Outfit', sans-serif", letterSpacing: "0.01em" }}
          >
            Settings
          </h1>
        </div>

        <div className="flex flex-col gap-6">
          {/* ══════════════════════════════════════════════════════
              1 · ACCOUNT
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Account" index={0}>
            {/* Profile card */}
            <div
              className="flex items-center gap-4 px-4 py-4 border-b"
              style={{ borderColor: "rgba(255,255,255,0.05)" }}
            >
              <div
                className="w-14 h-14 rounded-2xl flex-shrink-0 overflow-hidden"
                style={{ border: "2px solid var(--accent)", boxShadow: "0 0 16px var(--accent-glow)" }}
              >
                {avatarUrl ? (
                  <img src={avatarUrl} alt={fullName} className="w-full h-full object-cover" />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center text-black text-xl font-bold"
                    style={{ background: "var(--accent)" }}
                  >
                    {fullName[0]?.toUpperCase() ?? "U"}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold text-white truncate">{fullName}</p>
                <p className="text-xs truncate mt-0.5" style={{ color: "rgba(255,255,255,0.40)" }}>
                  {email}
                </p>
                {!user && (
                  <span
                    className="inline-block mt-1.5 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full"
                    style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.45)" }}
                  >
                    Guest
                  </span>
                )}
              </div>
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => { setNewDisplayName(fullName); openSheet("editName"); }}
                className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: "rgba(255,255,255,0.06)" }}
              >
                <Edit3 className="w-3.5 h-3.5 text-white/50" />
              </motion.button>
            </div>

            <SettingsNavigationRow
              icon={<User />}
              title="Edit Display Name"
              description="Change how your name appears"
              onClick={() => { setNewDisplayName(fullName); openSheet("editName"); }}
            />
            <SettingsRow
              icon={<Mail />}
              title="Email Address"
              description={email}
              trailing={
                <span className="text-xs" style={{ color: "rgba(255,255,255,0.30)" }}>
                  {user ? "Verified" : "Guest"}
                </span>
              }
            />
            <SettingsNavigationRow
              icon={<Lock />}
              title="Change Password"
              description="Send a password reset link to your email"
              onClick={() => openSheet("changePassword")}
            />
            <SettingsDangerRow
              icon={<Trash2 />}
              title="Delete Account"
              description="Permanently delete your account and all data"
              onClick={() => { setDeleteConfirmText(""); openSheet("deleteAccount"); }}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              2 · PLAYBACK
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Playback" index={1}>
            <SettingsToggle
              icon={<Play />}
              title="Autoplay"
              description="Continue playing similar music automatically"
              value={autoplay}
              onChange={setAutoplay}
            />
            <SettingsSelect
              icon={<Gauge />}
              title="Audio Quality"
              description="Set streaming quality"
              value={audioQuality}
              onClick={() => openSheet("audioQuality")}
            />
            <SettingsSlider
              icon={<Zap />}
              title="Crossfade"
              description="Smooth transition between songs"
              value={crossfade}
              min={0}
              max={12}
              step={1}
              unit="s"
              onChange={setCrossfade}
            />
            <SettingsToggle
              icon={<Volume2 />}
              title="Volume Normalisation"
              description="Keep consistent loudness across tracks"
              value={volumeNorm}
              onChange={setVolumeNorm}
            />
            <SettingsToggle
              icon={<Repeat />}
              title="Gapless Playback"
              description="Remove silence between tracks"
              value={gapless}
              onChange={setGapless}
            />
            <SettingsSelect
              icon={<Timer />}
              title="Sleep Timer"
              description="Automatically pause music after a set time"
              value={sleepTimer}
              onClick={() => openSheet("sleepTimer")}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              3 · RECOMMENDATIONS
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Recommendations" index={2}>
            <SettingsToggle
              icon={<Sparkles />}
              title="Personalised Recommendations"
              description="Tailor music suggestions to your taste"
              value={personalised}
              onChange={setPersonalised}
            />
            <SettingsToggle
              icon={<Compass />}
              title="Discover Mode"
              description="Surface new artists and genres"
              value={discoverMode}
              onChange={setDiscoverMode}
            />
            <SettingsToggle
              icon={<History />}
              title="Use Listening History"
              description="Improve suggestions based on what you play"
              value={useHistory}
              onChange={setUseHistory}
            />
            <SettingsToggle
              icon={<Layers />}
              title="Prefer Similar Genres"
              description="Stay close to your favourite genres"
              value={preferSimilar}
              onChange={setPreferSimilar}
            />
            <SettingsToggle
              icon={<RotateCcw />}
              title="Avoid Recently Played"
              description="Reduce repeating songs you've heard lately"
              value={avoidRecent}
              onChange={setAvoidRecent}
            />
            <SettingsDangerRow
              icon={<RotateCcw />}
              title="Reset Music Taste"
              description="Start fresh with your recommendations"
              onClick={() => openSheet("resetTaste")}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              4 · LYRICS
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Lyrics" index={3}>
            <SettingsToggle
              icon={<FileText />}
              title="Show Lyrics Automatically"
              description="Display lyrics when a song starts"
              value={autoLyrics}
              onChange={setAutoLyrics}
            />
            <SettingsToggle
              icon={<Languages />}
              title="English Translation"
              description="Show translated lyrics when available"
              value={engTranslation}
              onChange={setEngTranslation}
            />
            <SettingsToggle
              icon={<AlignLeft />}
              title="Auto Scroll"
              description="Lyrics scroll with the song automatically"
              value={autoScroll}
              onChange={setAutoScroll}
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

          {/* ══════════════════════════════════════════════════════
              5 · DOWNLOADS & STORAGE
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Downloads & Storage" index={4}>
            <SettingsToggle
              icon={<Download />}
              title="Offline Music"
              description="Save music for offline playback"
              value={offlineMusic}
              onChange={setOfflineMusic}
            />
            <SettingsSelect
              icon={<Music />}
              title="Download Quality"
              description="Quality of downloaded tracks"
              value={downloadQuality}
              onClick={() => openSheet("downloadQuality")}
            />
            <SettingsToggle
              icon={<Wifi />}
              title="Wi-Fi Only Downloads"
              description="Only download over Wi-Fi"
              value={wifiOnly}
              onChange={setWifiOnly}
            />
            <SettingsRow
              icon={<HardDrive />}
              title="Storage Used"
              description="Cached audio and artwork"
              trailing={
                <span className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>
                  142 MB
                </span>
              }
            />
            <SettingsNavigationRow
              icon={<Trash />}
              title="Clear Cache"
              description="Free up space from temporary files"
              onClick={() => openSheet("clearCache")}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              6 · PRIVACY & DATA
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Privacy & Data" index={5}>
            <SettingsToggle
              icon={<Eye />}
              title="Listening History"
              description="Track what you've listened to"
              value={listeningHistory}
              onChange={setListeningHistory}
            />
            <SettingsToggle
              icon={<Clock />}
              title="Recently Played"
              description="Show your recent listening activity"
              value={recentlyPlayed}
              onChange={setRecentlyPlayed}
            />
            <SettingsToggle
              icon={<Search />}
              title="Search History"
              description="Save your past searches"
              value={searchHistory}
              onChange={(v) => {
                setSearchHistory(v);
                if (!v) {
                  try { localStorage.removeItem("musick-search-history"); } catch {}
                }
              }}
            />
            <SettingsNavigationRow
              icon={<Upload />}
              title="Export My Data"
              description="Download a copy of your Musick data"
              onClick={() => openSheet("exportData")}
            />
            <SettingsDangerRow
              icon={<Trash2 />}
              title="Clear Personalisation Data"
              description="Reset your taste profile and history"
              onClick={() => openSheet("clearPersonalisation")}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              7 · APPEARANCE
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="Appearance" index={6}>
            {/* Theme / Accent Colour */}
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
              <div className="pl-[44px] flex items-center gap-3">
                {THEMES.map((t) => (
                  <motion.button
                    key={t.key}
                    whileHover={{ scale: 1.15 }}
                    whileTap={{ scale: 0.90 }}
                    onClick={() => { setTheme(t.key as ThemeKey); toast.success(`${t.label} theme applied`); }}
                    title={t.label}
                    className="relative w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center"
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
              onChange={setAnimations}
            />
            <SettingsToggle
              icon={<MonitorSmartphone />}
              title="Compact Player"
              description="Reduce the size of the mini player bar"
              value={compactPlayer}
              onChange={setCompactPlayer}
              isLast
            />
          </SettingsSection>

          {/* ══════════════════════════════════════════════════════
              8 · ABOUT
          ══════════════════════════════════════════════════════ */}
          <SettingsSection title="About" index={7}>
            <SettingsRow
              icon={<Info />}
              title="App Version"
              description="Musick for Web"
              trailing={
                <span
                  className="text-xs font-medium px-2 py-0.5 rounded-full"
                  style={{ background: "rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.40)" }}
                >
                  v1.0.0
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

          {/* Sign Out */}
          {user && (
            <SettingsSection title="Session" index={8}>
              <SettingsDangerRow
                icon={<LogOut />}
                title="Sign Out"
                description="Log out of your Musick account"
                onClick={() => { logout(); navigate("/"); }}
                isLast
              />
            </SettingsSection>
          )}

          <div className="h-4" />
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════
          BOTTOM SHEETS
      ═══════════════════════════════════════════════════════ */}

      {/* Sleep Timer */}
      <SettingsBottomSheet isOpen={activeSheet === "sleepTimer"} onClose={closeSheet} title="Sleep Timer">
        <SleepTimerSheet value={sleepTimer} onChange={(v) => { setSleepTimer(v); closeSheet(); }} />
      </SettingsBottomSheet>

      {/* Audio Quality */}
      <SettingsBottomSheet isOpen={activeSheet === "audioQuality"} onClose={closeSheet} title="Streaming Quality">
        <AudioQualitySheet
          value={audioQuality}
          wifiOnly={wifiOnlyHighQuality}
          onWifiOnlyChange={setWifiOnlyHighQuality}
          onChange={(v) => { setAudioQuality(v); closeSheet(); }}
        />
      </SettingsBottomSheet>

      {/* Lyrics Mode */}
      <SettingsBottomSheet isOpen={activeSheet === "lyricsMode"} onClose={closeSheet} title="Lyrics Display Mode">
        <LyricsModeSheet value={lyricsMode} onChange={(v) => { setLyricsMode(v); closeSheet(); }} />
      </SettingsBottomSheet>

      {/* Download Quality */}
      <SettingsBottomSheet isOpen={activeSheet === "downloadQuality"} onClose={closeSheet} title="Download Quality">
        <DownloadQualitySheet value={downloadQuality} onChange={(v) => { setDownloadQuality(v); closeSheet(); }} />
      </SettingsBottomSheet>

      {/* Edit Display Name */}
      <SettingsBottomSheet isOpen={activeSheet === "editName"} onClose={closeSheet} title="Edit Display Name">
        <div className="flex flex-col gap-4 pb-2">
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.45)" }}>
            This name is shown on your profile and activity.
          </p>
          <input
            type="text"
            value={newDisplayName}
            onChange={(e) => setNewDisplayName(e.target.value)}
            placeholder="Enter new display name"
            maxLength={40}
            className="w-full px-4 py-3 rounded-xl text-white text-sm outline-none"
            style={{
              background: "rgba(255,255,255,0.07)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
            onKeyDown={(e) => { if (e.key === "Enter") handleSaveDisplayName(); }}
            autoFocus
          />
          <div className="flex gap-3">
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium"
              style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}
            >
              Cancel
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={handleSaveDisplayName}
              disabled={savingName || !newDisplayName.trim()}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50"
              style={{ background: "var(--accent)" }}
            >
              {savingName ? "Saving…" : "Save"}
            </motion.button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Change Password */}
      <SettingsBottomSheet isOpen={activeSheet === "changePassword"} onClose={closeSheet} title="Change Password">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex items-start gap-3 p-3 rounded-xl" style={{ background: "rgba(255,255,255,0.05)" }}>
            <Mail className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: "var(--accent)" }} />
            <div>
              <p className="text-sm text-white font-medium">Reset via email</p>
              <p className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }}>
                We'll send a secure reset link to <strong className="text-white">{email}</strong>
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium"
              style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}
            >
              Cancel
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={handleSendPasswordReset}
              disabled={sendingReset || !user}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-black flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: "var(--accent)" }}
            >
              <Send className="w-3.5 h-3.5" />
              {sendingReset ? "Sending…" : "Send Reset Link"}
            </motion.button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Delete Account */}
      <SettingsBottomSheet isOpen={activeSheet === "deleteAccount"} onClose={closeSheet} title="Delete Account">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex items-start gap-3 p-3 rounded-xl" style={{ background: "rgba(255,50,50,0.08)", border: "1px solid rgba(255,50,50,0.15)" }}>
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: "rgba(255,80,80,0.85)" }} />
            <p className="text-sm" style={{ color: "rgba(255,130,130,0.9)" }}>
              This action is <strong>permanent</strong>. All your liked songs, playlists, and listening history will be deleted forever.
            </p>
          </div>
          <div>
            <p className="text-xs mb-2" style={{ color: "rgba(255,255,255,0.40)" }}>
              Type <span className="font-bold text-white">DELETE</span> to confirm
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full px-4 py-3 rounded-xl text-white text-sm outline-none"
              style={{
                background: "rgba(255,50,50,0.06)",
                border: "1px solid rgba(255,50,50,0.20)",
              }}
            />
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              if (deleteConfirmText !== "DELETE") { toast.error('Type "DELETE" to confirm'); return; }
              toast.error("Account deletion requires contacting support — musick-support@example.com");
              closeSheet();
            }}
            className="w-full py-3 rounded-xl text-sm font-semibold"
            style={{
              background: deleteConfirmText === "DELETE" ? "rgba(200,40,40,0.85)" : "rgba(255,50,50,0.10)",
              color: deleteConfirmText === "DELETE" ? "#fff" : "rgba(255,80,80,0.50)",
              border: "1px solid rgba(255,50,50,0.20)",
            }}
          >
            Delete My Account
          </motion.button>
        </div>
      </SettingsBottomSheet>

      {/* Clear Cache */}
      <SettingsBottomSheet isOpen={activeSheet === "clearCache"} onClose={closeSheet} title="Clear Cache">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex items-center gap-4 p-4 rounded-xl" style={{ background: "rgba(255,255,255,0.04)" }}>
            <HardDrive className="w-8 h-8" style={{ color: "var(--accent)" }} />
            <div>
              <p className="text-base font-semibold text-white">142 MB</p>
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.40)" }}>Cached audio, thumbnails &amp; artwork</p>
            </div>
          </div>
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.45)" }}>
            Clearing the cache won't delete your liked songs or playlists. Your app may load slightly slower until new cache is built.
          </p>
          <div className="flex gap-3">
            <motion.button whileTap={{ scale: 0.97 }} onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium"
              style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}>
              Cancel
            </motion.button>
            <motion.button whileTap={{ scale: 0.97 }} onClick={handleClearCache} disabled={clearingCache}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50"
              style={{ background: "var(--accent)" }}>
              {clearingCache ? "Clearing…" : "Clear Cache"}
            </motion.button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Reset Music Taste */}
      <SettingsBottomSheet isOpen={activeSheet === "resetTaste"} onClose={closeSheet} title="Reset Music Taste">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex items-start gap-3 p-3 rounded-xl" style={{ background: "rgba(255,50,50,0.08)", border: "1px solid rgba(255,50,50,0.15)" }}>
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: "rgba(255,80,80,0.85)" }} />
            <p className="text-sm" style={{ color: "rgba(255,130,130,0.9)" }}>
              Your artist preferences and taste profile will be deleted. Recommendations will reset and you'll be taken through onboarding again.
            </p>
          </div>
          <div className="flex gap-3">
            <motion.button whileTap={{ scale: 0.97 }} onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium"
              style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}>
              Cancel
            </motion.button>
            <motion.button whileTap={{ scale: 0.97 }} onClick={handleResetTaste}
              className="flex-1 py-3 rounded-xl text-sm font-semibold"
              style={{ background: "rgba(200,40,40,0.85)", color: "#fff" }}>
              Reset Taste
            </motion.button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Clear Personalisation Data */}
      <SettingsBottomSheet isOpen={activeSheet === "clearPersonalisation"} onClose={closeSheet} title="Clear Personalisation Data">
        <div className="flex flex-col gap-4 pb-2">
          <p className="text-sm" style={{ color: "rgba(255,255,255,0.50)" }}>
            This will clear your listening history, recently played, and search history. Your playlists and liked songs are not affected.
          </p>
          <div className="flex gap-3">
            <motion.button whileTap={{ scale: 0.97 }} onClick={closeSheet}
              className="flex-1 py-3 rounded-xl text-sm font-medium"
              style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.6)" }}>
              Cancel
            </motion.button>
            <motion.button whileTap={{ scale: 0.97 }} onClick={handleClearPersonalisation}
              className="flex-1 py-3 rounded-xl text-sm font-semibold"
              style={{ background: "rgba(200,40,40,0.85)", color: "#fff" }}>
              Clear Data
            </motion.button>
          </div>
        </div>
      </SettingsBottomSheet>

      {/* Export Data */}
      <SettingsBottomSheet isOpen={activeSheet === "exportData"} onClose={closeSheet} title="Export My Data">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex flex-col gap-2">
            {[
              { label: "Liked Songs", desc: "All songs you've liked" },
              { label: "Playlists", desc: "Your created playlists" },
              { label: "Listening History", desc: "Up to 500 recent plays" },
            ].map((item) => (
              <div key={item.label} className="flex items-center gap-3 px-3 py-2.5 rounded-xl"
                style={{ background: "rgba(255,255,255,0.04)" }}>
                <Check className="w-4 h-4 flex-shrink-0" style={{ color: "var(--accent)" }} />
                <div>
                  <p className="text-sm font-medium text-white">{item.label}</p>
                  <p className="text-xs" style={{ color: "rgba(255,255,255,0.40)" }}>{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>
            Data will be downloaded as a <strong className="text-white">JSON file</strong>.
          </p>
          <motion.button whileTap={{ scale: 0.97 }} onClick={handleExportData} disabled={exportingData}
            className="w-full py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-50 flex items-center justify-center gap-2"
            style={{ background: "var(--accent)" }}>
            <Download className="w-4 h-4" />
            {exportingData ? "Exporting…" : "Download My Data"}
          </motion.button>
        </div>
      </SettingsBottomSheet>

      {/* Report a Problem */}
      <SettingsBottomSheet isOpen={activeSheet === "reportProblem"} onClose={closeSheet} title="Report a Problem">
        <div className="flex flex-col gap-4 pb-2">
          <textarea
            value={reportText}
            onChange={(e) => setReportText(e.target.value)}
            placeholder="Describe the issue you're experiencing…"
            rows={4}
            className="w-full px-4 py-3 rounded-xl text-white text-sm outline-none resize-none"
            style={{
              background: "rgba(255,255,255,0.07)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          />
          <motion.button whileTap={{ scale: 0.97 }} onClick={handleSendReport}
            disabled={!reportText.trim()}
            className="w-full py-3 rounded-xl text-sm font-semibold text-black disabled:opacity-40 flex items-center justify-center gap-2"
            style={{ background: "var(--accent)" }}>
            <Send className="w-4 h-4" />
            Send Report
          </motion.button>
        </div>
      </SettingsBottomSheet>

      {/* Privacy Policy */}
      <SettingsBottomSheet isOpen={activeSheet === "privacyPolicy"} onClose={closeSheet} title="Privacy Policy">
        <div className="flex flex-col gap-3 pb-2 max-h-64 overflow-y-auto">
          {[
            { title: "Data We Collect", body: "We collect your listening history, liked songs, and playlists to personalise your experience. We do not sell your data to third parties." },
            { title: "How We Use Your Data", body: "Your data is used exclusively to power recommendations, sync your library, and improve the Musick experience." },
            { title: "Data Storage", body: "All data is stored securely in Supabase with row-level security. Only you can access your own data." },
            { title: "Your Rights", body: "You can export, clear, or delete your data at any time from Settings → Privacy & Data." },
          ].map((s) => (
            <div key={s.title} className="p-3 rounded-xl" style={{ background: "rgba(255,255,255,0.04)" }}>
              <p className="text-sm font-semibold text-white mb-1">{s.title}</p>
              <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.50)" }}>{s.body}</p>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>

      {/* Terms of Service */}
      <SettingsBottomSheet isOpen={activeSheet === "terms"} onClose={closeSheet} title="Terms of Service">
        <div className="flex flex-col gap-3 pb-2 max-h-64 overflow-y-auto">
          {[
            { title: "Use of Service", body: "Musick is provided for personal, non-commercial use. You agree not to redistribute, reverse-engineer, or misuse the service." },
            { title: "Content", body: "All music streamed through Musick is sourced via public APIs. We do not host audio files. Rights belong to respective artists and labels." },
            { title: "Accounts", body: "You are responsible for maintaining the confidentiality of your account. Musick reserves the right to terminate accounts that violate these terms." },
            { title: "Liability", body: "Musick is provided 'as is' without warranty. We are not liable for interruptions or data loss." },
          ].map((s) => (
            <div key={s.title} className="p-3 rounded-xl" style={{ background: "rgba(255,255,255,0.04)" }}>
              <p className="text-sm font-semibold text-white mb-1">{s.title}</p>
              <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.50)" }}>{s.body}</p>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>

      {/* Open Source Licences */}
      <SettingsBottomSheet isOpen={activeSheet === "openSourceLicences"} onClose={closeSheet} title="Open Source Licences">
        <div className="flex flex-col gap-2 pb-2 max-h-72 overflow-y-auto">
          {[
            { name: "React", version: "19.2.6", licence: "MIT" },
            { name: "Framer Motion", version: "12.x", licence: "MIT" },
            { name: "Supabase JS", version: "2.x", licence: "MIT" },
            { name: "React Router DOM", version: "7.x", licence: "MIT" },
            { name: "Zustand", version: "5.x", licence: "MIT" },
            { name: "Lucide React", version: "1.x", licence: "ISC" },
            { name: "Tailwind CSS", version: "4.x", licence: "MIT" },
            { name: "Fuse.js", version: "7.x", licence: "Apache-2.0" },
            { name: "react-hot-toast", version: "2.x", licence: "MIT" },
          ].map((lib) => (
            <div key={lib.name} className="flex items-center justify-between px-3 py-2.5 rounded-xl"
              style={{ background: "rgba(255,255,255,0.04)" }}>
              <div>
                <p className="text-sm font-medium text-white">{lib.name}</p>
                <p className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>v{lib.version}</p>
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full"
                style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.50)" }}>
                {lib.licence}
              </span>
            </div>
          ))}
        </div>
      </SettingsBottomSheet>
    </>
  );
};

// ─── Sleep Timer Sheet ────────────────────────────────────────
const SLEEP_OPTIONS: SleepTimerOption[] = [
  "Off", "5 min", "10 min", "15 min", "30 min", "60 min", "End of current song",
];
const SleepTimerSheet: React.FC<{ value: SleepTimerOption; onChange: (v: SleepTimerOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1 pb-2">
    {SLEEP_OPTIONS.map((opt) => <SheetOption key={opt} label={opt} selected={value === opt} onClick={() => onChange(opt)} />)}
  </div>
);

// ─── Audio Quality Sheet ──────────────────────────────────────
const AUDIO_OPTIONS: AudioQualityOption[] = ["Data Saver", "Normal", "High"];
const AUDIO_DESCRIPTIONS: Record<AudioQualityOption, string> = {
  "Data Saver": "Lower bitrate, uses less data",
  "Normal": "Balanced quality and data use",
  "High": "Best quality, uses more data",
};
const AudioQualitySheet: React.FC<{
  value: AudioQualityOption; wifiOnly: boolean;
  onWifiOnlyChange: (v: boolean) => void; onChange: (v: AudioQualityOption) => void;
}> = ({ value, wifiOnly, onWifiOnlyChange, onChange }) => (
  <div className="flex flex-col gap-1 pb-2">
    {AUDIO_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={AUDIO_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
    <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <div>
        <p className="text-sm font-medium text-white">Wi-Fi Only High Quality</p>
        <p className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Use High quality only when on Wi-Fi</p>
      </div>
      <SheetToggle value={wifiOnly} onChange={onWifiOnlyChange} />
    </div>
  </div>
);

// ─── Lyrics Mode Sheet ────────────────────────────────────────
const LYRICS_OPTIONS: LyricsModeOption[] = ["Original", "English", "Both"];
const LYRICS_DESCRIPTIONS: Record<LyricsModeOption, string> = {
  "Original": "Show lyrics in the original language",
  "English": "Show English translation only",
  "Both": "Show original and translation side by side",
};
const LyricsModeSheet: React.FC<{ value: LyricsModeOption; onChange: (v: LyricsModeOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1 pb-2">
    {LYRICS_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={LYRICS_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
  </div>
);

// ─── Download Quality Sheet ───────────────────────────────────
const DOWNLOAD_OPTIONS: DownloadQualityOption[] = ["Normal", "High", "Very High"];
const DOWNLOAD_DESCRIPTIONS: Record<DownloadQualityOption, string> = {
  "Normal": "Smaller file sizes, lower quality",
  "High": "Good quality, moderate file sizes",
  "Very High": "Best quality, largest file sizes",
};
const DownloadQualitySheet: React.FC<{ value: DownloadQualityOption; onChange: (v: DownloadQualityOption) => void }> = ({ value, onChange }) => (
  <div className="flex flex-col gap-1 pb-2">
    {DOWNLOAD_OPTIONS.map((opt) => (
      <SheetOption key={opt} label={opt} description={DOWNLOAD_DESCRIPTIONS[opt]} selected={value === opt} onClick={() => onChange(opt)} />
    ))}
  </div>
);

// ─── Shared Sheet Option Row ─────────────────────────────────
const SheetOption: React.FC<{ label: string; description?: string; selected: boolean; onClick: () => void }> = ({ label, description, selected, onClick }) => (
  <motion.button
    whileTap={{ scale: 0.98 }}
    onClick={onClick}
    className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-left transition-colors"
    style={{
      background: selected ? "rgba(var(--accent-rgb),0.10)" : "rgba(255,255,255,0.03)",
      border: selected ? "1px solid rgba(var(--accent-rgb),0.25)" : "1px solid rgba(255,255,255,0.05)",
    }}
    onMouseEnter={(e) => { if (!selected) e.currentTarget.style.background = "rgba(255,255,255,0.06)"; }}
    onMouseLeave={(e) => { if (!selected) e.currentTarget.style.background = "rgba(255,255,255,0.03)"; }}
  >
    <div>
      <p className="text-sm font-medium" style={{ color: selected ? "var(--accent)" : "rgba(255,255,255,0.85)" }}>{label}</p>
      {description && <p className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>{description}</p>}
    </div>
    <AnimatePresence mode="wait">
      {selected ? (
        <motion.div key="check" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
          className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ml-3"
          style={{ background: "var(--accent)" }}>
          <Check className="w-3 h-3 text-black" strokeWidth={3} />
        </motion.div>
      ) : (
        <div key="empty" className="w-5 h-5 rounded-full flex-shrink-0 ml-3"
          style={{ border: "1.5px solid rgba(255,255,255,0.15)" }} />
      )}
    </AnimatePresence>
  </motion.button>
);

// ─── Inline Sheet Toggle ─────────────────────────────────────
const SheetToggle: React.FC<{ value: boolean; onChange: (v: boolean) => void }> = ({ value, onChange }) => (
  <button onClick={() => onChange(!value)} className="relative flex-shrink-0"
    style={{
      width: 44, height: 26, borderRadius: 13,
      background: value ? "var(--accent)" : "rgba(255,255,255,0.12)",
      transition: "background 0.25s ease",
      boxShadow: value ? "0 0 12px var(--accent-glow)" : "none",
    }}>
    <motion.div className="absolute top-[3px] left-[3px] w-5 h-5 rounded-full"
      style={{ background: "#ffffff", boxShadow: "0 1px 4px rgba(0,0,0,0.4)" }}
      animate={{ x: value ? 18 : 0 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }} />
  </button>
);
