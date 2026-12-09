import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type { Profile, UserRole } from '../types/database';

export interface SchemaVerificationResult {
  configured: boolean;
  connected: boolean;
  missingTables: string[];
  verifiedTables: string[];
  errorMessage?: string;
}

const REQUIRED_TABLES = [
  'profiles',
  'tournaments',
  'teams',
  'players',
  'tournament_teams',
  'matches',
  'match_innings',
  'match_deliveries',
  'batting_scorecards',
  'bowling_scorecards',
  'tournament_points',
  'match_events',
] as const;

let cachedSchemaReady: SchemaVerificationResult | null = null;

export function invalidateSchemaCache(): void {
  cachedSchemaReady = null;
}

export async function verifySchemaReadiness(
  forceRefresh = false
): Promise<SchemaVerificationResult> {
  if (
    !forceRefresh &&
    cachedSchemaReady?.configured &&
    cachedSchemaReady.connected &&
    cachedSchemaReady.missingTables.length === 0
  ) {
    return cachedSchemaReady;
  }

  const client = getSupabaseClient();
  if (!isSupabaseConfigured || !client) {
    return {
      configured: false,
      connected: false,
      missingTables: [...REQUIRED_TABLES],
      verifiedTables: [],
      errorMessage: 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not configured yet.',
    };
  }

  const checkAllTables = async (): Promise<SchemaVerificationResult> => {
    const results = await Promise.all(
      REQUIRED_TABLES.map(async (table) => {
        const { error } = await client
          .from(table)
          .select('id', { head: true })
          .limit(1);
        return { table, error };
      })
    );

    const verifiedTables: string[] = [];
    const missingTables: string[] = [];

    for (const { table, error } of results) {
      if (error && (error.code === 'PGRST205' || error.code === '42P01')) {
        missingTables.push(table);
      } else if (error && error.message?.toLowerCase().includes('fetch')) {
        return {
          configured: true,
          connected: false,
          missingTables: [...REQUIRED_TABLES],
          verifiedTables: [],
          errorMessage: error.message,
        };
      } else {
        verifiedTables.push(table);
      }
    }

    const result: SchemaVerificationResult = {
      configured: true,
      connected: true,
      missingTables,
      verifiedTables,
    };
    if (missingTables.length === 0) {
      cachedSchemaReady = result;
    }
    return result;
  };

  try {
    const timeoutPromise = new Promise<SchemaVerificationResult>((resolve) => {
      window.setTimeout(() => {
        resolve({
          configured: true,
          connected: false,
          missingTables: [...REQUIRED_TABLES],
          verifiedTables: [],
          errorMessage: 'Connection timed out on mobile network. Please check internet and retry.',
        });
      }, 8000);
    });
    return await Promise.race([checkAllTables(), timeoutPromise]);
  } catch (err) {
    return {
      configured: true,
      connected: false,
      missingTables: [...REQUIRED_TABLES],
      verifiedTables: [],
      errorMessage: err instanceof Error ? err.message : 'Unable to reach Supabase project.',
    };
  }
}

export function normalizeLoginIdentifier(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) {
    throw new Error('Please enter a User ID or email.');
  }
  if (cleaned.includes('@')) {
    return cleaned;
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(cleaned)) {
    throw new Error(
      'User ID must be 3–32 characters using letters, numbers, dots, dashes, or underscores.'
    );
  }
  return `${cleaned}@cricpulse.local`;
}

export function displayUserIdentifier(email: string): string {
  if (email.endsWith('@cricpulse.local')) {
    return email.slice(0, -'@cricpulse.local'.length);
  }
  return email;
}

export async function signInWithEmail(idOrEmail: string, password: string) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');
  const normalizedEmail = normalizeLoginIdentifier(idOrEmail);
  const { data, error } = await client.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(idOrEmail: string, password: string, fullName: string) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');
  const normalizedEmail = normalizeLoginIdentifier(idOrEmail);
  const { data, error } = await client.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      data: {
        full_name: fullName.trim() || displayUserIdentifier(normalizedEmail),
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export async function fetchCurrentProfile(): Promise<Profile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const {
    data: { session },
  } = await client.auth.getSession();
  let user = session?.user ?? null;
  if (!user) {
    const {
      data: { user: fetchedUser },
    } = await client.auth.getUser().catch(() => ({ data: { user: null } }));
    user = fetchedUser;
  }
  if (!user) return null;

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (error) throw error;
  return (data as Profile | null) ?? null;
}

export async function checkHasAnyAdmin(): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  const { data, error } = await client.rpc('has_any_admin');
  if (error) throw error;
  return Boolean(data);
}

export async function bootstrapFirstAdmin(): Promise<Profile> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const { data, error } = await client.rpc('bootstrap_first_admin');
  if (error) throw error;
  return data as Profile;
}

export async function listProfiles(): Promise<Profile[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []) as Profile[];
}

export async function setUserRole(targetUserId: string, newRole: UserRole): Promise<Profile> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const { data, error } = await client.rpc('set_user_role', {
    target_user_id: targetUserId,
    new_role: newRole,
  });

  if (error) throw error;
  return data as Profile;
}
