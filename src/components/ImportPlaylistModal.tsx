import React, { useState } from "react";
import { createPortal } from "react-dom";
import { X, Download, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { usePlaylists } from "../hooks/usePlaylists";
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
  const { importPlaylistByCode } = usePlaylists();
  const [code, setCode] = useState("");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || importing) return;
    setError("");
    setImporting(true);
    try {
      const imported = await importPlaylistByCode(code);
      toast.success(`Imported "${imported.name}" (${imported.songs?.length || 0} songs)`);
      setCode("");
      onClose();
      navigate(`/playlist/${imported.id}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to import playlist code";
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
                    Paste a shared alphanumeric code (e.g. MK1...)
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
                <label htmlFor="import-code" className="block text-xs font-semibold uppercase tracking-wider text-white/55 mb-2">
                  Playlist Code
                </label>
                <textarea
                  id="import-code"
                  rows={3}
                  autoFocus
                  placeholder="Paste alphanumeric playlist code here..."
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-xs sm:text-sm font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954]"
                />
                {error && <p className="text-xs text-red-400 mt-1.5">{error}</p>}
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-full text-sm font-semibold text-white/60 hover:text-white"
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
