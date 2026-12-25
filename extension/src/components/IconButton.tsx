import type { ComponentProps, ReactNode } from 'react';

/** The words that the mouse shows. They stand on the icon and not on the button, because screen readers would say them twice there. */
export const Hint = ({ text, children }: { text: string; children: ReactNode }) => (
  <span aria-hidden="true" title={text} className="grid size-full place-items-center">
    {children}
  </span>
);

/** Only an icon to look at, so the name is always given for people who cannot see it, and shown by the mouse. */
export function IconButton({ label, icon, className = '', ...rest }: ComponentProps<'button'> & { label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className={`size-11 shrink-0 rounded-full text-sub transition duration-fast ease-out hover:bg-raised hover:text-ink active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 ${className}`}
    >
      <Hint text={label}>{icon}</Hint>
    </button>
  );
}
