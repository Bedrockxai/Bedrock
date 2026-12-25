import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { takeFocus } from '../lib/focus';

/** The name of a screen. It gets the focus when the screen appears, so that screen readers say where the person is. */
export function Title({ children, hidden = false, className = 'text-title', about }: { children: ReactNode; hidden?: boolean; className?: string; /** The id of what is read out after it. */ about?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    takeFocus(heading.current);
    // In a small panel it can be below the edge. It comes into sight, with what belongs to it as far as that fits
    heading.current?.closest('[data-together]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <h1 ref={heading} tabIndex={-1} dir="auto" aria-describedby={about} className={hidden ? 'sr-only' : `font-display font-semibold [overflow-wrap:anywhere] ${className}`}>
      {children}
    </h1>
  );
}
