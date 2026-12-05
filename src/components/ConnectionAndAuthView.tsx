import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import sql001 from '../../supabase/migrations/001_initial_schema.sql?raw';
import sql002 from '../../supabase/migrations/002_rls_policies.sql?raw';
import sql003 from '../../supabase/migrations/003_realtime_and_triggers.sql?raw';
import {
  clearRuntimeSupabaseConfig,
  getActiveSupabaseConfig,
  setRuntimeSupabaseConfig,
} from '../lib/supabase';
import {
  bootstrapFirstAdmin,
  setUserRole,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  type SchemaVerificationResult,
} from '../services/authService';
import type { Profile, UserRole } from '../types/database';

interface ConnectionAndAuthViewProps {
  schemaStatus: SchemaVerificationResult | null;
  checkingSchema: boolean;
  profile: Profile | null;
  hasAdmin: boolean | null;
  allProfiles: Profile[];
  onRefresh: () => Promise<void>;
}

const SQL_SCRIPTS = [
  { id: '001', title: '001_initial_schema.sql', label: '01. Schema (12 Tables)', sql: sql001 },
  { id: '002', title: '002_rls_policies.sql', label: '02. RLS & Role RPCs', sql: sql002 },
  { id: '003', title: '003_realtime_and_triggers.sql', label: '03. Triggers & Realtime', sql: sql003 },
] as const;

