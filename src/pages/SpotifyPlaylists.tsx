import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePlaylists } from "../hooks/usePlaylists";
import {
  ArrowLeft,
  Disc,
  Plus,
  Trash2,
  ExternalLink,
  RotateCcw,
  Loader2,
  ListPlus,
  CheckCircle2,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  DEFAULT_SPOTIFY_PLAYLISTS,
  getStoredSpotifyPlaylists,
  setStoredSpotifyPlaylists,
  type StoredSpotifyPlaylist,
} from "../utils/storage";
import {
  extractSpotifyPlaylistId,
  importSpotifyPlaylistToSongs,
  type SpotifyImportProgress,
} from "../services/spotifyImporter";

export const SpotifyPlaylists: React.FC = () => {
  const navigate = useNavigate();
  const { createNewPlaylist, playlists: libraryPlaylists } = usePlaylists();
  const [spotifyCards, setSpotifyCards] = useState<StoredSpotifyPlaylist[]>(() =>
    getStoredSpotifyPlaylists()
  );
  const [urlInput, setUrlInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [importingKey, setImportingKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<SpotifyImportProgress | null>(null);

  const importAndCreateMusickPlaylist = async (
    urlOrId: string,
    customTitle?: string,
    key = "form"
  ) => {
    const id = extractSpotifyPlaylistId(urlOrId);
    if (!id) {
      toast.error("Paste a valid Spotify playlist URL or ID");
      return;
    }

    setImportingKey(key);
    setProgress({
      phase: "fetching",
      playlistTitle: customTitle?.trim() || "Spotify Playlist",
      processed: 0,
      matched: 0,
      total: 0,
    });

    try {
      const result = await importSpotifyPlaylistToSongs(
        urlOrId,
        customTitle,
        (p) => setProgress(p)
      );

      const created = await createNewPlaylist(result.playlistTitle, result.songs);
      if (!created) {
        throw new Error("Could not save playlist to your library");
      }

      // Also track this Spotify source card if not already stored
      if (!spotifyCards.some((p) => p.id === result.spotifyId)) {
        const nextCards: StoredSpotifyPlaylist[] = [
          {
            id: result.spotifyId,
            title: result.playlistTitle,
            addedAt: Date.now(),
          },
          ...spotifyCards,
        ];
        setSpotifyCards(nextCards);
        setStoredSpotifyPlaylists(nextCards);
      }

      setUrlInput("");
      setLabelInput("");
      toast.success(
        `Created "${created.name}" in your library (${result.songs.length}/${result.totalSourceTracks} songs)!`
      );
      navigate(`/playlist/${created.id}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to import Spotify playlist";
      toast.error(msg);
    } finally {
      setImportingKey(null);
      setProgress(null);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (importingKey) return;
    await importAndCreateMusickPlaylist(urlInput, labelInput, "form");
  };

  const handleRemove = (id: string) => {
    const next = spotifyCards.filter((p) => p.id !== id);
    setSpotifyCards(next);
    setStoredSpotifyPlaylists(next);
    toast.success("Removed Spotify card");
  };

  const handleRestoreDefaults = () => {
    const existingIds = new Set(spotifyCards.map((p) => p.id));
    const merged = [
      ...spotifyCards,
      ...DEFAULT_SPOTIFY_PLAYLISTS.filter((d) => !existingIds.has(d.id)),
    ];
    setSpotifyCards(merged);
    setStoredSpotifyPlaylists(merged);
    toast.success("Restored curated Spotify playlists");
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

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
              Import From Spotify
            </h1>
            <p className="text-xs sm:text-sm text-white/60">
              Paste any public Spotify playlist URL to create a full playable playlist inside Musick.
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
        onSubmit={handleImportSubmit}
        className="rounded-[28px] p-5 sm:p-6 bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] flex flex-col gap-3.5"
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1DB954]">
          <Disc className="w-4 h-4" />
          Create Musick Playlist from Spotify Link
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            disabled={!!importingKey}
            placeholder="Paste Spotify URL (https://open.spotify.com/playlist/...) or ID"
            aria-label="Spotify playlist URL or ID"
            className="md:col-span-6 w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954] disabled:opacity-50"
          />
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            disabled={!!importingKey}
            placeholder="Playlist name in Musick (optional)"
            aria-label="Custom playlist label"
            maxLength={50}
            className="md:col-span-4 w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!urlInput.trim() || !!importingKey}
            className="md:col-span-2 py-3 px-5 rounded-full bg-[#1DB954] text-black font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-transform"
          >
            {importingKey === "form" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            {importingKey === "form" ? "Importing..." : "Create"}
          </button>
        </div>

        {/* Live Matching Progress Bar */}
        {progress && (
          <div className="mt-1 rounded-2xl bg-black/30 border border-white/[0.08] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white font-medium truncate pr-3">
                {progress.phase === "fetching"
                  ? `Reading tracks from "${progress.playlistTitle}"...`
                  : `Matching "${progress.playlistTitle}" (${progress.processed}/${progress.total})`}
              </span>
              {progress.phase === "matching" && (
                <span className="text-[#1DB954] font-semibold shrink-0">
                  {progress.matched} matched ({progressPct}%)
                </span>
              )}
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#1DB954] transition-all duration-200"
                style={{
                  width: `${progress.phase === "fetching" ? 20 : progressPct}%`,
                }}
              />
            </div>
          </div>
        )}
      </form>

      {/* Starter & Saved Spotify Playlists with One-Tap Full Library Import */}
      {spotifyCards.length === 0 ? (
        <div className="rounded-[28px] p-12 text-center bg-white/[0.03] border border-white/[0.07]">
          <Disc className="w-10 h-10 text-white/30 mx-auto mb-3" />
          <p className="text-base font-semibold text-white">
            No Spotify playlists listed
          </p>
          <p className="text-xs text-white/55 mt-1 mb-4">
            Paste any public Spotify playlist link above or load starter picks below.
          </p>
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="px-5 py-2.5 rounded-full bg-[#1DB954] text-black text-xs font-bold cursor-pointer"
          >
            Load Curated Picks
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {spotifyCards.map((pl) => {
            const existingLibraryMatch = libraryPlaylists.find(
              (lp) => lp.name.toLowerCase() === pl.title.toLowerCase()
            );
            const isConvertingThis = importingKey === pl.id;

            return (
              <div
                key={pl.id}
                className="rounded-[28px] p-4 sm:p-5 bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] flex flex-col gap-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-bold text-white truncate">
                      {pl.title}
                    </h2>
                    <p className="text-[11px] font-mono text-white/45 truncate">
                      ID: {pl.id}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {existingLibraryMatch ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/playlist/${existingLibraryMatch.id}`)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1DB954]/20 border border-[#1DB954]/40 text-[#1DB954] text-xs font-bold hover:bg-[#1DB954]/30 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Open in Musick
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!!importingKey}
                        onClick={() =>
                          importAndCreateMusickPlaylist(pl.id, pl.title, pl.id)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1DB954] text-black text-xs font-bold hover:scale-[1.02] disabled:opacity-45 transition-transform cursor-pointer"
                      >
                        {isConvertingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ListPlus className="w-3.5 h-3.5" />
                        )}
                        {isConvertingThis ? "Importing..." : "Save to Musick"}
                      </button>
                    )}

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
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SpotifyPlaylists;
