import type { ComponentProps, ReactNode } from 'react';
import { Spinner } from './Spinner';

/** Where the browser chooses the colours, a border that cannot be seen here turns into the edge of the button. */
const LOOK = {
  main: 'min-h-[3.25rem] border border-transparent px-6 bg-accent text-on-accent hover:brightness-[1.06]',
  second: 'min-h-[3.25rem] border border-transparent px-6 bg-raised text-ink hover:bg-high',
  danger: 'min-h-[3.25rem] border border-transparent px-6 bg-raised text-bad hover:bg-high',
  quiet: 'min-h-11 min-w-11 shrink-0 px-3.5 text-sub hover:bg-raised hover:text-ink',
} as const;

interface Props extends ComponentProps<'button'> {
  kind?: keyof typeof LOOK;
  icon?: ReactNode;
  /** Keeps its size and its focus, and does nothing meanwhile. */
  busy?: boolean;
}

export function Button({ kind = 'second', icon, busy = false, children, className = '', onClick, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={`relative inline-flex select-none items-center justify-center rounded-full text-action font-semibold transition duration-fast ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 ${LOOK[kind]} ${className}`}
    >
      <span className={`inline-flex min-w-0 items-center gap-2 [&>svg]:shrink-0 ${busy ? 'opacity-0' : ''}`}>
        {icon}
        <span className="min-w-0 break-words">{children}</span>
      </span>
      {busy && (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
        </span>
      )}
    </button>
  );
}
