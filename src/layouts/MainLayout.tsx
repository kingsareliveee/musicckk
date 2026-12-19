import React, { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, ShieldCheck, UserPlus, Sparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { Sidebar } from "../components/Sidebar";
import { BottomPlayer } from "../components/BottomPlayer";
import { BottomNavBar } from "../components/BottomNavBar";
import { MobileProfile } from "../components/MobileProfile";
import { useAuth } from "../hooks/useAuth";

export const MainLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isAnonymous, upgradeAnonymousAccount } = useAuth();

  const isSongDetailPage = location.pathname.startsWith("/song/");
  const [refreshing, setRefreshing] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeForm, setUpgradeForm] = useState({ fullName: "", email: "", password: "" });
  const [upgrading, setUpgrading] = useState(false);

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

  const handleUpgradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upgradeForm.email || upgradeForm.password.length < 6) {
      toast.error("Enter a valid email and password (6+ characters)");
      return;
    }
    setUpgrading(true);
    try {
      await upgradeAnonymousAccount(
        upgradeForm.email,
        upgradeForm.password,
        upgradeForm.fullName
      );
      toast.success("Account saved! Check your email to confirm.");
      setShowUpgradeModal(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to upgrade account");
    } finally {
      setUpgrading(false);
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
        {/* Atmospheric dynamic ambient backdrop */}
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
            backgroundImage: "radial-gradient(rgba(255,255,255,0.8) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* Mobile sticky header */}
        <div
          className="md:hidden sticky top-0 left-0 right-0 z-50 flex items-center justify-between px-5 py-4"
          style={{
            background: "rgba(18,18,18,0.92)",
            backdropFilter: "blur(24px)",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <svg width="24" height="24" viewBox="0 0 48 48" fill="none">
              <circle cx="24" cy="24" r="22" stroke="rgba(255,255,255,0.20)" strokeWidth="1.5" />
              <circle cx="24" cy="24" r="14" stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
              <circle cx="24" cy="24" r="4" fill="var(--accent)" />
            </svg>
            <span
              className="font-bold tracking-[0.15em] text-white uppercase"
              style={{ fontSize: 15, fontFamily: "'Outfit', sans-serif" }}
            >
              MUSICK
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshRecommendations}
              aria-label="Refresh Recommendations"
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-white/75"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <MobileProfile />
          </div>
        </div>

        {/* Desktop Top Bar */}
        <header className="hidden md:flex items-center justify-between px-8 py-3.5 relative z-20 border-b border-white/[0.06] bg-[#121212]/70 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate("/onboarding")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#181818] hover:bg-white/10 text-white/80 border border-white/10 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1DB954]" />
              Edit Taste Profile
            </button>
            <button
              type="button"
              onClick={handleRefreshRecommendations}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#181818] hover:bg-white/10 text-white/80 border border-white/10 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh Recommendations
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {!user || isAnonymous ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white/5 text-white/70 border border-white/10">
                  {isAnonymous ? "Guest Session (Saved)" : "Guest Mode"}
                </span>
                {isAnonymous ? (
                  <button
                    type="button"
                    onClick={() => setShowUpgradeModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#1DB954] text-black hover:scale-[1.02] transition-transform cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Save Account
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate("/login")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#1DB954] text-black hover:scale-[1.02] transition-transform cursor-pointer"
                  >
                    Sign In
                  </button>
                )}
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#181818] text-white/85 border border-white/10">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1DB954]" />
                {user.user_metadata?.full_name || user.email || "Signed In"}
              </span>
            )}
          </div>
        </header>

        {/* Scrollable content */}
        <div className="relative z-10 flex-1 overflow-y-auto hide-scrollbar pb-40 md:pb-32">
          <div className="px-5 md:px-8 py-6 md:py-8 max-w-7xl mx-auto min-h-full">
            <Outlet />
          </div>
        </div>

        {/* Floating Bottom Player */}
        {!isSongDetailPage && (
          <div className="fixed bottom-[72px] md:bottom-5 left-3 right-3 md:left-[296px] md:right-5 z-[60] pointer-events-none">
            <div className="pointer-events-auto">
              <BottomPlayer />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <BottomNavBar />

      {/* Upgrade Anonymous Account Modal */}
      {showUpgradeModal && (
        <div
          className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowUpgradeModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#181818] border border-white/10 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-white">Save Your Account</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowUpgradeModal(false)}
                className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-white/65 mb-4">
              Link an email & password to keep your seed artists, liked songs, and playlists across devices.
            </p>
            <form onSubmit={handleUpgradeSubmit} className="space-y-3">
              <input
                type="text"
                placeholder="Display name"
                value={upgradeForm.fullName}
                onChange={(e) => setUpgradeForm((f) => ({ ...f, fullName: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-[#1DB954]"
              />
              <input
                type="email"
                required
                placeholder="Email address"
                value={upgradeForm.email}
                onChange={(e) => setUpgradeForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-[#1DB954]"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password (6+ characters)"
                value={upgradeForm.password}
                onChange={(e) => setUpgradeForm((f) => ({ ...f, password: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-[#1DB954]"
              />
              <button
                type="submit"
                disabled={upgrading}
                className="w-full py-2.5 rounded-full bg-[#1DB954] text-black text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {upgrading ? "Saving..." : "Upgrade Account"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
