'use client';

import * as React from 'react';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

export interface ScrollRevealProps {
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly delayMs?: number;
}

type RevealPhase = 'idle' | 'armed' | 'visible';

export function ScrollReveal({ children, className, delayMs = 0 }: ScrollRevealProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [phase, setPhase] = React.useState<RevealPhase>('idle');

  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const rect = el.getBoundingClientRect();
    // Elements already in or above the viewport stay immediately visible with zero jump.
    if (rect.top <= window.innerHeight * 0.96) {
      return;
    }

    setPhase('armed');

    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      setPhase('visible');
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight * 1.08) {
            reveal();
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.01, rootMargin: '0px 0px 120px 0px' },
    );

    observer.observe(el);

    const onScrollCheck = () => {
      if (revealed) return;
      const current = ref.current;
      if (!current) return;
      if (current.getBoundingClientRect().top <= window.innerHeight * 1.08) {
        reveal();
        observer.disconnect();
        window.removeEventListener('scroll', onScrollCheck);
      }
    };

    window.addEventListener('scroll', onScrollCheck, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScrollCheck);
    };
  }, []);

  const stateClass = phase === 'armed' ? ' is-armed' : phase === 'visible' ? ' is-visible' : '';

  return (
    <div
      ref={ref}
      className={`csk-reveal${stateClass}${className ? ` ${className}` : ''}`}
      style={
        phase === 'visible' && delayMs > 0
          ? { transitionDelay: `${Math.min(delayMs, 120)}ms` }
          : undefined
      }
    >
      {children}
    </div>
  );
}
