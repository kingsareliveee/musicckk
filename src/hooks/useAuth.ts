import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useLibraryStore } from '../store/useLibraryStore';
import toast from 'react-hot-toast';
import type { User } from '@supabase/supabase-js';

const SIGNED_OUT_FLAG = 'musick-explicit-signout';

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

let globalUser: User | null = readCachedAuthUser();
let globalLoading = false;
let lastProcessedUserId = '';
let anonAttempted = false;
const listeners = new Set<(user: User | null, loading: boolean, event?: string) => void>();
let globalSubscription: { unsubscribe: () => void } | null = null;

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

    if (error && !error.message.includes('does not exist')) {
      console.error('[useAuth] profile upsert failed:', error.message);
    }
  } catch (err) {
    console.error('[useAuth] profile upsert exception:', err);
  }
};

const tryAnonymousSignIn = async (setUser: (user: User | null) => void) => {
  if (anonAttempted) return;
  try {
    if (sessionStorage.getItem(SIGNED_OUT_FLAG) === '1') return;
  } catch {}
  anonAttempted = true;

  try {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (!error && data?.user) {
      globalUser = data.user;
      setUser(globalUser);
      listeners.forEach((l) => l(globalUser, false, 'SIGNED_IN'));
    }
  } catch {
    // Anonymous auth may be disabled or proxy unreachable; guest mode still works
  }
};

const initGlobalAuthListener = (setUser: (user: User | null) => void, clearStore: () => void) => {
  if (globalSubscription) return;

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
    } else {
      try {
        sessionStorage.removeItem(SIGNED_OUT_FLAG);
      } catch {}
    }

    listeners.forEach((l) => l(globalUser, globalLoading, event));
  });

  globalSubscription = subscription;

  supabase.auth
    .getSession()
    .then(async ({ data: { session } }) => {
      const nextUser = session?.user ?? null;
      if (nextUser) {
        if (nextUser.id !== globalUser?.id) {
          globalUser = nextUser;
          setUser(globalUser);
        }
      } else {
        await tryAnonymousSignIn(setUser);
      }
      globalLoading = false;
      listeners.forEach((l) => l(globalUser, globalLoading, 'INITIAL_SESSION'));
    })
    .catch(() => {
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
      try {
        sessionStorage.setItem(SIGNED_OUT_FLAG, '1');
      } catch {}
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success('Logged out successfully');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to logout';
      toast.error(message);
    }
  };

  const upgradeAnonymousAccount = async (
    email: string,
    password: string,
    fullName?: string
  ) => {
    const { data, error } = await supabase.auth.updateUser({
      email,
      password,
      data: fullName ? { full_name: fullName } : undefined,
    });
    if (error) throw error;
    if (data?.user) {
      globalUser = data.user;
      setUser(data.user);
    }
    return data;
  };

  const activeUser = storeUser ?? globalUser;
  const isAnonymous = !!(activeUser as (User & { is_anonymous?: boolean }) | null)?.is_anonymous;

  return { user: activeUser, isAnonymous, loading, logout, upgradeAnonymousAccount };
};
