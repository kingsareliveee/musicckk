import { useEffect, useState, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { Toaster } from "react-hot-toast";
import { MainLayout } from "./layouts/MainLayout";
import { AudioProvider } from "./components/AudioProvider";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { SkeletonLoader } from "./components/SkeletonLoader";
import { getLocalProfile, PROFILE_CHANGED_EVENT } from "./lib/localProfile";
import { getLocalSeedArtists } from "./services/musicEngine";
import { useAuth } from "./hooks/useAuth";
import { useSettingsStore } from "./store/useSettingsStore";
import { pruneExpiredApiCache } from "./utils/storage";

// Prune expired 24-hour API cache entries cleanly on boot
pruneExpiredApiCache();

// Route-level code splitting
const Home = lazy(() => import("./pages/Home").then((m) => ({ default: m.Home })));
const Search = lazy(() => import("./pages/Search").then((m) => ({ default: m.Search })));
const Library = lazy(() => import("./pages/Library").then((m) => ({ default: m.Library })));
const LikedSongs = lazy(() => import("./pages/LikedSongs").then((m) => ({ default: m.LikedSongs })));
const PlaylistDetail = lazy(() => import("./pages/PlaylistDetail").then((m) => ({ default: m.PlaylistDetail })));
const SongDetail = lazy(() => import("./pages/SongDetail").then((m) => ({ default: m.SongDetail })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Onboarding = lazy(() => import("./pages/Onboarding").then((m) => ({ default: m.Onboarding })));
const SpotifyPlaylists = lazy(() =>
  import("./pages/SpotifyPlaylists").then((m) => ({ default: m.SpotifyPlaylists }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const PageSkeleton = () => (
  <div className="flex flex-col gap-8 py-4">
    <div className="h-44 rounded-3xl skeleton" />
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
      <SkeletonLoader variant="card" count={5} />
    </div>
  </div>
);

const OnboardingSkeleton = () => (
  <div className="min-h-screen w-screen flex items-center justify-center bg-[#121212] px-4">
    <div className="w-full max-w-md flex flex-col gap-4">
      <div className="h-12 w-40 mx-auto rounded-xl skeleton" />
      <div className="h-80 rounded-2xl skeleton" />
    </div>
  </div>
);

function checkNeedsOnboarding(): boolean {
  const profile = getLocalProfile();
  const seeds = getLocalSeedArtists();
  return !profile?.firstName || seeds.length < 3;
}

function AppInner() {
  useAuth();
  const location = useLocation();
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(() => checkNeedsOnboarding());

  useEffect(() => {
    const sync = () => setNeedsOnboarding(checkNeedsOnboarding());
    window.addEventListener("storage", sync);
    window.addEventListener(PROFILE_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(PROFILE_CHANGED_EVENT, sync);
    };
  }, []);

  if (needsOnboarding && location.pathname !== "/onboarding") {
    return <Navigate to="/onboarding" replace />;
  }

  return (
    <>
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: "#181818",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: "12px",
            fontSize: "14px",
            fontFamily: "'Inter', sans-serif",
          },
          duration: 3000,
        }}
      />

      <Routes>
        <Route
          path="/onboarding"
          element={
            <Suspense fallback={<OnboardingSkeleton />}>
              <Onboarding onComplete={() => setNeedsOnboarding(false)} />
            </Suspense>
          }
        />

        <Route
          path="/"
          element={
            <AudioProvider>
              <MainLayout />
            </AudioProvider>
          }
        >
          <Route
            index
            element={
              <Suspense fallback={<PageSkeleton />}>
                <Home />
              </Suspense>
            }
          />
          <Route
            path="search"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <Search />
              </Suspense>
            }
          />
          <Route
            path="library"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <Library />
              </Suspense>
            }
          />
          <Route
            path="library/liked"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <LikedSongs />
              </Suspense>
            }
          />
          <Route
            path="playlist/:id"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <PlaylistDetail />
              </Suspense>
            }
          />
          <Route
            path="song/:videoId"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SongDetail />
              </Suspense>
            }
          />
          <Route
            path="settings"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <Settings />
              </Suspense>
            }
          />
          <Route
            path="spotify-playlists"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SpotifyPlaylists />
              </Suspense>
            }
          />
          <Route path="home" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}

function App() {
  const animations = useSettingsStore((s) => s.animations);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", !animations);
  }, [animations]);

  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion={animations ? "user" : "always"}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <BrowserRouter>
              <AppInner />
            </BrowserRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
