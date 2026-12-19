import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Search, Check, Loader2, ArrowLeft, Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../hooks/useAuth";
import {
  fetchArtistsByGenre,
  fetchSimilarArtists,
  fetchUserSeedArtists,
  saveUserSeedArtists,
  searchOnboardingArtists,
  type SeedArtist,
} from "../services/musicEngine";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

const GENRES = [
  "All",
  "Pop",
  "Hip-Hop",
  "Bollywood",
  "Indie",
  "Rock",
  "Electronic",
  "R&B",
  "Lo-Fi",
  "Punjabi",
];

interface OnboardingProps {
  onComplete?: () => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ onComplete }) => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [artists, setArtists] = useState<SeedArtist[]>([]);
  const [selected, setSelected] = useState<SeedArtist[]>([]);
  const [activeGenre, setActiveGenre] = useState<string>("All");
  const [query, setQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [expandingArtist, setExpandingArtist] = useState<string | null>(null);

  const debounceRef = useRef<number | null>(null);

  // Preload existing seed artists when revisiting /onboarding to edit taste profile
  useEffect(() => {
    let active = true;
    fetchUserSeedArtists(user?.id).then((existing) => {
      if (active && existing.length > 0) {
        setSelected(existing);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Fetch artists on genre change when search query is empty
  useEffect(() => {
    if (query.trim()) return;
    let active = true;
    setLoading(true);
    fetchArtistsByGenre(activeGenre)
      .then((list) => {
        if (!active) return;
        setArtists(() => {
          const merged = [...list];
          selected.forEach((s) => {
            if (!merged.some((m) => m.artist_name.toLowerCase() === s.artist_name.toLowerCase())) {
              merged.unshift(s);
            }
          });
          return merged;
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGenre]);

  // 300ms debounced search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;

    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    setLoading(true);
    debounceRef.current = window.setTimeout(async () => {
      try {
        const res = await searchOnboardingArtists(trimmed);
        setArtists(res);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [query]);

  const handleToggleArtist = async (artist: SeedArtist) => {
    const exists = selected.some(
      (s) => s.artist_name.toLowerCase() === artist.artist_name.toLowerCase()
    );

    if (exists) {
      setSelected((prev) =>
        prev.filter((s) => s.artist_name.toLowerCase() !== artist.artist_name.toLowerCase())
      );
      return;
    }

    setSelected((prev) => [...prev, artist]);

    // Signature Spotify Behavior: immediately suggest 3-4 non-duplicate similar artists right next to clicked artist
    setExpandingArtist(artist.artist_name);
    fetchSimilarArtists(artist.artist_name)
      .then((similar) => {
        if (!similar.length) return;
        setArtists((prev) => {
          const existingNames = new Set(prev.map((a) => a.artist_name.toLowerCase()));
          const additions = similar
            .filter((s) => !existingNames.has(s.artist_name.toLowerCase()))
            .slice(0, 4);
          if (additions.length === 0) return prev;

          const idx = prev.findIndex(
            (a) => a.artist_name.toLowerCase() === artist.artist_name.toLowerCase()
          );
          if (idx === -1) return [...prev, ...additions];

          const next = [...prev];
          next.splice(idx + 1, 0, ...additions);
          return next;
        });
      })
      .finally(() => {
        setExpandingArtist((curr) => (curr === artist.artist_name ? null : curr));
      });
  };

  const handleDone = async () => {
    if (selected.length < 3 || saving) return;
    setSaving(true);
    try {
      await saveUserSeedArtists(user?.id, selected);
      toast.success("Your taste profile is ready!");
      onComplete?.();
      navigate("/");
    } catch {
      toast.error("Failed to save artists, please try again");
    } finally {
      setSaving(false);
    }
  };

  const remaining = Math.max(0, 3 - selected.length);

  return (
    <div className="min-h-screen w-full bg-[#121212] text-white flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#121212]/95 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-4 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                {onComplete ? null : (
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    aria-label="Back to Home"
                    className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#1DB954]">
                  <Sparkles className="w-3.5 h-3.5" />
                  Personalize Musick
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight font-display">
                Choose 3 or more artists you like.
              </h1>
              <p className="text-sm text-white/70 mt-1">
                Tap artists you love. We’ll instantly suggest similar ones and build your custom mixes.
              </p>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-white/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search artists..."
              aria-label="Search artists"
              className="w-full pl-10 pr-10 py-2.5 rounded-full bg-[#181818] border border-white/15 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#1DB954] transition-colors"
            />
            {loading && (
              <Loader2 className="w-4 h-4 text-[#1DB954] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>

          {/* Genre Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
            {GENRES.map((genre) => {
              const isActive = activeGenre === genre && !query.trim();
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActiveGenre(genre);
                  }}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    isActive
                      ? "bg-[#1DB954] text-black shadow-[0_0_16px_rgba(29,185,84,0.35)]"
                      : "bg-[#181818] text-white/75 border border-white/10 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Circular Artist Grid */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 pb-32 overflow-y-auto">
        {loading && artists.length === 0 ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-3">
                <div className="w-full aspect-square rounded-full skeleton" />
                <div className="h-3.5 w-20 rounded-full skeleton" />
              </div>
            ))}
          </div>
        ) : artists.length === 0 ? (
          <div className="py-16 text-center text-white/60 text-sm">
            No artists found for "{query}". Try another search or pick a genre above.
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-6">
            {artists.map((artist) => {
              const isSelected = selected.some(
                (s) => s.artist_name.toLowerCase() === artist.artist_name.toLowerCase()
              );
              return (
                <motion.button
                  key={artist.artist_name}
                  type="button"
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => handleToggleArtist(artist)}
                  className="group flex flex-col items-center gap-3 text-center focus:outline-none cursor-pointer"
                >
                  <div
                    className={`relative w-full aspect-square rounded-full transition-all duration-200 ${
                      isSelected
                        ? "ring-4 ring-[#1DB954] scale-105 shadow-[0_0_24px_rgba(29,185,84,0.35)]"
                        : "ring-1 ring-white/10 group-hover:scale-105 group-hover:ring-white/30"
                    }`}
                  >
                    <img
                      src={
                        getOptimizedImageUrl(artist.artist_image, "md") ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(
                          artist.artist_name
                        )}&size=256&background=181818&color=1DB954&bold=true`
                      }
                      alt={artist.artist_name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full rounded-full object-cover bg-[#181818]"
                      onError={(e) => {
                        const target = e.currentTarget;
                        target.onerror = null;
                        target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(
                          artist.artist_name
                        )}&size=256&background=181818&color=1DB954&bold=true`;
                      }}
                    />

                    {/* Selected floating green checkmark badge */}
                    {isSelected && (
                      <span className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-[#1DB954] text-black flex items-center justify-center shadow-lg border-2 border-[#121212]">
                        <Check className="w-4 h-4 stroke-[3]" />
                      </span>
                    )}

                    {/* Subtle loading spinner while expanding similar artists */}
                    {expandingArtist === artist.artist_name && (
                      <span className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-black/80 text-[#1DB954] flex items-center justify-center">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      </span>
                    )}
                  </div>

                  <span
                    className={`text-xs sm:text-sm font-semibold line-clamp-2 transition-colors ${
                      isSelected ? "text-[#1DB954]" : "text-white/90 group-hover:text-white"
                    }`}
                  >
                    {artist.artist_name}
                  </span>
                </motion.button>
              );
            })}
          </div>
        )}
      </main>

      {/* Sticky Bottom Action Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-40 bg-[#181818]/95 backdrop-blur-xl border-t border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          {/* Overlapping mini circular avatars on the left */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center -space-x-2.5 overflow-hidden">
              {selected.slice(0, 6).map((s) => (
                <img
                  key={s.artist_name}
                  src={
                    getOptimizedImageUrl(s.artist_image, "sm") ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      s.artist_name
                    )}&size=128&background=181818&color=1DB954&bold=true`
                  }
                  alt={s.artist_name}
                  className="w-9 h-9 rounded-full object-cover ring-2 ring-[#181818] bg-[#121212]"
                />
              ))}
            </div>
            <span className="text-xs sm:text-sm text-white/75 truncate">
              {selected.length === 0
                ? "No artists selected yet"
                : `${selected.length} artist${selected.length === 1 ? "" : "s"} selected`}
            </span>
          </div>

          {/* Primary CTA button on the right */}
          <button
            type="button"
            disabled={remaining > 0 || saving}
            onClick={handleDone}
            className={`px-7 py-3 rounded-full text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${
              remaining > 0
                ? "bg-white/10 text-white/45 cursor-not-allowed"
                : "bg-[#1DB954] text-black hover:scale-[1.03] active:scale-[0.98] shadow-[0_0_24px_rgba(29,185,84,0.35)] cursor-pointer"
            }`}
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {remaining > 0 ? `Select ${remaining} more` : "Done"}
          </button>
        </div>
      </footer>
    </div>
  );
};

export default Onboarding;
