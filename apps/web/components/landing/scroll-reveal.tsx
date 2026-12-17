'use client';

import * as React from 'react';

export interface ScrollRevealProps {
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly delayMs?: number;
}

export function ScrollReveal({ children, className, delayMs = 0 }: ScrollRevealProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [entered, setEntered] = React.useState(false);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      el.getBoundingClientRect().top <= window.innerHeight
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setEntered(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -20px 0px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`csk-reveal${entered ? ' is-entered' : ''}${className ? ` ${className}` : ''}`}
      style={entered && delayMs > 0 ? { animationDelay: `${Math.min(delayMs, 160)}ms` } : undefined}
    >
      {children}
    </div>
  );
}
