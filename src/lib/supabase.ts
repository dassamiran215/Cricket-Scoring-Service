import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const envAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

let runtimeUrl = '';
let runtimeAnonKey = '';
let clientInstance: SupabaseClient | null = null;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getActiveSupabaseConfig(): { url: string; anonKey: string; source: 'env' | 'runtime' | 'none' } {
  const hasEnv =
    Boolean(envUrl) &&
    Boolean(envAnonKey) &&
    !envUrl.includes('YOUR_PROJECT_ID') &&
    !envAnonKey.includes('YOUR_SUPABASE_ANON_KEY') &&
    isValidHttpUrl(envUrl);

  if (hasEnv) {
    return { url: envUrl, anonKey: envAnonKey, source: 'env' };
  }

  if (runtimeUrl && runtimeAnonKey && isValidHttpUrl(runtimeUrl)) {
    return { url: runtimeUrl, anonKey: runtimeAnonKey, source: 'runtime' };
  }

  return { url: '', anonKey: '', source: 'none' };
}

export function isSupabaseConfigured(): boolean {
  return getActiveSupabaseConfig().source !== 'none';
}

export function setRuntimeSupabaseConfig(url: string, anonKey: string): void {
  const trimmedUrl = url.trim();
  const trimmedKey = anonKey.trim();
  if (!isValidHttpUrl(trimmedUrl)) {
    throw new Error('Please enter a valid Supabase Project URL (https://...supabase.co).');
  }
  if (!trimmedKey || trimmedKey.length < 20) {
    throw new Error('Please enter a valid Supabase Publishable or Anon public key.');
  }
  if (trimmedKey.includes('service_role') || trimmedKey.startsWith('sb_secret_')) {
    throw new Error(
      'Never use SUPABASE_SECRET_KEY (sb_secret_...) or service_role in the frontend. Use SUPABASE_PUBLISHABLE_KEY (sb_publishable_...) or the anon key.'
    );
  }

  runtimeUrl = trimmedUrl;
  runtimeAnonKey = trimmedKey;
  clientInstance = null;
}

export function clearRuntimeSupabaseConfig(): void {
  runtimeUrl = '';
  runtimeAnonKey = '';
  clientInstance = null;
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getActiveSupabaseConfig();
  if (cfg.source === 'none') {
    return null;
  }

  if (!clientInstance) {
    clientInstance = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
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
