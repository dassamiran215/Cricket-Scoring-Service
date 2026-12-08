import batBallAnimationData from '../../public/assets/aistudio/Bat_ball_bf6ced7a.json';
import { LottieAnimation } from './LottieAnimation';

interface BatBallLoaderProps {
  size?: 'sm' | 'md' | 'lg';
  fullscreen?: boolean;
  label?: string;
  className?: string;
}

const SIZE_MAP = {
  sm: 'h-24 w-24',
  md: 'h-36 w-36 sm:h-44 sm:w-44',
  lg: 'h-52 w-52 sm:h-64 sm:w-64',
} as const;

export function BatBallLoader({
  size = 'lg',
  fullscreen = false,
  label = 'Loading Shop Steward Cricket',
  className = '',
}: BatBallLoaderProps) {
  const loader = (
    <div
      role="status"
      aria-label={label}
      className={`inline-flex items-center justify-center bg-transparent ${className}`}
    >
      <LottieAnimation
        animationData={batBallAnimationData}
        loop
        autoplay
        className={`${SIZE_MAP[size]} [filter:drop-shadow(0_0_2px_rgba(255,255,255,0.45))]`}
      />
      <span className="sr-only">{label}</span>
    </div>
  );

  if (fullscreen) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#070b12]">
        {loader}
      </div>
    );
  }

  return loader;
}
