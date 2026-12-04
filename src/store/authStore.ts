import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, clearPersistedAuthStorage } from '@/lib/supabase';
import { repository } from '@/database';
import { useAppStore } from './appStore';
import { useAccountStore } from './accountStore';
import { useCategoryStore } from './categoryStore';
import { useTransactionStore } from './transactionStore';
import { useFriendStore } from './friendStore';
import { useSplitStore } from './splitStore';

interface AuthState {
  // Auth state
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isInitialized: boolean;
  isAuthenticated: boolean;
  intendedDestination: string | null;
  authEpoch: number;

  // Actions
  setIntendedDestination: (path: string | null) => void;
  initAuth: () => Promise<void>;
  signInWithPassword: (credentials: { email: string; password: string }) => Promise<{
    user: User | null;
    session: Session | null;
    error: Error | null;
  }>;
  signUp: (credentials: { email: string; password: string; fullName: string }) => Promise<{
    user: User | null;
    session: Session | null;
    error: Error | null;
  }>;
  signOut: () => Promise<{ error: Error | null }>;
  cleanup: () => void;
}

let authSubscription: { unsubscribe: () => void } | null = null;

const syncProfileForUser = (user: User) => {
  const currentProfile = useAppStore.getState().userProfile;
  const existingValidName =
    currentProfile.id === user.id &&
    (currentProfile.fullName && currentProfile.fullName !== 'User'
      ? currentProfile.fullName
      : currentProfile.name && currentProfile.name !== 'User'
      ? currentProfile.name
      : '');

  const metaName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    existingValidName ||
    user.email?.split('@')[0] ||
    '';
  const metaPhone = user.user_metadata?.phone || currentProfile.phone || '';
  const metaAvatar = user.user_metadata?.avatar_url || currentProfile.avatarUri || null;

  useAppStore.getState().setUserProfile({
    id: user.id,
    email: user.email || currentProfile.email || '',
    name: metaName,
    fullName: metaName,
    phone: metaPhone,
    avatarUri: metaAvatar,
  });
};

const hydrateStoresForUser = (user: User) => {
  repository.setActiveOwnerId(user.id);
  repository.claimLegacyLocalDataForUser(user.id);
  repository.seedDefaultCategories();

  useAppStore.getState().loadSettings();
  useAccountStore.getState().loadAccounts();
  useCategoryStore.getState().loadCategories();
  useTransactionStore.getState().loadTransactions();
  useFriendStore.getState().loadFriends();
  useSplitStore.getState().loadSplitExpenses();

  syncProfileForUser(user);
};

