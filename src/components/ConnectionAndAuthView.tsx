import { useState } from 'react';
import { AlertTriangle, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import {
  bootstrapFirstAdmin,
  displayUserIdentifier,
  setUserRole,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  type SchemaVerificationResult,
} from '../services/authService';
import type { Profile, UserRole } from '../types/database';

interface ConnectionAndAuthViewProps {
  schemaStatus: SchemaVerificationResult | null;
  profile: Profile | null;
  hasAdmin: boolean | null;
  allProfiles: Profile[];
  onRefresh: () => Promise<void>;
}

export function ConnectionAndAuthView({
  schemaStatus,
  profile,
  hasAdmin,
  allProfiles,
  onRefresh,
}: ConnectionAndAuthViewProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [userIdInput, setUserIdInput] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);

  const schemaReady = Boolean(
    schemaStatus?.configured &&
      schemaStatus.connected &&
      schemaStatus.missingTables.length === 0
  );

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(userIdInput, password);
      } else {
        const res = await signUpWithEmail(userIdInput, password, fullName);
        if (!res.session) {
          setAuthNotice(
            'Account created. Turn OFF "Confirm email" in Supabase Authentication → Providers → Email for instant login.'
          );
        }
      }
      await onRefresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleClaimAdmin = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await bootstrapFirstAdmin();
      await onRefresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not claim admin role.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: UserRole) => {
    setRoleUpdatingId(userId);
    setAuthError(null);
    try {
      await setUserRole(userId, newRole);
      await onRefresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to update role.');
    } finally {
      setRoleUpdatingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Organizer &amp; Scorer Access
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Sign in with your User ID and password to manage tournaments or score live matches.
        </p>
      </div>

      {schemaStatus && !schemaReady && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">Database environment unavailable</p>
            <p className="mt-1 text-amber-200/80">
              {schemaStatus.errorMessage ||
                'Ensure Supabase environment secrets are set for this deployment.'}
            </p>
          </div>
        </div>
      )}

      <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1422] p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-white">
            {profile ? 'Signed-In Account' : authMode === 'signin' ? 'Sign In' : 'Create Account'}
          </h2>
          {profile && (
            <button
              type="button"
              onClick={() => void signOutUser().then(onRefresh)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          )}
        </div>

        {authError && (
          <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">
            {authError}
          </div>
        )}
        {authNotice && (
          <div className="rounded-lg border border-lime-500/30 bg-lime-950/25 px-3 py-2 text-xs text-lime-200">
            {authNotice}
          </div>
        )}

        {!profile ? (
          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setAuthMode('signin')}
                className={`min-h-[38px] rounded-md text-xs font-semibold transition ${
                  authMode === 'signin'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('signup')}
                className={`min-h-[38px] rounded-md text-xs font-semibold transition ${
                  authMode === 'signup'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Create Account
              </button>
            </div>

            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Full Name (Optional)
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Samiran Das"
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                User ID or Email
              </label>
              <input
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                placeholder="samiran or scorer1"
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading || !schemaReady}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-lime-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-lime-300 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" />
              {authLoading
                ? 'Please wait...'
                : authMode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <p className="text-sm font-bold text-white">
                  {profile.full_name || displayUserIdentifier(profile.email)}
                </p>
                <p className="text-xs text-slate-400">
                  ID: {displayUserIdentifier(profile.email)} · Role:{' '}
                  <span className="text-lime-400">{profile.role}</span>
                </p>
              </div>
            </div>

            {hasAdmin === false && profile.role !== 'admin' && (
              <div className="space-y-3 rounded-lg border border-lime-500/30 bg-lime-950/20 p-4">
                <p className="text-xs text-lime-200">
                  No tournament admin exists yet. Claim the initial admin role to create
                  tournaments and assign scorers.
                </p>
                <button
                  type="button"
                  onClick={() => void handleClaimAdmin()}
                  disabled={authLoading}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-lime-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Claim First Admin Role
                </button>
              </div>
            )}

            {profile.role === 'admin' && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-300">
                  Manage Scorer &amp; Admin Access
                </h3>
                <div className="max-h-72 divide-y divide-slate-800/80 overflow-auto rounded-lg border border-slate-800 bg-slate-950/60">
                  {allProfiles.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          {u.full_name || displayUserIdentifier(u.email)}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {displayUserIdentifier(u.email)}
                        </p>
                      </div>
                      <select
                        value={u.role}
                        disabled={roleUpdatingId === u.id}
                        onChange={(e) =>
                          void handleRoleChange(u.id, e.target.value as UserRole)
                        }
                        className="min-h-[34px] rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-100 focus:border-lime-400 focus:outline-none"
                      >
                        <option value="spectator">spectator</option>
                        <option value="scorer">scorer</option>
                        <option value="admin">admin</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
