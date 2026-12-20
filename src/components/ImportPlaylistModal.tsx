import React, { useState } from "react";
import { createPortal } from "react-dom";
import { X, Download, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { usePlaylists } from "../hooks/usePlaylists";
import {
  importSpotifyPlaylistToSongs,
  isSpotifyPlaylistInput,
  type SpotifyImportProgress,
} from "../services/spotifyImporter";
import toast from "react-hot-toast";

interface ImportPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ImportPlaylistModal: React.FC<ImportPlaylistModalProps> = ({
  isOpen,
  onClose,
}) => {
  const navigate = useNavigate();
  const { importPlaylistByCode, createNewPlaylist } = usePlaylists();
  const [code, setCode] = useState("");
  const [importing, setImporting] = useState(false);
  const [spotifyProgress, setSpotifyProgress] =
    useState<SpotifyImportProgress | null>(null);
  const [error, setError] = useState("");

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || importing) return;
    setError("");
    setImporting(true);
    setSpotifyProgress(null);

    try {
      if (isSpotifyPlaylistInput(code)) {
        const result = await importSpotifyPlaylistToSongs(
          code,
          undefined,
          (p) => setSpotifyProgress(p)
        );
        const created = await createNewPlaylist(result.playlistTitle, result.songs);
        if (!created) throw new Error("Failed to create Musick playlist");
        toast.success(
          `Created "${created.name}" (${result.songs.length}/${result.totalSourceTracks} songs)!`
        );
        setCode("");
        onClose();
        navigate(`/playlist/${created.id}`);
        return;
      }

      const imported = await importPlaylistByCode(code);
      toast.success(`Imported "${imported.name}" (${imported.songs?.length || 0} songs)`);
      setCode("");
      onClose();
      navigate(`/playlist/${imported.id}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to import playlist";
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
      setSpotifyProgress(null);
    }
  };

  if (typeof document === "undefined") return null;

  const progressPct =
    spotifyProgress && spotifyProgress.total > 0
      ? Math.min(100, Math.round((spotifyProgress.processed / spotifyProgress.total) * 100))
      : 0;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[250] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl bg-[#181818] border border-white/10 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Import Playlist</h2>
                  <p className="text-xs text-white/60">
                    Paste a Spotify playlist URL or shared MK1 code
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close import modal"
                onClick={onClose}
                className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleImport} className="space-y-4">
              <div>
                <label
                  htmlFor="import-code"
                  className="block text-xs font-semibold uppercase tracking-wider text-white/55 mb-2"
                >
                  Spotify Link or Share Code
                </label>
                <textarea
                  id="import-code"
                  rows={3}
                  autoFocus
                  disabled={importing}
                  placeholder="https://open.spotify.com/playlist/... or MK1..."
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-xs sm:text-sm font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954] disabled:opacity-50"
                />
                {error && <p className="text-xs text-red-400 mt-1.5">{error}</p>}
              </div>

              {spotifyProgress && (
                <div className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-white/85 truncate pr-2">
                      {spotifyProgress.phase === "fetching"
                        ? "Fetching Spotify tracklist..."
                        : `Matching songs (${spotifyProgress.processed}/${spotifyProgress.total})`}
                    </span>
                    {spotifyProgress.phase === "matching" && (
                      <span className="text-[#1DB954] font-semibold shrink-0">
                        {spotifyProgress.matched} found
                      </span>
                    )}
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#1DB954] transition-all duration-200"
                      style={{
                        width: `${spotifyProgress.phase === "fetching" ? 20 : progressPct}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={importing}
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-full text-sm font-semibold text-white/60 hover:text-white disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!code.trim() || importing}
                  className="px-6 py-2.5 rounded-full text-sm font-bold bg-[#1DB954] text-black flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                  {importing ? "Importing..." : "Import Playlist"}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
