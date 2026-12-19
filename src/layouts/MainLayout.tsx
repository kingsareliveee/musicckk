import React, { useState, lazy, Suspense } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Sparkles, Download } from "lucide-react";
import toast from "react-hot-toast";
import { Sidebar } from "../components/Sidebar";
import { BottomPlayer } from "../components/BottomPlayer";
import { BottomNavBar } from "../components/BottomNavBar";
import { BrandLogo } from "../components/BrandLogo";
import { UserAvatar } from "../components/UserAvatar";
import { useAuth } from "../hooks/useAuth";
import { useSettingsStore } from "../store/useSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";

const DownloadsHubModal = lazy(() =>
  import("../components/DownloadsHubModal").then((m) => ({
    default: m.DownloadsHubModal,
  }))
);

export const MainLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const isSongDetailPage = location.pathname.startsWith("/song/");
  const [refreshing, setRefreshing] = useState(false);
  const [showDownloadsModal, setShowDownloadsModal] = useState(false);
  const [downloadsInitialTab, setDownloadsInitialTab] = useState<"offline" | "import">("offline");

  const displayName = user?.user_metadata?.full_name || "Listener";
  const avatarId = user?.user_metadata?.avatar_id;
  const avatarUrl = user?.user_metadata?.avatar_url;
  const compactPlayer = useSettingsStore((s) => s.compactPlayer);
  const currentSong = usePlayerStore((s) => s.currentSong);

  const handleRefreshRecommendations = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["home-music-engine"] }),
        queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] }),
      ]);
      toast.success("Refreshing your recommendations...");
    } finally {
      setTimeout(() => setRefreshing(false), 600);
    }
  };

  return (
    <div
      className="flex h-screen w-full overflow-hidden"
      style={{ background: "#121212" }}
    >
      {/* Desktop Sidebar */}
      <aside className="w-[280px] flex-shrink-0 hidden md:flex flex-col h-full glass-sidebar relative z-40">
        <Sidebar />
      </aside>

      {/* Main content area */}
      <main className="flex-1 flex flex-col overflow-hidden relative bg-[#121212]">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 md:left-[280px] z-0 transition-all duration-1000"
          style={{
            background: `
              radial-gradient(60% 45% at 15% 0%, rgba(var(--accent-rgb), 0.12) 0%, transparent 70%),
              radial-gradient(55% 50% at 88% 12%, rgba(var(--ambient-r), var(--ambient-g), var(--ambient-b), 0.14) 0%, transparent 72%),
              radial-gradient(50% 40% at 50% 100%, rgba(var(--ambient-r), var(--ambient-g), var(--ambient-b), 0.07) 0%, transparent 70%)
            `,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 md:left-[280px] z-0 opacity-[0.03]"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.8) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* Mobile floating header — transparent wrapper, frosted glass pills */}
        <div className="md:hidden sticky top-0 left-0 right-0 z-50 flex items-center justify-between px-4 pt-3 pb-2 bg-transparent pointer-events-none">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-full min-w-0 cursor-pointer transition-all hover:bg-white/[0.12]"
            style={{
              background: "rgba(255,255,255,0.08)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              border: "1px solid rgba(255,255,255,0.14)",
              boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
            }}
          >
            <BrandLogo size={24} spin={false} />
            <span
              className="font-bold tracking-[0.15em] text-white uppercase truncate"
              style={{ fontSize: 13, fontFamily: "'Outfit', sans-serif" }}
            >
              MUSICK
            </span>
          </button>

          <div
            className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-full"
            style={{
              background: "rgba(255,255,255,0.08)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              border: "1px solid rgba(255,255,255,0.14)",
              boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setDownloadsInitialTab("offline");
                setShowDownloadsModal(true);
              }}
              aria-label="Downloads & Import"
              title="Downloads & Import"
              className="p-2 rounded-full hover:bg-white/10 text-white/85 cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRefreshRecommendations}
              aria-label="Refresh Recommendations"
              title="Refresh"
              className="p-2 rounded-full hover:bg-white/10 text-white/85 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        {/* Desktop Top Bar — transparent with frosted floating pills */}
        <header className="hidden md:flex items-center justify-between px-8 py-3.5 relative z-20 bg-transparent">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate("/onboarding")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] backdrop-blur-xl text-white/90 border border-white/[0.14] transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1DB954]" />
              Edit Artists
            </button>
            <button
              type="button"
              onClick={() => {
                setDownloadsInitialTab("offline");
                setShowDownloadsModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] backdrop-blur-xl text-white/90 border border-white/[0.14] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#1DB954]" />
              Downloads &amp; Import
            </button>
            <button
              type="button"
              onClick={handleRefreshRecommendations}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] backdrop-blur-xl text-white/90 border border-white/[0.14] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate("/settings?sheet=avatar")}
            title="Edit animated avatar & settings"
            className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] backdrop-blur-xl border border-white/[0.14] transition-colors cursor-pointer"
          >
            <UserAvatar
              name={displayName}
              avatarId={avatarId}
              customAvatarUrl={avatarUrl}
              size={26}
            />
            <span className="text-xs font-semibold text-white">
              {displayName}
            </span>
          </button>
        </header>

        {/* Scrollable content */}
        <div
          className={`relative z-10 flex-1 overflow-y-auto overflow-x-hidden hide-scrollbar ${
            currentSong
              ? compactPlayer
                ? "pb-36 md:pb-28"
                : "pb-44 md:pb-32"
              : "pb-24 md:pb-12"
          }`}
        >
          <div className="px-4 sm:px-5 md:px-8 py-5 md:py-8 max-w-7xl mx-auto min-h-full">
            <Outlet />
          </div>
        </div>

        {/* Floating Bottom Player */}
        {!isSongDetailPage && (
          <div className="fixed bottom-[calc(max(12px,env(safe-area-inset-bottom,12px))+70px)] md:bottom-5 left-3 right-3 md:left-[296px] md:right-5 z-[60] pointer-events-none">
            <div className="pointer-events-auto">
              <BottomPlayer />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Instagram-style Floating Capsule Bottom Navigation */}
      <BottomNavBar
        onOpenDownloads={() => {
          setDownloadsInitialTab("offline");
          setShowDownloadsModal(true);
        }}
      />

      {showDownloadsModal && (
        <Suspense fallback={null}>
          <DownloadsHubModal
            isOpen={showDownloadsModal}
            initialTab={downloadsInitialTab}
            onClose={() => setShowDownloadsModal(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
