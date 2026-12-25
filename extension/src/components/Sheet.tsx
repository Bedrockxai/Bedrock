import { useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { en } from '../strings/en';

interface Props {
  title: string;
  icon?: ReactNode;
  /** Under the title, for a question that needs an explanation. */
  body?: string;
  onClose(): void;
  children: ReactNode;
}

/** Pulled down this far, it goes. */
const FAR = 80;

/**
 * Comes up from the bottom. A real `<dialog>`: the browser keeps the focus inside, blocks the rest, closes it with
 * Escape and gives the focus back to where it was.
 */
export function Sheet({ title, icon, body, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const from = useRef<number | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const pull = (e: PointerEvent) => (from.current === null ? 0 : Math.max(0, e.clientY - from.current));
  const move = (px: number) => {
    if (dialog.current) dialog.current.style.transform = px ? `translateY(${px}px)` : '';
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}t`}
      aria-describedby={body ? `${id}b` : undefined}
      className="sheet w-full animate-slide bg-transparent text-ink"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Only the dark area around it belongs to the dialog itself
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="relative mx-auto flex max-h-[85vh] max-w-[42rem] flex-col rounded-t-3xl border-t border-transparent bg-card pb-3">
        <div
          className="shrink-0 cursor-grab touch-none px-5 pb-2 pt-[1.625rem]"
          onPointerDown={(e) => {
            from.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => move(pull(e))}
          onPointerCancel={() => {
            from.current = null;
            move(0);
          }}
          onPointerUp={(e) => {
            const far = pull(e) > FAR;
            from.current = null;
            if (far) onClose();
            else move(0);
          }}
        >
          <h2 id={`${id}t`} className="flex items-center gap-2.5 font-display text-question font-semibold">
            {icon}
            {title}
          </h2>
        </div>
        {body && (
          <p id={`${id}b`} className="px-5 pb-3 text-body text-sub">
            {body}
          </p>
        )}
        <div className="relative -my-1 min-h-0 scroll-py-1 overflow-y-auto px-2 py-1">{children}</div>
        {/* With the mouse the handle is for pulling. With the keyboard it is a way out, after everything else */}
        <button type="button" aria-label={en.menu.close} onClick={onClose} className="pointer-events-none absolute inset-x-0 top-0 mx-auto grid h-6 w-14 place-items-center rounded-full -outline-offset-2">
          <span className="h-1 w-9 rounded-full border border-transparent bg-high" />
        </button>
      </div>
    </dialog>
  );
}
