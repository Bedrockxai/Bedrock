import type { ReactNode, Ref } from 'react';

interface Props {
  top: ReactNode;
  /** Stays at the bottom while the rest scrolls. */
  dock?: ReactNode;
  /** Floats over the text, right above the dock. */
  above?: ReactNode;
  children: ReactNode;
  scroll?: Ref<HTMLElement>;
}

/** Every screen: a bar, something that scrolls, and what the thumb needs at the bottom. */
export function Page({ top, dock, above, children, scroll }: Props) {
  return (
    <div className="mx-auto flex h-full max-w-[42rem] flex-col">
      {top}
      <main ref={scroll} className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-4">
        {children}
      </main>
      <div className="relative z-10 shrink-0">
        {above && <div className="pointer-events-none absolute inset-x-4 bottom-full flex flex-col items-center gap-2 pb-2 *:pointer-events-auto">{above}</div>}
        {dock && <div className="px-4 pb-4 pt-2">{dock}</div>}
      </div>
    </div>
  );
}
