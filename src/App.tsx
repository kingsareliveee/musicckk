import { useEffect, useState, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { MainLayout } from "./layouts/MainLayout";
import { useAuth } from "./hooks/useAuth";
import { AudioProvider } from "./components/AudioProvider";
import { ThemeProvider } from "./contexts/ThemeContext";
import { supabase } from "./lib/supabase";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { SkeletonLoader } from "./components/SkeletonLoader";
import { GUEST_MODE_KEY } from "./utils/authErrors";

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
const OnboardingTastePicker = lazy(() =>
  import("./pages/OnboardingTastePicker").then((m) => ({ default: m.OnboardingTastePicker }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 30 * 60 * 1000, // 30 minutes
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
  <div className="min-h-screen w-screen flex items-center justify-center bg-[#000000] px-4">
    <div className="w-full max-w-md flex flex-col gap-4">
      <div className="h-12 w-40 mx-auto rounded-xl skeleton" />
      <div className="h-80 rounded-2xl skeleton" />
    </div>
  </div>
);

function AppInner() {
  const { user } = useAuth();
  const [isGuest, setIsGuest] = useState<boolean>(() => {
    try {
      return !!sessionStorage.getItem(GUEST_MODE_KEY) || !!localStorage.getItem(GUEST_MODE_KEY);
    } catch {
      return false;
    }
  });

  const [needsOnboarding, setNeedsOnboarding] = useState(false);

  // Sync guest state whenever sessionStorage/localStorage or custom event changes
  useEffect(() => {
    const syncGuest = () => {
      try {
        setIsGuest(!!sessionStorage.getItem(GUEST_MODE_KEY) || !!localStorage.getItem(GUEST_MODE_KEY));
      } catch {
        setIsGuest(false);
      }
    };
    window.addEventListener("storage", syncGuest);
    window.addEventListener("guest-mode-changed", syncGuest);
    return () => {
      window.removeEventListener("storage", syncGuest);
      window.removeEventListener("guest-mode-changed", syncGuest);
    };
  }, []);

  // When user logs in, clear guest mode
  useEffect(() => {
    if (user) {
      try {
        sessionStorage.removeItem(GUEST_MODE_KEY);
        localStorage.removeItem(GUEST_MODE_KEY);
      } catch {}
      setIsGuest(false);
    }
  }, [user]);

  // Check onboarding status in background without blocking first render
  useEffect(() => {
    if (!user) {
      setNeedsOnboarding(false);
      return;
    }

    let cancelled = false;
    const checkPreferences = async () => {
      try {
        const isLocallyCompleted = localStorage.getItem(`musick-onboarding-completed-${user.id}`);
        if (isLocallyCompleted === "true" || user.user_metadata?.onboarding_completed) {
          if (!cancelled) setNeedsOnboarding(false);
          return;
        }

        const { data: profile } = await supabase
          .from("profiles")
          .select("onboarding_completed")
          .eq("id", user.id)
          .single();

        if (profile?.onboarding_completed) {
          try {
            localStorage.setItem(`musick-onboarding-completed-${user.id}`, "true");
          } catch {}
          if (!cancelled) setNeedsOnboarding(false);
          return;
        }

        const { data } = await supabase
          .from("artist_preferences")
          .select("id")
          .eq("user_id", user.id)
          .limit(1);

        if (data && data.length > 0) {
          try {
            localStorage.setItem(`musick-onboarding-completed-${user.id}`, "true");
          } catch {}
          if (!cancelled) setNeedsOnboarding(false);
        } else if (!cancelled) {
          setNeedsOnboarding(true);
        }
      } catch (err) {
        console.error("Failed to check onboarding state:", err);
        if (!cancelled) setNeedsOnboarding(false);
      }
    };

    checkPreferences();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const canAccess = !!user || isGuest;

  return (
    <>
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: "#141414",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            fontSize: "14px",
            fontFamily: "'Inter', sans-serif",
          },
          duration: 3000,
        }}
      />

      {needsOnboarding && user && (
        <Suspense fallback={<AuthSkeleton />}>
          <OnboardingTastePicker onComplete={() => setNeedsOnboarding(false)} />
        </Suspense>
      )}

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

        {/* Main app — accessible immediately by authed users OR guests */}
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
