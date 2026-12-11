import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const supabaseUrl =
  typeof import.meta.env !== 'undefined'
    ? ((import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '')
    : '';
export const supabaseAnonKey =
  typeof import.meta.env !== 'undefined'
    ? ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '')
    : '';

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    isValidHttpUrl(supabaseUrl) &&
    !supabaseUrl.includes('YOUR_PROJECT_ID') &&
    !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') &&
    !supabaseAnonKey.startsWith('sb_secret_') &&
    !supabaseAnonKey.includes('service_role')
);

const memoryFallbackStorage = new Map<string, string>();

const safeAuthStorage = {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryFallbackStorage.get(key) ?? null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      memoryFallbackStorage.set(key, value);
    }
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      memoryFallbackStorage.delete(key);
    }
  },
};

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (!clientInstance) {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: typeof window !== 'undefined' ? safeAuthStorage : undefined,
      },
      realtime: {
        params: {
          eventsPerSecond: 20,
        },
      },
    });
  }

  return clientInstance;
}
