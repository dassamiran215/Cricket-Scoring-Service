import { useEffect, useRef } from 'react';
import lottie, { type AnimationItem } from 'lottie-web/build/player/lottie_light';

interface LottieAnimationProps {
  animationData: unknown;
  loop?: boolean;
  autoplay?: boolean;
  speed?: number;
  className?: string;
  ariaLabel?: string;
}

export function LottieAnimation({
  animationData,
  loop = true,
  autoplay = true,
  speed = 1,
  className = '',
  ariaLabel,
}: LottieAnimationProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !animationData) return;

    let anim: AnimationItem | null = null;
    try {
      // Clone payload so lottie-web mutations on re-mounts never corrupt imported JSON
      const clonedData =
        typeof structuredClone === 'function'
          ? structuredClone(animationData)
          : JSON.parse(JSON.stringify(animationData));

      anim = lottie.loadAnimation({
        container,
        renderer: 'svg',
        loop,
        autoplay,
        animationData: clonedData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet',
        },
      });
      if (speed !== 1) {
        anim.setSpeed(speed);
      }
    } catch {
      // Fail safely on constrained browsers without crashing the app
    }

    return () => {
      if (anim) {
        try {
          anim.destroy();
        } catch {
          // ignore cleanup failure
        }
      }
    };
  }, [animationData, loop, autoplay, speed]);

  return (
    <div
      ref={containerRef}
      className={className}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    />
  );
}
