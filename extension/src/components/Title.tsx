import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** The name of a screen. It gets the focus when the screen appears, so that screen readers say where the person is. */
export function Title({ children, hidden = false, className = 'text-title' }: { children: ReactNode; hidden?: boolean; className?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <h1 ref={heading} tabIndex={-1} dir="auto" className={hidden ? 'sr-only' : `font-display font-medium [overflow-wrap:anywhere] ${className}`}>
      {children}
    </h1>
  );
}