const clearStoresOnSignOut = () => {
  repository.setActiveOwnerId(null);
  useAppStore.getState().resetForSignOut();
  useAccountStore.getState().reset();
  useCategoryStore.getState().reset();
  useTransactionStore.getState().reset();
  useFriendStore.getState().reset();
  useSplitStore.getState().reset();
};

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  isLoading: false,
  isInitialized: false,
  isAuthenticated: false,
  intendedDestination: null,
  authEpoch: 0,

  setIntendedDestination: (path) => set({ intendedDestination: path }),

  initAuth: async () => {
    const startEpoch = get().authEpoch;
    try {
      set({ isLoading: true });

      // 1. Fetch current persisted session
      const { data, error } = await supabase.auth.getSession();
      if (get().authEpoch !== startEpoch) return;

      if (error) {
        console.warn('[Spendz Auth] Error retrieving session:', error.message);
      }

      const session = data?.session ?? null;
      const user = session?.user ?? null;

      if (user && session) {
        if (__DEV__) {
          console.log('[Spendz Auth] Restored persisted session for user ID:', user.id);
        }
        hydrateStoresForUser(user);
        set({
          session,
          user,
          isAuthenticated: true,
          isInitialized: true,
          isLoading: false,
        });
      } else {
        if (__DEV__) {
          console.log('[Spendz Auth] No persisted session found; confirmed signed-out state.');
        }
        clearStoresOnSignOut();
        set({
          session: null,
          user: null,
          isAuthenticated: false,
          isInitialized: true,
          isLoading: false,
        });
      }

      // 2. Set up reactive auth state change listener once
      if (!authSubscription) {
        const { data: listenerData } = supabase.auth.onAuthStateChange(async (event, newSession) => {
          if (__DEV__) {
            console.log('[Spendz Auth] onAuthStateChange event:', event, 'user ID:', newSession?.user?.id ?? 'none');
          }

          if (event === 'SIGNED_OUT' || !newSession?.user) {
            clearStoresOnSignOut();
            set((state) => ({
              session: null,
              user: null,
              isAuthenticated: false,
              isLoading: false,
              authEpoch: state.authEpoch + 1,
            }));
            return;
          }

          const newUser = newSession.user;
          const prevUserId = get().user?.id;
          if (prevUserId !== newUser.id || repository.getActiveOwnerId() !== newUser.id) {
            hydrateStoresForUser(newUser);
          } else {
            syncProfileForUser(newUser);
          }

          set({
            session: newSession,
            user: newUser,
            isAuthenticated: true,
            isLoading: false,
          });
        });
        authSubscription = listenerData.subscription;
      }
    } catch (e: any) {
      console.warn('[Spendz Auth] Init failed gracefully:', e);
      clearStoresOnSignOut();
      set({
        session: null,
        user: null,
        isAuthenticated: false,
        isInitialized: true,
        isLoading: false,
      });
    }
  },

  signInWithPassword: async ({ email, password }) => {
    const attemptEpoch = get().authEpoch + 1;
    set({ authEpoch: attemptEpoch, isLoading: true });
    try {
      const trimmedEmail = email.trim();
      if (__DEV__) {
        console.log('[Spendz Auth] Executing signInWithPassword for:', trimmedEmail);
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (get().authEpoch !== attemptEpoch) {
        return { user: null, session: null, error: new Error('Sign-in superseded by a newer auth request.') };
      }

      if (error) {
        if (__DEV__) {
          console.warn('[Spendz Auth] signInWithPassword failed:', error.message);
        }
        set({ isLoading: false });
        return { user: null, session: null, error: error as Error };
      }

      const session = data?.session;
      const user = data?.user;

      if (!session || !user) {
        const noSessionErr = new Error('Sign-in did not return an active session.');
        set({ isLoading: false });
        return { user: null, session: null, error: noSessionErr };
      }

      // Security verification: returned user ID must match active session user ID
      if (user.id !== session.user.id) {
        const mismatchErr = new Error('Security verification failed: user ID does not match session user ID.');
        console.error('[Spendz Auth] Critical: returned user ID mismatch with session user ID!');
        set({ isLoading: false });
        return { user: null, session: null, error: mismatchErr };
      }

      if (__DEV__) {
        console.log('[Spendz Auth] Successfully authenticated user ID:', user.id);
      }

      // Hydrate account-scoped stores for the newly authenticated user
      hydrateStoresForUser(user);

      set({
        session,
        user,
        isAuthenticated: true,
        isLoading: false,
      });

      return { user, session, error: null };
    } catch (e: any) {
      console.error('[Spendz Auth] Unexpected error in signInWithPassword:', e);
      set({ isLoading: false });
      return { user: null, session: null, error: e as Error };
    }
  },

  signUp: async ({ email, password, fullName }) => {
    const attemptEpoch = get().authEpoch + 1;
    set({ authEpoch: attemptEpoch, isLoading: true });
    try {
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim();

      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            full_name: trimmedName,
            name: trimmedName,
          },
        },
      });

      if (get().authEpoch !== attemptEpoch) {
        return { user: null, session: null, error: new Error('Sign-up superseded by a newer auth request.') };
      }

      if (error) {
        set({ isLoading: false });
        return { user: null, session: null, error: error as Error };
      }

      const session = data?.session ?? null;
      const user = data?.user ?? null;

      if (session && user) {
        hydrateStoresForUser(user);
        useAppStore.getState().setUserProfile({
          id: user.id,
          email: user.email || trimmedEmail,
          name: trimmedName,
          fullName: trimmedName,
        });
        set({
          session,
          user,
          isAuthenticated: true,
          isLoading: false,
        });
      } else {
        set({ isLoading: false });
      }

      return { user, session, error: null };
    } catch (e: any) {
      set({ isLoading: false });
      return { user: null, session: null, error: e as Error };
    }
  },

  signOut: async () => {
    const nextEpoch = get().authEpoch + 1;
    set({ authEpoch: nextEpoch, isLoading: true });
    try {
      const currentUserId = get().user?.id;
      if (__DEV__) {
        console.log('[Spendz Auth] Signing out user ID:', currentUserId ?? 'unknown');
      }

      // 1. Clear in-memory stores & switch repository to signed-out scope (preserves user's SQLite rows)
      clearStoresOnSignOut();

      // 3. Perform Supabase sign out
      let signOutError: Error | null = null;
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          console.warn('[Spendz Auth] Global sign out returned error, falling back to local sign out:', error.message);
          signOutError = error as Error;
          await supabase.auth.signOut({ scope: 'local' });
        }
      } catch (err: any) {
        console.warn('[Spendz Auth] Exception during global sign out, falling back to local sign out:', err);
        signOutError = err as Error;
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {}
      }

      // 4. Force-purge persisted auth tokens to prevent stale revival
      await clearPersistedAuthStorage();

      // 5. Update auth store state
      set({
        session: null,
        user: null,
        isAuthenticated: false,
        isLoading: false,
        intendedDestination: null,
      });

      return { error: signOutError };
    } catch (e: any) {
      console.error('[Spendz Auth] Error in signOut:', e);
      await clearPersistedAuthStorage();
      set({
        session: null,
        user: null,
        isAuthenticated: false,
        isLoading: false,
        intendedDestination: null,
      });
      return { error: e as Error };
    }
  },

  cleanup: () => {
    if (authSubscription) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }
  },
}));
