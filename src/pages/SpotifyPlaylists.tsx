import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePlayerStore } from "../store/usePlayerStore";
import { audioEngine } from "../lib/audioEngine";
import {
  ArrowLeft,
  Disc,
  Plus,
  Trash2,
  ExternalLink,
  RotateCcw,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  DEFAULT_SPOTIFY_PLAYLISTS,
  getStoredSpotifyPlaylists,
  setStoredSpotifyPlaylists,
  type StoredSpotifyPlaylist,
} from "../utils/storage";

/**
 * Extract Spotify playlist ID from a URL like:
 * https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=...
 * or raw alphanumeric ID.
 */
function extractSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/playlist\/([a-zA-Z0-9]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9]{15,32}$/.test(trimmed)) return trimmed;
  return null;
}

export const SpotifyPlaylists: React.FC = () => {
  const navigate = useNavigate();
  const [playlists, setPlaylists] = useState<StoredSpotifyPlaylist[]>(() =>
    getStoredSpotifyPlaylists()
  );
  const [urlInput, setUrlInput] = useState("");
  const [labelInput, setLabelInput] = useState("");

  // Pause HTML5 player when viewing Spotify embeds so audio never overlaps
  useEffect(() => {
    audioEngine.pause();
    usePlayerStore.getState().setIsPlaying(false);
  }, []);

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractSpotifyPlaylistId(urlInput);
    if (!id) {
      toast.error("Paste a valid Spotify playlist URL or ID");
      return;
    }
    if (playlists.some((p) => p.id === id)) {
      toast.error("That Spotify playlist is already saved");
      return;
    }

    const title = labelInput.trim() || `Spotify Mix (${id.slice(0, 6)})`;
    const next: StoredSpotifyPlaylist[] = [
      { id, title, addedAt: Date.now() },
      ...playlists,
    ];
    setPlaylists(next);
    setStoredSpotifyPlaylists(next);
    setUrlInput("");
    setLabelInput("");
    toast.success(`Added "${title}"`);
  };

  const handleRemove = (id: string) => {
    const next = playlists.filter((p) => p.id !== id);
    setPlaylists(next);
    setStoredSpotifyPlaylists(next);
    toast.success("Removed Spotify playlist");
  };

  const handleRestoreDefaults = () => {
    const existingIds = new Set(playlists.map((p) => p.id));
    const merged = [
      ...playlists,
      ...DEFAULT_SPOTIFY_PLAYLISTS.filter((d) => !existingIds.has(d.id)),
    ];
    setPlaylists(merged);
    setStoredSpotifyPlaylists(merged);
    toast.success("Restored curated Spotify playlists");
  };

  return (
    <div className="flex flex-col gap-8 pb-10 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="w-9 h-9 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.12] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white font-display tracking-tight">
              Spotify Playlists
            </h1>
            <p className="text-xs sm:text-sm text-white/60">
              Import any public Spotify playlist URL or ID — saved locally on your device.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRestoreDefaults}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white/85 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#1DB954]" />
          Restore Picks
        </button>
      </div>

      {/* Importer Form */}
      <form
        onSubmit={handleImport}
        className="rounded-[28px] p-5 sm:p-6 bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] flex flex-col gap-3.5"
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1DB954]">
          <Disc className="w-4 h-4" />
          Import Public Spotify Playlist
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Paste Spotify URL (https://open.spotify.com/playlist/...) or ID"
            aria-label="Spotify playlist URL or ID"
            className="md:col-span-6 w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954]"
          />
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Custom label (optional)"
            aria-label="Custom playlist label"
            maxLength={40}
            className="md:col-span-4 w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954]"
          />
          <button
            type="submit"
            disabled={!urlInput.trim()}
            className="md:col-span-2 py-3 px-5 rounded-full bg-[#1DB954] text-black font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-transform"
          >
            <Plus className="w-4 h-4" />
            Import
          </button>
        </div>
      </form>

      {/* Embedded Playlists Grid */}
      {playlists.length === 0 ? (
        <div className="rounded-[28px] p-12 text-center bg-white/[0.03] border border-white/[0.07]">
          <Disc className="w-10 h-10 text-white/30 mx-auto mb-3" />
          <p className="text-base font-semibold text-white">
            No Spotify playlists saved
          </p>
          <p className="text-xs text-white/55 mt-1 mb-4">
            Paste any public Spotify playlist link above or restore starter mixes.
          </p>
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="px-5 py-2.5 rounded-full bg-[#1DB954] text-black text-xs font-bold cursor-pointer"
          >
            Load Curated Playlists
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {playlists.map((pl) => (
            <div
              key={pl.id}
              className="rounded-[28px] p-4 sm:p-5 bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] flex flex-col gap-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">
                    {pl.title}
                  </h2>
                  <p className="text-[11px] font-mono text-white/45 truncate">
                    ID: {pl.id}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`https://open.spotify.com/playlist/${encodeURIComponent(pl.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in Spotify"
                    aria-label={`Open ${pl.title} in Spotify`}
                    className="p-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-white/75 hover:text-[#1DB954] transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleRemove(pl.id)}
                    title="Remove playlist"
                    aria-label={`Remove ${pl.title}`}
                    className="p-2 rounded-full bg-white/[0.07] hover:bg-red-500/20 text-white/75 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <iframe
                title={pl.title}
                src={`https://open.spotify.com/embed/playlist/${encodeURIComponent(pl.id)}?utm_source=generator&theme=0`}
                width="100%"
                height="352"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                className="rounded-2xl border-0 bg-[#181818]"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SpotifyPlaylists;
