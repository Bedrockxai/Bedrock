import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';

export interface ToastText {
  id: number;
  text: string;
  action?: { label: string; run(): void };
  ms: number;
}

/** A short word above the buttons, with at most one thing to do. It waits while the mouse or the focus is on it. */
export function Toast({ toast, onGone }: { toast: ToastText; onGone(id: number): void }) {
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<EventTarget | null>(null);
  const hold = () => setHeld(true);
  const release = () => setHeld(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => onGone(toast.id), toast.ms);
    return () => clearTimeout(timer);
  }, [held, onGone, toast]);
  // When it goes, the place that had the focus before gets it back
  useLayoutEffect(() => {
    const element = box.current;
    return () => {
      if (element?.contains(document.activeElement) && from.current instanceof HTMLElement) from.current.focus({ preventScroll: true });
    };
  }, []);
  const enter = (e: FocusEvent) => {
    from.current ??= e.relatedTarget;
    hold();
  };

  return (
    <div ref={box} onPointerEnter={hold} onPointerLeave={release} onFocus={enter} onBlur={release} className="mx-auto flex w-fit max-w-full animate-rise items-center gap-1 rounded-[1.75rem] border border-transparent bg-high py-1 pe-1.5 ps-5 shadow-lg shadow-black/40">
      <p className="min-w-0 py-2 pe-3 text-muted">{toast.text}</p>
      {toast.action && (
        <button type="button" onClick={toast.action.run} className="min-h-11 shrink-0 rounded-full px-3.5 text-muted font-semibold text-accent hover:bg-raised">
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
