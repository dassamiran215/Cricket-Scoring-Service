import { BarChart3, CalendarDays, Megaphone, Shield, Square, Trophy, Users } from 'lucide-react';
import type { Profile } from '../types/database';
import { ShopStewardLogo } from './ShopStewardLogo';

export type AppRoute = 'matches' | 'stats' | 'tournaments' | 'teams' | 'account';

interface TopNavProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  profile: Profile | null;
  onPrimaryAction: () => void;
  canPushAd?: boolean;
  activeAdTitle?: string | null;
  cancellingAd?: boolean;
  onOpenPushAd?: () => void;
  onCancelAd?: () => void;
}

const NAV_ITEMS: { id: AppRoute; label: string; icon: typeof Trophy }[] = [
  { id: 'matches', label: 'Matches', icon: CalendarDays },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'tournaments', label: 'Tournaments', icon: Trophy },
  { id: 'teams', label: 'Teams', icon: Users },
  { id: 'account', label: 'Access', icon: Shield },
];

export function TopNav({
  activeRoute,
  onNavigate,
  profile,
  onPrimaryAction,
  canPushAd = false,
  activeAdTitle = null,
  cancellingAd = false,
  onOpenPushAd,
  onCancelAd,
}: TopNavProps) {
  return (
    <>
      {/* Desktop / Tablet 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#05080f]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('matches')}
            className="inline-flex min-w-0 items-center gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
          >
            <ShopStewardLogo size="sm" showWordmark={false} />
            <span className="truncate">Shop Steward Cricket</span>
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1.5 transition-colors border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    active
                      ? 'border-amber-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Universal Ad Controls + Primary Account Badge */}
          <div className="flex items-center gap-2 shrink-0">
            {canPushAd && activeAdTitle && onCancelAd && (
              <button
                type="button"
                disabled={cancellingAd}
                onClick={onCancelAd}
                title={`Cancel active ad: ${activeAdTitle}`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                {cancellingAd ? 'Stopping...' : 'Cancel Ad'}
              </button>
            )}
            {canPushAd && onOpenPushAd && (
              <button
                type="button"
                onClick={onOpenPushAd}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 py-1.5 text-xs font-extrabold text-rose-200 transition hover:bg-rose-500/25 whitespace-nowrap shrink-0"
              >
                <Megaphone className="h-3.5 w-3.5" />
                Push Ad
              </button>
            )}
            <button
              type="button"
              onClick={onPrimaryAction}
              className="min-h-[38px] rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              {profile ? `${profile.role === 'admin' ? 'Admin' : profile.role === 'scorer' ? 'Scorer' : 'Account'}` : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile thumb-zone bottom bar (compact <= 64px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-slate-800/90 bg-[#05080f]/95 backdrop-blur-md md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
