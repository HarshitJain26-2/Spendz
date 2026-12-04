import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

// Default Supabase project endpoints for Spendz
const DEFAULT_SUPABASE_URL = 'https://oejopcmlhrzxnzrrircz.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_ftFMDAHuYN3jdbKjIdssYQ_7V_nXgeS';

// Resolve credentials prioritizing environment variables, app.json extra, and project defaults
const resolvedUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  Constants.expoConfig?.extra?.supabaseUrl ||
  (Constants as any).manifest?.extra?.supabaseUrl ||
  DEFAULT_SUPABASE_URL;

const resolvedAnonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  Constants.expoConfig?.extra?.supabaseAnonKey ||
  (Constants as any).manifest?.extra?.supabaseAnonKey ||
  DEFAULT_SUPABASE_ANON_KEY;

export const supabaseUrl = resolvedUrl;
export const supabaseAnonKey = resolvedAnonKey;

/**
 * Checks if Supabase credentials have been properly configured by the developer.
 */
export const isSupabaseConfigured = (): boolean => {
  return (
    !!supabaseUrl &&
    !!supabaseAnonKey &&
    !supabaseUrl.includes('placeholder') &&
    !supabaseUrl.includes('your-project') &&
    !supabaseAnonKey.includes('dummy_anon_key')
  );
};

const SECURE_STORE_CHUNK_SIZE = 1800;
const CHUNK_PREFIX = '__spendz_chunked__:';

/**
 * Supported storage adapter for Supabase Auth persistence across platforms:
 * - Web: window.localStorage
 * - Native (Android / iOS): expo-secure-store with transparent >2KB chunking
 */
const CustomStorageAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage.getItem(key);
        }
        return null;
      }
      const raw = await SecureStore.getItemAsync(key);
      if (!raw) return null;
      if (raw.startsWith(CHUNK_PREFIX)) {
        const count = parseInt(raw.slice(CHUNK_PREFIX.length), 10);
        if (!Number.isFinite(count) || count <= 0) return null;
        const chunks: string[] = [];
        for (let i = 0; i < count; i++) {
          const part = await SecureStore.getItemAsync(`${key}__chunk_${i}`);
          if (part === null) return null;
          chunks.push(part);
        }
        return chunks.join('');
      }
      return raw;
    } catch (e) {
      console.warn('[Spendz Auth Storage] Error reading key:', key, e);
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(key, value);
        }
        return;
      }
      // Clean up any previous chunks first
      const prev = await SecureStore.getItemAsync(key);
      if (prev && prev.startsWith(CHUNK_PREFIX)) {
        const prevCount = parseInt(prev.slice(CHUNK_PREFIX.length), 10);
        if (Number.isFinite(prevCount) && prevCount > 0) {
          for (let i = 0; i < prevCount; i++) {
            await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
          }
        }
      }

      if (value.length <= SECURE_STORE_CHUNK_SIZE) {
        await SecureStore.setItemAsync(key, value);
      } else {
        const count = Math.ceil(value.length / SECURE_STORE_CHUNK_SIZE);
        for (let i = 0; i < count; i++) {
          const slice = value.slice(i * SECURE_STORE_CHUNK_SIZE, (i + 1) * SECURE_STORE_CHUNK_SIZE);
          await SecureStore.setItemAsync(`${key}__chunk_${i}`, slice);
        }
        await SecureStore.setItemAsync(key, `${CHUNK_PREFIX}${count}`);
      }
    } catch (e) {
      console.warn('[Spendz Auth Storage] Error setting key:', key, e);
    }
  },
  removeItem: async (key: string): Promise<void> => {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
        return;
      }
      const prev = await SecureStore.getItemAsync(key);
      if (prev && prev.startsWith(CHUNK_PREFIX)) {
        const prevCount = parseInt(prev.slice(CHUNK_PREFIX.length), 10);
        if (Number.isFinite(prevCount) && prevCount > 0) {
          for (let i = 0; i < prevCount; i++) {
            await SecureStore.deleteItemAsync(`${key}__chunk_${i}`).catch(() => {});
          }
        }
      }
      await SecureStore.deleteItemAsync(key);
    } catch (e) {
      console.warn('[Spendz Auth Storage] Error removing key:', key, e);
    }
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: CustomStorageAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

/**
 * Explicitly cleans up any persisted Supabase authentication tokens from storage.
 * Used during sign-out and account switching to prevent stale device sessions.
 */
export const clearPersistedAuthStorage = async (): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith('sb-') || k.includes('supabase.auth.token'))) {
            keysToRemove.push(k);
          }
        }
        for (const k of keysToRemove) {
          window.localStorage.removeItem(k);
        }
      }
    } else {
      try {
        const urlHost = new URL(supabaseUrl).hostname.split('.')[0];
        const defaultKey = `sb-${urlHost}-auth-token`;
        await SecureStore.deleteItemAsync(defaultKey);
      } catch {}
      try {
        await SecureStore.deleteItemAsync('supabase.auth.token');
      } catch {}
    }
  } catch (e) {
    console.warn('[Spendz Auth Storage] Error clearing persisted auth storage:', e);
  }
};
