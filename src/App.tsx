import { useEffect, useState, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { MainLayout } from "./layouts/MainLayout";
import { useAuth } from "./hooks/useAuth";
import { AudioProvider } from "./components/AudioProvider";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { SkeletonLoader } from "./components/SkeletonLoader";
import { GUEST_MODE_KEY } from "./utils/authErrors";
import { fetchUserSeedArtists } from "./services/musicEngine";

// Route-level code splitting
const Home = lazy(() => import("./pages/Home").then((m) => ({ default: m.Home })));
const Search = lazy(() => import("./pages/Search").then((m) => ({ default: m.Search })));
const Library = lazy(() => import("./pages/Library").then((m) => ({ default: m.Library })));
const LikedSongs = lazy(() => import("./pages/LikedSongs").then((m) => ({ default: m.LikedSongs })));
const PlaylistDetail = lazy(() => import("./pages/PlaylistDetail").then((m) => ({ default: m.PlaylistDetail })));
const SongDetail = lazy(() => import("./pages/SongDetail").then((m) => ({ default: m.SongDetail })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Login = lazy(() => import("./pages/Login").then((m) => ({ default: m.Login })));
const Signup = lazy(() => import("./pages/Signup").then((m) => ({ default: m.Signup })));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword").then((m) => ({ default: m.ForgotPassword })));
const Onboarding = lazy(() => import("./pages/Onboarding").then((m) => ({ default: m.Onboarding })));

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

const AuthSkeleton = () => (
  <div className="min-h-screen w-screen flex items-center justify-center bg-[#121212] px-4">
    <div className="w-full max-w-md flex flex-col gap-4">
      <div className="h-12 w-40 mx-auto rounded-xl skeleton" />
      <div className="h-80 rounded-2xl skeleton" />
    </div>
  </div>
);

function AppInner() {
  const { user } = useAuth();
  const location = useLocation();
  const [isGuest, setIsGuest] = useState<boolean>(() => {
    try {
      return (
        !!sessionStorage.getItem(GUEST_MODE_KEY) ||
        !!localStorage.getItem(GUEST_MODE_KEY) ||
        true // Anonymous/instant discovery enabled by default
      );
    } catch {
      return true;
    }
  });

  const [needsOnboarding, setNeedsOnboarding] = useState(false);

  useEffect(() => {
    const syncGuest = () => {
      try {
        setIsGuest(!!sessionStorage.getItem(GUEST_MODE_KEY) || !!localStorage.getItem(GUEST_MODE_KEY));
      } catch {
        setIsGuest(true);
      }
    };
    window.addEventListener("storage", syncGuest);
    window.addEventListener("guest-mode-changed", syncGuest);
    return () => {
      window.removeEventListener("storage", syncGuest);
      window.removeEventListener("guest-mode-changed", syncGuest);
    };
  }, []);

  // Check user_seed_artists count (< 3 -> /onboarding)
  useEffect(() => {
    let cancelled = false;
    const checkSeeds = async () => {
      try {
        const seeds = await fetchUserSeedArtists(user?.id);
        if (cancelled) return;
        const completedFlag = user?.id
          ? localStorage.getItem(`musick-onboarding-completed-${user.id}`) === "true"
          : false;
        setNeedsOnboarding(seeds.length < 3 && !completedFlag);
      } catch {
        if (!cancelled) setNeedsOnboarding(false);
      }
    };
    checkSeeds();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const canAccess = !!user || isGuest;
  const isAuthPage =
    location.pathname === "/login" ||
    location.pathname === "/signup" ||
    location.pathname === "/forgot-password";

  if (needsOnboarding && canAccess && !isAuthPage && location.pathname !== "/onboarding") {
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
        {/* Auth routes */}
        <Route
          path="/login"
          element={
            <Suspense fallback={<AuthSkeleton />}>
              <Login />
            </Suspense>
          }
        />
        <Route
          path="/signup"
          element={
            <Suspense fallback={<AuthSkeleton />}>
              <Signup />
            </Suspense>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <Suspense fallback={<AuthSkeleton />}>
              <ForgotPassword />
            </Suspense>
          }
        />

        {/* Onboarding route */}
        <Route
          path="/onboarding"
          element={
            <Suspense fallback={<AuthSkeleton />}>
              <Onboarding onComplete={() => setNeedsOnboarding(false)} />
            </Suspense>
          }
        />

        {/* Main app */}
        {canAccess ? (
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
            <Route path="home" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : (
          <Route path="*" element={<Navigate to="/login" replace />} />
        )}
      </Routes>
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <BrowserRouter>
            <AppInner />
          </BrowserRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
