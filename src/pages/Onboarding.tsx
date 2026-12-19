import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Search, Check, Loader2, ArrowLeft, ArrowRight, Sparkles, Upload } from "lucide-react";
import toast from "react-hot-toast";
import { getLocalProfile, saveLocalProfile } from "../lib/localProfile";
import { ANIMATED_AVATAR_PRESETS, DEFAULT_AVATAR_ID } from "../lib/animatedAvatars";
import { BrandLogo } from "../components/BrandLogo";
import { UserAvatar } from "../components/UserAvatar";
import {
  getInstantArtistsByGenre,
  hydrateMissingArtistImages,
  fetchSimilarArtists,
  getLocalSeedArtists,
  saveUserSeedArtists,
  searchOnboardingArtists,
  type SeedArtist,
} from "../services/musicEngine";
import { getOptimizedImageUrl } from "../utils/imageOptimizer";

const GENRES = [
  "All",
  "Ghazal & Qawwali",
  "Punjabi",
  "Bollywood",
  "Pop",
  "Hip-Hop",
  "Indie",
  "Rock",
  "Electronic",
  "R&B",
  "Lo-Fi",
];

interface OnboardingProps {
  onComplete?: () => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ onComplete }) => {
  const navigate = useNavigate();
  const existingProfile = getLocalProfile();

  const [step, setStep] = useState<"name" | "artists">(() =>
    existingProfile?.firstName ? "artists" : "name"
  );
  const [firstName, setFirstName] = useState<string>(existingProfile?.firstName || "");
  const [lastName, setLastName] = useState<string>(existingProfile?.lastName || "");
  const [avatarId, setAvatarId] = useState<string>(existingProfile?.avatarId || DEFAULT_AVATAR_ID);
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | undefined>(existingProfile?.customAvatarUrl);

  const [artists, setArtists] = useState<SeedArtist[]>(() =>
    getInstantArtistsByGenre("All")
  );
  const [selected, setSelected] = useState<SeedArtist[]>(() => getLocalSeedArtists());
  const [activeGenre, setActiveGenre] = useState<string>("All");
  const [query, setQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [expandingArtist, setExpandingArtist] = useState<string | null>(null);

  const debounceRef = useRef<number | null>(null);

  const buildGenreArtistList = (genre: string, currentSelected: SeedArtist[]): SeedArtist[] => {
    const instantList = getInstantArtistsByGenre(genre);
    const merged = [...instantList];
    currentSelected.forEach((s) => {
      if (!merged.some((m) => m.artist_name.toLowerCase() === s.artist_name.toLowerCase())) {
        merged.unshift(s);
      }
    });
    return merged;
  };

  // Non-blocking progressive artist photo hydration on genre/step entry
  useEffect(() => {
    if (step !== "artists" || query.trim()) return;
    let active = true;
    const currentList = buildGenreArtistList(activeGenre, selected);

    hydrateMissingArtistImages(currentList, (name, url) => {
      if (!active) return;
      setArtists((prev) =>
        prev.map((a) =>
          a.artist_name.toLowerCase() === name.toLowerCase()
            ? { ...a, artist_image: url }
            : a
        )
      );
      setSelected((prev) =>
        prev.map((s) =>
          s.artist_name.toLowerCase() === name.toLowerCase() && !s.artist_image
            ? { ...s, artist_image: url }
            : s
        )
      );
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGenre, step]);

  // 250ms debounced artist search
  useEffect(() => {
    if (step !== "artists") return;
    const trimmed = query.trim();
    if (!trimmed) return;

    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchOnboardingArtists(trimmed);
        setArtists(res);
        hydrateMissingArtistImages(res, (name, url) => {
          setArtists((prev) =>
            prev.map((a) =>
              a.artist_name.toLowerCase() === name.toLowerCase()
                ? { ...a, artist_image: url }
                : a
            )
          );
        });
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [query, step]);

  const handleNameContinue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) {
      toast.error("Please enter your first name");
      return;
    }
    if (!lastName.trim()) {
      toast.error("Please enter your last name");
      return;
    }
    saveLocalProfile(firstName, lastName, { avatarId, customAvatarUrl });
    setStep("artists");
  };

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
        setCustomAvatarUrl(reader.result);
        toast.success("Custom profile picture selected!");
      }
    };
    reader.readAsDataURL(file);
  };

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

    // Insert 3-4 similar artists right next to the clicked artist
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
    if (!firstName.trim()) {
      setStep("name");
      toast.error("Please enter your name first");
      return;
    }
    setSaving(true);
    try {
      saveLocalProfile(firstName, lastName, { avatarId, customAvatarUrl });
      await saveUserSeedArtists(selected);
      toast.success(`Welcome, ${firstName.trim()}! Your mix is ready.`);
      onComplete?.();
      navigate("/");
    } catch {
      toast.error("Failed to save your preferences");
    } finally {
      setSaving(false);
    }
  };

  const remaining = Math.max(0, 3 - selected.length);

  if (step === "name") {
    return (
      <div className="h-dvh w-full bg-[#121212] text-white flex items-center justify-center p-4 sm:p-5 relative overflow-y-auto overflow-x-hidden">
        <div
          aria-hidden="true"
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full pointer-events-none"
          style={{
            background: "radial-gradient(circle, rgba(29,185,84,0.16) 0%, transparent 70%)",
            filter: "blur(60px)",
          }}
        />

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 w-full max-w-md rounded-3xl bg-[#181818] border border-white/10 p-6 sm:p-8 shadow-2xl"
        >
          <div className="flex items-center gap-3.5 mb-5">
            <BrandLogo size={46} spin />
            <div>
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#1DB954]">
                Welcome to Musick
              </span>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight font-display">
                Tell us who you are
              </h1>
            </div>
          </div>

          <p className="text-sm text-white/65 mb-5">
            No account or password needed. Your name, animated avatar, and music taste stay right on this device.
          </p>

          <form onSubmit={handleNameContinue} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="first-name" className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1.5">
                  First Name
                </label>
                <input
                  id="first-name"
                  type="text"
                  autoFocus
                  required
                  placeholder="e.g. Anuj"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954] transition-colors text-sm"
                />
              </div>

              <div>
                <label htmlFor="last-name" className="block text-xs font-semibold uppercase tracking-wider text-white/60 mb-1.5">
                  Last Name
                </label>
                <input
                  id="last-name"
                  type="text"
                  required
                  placeholder="e.g. Sharma"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full px-4 py-3 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-white placeholder:text-white/40 focus:outline-none focus:border-[#1DB954] transition-colors text-sm"
                />
              </div>
            </div>

            {/* Animated Profile Picture Selector */}
            <div className="pt-1">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  Animated Profile Picture
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1DB954] hover:underline cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Upload GIF / Photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="flex items-center gap-2.5 overflow-x-auto hide-scrollbar py-1.5 px-0.5">
                {ANIMATED_AVATAR_PRESETS.map((preset) => {
                  const isPicked = !customAvatarUrl && avatarId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setCustomAvatarUrl(undefined);
                        setAvatarId(preset.id);
                      }}
                      title={preset.label}
                      className={`relative rounded-full p-0.5 transition-transform cursor-pointer shrink-0 ${
                        isPicked ? "ring-2 ring-[#1DB954] scale-105" : "opacity-80 hover:opacity-100"
                      }`}
                    >
                      <UserAvatar
                        name={firstName || "M"}
                        avatarId={preset.id}
                        size={42}
                      />
                    </button>
                  );
                })}
                {customAvatarUrl && (
                  <div className="relative rounded-full p-0.5 ring-2 ring-[#1DB954] scale-105 shrink-0">
                    <UserAvatar
                      name={firstName || "M"}
                      customAvatarUrl={customAvatarUrl}
                      size={42}
                    />
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full mt-2 py-3.5 rounded-full bg-[#1DB954] text-black font-bold text-sm flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-transform cursor-pointer shadow-[0_0_24px_rgba(29,185,84,0.3)]"
            >
              Choose Your Artists
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-dvh w-full bg-[#121212] text-white flex flex-col overflow-hidden relative">
      {/* Subtle ambient background glow so floating cylinder pills look crisp */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "radial-gradient(65% 45% at 20% 0%, rgba(var(--accent-rgb),0.12) 0%, transparent 70%)",
        }}
      />

      {/* Transparent Top Header with Frosted Floating Pills */}
      <header className="shrink-0 z-30 bg-transparent relative">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-3 flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-2">
                {existingProfile?.firstName && selected.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => navigate("/")}
                    aria-label="Back to Home"
                    className="p-2 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] hover:bg-white/[0.14] text-white/80 hover:text-white transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14]">
                  <BrandLogo size={20} />
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#1DB954]">
                    <Sparkles className="w-3.5 h-3.5" />
                    Hi {firstName.trim()} • Personalize Musick
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("name")}
                  className="px-3 py-1.5 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.12] text-xs font-medium text-white/75 hover:text-white hover:bg-white/[0.14] cursor-pointer transition-colors"
                >
                  Edit name
                </button>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight font-display">
                Choose 3 or more artists you like.
              </h1>
              <p className="text-sm text-white/70 mt-1">
                Tap artists you love. We’ll instantly suggest similar ones and build your personalized albums & mixes.
              </p>
            </div>
          </div>

          {/* Search Cylinder Input — no dark rectangular wrapper */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-white/50 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                const nextQ = e.target.value;
                setQuery(nextQ);
                if (!nextQ.trim()) {
                  setLoading(false);
                  setArtists(buildGenreArtistList(activeGenre, selected));
                }
              }}
              placeholder="Search artists..."
              aria-label="Search artists"
              className="w-full pl-11 pr-10 py-2.5 rounded-full bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#1DB954] transition-colors shadow-[0_8px_24px_rgba(0,0,0,0.28)]"
            />
            {loading && (
              <Loader2 className="w-4 h-4 text-[#1DB954] animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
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
                    setLoading(false);
                    setActiveGenre(genre);
                    setArtists(buildGenreArtistList(genre, selected));
                  }}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer backdrop-blur-xl ${
                    isActive
                      ? "bg-[#1DB954] text-black shadow-[0_0_16px_rgba(29,185,84,0.35)]"
                      : "bg-white/[0.08] text-white/80 border border-white/[0.12] hover:bg-white/[0.14] hover:text-white"
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Circular Artist Grid — scrollable independently inside fixed h-dvh shell */}
      <main
        className="flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-32 overflow-y-auto overscroll-contain"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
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

                    {isSelected && (
                      <span className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-[#1DB954] text-black flex items-center justify-center shadow-lg border-2 border-[#121212]">
                        <Check className="w-4 h-4 stroke-[3]" />
                      </span>
                    )}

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

      {/* Floating Capsule Action Bar */}
      <footer className="fixed bottom-3 inset-x-3 z-40 pointer-events-none flex justify-center">
        <div
          className="pointer-events-auto w-full max-w-2xl rounded-full px-4 py-2.5 flex items-center justify-between gap-3"
          style={{
            background: "rgba(18, 18, 22, 0.88)",
            backdropFilter: "blur(28px) saturate(180%)",
            WebkitBackdropFilter: "blur(28px) saturate(180%)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 12px 36px rgba(0, 0, 0, 0.65)",
          }}
        >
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
