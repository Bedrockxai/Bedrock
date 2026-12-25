import { useRef, type ReactNode, type RefObject } from 'react';
import { useOnlyScrolls } from '../lib/hooks';

interface Props {
  top: ReactNode;
  /** Stays at the bottom while the rest scrolls. */
  dock?: ReactNode;
  /** Floats over the text, right above the dock. */
  above?: ReactNode;
  children: ReactNode;
  scroll?: RefObject<HTMLElement | null>;
}

/** Every screen: a bar, something that scrolls, and what the thumb needs at the bottom. */
export function Page({ top, dock, above, children, scroll }: Props) {
  const own = useRef<HTMLElement>(null);
  const box = scroll ?? own;
  const onlyScrolls = useOnlyScrolls(box);
  return (
    // In a very low window, or at 200% zoom, the middle keeps some room and everything scrolls together
    <div className="mx-auto flex h-full max-w-[42rem] flex-col overflow-y-auto">
      {top}
      {/* `relative`, so that words only for screen readers scroll with the rest and do not make the whole page taller */}
      <main ref={box} tabIndex={onlyScrolls ? 0 : undefined} className="relative flex min-h-24 flex-1 scroll-py-2 flex-col overflow-y-auto overflow-x-hidden px-4 -outline-offset-2">
        {children}
      </main>
      <div className="relative z-10 shrink-0">
        {dock && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-full h-5 bg-gradient-to-t from-bg forced-colors:hidden" />}
        {above && <div className="pointer-events-none absolute inset-x-4 bottom-full flex flex-col items-center gap-2 pb-2 *:pointer-events-auto">{above}</div>}
        {dock && <div className="px-4 pb-4 pt-2">{dock}</div>}
      </div>
    </div>
  );
}
