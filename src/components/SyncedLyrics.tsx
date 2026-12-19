import React, { useEffect, useState, useRef, useCallback } from "react";
import { Loader2, Languages, Disc } from "lucide-react";
import { usePlayerStore, type Song } from "../store/usePlayerStore";
import { audioEngine } from "../lib/audioEngine";
import { cn } from "../utils/cn";
import { useSettingsStore } from "../store/useSettingsStore";
import {
  fetchValidatedLyrics,
  translateLyricsToEnglish,
  type SyncedLyricLine,
  type LyricsResult,
} from "../services/lyricsService";

interface SyncedLyricsProps {
  song: Song;
  isCurrentSong: boolean;
}

export type ViewMode = "original" | "english" | "both";

/**
 * Binary search to find the highest lyric line index where line.time <= currentTime.
 * Returns -1 if current playback time is before the first lyric line.
 */
function findActiveLyricIndex(time: number, lines: SyncedLyricLine[]): number {
  if (!lines || lines.length === 0) return -1;
  if (time < lines[0].time) return -1;

  let low = 0;
  let high = lines.length - 1;
  let best = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= time) {
      best = mid;
      low = mid + 1; // look for a later matching line
    } else {
      high = mid - 1;
    }
  }

  return best;
}

export const SyncedLyrics: React.FC<SyncedLyricsProps> = ({ song, isCurrentSong }) => {
  const [lyricsState, setLyricsState] = useState<LyricsResult | null>(null);
  const [syncedLines, setSyncedLines] = useState<SyncedLyricLine[]>([]);
  const [plainText, setPlainText] = useState<string>("");
  const [plainTranslation, setPlainTranslation] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState(false);

  // Active line index in React state (ONLY updated when active index changes to prevent re-renders)
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const lyricsModeSetting = useSettingsStore((s) => s.lyricsMode);
  const engTranslationSetting = useSettingsStore((s) => s.engTranslation);
  const autoScrollSetting = useSettingsStore((s) => s.autoScroll);
  const setSetting = useSettingsStore((s) => s.setSetting);

  // Sync viewMode with Settings Lyrics Display Mode & English Translation toggle
  const viewMode: ViewMode =
    lyricsModeSetting === "English"
      ? "english"
      : lyricsModeSetting === "Both"
        ? "both"
        : engTranslationSetting
          ? "both"
          : "original";

  // Targeted store selector (does NOT subscribe to currentTime to avoid 60fps/timeupdate re-renders)
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);
  const activeIndexRef = useRef<number>(-1);
  const syncedLinesRef = useRef<SyncedLyricLine[]>([]);
  const rafIdRef = useRef<number | null>(null);

  // Keep syncedLinesRef in sync with state
  useEffect(() => {
    syncedLinesRef.current = syncedLines;
  }, [syncedLines]);

  // Save viewMode preference globally in Settings
  const handleSetViewMode = (mode: ViewMode) => {
    const mapped =
      mode === "english" ? "English" : mode === "both" ? "Both" : "Original";
    setSetting("lyricsMode", mapped);
    if (mode !== "original") {
      setSetting("engTranslation", true);
    }
  };

  // Sync calculation against audio.currentTime as single source of truth
  const checkAndSyncLyrics = useCallback((timeOverride?: number) => {
    if (!isCurrentSong || syncedLinesRef.current.length === 0) {
      if (activeIndexRef.current !== -1) {
        activeIndexRef.current = -1;
        setActiveIndex(-1);
      }
      return;
    }

    const currentTime = typeof timeOverride === "number" ? timeOverride : audioEngine.getCurrentTime();
    const nextIndex = findActiveLyricIndex(currentTime, syncedLinesRef.current);

    if (nextIndex !== activeIndexRef.current) {
      activeIndexRef.current = nextIndex;
      setActiveIndex(nextIndex);
    }
  }, [isCurrentSong]);

  // ── 1. FETCH LYRICS & TRANSLATION ────────────────────────────────────
  useEffect(() => {
    let isMounted = true;

    // Reset state on song change
    setLyricsState(null);
    setSyncedLines([]);
    syncedLinesRef.current = [];
    setPlainText("");
    setPlainTranslation("");
    setLoading(true);
    setTranslating(false);
    setTranslationError(false);
    activeIndexRef.current = -1;
    setActiveIndex(-1);

    const loadLyricsAndTranslation = async () => {
      try {
        const res = await fetchValidatedLyrics(song);
        if (!isMounted) return;

        setLyricsState(res);
        setLoading(false);

        if (res.status === "success") {
          if (res.isSynced && res.syncedLyrics.length > 0) {
            setSyncedLines(res.syncedLyrics);
            syncedLinesRef.current = res.syncedLyrics;
            // Immediate initial sync for current song
            if (isCurrentSong) {
              const curTime = audioEngine.getCurrentTime();
              const idx = findActiveLyricIndex(curTime, res.syncedLyrics);
              activeIndexRef.current = idx;
              setActiveIndex(idx);
            }
          } else {
            setPlainText(res.plainLyrics);
          }

          // Fetch English Translation when enabled or requested
          const wantsTranslation =
            engTranslationSetting ||
            lyricsModeSetting === "English" ||
            lyricsModeSetting === "Both";

          if (wantsTranslation) {
            setTranslating(true);
            try {
              const translationRes = await translateLyricsToEnglish(
                song.videoId,
                res.syncedLyrics,
                res.plainLyrics
              );

              if (!isMounted) return;

              if (res.isSynced && translationRes.syncedTranslated && translationRes.syncedTranslated.length > 0) {
                setSyncedLines(translationRes.syncedTranslated);
                syncedLinesRef.current = translationRes.syncedTranslated;
              }
              if (!res.isSynced && translationRes.plainTranslated) {
                setPlainTranslation(translationRes.plainTranslated);
              }
            } catch {
              if (isMounted) setTranslationError(true);
            } finally {
              if (isMounted) setTranslating(false);
            }
          }
        }
      } catch {
        if (isMounted) {
          setLyricsState({ status: "unavailable", isSynced: false, syncedLyrics: [], plainLyrics: "", errorMessage: "Lyrics unavailable" });
          setLoading(false);
        }
      }
    };

    loadLyricsAndTranslation();

    return () => {
      isMounted = false;
    };
  }, [song.videoId, song.title, song.artist, song.duration, isCurrentSong, engTranslationSetting, lyricsModeSetting]);

  // ── 2. ANIMATION FRAME LOOP (ONLY while actively playing) ────────────
  useEffect(() => {
    // If not current song, paused, or no synced lines, stop loop
    if (!isCurrentSong || !isPlaying || syncedLines.length === 0) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      checkAndSyncLyrics();
      return;
    }

    let isSubscribed = true;

    // Resync immediately on play/resume
    checkAndSyncLyrics();

    const tick = () => {
      if (!isSubscribed) return;
      checkAndSyncLyrics();
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      isSubscribed = false;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isPlaying, isCurrentSong, syncedLines, checkAndSyncLyrics]);

  // ── 3. INSTANT RESYNC ON NATIVE AUDIO EVENTS ─────────────────────────
  useEffect(() => {
    if (!isCurrentSong || syncedLines.length === 0) return;

    const handleEvent = () => {
      checkAndSyncLyrics();
    };

    const unsubSeeked = audioEngine.on("seeked", handleEvent);
    const unsubSeeking = audioEngine.on("seeking", handleEvent);
    const unsubPlay = audioEngine.on("play", handleEvent);
    const unsubPause = audioEngine.on("pause", handleEvent);
    const unsubTimeUpdate = audioEngine.on("timeupdate", handleEvent);
    const unsubEnded = audioEngine.on("ended", handleEvent);
    const unsubRateChange = audioEngine.on("ratechange", handleEvent);

    // Initial check
    checkAndSyncLyrics();

    return () => {
      unsubSeeked();
      unsubSeeking();
      unsubPlay();
      unsubPause();
      unsubTimeUpdate();
      unsubEnded();
      unsubRateChange();
    };
  }, [isCurrentSong, syncedLines, checkAndSyncLyrics]);

  // ── 4. INTERSECTION OBSERVER FOR VISIBILITY ──────────────────────────
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.1 }
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // ── 5. SMOOTH AUTO-SCROLL TO CENTER ACTIVE LYRIC ──────────────────────
  useEffect(() => {
    if (!autoScrollSetting) return;
    if (!activeLineRef.current || !containerRef.current || !isCurrentSong || !isVisible || activeIndex < 0) return;

    const container = containerRef.current;
    const activeLine = activeLineRef.current;

    const containerHeight = container.clientHeight;
    const lineOffsetTop = activeLine.offsetTop;
    const lineHeight = activeLine.clientHeight;

    const targetScrollTop = lineOffsetTop - containerHeight / 2 + lineHeight / 2;

    container.scrollTo({
      top: Math.max(0, targetScrollTop),
      behavior: "smooth",
    });
  }, [activeIndex, isCurrentSong, isVisible, viewMode, autoScrollSetting]);

  // Seek handler when clicking on a synced line
  const handleLineClick = (time: number) => {
    if (!isCurrentSong) return;
    audioEngine.seek(time);
    usePlayerStore.getState().setCurrentTime(time);
    checkAndSyncLyrics(time);
  };

  // ── LOADING STATE ────────────────────────────────────────────────────
  if (loading) {
    return (
      <div
        className="flex flex-col items-center justify-center p-12 gap-3 rounded-3xl mt-8"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
      >
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--accent)" }} />
        <span className="text-sm font-medium text-white/40">Loading lyrics...</span>
      </div>
    );
  }

  // ── INSTRUMENTAL STATE ───────────────────────────────────────────────
  if (lyricsState?.status === "instrumental") {
    return (
      <div
        className="flex flex-col items-center justify-center p-12 gap-3 rounded-3xl mt-8 text-center"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
      >
        <Disc className="w-8 h-8 text-white/30 animate-spin-slow" />
        <span className="text-base font-semibold text-white/60">Instrumental</span>
        <span className="text-xs text-white/30">This track does not contain vocal lyrics.</span>
      </div>
    );
  }

  // ── UNAVAILABLE STATE ────────────────────────────────────────────────
  if (!lyricsState || lyricsState.status === "unavailable") {
    return (
      <div
        className="flex flex-col items-center justify-center p-10 gap-2 rounded-3xl mt-8"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
      >
        <span className="text-sm font-medium text-white/30">Lyrics unavailable</span>
      </div>
    );
  }

  // ── SUCCESS STATE: RENDER LYRICS & TRANSLATION ───────────────────────
  return (
    <div
      className="p-6 md:p-8 rounded-3xl max-w-3xl w-full mt-8"
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
    >
      {/* Header with View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-white/5">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-bold text-white font-outfit">Lyrics</h2>
          {translating && (
            <span className="flex items-center gap-1 text-xs text-accent/70 font-medium ml-2">
              <Loader2 className="w-3 h-3 animate-spin" /> Translating...
            </span>
          )}
          {translationError && (
            <span className="text-xs text-amber-400/60 font-medium ml-2">
              Translation unavailable
            </span>
          )}
        </div>

        {/* Mode Selector Toggle */}
        <div
          className="flex items-center p-1 rounded-2xl self-start sm:self-auto"
          style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}
        >
          <button
            onClick={() => handleSetViewMode("original")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-semibold transition-all",
              viewMode === "original"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/40 hover:text-white/70"
            )}
          >
            Original
          </button>
          <button
            onClick={() => handleSetViewMode("english")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5",
              viewMode === "english"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/40 hover:text-white/70"
            )}
          >
            <Languages className="w-3.5 h-3.5" />
            English
          </button>
          <button
            onClick={() => handleSetViewMode("both")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-semibold transition-all",
              viewMode === "both"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/40 hover:text-white/70"
            )}
          >
            Both
          </button>
        </div>
      </div>

      {/* ── PLAIN LYRICS FALLBACK ── */}
      {!lyricsState.isSynced && (
        <div className="space-y-6">
          {viewMode === "original" && (
            <div className="whitespace-pre-wrap text-base leading-relaxed text-white/60 font-inter">
              {plainText}
            </div>
          )}
          {viewMode === "english" && (
            <div className="whitespace-pre-wrap text-base leading-relaxed text-white/60 font-inter">
              {plainTranslation || plainText}
            </div>
          )}
          {viewMode === "both" && (
            <div className="space-y-4">
              {plainText.split("\n").map((origLine, idx) => {
                const transLine = (plainTranslation || "").split("\n")[idx];
                return (
                  <div key={idx} className="flex flex-col gap-0.5">
                    <p className="text-base font-semibold text-white/80">{origLine}</p>
                    {transLine && transLine !== origLine && (
                      <p className="text-sm text-white/40">{transLine}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── SYNCED LRC LYRICS ── */}
      {lyricsState.isSynced && (
        <div
          ref={containerRef}
          className="relative h-[420px] overflow-y-auto space-y-5 px-2 py-6 hide-scrollbar"
        >
          {syncedLines.map((line, index) => {
            const isActive = index === activeIndex;
            const isPassed = index < activeIndex;

            const hasTranslation =
              line.translation && line.translation.trim().toLowerCase() !== line.text.trim().toLowerCase();

            return (
              <div
                key={`${index}_${line.time}`}
                ref={isActive ? activeLineRef : null}
                onClick={() => handleLineClick(line.time)}
                className={cn(
                  "flex flex-col transition-all duration-300 py-1 leading-snug cursor-pointer select-none",
                  isActive ? "scale-[1.02] origin-left" : "hover:opacity-80"
                )}
              >
                {/* Original Line */}
                {(viewMode === "original" || viewMode === "both") && (
                  <div
                    className="text-lg md:text-xl font-bold font-outfit tracking-wide"
                    style={{
                      color: isActive
                        ? "#ffffff"
                        : isPassed
                        ? "rgba(255,255,255,0.25)"
                        : "rgba(255,255,255,0.45)",
                    }}
                  >
                    {line.text}
                  </div>
                )}

                {/* English Translation Line */}
                {(viewMode === "english" || (viewMode === "both" && hasTranslation)) && (
                  <div
                    className={cn(
                      "font-medium font-inter mt-0.5 transition-colors",
                      viewMode === "english" ? "text-lg md:text-xl font-bold font-outfit" : "text-sm"
                    )}
                    style={{
                      color: isActive
                        ? viewMode === "english"
                          ? "#ffffff"
                          : "rgba(var(--accent-rgb), 0.90)"
                        : isPassed
                        ? "rgba(255,255,255,0.20)"
                        : "rgba(255,255,255,0.35)",
                    }}
                  >
                    {viewMode === "english" ? line.translation || line.text : line.translation}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
