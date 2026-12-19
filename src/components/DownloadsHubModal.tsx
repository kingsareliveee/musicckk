import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Download,
  Play,
  Trash2,
  Loader2,
  Music,
  Check,
  Wifi,
  ListPlus,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  getOfflineTracks,
  removeOfflineTrack,
  useSettingsStore,
  type OfflineTrackMeta,
  type DownloadQualityOption,
} from "../store/useSettingsStore";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { usePlaylists } from "../hooks/usePlaylists";
import { InstallAppButton } from "./InstallAppButton";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

interface DownloadsHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "offline" | "import";
}

const QUALITY_OPTIONS: Array<{
  value: DownloadQualityOption;
  desc: string;
}> = [
  { value: "Normal", desc: "96–160 kbps • Smaller files" },
  { value: "High", desc: "160 kbps • Balanced" },
  { value: "Very High", desc: "320 kbps • Best audio" },
];

export const DownloadsHubModal: React.FC<DownloadsHubModalProps> = ({
  isOpen,
  onClose,
  initialTab = "offline",
}) => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"offline" | "import">(initialTab);
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>(() =>
    getOfflineTracks()
  );
  const [code, setCode] = useState("");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  const { setCurrentSong, setQueue } = usePlayerStore();
  const { importPlaylistByCode } = usePlaylists();
  const offlineMusic = useSettingsStore((s) => s.offlineMusic);
  const downloadQuality = useSettingsStore((s) => s.downloadQuality);
  const wifiOnly = useSettingsStore((s) => s.wifiOnly);
  const setSetting = useSettingsStore((s) => s.setSetting);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, onClose]);

  const toSong = (t: OfflineTrackMeta): Song => ({
    videoId: t.videoId,
    title: t.title,
    artist: t.artist,
    thumbnail: t.thumbnail,
    duration: t.duration || "0:00",
  });

  const handlePlayOffline = (track: OfflineTrackMeta, index: number) => {
    setCurrentSong(toSong(track));
    setQueue(offlineTracks.slice(index + 1).map(toSong));
    onClose();
  };

  const handleRemoveOffline = async (track: OfflineTrackMeta) => {
    await removeOfflineTrack(track.videoId);
    setOfflineTracks(getOfflineTracks());
    toast.success(`Removed "${track.title}" from offline downloads`);
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || importing) return;
    setError("");
    setImporting(true);
    try {
      const imported = await importPlaylistByCode(code);
      toast.success(
        `Imported "${imported.name}" (${imported.songs?.length || 0} songs)`
      );
      setCode("");
      onClose();
      navigate(`/playlist/${imported.id}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to import playlist code";
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[250] flex items-end md:items-center justify-center md:p-4">
          <motion.div
            key="dl-backdrop"
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <motion.div
            key="dl-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Downloads & Import"
            initial={{ y: "100%", opacity: 0.5 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0.5 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full md:max-w-lg rounded-t-3xl md:rounded-3xl bg-[#111113] border border-white/10 shadow-2xl flex flex-col max-h-[85dvh] overflow-hidden"
          >
            {/* Mobile drag bar */}
            <div className="flex justify-center pt-3 pb-1 shrink-0 md:hidden">
              <div className="w-10 h-1 rounded-full bg-white/20" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.07] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    background: "rgba(var(--accent-rgb), 0.14)",
                    color: "var(--accent)",
                  }}
                >
                  <Download className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-white truncate font-display">
                  Downloads &amp; Import
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close downloads menu"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/75 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-5 pt-3 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-white/[0.05] border border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setTab("offline")}
                  className={`py-2 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    tab === "offline"
                      ? "text-black"
                      : "text-white/65 hover:text-white"
                  }`}
                  style={
                    tab === "offline" ? { background: "var(--accent)" } : undefined
                  }
                >
                  <Music className="w-3.5 h-3.5" />
                  Offline ({offlineTracks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("import")}
                  className={`py-2 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    tab === "import"
                      ? "text-black"
                      : "text-white/65 hover:text-white"
                  }`}
                  style={
                    tab === "import" ? { background: "var(--accent)" } : undefined
                  }
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  Import Code
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-5"
              style={{
                paddingBottom: "max(24px, env(safe-area-inset-bottom, 24px))",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {tab === "offline" ? (
                <>
                  {/* Quick Offline & Quality Controls */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">
                          Auto-Save Played Songs Offline
                        </p>
                        <p className="text-xs text-white/45">
                          Cache tracks as you listen
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSetting("offlineMusic", !offlineMusic)}
                        className="relative flex-shrink-0 cursor-pointer"
                        style={{
                          width: 44,
                          height: 26,
                          borderRadius: 13,
                          background: offlineMusic
                            ? "var(--accent)"
                            : "rgba(255,255,255,0.14)",
                        }}
                      >
                        <span
                          className="absolute top-[3px] left-[3px] w-5 h-5 rounded-full bg-white transition-transform"
                          style={{
                            transform: offlineMusic
                              ? "translateX(18px)"
                              : "translateX(0px)",
                          }}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-2 text-xs text-white/70">
                        <Wifi className="w-3.5 h-3.5 text-white/50" />
                        <span>Wi-Fi Only Downloads</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSetting("wifiOnly", !wifiOnly)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                          wifiOnly
                            ? "text-black"
                            : "bg-white/10 text-white/70"
                        }`}
                        style={
                          wifiOnly ? { background: "var(--accent)" } : undefined
                        }
                      >
                        {wifiOnly ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="pt-2 border-t border-white/[0.06]">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45 mb-2">
                        Download Quality
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {QUALITY_OPTIONS.map((q) => {
                          const active = downloadQuality === q.value;
                          return (
                            <button
                              key={q.value}
                              type="button"
                              onClick={() => {
                                setSetting("downloadQuality", q.value);
                                toast.success(`Download quality: ${q.value}`);
                              }}
                              className={`p-2 rounded-xl text-left border transition-all cursor-pointer ${
                                active
                                  ? "border-[var(--accent)] bg-[rgba(var(--accent-rgb),0.12)]"
                                  : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-semibold text-white truncate">
                                  {q.value}
                                </span>
                                {active && (
                                  <Check
                                    className="w-3 h-3 shrink-0"
                                    style={{ color: "var(--accent)" }}
                                  />
                                )}
                              </div>
                              <p className="text-[10px] text-white/45 mt-0.5 line-clamp-1">
                                {q.desc.split("•")[0]}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Downloaded Songs List */}
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-white/50 mb-2.5">
                      Saved Songs ({offlineTracks.length})
                    </p>
                    {offlineTracks.length === 0 ? (
                      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] p-6 text-center">
                        <Music className="w-7 h-7 text-white/30 mx-auto mb-2" />
                        <p className="text-sm font-medium text-white/75">
                          No offline songs yet
                        </p>
                        <p className="text-xs text-white/45 mt-1">
                          Tap &ldquo;Save for offline&rdquo; in any song&apos;s{" "}
                          <code>...</code> menu or enable auto-save above.
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {offlineTracks.map((track, i) => (
                          <div
                            key={track.videoId}
                            onClick={() => handlePlayOffline(track, i)}
                            className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.05] cursor-pointer transition-colors"
                          >
                            <img
                              src={
                                getOptimizedImageUrl(track.thumbnail, "sm") ||
                                "/favicon.png"
                              }
                              alt={track.title}
                              className="w-10 h-10 rounded-lg object-cover shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-white/55 truncate">
                                {track.artist}
                                {track.quality ? ` • ${track.quality}` : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Play ${track.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlayOffline(track, i);
                              }}
                              className="p-2 rounded-full text-black shrink-0 cursor-pointer"
                              style={{ background: "var(--accent)" }}
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${track.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveOffline(track);
                              }}
                              className="p-2 rounded-full text-white/45 hover:text-red-400 hover:bg-white/10 shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* PWA Install App button */}
                  <div className="pt-1">
                    <InstallAppButton />
                  </div>
                </>
              ) : (
                <form onSubmit={handleImport} className="space-y-4">
                  <p className="text-xs text-white/60 leading-relaxed">
                    Paste a shared playlist alphanumeric code (for example{" "}
                    <span className="text-white font-mono">MK1...</span>) to add it
                    to your Library.
                  </p>
                  <textarea
                    rows={3}
                    autoFocus
                    placeholder="Paste alphanumeric playlist code here..."
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-xs sm:text-sm font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--accent)]"
                  />
                  {error && <p className="text-xs text-red-400">{error}</p>}
                  <button
                    type="submit"
                    disabled={!code.trim() || importing}
                    className="w-full py-3 rounded-full text-sm font-bold text-black flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                    style={{ background: "var(--accent)" }}
                  >
                    {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                    {importing ? "Importing..." : "Import Playlist"}
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
