import { useState } from 'react';
import { LogOut, ShieldCheck, LogIn } from 'lucide-react';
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
import { ShopStewardLogo } from './ShopStewardLogo';

interface ConnectionAndAuthViewProps {
  schemaStatus: SchemaVerificationResult | null;
  profile: Profile | null;
  hasAdmin: boolean | null;
  allProfiles: Profile[];
  onRefresh: () => Promise<void>;
  standaloneLogin?: boolean;
  onOpenPublicCentre?: () => void;
}

export function ConnectionAndAuthView({
  schemaStatus,
  profile,
  hasAdmin,
  allProfiles,
  onRefresh,
  standaloneLogin = false,
  onOpenPublicCentre,
}: ConnectionAndAuthViewProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [userIdInput, setUserIdInput] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);

  const isConfigured = schemaStatus ? schemaStatus.configured : true;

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
            'Account created. Confirm the user in Supabase Authentication or disable email confirmation.'
          );
        }
      }
      await onRefresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign in failed.');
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
    <div className={standaloneLogin ? 'mx-auto w-full max-w-md' : 'mx-auto max-w-xl space-y-6'}>
      {!standaloneLogin && (
        <div className="border-b border-slate-800/80 pb-4">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Account &amp; Scorer Roles
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage your session and assign admin or scorer permissions.
          </p>
        </div>
      )}

      <section className="space-y-5 rounded-xl border border-slate-800 bg-[#0d1422] p-6">
        {standaloneLogin && (
          <div className="flex flex-col items-center space-y-2 text-center">
            <ShopStewardLogo size="md" showWordmark={false} />
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
              Shop Steward Cricket
            </h1>
            <p className="text-xs text-slate-400">
              Sign in to manage tournaments, teams, and live matches
            </p>
          </div>
        )}

        {!standaloneLogin && (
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
        )}

        {!isConfigured && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2.5 text-xs text-amber-200">
            Set <code className="font-mono-num">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono-num">VITE_SUPABASE_ANON_KEY</code> in Secrets (and GitHub
            Actions Variables) to connect your project.
          </div>
        )}

        {authError && (
          <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">
            {authError}
          </div>
        )}
        {authNotice && (
          <div className="rounded-lg border border-sky-500/30 bg-sky-950/25 px-3 py-2 text-xs text-sky-200">
            {authNotice}
          </div>
        )}

        {!profile ? (
          <form onSubmit={handleAuthSubmit} className="space-y-4">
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
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Email or User ID
              </label>
              <input
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                placeholder="you@gmail.com or samiran"
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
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
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading || !isConfigured}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {authLoading
                ? 'Signing in...'
                : authMode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>

            <div className="space-y-2 text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                  setAuthError(null);
                  setAuthNotice(null);
                }}
                className="text-xs font-medium text-slate-400 hover:text-amber-300"
              >
                {authMode === 'signin'
                  ? 'Need a new account? Create one'
                  : 'Already have an account? Sign in'}
              </button>

              {standaloneLogin && onOpenPublicCentre && isConfigured && (
                <div>
                  <button
                    type="button"
                    onClick={onOpenPublicCentre}
                    className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                  >
                    Spectator View: Public Match Centre &amp; Points
                  </button>
                </div>
              )}
            </div>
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
                  <span className="text-amber-400">{profile.role}</span>
                </p>
              </div>
            </div>

            {hasAdmin === false && profile.role !== 'admin' && (
              <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-950/20 p-4">
                <p className="text-xs text-amber-200">
                  No tournament admin exists yet. Claim the initial admin role to manage
                  tournaments, teams, and scorers.
                </p>
                <button
                  type="button"
                  onClick={() => void handleClaimAdmin()}
                  disabled={authLoading}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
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
                        className="min-h-[34px] rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-100 focus:border-amber-400 focus:outline-none"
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
