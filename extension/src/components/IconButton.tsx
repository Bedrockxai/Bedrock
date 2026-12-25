import type { ComponentProps, ReactNode } from 'react';

/** Only an icon to look at, so the name is always given for people who cannot see it, and shown by the mouse. */
export function IconButton({ label, icon, className = '', ...rest }: ComponentProps<'button'> & { label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      title={label}
      className={`grid size-11 shrink-0 place-items-center rounded-full text-sub transition duration-fast ease-out hover:bg-raised hover:text-ink active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 ${className}`}
    >
      {icon}
    </button>
  );
}
