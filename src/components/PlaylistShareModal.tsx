import React, { useState } from "react";
import { createPortal } from "react-dom";
import { X, Copy, Check, Share2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";

interface PlaylistShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  playlistName: string;
  shareCode: string;
  songCount: number;
}

export const PlaylistShareModal: React.FC<PlaylistShareModalProps> = ({
  isOpen,
  onClose,
  playlistName,
  shareCode,
  songCount,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareCode);
      setCopied(true);
      toast.success("Playlist code copied!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy automatically — please copy the code manually");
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
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Share Playlist</h2>
                  <p className="text-xs text-white/60">
                    {playlistName} • {songCount} {songCount === 1 ? "song" : "songs"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close share modal"
                onClick={onClose}
                className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-white/70 mb-3 leading-relaxed">
              Share this unique alphanumeric code with anyone. They can paste it in{" "}
              <strong className="text-white">Import Playlist</strong> to add this playlist to their library.
            </p>

            <div className="p-3.5 rounded-2xl bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] mb-4">
              <code className="block text-xs sm:text-sm font-mono text-[#1DB954] break-all select-all leading-relaxed">
                {shareCode}
              </code>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="w-full py-3 rounded-full bg-[#1DB954] text-black font-bold text-sm flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-transform cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied Code!" : "Copy Alphanumeric Code"}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
