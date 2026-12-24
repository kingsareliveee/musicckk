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

  // Manual timing offset (seconds) in case a track stream leads/lags LRCLIB LRC timing
  const [syncOffset, setSyncOffset] = useState<number>(0);
  const syncOffsetRef = useRef<number>(0);
  useEffect(() => {
    syncOffsetRef.current = syncOffset;
  }, [syncOffset]);

  // Targeted store selector (does NOT subscribe to currentTime to avoid 60fps/timeupdate re-renders)
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);
  const activeIndexRef = useRef<number>(-1);
  const syncedLinesRef = useRef<SyncedLyricLine[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const isCurrentSongRef = useRef<boolean>(isCurrentSong);
  useEffect(() => {
    isCurrentSongRef.current = isCurrentSong;
  }, [isCurrentSong]);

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

  // Sync calculation against audioEngine + store fallback as source of truth
  const checkAndSyncLyrics = useCallback((timeOverride?: number) => {
    if (!isCurrentSongRef.current || syncedLinesRef.current.length === 0) {
      if (activeIndexRef.current !== -1) {
        activeIndexRef.current = -1;
        setActiveIndex(-1);
      }
      return;
    }

    const baseTime =
      typeof timeOverride === "number"
        ? timeOverride
        : audioEngine.getCurrentTime() || usePlayerStore.getState().currentTime || 0;
    const currentTime = Math.max(0, baseTime + syncOffsetRef.current);
    const nextIndex = findActiveLyricIndex(currentTime, syncedLinesRef.current);

    if (nextIndex !== activeIndexRef.current) {
      activeIndexRef.current = nextIndex;
      setActiveIndex(nextIndex);
    }
  }, []);

  // ── 1. FETCH LYRICS & TRANSLATION ────────────────────────────────────
  useEffect(() => {
    let isMounted = true;

    // Reset state on song change
    setLyricsState(null);
    setSyncedLines([]);
    syncedLinesRef.current = [];
    setPlainText("");
    setPlainTranslation("");
    setSyncOffset(0);
    syncOffsetRef.current = 0;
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
            if (isCurrentSongRef.current) {
              const curTime = audioEngine.getCurrentTime() || usePlayerStore.getState().currentTime || 0;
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
              const safeSongId = song.videoId?.trim() || `${song.title}_${song.artist}`;
              const translationRes = await translateLyricsToEnglish(
                safeSongId,
                res.syncedLyrics,
                res.plainLyrics
              );

              if (!isMounted) return;

              if (translationRes.failed) {
                setTranslationError(true);
              }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song.videoId, song.title, song.artist, engTranslationSetting, lyricsModeSetting]);

  // ── 2. REALTIME SYNC LOOP (RAF + 120ms timer fallback) ───────────────
  useEffect(() => {
    if (!isCurrentSong || !isPlaying || syncedLines.length === 0) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      checkAndSyncLyrics();
      return;
    }

    let isSubscribed = true;
    checkAndSyncLyrics();

    const tick = () => {
      if (!isSubscribed) return;
      checkAndSyncLyrics();
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
    const intervalId = window.setInterval(() => {
      if (isSubscribed) checkAndSyncLyrics();
    }, 120);

    return () => {
      isSubscribed = false;
      window.clearInterval(intervalId);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isPlaying, isCurrentSong, syncedLines, syncOffset, checkAndSyncLyrics]);

  // ── 3. INSTANT RESYNC ON NATIVE AUDIO EVENTS ─────────────────────────
  useEffect(() => {
    if (!isCurrentSong || syncedLines.length === 0) return;

    const handleEvent = () => {
      checkAndSyncLyrics();
    };

    const unsubSeeked = audioEngine.on("seeked", handleEvent);
    const unsubSeeking = audioEngine.on("seeking", handleEvent);
    const unsubPlay = audioEngine.on("play", handleEvent);
    const unsubPlaying = audioEngine.on("playing", handleEvent);
    const unsubPause = audioEngine.on("pause", handleEvent);
    const unsubTimeUpdate = audioEngine.on("timeupdate", handleEvent);
    const unsubEnded = audioEngine.on("ended", handleEvent);
    const unsubRateChange = audioEngine.on("ratechange", handleEvent);

    checkAndSyncLyrics();

    return () => {
      unsubSeeked();
      unsubSeeking();
      unsubPlay();
      unsubPlaying();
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
      { threshold: 0.05 }
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [lyricsState?.isSynced]);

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
    const seekTarget = Math.max(0, time - syncOffsetRef.current);
    audioEngine.seek(seekTarget);
    usePlayerStore.getState().setCurrentTime(seekTarget);
    checkAndSyncLyrics(seekTarget);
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
      className="p-5 sm:p-6 md:p-8 rounded-[32px] max-w-3xl w-full mt-2 backdrop-blur-2xl"
      style={{
        background: "linear-gradient(160deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.02) 100%)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.07), 0 18px 48px rgba(0,0,0,0.35)",
      }}
    >
      {/* Header with Live Sync Status + View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-white/[0.06]">
        <div className="flex items-center flex-wrap gap-2">
          <h2 className="text-xl font-bold text-white font-outfit">Lyrics</h2>
          {lyricsState.isSynced && (
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
              style={{
                background: isCurrentSong ? "rgba(var(--accent-rgb), 0.15)" : "rgba(255,255,255,0.06)",
                color: isCurrentSong ? "var(--accent)" : "rgba(255,255,255,0.5)",
              }}
            >
              <span
                className={cn("w-1.5 h-1.5 rounded-full", isCurrentSong && isPlaying && "animate-pulse")}
                style={{ background: isCurrentSong ? "var(--accent)" : "rgba(255,255,255,0.4)" }}
              />
              {isCurrentSong ? "Live Sync" : "Synced"}
            </span>
          )}
          {lyricsState.isSynced && isCurrentSong && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-[11px] text-white/70">
              <button
                type="button"
                onClick={() => setSyncOffset((o) => Math.round((o - 0.5) * 10) / 10)}
                title="Delay lyrics 0.5s"
                className="px-1 hover:text-white cursor-pointer"
              >
                -0.5s
              </button>
              <span className="tabular-nums text-white/90 font-medium">
                {syncOffset === 0 ? "0s" : `${syncOffset > 0 ? "+" : ""}${syncOffset}s`}
              </span>
              <button
                type="button"
                onClick={() => setSyncOffset((o) => Math.round((o + 0.5) * 10) / 10)}
                title="Advance lyrics 0.5s"
                className="px-1 hover:text-white cursor-pointer"
              >
                +0.5s
              </button>
            </div>
          )}
          {translating && (
            <span className="flex items-center gap-1 text-xs text-accent/70 font-medium">
              <Loader2 className="w-3 h-3 animate-spin" /> Translating...
            </span>
          )}
          {translationError && (
            <span className="text-xs text-amber-400/60 font-medium">
              Translation unavailable
            </span>
          )}
        </div>

        {/* Mode Selector Toggle */}
        <div
          className="flex items-center p-1 rounded-full self-start sm:self-auto"
          style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.08)" }}
        >
          <button
            onClick={() => handleSetViewMode("original")}
            className={cn(
              "px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
              viewMode === "original"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/50 hover:text-white/80"
            )}
          >
            Original
          </button>
          <button
            onClick={() => handleSetViewMode("english")}
            className={cn(
              "px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer",
              viewMode === "english"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/50 hover:text-white/80"
            )}
          >
            <Languages className="w-3.5 h-3.5" />
            English
          </button>
          <button
            onClick={() => handleSetViewMode("both")}
            className={cn(
              "px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
              viewMode === "both"
                ? "bg-white/15 text-white shadow-sm"
                : "text-white/50 hover:text-white/80"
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
                    {transLine &&
                      transLine.trim().toLowerCase() !== origLine.trim().toLowerCase() && (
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
                  "flex flex-col transition-all duration-300 leading-snug cursor-pointer select-none rounded-2xl",
                  isActive
                    ? "bg-white/[0.07] px-3.5 py-2.5 -mx-2 border-l-2 border-[var(--accent)] shadow-[0_8px_24px_rgba(0,0,0,0.25)]"
                    : "py-1 hover:opacity-80"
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
