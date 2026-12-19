import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  MoreHorizontal,
  Plus,
  Heart,
  ListPlus,
  ThumbsDown,
  ChevronRight,
  Check,
  Download,
} from "lucide-react";
import { usePlaylists } from "../hooks/usePlaylists";
import { useLikedSongs } from "../hooks/useLikedSongs";
import { markSongNotInterested } from "../lib/dislikedSongs";
import type { Song } from "../store/usePlayerStore";
import {
  cacheTrackOffline,
  isTrackCachedOffline,
  useSettingsStore,
} from "../store/useSettingsStore";
import { getSongById } from "../lib/jiosaavn";
import { cn } from "../utils/cn";
import toast from "react-hot-toast";

interface SongContextMenuProps {
  song: Song;
  className?: string;
  onNotInterested?: (song: Song) => void;
}

export const SongContextMenu: React.FC<SongContextMenuProps> = ({
  song,
  className,
  onNotInterested,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [isSavedOffline, setIsSavedOffline] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);

  const { playlists, addSongToPlaylist, createNewPlaylist } = usePlaylists();
  const { isLiked, toggleLike } = useLikedSongs();

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 236;
    const estimatedHeight = showPlaylists ? 360 : 225;

    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > window.innerWidth - 12) {
      left = window.innerWidth - menuWidth - 12;
    }

    let top = rect.bottom + 8;
    if (top + estimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - estimatedHeight - 8);
    }

    setCoords({ top, left });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    isTrackCachedOffline(song.videoId).then(setIsSavedOffline).catch(() => {});

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        portalMenuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
      setShowPlaylists(false);
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, showPlaylists]);

  const handleToggleLike = () => {
    toggleLike(song);
    setIsOpen(false);
  };

  const handleAdd = async (playlistId: string) => {
    await addSongToPlaylist(playlistId, song);
    setIsOpen(false);
    setShowPlaylists(false);
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    await createNewPlaylist(trimmed, [song]);
    setNewPlaylistName("");
    setIsOpen(false);
    setShowPlaylists(false);
  };

  const handleSaveOffline = async () => {
    if (savingOffline) return;
    setSavingOffline(true);
    try {
      const { downloadQuality } = useSettingsStore.getState();
      const fresh = await getSongById(song.videoId, downloadQuality);
      const url = fresh?.streamUrl || song.streamUrl || song.previewUrl;
      if (!url) {
        toast.error("No audio stream available for offline save");
        return;
      }
      const res = await cacheTrackOffline(song.videoId, url, true, {
        title: song.title,
        artist: song.artist,
        thumbnail: song.thumbnail,
        duration: song.duration,
        quality: downloadQuality,
      });
      if (res.saved) {
        setIsSavedOffline(true);
        toast.success(`Saved "${song.title}" (${downloadQuality}) for offline`);
        setIsOpen(false);
      } else {
        toast.error(res.reason || "Could not save offline");
      }
    } finally {
      setSavingOffline(false);
    }
  };

  const handleNotInterested = async () => {
    setIsOpen(false);
    setShowPlaylists(false);
    await markSongNotInterested(song);
    onNotInterested?.(song);
    toast.success("Got it — we'll exclude this from future suggestions");
  };

  return (
    <div
      className={cn("relative", className)}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More options for ${song.title}`}
        title={`More options for ${song.title}`}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
          setShowPlaylists(false);
        }}
        className="p-2 rounded-full hover:bg-white/15 text-white/75 hover:text-white transition-colors cursor-pointer"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={portalMenuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: 236,
              zIndex: 9999,
            }}
            className="bg-[#222224] rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] py-1.5 border border-white/15 backdrop-blur-xl"
          >
            <button
              type="button"
              onClick={handleToggleLike}
              className="w-full text-left px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Heart
                className={cn(
                  "w-4 h-4 shrink-0",
                  isLiked(song.videoId) &&
                    "fill-[var(--accent)] text-[var(--accent)]"
                )}
              />
              <span className="truncate">
                {isLiked(song.videoId)
                  ? "Remove from Liked"
                  : "Save to Liked Songs"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowPlaylists((prev) => !prev)}
              className="w-full text-left px-4 py-2.5 flex items-center justify-between text-sm font-medium text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Plus className="w-4 h-4 shrink-0 text-[#1DB954]" />
                <span>Add to playlist</span>
              </div>
              <ChevronRight
                className={cn(
                  "w-4 h-4 text-white/50 transition-transform",
                  showPlaylists && "rotate-90"
                )}
              />
            </button>

            {showPlaylists && (
              <div className="mx-2 my-1 rounded-xl bg-[#161618] border border-white/10 overflow-hidden">
                <div className="max-h-44 overflow-y-auto py-1">
                  {playlists.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-white/50">
                      No playlists yet — create one below
                    </div>
                  ) : (
                    playlists.map((p) => {
                      const alreadyAdded = (p.songs || []).some(
                        (s) => s.videoId === song.videoId
                      );
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleAdd(p.id)}
                          className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium text-white hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ListPlus className="w-3.5 h-3.5 shrink-0 text-[#1DB954]" />
                            <span className="truncate">{p.name}</span>
                          </div>
                          {alreadyAdded && (
                            <Check className="w-3.5 h-3.5 shrink-0 text-[#1DB954]" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Quick create + add */}
                <form
                  onSubmit={handleCreateAndAdd}
                  className="flex items-center gap-1.5 p-2 border-t border-white/10 bg-white/[0.03]"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="New playlist..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-[#1DB954]"
                  />
                  <button
                    type="submit"
                    disabled={!newPlaylistName.trim()}
                    className="px-3 py-1.5 rounded-full bg-[#1DB954] text-black text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    Add
                  </button>
                </form>
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveOffline}
              disabled={savingOffline}
              className="w-full text-left px-4 py-2.5 flex items-center justify-between text-sm font-medium text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Download className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                <span className="truncate">
                  {savingOffline
                    ? "Saving offline..."
                    : isSavedOffline
                      ? "Saved offline"
                      : "Save for offline"}
                </span>
              </div>
              {isSavedOffline && <Check className="w-3.5 h-3.5 shrink-0 text-[#1DB954]" />}
            </button>

            <button
              type="button"
              onClick={handleNotInterested}
              className="w-full text-left px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-white/80 hover:text-white hover:bg-white/10 transition-colors border-t border-white/10 cursor-pointer"
            >
              <ThumbsDown className="w-4 h-4 shrink-0" />
              <span>Not interested</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