export function ConnectionAndAuthView({
  schemaStatus,
  checkingSchema,
  profile,
  hasAdmin,
  allProfiles,
  onRefresh,
}: ConnectionAndAuthViewProps) {
  const activeCfg = getActiveSupabaseConfig();

  const [runtimeUrl, setRuntimeUrl] = useState(activeCfg.source === 'runtime' ? activeCfg.url : '');
  const [runtimeKey, setRuntimeKey] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);

  const [showSql, setShowSql] = useState(false);
  const [activeSqlTab, setActiveSqlTab] = useState<'001' | '002' | '003'>('001');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const schemaReady = Boolean(
    schemaStatus?.configured &&
      schemaStatus.connected &&
      schemaStatus.missingTables.length === 0
  );

  const handleConnectRuntime = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectError(null);
    try {
      setRuntimeSupabaseConfig(runtimeUrl, runtimeKey);
      await onRefresh();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Invalid Supabase credentials.');
    }
  };

  const handleDisconnectRuntime = async () => {
    clearRuntimeSupabaseConfig();
    setRuntimeKey('');
    await onRefresh();
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        const res = await signUpWithEmail(email, password, fullName);
        if (!res.session) {
          setAuthNotice('Check your email to confirm your account before signing in.');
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

  const handleCopySql = async (id: string, sql: string) => {
    await navigator.clipboard.writeText(sql);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const currentScript = SQL_SCRIPTS.find((s) => s.id === activeSqlTab) ?? SQL_SCRIPTS[0];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Supabase Access &amp; Scorer Roles
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Connect your Supabase project, sign in, and assign admin or scorer permissions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={checkingSchema}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-lime-400/50 hover:text-white disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingSchema ? 'animate-spin' : ''}`} />
          Verify Schema
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Connection & Schema Panel */}
        <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Database className="h-5 w-5 text-lime-400" />
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Database Connection
                </h2>
                <p className="text-xs text-slate-400">
                  {activeCfg.source === 'env'
                    ? 'Connected via environment variables'
                    : activeCfg.source === 'runtime'
                      ? 'Connected via active browser session'
                      : 'Waiting for Supabase URL and anon public key'}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-semibold ${
                schemaReady ? 'text-lime-400' : 'text-amber-400'
              }`}
            >
              {schemaReady ? '12 / 12 Tables Ready' : 'Setup Incomplete'}
            </span>
          </div>

          {activeCfg.source !== 'env' && (
            <form
              onSubmit={handleConnectRuntime}
              className="space-y-3 border-t border-slate-800/80 pt-4"
            >
              <p className="text-xs text-slate-300">
                Enter your <strong>SUPABASE_URL</strong> and{' '}
                <strong>SUPABASE_PUBLISHABLE_KEY</strong> (<code>sb_publishable_...</code> or
                legacy <code>anon</code> key) to connect immediately, or set{' '}
                <code className="rounded bg-slate-950 px-1.5 py-0.5 text-lime-300">
                  VITE_SUPABASE_URL
                </code>{' '}
                and{' '}
                <code className="rounded bg-slate-950 px-1.5 py-0.5 text-lime-300">
                  VITE_SUPABASE_ANON_KEY
                </code>{' '}
                in environment variables. Never enter <code>SUPABASE_SECRET_KEY</code>.
              </p>

              {connectError && (
                <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">
                  {connectError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Supabase URL (SUPABASE_URL)
                  </label>
                  <input
                    type="url"
                    required
                    value={runtimeUrl}
                    onChange={(e) => setRuntimeUrl(e.target.value)}
                    placeholder="https://xyzcompany.supabase.co"
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Publishable / Anon Key
                  </label>
                  <input
                    type="password"
                    required
                    value={runtimeKey}
                    onChange={(e) => setRuntimeKey(e.target.value)}
                    placeholder="sb_publishable_... or eyJ..."
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-lime-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-lime-300"
                >
                  Connect Project
                </button>
                {activeCfg.source === 'runtime' && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectRuntime()}
                    className="min-h-[40px] rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:text-white"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </form>
          )}

          {schemaStatus?.configured && !schemaStatus.connected && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-950/25 p-3 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{schemaStatus.errorMessage}</span>
            </div>
          )}

          {schemaStatus?.connected && (
            <div className="grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-4 sm:grid-cols-3">
              {schemaStatus.verifiedTables.map((tbl) => (
                <div
                  key={tbl}
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-lime-400" />
                  <span className="truncate font-mono-num">{tbl}</span>
                </div>
              ))}
              {schemaStatus.missingTables.map((tbl) => (
                <div
                  key={tbl}
                  className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="truncate font-mono-num">{tbl}</span>
                </div>
              ))}
            </div>
          )}

          {/* Collapsible SQL Migration Reference */}
          <div className="border-t border-slate-800/80 pt-4">
            <button
              type="button"
              onClick={() => setShowSql((v) => !v)}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-300 hover:text-white"
            >
              <span>SQL Migration Reference (001 / 002 / 003)</span>
              {showSql ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showSql && (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {SQL_SCRIPTS.map((script) => (
                      <button
                        key={script.id}
                        type="button"
                        onClick={() => setActiveSqlTab(script.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                          activeSqlTab === script.id
                            ? 'bg-slate-800 text-lime-300'
                            : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {script.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySql(currentScript.id, currentScript.sql)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    {copiedId === currentScript.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-lime-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy SQL
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-64 overflow-auto rounded-lg border border-slate-800 bg-[#05080f] p-3 font-mono-num text-[11px] leading-relaxed text-slate-300">
                  {currentScript.sql}
                </pre>
              </div>
            )}
          </div>
        </section>

        {/* Auth & Role Panel */}
        <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1422] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-white">
              {profile ? 'Signed-In Profile' : 'Organizer & Scorer Login'}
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

          {!schemaReady ? (
            <p className="text-sm text-slate-400">
              Connect your Supabase project to sign in or manage scorer permissions.
            </p>
          ) : !profile ? (
            <form onSubmit={handleAuthSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`min-h-[36px] rounded-md text-xs font-semibold transition ${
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
                  className={`min-h-[36px] rounded-md text-xs font-semibold transition ${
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
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajesh Kumar"
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@clubcricket.in"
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
                disabled={authLoading}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-lime-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-lime-300 disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'signin'
                    ? 'Sign In'
                    : 'Register Account'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <p className="text-sm font-bold text-white">
                    {profile.full_name || 'Tournament User'}
                  </p>
                  <p className="text-xs text-slate-400">
                    {profile.email} · Role: <span className="text-lime-400">{profile.role}</span>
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
                  <div className="max-h-64 divide-y divide-slate-800/80 overflow-auto rounded-lg border border-slate-800 bg-slate-950/60">
                    {allProfiles.map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">
                            {u.full_name || u.email}
                          </p>
                          <p className="truncate text-[11px] text-slate-400">{u.email}</p>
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
    </div>
  );
}
