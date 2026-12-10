import { useEffect, useState } from 'react';
import { resolveTeamLogoUrl } from '../lib/defaultTeamLogos';

interface TeamCrestProps {
  name: string;
  shortCode: string;
  logoUrl?: string;
  primaryColor?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'hero';
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-20 w-20 text-lg',
  hero: 'h-24 w-24 text-xl sm:h-28 sm:w-28 sm:text-2xl',
};

export function TeamCrest({
  name,
  shortCode,
  logoUrl,
  primaryColor = '#fbbf24',
  size = 'md',
}: TeamCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = resolveTeamLogoUrl(logoUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedSrc]);

  if (resolvedSrc && !imgFailed) {
    return (
      <img
        src={resolvedSrc}
        alt={`${name} crest`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-lg border border-slate-700/80 bg-slate-900 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 font-display font-bold tracking-tight text-white`}
      style={{ boxShadow: `inset 0 0 0 1px ${primaryColor}33` }}
      aria-label={`${name} crest`}
    >
      <span style={{ color: primaryColor }}>{shortCode.slice(0, 4)}</span>
    </div>
  );
}
