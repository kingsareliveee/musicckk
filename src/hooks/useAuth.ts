import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useLibraryStore } from '../store/useLibraryStore';
import toast from 'react-hot-toast';
import type { User } from '@supabase/supabase-js';

/**
 * Synchronously read cached Supabase session user from localStorage so first
 * render is never blocked waiting on a network token-refresh round trip.
 */
function readCachedAuthUser(): User | null {
  if (typeof window === 'undefined') return null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const candidate = parsed?.user || parsed?.currentSession?.user || null;
        if (candidate && candidate.id) {
          return candidate as User;
        }
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return null;
}

// Module-level state for single subscription
let globalUser: User | null = readCachedAuthUser();
// Never block first render on auth token refresh
let globalLoading = false;
let lastProcessedUserId = '';
const listeners = new Set<(user: User | null, loading: boolean, event?: string) => void>();
let globalSubscription: { unsubscribe: () => void } | null = null;

// Hydrate store immediately if cached user exists
if (globalUser && !useLibraryStore.getState().user) {
  useLibraryStore.getState().setUser(globalUser);
}

const handleProfileUpsert = async (authUser: User) => {
  try {
    const { error } = await supabase
      .from('profiles')
      .upsert(
        {
          id: authUser.id,
          avatar_url: authUser.user_metadata?.avatar_url,
        },
        { onConflict: 'id' }
      );

    if (error) {
      console.error('[useAuth] profile upsert failed:', error.message);
    }
  } catch (err) {
    console.error('[useAuth] profile upsert exception:', err);
  }
};

const initGlobalAuthListener = (setUser: (user: User | null) => void, clearStore: () => void) => {
  if (globalSubscription) return;

  // 1. Subscribe to auth events first
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    globalUser = session?.user ?? null;
    globalLoading = false;
    setUser(globalUser);

    if (!globalUser) {
      clearStore();
      if (event === 'SIGNED_OUT') {
        lastProcessedUserId = '';
      }
    }

    listeners.forEach((l) => l(globalUser, globalLoading, event));
  });

  globalSubscription = subscription;

  // 2. Refresh/verify session in the background without blocking initial paint
  supabase.auth
    .getSession()
    .then(({ data: { session } }) => {
      const nextUser = session?.user ?? null;
      if (nextUser?.id !== globalUser?.id) {
        globalUser = nextUser;
        setUser(globalUser);
        if (!globalUser) clearStore();
      }
      globalLoading = false;
      listeners.forEach((l) => l(globalUser, globalLoading, 'INITIAL_SESSION'));
    })
    .catch(() => {
      // Keep cached session / allow guest usage when offline or proxy unreachable
      globalLoading = false;
      listeners.forEach((l) => l(globalUser, globalLoading, 'INITIAL_SESSION'));
    });
};

export const useAuth = () => {
  const storeUser = useLibraryStore((state) => state.user);
  const setUser = useLibraryStore((state) => state.setUser);
  const clearStore = useLibraryStore((state) => state.clearStore);
  const [loading, setLoading] = useState(globalLoading);
  const lastProcessedRef = useRef(lastProcessedUserId);

  useEffect(() => {
    lastProcessedRef.current = lastProcessedUserId;

    const listener = (u: User | null, l: boolean, event?: string) => {
      setLoading(l);
      if (u) {
        if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
          if (lastProcessedRef.current !== u.id) {
            lastProcessedRef.current = u.id;
            lastProcessedUserId = u.id;
            handleProfileUpsert(u);
          }
        }
      } else {
        lastProcessedRef.current = '';
      }
    };
    listeners.add(listener);

    initGlobalAuthListener(setUser, clearStore);

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && globalSubscription) {
        globalSubscription.unsubscribe();
        globalSubscription = null;
      }
    };
  }, [setUser, clearStore]);

  const logout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success('Logged out successfully');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to logout';
      toast.error(message);
    }
  };

  return { user: storeUser ?? globalUser, loading, logout };
};
