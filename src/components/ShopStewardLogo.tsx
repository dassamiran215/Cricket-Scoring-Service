import { useEffect, useState } from 'react';
import default3dBrandLogo from '../assets/images/shop_steward_3d_logo_1796572474652.jpg';

interface ShopStewardLogoProps {
  customLogoUrl?: string | null;
  size?: 'sm' | 'md' | 'hero';
  showWordmark?: boolean;
  tone?: 'dark' | 'light';
}

export function ShopStewardLogo({
  customLogoUrl,
  size = 'md',
  showWordmark = true,
  tone = 'light',
}: ShopStewardLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const activeSrc = customLogoUrl && customLogoUrl.trim() ? customLogoUrl.trim() : default3dBrandLogo;

  useEffect(() => {
    setImgFailed(false);
  }, [activeSrc]);

  const iconSizeClass =
    size === 'hero'
      ? 'h-28 w-28 sm:h-40 sm:w-40'
      : size === 'sm'
        ? 'h-8 w-8'
        : 'h-12 w-12';

  const wordmarkClass =
    size === 'hero'
      ? 'text-2xl sm:text-4xl tracking-[0.22em]'
      : size === 'sm'
        ? 'text-sm tracking-wider'
        : 'text-lg tracking-widest';

  const textColor = tone === 'dark' ? 'text-slate-950' : 'text-white';
  const subColor = tone === 'dark' ? 'text-slate-900/80' : 'text-amber-300';

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-[#05070c] shadow-[0_14px_40px_rgba(0,0,0,0.6)] ${
          tone === 'dark' ? 'border-slate-900/60' : 'border-white/25'
        } ${iconSizeClass}`}
      >
        {!imgFailed ? (
          <img
            src={activeSrc}
            alt="Shop Steward 3D Brand Logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full scale-[1.06] object-cover"
          />
        ) : (
          <svg viewBox="0 0 80 80" className="h-full w-full p-1.5" aria-hidden="true">
            <circle cx="40" cy="40" r="35" fill="#070b12" stroke="#bef264" strokeWidth="4" />
            <circle cx="40" cy="27" r="10" fill="none" stroke="#bef264" strokeWidth="6" />
            <rect x="37" y="36" width="6" height="25" rx="3" fill="#bef264" />
            <rect x="41" y="45" width="12" height="5" rx="2.5" fill="#bef264" />
            <rect x="41" y="53" width="10" height="5" rx="2.5" fill="#bef264" />
          </svg>
        )}
      </div>

      {showWordmark && (
        <div className="text-center leading-none">
          <p className={`font-broadcast font-extrabold uppercase ${wordmarkClass} ${textColor}`}>
            SHOP STEWARD
          </p>
          {size === 'hero' && (
            <p
              className={`mt-1 font-broadcast text-xs font-bold uppercase tracking-[0.35em] sm:text-sm ${subColor}`}
            >
              CRICKET BROADCAST
            </p>
          )}
        </div>
      )}
    </div>
  );
}
